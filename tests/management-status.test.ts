import {describe,expect,it} from 'vitest';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ManagementPanel} from '../src/management-panel';
import {
 managementDevelopment,managementGateway,managementRepair,managementRoadmap,managementStatus,managementTaskCounts
} from '../src/management-status';
import type {Snapshot} from '../src/shared';

const fixture=(overrides:Record<string,unknown>={})=>({
 project:{path:'/fixture/project',name:'Fixture',exists:true,plan:{commands:[]},profile:{kinds:[],markers:[],subprojects:[],warnings:[]}},
 state:{tasks:[],settings:{},workflow:null,activeTaskId:null},
 connection:{connected:false,message:'',cliVersion:''},
 approval:null,activeTaskId:null,
 ...overrides
} as unknown as Snapshot);

function jobs(...statuses:string[]){
 return statuses.map((status,index)=>({
  id:'job-'+index,projectPath:'/fixture/project',goal:'g',kind:'development',priority:1,
  modelId:null,status,createdAt:'2026-01-01T00:00:00.000Z',updatedAt:'2026-01-01T00:00:00.000Z',
  availableAt:0,attempts:0,maxAttempts:3,inputTokens:0,outputTokens:0
 }));
}

describe('PAKET 9 · Akıllı yönetim paneli gerçek durum türevi',()=>{
 it('görev sayaçlarını kayıtlı işlerden okur, tasarım örneğini kullanmaz',()=>{
  const data=fixture({state:{tasks:[],settings:{},scheduler:{jobs:jobs('Queued','Queued','Processing','Waiting for Quota','Completed','Completed','Completed','Failed','Retry Pending','Cancelled'),updatedAt:'2026-01-01T00:00:00.000Z'}}});
  const counts=managementTaskCounts(data);
  expect(counts).toEqual({queued:2,processing:1,waitingForQuota:1,completed:3,failed:1,retryPending:1,cancelled:1,total:10});
  expect([counts.queued,counts.processing,counts.waitingForQuota,counts.completed]).not.toEqual([4,1,2,18]);
  expect(managementTaskCounts(fixture()).total).toBe(0);
 });

 it('Gateway kota alanlarını yalnızca gerçek kayıttan okur; eksik alan Bilinmiyor kalır',()=>{
  const quota={rpm:60,tpm:null,rpd:null,tpd:1000,concurrent:null,inputTokens:null,outputTokens:null,contextWindow:4096,inputReservation:null,outputReservation:null,quotaWaitMs:null,source:'model-capabilities',reservationSource:'unknown'};
  const model={id:'opencode/big-pickle',name:'Big Pickle',provider:'opencode',upstream:'',protocol:null,compatibility:null,inferenceApproved:true,
   capabilities:{contextWindow:4096,maxOutput:1024,toolCalling:null,vision:null,reasoning:null,streaming:null,batch:null,coding:null,longText:null,jsonReliability:'unverified'},quota};
  const data=fixture({
   state:{tasks:[],settings:{openCodeModel:'opencode/big-pickle'}},
   gateway:{enabled:true,status:'connected',models:[model],quotaNote:'x-echo başlıklarından okundu'},
   healing:{enabled:true,repairModel:'opencode/big-pickle',status:null,incidents:[]}
  });
  const view=managementGateway(data);
  expect(view.label).toBe('Bağlı');
  expect(view.repairModel).toBe('opencode/big-pickle');
  expect(view.models[0]?.selected).toBe(true);
  const lines=view.models[0]?.quota??[];
  expect(lines.find(line=>line.label==='RPM')).toMatchObject({value:'60',known:true});
  expect(lines.find(line=>line.label==='TPM')).toMatchObject({value:'Bilinmiyor',known:false});
  expect(lines.find(line=>line.label==='Eşzamanlı')).toMatchObject({value:'Bilinmiyor',known:false});
  expect(lines.length).toBe(8);
  expect(managementGateway(fixture()).label).toBe('Yapılandırılmadı');
 });

 it('Gateway bloğu daraltılabilir ve tam model adı Gateway kaydından gelir',()=>{
  const quota={rpm:null,tpm:null,rpd:null,tpd:null,concurrent:null,inputTokens:null,outputTokens:null,contextWindow:32768,inputReservation:null,outputReservation:null,quotaWaitMs:null,source:'model-capabilities',reservationSource:'unknown'};
  const model={id:'gateway-model-1',name:'Gemini',provider:'google',upstream:'google/gemini-3.8-flash',protocol:null,compatibility:null,inferenceApproved:true,
   capabilities:{contextWindow:32768,maxOutput:8192,toolCalling:null,vision:null,reasoning:null,streaming:null,batch:null,coding:null,longText:null,jsonReliability:'unverified'},quota};
  const data=fixture({
   state:{tasks:[],settings:{openCodeModel:'gateway-model-1'}},
   gateway:{enabled:true,status:'connected',client:'codex-cli',models:[model],quotaNote:'yerel Gateway kaydı'}
  });
  expect(managementGateway(data).models[0]?.fullName).toBe('google/gemini-3.8-flash');
  const html=renderToStaticMarkup(createElement(ManagementPanel,{data}));
  expect(html).toContain('<details');
  expect(html).toContain('class="management-block management-collapsible"');
  expect(html).toContain('Gateway ve model durumu');
  expect(html).toContain('google/gemini-3.8-flash');
  expect(html).toContain('management-collapse-meta');
 });

 it('yol haritası sayılarını kapsam ve tamamlama denetiminden türetir',()=>{
  const data=fixture({project:{path:'/fixture/project'},state:{tasks:[],settings:{},automatic:{projectPath:'/fixture/project',current:1,stages:[{title:'A'},{title:'B'}],
   coverage:{requirements:[
    {requirementId:'REQ-1',text:'a',stageIds:['s1'],status:'covered'},
    {requirementId:'REQ-2',text:'b',stageIds:[],status:'missing'}
   ],stages:[{stageId:'s1',title:'A',requirementIds:['REQ-1'],outOfScope:false}],missingRequirementIds:['REQ-2'],ambiguousRequirementIds:[],outOfScopeStageIds:[],acceptable:false},
   completionAudit:{items:[],verifiedRequirementIds:['REQ-1'],appliedUnverifiedRequirementIds:['REQ-3'],notStartedRequirementIds:['REQ-2'],acceptable:false}}}});
  const view=managementRoadmap(data);
  expect(view).toMatchObject({available:true,total:2,placed:1,missing:1,completed:2,verified:1,advisory:false});
  expect(managementRoadmap(fixture()).available).toBe(false);
 });

 it('tüm gereksinimler tüm aşamalara eşleşirse danışman kapsamı olarak işaretler',()=>{
  const data=fixture({project:{path:'/fixture/project'},state:{tasks:[],settings:{},automatic:{projectPath:'/fixture/project',current:0,stages:[{title:'A'},{title:'B'}],
   coverage:{requirements:[{requirementId:'REQ-1',text:'a',stageIds:['s1','s2'],status:'covered'}],stages:[{stageId:'s1',title:'A',requirementIds:[],outOfScope:false},{stageId:'s2',title:'B',requirementIds:[],outOfScope:false}],missingRequirementIds:[],ambiguousRequirementIds:[],outOfScopeStageIds:[],acceptable:true}}}});
  expect(managementRoadmap(data).advisory).toBe(true);
 });

 it('geliştirme izlemesinde paket, görev, test, onarım ve Git kayıtları gerçek alanlardan gelir',()=>{
  const task={id:'task-1',title:'Gerçek görev',results:[{name:'tests',passed:true,status:'passed',at:'2026-01-02T00:00:00.000Z',attempt:1}],updatedAt:'2026-01-02T00:00:00.000Z'};
  const data=fixture({
   state:{tasks:[task],settings:{openCodeModel:'opencode/big-pickle'},workflow:{taskId:'task-1'},
    scheduler:{jobs:[{...jobs('Processing')[0],inputTokens:1200,outputTokens:300}],updatedAt:'2026-01-01T00:00:00.000Z'},
    orchestration:{currentPackage:9,requirements:{count:1,ids:[],fingerprint:''}}},
   activeTaskId:'task-1',
   healing:{enabled:true,repairModel:'opencode/big-pickle',status:null,incidents:[],progress:{summary:'Big Pickle onarımı tamamlandı',phase:'completed',updatedAt:'2026-01-03T00:00:00.000Z',files:[],checks:[],events:[],logs:[]}},
   releaseGate:{status:'pushed',commit:{hash:'abcdef1234567890',files:[],message:'paket 8',token:'t',branch:'main',at:'2026-01-04T00:00:00.000Z'},push:{branch:'main',remote:'/backup/repo.git',token:'t',at:'2026-01-04T00:00:00.000Z'}}
  });
  const view=managementDevelopment(data);
  expect(view.activePackage).toBe('Paket 9');
  expect(view.activeTask).toBe('Gerçek görev');
  expect(view.model).toBe('opencode/big-pickle');
  expect(view.context).toBe('1500 token (görev kaydı)');
  expect(view.lastTest).toContain('1/1 başarılı');
  expect(view.lastRepair).toContain('Big Pickle');
  expect(view.gitCommit).toContain('abcdef12');
  expect(view.gitPush).toContain('/backup/repo.git');
  const empty=managementDevelopment(fixture());
  expect(empty.activePackage).toBe('—');
  expect(empty.gitCommit).toBe('—');
 });

 it('Gateway kapasitesi kaydı varsa bağlam tüketimini gerçek kapasiteden gösterir',()=>{
  const data=fixture({project:{path:'/fixture/project'},state:{tasks:[],settings:{},automatic:{projectPath:'/fixture/project',current:0,stages:[{title:'A'}],
   intelligent:{planId:'p',originalGoal:'g',summary:'s',capacity:{source:'gateway',modelId:'opencode/big-pickle',contextWindow:128000,maxOutput:8192},warnings:[],plan:null,context:null}}}});
  const view=managementDevelopment(data);
  expect(view.context).toContain('128000 bağlam');
  expect(view.context).toContain('8192 çıkış');
  expect(view.contextSource).toBe('Gateway kapasitesi');
 });

 it('otomatik onarım kayıtlarını hata, kaynak, analiz, dosya, test ve geri alma alanlarına ayırır',()=>{
  const data=fixture({healing:{enabled:true,repairModel:'opencode/big-pickle',rollbackAvailable:true,status:null,
   incidents:[{id:'i1',at:'2026-01-01T00:00:00.000Z',source:'renderer',message:'Renderer hatası',status:'open'}],
   progress:{id:'p1',phase:'analyzing',summary:'Big Pickle analizi sürüyor',stage:'kaynak taraması',updatedAt:'2026-01-01T00:00:00.000Z',
    files:['src/app.ts'],checks:[{name:'Node testleri',status:'passed',detail:'614 test'}],events:[],logs:[]}}});
  const view=managementRepair(data);
  expect(view).toMatchObject({available:true,error:'Big Pickle analizi sürüyor',source:'renderer',rollback:'Kullanılabilir',files:['src/app.ts']});
  expect(view.analysis).toContain('Analiz ediliyor');
  expect(view.analysis).toContain('opencode/big-pickle');
  expect(view.checks[0]).toMatchObject({name:'Node testleri',status:'passed',detail:'614 test'});
  expect(managementRepair(fixture()).available).toBe(false);
 });

 it('tüm bölümler tek bir gerçek durum görünümünde birleşir',()=>{
  const view=managementStatus(fixture());
  expect(Object.keys(view).sort()).toEqual(['development','e2e','gateway','repair','roadmap','tasks']);
 });
});
