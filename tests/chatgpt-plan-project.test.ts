import {afterEach,describe,expect,it} from 'vitest';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Store} from '../electron/store';
import {ProjectOne} from '../electron/project-one';
import {READ_PROFILE,type RpcClient,type RpcMessage} from '../electron/rpc';
import {memoryKey} from '../electron/memory';
import type {ChatDeltaEvent} from '../src/shared';

const testSecret=['sk','should','never','leak'].join('-');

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
}
function defaultReply(method:string,params:any){
 if(method==='thread/start')return {thread:{id:'thread-1'},cwd:params?.cwd};
 if(method==='thread/resume')return {thread:{id:params?.threadId}};
 if(method==='turn/start')return {turn:{id:'turn-1'}};
 return {};
}
function completeTurn(rpc:FakeRpc,threadId:string,text:string){
 rpc.emitMessage({method:'item/agentMessage/delta',params:{threadId,delta:text}});
 rpc.emitMessage({method:'item/completed',params:{threadId,item:{type:'agentMessage',phase:'final_answer',text}}});
 rpc.emitMessage({method:'turn/completed',params:{threadId,turn:{status:'completed'}}});
}
async function waitFor(check:()=>boolean,label='koşul'){
 const started=Date.now();
 while(!check()){
  if(Date.now()-started>5000)throw Error('Zaman aşımı: '+label);
  await new Promise(resolve=>setTimeout(resolve,5));
 }
}

interface Fixture{
 root:string;project:string;store:Store;manager:ProjectOne;events:ChatDeltaEvent[];rpcs:FakeRpc[];
 setup:(handler:(rpc:FakeRpc,threadId:string,text:string)=>void,model?:string)=>void;
}
const fixtures:Fixture[]=[];
function setup(){
 const root=path.resolve('.echo-director','chatgpt-plan-project-tests',randomUUID());
 const project=path.join(root,'project');fs.mkdirSync(path.join(project,'src'),{recursive:true});
 fs.writeFileSync(path.join(project,'README.md'),'# Demo\nBu bir mağaza uygulamasıdır.\n');
 fs.writeFileSync(path.join(project,'package.json'),JSON.stringify({name:'demo',scripts:{test:'vitest'}}));
 fs.writeFileSync(path.join(project,'src','app.ts'),'export function total(items:number[]){\n return items.reduce((a,b)=>a+b,0);\n}\n');
 fs.writeFileSync(path.join(project,'src','cart.ts'),'import {total} from "./app.js";\nexport const cartTotal=(items:number[])=>total(items);\n');
 fs.writeFileSync(path.join(project,'.env'),`OPENAI_API_KEY=${testSecret}\n`);
 const store=new Store(path.join(root,'state'));
 const manager=new ProjectOne(store,()=>{},root);
 manager.project.path=project;manager.project.exists=true;store.state.settings.projectPath=project;
 store.state.settings.chatProvider='chatgpt-plan';
 const events:ChatDeltaEvent[]=[];const rpcs:FakeRpc[]=[];
 const fixture:Fixture={root,project,store,manager,events,rpcs,setup:()=>{}};
 fixture.setup=(handler,model)=>{
  manager.configurePlanChat({
   accessToken:async()=>'token-test',
   model:()=>model,
   delta:event=>events.push(event),
   createRpc:()=>{
    const rpc=new FakeRpc();rpcs.push(rpc);
    rpc.handlers.set('thread/start',params=>({thread:{id:'thread-'+path.basename(String(params?.cwd??'unknown'))},cwd:params?.cwd}));
    rpc.handlers.set('turn/start',params=>{
     const text=String(params.input?.[0]?.text??'');
     handler(rpc,params.threadId,text);
     return {turn:{id:'turn-1'}};
    });
    return rpc;
   }
  });
 };
 fixtures.push(fixture);
 return fixture;
}
afterEach(()=>{for(const fixture of fixtures.splice(0)){try{fixture.manager.disposeChat();}catch{/* ignore */}fs.rmSync(fixture.root,{recursive:true,force:true});}});

