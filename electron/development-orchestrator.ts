import path from 'node:path';
import {extractUserRequirements,requirementSetFingerprint} from './requirements-extractor.js';
import {redact} from './store.js';
import type {AutomaticRun,AutomaticStage,DevelopmentAttachment,DevelopmentFlowRecord,DevelopmentFlowStatus,DevelopmentFlowStep,DevelopmentMemory,DevelopmentMemoryStage,State,Task} from '../src/shared.js';

/**
 * PAKET 7 — otomatik geliştirme orkestrasyonu.
 *
 * Bu modül yeni bir model çağırıcısı, kota hesaplayıcısı veya test motoru değildir.
 * PAKET 0-6'da kabul edilmiş ProjectOne, GatewayManager, DevelopmentScheduler,
 * roadmap-coverage ve Big Pickle onarım sözleşmelerini tek bir karar/hafıza
 * katmanında birleştirir. Gerçek yürütme delegate edilir; hafıza yalnızca
 * kalıcı durumdan ve gerçek görev kayıtlarından türetilir.
 */

export interface OrchestratorHost {
 state:State;
 save():void;
 projectPath():string;
 prepare(goal:string,strategy?:'auto'|'focused'|'roadmap'|'intelligent',attachments?:DevelopmentAttachment[]):Promise<void>;
 start():Promise<void>;
 pause():Promise<void>;
 repair():Promise<void>;
 verify():Promise<void>;
 retryQuota(model:string):Promise<void>;
 setModel(model:string):void|Promise<void>;
 now?():string;
}

const unique=(values:string[])=>[...new Set(values.map(value=>value.replace(/\s+/g,' ').trim()).filter(Boolean))];
const cap=(values:string[],limit:number)=>unique(values).slice(0,limit);
const text=(value:unknown,limit=500)=>redact(String(value??'').replace(/\s+/g,' ').trim()).slice(0,limit);

export function assertNoSkippedStages(run:AutomaticRun|undefined){
 if(!run)return;
 if(run.current<0||run.current>run.stages.length)throw Error('Aşama işaretçisi yol haritasıyla uyuşmuyor; ilerleme korundu.');
 for(let index=0;index<run.current;index++){
  const stage=run.stages[index];
  if(stage.status!=='completed')throw Error('Başarısız veya tamamlanmamış aşama atlanamaz: '+(stage.title??'Aşama '+(index+1)));
 }
}

/** Bir aşamanın kabulünün gerçek test/kanıt kaydına dayandığını doğrular. */
export function stageEvidence(stage:AutomaticStage,task:Task|undefined):{ok:boolean;missing:string[]}{
 const missing:string[]=[];
 if(!task){missing.push('görev kaydı yok');return {ok:false,missing};}
 if(task.simulated)missing.push('simülasyon sonucu gerçek kanıt değil');
 if((task.results??[]).some(result=>/Simüle edilmiş sonuç|simulated result/i.test(String(result.detail??''))))missing.push('simüle edilmiş test sonucu gerçek kanıt değil');
 if(task.status!=='Completed')missing.push('görev tamamlandı olarak kaydedilmedi');
 if(!task.applied)missing.push('değişiklik uygulanmadı');
 if(task.directorAssessment?.decision!=='ACCEPT')missing.push('Director ACCEPT kararı yok');
 const commands=(task.approvedPlan?.commands??[]).filter(command=>command.valid).map(command=>command.name);
 const required=commands.length?commands:['Node tests','Production build','Chromium tests'];
 const results=task.results??[];
 for(const name of required)if(!results.some(result=>result.name===name&&result.passed))missing.push(name+' başarılı sonucu yok');
 const criteria=task.criteria?.length?task.criteria:(stage.criteria??[]);
 for(const criterion of criteria){
  const evidence=task.directorAssessment?.criteria.find(item=>item.criterion===criterion);
  if(!evidence?.passed||!evidence.evidence.trim())missing.push('kabul kanıtı yok: '+criterion);
 }
 if(!task.directWrite&&!(task.changes??[]).length)missing.push('kaynak değişikliği kaydı yok');
 return {ok:missing.length===0,missing:unique(missing)};
}

export class DevelopmentOrchestrator {
 constructor(private readonly host:OrchestratorHost){}
 private stamp(run:AutomaticRun|undefined,task?:Task){return task?.updatedAt||run?.updatedAt||this.host.now?.()||new Date().toISOString();}
 private record(step:DevelopmentFlowStep,status:DevelopmentFlowStatus,detail:string|undefined,at:string):DevelopmentFlowRecord{return detail?{step,status,detail:text(detail),at}:{step,status,at};}

