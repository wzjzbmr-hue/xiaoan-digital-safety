import test from 'node:test';
import assert from 'node:assert/strict';
import {PendingAvatar} from '../app/pending-avatar.mjs';
import {InteractionSession} from '../src/voice-kit/session.js';
import {DemoAvatar,ScriptedRecognition} from './voice-adapters.fixture.mjs';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('bounded avatar signing failure releases delivery without losing valid answer or ASR',async()=>{
 const inner=new DemoAvatar(null),avatar=new PendingAvatar(inner,()=>new Promise(()=>{}),{connectTimeoutMs:15});let recognition;
 const session=new InteractionSession({avatar,mediaOptional:true,connect:({signal})=>avatar.connect(signal),createRecognition:()=>recognition=new ScriptedRecognition(),answer:async()=>({text:'人物失败时仍保留的本轮真实回答。'})});
 try{await session.start();recognition.inject('请回答');await pause(70);const s=session.state();assert.equal(s.media.state,'error');assert.match(s.media.error,/超时/);assert.equal(s.busy,false);assert.equal(s.active,true);assert.equal(recognition.active,true);assert.equal(s.history[0].status,'done');assert.equal(s.history[0].speech,'error');}
 finally{session.destroy();}
});
test('late signing completion after deadline cannot reconnect or publish an expired avatar',async()=>{
 let resolve,connections=0;const inner=new DemoAvatar(null),original=inner.connect.bind(inner);inner.connect=(...args)=>{connections++;return original(...args);};
 const avatar=new PendingAvatar(inner,()=>new Promise(r=>resolve=r),{connectTimeoutMs:15}),controller=new AbortController();
 try{avatar.connect(controller.signal);avatar.ready.catch(()=>{});await pause(55);assert.equal(avatar.state,'error');resolve({url:'late'});await pause(5);assert.equal(connections,0);assert.equal(avatar.state,'error');}
 finally{controller.abort();avatar.disconnect();}
});
