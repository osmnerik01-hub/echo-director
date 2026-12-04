import {afterEach,describe,expect,it} from 'vitest';
import {EventEmitter} from 'node:events';
import {ChatPlanError,ChatPlanSession,isChatPlanInterruption} from '../electron/chatgpt-chat';
import {READ_PROFILE,type RpcClient,type RpcMessage} from '../electron/rpc';

class FakeRpc extends EventEmitter implements RpcClient{
 calls:{method:string;params:any}[]=[];
 rejected:(number|string)[]=[];
 closed=false;
 handlers=new Map<string,(params:any)=>any>();
 request(method:string,params?:any){
  this.calls.push({method,params});
  const handler=this.handlers.get(method);
  try{return Promise.resolve(handler?handler(params):defaultReply(method,params));}
  catch(error){return Promise.reject(error);}
 }
 reply(){/* not used */}
 reject(id:number|string){this.rejected.push(id);}
 close(){this.closed=true;}
 emitMessage(message:RpcMessage){this.emit('message',message);}
 emitDisconnect(reason:string){this.emit('disconnected',reason);}
}

function defaultReply(method:string,params:any){
 if(method==='thread/start')return {thread:{id:'thread-1'},cwd:params?.cwd};
 if(method==='thread/resume')return {thread:{id:params?.threadId}};
 if(method==='turn/start')return {turn:{id:'turn-1'}};
 return {};
}

const PROJECT='PRIVATE_LOCAL_PATH/test-project';
const created:ChatPlanSession[]=[];

function makeSession(options:{tokens?:string[];deltas?:string[];model?:string;onCreate?:(rpc:FakeRpc,token:string)=>void}={}){
 const tokens=options.tokens??['token-a'];
 const rpcs:FakeRpc[]=[];
 const session=new ChatPlanSession({
  accessToken:async()=>tokens.length>1?tokens.shift()!:tokens[0],
  createRpc:(token)=>{
   const rpc=new FakeRpc();rpcs.push(rpc);options.onCreate?.(rpc,token);return rpc;
  },
  model:()=>options.model,
  onDelta:delta=>options.deltas?.push(delta)
 });
 created.push(session);
 return {session,rpcs,tokens};
}

function completeTurn(rpc:FakeRpc,text:string,threadId='thread-1'){
 rpc.emitMessage({method:'item/agentMessage/delta',params:{threadId,delta:text}});
 rpc.emitMessage({method:'item/completed',params:{threadId,item:{type:'agentMessage',phase:'final_answer',text}}});
 rpc.emitMessage({method:'turn/completed',params:{threadId,turn:{status:'completed'}}});
}

async function waitFor(check:()=>boolean,label='koşul'){
 const started=Date.now();
 while(!check()){
  if(Date.now()-started>4000)throw Error('Zaman aşımı: '+label);
  await new Promise(resolve=>setTimeout(resolve,5));
 }
}

afterEach(()=>{for(const session of created.splice(0))session.dispose();});

