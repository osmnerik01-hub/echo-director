import {describe,expect,it} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Store} from '../electron/store';
import {ProjectOne} from '../electron/project-one';
import {resetProjectState} from '../electron/project-reset';
import {memoryKey,seedMemory} from '../electron/memory';
import {removeOpenCodeSessions} from '../electron/opencode';

function workspace(name:string){
 const base=path.resolve('.echo-director','project-reset-tests',name+'-'+randomUUID());
 const project=path.join(base,'project'),other=path.join(base,'other-project'),app=path.join(base,'app');
 fs.mkdirSync(project,{recursive:true});fs.mkdirSync(other,{recursive:true});fs.mkdirSync(app,{recursive:true});
 return {base,project,other,app};
}
const now=()=>new Date().toISOString();

describe('Proje oturumlarını ve hafızasını sıfırlama',()=>{
 it('yalnız hedef projenin Director verisini ve yönetilen dosyalarını siler',()=>{
  const f=workspace('state');
  const target=randomUUID(),other=randomUUID();
  const runsRoot=path.join(f.app,'.echo-director','runs');
  const attachmentsRoot=path.join(f.app,'.echo-director','attachments');
  const targetRun=path.join(runsRoot,target),otherRun=path.join(runsRoot,other),outsideRun=path.join(f.base,'outside',target);
  const targetEvidence=path.join(f.project,'.echo-director','evidence',target),otherEvidence=path.join(f.project,'.echo-director','evidence',other);
  const targetAttachment=path.join(attachmentsRoot,randomUUID()+'.png'),otherAttachment=path.join(attachmentsRoot,randomUUID()+'.png');
  for(const dir of [targetRun,otherRun,outsideRun,targetEvidence,otherEvidence,attachmentsRoot])fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(targetEvidence,'shot.png'),'target');fs.writeFileSync(path.join(otherEvidence,'shot.png'),'other');
  fs.writeFileSync(targetAttachment,'target');fs.writeFileSync(otherAttachment,'other');
  const state:any={
   tasks:[
    {id:target,title:'Hedef',prompt:'Hedef',status:'Completed',createdAt:now(),updatedAt:now(),logs:[],attempts:0,projectPath:f.project,runPath:targetRun,attachments:[{id:randomUUID(),name:'shot.png',path:targetAttachment,image:true}]},
    {id:other,title:'Diğer',prompt:'Diğer',status:'Completed',createdAt:now(),updatedAt:now(),logs:[],attempts:0,projectPath:f.other,runPath:otherRun,attachments:[{id:randomUUID(),name:'shot.png',path:otherAttachment,image:true}]},
    {id:randomUUID(),title:'Dış',prompt:'Dış',status:'Completed',createdAt:now(),updatedAt:now(),logs:[],attempts:0,projectPath:f.project,runPath:outsideRun}
   ],
   workflow:{projectPath:f.project,taskId:target,directorTaskIds:[]},
   automatic:{projectPath:f.project,stages:[{taskId:target}]},
   orchestration:{projectPath:f.project},
   projectWork:{[memoryKey(f.project)]:{workflow:{projectPath:f.project,taskId:target}}, [memoryKey(f.other)]:{workflow:{projectPath:f.other,taskId:other}}},
   memories:{[memoryKey(f.project)]:seedMemory(f.project),[memoryKey(f.other)]:seedMemory(f.other)},
   openCodeSessions:{[memoryKey(f.project)]:{id:'ses_target',projectPath:f.project,createdAt:now(),updatedAt:now(),turns:2},[memoryKey(f.other)]:{id:'ses_other',projectPath:f.other,createdAt:now(),updatedAt:now(),turns:1}},
   chatSessions:{[memoryKey(f.project)]:{threadId:'thread-target',updatedAt:now()},[memoryKey(f.other)]:{threadId:'thread-other',updatedAt:now()}},
   chat:[{id:randomUUID(),projectPath:f.project,role:'user',text:'Hedef',at:now()},{id:randomUUID(),projectPath:f.other,role:'user',text:'Diğer',at:now()}],
   scheduler:{updatedAt:now(),jobs:[{projectPath:f.project,taskId:target},{projectPath:f.other,taskId:other}]},
   creditWait:{taskId:target,attempts:0,nextCheckAt:Date.now(),deadline:Date.now()+60000}
  };
  const result=resetProjectState(state,f.project,f.app);
  expect(result).toMatchObject({removedTasks:2,removedRuns:1,removedEvidence:1,removedAttachments:1,memoryCleared:true,chatCleared:1,sessionCleared:true,schedulerCleared:1});
  expect(state.tasks.map((task:any)=>task.id)).toEqual([other]);
  expect(state.workflow).toBeUndefined();
  expect(state.automatic).toBeUndefined();
  expect(state.orchestration).toBeUndefined();
  expect(state.projectWork[memoryKey(f.project)]).toBeUndefined();
  expect(state.projectWork[memoryKey(f.other)]).toBeDefined();
  expect(state.memories[memoryKey(f.project)]).toBeUndefined();
  expect(state.memories[memoryKey(f.other)]).toBeDefined();
  expect(state.openCodeSessions[memoryKey(f.project)]).toBeUndefined();
  expect(state.openCodeSessions[memoryKey(f.other)]).toBeDefined();
  expect(state.chatSessions[memoryKey(f.project)]).toBeUndefined();
  expect(state.chatSessions[memoryKey(f.other)]).toBeDefined();
  expect(state.chat.map((message:any)=>message.projectPath)).toEqual([f.other]);
  expect(state.scheduler.jobs).toEqual([{projectPath:f.other,taskId:other}]);
  expect(state.creditWait).toBeUndefined();
  expect(fs.existsSync(targetRun)).toBe(false);
  expect(fs.existsSync(targetEvidence)).toBe(false);
  expect(fs.existsSync(targetAttachment)).toBe(false);
  expect(fs.existsSync(otherRun)).toBe(true);
  expect(fs.existsSync(otherEvidence)).toBe(true);
  expect(fs.existsSync(otherAttachment)).toBe(true);
  expect(fs.existsSync(outsideRun)).toBe(true);
 });

 it('OpenCode oturumlarını siler ve kalıcı proje kaydını kaldırır',async()=>{
  const f=workspace('manager');
  const store=new Store(path.join(f.app,'data'));
  const manager=new ProjectOne(store,()=>{},f.app);
  manager.project.path=f.project;manager.project.exists=true;
  const task=store.create('Hedef görev','Hedef görev');
  Object.assign(task,{projectPath:f.project,status:'Completed'});
  store.state.memories={[memoryKey(f.project)]:seedMemory(f.project),[memoryKey(f.other)]:seedMemory(f.other)};
  store.state.openCodeSessions={[memoryKey(f.project)]:{id:'ses_target',projectPath:f.project,model:'opencode/big-pickle',createdAt:now(),updatedAt:now(),turns:2},[memoryKey(f.other)]:{id:'ses_other',projectPath:f.other,createdAt:now(),updatedAt:now(),turns:1}};
  store.state.chatSessions={[memoryKey(f.project)]:{threadId:'thread-target',updatedAt:now()},[memoryKey(f.other)]:{threadId:'thread-other',updatedAt:now()}};
  store.state.chat=[{id:randomUUID(),projectPath:f.project,role:'user',text:'Hedef',at:now()},{id:randomUUID(),projectPath:f.other,role:'user',text:'Diğer',at:now()}];
  store.state.workflow={id:randomUUID(),projectPath:f.project,simulated:false,scenario:'success',phase:'Paused',summary:'Test',startedAt:now(),deadline:Date.now()+60000,maxTasks:1,completedTasks:0,directorTaskIds:[]};
  store.save();
  const record=path.join(f.app,'data','projects',memoryKey(f.project));
  expect(fs.existsSync(record)).toBe(true);
  const calls:string[]=[];
  const result=await manager.resetProjectMemory(async(cwd,additionalIds)=>{calls.push(cwd,...(additionalIds??[]));return {found:2,deleted:2,failed:0};});
  expect(calls).toEqual([f.project,'ses_target']);
  expect(result).toMatchObject({removedTasks:1,openCodeSessionsFound:2,openCodeSessionsDeleted:2,openCodeSessionFailures:0,memoryCleared:true,sessionCleared:true});
  expect(store.state.tasks.some(item=>item.id===task.id)).toBe(false);
  expect(store.state.workflow).toBeUndefined();
  expect(store.state.memories?.[memoryKey(f.project)]).toBeUndefined();
  expect(store.state.memories?.[memoryKey(f.other)]).toBeDefined();
  expect(store.state.openCodeSessions?.[memoryKey(f.project)]).toBeUndefined();
  expect(store.state.openCodeSessions?.[memoryKey(f.other)]).toBeDefined();
  expect(store.state.chat?.some(message=>message.projectPath===f.project)).toBe(false);
  expect(store.state.chat?.some(message=>message.projectPath===f.other)).toBe(true);
  expect(fs.existsSync(record)).toBe(false);
  const reloaded=new Store(path.join(f.app,'data'));
  expect(reloaded.state.memories?.[memoryKey(f.project)]).toBeUndefined();
  expect(reloaded.state.memories?.[memoryKey(f.other)]).toBeDefined();
  expect(reloaded.state.chat?.some(message=>message.projectPath===f.project)).toBe(false);
 });

 it('bir OpenCode oturumunun hatası diğer oturumları durdurmaz',async()=>{
  const seen:string[]=[];
  const result=await removeOpenCodeSessions(['ses_a','ses_b','ses_a',''],async id=>{seen.push(id);if(id==='ses_b')throw Error('silinemedi');});
  expect(seen).toEqual(['ses_a','ses_b']);
  expect(result).toEqual({found:2,deleted:1,failed:1});
 });
});
