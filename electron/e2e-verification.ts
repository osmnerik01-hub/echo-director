import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {initialState} from './store.js';
import {planIntelligentTasks,verifyTaskOutput,type IntelligentPlan} from './intelligent-task-planner.js';
import {extractUserRequirements} from './requirements-extractor.js';
import {auditRoadmapCoverage,reviseRoadmapCoverage,type CoverageStage} from './roadmap-coverage.js';
import {classifyFailure,rerouteAfterFailure,routeModel,type RoutingRequest} from './model-router.js';
import {DevelopmentScheduler,type SchedulerHost} from './development-scheduler.js';
import {repairModel,prepareRepair,activateRepair,rollbackRepair} from './healing-repair.js';
import type {HealingConfig} from './healing-io.js';
import type {GatewayModelView} from './gateway-manager.js';
import {inspectProject} from './project-profile.js';
import {readonlyAnalysis} from './readonly-analysis.js';
import type {
 E2EFlowStepView,E2EQualityMetricsView,E2EScenarioView,E2EVerificationView,State
} from '../src/shared.js';

/**
 * PAKET 10 — uçtan uca yerel doğrulama.
 *
 * Gerçek motorlar, gerçek yerel kayıtlarla çalıştırılır; sağlayıcı/model
 * çağrısı yapılmaz. Gerçek uygulama ve Git kanıtları bu modüle dışarıdan
 * verilir; simülasyon sonucu gerçek kanıt gibi etiketlenmez.
 */
export type E2EScenarioId=
 'long-request'|'many-requirements'|'missing-roadmap'|'minute-quota'|'daily-quota'|
 'gateway-disconnect'|'wrong-output'|'code-error'|'repair-failure'|'app-close'|
 'real-app'|'git-commit'|'git-push';

export interface E2EScenarioResult extends E2EScenarioView {id:E2EScenarioId}
export interface E2EEvidence {ok:boolean;detail:string;source:string;durationMs?:number}
export interface E2EQualityMetrics extends E2EQualityMetricsView {}
export interface E2EVerificationReport extends E2EVerificationView {
 scenarios:E2EScenarioResult[];
}

export const e2eScenarioIds:E2EScenarioId[]=[
 'long-request','many-requirements','missing-roadmap','minute-quota','daily-quota',
 'gateway-disconnect','wrong-output','code-error','repair-failure','app-close',
 'real-app','git-commit','git-push'
];
const scenarioLabels:Record<E2EScenarioId,string>={
 'long-request':'Çok uzun geliştirme isteği otomatik parçalanıyor',
 'many-requirements':'Çok sayıda gereksinim eksiksiz yol haritasına dönüşüyor',
 'missing-roadmap':'Eksik yol haritası tespit edilip düzeltiliyor',
 'minute-quota':'Dakika kotasında bekleniyor ve uygun yönlendirme yapılıyor',
 'daily-quota':'Günlük kotada alternatif veya bekleme uygulanıyor',
 'gateway-disconnect':'Gateway bağlantısı kesilince görev korunuyor',
 'wrong-output':'Yanlış JSON çıktısı reddedilip kontrollü onarıma yönlendiriliyor',
 'code-error':'Kod geliştirme hatası Big Pickle ile onarılıyor',
 'repair-failure':'Başarısız onarımda önceki sürüm korunuyor',
 'app-close':'Uygulama kapanınca görev kaldığı yerden sürüyor',
 'real-app':'Gerçek uygulama işlevsel doğrulaması',
 'git-commit':'Paket bazlı Git commit',
 'git-push':'Doğru remote ve branch yayını'
};