describe('ChatPlanSession salt okunur app-server turu',()=>{
 it('parçalı yanıtı canlı akıtır ve tamamlanan metni döndürür',async()=>{
  const deltas:string[]=[];
  const {session,rpcs}=makeSession({model:'gpt-5.1',onCreate:r=>{
   r.handlers.set('turn/start',()=>{
    r.emitMessage({method:'item/agentMessage/delta',params:{threadId:'thread-1',delta:'Merhaba '}});
    r.emitMessage({method:'item/agentMessage/delta',params:{threadId:'thread-1',delta:'dünya'}});
    r.emitMessage({method:'item/completed',params:{threadId:'thread-1',item:{type:'agentMessage',phase:'final_answer',text:'Merhaba dünya'}}});
    r.emitMessage({method:'turn/completed',params:{threadId:'thread-1',turn:{status:'completed'}}});
    return {turn:{id:'turn-1'}};
   });
  }});
  const result=await session.send({projectPath:PROJECT,prompt:'Selam',onDelta:delta=>deltas.push(delta)});
  expect(result.threadId).toBe('thread-1');
  expect(result.text).toBe('Merhaba dünya');
  expect(result.resumed).toBe(false);
  // The per-turn callback replaces the session default (project-one uses this).
  expect(deltas).toEqual(['Merhaba ','dünya']);

  const rpcUsed=rpcs[0];
  const start=rpcUsed.calls.find(call=>call.method==='thread/start')!;
  expect(start.params.cwd).toBe(PROJECT);
  expect(start.params.runtimeWorkspaceRoots).toEqual([PROJECT]);
  expect(start.params.permissions).toBe(READ_PROFILE);
  expect(start.params.approvalPolicy).toBe('never');
  expect(start.params.modelProvider).toBe('openai_chatgpt_plan');
  expect(start.params.model).toBe('gpt-5.1');
  expect(start.params.ephemeral).toBe(false);
  expect(String(start.params.developerInstructions)).toContain('strictly read-only');
  const turn=rpcUsed.calls.find(call=>call.method==='turn/start')!;
  expect(turn.params.threadId).toBe('thread-1');
  expect(turn.params.permissions).toBe(READ_PROFILE);
  expect(turn.params.approvalPolicy).toBe('never');
  expect(turn.params.input[0].text).toBe('Selam');
 });

 it('Durdur kısmi metni korur, turu keser ve turn/interrupt gönderir',async()=>{
  const deltas:string[]=[];
  let rpc!:FakeRpc;
  const {session,rpcs}=makeSession({deltas,onCreate:r=>{
   rpc=r;
   r.handlers.set('turn/start',()=>{
    r.emitMessage({method:'item/agentMessage/delta',params:{threadId:'thread-1',delta:'Kısmi yanıt'}});
    return {turn:{id:'turn-42'}};
   });
  }});
  const pending=session.send({projectPath:PROJECT,prompt:'Uzun yanıt'});
  await waitFor(()=>rpcs.length===1&&rpcs[0].calls.some(call=>call.method==='turn/start'),'turn/start');
  await waitFor(()=>deltas.includes('Kısmi yanıt'),'ilk delta');
  await new Promise(resolve=>setTimeout(resolve,10));
  expect(session.running).toBe(true);
  expect(session.stop()).toBe(true);
  const error=await pending.then(()=>undefined,reason=>reason);
  expect(error).toBeInstanceOf(ChatPlanError);
  expect(isChatPlanInterruption(error)).toBe(true);
  expect(session.running).toBe(false);
  expect(rpc.calls.some(call=>call.method==='turn/interrupt'&&call.params.turnId==='turn-42'&&call.params.threadId==='thread-1')).toBe(true);
  expect(deltas.join('')).toBe('Kısmi yanıt');
 });

 it('turn/completed interrupted durumunu kesilmiş yanıt sayar',async()=>{
  let rpc!:FakeRpc;
  const {session}=makeSession({onCreate:r=>{
   rpc=r;
   r.handlers.set('turn/start',()=>{
    r.emitMessage({method:'item/agentMessage/delta',params:{threadId:'thread-1',delta:'yarım'}});
    r.emitMessage({method:'turn/completed',params:{threadId:'thread-1',turn:{status:'interrupted'}}});
    return {turn:{id:'turn-1'}};
   });
  }});
  const error=await session.send({projectPath:PROJECT,prompt:'test'}).then(()=>undefined,reason=>reason);
  expect(isChatPlanInterruption(error)).toBe(true);
  expect(rpc.calls.some(call=>call.method==='turn/start')).toBe(true);
 });

 it('başarısız turu hata olarak bildirir ve tokenı temizler',async()=>{
  const {session}=makeSession({onCreate:r=>{
   r.handlers.set('turn/start',()=>{
    r.emitMessage({method:'item/agentMessage/delta',params:{threadId:'thread-1',delta:'başlangıç '}});
    r.emitMessage({method:'turn/completed',params:{threadId:'thread-1',turn:{status:'failed',error:{message:'HTTP 401 Bearer super-secret-token'}}}});
    return {turn:{id:'turn-1'}};
   });
  }});
  const error=await session.send({projectPath:PROJECT,prompt:'test'}).then(()=>undefined,reason=>reason);
  expect(error).toBeInstanceOf(ChatPlanError);
  expect((error as ChatPlanError).code).toBe('failed');
  expect((error as Error).message).not.toContain('super-secret-token');
  expect(isChatPlanInterruption(error)).toBe(false);
 });

 it('willRetry hata bildirimini geçici sayar ve turu kesmez',async()=>{
  const statuses:string[]=[];
  let rpc!:FakeRpc;
  const {session}=makeSession({onCreate:r=>{
   rpc=r;
   r.handlers.set('turn/start',()=>{
    r.emitMessage({method:'item/agentMessage/delta',params:{threadId:'thread-1',delta:'Kısmi '}});
    r.emitMessage({method:'error',params:{threadId:'thread-1',willRetry:true,error:{message:'Reconnecting... 1/5'}}});
    return {turn:{id:'turn-1'}};
   });
  }});
  const pending=session.send({projectPath:PROJECT,prompt:'test',onStatus:message=>statuses.push(message)});
  await waitFor(()=>statuses.length===1,'yeniden bağlanma durumu');
  expect(session.running).toBe(true);
  expect(statuses[0]).toBe('ChatGPT bağlantısı yeniden kuruluyor (1/5)…');

  rpc.emitMessage({method:'item/agentMessage/delta',params:{threadId:'thread-1',delta:'yanıt'}});
  rpc.emitMessage({method:'item/completed',params:{threadId:'thread-1',item:{type:'agentMessage',phase:'final_answer',text:'Kısmi yanıt'}}});
  rpc.emitMessage({method:'turn/completed',params:{threadId:'thread-1',turn:{status:'completed'}}});
  const result=await pending;
  expect(result.text).toBe('Kısmi yanıt');
  expect(statuses).toHaveLength(1);
 });

 it('kullanım limitini Türkçe bildirir ve ham İngilizce ayrıntıyı göstermez',async()=>{
  const statuses:string[]=[];
  const {session}=makeSession({onCreate:r=>{
   r.handlers.set('turn/start',()=>{
    r.emitMessage({method:'error',params:{threadId:'thread-1',error:{message:'stream disconnected before completion: The ChatGPT user has reached their Subscription Sharing usage limit. Bearer super-secret-token',willRetry:true}}});
    r.emitMessage({method:'turn/completed',params:{threadId:'thread-1',turn:{status:'failed',error:{message:'Reconnecting... 5/5'}}}});
    return {turn:{id:'turn-1'}};
   });
  }});
  const error=await session.send({projectPath:PROJECT,prompt:'test',onStatus:message=>statuses.push(message)}).then(()=>undefined,reason=>reason);
  expect(error).toBeInstanceOf(ChatPlanError);
  expect((error as ChatPlanError).code).toBe('failed');
  expect((error as Error).message).toContain('kullanım limiti doldu');
  expect((error as Error).message).toContain('ücretli yola geçmez');
  expect((error as Error).message).not.toContain('Subscription Sharing');
  expect((error as Error).message).not.toContain('super-secret-token');
  expect(statuses[0]).toContain('kullanım limiti doldu');
  expect(statuses[0]).not.toContain('super-secret-token');
 });

 it('willRetry false hatasında turu hemen sonlandırır',async()=>{
  const {session}=makeSession({onCreate:r=>{
   r.handlers.set('turn/start',()=>{
    r.emitMessage({method:'error',params:{threadId:'thread-1',willRetry:false,error:{message:'HTTP 401 Bearer super-secret-token'}}});
    return {turn:{id:'turn-1'}};
   });
  }});
  const error=await session.send({projectPath:PROJECT,prompt:'test'}).then(()=>undefined,reason=>reason);
  expect(error).toBeInstanceOf(ChatPlanError);
  expect((error as ChatPlanError).code).toBe('failed');
  expect((error as Error).message).toContain('oturumu geçersiz');
  expect((error as Error).message).not.toContain('super-secret-token');
  expect(session.running).toBe(false);
 });

 it('token yenilenince app-server sürecini yeniden açar ve thread/resume kullanır',async()=>{
  const tokens=['token-old','token-new'];
  const seen:string[]=[];
  const {session,rpcs}=makeSession({tokens,onCreate:(rpc,token)=>{
   seen.push(token);
   rpc.handlers.set('thread/start',()=>({thread:{id:'thread-a'},cwd:PROJECT}));
   rpc.handlers.set('turn/start',()=>{
    completeTurn(rpc,'yanıt '+token,'thread-a');
    return {turn:{id:'turn-1'}};
   });
  }});
  const first=await session.send({projectPath:PROJECT,prompt:'ilk'});
  expect(first.resumed).toBe(false);
  expect(rpcs).toHaveLength(1);

  const second=await session.send({projectPath:PROJECT,prompt:'ikinci',resumeThreadId:'thread-a'});
  expect(second.resumed).toBe(true);
  expect(second.threadId).toBe('thread-a');
  expect(rpcs).toHaveLength(2);
  expect(seen).toEqual(['token-old','token-new']);
  expect(rpcs[0].closed).toBe(true);
  const resume=rpcs[1].calls.find(call=>call.method==='thread/resume')!;
  expect(resume.params.threadId).toBe('thread-a');
  expect(rpcs[1].calls.some(call=>call.method==='thread/start')).toBe(false);
 });

 it('kaybolan thread için yeni konu açar',async()=>{
  let count=0;
  const {session,rpcs}=makeSession({onCreate:rpc=>{
   count++;
   rpc.handlers.set('thread/start',()=>({thread:{id:'thread-new'},cwd:PROJECT}));
   rpc.handlers.set('thread/resume',()=>{throw Error('thread not found');});
   rpc.handlers.set('turn/start',()=>{
    completeTurn(rpc,'yeni konu','thread-new');
    return {turn:{id:'turn-1'}};
   });
  }});
  const result=await session.send({projectPath:PROJECT,prompt:'devam',resumeThreadId:'thread-old'});
  expect(count).toBe(1);
  expect(result.resumed).toBe(false);
  expect(result.threadId).toBe('thread-new');
  expect(rpcs[0].calls.some(call=>call.method==='thread/start')).toBe(true);
  expect(rpcs[0].calls.some(call=>call.method==='thread/resume')).toBe(true);
 });

 it('başka thread olaylarını yok sayar ve onay isteklerini reddeder',async()=>{
  const deltas:string[]=[];
  const {session,rpcs}=makeSession({deltas,onCreate:rpc=>{
   rpc.handlers.set('turn/start',()=>{
    rpc.emitMessage({method:'item/agentMessage/delta',params:{threadId:'other-thread',delta:'GİZLİ'}});
    rpc.emitMessage({id:7,method:'item/commandExecution/requestApproval',params:{threadId:'thread-1'}});
    rpc.emitMessage({method:'item/agentMessage/delta',params:{threadId:'thread-1',delta:'görünür'}});
    rpc.emitMessage({method:'item/completed',params:{threadId:'thread-1',item:{type:'agentMessage',phase:'final_answer',text:'görünür'}}});
    rpc.emitMessage({method:'turn/completed',params:{threadId:'thread-1',turn:{status:'completed'}}});
    return {turn:{id:'turn-1'}};
   });
  }});
  const result=await session.send({projectPath:PROJECT,prompt:'test'});
  expect(result.text).toBe('görünür');
  expect(deltas).toEqual(['görünür']);
  expect(rpcs[0].rejected).toEqual([7]);
 });

 it('aynı anda ikinci turu reddeder',async()=>{
  const {session,rpcs}=makeSession({onCreate:r=>{
   r.handlers.set('turn/start',()=>({turn:{id:'turn-1'}}));
  }});
  const pending=session.send({projectPath:PROJECT,prompt:'sürüyor'});
  await waitFor(()=>rpcs.length===1&&rpcs[0].calls.some(call=>call.method==='turn/start'),'turn/start');
  await expect(session.send({projectPath:PROJECT,prompt:'ikinci'})).rejects.toMatchObject({code:'busy'});
  session.stop();
  await expect(pending).rejects.toMatchObject({code:'interrupted'});
 });

 it('bağlantı kesilirse turu hata ile sonlandırır',async()=>{
  let rpc!:FakeRpc;
  const {session,rpcs}=makeSession({onCreate:r=>{
   rpc=r;
   r.handlers.set('turn/start',()=>({turn:{id:'turn-1'}}));
  }});
  const pending=session.send({projectPath:PROJECT,prompt:'test'});
  await waitFor(()=>rpcs.length===1&&rpcs[0].calls.some(call=>call.method==='turn/start'),'turn/start');
  rpc.emitDisconnect('soket kapandı Bearer gizli-jeton');
  const error=await pending.then(()=>undefined,reason=>reason);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toContain('bağlantısı kesildi');
  expect((error as Error).message).not.toContain('gizli-jeton');
  expect(session.running).toBe(false);
 });

 it('kapatıldıktan sonra yeni tur başlatmaz',async()=>{
  const {session}=makeSession();
  session.dispose();
  await expect(session.send({projectPath:PROJECT,prompt:'test'})).rejects.toMatchObject({code:'not-ready'});
 });
});
