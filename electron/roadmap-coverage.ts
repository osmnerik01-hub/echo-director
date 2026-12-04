import type {UserRequirement} from './requirements-extractor.js';

/** Yol haritası aşamalarının denetim için gereken en küçük görünümü. */
export interface CoverageStage {
  id:string;
  title:string;
  goal:string;
  criteria?:string[];
  requirementIds?:string[];
  dependsOn?:string[];
  scope?:string[];
  status?:string;
  taskId?:string;
  plannedTaskId?:string;
}

export interface RequirementCoverageItem {
  requirementId:string;
  text:string;
  stageIds:string[];
  status:'covered'|'missing'|'ambiguous';
}

export interface StageCoverageItem {
  stageId:string;
  title:string;
  requirementIds:string[];
  outOfScope:boolean;
  reason?:string;
}

export interface RoadmapCoverageReport {
  requirements:RequirementCoverageItem[];
  stages:StageCoverageItem[];
  missingRequirementIds:string[];
  ambiguousRequirementIds:string[];
  outOfScopeStageIds:string[];
  acceptable:boolean;
  revision?:{addedStageIds:string[];removedStageIds:string[];notes:string[]};
}

export interface RoadmapCoverageInput {
  originalGoal:string;
  requirements:UserRequirement[];
  stages:CoverageStage[];
}

export type RequirementCompletionStatus='verified'|'applied-unverified'|'not-started';

export interface CompletionTaskLike {
  status?:string;
  applied?:boolean;
  directorAssessment?:{decision?:string;criteria?:Array<{criterion?:string;passed?:boolean;evidence?:string}>};
  outputCheck?:{ok?:boolean};
}

export interface RequirementCompletionItem {
  requirementId:string;
  text:string;
  status:RequirementCompletionStatus;
  stageId?:string;
  evidence:string[];
}

export interface CompletionAuditReport {
  items:RequirementCompletionItem[];
  verifiedRequirementIds:string[];
  appliedUnverifiedRequirementIds:string[];
  notStartedRequirementIds:string[];
  acceptable:boolean;
}

const fold=(value:string)=>value.replace(/\s+/g,' ').trim().toLocaleLowerCase('tr-TR');
const pad=(value:number)=>String(value).padStart(3,'0');
const stopwords=new Set(['ve','bir','ile','için','olan','bu','şu','the','and','for','with','that','this','from','into','of','to','a','an','tüm','bütün','eksiksiz','gereken','yap','olmalı','sistemi','sistem']);
const COVER_THRESHOLD=0.3;
const AMBIGUOUS_THRESHOLD=0.12;
const GOAL_OVERLAP_THRESHOLD=0.3;

function stem(token:string):string {
  if(token.length>5&&(token.endsWith('leri')||token.endsWith('lar')||token.endsWith('ler')))return token.slice(0,-4);
  if(token.length>4&&token.endsWith('s'))return token.slice(0,-1);
  return token;
}

function tokens(value:string):string[] {
  const raw=[...new Set(fold(value).match(/[\p{L}\p{N}]+/gu)?.filter(token=>token.length>=3&&!stopwords.has(token))??[])];
  return [...new Set(raw.map(stem))];
}

function explicitRequirementIds(stage:CoverageStage):string[] {
  const raw=[...(stage.requirementIds??[]),stage.title,stage.goal,...(stage.criteria??[])].join(' ');
  return [...new Set(raw.match(/REQ-\d+/g)??[])];
}

function overlapScore(requirement:UserRequirement,stageText:string):number {
  if(!stageText.trim())return 0;
  if(fold(stageText).includes(fold(requirement.text)))return 1;
  const source=tokens(requirement.text),target=tokens(stageText);
  if(!source.length||!target.length)return 0;
  const shared=source.filter(token=>target.includes(token));
  if(!shared.length)return 0;
  // Tek bir ortak sözcük (ör. "paneli") farklı gereksinimleri kapsama sayılmaz.
  if(shared.length<2)return 0.25;
  return shared.length/Math.min(source.length,target.length);
}

/** Bir aşamanın gereksinimle ilişkisini yerel ve deterministik olarak puanlar. */
export function stageRequirementScore(requirement:UserRequirement,stage:CoverageStage):number {
  if(explicitRequirementIds(stage).includes(requirement.id))return 1;
  const text=[stage.title,stage.goal,...(stage.criteria??[])].join('\n');
  return overlapScore(requirement,text);
}

function goalOverlap(stage:CoverageStage,originalGoal:string):number {
  const source=tokens(originalGoal),target=tokens([stage.title,stage.goal,...(stage.criteria??[])].join('\n'));
  if(!source.length||!target.length)return 0;
  return target.filter(token=>source.includes(token)).length/target.length;
}