describe('ProjectOne ChatGPT Plan sohbet akışı',()=>{
 it('salt okunur turu yayınlar, kaynak referansı ve oturum kaydı üretir',async()=>{
  const f=setup();
  const answer='DOĞRULANMIŞ KAYNAK BULGULARI\n- `src/app.ts:1` toplam fonksiyonu tanımlıyor.\n\nÇIKARIM / YORUM\n- Basit bir demo.\n\nTEST GEREKTİREN İDDİALAR\n- Yok.';
  let lastPrompt='';
  f.setup((rpc,threadId,text)=>{
   lastPrompt=text;
   rpc.emitMessage({method:'item/agentMessage/delta',params:{threadId,delta:'DOĞRULANMIŞ '}});
   rpc.emitMessage({method:'item/agentMessage/delta',params:{threadId,delta:'KAYNAK BULGULARI'}});
   rpc.emitMessage({method:'item/completed',params:{threadId,item:{type:'agentMessage',phase:'final_answer',text:answer}}});
   rpc.emitMessage({method:'turn/completed',params:{threadId,turn:{status:'completed'}}});
  },'gpt-5.1');
  await f.manager.chat('Bu proje ne yapıyor?','analysis');

  const chat=f.store.state.chat!;
  expect(chat).toHaveLength(2);
  const user=chat.find(message=>message.role==='user')!;
  const assistant=chat.find(message=>message.role==='assistant')!;
  expect(user.text).toBe('Bu proje ne yapıyor?');
  expect(user.source).toBe('chatgpt-plan');
  expect(user.status).toBe('completed');
  expect(assistant.text).toBe('4 kaynak dosya · 1 parça\n\n'+answer);
  expect(assistant.source).toBe('chatgpt-plan');
  expect(assistant.status).toBe('completed');
  expect(assistant.model).toBe('gpt-5.1');
  expect(assistant.error).toBeUndefined();
  expect(assistant.refs).toEqual(expect.arrayContaining([expect.objectContaining({path:'src/app.ts',line:1})]));

  const session=f.store.state.chatSessions?.[memoryKey(f.project)];
  expect(session?.threadId).toBe('thread-project');
  expect(session?.model).toBe('gpt-5.1');
  expect(session?.updatedAt).toBeTruthy();

  expect(f.events.some(event=>event.type==='status'&&event.status==='streaming')).toBe(true);
  expect(f.events.filter(event=>event.type==='delta').map(event=>event.delta).join('')).toBe('DOĞRULANMIŞ KAYNAK BULGULARI');
  const end=f.events.find(event=>event.type==='end')!;
  expect(end.status).toBe('completed');
  expect(JSON.stringify(end)).not.toContain(`${testSecret}`);

  const rpc=f.rpcs[0];
  const thread=rpc.calls.find(call=>call.method==='thread/start')!;
  expect(thread.params.cwd).toBe(f.project);
  expect(thread.params.permissions).toBe(READ_PROFILE);
  expect(thread.params.approvalPolicy).toBe('never');
  expect(thread.params.modelProvider).toBe('openai_chatgpt_plan');
  const turn=rpc.calls.find(call=>call.method==='turn/start')!;
  expect(turn.params.permissions).toBe(READ_PROFILE);
  expect(turn.params.approvalPolicy).toBe('never');
  expect(turn.params.input[0].text).toContain('Bu proje ne yapıyor?');
  expect(lastPrompt).toContain('=== src/app.ts');
  expect(lastPrompt).toContain('Salt okunur danışmansın');
  expect(lastPrompt).not.toContain(`${testSecret}`);
 });

 it('Durdur kısmi yanıtı kesilmiş olarak kaydeder ve süreci sonlandırır',async()=>{
  const f=setup();
  f.setup((rpc,threadId)=>{
   rpc.emitMessage({method:'item/agentMessage/delta',params:{threadId,delta:'Kısmi yanıt'}});
   rpc.handlers.set('turn/interrupt',()=>({}));
  },'gpt-5.1');
  const pending=f.manager.chat('Uzun bir analiz yap','issues');
  await waitFor(()=>f.events.some(event=>event.type==='delta'),'delta');
  expect(f.manager.stopChat()).toBe(true);
  await pending;
  const assistant=f.store.state.chat!.find(message=>message.role==='assistant')!;
  expect(assistant.status).toBe('interrupted');
  expect(assistant.text).toBe('Kısmi yanıt');
  expect(assistant.error).toBeFalsy();
  const end=f.events.at(-1)!;
  expect(end).toMatchObject({type:'end',status:'interrupted',messageId:assistant.id});
  expect(f.store.state.chatSessions?.[memoryKey(f.project)]).toBeUndefined();
  const rpc=f.rpcs[0];
  expect(rpc.calls.some(call=>call.method==='turn/interrupt')).toBe(true);
 });

 it('başarısız turu hatalı kaydeder, tokenı sızdırmaz ve hata fırlatır',async()=>{
  const f=setup();
  f.setup((rpc,threadId)=>{
   rpc.emitMessage({method:'item/agentMessage/delta',params:{threadId,delta:'Kısmi '}});
   rpc.emitMessage({method:'turn/completed',params:{threadId,turn:{status:'failed',error:{message:`401 Bearer ${testSecret}`}}}});
  },'gpt-5.1');
  const error=await f.manager.chat('Hata üret','chat').then(()=>undefined,reason=>reason);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).not.toContain(`${testSecret}`);
  const assistant=f.store.state.chat!.find(message=>message.role==='assistant')!;
  expect(assistant.status).toBe('failed');
  expect(assistant.error).toBe(true);
  expect(assistant.text).toContain('Kısmi');
  expect(assistant.text).toContain('Yanıt tamamlanamadı');
  expect(assistant.text).not.toContain(`${testSecret}`);
  expect(f.events.at(-1)?.status).toBe('failed');
  expect(JSON.stringify(f.events.at(-1))).not.toContain(`${testSecret}`);
  expect(f.store.state.chatSessions?.[memoryKey(f.project)]).toBeUndefined();
 });

 it('yeniden bağlanmayı ilerleme olarak yayınlar ve limit hatasını Türkçe kaydeder',async()=>{
  const f=setup();
  f.setup((rpc,threadId)=>{
   rpc.emitMessage({method:'error',params:{threadId,willRetry:true,error:{message:'Reconnecting... 2/5'}}});
   rpc.emitMessage({method:'error',params:{threadId,willRetry:false,error:{message:'stream disconnected before completion: The ChatGPT user has reached their Subscription Sharing usage limit.'}}});
  },'gpt-5.1');
  const error=await f.manager.chat('Limit testi','chat').then(()=>undefined,reason=>reason);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toContain('kullanım limiti doldu');
  expect((error as Error).message).not.toContain('Subscription Sharing');

  const retry=f.events.find(event=>event.type==='status'&&String(event.progress??'').includes('yeniden kuruluyor'));
  expect(retry?.progress).toBe('ChatGPT bağlantısı yeniden kuruluyor (2/5)…');
  const assistant=f.store.state.chat!.find(message=>message.role==='assistant')!;
  expect(assistant.status).toBe('failed');
  expect(assistant.error).toBe(true);
  expect(assistant.text).toContain('kullanım limiti doldu');
  expect(assistant.text).not.toContain('Subscription Sharing');
  expect(f.events.at(-1)?.status).toBe('failed');
  expect(f.store.state.chatSessions?.[memoryKey(f.project)]).toBeUndefined();
 });

 it('proje değişince geçmişi, kaynakları ve konuşma oturumunu ayırır',async()=>{
  const f=setup();
  let firstPrompt='';
  f.setup((rpc,threadId,text)=>{
   firstPrompt=firstPrompt||text;
   completeTurn(rpc,threadId,'Birinci proje yanıtı');
  },'gpt-5.1');
  await f.manager.chat('Birinci projeye özel soru','chat');
  const firstThread=f.store.state.chatSessions?.[memoryKey(f.project)]!.threadId;

  const secondProject=path.join(f.root,'second-project');fs.mkdirSync(path.join(secondProject,'src'),{recursive:true});
  fs.writeFileSync(path.join(secondProject,'src','other.ts'),'export const other=42;\n');
  f.manager.project.path=secondProject;f.store.state.settings.projectPath=secondProject;
  let secondPrompt='';
  f.setup((rpc,threadId,text)=>{
   secondPrompt=text;
   completeTurn(rpc,threadId,'İkinci proje yanıtı');
  },'gpt-5.1');
  await f.manager.chat('İkinci projeye soru','chat');

  expect(secondPrompt).toContain('İkinci projeye soru');
  expect(secondPrompt).toContain('src/other.ts');
  expect(secondPrompt).not.toContain('Birinci projeye özel soru');
  expect(secondPrompt).not.toContain('Birinci proje yanıtı');
  expect(secondPrompt).not.toContain('=== src/app.ts');
  const secondRpc=f.rpcs.at(-1)!;
  expect(secondRpc.calls.some(call=>call.method==='thread/start')).toBe(true);
  expect(secondRpc.calls.some(call=>call.method==='thread/resume')).toBe(false);
  expect(f.store.state.chatSessions?.[memoryKey(secondProject)]?.threadId).toBeTruthy();
  expect(f.store.state.chatSessions?.[memoryKey(secondProject)]?.threadId).not.toBe(firstThread);
  expect(f.store.state.chatSessions?.[memoryKey(f.project)]?.threadId).toBe(firstThread);
  expect(f.store.state.chat!.filter(message=>message.projectPath===f.project)).toHaveLength(2);
  expect(f.store.state.chat!.filter(message=>message.projectPath===secondProject)).toHaveLength(2);
  // The first project's unique question appears only in its own stored history.
  expect(firstPrompt).toContain('Birinci projeye özel soru');
 });

 it('tamamlanmış sohbet yanıtını geliştirme fikri olarak seçtirir',async()=>{
  const f=setup();
  f.setup((rpc,threadId)=>completeTurn(rpc,threadId,'Sepet toplamı gösterimi iyileştirilebilir.'),'gpt-5.1');
  await f.manager.chat('Ne iyileştirebiliriz?','plan');
  const assistant=f.store.state.chat!.find(message=>message.role==='assistant')!;
  f.manager.selectChatIdea(assistant.id,true);
  expect(f.store.state.chat!.find(message=>message.id===assistant.id)?.development).toBe(true);
  const reloaded=new Store(path.join(f.root,'state'));
  expect(reloaded.state.chat!.find(message=>message.id===assistant.id)?.development).toBe(true);
  f.store.state.chat!.push({id:randomUUID(),projectPath:f.project,role:'assistant',text:'hata',status:'failed',error:true,at:new Date().toISOString()});
  const failed=f.store.state.chat!.at(-1)!;
  expect(()=>f.manager.selectChatIdea(failed.id,true)).toThrow(/sohbet fikri bulunamadı/);
 });
});
