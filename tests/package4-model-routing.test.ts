import {afterEach,describe,expect,it,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {Store} from '../electron/store';
import {ProjectOne} from '../electron/project-one';
import type {GatewayCapabilityView,GatewayModelView,GatewayQuotaView} from '../electron/gateway-manager';

const cleanups:(()=>void)[]=[];
afterEach(()=>{for(const clean of cleanups.splice(0))clean();vi.useRealTimers();});

function capabilities(overrides:Partial<GatewayCapabilityView>={}):GatewayCapabilityView {
 return {contextWindow:32768,maxOutput:8192,toolCalling:true,vision:false,reasoning:true,streaming:true,batch:false,coding:null,longText:null,jsonReliability:'unverified',...overrides};
}
function quota(overrides:Partial<GatewayQuotaView>={}):GatewayQuotaView {
 return {rpm:null,tpm:null,rpd:null,tpd:null,concurrent:null,inputTokens:32768,outputTokens:8192,contextWindow:32768,inputReservation:null,outputReservation:null,quotaWaitMs:null,source:'model-capabilities',reservationSource:'unknown',...overrides};
}
function model(id:string,overrides:Partial<GatewayModelView>={}):GatewayModelView {
 return {id,name:id,provider:'echo',upstream:id,protocol:null,compatibility:null,inferenceApproved:true,capabilities:capabilities(),quota:quota(),...overrides};
}
type GatewayChatFake=(body:{model:string;messages:unknown[];[key:string]:unknown})=>Promise<{data:unknown}>;
function setup(options:{models:GatewayModelView[];chat?:GatewayChatFake}={models:[]}){
 vi.useFakeTimers();
 const root=path.resolve('.echo-director','package4-tests',randomUUID()),project=path.join(root,'project');
 fs.mkdirSync(path.join(project,'src'),{recursive:true});
 fs.writeFileSync(path.join(project,'src/a.js'),'source');
 cleanups.push(()=>fs.rmSync(root,{recursive:true,force:true}));
 const store=new Store(path.join(root,'state'));
 store.state.settings.projectPath=project;
 const manager=new ProjectOne(store,()=>{},root,undefined,async()=>options.models,options.chat,()=>[]);
 manager.project.exists=true;manager.connection.limit='available';
 vi.spyOn(manager as any,'ready').mockResolvedValue(undefined);
 vi.spyOn(manager,'verifyIsolation').mockResolvedValue(true);
 return {root,project,store,manager};
}
const roadmap={goal:'Gerçek kaynaklara dayanan bir geliştirme hedefi.',summary:'Yerel test yol haritası.',stages:[{title:'Tek aşama',goal:'Kaynak değişikliğini gerçek testlerle uygula.',scope:['src/a.js'],criteria:['Değişiklik kaynakta uygulanır.']}]};
const gatewayResponse=(payload:unknown)=>({data:{choices:[{message:{content:JSON.stringify(payload)}}]}});

describe('ProjectOne · v0.7 PAKET 4 model yönlendirme',()=>{
 it('aşamaları Gateway yeteneklerine göre yerel olarak yönlendirir, model çağrısı yapmaz',async()=>{
  const small=model('small',{capabilities:capabilities({contextWindow:32768}),quota:quota({contextWindow:32768,inputTokens:32768})});
  const large=model('large',{capabilities:capabilities({contextWindow:200000}),quota:quota({contextWindow:200000,inputTokens:200000,source:'opencode-profile'})});
  const f=setup({models:[large,small]});
  await f.manager.prepareAutomatic('Kısa bir metin düzeltmesi yap.','focused');
  const routing=f.store.state.automatic?.stages[0]?.routing;
  expect(routing?.route.selectedModelId).toBe('small');
  expect(routing?.route.source).toBe('gateway-catalog');
  expect(routing?.route.acceptable).toBe(true);
 });

 it('Director analizini Gateway kataloğundan seçilen modelle çağırır',async()=>{
  const small=model('small');
  const large=model('large',{capabilities:capabilities({contextWindow:200000}),quota:quota({contextWindow:200000,inputTokens:200000,source:'opencode-profile'})});
  const calls:{model:string;messages:unknown[];[key:string]:unknown}[]=[];
  const f=setup({models:[small,large],chat:async body=>{calls.push(body);return gatewayResponse(roadmap);}});
  await f.manager.prepareAutomatic('Projeyi gerçek kaynaklarından analiz et ve yol haritası çıkar.','roadmap');
  expect(calls.length).toBe(1);
  expect(calls[0]?.model).toBe('large');
  expect(f.store.state.automatic?.stages[0]?.routing?.route.selectedModelId).toBeTruthy();
 });

 it('kota hatasını sınıflandırır, uygun alternatifi kaydeder ve aynı isteği tekrar göndermez',async()=>{
  const failed=model('aaa-failed'),alternative=model('zzz-alternative');
  let calls=0;
  const f=setup({models:[failed,alternative],chat:async()=>{calls++;const error=new Error('QUOTA_EXCEEDED: günlük kota doldu') as Error&{code:string;status:number;retryAt:number;constraints:string[]};error.code='QUOTA_EXCEEDED';error.status=429;error.retryAt=Date.now()+24*3600_000;error.constraints=['rpd'];throw error;}});
  await expect((f.manager as any).analyzeAutomatic('Kısa metin analizi','Kısa bir metni analiz et.',z.object({ok:z.boolean()}))).rejects.toThrow(/QUOTA_EXCEEDED/);
  expect(calls).toBe(1);
  const task=f.store.state.tasks.find(item=>item.title==='Kısa metin analizi');
  expect(task?.routing?.failure?.kind).toBe('daily-quota');
  expect(task?.routing?.action).toBe('switch');
  expect(task?.routing?.alternativeModelId).toBe('zzz-alternative');
 });
});
