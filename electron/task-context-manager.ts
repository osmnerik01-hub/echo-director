import {createHash} from 'node:crypto';
import {estimateTokens,verifyTaskOutput} from './intelligent-task-planner.js';
import type {IntelligentPlan,OutputCheck,PlannedTask} from './intelligent-task-planner.js';

export type TaskStatus='pending'|'in_progress'|'completed'|'failed';

export interface TaskTestResult {
 command:string;
 status:'pass'|'fail'|'skip';
 detail?:string;
}
export interface TaskResult {
 summary:string;
 output?:string;
 coveredFragmentIds?:string[];
 decisions:string[];
 changedFiles:string[];
 tests:TaskTestResult[];
 knownIssues:string[];
 nextNotes:string[];
}
export interface TaskContextRecord {
 planId:string;
 taskId:string;
 subGoalId:string;
 title:string;
 definition:string;
 sourceRequirementIds:string[];
 dependsOn:string[];
 status:TaskStatus;
 attempts:number;
 startedAt?:string;
 completedAt?:string;
 result?:TaskResult;
 outputCheck?:OutputCheck;
}
export interface TaskContextState {
 version:1;
 planId:string;
 originalGoal:string;
 originalGoalHash:string;
 records:TaskContextRecord[];
}
export interface PreparedTaskContext {
 taskId:string;
 context:string;
 prompt:string;
 includedDependencyIds:string[];
 includedRequirementIds:string[];
 estimatedTokens:number;
 warnings:string[];
}

const fold=(value:string)=>value.replace(/\s+/g,' ').trim().toLocaleLowerCase('tr-TR');
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
const unique=(values:string[])=>[...new Set(values.map(value=>value.trim()).filter(Boolean))];

function cleanResult(result:TaskResult):TaskResult {
 return {
  summary:result.summary.trim(),
  output:result.output,
  coveredFragmentIds:result.coveredFragmentIds?[...new Set(result.coveredFragmentIds)]:undefined,
  decisions:unique(result.decisions),
  changedFiles:unique(result.changedFiles),
  tests:result.tests.filter(test=>test.command.trim()),
  knownIssues:unique(result.knownIssues),
  nextNotes:unique(result.nextNotes)
 };
}

/**
 * Görev başına bağlam tutar. Yalnızca bağımlılık kapanışındaki tamamlanmış işler
 * yeni göreve taşınır; tüm proje geçmişi her çağrıya gönderilmez.
 */