 private build():DevelopmentMemory|undefined{
  const {state}=this.host,run=state.automatic,projectPath=this.host.projectPath();
  if(!run||run.projectPath!==projectPath)return undefined;
  const at=this.stamp(run);
  const memory=Object.values(state.memories??{}).find(item=>item.projectPath===projectPath);
  const project=memory?.name||path.basename(projectPath)||'Proje';
  let extracted:{id:string;text:string}[]=[];
  try{extracted=extractUserRequirements(run.goal).map(item=>({id:item.id,text:item.text}));}catch{extracted=[];}
  const coverageRequirements=(run.coverage?.requirements??[]) as Array<{requirementId:string;stageIds:string[]}>;
  const requirementIds=extracted.length?extracted.map(item=>item.id):coverageRequirements.map(item=>item.requirementId);
  const fingerprint=extracted.length?requirementSetFingerprint(extractUserRequirements(run.goal)):requirementIds.join('|');
  const stageRequirementIds=(stage:AutomaticStage)=>{
   if(stage.requirementIds?.length)return stage.requirementIds.filter(id=>!requirementIds.length||requirementIds.includes(id));
   const covered=coverageRequirements.filter(item=>item.stageIds.includes(stage.id)).map(item=>item.requirementId);
   return covered.filter(id=>!requirementIds.length||requirementIds.includes(id));
  };
  const taskFor=(stage:AutomaticStage)=>stage.taskId?state.tasks.find(task=>task.id===stage.taskId):undefined;
  const completed=new Set<string>(),inProgress=new Set<string>(),lastVerified:string[]=[],decisions:string[]=[],blockers:string[]=[],next:string[]=[];
  const stageRecords:DevelopmentMemoryStage[]=[];
  let verifiedStages=0,evidenceComplete=true;
  for(const stage of run.stages){
   const task=taskFor(stage),ids=stageRequirementIds(stage),evidence=stageEvidence(stage,task),assessment=task?.directorAssessment;
   if(stage.status==='completed'){
    verifiedStages++;
    for(const id of ids)completed.add(id);
    lastVerified.push(stage.title);
    if(assessment){
     decisions.push(assessment.summary,...assessment.reasons);
     decisions.push(...assessment.criteria.filter(item=>item.passed&&item.evidence.trim()).map(item=>item.evidence));
    }
   }
   if(stage.status==='running'&&run.phase==='running')for(const id of ids)inProgress.add(id);
   if(!evidence.ok&&['completed','blocked'].includes(stage.status)){
    evidenceComplete=false;
    blockers.push('Kanıt eksik: '+stage.title+' — '+evidence.missing.slice(0,3).join(', '));
   }
   const stageEvidenceLines=evidence.ok?cap([
    ...(assessment?.criteria??[]).filter(item=>item.passed&&item.evidence.trim()).map(item=>item.evidence),
    ...(task?.results??[]).filter(result=>result.passed).map(result=>result.name+(result.detail?' — '+String(result.detail).slice(0,180):''))
   ],20):[];
   stageRecords.push({stageId:stage.id,title:stage.title,status:stage.status,requirementIds:ids,evidence:stageEvidenceLines,decision:assessment?.decision,updatedAt:this.stamp(run,task)});
  }
  const currentStage=run.stages[run.current],nextStage=run.stages[run.current+1],currentTask=currentStage?taskFor(currentStage):undefined;
  if(currentStage&&['running','pending'].includes(currentStage.status))for(const id of stageRequirementIds(currentStage))inProgress.add(id);
  const unverifiedIds=new Set<string>([...(run.completionAudit?.notStartedRequirementIds??[]),...(run.completionAudit?.appliedUnverifiedRequirementIds??[])]);
  for(const id of unverifiedIds){completed.delete(id);inProgress.delete(id);}
  const pending=requirementIds.filter(id=>!completed.has(id)&&!inProgress.has(id));
  if(run.phase==='blocked')blockers.push('Aşama: '+(currentStage?.title??run.summary)+' — '+(currentStage?.detail||run.summary||'Doğrulama tamamlanamadı.'));
  if(run.phase==='blocked'&&currentTask?.directorAssessment?.repairInstruction)blockers.push('Onarım bekliyor: Big Pickle — '+text(currentTask.directorAssessment.repairInstruction));
  if(run.phase==='credits')blockers.push('Kota bekleniyor: '+(run.summary||'Kullanım hakkı bekleniyor.'));
  if(run.coverage&&!run.coverage.acceptable)blockers.push(...(run.coverage.missingRequirementIds??[]).map(id=>'Eksik kapsam: '+id));
  if(run.completionAudit&&!run.completionAudit.acceptable){
   blockers.push(...(run.completionAudit.notStartedRequirementIds??[]).map(id=>'Tamamlanmadı: '+id));
   blockers.push(...(run.completionAudit.appliedUnverifiedRequirementIds??[]).map(id=>'Doğrulanmadı: '+id));
  }
  if(currentStage&&['pending','running'].includes(currentStage.status))next.push(currentStage.title);
  else if(nextStage)next.push(nextStage.title);
  if(currentTask?.directorAssessment?.nextTask)next.push(currentTask.directorAssessment.nextTask);
  if(run.phase==='blocked'&&currentTask?.directorAssessment?.repairInstruction)next.push('Big Pickle onarımı: '+currentTask.directorAssessment.repairInstruction.slice(0,300));
  if(run.phase==='credits')next.push('Kullanım hakkı gelince aynı görevden devam et');
  const flowAt=at;
  const gatewayEvidence=run.stages.some(stage=>stage.routing?.route.source.startsWith('gateway'))||
   (state.scheduler?.jobs??[]).some(job=>job.reservation?.source==='gateway');
  const validCoverage=Boolean(run.coverage?.acceptable)||requirementIds.every(id=>run.stages.some(stage=>stageRequirementIds(stage).includes(id)));
  const splitReady=Boolean(run.intelligent)||run.stages.length>0&&run.stages.every(stage=>stage.criteria.length>0);
  const flow:DevelopmentFlowRecord[]=[
   this.record('goal','completed',run.goal?undefined:'Hedef kaydı yok',flowAt),
   this.record('analysis',run.sourceDigest?'completed':'blocked',run.sourceDigest?'Proje kaynak parmak izi kaydedildi':'Proje analizi kaydı yok',flowAt),
   this.record('requirements',requirementIds.length?'completed':'blocked',requirementIds.length?requirementIds.length+' benzersiz gereksinim':'Gereksinim çıkarılamadı',flowAt),
   this.record('roadmap',run.stages.length?'completed':'blocked',run.stages.length?run.stages.length+' bağımlılık sıralı aşama':'Yol haritası yok',flowAt),
   this.record('roadmap-audit',validCoverage?'completed':'blocked',validCoverage?'Tüm gereksinimler aşamalara eşleşti':'Eşleşmeyen gereksinimler var',flowAt),
   this.record('task-split',splitReady?'completed':'blocked',splitReady?'Görevler model kapasitesine bölündü':'Görev parçalama kaydı yok',flowAt),
   this.record('model-quota',gatewayEvidence?'completed':'pending',gatewayEvidence?'Gateway model/kapasite kaydı var':'Gateway model/kapasite verisi bekleniyor',flowAt),
   this.record('development',run.stages.some(stage=>stage.status==='completed'||stage.status==='running')?'completed':run.phase==='running'?'active':'pending',verifiedStages?verifiedStages+' aşama geliştirildi':undefined,flowAt),
   this.record('verification',!evidenceComplete?'blocked':verifiedStages>0?'completed':run.phase==='blocked'?'blocked':'pending',evidenceComplete?verifiedStages+' aşamada gerçek test kanıtı var':'Test/kanıt kaydı eksik',flowAt),
   this.record('repair',run.phase==='blocked'?'active':'pending',currentTask?.directorAssessment?.repairInstruction?'Big Pickle onarım talimatı hazır':undefined,flowAt),
   this.record('stage-acceptance',!evidenceComplete?'blocked':verifiedStages>0?'completed':run.phase==='blocked'?'blocked':'pending',undefined,flowAt),
   this.record('next-stage',run.current>0?'completed':run.phase==='running'?'active':'pending',run.current?run.current+' aşama geçildi':undefined,flowAt),
   this.record('goal-audit',run.phase==='completed'?'completed':!currentStage&&run.completionAudit&&!run.completionAudit.acceptable?'blocked':'pending',run.phase==='completed'?'Nihai gereksinim denetimi tamamlandı':undefined,flowAt)
  ];
  return {
   runId:run.id,
   projectPath,
   project,
   requirements:{count:requirementIds.length,ids:requirementIds,fingerprint},
   completed:cap([...completed],200),
   inProgress:cap([...inProgress],200),
   pending:cap(pending,200),
   currentPackage:Math.min(run.current+1,Math.max(run.stages.length,1)),
   lastVerified:cap(lastVerified,12),
   blockers:cap(blockers,16),
   next:cap(next,12),
   decisions:cap(decisions,80),
   flow,
   stages:stageRecords.slice(-60),
   updatedAt:at
  };
 }

 /** Durumu yeniden hesaplar; yalnızca gerçek bir değişiklik varsa diske yazar. */
 sync():DevelopmentMemory|undefined{
  const next=this.build();
  if(!next){
   if(this.host.state.orchestration){delete this.host.state.orchestration;this.host.save();}
   return undefined;
  }
  if(JSON.stringify(this.host.state.orchestration)!==JSON.stringify(next)){
   this.host.state.orchestration=next;
   this.host.save();
  }
  return this.host.state.orchestration;
 }

 async prepare(goal:string,strategy:'auto'|'focused'|'roadmap'|'intelligent'='auto',attachments:DevelopmentAttachment[]=[]){
  await this.host.prepare(goal,strategy,attachments);
  return this.sync();
 }
 async start(){
  assertNoSkippedStages(this.host.state.automatic);
  await this.host.start();
  return this.sync();
 }
 async pause(){await this.host.pause();return this.sync();}
 async repair(){await this.host.repair();return this.sync();}
 async verify(){await this.host.verify();return this.sync();}
 async retryQuota(model:string){await this.host.retryQuota(model);return this.sync();}
 async setModel(model:string){await this.host.setModel(model);return this.sync();}
}
