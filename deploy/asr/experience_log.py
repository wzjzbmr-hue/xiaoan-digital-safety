"""Private text/event audit. No raw audio, credentials, reference URLs or tokens."""
import datetime,json,os,re,time,uuid,threading,queue
from pathlib import Path
from urllib.parse import urlparse,parse_qs

def trace_id(value):return value if isinstance(value,str) and re.fullmatch(r'[A-Za-z0-9_-]{1,80}',value) else None
def clean(value):
    if isinstance(value,str):
        for key in ('DASHSCOPE_API_KEY','BAIDU_DH_APP_KEY'):
            secret=os.environ.get(key,'')
            if len(secret)>=8:value=value.replace(secret,'[redacted]')
        value=re.sub(r'sk-[A-Za-z0-9_-]{8,}','[redacted-key]',value)
        value=re.sub(r'(/avatar/view-)[A-Za-z0-9_-]+',r'\1[redacted]',value)
        value=re.sub(r'([?&](?:token|voiceprint|key|api_key|signature)=)[^&\s\"\']+',r'\1[redacted]',value,flags=re.I)
        return re.sub(r'Bearer\s+[A-Za-z0-9._-]+','Bearer [redacted]',value,flags=re.I)
    if isinstance(value,dict):return {k:clean(v) for k,v in value.items() if k.lower() not in ('audio','pcm','base64','cookie','authorization','token','voiceprinttoken','apikey','url','deviceid')}
    if isinstance(value,(list,tuple)):return [clean(v) for v in value[:32]]
    return value if isinstance(value,(int,float,bool)) or value is None else None

class ExperienceLog:
    def __init__(self,directory=None,max_bytes=60_000_000,file_bytes=4_000_000,days=30,now=time.time):
        self.directory=Path(directory) if directory else None;self.max_bytes=max_bytes;self.file_bytes=min(file_bytes,max_bytes);self.days=days;self.now=now;self.file=None;self.size=0;self.sequence=0;self.failed=0;self.lost=0;self.q=queue.Queue(maxsize=2048)
        if self.directory:
            self.directory.mkdir(parents=True,exist_ok=True,mode=0o700)
            if self.directory.is_symlink():raise ValueError('private log directory must not be a symlink')
            self.directory.chmod(0o700);threading.Thread(target=self._run,daemon=True).start()
    def _write(self,event,data):
        now=self.now();stamp=datetime.datetime.fromtimestamp(now,datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
        row={**clean(data),'schema':1,'id':uuid.uuid4().hex,'time':stamp,'component':'asr','event':event};line=(json.dumps(row,ensure_ascii=False,allow_nan=False)+'\n').encode()
        if len(line)>self.max_bytes:raise ValueError('log record exceeds budget')
        if not self.file or getattr(self,'day',None)!=stamp[:10] or self.size+len(line)>self.file_bytes:
            self.day=stamp[:10];self.sequence+=1;self.file=self.directory/f'asr-{stamp.replace(":","-")}-{os.getpid()}-{self.sequence}.jsonl';self.size=0
        files=sorted((p for p in self.directory.iterdir() if re.fullmatch(r'asr-[\dT-Z.-]+\.jsonl',p.name) and not p.is_symlink() and p.is_file()),key=lambda p:p.stat().st_mtime)
        total=sum(p.stat().st_size for p in files)
        for file in files:
            created=datetime.datetime.fromisoformat(file.name[4:14]).replace(tzinfo=datetime.timezone.utc).timestamp()
            if created<now-self.days*86400 or total+len(line)>self.max_bytes:
                total-=file.stat().st_size;file.unlink()
                if file==self.file:self.file=None;self.size=0
        if not self.file:self.sequence+=1;self.file=self.directory/f'asr-{stamp.replace(":","-")}-{os.getpid()}-{self.sequence}.jsonl'
        fd=os.open(self.file,os.O_WRONLY|os.O_CREAT|os.O_APPEND,0o600)
        try:
            os.fchmod(fd,0o600)
            with os.fdopen(fd,'ab',closefd=False) as output:output.write(line);output.flush()
        finally:os.close(fd)
        self.size+=len(line)
    def _run(self):
        while True:
            try:item=self.q.get(timeout=3600)
            except queue.Empty:
                try:self._write('log.maintenance',{})
                except Exception:self.failed+=1;print('[experience-log] private ASR maintenance failed',flush=True)
                continue
            try:
                if self.lost:count=self.lost;self.lost=0;self._write('log.loss',{'count':count,'reason':'queue_overflow'})
                self._write(*item)
            except Exception:
                self.failed+=1;print('[experience-log] private ASR log write failed',flush=True)
            finally:self.q.task_done()
    def record(self,event,**data):
        if not self.directory:return
        try:self.q.put_nowait((event,data))
        except queue.Full:self.lost+=1
    def flush(self):self.q.join()

class SessionAudit:
    def __init__(self,logger,path):
        self.logger=logger;self.asr_id=uuid.uuid4().hex;self.call_id=trace_id(parse_qs(urlparse(path).query).get('callId',[''])[0]);self.started=time.monotonic();self.sequence=0
    def record(self,event,**data):
        self.sequence+=1;self.logger.record(event,callId=self.call_id,asrSessionId=self.asr_id,seq=self.sequence,elapsedMs=round((time.monotonic()-self.started)*1000,3),**data)
    def wire(self,message):
        return {**message,'asrSessionId':self.asr_id}

logger=ExperienceLog(os.environ.get('EXPERIENCE_LOG_DIR'))
