import {shanghaiDate} from '../shared/business-date.mjs';
import {DatabaseSync} from 'node:sqlite';
import {createHash, randomUUID} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';

export const STORE_SCHEMA = `
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, title TEXT NOT NULL, draft TEXT NOT NULL DEFAULT '',
  active_run_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS conversation_owner ON conversations(owner_id);
CREATE TABLE IF NOT EXISTS resources (
  id TEXT NOT NULL, version TEXT NOT NULL, conversation_id TEXT NOT NULL REFERENCES conversations(id),
  name TEXT NOT NULL, text TEXT NOT NULL, hash TEXT NOT NULL, state TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL,
  PRIMARY KEY(id,version)
);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
  idempotency_key TEXT NOT NULL, request_digest TEXT NOT NULL, retry_run_id TEXT,
  manifest_json TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('running','completed','failed','cancelled')),
  seq INTEGER NOT NULL DEFAULT 0, error_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(conversation_id,idempotency_key)
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
  run_id TEXT NOT NULL REFERENCES runs(id), role TEXT NOT NULL CHECK(role IN ('user','assistant')),
  text TEXT NOT NULL, status TEXT NOT NULL, sources_json TEXT NOT NULL DEFAULT '[]',
  suggestions_json TEXT NOT NULL DEFAULT '[]', suggestions_status TEXT NOT NULL DEFAULT 'pending',
  provenance_json TEXT NOT NULL DEFAULT 'null', attachments_json TEXT NOT NULL DEFAULT '[]', error_json TEXT,
  created_at TEXT NOT NULL, UNIQUE(run_id,role)
);
CREATE INDEX IF NOT EXISTS message_conversation ON messages(conversation_id);
`;
export class StoreError extends Error {
  constructor(code, status, userMessage) {
    super(userMessage); this.name = 'StoreError'; this.code = code; this.status = status; this.userMessage = userMessage;
  }
}
const json = value => JSON.stringify(value);
const digest = value => createHash('sha256').update(value).digest('hex');
const invalid = () => { throw new StoreError('INVALID_INPUT', 400, '请求内容不完整或不符合要求。'); };
const notFound = () => { throw new StoreError('NOT_FOUND', 404, '会话或内容不存在。'); };
const required = value => typeof value === 'string' && value.trim() ? value.trim() : invalid();
const metadata = resource => ({id: resource.id, version: resource.version, name: resource.name,
  hash: resource.hash, state: resource.state, active: Boolean(resource.active), createdAt: resource.created_at});
function message(row) {
  return {id: row.id, runId: row.run_id, role: row.role, text: row.text, status: row.status,
    sources: JSON.parse(row.sources_json), suggestions: JSON.parse(row.suggestions_json),
    suggestionsStatus: row.suggestions_status, provenance: JSON.parse(row.provenance_json),
    attachments: JSON.parse(row.attachments_json), error: row.error_json ? JSON.parse(row.error_json) : null,
    createdAt: row.created_at};
}
const safeError = error => ({code: typeof error?.code === 'string' ? error.code : 'ANSWER_FAILED',
  userMessage: typeof error?.userMessage === 'string' ? error.userMessage : '本次回答未完成，请重试原问题。'});