/**
 * PAKET 3.2 + 3.3: aşama/gereksinim eşleştirmesi ve bağımsız yerel denetim.
 * Planı üreten model çağrısından bağımsızdır; yalnızca yapısal kanıt kullanır.
 */
export function auditRoadmapCoverage(input:RoadmapCoverageInput):RoadmapCoverageReport {
  const {originalGoal,requirements,stages}=input;
  const stageMatches=new Map<string,string[]>(),requirementMatches=new Map<string,string[]>();
  const stageTextById=new Map<string,string>();
  for(const stage of stages)stageTextById.set(stage.id,[stage.title,stage.goal,...(stage.criteria??[])].join('\n'));
  for(const requirement of requirements){
   const covered:string[]=[];
   for(const stage of stages){
    const score=stageRequirementScore(requirement,stage);
    if(score>=COVER_THRESHOLD)covered.push(stage.id);
   }
   requirementMatches.set(requirement.id,covered);
  }
  for(const stage of stages){
   stageMatches.set(stage.id,requirements.filter(requirement=>requirementMatches.get(requirement.id)?.includes(stage.id)).map(requirement=>requirement.id));
  }
  const requirementItems:RequirementCoverageItem[]=requirements.map(requirement=>{
   const stageIds=requirementMatches.get(requirement.id)??[];
   const ambiguous=stageIds.length===0&&stages.some(stage=>{
    const score=stageRequirementScore(requirement,stage);
    return score>=AMBIGUOUS_THRESHOLD&&score<COVER_THRESHOLD;
   });
   return {requirementId:requirement.id,text:requirement.text,stageIds,status:stageIds.length?'covered':ambiguous?'ambiguous':'missing'};
  });
  const stageItems:StageCoverageItem[]=stages.map(stage=>{
   const requirementIds=stageMatches.get(stage.id)??[];
   const outOfScope=requirementIds.length===0&&goalOverlap(stage,originalGoal)<GOAL_OVERLAP_THRESHOLD;
   return {
    stageId:stage.id,
    title:stage.title,
    requirementIds,
    outOfScope,
    reason:outOfScope?'Aşama hiçbir çıkarılmış gereksinimle eşleşmedi ve orijinal hedefle yeterli sözcük örtüşmesi yok.':undefined
   };
  });
  const missingRequirementIds=requirementItems.filter(item=>item.status==='missing').map(item=>item.requirementId);
  const ambiguousRequirementIds=requirementItems.filter(item=>item.status==='ambiguous').map(item=>item.requirementId);
  const outOfScopeStageIds=stageItems.filter(item=>item.outOfScope).map(item=>item.stageId);
  return {
   requirements:requirementItems,
   stages:stageItems,
   missingRequirementIds,
   ambiguousRequirementIds,
   outOfScopeStageIds,
   acceptable:missingRequirementIds.length===0&&ambiguousRequirementIds.length===0&&outOfScopeStageIds.length===0
  };
}

/**
 * Eksik gereksinimler için yerel olarak telafi aşamaları ekler; kapsam dışı
 * aşamaları yalnızca başka aşama bağımlığı değilse kaldırır. Belirsizlik
 * giderilemezse plan kabul edilemez olarak döner.
 */
export function reviseRoadmapCoverage(input:RoadmapCoverageInput):{stages:CoverageStage[];report:RoadmapCoverageReport} {
  const first=auditRoadmapCoverage(input);
  if(first.acceptable)return {stages:input.stages,report:first};
  const notes:string[]=[];
  const removable=new Set(first.outOfScopeStageIds);
  for(const stage of input.stages){
   for(const dependency of stage.dependsOn??[]){
    if(removable.has(dependency)){
     notes.push('Kapsam dışı aşama '+dependency+' başka aşamanın bağımlılığı olduğu için kaldırılamadı.');
     removable.delete(dependency);
    }
   }
  }
  let stages=input.stages.filter(stage=>!removable.has(stage.id));
  for(const id of removable)notes.push('Kapsam dışı aşama kaldırıldı: '+id);
  const missing=input.requirements.filter(requirement=>first.missingRequirementIds.includes(requirement.id)||first.ambiguousRequirementIds.includes(requirement.id));
  const addedStageIds:string[]=[];
  for(const requirement of missing){
   const id='COVERAGE-'+pad(requirement.index);
   stages.push({
    id,
    title:requirement.text.slice(0,140),
    goal:'KAYNAK GEREKSİNİM '+requirement.id+': '+requirement.text+'\nBu gereksinim özgün yol haritasında karşılıksız kaldı; yalnızca bu gereksinimi uygula ve gerçek kanıtla doğrula.',
    criteria:[requirement.text,'KAYNAK GEREKSİNİM: '+requirement.id+' — '+requirement.text],
    requirementIds:[requirement.id],
    scope:['.'],
    status:'pending'
   });
   addedStageIds.push(id);
   notes.push(requirement.id+' için telafi aşaması eklendi: '+id);
  }
  const report=auditRoadmapCoverage({...input,stages});
  report.revision={addedStageIds,removedStageIds:[...removable],notes};
  return {stages,report};
}