/** Gerçekçi, çok uzun ve yüz ayrı gereksinimli oyun geliştirme hedefi. */
export function realisticGameGoal():string{
 const themes=[
  'Oyun motoru ve sahne yaşam döngüsü altyapısı kurulsun',
  'Karakter hareketi, zıplama ve animasyon geçişleri çalışsın',
  'Düşman yapay zekâsı mesafe ve görüş alanına göre tepki versin',
  'Bölüm, harita ve arena tasarımı veri dosyalarından yüklensin',
  'Yetenek ağacı, envanter ve kayıt sistemi kalıcı olsun',
  'Menü, HUD ve ayar ekranları erişilebilir ve tutarlı olsun',
  'Ses, müzik ve efektler sahne durumlarına göre yönetilsin',
  'Test, performans ve hata doğrulama komutları gerçek çıktı üretsin',
  'Derleme, sürüm, Git commit ve push akışı paket bazlı çalışsın',
  'Görev kayıtları kapanma ve yeniden açılmalarda korunsun'
 ];
 const lines=Array.from({length:100},(_,index)=>
  `${index+1}) ${themes[index%themes.length]} · doğrulama kaydı ${String(index+1).padStart(3,'0')}.`);
 return ['Gerçekçi, çok uzun ve yüz gereksinimli oyun geliştirme hedefi:',...lines].join('\n');
}

function schedulerHost():{host:SchedulerHost;state:State}{
 const state=initialState();return {host:{state,save(){}},state};
}
/**
 * Yalnızca bu doğrulama için sağlanan Gateway başlık kaydı. Bitişik kodda
 * varsayılan kota tablosu yoktur; değerler production kaynağı olarak sunulmaz.
 */
function fixtureModel(id:string):GatewayModelView{
 const capabilities={contextWindow:32768,maxOutput:8192,toolCalling:true,vision:false,reasoning:true,streaming:true,batch:false,coding:null,longText:null,jsonReliability:'unverified' as const};
 const quota={rpm:60,tpm:1_000_000,rpd:100,tpd:1000,concurrent:2,inputTokens:32768,outputTokens:8192,contextWindow:32768,inputReservation:null,outputReservation:null,quotaWaitMs:null,source:'model-capabilities' as const,reservationSource:'gateway-headers' as const};
 return {id,name:id,provider:'echo',upstream:id,protocol:null,compatibility:null,inferenceApproved:true,capabilities,quota};
}
function routingRequest():RoutingRequest{return {goal:realisticGameGoal().slice(0,400),kind:'error-repair'};}

interface RepairFixture {root:string;config:HealingConfig;previous:string|null}
function repairFixture(workspace:string):RepairFixture{
 const root=path.resolve(workspace,'.echo-director','e2e-verification',randomUUID());
 const previous=randomUUID();
 for(const dir of ['electron','src','tests','node_modules/typescript/bin','dist','dist-electron/electron'])fs.mkdirSync(path.join(root,dir),{recursive:true});
 fs.writeFileSync(path.join(root,'electron/main.ts'),'export const original=true;\n');
 fs.writeFileSync(path.join(root,'src/app.ts'),'export const original=true;\n');
 fs.writeFileSync(path.join(root,'tests/existing.test.ts'),'import {it,expect} from "vitest";it("existing",()=>expect(true).toBe(true));\n');
 fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({name:'e2e-fixture',version:'1.0.0',type:'module',scripts:{test:'vitest run'}}));
 fs.writeFileSync(path.join(root,'node_modules/typescript/bin/tsc'),'#!/usr/bin/env node\n');
 fs.mkdirSync(path.join(root,'.self-heal','versions',previous,'dist'),{recursive:true});
 fs.mkdirSync(path.join(root,'.self-heal','versions',previous,'dist-electron','electron'),{recursive:true});
 fs.writeFileSync(path.join(root,'.self-heal','versions',previous,'dist','index.html'),'previous');
 fs.writeFileSync(path.join(root,'.self-heal','versions',previous,'dist-electron','electron','main.js'),'previous');
 fs.writeFileSync(path.join(root,'.self-heal','runtime.json'),JSON.stringify({version:previous,previous:null,at:new Date().toISOString()}));
 const config:HealingConfig={enabled:true,aiEnabled:true,nonce:randomUUID(),root,node:process.execPath,cli:'opencode',executable:process.execPath,args:[],model:'fixture-model',effort:'low',repairModel,gatewayEnabled:false};
 return {root,config,previous};
}
async function attemptRepair(fixture:RepairFixture,failValidation=false){
 let usedModel:string|null=null;
 const result=await prepareRepair(fixture.config,{
  id:randomUUID(),at:new Date().toISOString(),fingerprint:'e2e-fixture',message:'Yerel doğrulama: kod geliştirme hatası',source:'e2e-verification',resume:false
 },()=>{},async(argv)=>{
  if(failValidation&&argv.some(arg=>String(arg).includes('vitest')))return {code:1,output:'Yerel doğrulama çifti: başarısız test'};
  return {code:0,output:'Yerel doğrulama çifti: '+String(argv.at(-1))};
 },{
  readiness:async()=>({ready:true,modelReady:true}),
  modelRunner:async request=>{
   usedModel=request.model;
   for(const dir of ['dist','dist-electron/electron'])fs.mkdirSync(path.join(request.cwd,dir),{recursive:true});
   fs.writeFileSync(path.join(request.cwd,'dist','index.html'),'repaired');
   fs.writeFileSync(path.join(request.cwd,'dist-electron','electron','main.js'),'repaired');
   fs.writeFileSync(path.join(request.cwd,'electron','fixed.ts'),'export const fixed=true;\n');
   fs.writeFileSync(path.join(request.cwd,'tests','repair-regression.test.ts'),'import {it,expect} from "vitest";it("repair regression",()=>expect(true).toBe(true));\n');
   return 'Yerel doğrulama çifti: somut kaynak düzeltmesi ve regresyon testi üretildi.';
  }
 });
 return {...result,usedModel};
}
function runtimeOf(root:string){return JSON.parse(fs.readFileSync(path.join(root,'.self-heal','runtime.json'),'utf8')) as {version:string|null;previous?:string|null;rolledBackAt?:string};}