export function createStore({filename, now = () => new Date().toISOString(), id = prefix => `${prefix}-${randomUUID()}`} = {}) {
  required(filename);
  if (filename !== ':memory:') mkdirSync(dirname(filename), {recursive: true});
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
  db.exec(STORE_SCHEMA);
  const stamp = () => { const value = now(); return typeof value === 'number' ? new Date(value).toISOString() : String(value); };
  const newId = prefix => required(id(prefix));
  const query = (sql, ...params) => db.prepare(sql).get(...params);
  const all = (sql, ...params) => db.prepare(sql).all(...params);
  const execute = (sql, ...params) => db.prepare(sql).run(...params);
  const transaction = action => {
    db.exec('BEGIN IMMEDIATE');
    try { const result = action(); db.exec('COMMIT'); return result; }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const ownedConversation = (owner, conversationId) => query('SELECT * FROM conversations WHERE id=? AND owner_id=?',
    required(conversationId), required(owner)) ?? notFound();
  function getRun(owner, runId) {
    const row = query(`SELECT r.* FROM runs r JOIN conversations c ON c.id=r.conversation_id WHERE r.id=? AND c.owner_id=?`,
      required(runId), required(owner));
    if (!row) return notFound();
    const answer = query("SELECT * FROM messages WHERE run_id=? AND role='assistant'", row.id);
    return {id: row.id, conversationId: row.conversation_id, idempotencyKey: row.idempotency_key,
      retryRunId: row.retry_run_id, manifest: JSON.parse(row.manifest_json), status: row.status, seq: row.seq,
      text: answer.text, sources: JSON.parse(answer.sources_json), provenance: JSON.parse(answer.provenance_json),
      suggestions: JSON.parse(answer.suggestions_json), suggestionsStatus: answer.suggestions_status,
      userMessageId: query("SELECT id FROM messages WHERE run_id=? AND role='user'", row.id).id,
      answerMessageId: answer.id, error: row.error_json ? JSON.parse(row.error_json) : null,
      createdAt: row.created_at, updatedAt: row.updated_at};
  }
  function getConversation(owner, conversationId) {
    const row = ownedConversation(owner, conversationId);
    const latest=query('SELECT manifest_json FROM runs WHERE conversation_id=? ORDER BY rowid DESC LIMIT 1',row.id);
    const biContext=latest?JSON.parse(latest.manifest_json).biContext??null:null;
    return {id: row.id, title: row.title, draft: row.draft, activeRunId: row.active_run_id, biContext,
      createdAt: row.created_at, updatedAt: row.updated_at,
      resources: all('SELECT * FROM resources WHERE conversation_id=? ORDER BY rowid', row.id).map(metadata),
      messages: all('SELECT * FROM messages WHERE conversation_id=? ORDER BY rowid', row.id).map(message)};
  }
  function finishRun(owner, runId, status, error) {
    if (!['failed', 'cancelled'].includes(status)) return invalid();
    return transaction(() => {
      const run = getRun(owner, runId);
      if (run.status !== 'running') return {run, changed: false};
      const failure = status === 'failed' ? safeError(error) : null, time = stamp();
      execute('UPDATE runs SET status=?,seq=seq+1,error_json=?,updated_at=? WHERE id=?', status, json(failure), time, run.id);
      execute("UPDATE messages SET status=?,error_json=? WHERE run_id=? AND role='assistant'",
        status === 'cancelled' ? 'stopped' : 'failed', json(failure), run.id);
      execute('UPDATE conversations SET active_run_id=NULL,updated_at=? WHERE id=? AND active_run_id=?', time, run.conversationId, run.id);
      return {run: getRun(owner, run.id), changed: true};
    });
  }
  // This store is opened once per server process. Recovery preserves partial text and immutable inputs.
  transaction(() => {
    const time = stamp(), failure = json({code: 'server_restarted', userMessage: '服务已重启，请重试原问题。'});
    execute("UPDATE messages SET status='failed',error_json=? WHERE role='assistant' AND run_id IN (SELECT id FROM runs WHERE status='running')", failure);
    execute("UPDATE runs SET status='failed',seq=seq+1,error_json=?,updated_at=? WHERE status='running'", failure, time);
    execute("UPDATE conversations SET active_run_id=NULL,updated_at=? WHERE active_run_id IN (SELECT id FROM runs WHERE status='failed')", time);
  });
  function findSubmission(owner, conversationId, key) {
    ownedConversation(owner, conversationId);
    const row = query('SELECT id FROM runs WHERE conversation_id=? AND idempotency_key=?', conversationId, required(key));
    return row ? getRun(owner, row.id) : null;
  }
  function accepted(owner, run, reused, cancelledRunId = null) {
    return {run, reused, cancelledRunId,
      userMessage: message(query("SELECT * FROM messages WHERE run_id=? AND role='user'", run.id)),
      assistantMessage: message(query("SELECT * FROM messages WHERE run_id=? AND role='assistant'", run.id))};
  }
  function acceptRun(owner, conversationId, {question, idempotencyKey, retryRunId = null, image = null, bi = null, biRequest = null} = {}) {
    question = required(question); idempotencyKey = required(idempotencyKey);
    if (retryRunId !== null) retryRunId = required(retryRunId);
    return transaction(() => {
      const convo = ownedConversation(owner, conversationId);
      const requestDigest = digest(json({question, retryRunId, ...(biRequest?{bi:biRequest}:{}), ...(image ? {image:{id:image.id,version:image.version}} : {})}));
      const existing = query('SELECT * FROM runs WHERE conversation_id=? AND idempotency_key=?', convo.id, idempotencyKey);
      if (existing) {
        if (existing.request_digest !== requestDigest) throw new StoreError('IDEMPOTENCY_CONFLICT', 409, '同一提交标识不能用于不同问题。');
        return accepted(owner, getRun(owner, existing.id), true);
      }
      const time = stamp();
      let manifest;
      if (retryRunId) {
        const original = getRun(owner, retryRunId);
        if (original.conversationId !== convo.id) return notFound();
        if (original.manifest.question !== question) throw new StoreError('RETRY_INPUT_MISMATCH', 409, '重试必须保留原问题和原资料。');
        if(image && (original.manifest.image?.id!==image.id || original.manifest.image?.version!==image.version))throw new StoreError('RETRY_INPUT_MISMATCH',409,'重试必须保留原图片版本。');
        manifest = original.manifest;
      } else {
        const resources = all('SELECT * FROM resources WHERE conversation_id=? AND active=1 ORDER BY rowid', convo.id);
        if (resources.some(resource => resource.state !== 'ready')) throw new StoreError('RESOURCE_NOT_READY', 409, '当前资料尚未就绪，请处理或移除后再提问。');
        const previous = query('SELECT manifest_json FROM runs WHERE conversation_id=? ORDER BY rowid DESC LIMIT 1',convo.id);
        const previousInput=previous?JSON.parse(previous.manifest_json):{};
        const addedDocument=resources.some(r=>!previousInput.resources?.some(p=>p.id===r.id&&p.version===r.version));
        const retainedImage = image ?? (biRequest||addedDocument?null:previousInput.image);
        const biContext=bi??previousInput.biContext??null;
        manifest = {question, businessDate:shanghaiDate(time), ...(biContext?{biContext}:{}), ...(biRequest?{biActive:true,...(biRequest.action?{biAction:biRequest.action}:{})}:{}), ...(retainedImage ? {image:retainedImage} : {}), resources: resources.map(resource => ({...metadata(resource), text: resource.text})),
          history: all("SELECT m.role,m.text,m.created_at,json_extract(r.manifest_json,'$.businessDate') AS business_date FROM messages m LEFT JOIN runs r ON r.id=m.run_id WHERE m.conversation_id=? AND m.text<>'' ORDER BY m.rowid", convo.id)
            .map(item => ({role:item.role,content:item.text,businessDate:item.business_date||shanghaiDate(item.created_at)}))};
      }
      const runId = newId('run'), userId = newId('user'), answerId = newId('answer');
      const cancelledRunId = convo.active_run_id;
      if (cancelledRunId) {
        execute("UPDATE runs SET status='cancelled',seq=seq+1,updated_at=? WHERE id=? AND status='running'", time, cancelledRunId);
        execute("UPDATE messages SET status='stopped' WHERE run_id=? AND role='assistant' AND status='streaming'", cancelledRunId);
      }
      execute(`INSERT INTO runs(id,conversation_id,idempotency_key,request_digest,retry_run_id,manifest_json,status,created_at,updated_at)
        VALUES(?,?,?,?,?,?,'running',?,?)`, runId, convo.id, idempotencyKey, requestDigest, retryRunId, json(manifest), time, time);
      const attachments = json([...manifest.resources.map(({text, ...resource}) => resource), ...(manifest.image ? [{...manifest.image,kind:'image'}] : [])]);
      for (const [messageId, role, text, status] of [[userId, 'user', question, 'completed'], [answerId, 'assistant', '', 'streaming']]) {
        execute('INSERT INTO messages(id,conversation_id,run_id,role,text,status,attachments_json,created_at) VALUES(?,?,?,?,?,?,?,?)',
          messageId, convo.id, runId, role, text, status, attachments, time);
      }
      const title = query('SELECT COUNT(*) AS n FROM runs WHERE conversation_id=?', convo.id).n === 1
        ? Array.from(question).slice(0, 24).join('') : convo.title;
      execute('UPDATE conversations SET active_run_id=?,title=?,updated_at=? WHERE id=?', runId, title, time, convo.id);
      return accepted(owner, getRun(owner, runId), false, cancelledRunId);
    });
  }
  function mutateRunning(owner, runId, update) {
    return transaction(() => {
      const run = getRun(owner, runId);
      if (run.status !== 'running') return {run, changed: false};
      update(run);
      execute('UPDATE runs SET seq=seq+1,updated_at=? WHERE id=?', stamp(), run.id);
      return {run: getRun(owner, run.id), changed: true};
    });
  }
  return {
    close: () => db.close(), getConversation, getRun, findSubmission, acceptRun, finishRun,
    listConversations(owner) {
      return all('SELECT id,title,draft,active_run_id,created_at,updated_at FROM conversations WHERE owner_id=? ORDER BY updated_at DESC,rowid DESC', required(owner))
        .map(row => ({id: row.id, title: row.title, draft: row.draft, activeRunId: row.active_run_id, createdAt: row.created_at, updatedAt: row.updated_at}));
    },
    createConversation(owner) {
      owner = required(owner); const conversationId = newId('conversation'), time = stamp();
      execute('INSERT INTO conversations(id,owner_id,title,created_at,updated_at) VALUES(?,?,?,?,?)', conversationId, owner, '新会话', time, time);
      return getConversation(owner, conversationId);
    },
    setDraft(owner, conversationId, text) {
      if (typeof text !== 'string') return invalid();
      ownedConversation(owner, conversationId);
      execute('UPDATE conversations SET draft=?,updated_at=? WHERE id=?', text, stamp(), conversationId);
      return getConversation(owner, conversationId);
    },
    addResource(owner, conversationId, {name, text, version = '1', state = 'ready'} = {}) {
      name = required(name); version = required(String(version));
      if (typeof text !== 'string' || !['processing','ready','failed','expired','unavailable'].includes(state) || (state === 'ready' && !text.trim())) return invalid();
      ownedConversation(owner, conversationId); const resourceId = newId('resource'), time = stamp();
      execute('INSERT INTO resources(id,version,conversation_id,name,text,hash,state,created_at) VALUES(?,?,?,?,?,?,?,?)',
        resourceId, version, conversationId, name, text, digest(text), state, time);
      execute('UPDATE conversations SET updated_at=? WHERE id=?', time, conversationId);
      return metadata(query('SELECT * FROM resources WHERE id=? AND version=?', resourceId, version));
    },
    removeResource(owner, conversationId, resourceId) {
      ownedConversation(owner, conversationId);
      const result = execute('UPDATE resources SET active=0 WHERE id=? AND conversation_id=?', required(resourceId), conversationId);
      if (!result.changes) return notFound();
      execute('UPDATE conversations SET updated_at=? WHERE id=?', stamp(), conversationId);
      return getConversation(owner, conversationId);
    },
    appendRun(owner, runId, text) {
      if (typeof text !== 'string') return invalid();
      if (!text) return {run: getRun(owner, runId), changed: false};
      return mutateRunning(owner, runId, run => execute("UPDATE messages SET text=text||? WHERE run_id=? AND role='assistant'", text, run.id));
    },
    completeAnswer(owner, runId, {sources = [], provenance = null, suffix = ''} = {}) {
      if (!Array.isArray(sources) || typeof suffix !== 'string') return invalid();
      return mutateRunning(owner, runId, run => {
        execute("UPDATE messages SET text=text||?,status='completed',sources_json=?,provenance_json=? WHERE run_id=? AND role='assistant'",
          suffix, json(sources), json(provenance), run.id);
        execute("UPDATE runs SET status='completed' WHERE id=?", run.id);
        execute('UPDATE conversations SET active_run_id=NULL,updated_at=? WHERE id=? AND active_run_id=?', stamp(), run.conversationId, run.id);
      });
    },
    setEvidence(owner, runId, sources) {
      return transaction(() => {
        const run = getRun(owner, runId);
        if (run.status !== 'completed') return {run, changed: false};
        if (sources.length !== run.sources.length || sources.some((source, index) => source.id !== run.sources[index].id || source.text !== run.sources[index].text || source.version !== run.sources[index].version)) return invalid();
        execute("UPDATE messages SET sources_json=? WHERE run_id=? AND role='assistant'", json(sources), runId);
        execute('UPDATE runs SET seq=seq+1,updated_at=? WHERE id=?', stamp(), runId);
        return {run: getRun(owner, runId), changed: true};
      });
    },
    setSuggestions(owner, runId, {suggestions = [], status = 'ready'} = {}) {
      if (!Array.isArray(suggestions) || !['pending','ready','failed','unavailable'].includes(status)) return invalid();
      return transaction(() => {
        const run = getRun(owner, runId);
        if (run.status !== 'completed') return {run, changed: false};
        if (run.suggestionsStatus === status && json(run.suggestions) === json(suggestions)) return {run, changed: false};
        execute("UPDATE messages SET suggestions_json=?,suggestions_status=? WHERE run_id=? AND role='assistant'", json(suggestions), status, run.id);
        execute('UPDATE runs SET seq=seq+1,updated_at=? WHERE id=?', stamp(), run.id);
        return {run: getRun(owner, run.id), changed: true};
      });
    },
  };
}