/**
 * Tek veya iki gereksinimli, tek/iki aşamalı küçük hedeflerde v0.6 planı korunur.
 * Rapor yine üretilir; tüm gereksinimler mevcut aşamalara bağlanır, böylece
 * tamamlanma denetimi gerçek görev kanıtlarını kullanmaya devam eder.
 */
export function advisoryCoverage(input:RoadmapCoverageInput):RoadmapCoverageReport {
 const allStageIds=input.stages.map(stage=>stage.id);
 return {
  requirements:input.requirements.map(requirement=>({requirementId:requirement.id,text:requirement.text,stageIds:[...allStageIds],status:'covered' as const})),
  stages:input.stages.map(stage=>({stageId:stage.id,title:stage.title,requirementIds:input.requirements.map(requirement=>requirement.id),outOfScope:false})),
  missingRequirementIds:[],
  ambiguousRequirementIds:[],
  outOfScopeStageIds:[],
  acceptable:true,
  revision:{addedStageIds:[],removedStageIds:[],notes:['Küçük hedef: mevcut v0.6 aşama planı korundu; bağımsız kapsam düzeltmesi çoklu gereksinimlerde uygulanır.']}
 };
}

function concreteEvidence(assessment:CompletionTaskLike['directorAssessment']):string[] {
  if(!assessment||assessment.decision!=='ACCEPT')return [];
  return (assessment.criteria??[]).filter(criterion=>{
   const evidence=(criterion.evidence??'').trim();
   if(!criterion.passed||!evidence)return false;
   return fold(evidence)!==fold(criterion.criterion??'');
  }).map(criterion=>criterion.evidence!.trim());
}

/**
 * PAKET 3.5: geliştirme sonunda üç durumlu tamamlanma denetimi.
 * Modelin "tamamladım" demesi tek başına kanıt değildir.
 */
export function auditRequirementCompletion(input:{
  requirements:UserRequirement[];
  coverage:RoadmapCoverageReport;
  stages:CoverageStage[];
  tasks:Map<string,CompletionTaskLike>;
}):CompletionAuditReport {
  const {requirements,coverage,stages,tasks}=input;
  const stageById=new Map(stages.map(stage=>[stage.id,stage]));
  const items:RequirementCompletionItem[]=requirements.map(requirement=>{
   const stageIds=coverage.requirements.find(item=>item.requirementId===requirement.id)?.stageIds??[];
   let best:RequirementCompletionStatus='not-started',evidence:string[]=[],stageId:string|undefined;
   for(const id of stageIds){
    const stage=stageById.get(id);if(!stage)continue;
    const task=stage.taskId?tasks.get(stage.taskId):undefined;
    const evidenceForStage=concreteEvidence(task?.directorAssessment);
    const verified=stage.status==='completed'&&task?.status==='Completed'&&task.applied===true&&task.directorAssessment?.decision==='ACCEPT'&&(task.outputCheck?.ok===true||evidenceForStage.length>0);
    const touched=stage.status==='completed'||stage.status==='running'||task?.status==='Completed'||task?.applied===true||stage.status==='blocked';
    if(verified&&(best==='not-started'||best==='applied-unverified')){best='verified';stageId=id;evidence=task?.outputCheck?.ok?['görev çıktısı doğrulandı',...evidenceForStage]:evidenceForStage;}
    else if(touched&&best==='not-started'){best='applied-unverified';stageId=id;evidence=evidenceForStage;}
   }
   return {requirementId:requirement.id,text:requirement.text,status:best,stageId,evidence};
  });
  return {
   items,
   verifiedRequirementIds:items.filter(item=>item.status==='verified').map(item=>item.requirementId),
   appliedUnverifiedRequirementIds:items.filter(item=>item.status==='applied-unverified').map(item=>item.requirementId),
   notStartedRequirementIds:items.filter(item=>item.status==='not-started').map(item=>item.requirementId),
   acceptable:items.length>0&&items.every(item=>item.status==='verified')
  };
}