export function createTaskContextManager(plan:IntelligentPlan,planId='plan-1') {
 if(!plan.tasks.length)throw Error('Plan içinde görev bulunamadı.');
 const taskById=new Map<string,PlannedTask>(plan.tasks.map(task=>[task.id,task]));
 const records=new Map<string,TaskContextRecord>(plan.tasks.map(task=>[task.id,{
  planId,
  taskId:task.id,
  subGoalId:task.subGoalId,
  title:task.title,
  definition:task.prompt,
  sourceRequirementIds:[...task.requirementIds],
  dependsOn:[...task.dependsOn],
  status:'pending',
  attempts:0
 }]));

 const requirementText=(id:string)=>plan.requirements.find(item=>item.id===id)?.text??id;
 const dependencyClosure=(taskId:string):string[]=>{
  const seen=new Set<string>();
  const visit=(id:string)=>{
   for(const parent of records.get(id)?.dependsOn??[]){
    if(seen.has(parent)||!records.has(parent))continue;
    seen.add(parent);
    visit(parent);
   }
  };
  visit(taskId);
  return [...seen];
 };
 const requireRecord=(taskId:string):TaskContextRecord=>{
  const record=records.get(taskId);
  if(!record)throw Error('Bilinmeyen görev: '+taskId);
  return record;
 };

 function statusOf(taskId:string):TaskStatus {
  return records.get(taskId)?.status??'failed';
 }
 function readyTasks():string[] {
  return plan.order.filter(taskId=>{
   const record=records.get(taskId);
   return record?.status==='pending'&&record.dependsOn.every(id=>statusOf(id)==='completed');
  });
 }
 function pendingTitles():string[] {
  return plan.order.filter(taskId=>records.get(taskId)?.status!=='completed').map(taskId=>records.get(taskId)?.title??taskId);
 }

 function prepare(taskId:string,budget=4000):PreparedTaskContext {
  const record=requireRecord(taskId);
  const task=taskById.get(taskId)!;
  const warnings:string[]=[];
  const includedDependencyIds=dependencyClosure(taskId).filter(id=>statusOf(id)==='completed');
  const completed=includedDependencyIds.map(id=>records.get(id)!);
  const decisions=unique(completed.flatMap(item=>item.result?.decisions??[]));
  const files=unique(completed.flatMap(item=>item.result?.changedFiles??[]));
  const tests=completed.flatMap(item=>item.result?.tests??[]);
  const testLines=tests.map(test=>test.status.toUpperCase()+': '+test.command+(test.detail?' — '+test.detail:''));
  const issues=unique(completed.flatMap(item=>item.result?.knownIssues??[]));
  const notes=unique(completed.flatMap(item=>item.result?.nextNotes??[]));
  const completedTitles=completed.map(item=>item.title);
  const pending=pendingTitles();
  const requirements=task.requirementIds.map(requirementText);
  const required=[
   'GÖREV BAĞLAMI ('+taskId+')',
   'ANA HEDEF: '+plan.mainGoal.id+' — '+plan.mainGoal.title+' | ALT HEDEFLER: '+plan.mainGoal.subGoalIds.join(', '),
   'ANA HEDEF KAYDI: orijinal kullanıcı isteği değiştirilmeden saklanır; bu görevde kaynak gereksinimler tam metin olarak verilir.',
   'GÖREV TANIMI: '+record.title,
   'KAYNAK GEREKSİNİMLER: '+requirements.join(' | '),
   'KABUL: KAYNAK GEREKSİNİMLER tam olarak karşılanmalı; kesik çıktı, eksik/bozuk JSON veya yarım kod kabul edilmez.'
  ];
  const optional=[
   'TAMAMLANAN BAĞIMLI İŞLER: '+(completedTitles.join('; ')||'yok'),
   'TEKNİK KARARLAR: '+(decisions.join('; ')||'yok'),
   'DEĞİŞTİRİLEN DOSYALAR: '+(files.join(', ')||'yok'),
   'TEST SONUÇLARI: '+(testLines.join('; ')||'yok'),
   'BİLİNEN HATALAR: '+(issues.join('; ')||'yok'),
   'SONRAKİ GÖREVE NOTLAR: '+(notes.join('; ')||'yok'),
   'BEKLEYEN İŞLER: '+(pending.join('; ')||'yok')
  ];
  let lines=[...required,...optional];
  const warningLines=()=>warnings.length?['UYARILAR: '+warnings.join(' | ')]:[];
  const assemble=()=>task.prompt+'\n\n'+[...lines,...warningLines()].join('\n');
  let prompt=assemble();
  while(estimateTokens(prompt)>budget&&optional.length){
   const removed=optional.pop()!;
   lines=lines.filter(line=>line!==removed);
   warnings.push('Bağlam bütçesi için '+(removed.split(':')[0]??'bir bölüm')+' çıkarıldı; tam kayıtta korundu.');
   prompt=assemble();
  }
  let context=[...lines,...warningLines()].join('\n');
  prompt=task.prompt+'\n\n'+context;
  const beforeFinalWarning=estimateTokens(prompt);
  if(beforeFinalWarning>budget)warnings.push('Bağlam bütçesi aşıldı ('+beforeFinalWarning+'>'+budget+'); görev metni daha fazla bölünemedi.');
  context=[...lines,...warningLines()].join('\n');
  prompt=task.prompt+'\n\n'+context;
  const estimatedTokens=estimateTokens(prompt);
  return {taskId,context,prompt,includedDependencyIds,includedRequirementIds:[...task.requirementIds],estimatedTokens,warnings};
 }

 function start(taskId:string):TaskContextRecord {
  const record=requireRecord(taskId);
  if(record.status==='completed')throw Error('Görev zaten tamamlandı: '+taskId);
  if(!record.dependsOn.every(id=>statusOf(id)==='completed'))throw Error('Bağımlılıklar tamamlanmadı: '+taskId);
  record.status='in_progress';
  record.startedAt??=new Date().toISOString();
  record.attempts+=1;
  return {...record};
 }

 function complete(taskId:string,result:TaskResult):{record:TaskContextRecord;check:OutputCheck} {
  const record=requireRecord(taskId);
  const cleaned=cleanResult(result);
  const check=verifyTaskOutput(plan,taskId,cleaned.output??cleaned.summary,cleaned.coveredFragmentIds);
  record.result=cleaned;
  record.outputCheck=check;
  record.completedAt=new Date().toISOString();
  record.status=check.ok?'completed':'failed';
  return {record:{...record},check};
 }

 function fail(taskId:string,reason:string):TaskContextRecord {
  const record=requireRecord(taskId);
  record.status='failed';
  record.result={summary:reason,decisions:[],changedFiles:[],tests:[],knownIssues:[reason],nextNotes:[]};
  record.completedAt=new Date().toISOString();
  return {...record};
 }

 function snapshot(taskId?:string):TaskContextState {
  const values=taskId?[requireRecord(taskId)]:[...records.values()];
  return {version:1,planId,originalGoal:plan.originalGoal,originalGoalHash:hash(plan.originalGoal),records:values.map(record=>({...record,dependsOn:[...record.dependsOn],sourceRequirementIds:[...record.sourceRequirementIds]}))};
 }

 function restore(state:TaskContextState):void {
  if(state.version!==1)throw Error('Desteklenmeyen bağlam kaydı sürümü.');
  if(state.planId!==planId||state.originalGoalHash!==hash(plan.originalGoal)||(state.originalGoal!==undefined&&state.originalGoal!==plan.originalGoal))throw Error('Bağlam kaydı plan ile eşleşmiyor.');
  const incoming=new Map(state.records.map(record=>[record.taskId,record]));
  for(const [id,record] of records){
   const saved=incoming.get(id);
   if(!saved)continue;
   if(fold(saved.definition)!==fold(record.definition)||fold(saved.sourceRequirementIds.join('|'))!==fold(record.sourceRequirementIds.join('|')))throw Error('Bağlam kaydı görev tanımıyla çelişiyor: '+id);
   if(saved.status==='completed'&&(!saved.result||!saved.outputCheck?.ok))throw Error('Bağlam kaydında geçersiz tamamlandı durumu: '+id);
   records.set(id,{...saved,dependsOn:[...record.dependsOn],sourceRequirementIds:[...record.sourceRequirementIds]});
  }
 }

 return {prepare,start,complete,fail,readyTasks,pendingTitles,snapshot,restore,taskIds:()=>[...records.keys()]};
}

export function parseTaskContextState(value:unknown):TaskContextState {
 if(!value||typeof value!=='object')throw Error('Geçersiz bağlam kaydı.');
 const state=value as TaskContextState;
 if(state.version!==1||typeof state.planId!=='string'||typeof state.originalGoalHash!=='string'||(state.originalGoal!==undefined&&typeof state.originalGoal!=='string')||!Array.isArray(state.records))throw Error('Geçersiz bağlam kaydı.');
 return state;
}
