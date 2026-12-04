import {afterEach,describe,expect,it,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {Store} from '../electron/store';
import {ProjectOne} from '../electron/project-one';
import type {GatewayCapabilityView,GatewayModelView,GatewayQuotaView} from '../electron/gateway-manager';

const cleanups:(()=>void)[]=[];
const now=Date.parse('2026-11-22T10:00:00.000Z');
afterEach(()=>{for(const clean of cleanups.splice(0))clean();vi.useRealTimers();});

function capabilities():GatewayCapabilityView {
 return {contextWindow:32768,maxOutput:8192,toolCalling:true,vision:false,reasoning:true,streaming:true,batch:false,coding:null,longText:null,jsonReliability:'unverified'};
}
function quota(overrides:Partial<GatewayQuotaView>={}):GatewayQuotaView {
 return {rpm:null,tpm:null,rpd:null,tpd:null,concurrent:null,inputTokens:32768,outputTokens:8192,contextWindow:32768,inputReservation:null,outputReservation:null,quotaWaitMs:null,source:'unknown',reservationSource:'unknown',...overrides};
}
function model(id:string,quotaView:GatewayQuotaView=quota()):GatewayModelView {
 return {id,name:id,provider:'echo',upstream:id,protocol:null,compatibility:null,inferenceApproved:true,capabilities:capabilities(),quota:quotaView};
}
type GatewayChatFake=(body:{model:string;messages:unknown[];[key:string]:unknown})=>Promise<{data:unknown}>;
function setup(options:{models:GatewayModelView[];chat?:GatewayChatFake;store?:Store;root?:string}={models:[]}){
 vi.useFakeTimers();vi.setSystemTime(now);
 const root=options.root??path.resolve('.echo-director','package5-tests',randomUUID()),project=path.join(root,'project');
 fs.mkdirSync(path.join(project,'src'),{recursive:true});fs.writeFileSync(path.join(project,'src/a.js'),'source');
 cleanups.push(()=>fs.rmSync(root,{recursive:true,force:true}));
 const store=options.store??new Store(path.join(root,'state'));
 store.state.settings.projectPath=project;
 const manager=new ProjectOne(store,()=>{},root,undefined,async()=>options.models,options.chat,()=>[]);
 manager.project.exists=true;manager.connection.limit='available';
 vi.spyOn(manager as any,'ready').mockResolvedValue(undefined);
 vi.spyOn(manager,'verifyIsolation').mockResolvedValue(true);
 return {root,project,store,manager};
}
const response=(payload:unknown)=>({data:{choices:[{message:{content:JSON.stringify(payload)}}]}});
const schema=z.object({ok:z.boolean()});

describe('ProjectOne · v0.7 PAKET 5 akıllı kuyruk',()=>{
 it('her Gateway model çağrısını kalıcı iş olarak kaydeder',async()=>{
  const calls:string[]=[];
  const f=setup({models:[model('m1')],chat:async body=>{calls.push(body.model);return response({ok:true});}});
  const result=await (f.manager as any).analyzeAutomatic('Kısa analiz','Kısa bir metni analiz et.',schema);
  expect(result).toEqual({ok:true});
  expect(calls).toEqual(['m1']);
  const jobs=f.store.state.scheduler?.jobs??[];
  expect(jobs).toHaveLength(1);
  expect(jobs[0]).toMatchObject({status:'Completed',modelId:'m1',kind:'simple-text',taskId:expect.any(String)});
  expect(jobs[0]?.reservation).toMatchObject({source:'unknown',atomic:false,rpm:null,tpm:null,rpd:null,tpd:null,concurrent:null});
 });

 it('kota doluyken model çağrısı yapmadan işi bekletir',async()=>{
  const calls:string[]=[];
  const exhausted=model('m1',quota({rpm:60,rpmRemaining:0,quotaWaitMs:1500,source:'model-capabilities',reservationSource:'gateway-headers'}));
  const f=setup({models:[exhausted],chat:async body=>{calls.push(body.model);return response({ok:true});}});
  await expect((f.manager as any).analyzeAutomatic('Kısa analiz','Kısa bir metni analiz et.',schema)).rejects.toThrow(/QUOTA_EXCEEDED/);
  expect(calls).toHaveLength(0);
  const job=f.store.state.scheduler?.jobs[0];
  expect(job?.status).toBe('Waiting for Quota');
  expect(job?.waitReason).toMatch(/rpm/);
  const task=f.store.state.tasks.find(item=>item.title==='Kısa analiz');
  expect(task?.status).toBe('Waiting for Credits');
 });

 it('429 Retry-After süresini uygular ve aynı isteği tekrar göndermez',async()=>{
  let calls=0;
  const f=setup({models:[model('m1')],chat:async()=>{calls++;const error=Object.assign(new Error('429 Too Many Requests'),{code:'QUOTA_EXCEEDED',status:429,retryAt:now+42_000});throw error;}});
  await expect((f.manager as any).analyzeAutomatic('Kısa analiz','Kısa bir metni analiz et.',schema)).rejects.toThrow(/429/);
  expect(calls).toBe(1);
  const job=f.store.state.scheduler?.jobs[0];
  expect(job?.status).toBe('Retry Pending');
  expect(job?.availableAt).toBe(now+42_000);
  expect(job?.failureKind).toBe('minute-quota');
 });

 it('yeniden açılışta yarım kalan işi kurtarır',async()=>{
  const f=setup({models:[model('m1')],chat:async()=>response({ok:true})});
  const job=f.manager.scheduler.enqueue({projectPath:f.project,goal:'Yarım kalan görev',kind:'activeStage'},now);
  await f.manager.scheduler.admit(job.id,now);
  expect(f.store.state.scheduler?.jobs[0]?.status).toBe('Processing');
  const reopened=new ProjectOne(f.store,()=>{},f.root);
  reopened.recoverScheduler();
  expect(f.store.state.scheduler?.jobs[0]?.status).toBe('Retry Pending');
  expect(f.store.state.scheduler?.jobs[0]?.reservation?.releasedAt).toBeTruthy();
 });
});