export interface LocalScenarioEvidence {
 scenarios:E2EScenarioResult[];
 flow:E2EFlowStepView[];
 plan:IntelligentPlan;
 coverage:{total:number;covered:number;missingAfterRevision:number;acceptable:boolean};
 repair:{version:string;previous:string|null;usedModel:string|null};
 repairAttempts:{successful:number;failed:number};
 appClose:{jobId:string;status:string;releasedAt?:string};
}
/** Yalnızca deterministik/yazılım kanıtı üreten on senaryo ve ilk sekiz büyük-test adımı. */
export async function runLocalScenarios(workspace=process.cwd()):Promise<LocalScenarioEvidence>{
 const goal=realisticGameGoal();
 const now=Date.parse('2026-11-23T10:00:00.000Z');
 const scenarios:E2EScenarioResult[]=[];
 const run=async(id:E2EScenarioId,evidenceSource:string,fn:()=>Promise<string>|string)=>{
  const started=Date.now();
  try{scenarios.push({id,label:scenarioLabels[id],ok:true,detail:await fn(),durationMs:Date.now()-started,evidenceSource});}
  catch(error){scenarios.push({id,label:scenarioLabels[id],ok:false,detail:String(error),durationMs:Date.now()-started,evidenceSource});}
 };
 const plan=planIntelligentTasks(goal,{source:'unknown',contextWindow:32768,maxOutput:8192});
 const requirements=extractUserRequirements(goal);
 const stages:CoverageStage[]=plan.subGoals.map(subGoal=>({id:subGoal.id,title:subGoal.title,goal:subGoal.title,requirementIds:subGoal.requirementIds}));
 const coverage=auditRoadmapCoverage({originalGoal:goal,requirements,stages});
 const missingStages=stages.map((stage,index)=>index===0?{...stage,requirementIds:[]}:stage);
 const missingAudit=auditRoadmapCoverage({originalGoal:goal,requirements,stages:missingStages});
 const revised=reviseRoadmapCoverage({originalGoal:goal,requirements,stages:missingStages});
 const finalAudit=auditRoadmapCoverage({originalGoal:goal,requirements,stages:revised.stages});
 const models=[fixtureModel('gemini/minute-fixture'),fixtureModel('gemini/alternative-fixture'),fixtureModel('gemini/daily-fixture')];
 const request=routingRequest();
 const minuteRoute=routeModel(request,models.slice(0,1));
 const minuteReroute=rerouteAfterFailure(request,models,minuteRoute,classifyFailure({code:'QUOTA_EXCEEDED',status:429,constraints:['rpm'],retryAt:now+30_000}));
 const dailyReroute=rerouteAfterFailure(request,models,routeModel(request,models.slice(0,2)),classifyFailure({code:'QUOTA_EXCEEDED',status:429,constraints:['rpd'],retryAt:now+24*3600_000}));
 const minuteHost=schedulerHost(),minuteScheduler=new DevelopmentScheduler(minuteHost.host,async()=>({
  rpm:60,tpm:1_000_000,rpd:100,tpd:1000,concurrent:2,rpmRemaining:0,tpmRemaining:1000,rpdRemaining:10,tpdRemaining:10,concurrentInUse:0,reservationSource:'gateway-headers',
  inputTokens:32768,outputTokens:8192,contextWindow:32768,inputReservation:null,outputReservation:null,quotaWaitMs:1500,source:'model-capabilities'
 }));
 const minuteJob=minuteScheduler.enqueue({projectPath:'/fixture',goal:'Kısa görev',kind:'simple-text'},now);
 const minuteDecision=await minuteScheduler.admit(minuteJob.id,now);
 const dailyHost=schedulerHost(),dailyScheduler=new DevelopmentScheduler(dailyHost.host,async()=>undefined);
 const dailyJob=dailyScheduler.enqueue({projectPath:'/fixture',goal:'Günlük kota görev',kind:'simple-text',modelId:'gemini/minute-fixture'},now);
 await dailyScheduler.admit(dailyJob.id,now);
 dailyScheduler.fail(dailyJob.id,{message:'QUOTA_EXCEEDED',code:'QUOTA_EXCEEDED',status:429,constraints:['rpd']},now);
 const disconnectHost=schedulerHost(),disconnectScheduler=new DevelopmentScheduler(disconnectHost.host,async()=>undefined);
 const disconnectJob=disconnectScheduler.enqueue({projectPath:'/fixture',goal:'Bağlantı kesilmeden önce kuyruğa alınan görev',kind:'activeStage'},now);
 const disconnectDecision=await disconnectScheduler.admit(disconnectJob.id,now);
 const disconnectReroute=rerouteAfterFailure(request,models,routeModel(request,models.slice(0,1)),classifyFailure({code:'GATEWAY_UNAVAILABLE',status:0}));
 const wrongOutput=verifyTaskOutput(plan,plan.tasks[0]!.id,'{"partial":true,}',plan.tasks[0]!.fragments.map(fragment=>fragment.id));
 const wrongReroute=rerouteAfterFailure(request,models,routeModel(request,models.slice(0,1)),classifyFailure(new Error('Invalid JSON output')));
 const goodRepair=repairFixture(workspace);
 const repair=await attemptRepair(goodRepair);
 activateRepair(goodRepair.root,repair);
 const activated=runtimeOf(goodRepair.root);
 const failedRepair=repairFixture(workspace);
 const failedBefore=runtimeOf(failedRepair.root).version;
 let failedRepairBlocked=false;
 try{await attemptRepair(failedRepair,true);}catch{failedRepairBlocked=true;}
 const failedAfter=runtimeOf(failedRepair.root).version;
 rollbackRepair(goodRepair.root,activated.previous??null);
 const rolledBack=runtimeOf(goodRepair.root);
 const closeHost=schedulerHost(),closeScheduler=new DevelopmentScheduler(closeHost.host,async()=>undefined);
 const closeJob=closeScheduler.enqueue({projectPath:'/fixture',goal:'Uygulama kapanmadan önce başlayan görev',kind:'activeStage'},now);
 await closeScheduler.admit(closeJob.id,now);
 new DevelopmentScheduler(closeHost.host,async()=>undefined).recover(now+1000);
 const recovered=closeHost.host.state.scheduler!.jobs.find(job=>job.id===closeJob.id)!;
 const closeEvidence={jobId:closeJob.id,status:recovered.status,releasedAt:recovered.reservation?.releasedAt};
 const repairEvidence={version:repair.version,previous:repair.previous,usedModel:repair.usedModel};
 const profile=inspectProject(workspace);
 const analysis=readonlyAnalysis(workspace,undefined,{mode:'plan',question:goal,maxFiles:24,maxChars:24000,maxFileBytes:96*1024});
 const autoHost=schedulerHost(),autoScheduler=new DevelopmentScheduler(autoHost.host,async()=>undefined);
 const autoJobs=plan.tasks.map(task=>autoScheduler.enqueue({projectPath:workspace,goal:task.title,kind:'activeStage'},now));
 const autoAllowed:boolean[]=[];
 for(const job of autoJobs)autoAllowed.push((await autoScheduler.admit(job.id,now)).allowed);
 for(const job of autoJobs)autoScheduler.complete(job.id,now);
 const autoCompleted=autoJobs.filter(job=>autoScheduler.find(job.id)?.status==='Completed').length;
 const estimated=plan.tasks.reduce((sum,task)=>sum+task.estimatedInputTokens+task.estimatedOutputTokens,0);
 const flow:E2EFlowStepView[]=[
  {id:1,label:'Projeyi incele',ok:profile.kinds.length>0&&analysis.inventoryCount>0,
   detail:`${analysis.projectName} · ${profile.kinds.slice(0,4).join(', ')} · ${analysis.inventoryCount} kaynak · özet ${analysis.sourceDigest.slice(0,12)}`,
   source:'yerel-motor:inspectProject + readonlyAnalysis'},
  {id:2,label:'Bütün gereksinimleri çıkar',ok:requirements.length>=100,
   detail:`${requirements.length} gereksinim benzersiz kimliklerle çıkarıldı; orijinal hedef korundu.`,
   source:'yerel-motor:extractUserRequirements'},
  {id:3,label:'Eksiksiz yol haritası oluştur',ok:coverage.acceptable&&coverage.missingRequirementIds.length===0,
   detail:`${stages.length} aşamaya ${requirements.length}/${requirements.length} gereksinim yerleştirildi; eksik ${coverage.missingRequirementIds.length}.`,
   source:'yerel-motor:auditRoadmapCoverage'},
  {id:4,label:'Yol haritasını bağımsız denetle',ok:finalAudit.acceptable&&finalAudit.missingRequirementIds.length===0,
   detail:`İkinci geçiş: ${finalAudit.requirements.filter(item=>item.status==='covered').length}/${requirements.length} kapsandı; eksik ${finalAudit.missingRequirementIds.length}; kapsam dışı aşama ${finalAudit.outOfScopeStageIds.length}.`,
   source:'yerel-motor:auditRoadmapCoverage (ikinci geçiş)'},
  {id:5,label:'Model kapasitesine göre parçala',ok:plan.acceptable&&plan.tasks.length>=requirements.length&&plan.subGoals.length>1,
   detail:`${plan.subGoals.length} alt hedef, ${plan.tasks.length} görev; kapasite kaynağı ${plan.capacity.source}; tahmini ${estimated} token.`,
   source:'yerel-motor:planIntelligentTasks'},
  {id:6,label:'Echo Manipulator rotalarını kullan',ok:minuteReroute.action==='switch'&&dailyReroute.action==='switch'&&disconnectReroute.action==='wait'&&wrongReroute.action==='repair',
   detail:'Dakika/günlük kota, bağlantı ve bozuk çıktı için dört rota kararı üretildi; gerçek Gateway isteği yapılmadı.',
   source:'yerel-çift:routeModel (Echo Manipulator sözleşmesi)'},
  {id:7,label:'Geliştirmeyi otomatik yürüt',ok:autoAllowed.every(Boolean)&&autoCompleted===autoJobs.length,
   detail:`${autoCompleted}/${autoJobs.length} görev yerel kuyrukta tamamlandı; gerçek model çalıştırılmadı.`,
   source:'yerel-motor:DevelopmentScheduler'},
  {id:8,label:'Hataları Big Pickle ile onar',ok:repair.usedModel===repairModel&&failedRepairBlocked&&rolledBack.version===repair.previous,
   detail:`Başarılı onarım ${repair.version.slice(0,8)} etkinleştirildi; başarısız onarım önceki sürüme geri alındı.`,
   source:'yerel-çift:prepareRepair + rollbackRepair'}
 ];
 try{
  await run('long-request','yerel-motor:planIntelligentTasks',()=>{
   if(!plan.acceptable)throw Error('Plan kabul edilebilir değil: '+plan.warnings.join(' | '));
   if(plan.requirements.length<100)throw Error('100 gereksinim çıkarılamadı: '+plan.requirements.length);
   if(plan.tasks.length<plan.requirements.length)throw Error('Gereksinimler görevlere dönüşmedi.');
   if(plan.subGoals.length<2)throw Error('Uzun hedef alt hedeflere parçalanmadı.');
   if(plan.tasks.some(task=>!task.fragments.length||!task.requirementIds.length))throw Error('Bazı görevlerde gereksinim parçası yok.');
   if(plan.coverage.some(item=>!item.covered))throw Error('Görev parçaları gereksinimleri kapsamıyor.');
   return `${plan.requirements.length} gereksinim, ${plan.tasks.length} görev, ${plan.subGoals.length} alt hedef; kapsama kaybı yok.`;
  });
  await run('many-requirements','yerel-motor:extractUserRequirements + auditRoadmapCoverage',()=>{
   if(requirements.length<100)throw Error('Gereksinim sayısı yetersiz: '+requirements.length);
   if(!coverage.acceptable||coverage.missingRequirementIds.length)throw Error('Yol haritası kapsamı eksik.');
   if(finalAudit.missingRequirementIds.length||!finalAudit.acceptable)throw Error('Son denetimde eksik gereksinim kaldı.');
   return `${requirements.length} gereksinimin tamamı ${stages.length} aşamaya yerleştirildi; bağımsız son denetim temiz.`;
  });
  await run('missing-roadmap','yerel-motor:reviseRoadmapCoverage',()=>{
   if(!missingAudit.missingRequirementIds.length)throw Error('Eksiklik tespit edilmedi.');
   if(!revised.report.acceptable||revised.report.missingRequirementIds.length)throw Error('Eksiklik giderilemedi.');
   return `${missingAudit.missingRequirementIds.length} eksik tespit edildi, ${revised.report.revision?.addedStageIds.length??0} kapsama aşaması eklendi.`;
  });
  await run('minute-quota','yerel-motor:DevelopmentScheduler + rerouteAfterFailure',()=>{
   if(minuteDecision.allowed||!minuteScheduler.find(minuteJob.id)?.status.includes('Waiting'))throw Error('Dakika kotasında istek gönderildi.');
   if(minuteReroute.action==='switch'&&minuteReroute.route.selected?.modelId===minuteRoute.selected?.modelId)throw Error('Aynı modele yeniden yönlendirildi.');
   return `İstek gönderilmedi; bekleme ${minuteDecision.waitUntil?((minuteDecision.waitUntil-now)+' ms'):'kayıtlı'}, yönlendirme=${minuteReroute.action}.`;
  });
  await run('daily-quota','yerel-motor:DevelopmentScheduler + rerouteAfterFailure',()=>{
   if(dailyHost.state.scheduler!.jobs[0]?.failureKind!=='daily-quota')throw Error('Günlük kota sınıflandırılamadı.');
   if(dailyReroute.action!=='switch'&&dailyReroute.action!=='wait')throw Error('Günlük kotada güvenli karar üretilmedi.');
   return `failureKind=daily-quota, karar=${dailyReroute.action}, alternatif=${dailyReroute.route.selected?.modelId??'yok'}.`;
  });
  await run('gateway-disconnect','yerel-motor:DevelopmentScheduler + rerouteAfterFailure',()=>{
   if(!disconnectDecision.allowed)throw Error('Bağlantı kesilince görev yanlışlıkla engellendi.');
   if(disconnectReroute.action!=='wait')throw Error('Bağlantı hatasında model değiştirildi veya iş durduruldu.');
   if(disconnectHost.state.scheduler!.jobs.length!==1)throw Error('Görev kaydı kayboldu.');
   return `Görev ${disconnectJob.id.slice(0,8)} kayıtta kaldı; bağlantı hatasında model değiştirilmedi, bekleme seçildi.`;
  });
  await run('wrong-output','yerel-motor:verifyTaskOutput + classifyFailure',()=>{
   if(wrongOutput.ok||!wrongOutput.malformedJson)throw Error('Bozuk JSON çıktısı kabul edildi.');
   if(wrongReroute.action!=='repair')throw Error('Bozuk çıktı onarıma yönlendirilmedi.');
   return `malformedJson=true, ok=false, yönlendirme=${wrongReroute.action}; aynı istek tekrar gönderilmedi.`;
  });
  await run('code-error','yerel-çift:prepareRepair (Big Pickle)',()=>{
   if(repair.usedModel!==repairModel)throw Error('Onarımda zorunlu Big Pickle modeli kullanılmadı.');
   if(!repair.version||activated.version!==repair.version)throw Error('Onarım sürümü etkinleştirilmedi.');
   return `${repair.usedModel} yerel çiftiyle onarım tamamlandı; sürüm ${repair.version.slice(0,8)} etkinleştirildi.`;
  });
  await run('repair-failure','yerel-çift:prepareRepair + rollbackRepair',()=>{
   if(!failedRepairBlocked)throw Error('Başarısız onarım doğrulamadan geçti.');
   if(failedAfter!==failedBefore)throw Error('Başarısız onarım çalışan sürümü değiştirdi.');
   if(rolledBack.version!==repair.previous||!rolledBack.rolledBackAt)throw Error('Önceki sürüme geri dönülemedi.');
   return `Başarısız onarım etkinleştirilmedi; sürüm ${String(rolledBack.version).slice(0,8)} geri yüklendi.`;
  });
  await run('app-close','yerel-motor:DevelopmentScheduler.recover',()=>{
   if(closeEvidence.status!=='Retry Pending'||!closeEvidence.releasedAt)throw Error('Yarım kalan görev kurtarılamadı.');
   return `Görev ${closeEvidence.jobId.slice(0,8)} ${closeEvidence.status}; rezervasyon serbest bırakıldı.`;
  });
 }finally{
  fs.rmSync(goodRepair.root,{recursive:true,force:true});
  fs.rmSync(failedRepair.root,{recursive:true,force:true});
 }
 return {
  scenarios,
  flow,
  plan,
  coverage:{total:requirements.length,covered:plan.coverage.filter(item=>item.covered).length,missingAfterRevision:finalAudit.missingRequirementIds.length,acceptable:finalAudit.acceptable},
  repair:repairEvidence,
  repairAttempts:{successful:repair.usedModel===repairModel&&activated.version===repair.version?1:0,failed:failedRepairBlocked?1:0},
  appClose:closeEvidence
 };
}

