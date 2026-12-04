import {normalizeScope,normalizeDevelopmentFiles,inScope} from './workspace.js';
import {z} from 'zod';
import type {AutomaticRun,Task} from '../src/shared.js';
import {developmentQuotaMessage,isDevelopmentQuotaError} from '../src/development-quota.js';
export const roadmapSchema=z.object({goal:z.string().min(10).max(3000),summary:z.string().min(1).max(3000),stages:z.array(z.object({title:z.string().min(3).max(160),goal:z.string().min(10).max(3000),scope:z.array(z.string().min(1).max(250)).min(1).max(10),criteria:z.array(z.string().min(3).max(1000)).min(1).max(8)}).strict()).min(1).max(12)}).strict();
export const goalReviewSchema=z.object({reached:z.boolean(),summary:z.string().min(1).max(3000),evidence:z.array(z.string().min(1).max(1500)).min(1).max(12)}).strict();
export function settleStage(run:AutomaticRun,task:Task){
 const stage=run.stages[run.current];if(!stage||stage.taskId!==task.id)return;
 if(task.status==='Waiting for Credits'){run.phase='credits';run.summary=isDevelopmentQuotaError(task.error)?developmentQuotaMessage:'Kullanım limiti doldu. İlerleme kaydedildi.';return;}
 if(task.status==='Paused'){run.phase='paused';run.summary='Çalışma duraklatıldı.';return;}
 if(task.status==='Completed'&&task.applied&&task.directorAssessment?.decision==='ACCEPT'){
  stage.status='completed';stage.detail=task.directorAssessment.summary;run.current++;run.summary='Aşama tamamlandı; sıradaki aşamaya geçiliyor.';
 }else if(task.status==='Failed'||task.status==='Completed'||task.status==='Waiting for Approval'){
  stage.status='blocked';stage.detail=task.directorAssessment?.summary??task.error??'Doğrulama tamamlanamadı.';run.phase='blocked';run.summary='Aynı özellikte döngüye girilmedi. '+stage.detail;
 }
}
export function planSignature(title:string,scope:string[]){return title.toLocaleLowerCase('tr-TR').replace(/[^\p{L}\p{N}]/gu,'')+'|'+[...scope].sort().join('|');}

export function repairScope(task:Task,run:AutomaticRun){
 const allowed=run.stages.flatMap(stage=>stage.scope),scope=[...(task.scope??[])];
 for(const result of task.results??[]){if(result.passed)continue;const command=task.approvedPlan?.commands.find(command=>command.name===result.name),text=String(result.detail??'').replaceAll('\\','/');
  for(const match of text.matchAll(/\b((?:[A-Za-z0-9_.-]+\/)*tests?\/[A-Za-z0-9_./-]+\.(?:py|[cm]?[jt]sx?))(?=[:\s])/g)){
   const relative=command?.cwd&&!match[1].startsWith(command.cwd+'/')?command.cwd+'/'+match[1]:match[1];
   if(task.directWrite||inScope(relative,allowed))scope.push(relative);
  }
 }
 return task.directWrite?normalizeDevelopmentFiles(scope):normalizeScope([...new Set(scope)]);
}
