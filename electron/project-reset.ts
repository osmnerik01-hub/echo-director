import fs from 'node:fs';
import path from 'node:path';
import {memoryKey} from './memory.js';
import type {State} from '../src/shared.js';

export interface ProjectResetStateResult {
 removedTasks:number;
 removedRuns:number;
 removedEvidence:number;
 removedAttachments:number;
 memoryCleared:boolean;
 chatCleared:number;
 sessionCleared:boolean;
 schedulerCleared:number;
}

const normalized=(value?:string)=>value?path.resolve(value).toLowerCase():'';
const sameProject=(left?:string,right?:string)=>Boolean(normalized(left)&&normalized(left)===normalized(right));
const uuid=/^[a-f0-9-]{36}$/i;
const attachmentName=/^[a-f0-9-]{36}(?:\.[^.]+)?$/i;

/**
 * Yalnızca doğrudan yönetilen kökün altındaki hedefi siler. Yol gerçekten o
 * köke ait değilse veya bir bağlantı üzerinden dışarı çıkıyorsa dokunulmaz.
 */
function removeManaged(root:string,target:string,name:RegExp){
 const resolved=path.resolve(target);
 if(path.dirname(resolved).toLowerCase()!==root.toLowerCase()||!name.test(path.basename(resolved)))return false;
 try{
  if(!fs.existsSync(resolved))return false;
  if(fs.realpathSync(resolved).toLowerCase()!==resolved.toLowerCase())return false;
  fs.rmSync(resolved,{recursive:true,force:true});
  return true;
 }catch{return false;}
}

/** Yalnızca seçili projeye ait Director verisini siler; kaynak dosyalara dokunmaz. */
export function resetProjectState(state:State,projectPath:string,appRoot:string):ProjectResetStateResult{
 const project=path.resolve(projectPath),key=memoryKey(project);
 const parked=state.projectWork?.[key];
 const workflow=sameProject(state.workflow?.projectPath,project)?state.workflow:undefined;
 const automatic=sameProject(state.automatic?.projectPath,project)?state.automatic:undefined;
 const orchestration=sameProject(state.orchestration?.projectPath,project)?state.orchestration:undefined;
 // Proje değiştirildiğinde hedefin iş akışı projectWork altında park edilmiş olabilir.
 const targetWorkflow=workflow??parked?.workflow;
 const targetAutomatic=automatic??parked?.automatic;
 const referenced=new Set<string>();
 for(const id of [targetWorkflow?.taskId,...(targetWorkflow?.directorTaskIds??[])])if(id)referenced.add(id);
 for(const stage of targetAutomatic?.stages??[]){if(stage.taskId)referenced.add(stage.taskId);if(stage.plannedTaskId)referenced.add(stage.plannedTaskId);}
 const workflowIds=new Set([targetWorkflow?.id,targetAutomatic?.id].filter((id):id is string=>Boolean(id)));
 // Başka bir projenin kayıtlı iş akışının görevini bu sıfırlama sırasında silme.
 // projectWork[key] doğrudan bu projeye aittir; içindeki görevler korunmaz.
 const protectedElsewhere=new Set<string>();
 for(const [sessionKey,session] of Object.entries(state.projectWork??{})){
  if(sessionKey===key)continue;
  if(!sameProject(session.workflow?.projectPath,project))for(const id of [session.workflow?.taskId,...(session.workflow?.directorTaskIds??[])])if(id)protectedElsewhere.add(id);
  if(!sameProject(session.automatic?.projectPath,project))for(const stage of session.automatic?.stages??[]){if(stage.taskId)protectedElsewhere.add(stage.taskId);if(stage.plannedTaskId)protectedElsewhere.add(stage.plannedTaskId);}
 }
 if(!sameProject(state.workflow?.projectPath,project))for(const id of [state.workflow?.taskId,...(state.workflow?.directorTaskIds??[])])if(id)protectedElsewhere.add(id);
 if(!sameProject(state.automatic?.projectPath,project))for(const stage of state.automatic?.stages??[]){if(stage.taskId)protectedElsewhere.add(stage.taskId);if(stage.plannedTaskId)protectedElsewhere.add(stage.plannedTaskId);}
 const removed=state.tasks.filter(task=>(sameProject(task.projectPath,project)||referenced.has(task.id)||Boolean(task.workflowId&&workflowIds.has(task.workflowId)))&&!protectedElsewhere.has(task.id));
 const removedIds=new Set(removed.map(task=>task.id));
 const runsRoot=path.resolve(appRoot,'.echo-director','runs');
 const evidenceRoots=[path.resolve(appRoot,'.echo-director','evidence'),path.resolve(project,'.echo-director','evidence')];
 const attachmentsRoot=path.resolve(appRoot,'.echo-director','attachments');
 let removedRuns=0,removedEvidence=0,removedAttachments=0;
 // Başka bir projede hâlâ kullanılan ek dosyasını ortak yol olsa bile koru.
 const keptAttachments=new Set<string>();
 for(const task of state.tasks)if(!removedIds.has(task.id))for(const attachment of task.attachments??[])keptAttachments.add(path.resolve(attachment.path).toLowerCase());
 const removedAttachmentPaths=new Set<string>();
 for(const task of removed){
  if(task.runPath&&removeManaged(runsRoot,task.runPath,uuid))removedRuns++;
  for(const root of evidenceRoots)if(removeManaged(root,path.join(root,task.id),uuid))removedEvidence++;
  for(const attachment of task.attachments??[]){
   const file=path.resolve(attachment.path),normalizedFile=file.toLowerCase();
   if(keptAttachments.has(normalizedFile)||removedAttachmentPaths.has(normalizedFile))continue;
   if(removeManaged(attachmentsRoot,file,attachmentName)){removedAttachmentPaths.add(normalizedFile);removedAttachments++;}
  }
 }
 state.tasks=state.tasks.filter(task=>!removedIds.has(task.id));
 if(workflow)delete state.workflow;
 if(automatic)delete state.automatic;
 if(orchestration)delete state.orchestration;
 if(state.projectWork)delete state.projectWork[key];
 const memoryCleared=Boolean(state.memories?.[key]);if(state.memories)delete state.memories[key];
 const sessionCleared=Boolean(state.openCodeSessions?.[key]);if(state.openCodeSessions)delete state.openCodeSessions[key];
 if(state.chatSessions)delete state.chatSessions[key];
 const beforeChat=state.chat?.length??0;state.chat=(state.chat??[]).filter(message=>!sameProject(message.projectPath,project));
 if(state.creditWait&&removedIds.has(state.creditWait.taskId))delete state.creditWait;
 let schedulerCleared=0;
 if(state.scheduler){
  const before=state.scheduler.jobs.length;
  state.scheduler.jobs=state.scheduler.jobs.filter(job=>!sameProject(job.projectPath,project)&&!(job.taskId&&removedIds.has(job.taskId)));
  schedulerCleared=before-state.scheduler.jobs.length;
  if(schedulerCleared)state.scheduler.updatedAt=new Date().toISOString();
 }
 return {removedTasks:removedIds.size,removedRuns,removedEvidence,removedAttachments,memoryCleared,chatCleared:beforeChat-(state.chat?.length??0),sessionCleared,schedulerCleared};
}