/** Yerel kanıtları gerçek uygulama/Git kanıtlarıyla birleştirir; hiçbir kanıt uydurmaz. */
export function buildE2EReport(input:{
 local:LocalScenarioEvidence;
 realApp:E2EEvidence;
 releaseVerification:E2EEvidence;
 gitCommit:E2EEvidence;
 gitPush:E2EEvidence;
}):E2EVerificationReport{
 const appended:Array<[E2EScenarioId,E2EEvidence]>=[
  ['real-app',input.realApp],['git-commit',input.gitCommit],['git-push',input.gitPush]
 ];
 const external=appended.map(([id,evidence]):E2EScenarioResult=>({
  id,label:scenarioLabels[id],ok:evidence.ok,detail:evidence.detail,
  durationMs:evidence.durationMs??0,evidenceSource:evidence.source
 }));
 const scenarios=[...input.local.scenarios,...external];
 const durations=scenarios.map(item=>item.durationMs);
 const repairAttempts=input.local.repairAttempts.successful+input.local.repairAttempts.failed;
 const metrics:E2EQualityMetrics={
  providerModelCalls:0,
  unnecessaryModelCalls:0,
  failedProviderModelCalls:0,
  failedModelCallRatio:0,
  estimatedTokens:input.local.plan.tasks.reduce((sum,task)=>sum+task.estimatedInputTokens+task.estimatedOutputTokens,0),
  averageScenarioDurationMs:Math.round(durations.reduce((sum,value)=>sum+value,0)/Math.max(1,durations.length)),
  lostRequirements:Math.max(0,input.local.coverage.total-input.local.coverage.covered),
  requirementCoverageRatio:input.local.coverage.total?input.local.coverage.covered/input.local.coverage.total:0,
  repairSuccessRatio:repairAttempts?input.local.repairAttempts.successful/repairAttempts:0,
  realAppTestRatio:input.realApp.ok?1:0,
  gitPublishOk:input.gitCommit.ok&&input.gitPush.ok
 };
 const finalOk=input.local.coverage.acceptable&&input.local.coverage.missingAfterRevision===0&&
  scenarios.every(item=>item.ok)&&metrics.lostRequirements===0&&metrics.requirementCoverageRatio===1;
 const flow:E2EFlowStepView[]=[
  ...input.local.flow,
  {id:9,label:'Gerçek uygulamayı çalıştır',ok:input.realApp.ok,detail:input.realApp.detail,source:input.realApp.source},
  {id:10,label:'Her paketi test et',ok:input.releaseVerification.ok,detail:input.releaseVerification.detail,source:input.releaseVerification.source},
  {id:11,label:'Başarılı paketleri commit ve push et',ok:metrics.gitPublishOk,
   detail:`${input.gitCommit.detail} · ${input.gitPush.detail}`,
   source:`${input.gitCommit.source} + ${input.gitPush.source}`},
  {id:12,label:'Son aşamada ana gereksinimleri yeniden denetle',ok:finalOk,
   detail:`${metrics.requirementCoverageRatio*100}% kapsama · ${metrics.lostRequirements} kayıp gereksinim · ${scenarios.filter(item=>item.ok).length}/${scenarios.length} senaryo · ${input.local.coverage.missingAfterRevision} eksik yol haritası maddesi`,
   source:'yerel-motor:auditRoadmapCoverage + E2E raporu'}
 ];
 return {
  generatedAt:new Date().toISOString(),
  version:'v0.7.0',
  scenarios,
  flow,
  metrics,
  acceptable:scenarios.length===e2eScenarioIds.length&&scenarios.every(item=>item.ok)&&
   flow.length===12&&flow.every(item=>item.ok)&&
   metrics.lostRequirements===0&&metrics.requirementCoverageRatio===1&&metrics.providerModelCalls===0,
  notes:[
   'Sağlayıcı/model çağrısı yapılmadı; gereksiz model çağrısı sayısı bu nedenle gerçek sıfırdır. Kota senaryoları yalnızca bu doğrulama için sağlanan yerel Gateway başlık kayıtlarıyla çalıştırıldı.',
   'Big Pickle onarımı, gerçek sağlayıcıya çağrı yapmayan yerel bir model çiftiyle doğrulandı. Başarısız onarım senaryosu kasıtlıdır; önceki sürümün korunduğu ayrıca denetlendi.',
   'Gerçek uygulama kanıtı Electron smoke komutlarının çıkışı; test kanıtı yayın kapısının sekiz adımlı kaydı; Git kanıtı güncel HEAD/upstream durumu ve yayın kapısı kayıtlarıdır.',
   'Kanıt kaynağı etiketleri yerel-motor, yerel-çift, smoke-fixture ve release-gate olarak ayrılır; hiçbiri gerçek sağlayıcı/model çağrısı olarak sunulmaz. Bu rapor, gerçek sağlayıcı kanıtı bulunmadığı için tek başına "v0.7 tamamlandı" iddiası değildir.',
   'PAKET 10 commit/push işlemi bu rapor doğrulandıktan sonra paket bazlı yapılır; rapor kendi yayınını kanıt olarak göstermez.'
  ]
 };
}
