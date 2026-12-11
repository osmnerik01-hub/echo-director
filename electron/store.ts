import {compactRuntimeIdeas} from './runtime-ideas.js';
import fs from 'node:fs';
import path from 'node:path';
import { createHash,randomUUID } from 'node:crypto';
import { z } from 'zod';
import { planSchema, assessmentSchema } from './director-contracts.js';
import { type State, type Task, type Status } from '../src/shared.js';
import { normalizeDevelopmentModel } from '../src/development-quota.js';
import { compactState } from './state-compaction.js';
export function initialState(): State { return { version: 1, tasks: [], settings: { chatProvider:'chatgpt',developmentMode:'agent',maxAutoFixes: 3, singleTask: true, autonomousLoop: false, readOnly: true, mode: 'READ ONLY', maxMinutes: 30, autoFix: false, projectPath: '' }, creditBlocked: false, tests: [], chat: [], chatSessions: {}, openCodeSessions: {} }; }
export function redact(text: string): string { return text.replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]').replace(/\bAIza[\w-]{20,}/g, '[REDACTED]').replace(/\bsk-[\w-]+/g, '[REDACTED]').replace(/\beyJ[\w-]*\.[\w-]+\.[\w-]+/g, '[REDACTED]').replace(/((?:access_token|refresh_token|id_token|api_key|authorization)["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[REDACTED]'); }
const taskSchemaBase = z.object({ id:z.string().uuid(),title:z.string(),prompt:z.string(),status:z.enum(['Pending','Running','Completed','Failed','Paused','Waiting for Credits','Waiting for Approval']),createdAt:z.string(),updatedAt:z.string(),logs:z.array(z.object({at:z.string(),kind:z.string(),text:z.string()})),threadId:z.string().optional(),turnId:z.string().optional(),error:z.string().optional(),attempts:z.number().int().nonnegative(),mode:z.enum(['READ ONLY','WRITE WITH APPROVAL']).optional(),phase:z.enum(['Idle','Preparing','Coding','Testing','Evaluating','Review','Applied','Stopped']).optional(),projectPath:z.string().optional(),scope:z.array(z.string()).optional(),criteria:z.array(z.string()).optional(),fixAttempts:z.number().int().min(0).max(3).optional(),autoFix:z.boolean().optional(),maxFixes:z.number().int().min(0).max(3).optional(),maxMinutes:z.number().min(1).max(240).optional(),deadline:z.number().optional(),applied:z.boolean().optional(),runPath:z.string().optional(),checkpoint:z.string().optional(),progress:z.number().optional(),changes:z.array(z.object({path:z.string(),kind:z.enum(['added','modified','deleted']),before:z.string().optional(),after:z.string().optional(),unexpected:z.boolean(),preview:z.string()})).optional(),results:z.array(z.any()).optional(),review:z.any().optional(),approvedPlan:z.any().optional(),planHash:z.string().optional(),history:z.array(z.object({at:z.string(),phase:z.string(),detail:z.string()})).optional() });
const attachmentSchema=z.object({id:z.string().uuid(),name:z.string(),path:z.string(),image:z.boolean()});
const taskSchema=taskSchemaBase.extend({attachments:z.array(attachmentSchema).optional(),focused:z.boolean().optional(),modelCalls:z.number().int().nonnegative().optional(),model:z.string().optional(),reasoningEffort:z.string().optional(),browserChannel:z.enum(['chromium','chrome']).optional(),countedCompletion:z.boolean().optional(),routing:z.any().optional(),visualEvidence:z.any().optional(),visualError:z.string().optional(),projectBrowserFailure:z.boolean().optional(),directWrite:z.boolean().optional(),role:z.enum(['DIRECTOR','DEVELOPER']).optional(),workflowId:z.string().optional(),simulated:z.boolean().optional(),startedAt:z.string().optional(),endedAt:z.string().optional(),directorAssessment:assessmentSchema.optional(),sessionDeadline:z.number().optional()});
const schedulerReservationSchema=z.object({rpm:z.number().nullable(),tpm:z.number().nullable(),rpd:z.number().nullable(),tpd:z.number().nullable(),concurrent:z.number().nullable(),inputTokens:z.number(),outputTokens:z.number(),source:z.enum(['gateway','unknown']),atomic:z.boolean(),gatewayRequestId:z.string().optional(),acquiredAt:z.string(),releasedAt:z.string().optional()});
const schedulerJobSchema=z.object({id:z.string(),projectPath:z.string(),goal:z.string(),kind:z.string(),priority:z.number(),modelId:z.string().nullable(),status:z.enum(['Queued','Waiting for Quota','Processing','Completed','Failed','Retry Pending','Cancelled']),createdAt:z.string(),updatedAt:z.string(),availableAt:z.number(),attempts:z.number().int().nonnegative(),maxAttempts:z.number().int().positive(),inputTokens:z.number(),outputTokens:z.number(),taskId:z.string().optional(),error:z.string().optional(),failureKind:z.string().optional(),waitReason:z.string().optional(),reservation:schedulerReservationSchema.optional(),finishedAt:z.string().optional()}).passthrough();
const schedulerStateSchema=z.object({jobs:z.array(schedulerJobSchema),updatedAt:z.string()});
const orchestrationSchema=z.object({runId:z.string(),projectPath:z.string(),project:z.string(),requirements:z.object({count:z.number().int().nonnegative(),ids:z.array(z.string()),fingerprint:z.string()}),completed:z.array(z.string()),inProgress:z.array(z.string()),pending:z.array(z.string()),currentPackage:z.number().int().nonnegative(),lastVerified:z.array(z.string()),blockers:z.array(z.string()),next:z.array(z.string()),decisions:z.array(z.string()),flow:z.array(z.object({step:z.enum(['goal','analysis','requirements','roadmap','roadmap-audit','task-split','model-quota','development','verification','repair','stage-acceptance','next-stage','goal-audit']),status:z.enum(['pending','active','completed','blocked']),detail:z.string().optional(),at:z.string().optional()})),stages:z.array(z.object({stageId:z.string(),title:z.string(),status:z.enum(['pending','running','completed','blocked']),requirementIds:z.array(z.string()),evidence:z.array(z.string()),decision:z.string().optional(),updatedAt:z.string()})),updatedAt:z.string()});
const baseStateSchema = z.object({ scheduler:schedulerStateSchema.optional(), orchestration:orchestrationSchema.optional(), automatic:z.object({attachments:z.array(attachmentSchema).optional(),execution:z.enum(['focused','roadmap']).optional(),agent:z.boolean().optional(),approvedThrough:z.number().int().nonnegative().optional(),webDelivery:z.boolean().optional(),designPreview:z.string().optional(),deliveryVerified:z.boolean().optional(),sourceDigest:z.string().optional(),requestKey:z.string().optional(),intelligent:z.object({planId:z.string(),originalGoal:z.string(),summary:z.string(),capacity:z.object({source:z.enum(['gateway','unknown']),modelId:z.string().optional(),contextWindow:z.number().nullable(),maxOutput:z.number().nullable()}),warnings:z.array(z.string()),plan:z.any(),context:z.any()}).optional(),coverage:z.any().optional(),completionAudit:z.any().optional(),id:z.string(),projectPath:z.string(),goal:z.string(),summary:z.string(),phase:z.enum(['planning','awaiting','running','paused','credits','completed','blocked']),stages:z.array(z.object({id:z.string(),title:z.string(),goal:z.string(),scope:z.array(z.string()),criteria:z.array(z.string()),status:z.enum(['pending','running','completed','blocked']),taskId:z.string().optional(),detail:z.string().optional(),plannedTaskId:z.string().optional(),requirementIds:z.array(z.string()).optional(),dependsOn:z.array(z.string()).optional(),routing:z.any().optional()})),current:z.number().int().nonnegative(),signatures:z.array(z.string()),createdAt:z.string(),updatedAt:z.string()}).optional(), repositoryBindings:z.record(z.string(),z.string()).default({}),externalApps:z.array(z.object({id:z.string(),name:z.string(),executable:z.string(),args:z.array(z.string())})).default([]),fullAccessProjects:z.array(z.string()).default([]),chat:z.array(z.object({id:z.string(),projectPath:z.string(),role:z.enum(['user','assistant']),origin:z.enum(['chatgpt','codex']).optional(),source:z.enum(['manual-chatgpt','codex','chatgpt-plan','api']).optional(),status:z.enum(['streaming','completed','interrupted','failed']).optional(),refs:z.array(z.object({path:z.string(),line:z.number().int().positive().optional()})).optional(),model:z.string().optional(),text:z.string(),at:z.string(),development:z.boolean().optional(),error:z.boolean().optional()})).default([]),chatSessions:z.record(z.string(),z.object({threadId:z.string(),model:z.string().optional(),updatedAt:z.string()})).default({}),openCodeSessions:z.record(z.string(),z.object({id:z.string(),projectPath:z.string(),model:z.string().optional(),title:z.string().optional(),createdAt:z.string(),updatedAt:z.string(),turns:z.number().int().nonnegative()})).default({}),version:z.literal(1),tasks:z.array(taskSchema),settings:z.object({openCodeModel:z.string().optional(),developmentMode:z.enum(['agent','guided']).default('agent'),chatProvider:z.enum(['chatgpt','codex','chatgpt-plan','api']).default('chatgpt'),selfHealingEnabled:z.boolean().default(false),selfImprovementEnabled:z.boolean().default(false),healingSourceRoot:z.string().optional(),maxAutoFixes:z.number().int().min(0).max(3),singleTask:z.boolean(),autonomousLoop:z.boolean(),readOnly:z.boolean(),mode:z.enum(['READ ONLY','WRITE WITH APPROVAL']).default('READ ONLY'),maxMinutes:z.number().int().min(1).max(240).default(30),autoFix:z.boolean().default(false),projectPath:z.string().default(''),githubOwner:z.string().default('osmnerik01-hub'),modelId:z.string().default(''),reasoningEffort:z.string().default(''),gitHubRoot:z.string().default('PRIVATE_LOCAL_PATH'),autoOpenSourceTree:z.boolean().default(true),browserChannel:z.enum(['chromium','chrome']).default('chrome'),directWrites:z.boolean().default(true),maxTasks:z.number().int().min(1).max(3).default(1)}),memories:z.record(z.string(),z.any()).default({}),workflow:z.object({ideaIds:z.array(z.string()).optional(),id:z.string(),projectPath:z.string(),simulated:z.boolean(),scenario:z.enum(['success','revision','credits','crash','malformed','blocked']),phase:z.enum(['Idle','Planning','AwaitingDeveloper','Developing','Testing','Reviewing','AwaitingApply','Completed','Paused','WaitingCredits','Failed']),summary:z.string(),startedAt:z.string(),endedAt:z.string().optional(),deadline:z.number(),maxTasks:z.number().int().min(1).max(3),completedTasks:z.number().int().nonnegative(),plan:planSchema.optional(),taskId:z.string().optional(),directorTaskIds:z.array(z.string()),error:z.string().optional(),authorized:z.boolean().optional(),cancelled:z.boolean().optional(),simulationStep:z.number().optional()}).optional(),creditBlocked:z.boolean(),tests:z.array(z.object({name:z.string(),passed:z.boolean(),detail:z.string(),at:z.string()}).passthrough()),creditWait:z.object({taskId:z.string(),attempts:z.number(),nextCheckAt:z.number(),deadline:z.number(),ready:z.boolean().optional()}).optional() });
const stateSchema=baseStateSchema.extend({projectWork:z.record(z.string(),z.object({workflow:baseStateSchema.shape.workflow,automatic:baseStateSchema.shape.automatic,orchestration:orchestrationSchema.optional()})).optional()});
const projectRecordSchema=z.object({
 chat:stateSchema.shape.chat,
 session:stateSchema.shape.chatSessions.unwrap().valueType.optional(),
 memory:z.object({projectPath:z.string()}).passthrough().optional()
});
type ProjectRecord={chat:NonNullable<State['chat']>;session?:NonNullable<State['chatSessions']>[string];memory?:NonNullable<State['memories']>[string]};

export function replaceAtomically(source: string, target: string, rename = fs.renameSync, wait = (ms: number) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,ms); }) {
 // Windows virus scanners can briefly hold a freshly written file. Preserve atomic replacement;
 // never delete the destination or fall back to a non-atomic overwrite.
 for (let attempt=0; ;attempt++) { try { rename(source,target); return; } catch (error) { const code=(error as NodeJS.ErrnoException).code; if (attempt>=5 || !['EPERM','EACCES','EBUSY'].includes(code ?? '')) throw error; wait(20*(attempt+1)); } }
}
export class Store {
 state: State; file: string; private pendingSave:NodeJS.Timeout|undefined;
 private readonly projects:string;
 private readonly savedProjects=new Map<string,string>();
 scheduleSave(){if(!this.pendingSave)this.pendingSave=setTimeout(()=>{this.pendingSave=undefined;this.save();},500);}
 flush(){if(this.pendingSave){clearTimeout(this.pendingSave);this.pendingSave=undefined;this.save();}}
 constructor(directory: string) {
  fs.mkdirSync(directory, { recursive: true }); this.file = path.join(directory, 'state.json');
  this.projects=path.join(directory,'projects');
  this.state = initialState();
  let loaded = false;
  for (const file of [this.file, this.file + '.bak']) {
   if (!fs.existsSync(file)) continue;
   try { this.state = stateSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))) as State; loaded = true; break; } catch { /* Preserve damaged file and try backup. */ }
  }
  if (!loaded && fs.existsSync(this.file)) throw Error('Durum dosyası ve yedek okunamadı. Dosyalar korundu.');
  this.loadProjects();
  compactRuntimeIdeas(this.state.chat??[]);
  for(const memory of Object.values(this.state.memories??{})){
   const summary=memory.analysisSummary;
   if(!summary)continue;
   const fromDiscussion=Object.values(memory.discussionAnalyses??{}).some(item=>item?.text.slice(0,3000)===summary)||
    /; son sohbet modu (?:chat|analysis|architecture|issues|plan)\.$/.test(summary);
   if(!fromDiscussion)continue;
   memory.discussionSummary??=summary;
   memory.discussionFiles??=memory.analysisFiles;
   delete memory.analysisSummary;delete memory.analysisFiles;delete memory.analysisAt;
  }
  this.state.settings = { ...this.state.settings, singleTask: true, autonomousLoop: false, readOnly: true, mode: 'READ ONLY' };
  // Önceki sürümlerde kayıtlı OpenRouter/Google modeli varsa geliştirme OpenCode
  // sağlayıcısındaki varsayılan modele taşınır. Boş değer Codex seçeneğidir.
  this.state.settings.openCodeModel = normalizeDevelopmentModel(this.state.settings.openCodeModel);
  for (const task of this.state.tasks) if (['Running','Waiting for Approval'].includes(task.status)) { task.status = 'Paused'; task.updatedAt = new Date().toISOString(); task.logs.push({ at: task.updatedAt, kind: 'system', text: 'Uygulama yeniden açıldı. Görev otomatik başlatılmadı.' }); }
  if(this.state.workflow&&['Planning','Developing','Testing','Reviewing'].includes(this.state.workflow.phase)){this.state.workflow.phase='Paused';this.state.workflow.summary='Uygulama yeniden açıldı. Devam etmek için onay gerekli.';}
  if(this.state.automatic&&['running','planning'].includes(this.state.automatic.phase)){this.state.automatic.phase='paused';this.state.automatic.summary='Uygulama yeniden açıldı. Otomatik geliştirmeyi sürdürmek için başlatın.';}
  compactState(this.state);
  this.save();
 }
 private projectKey(directory:string){return createHash('sha256').update(path.resolve(directory).toLowerCase()).digest('hex');}
 private loadProjects(){
  if(!fs.existsSync(this.projects))return;
  const records=new Map<string,NonNullable<ReturnType<typeof this.readProject>>>();
  for(const entry of fs.readdirSync(this.projects,{withFileTypes:true})){
   if(!entry.isDirectory()||!/^[a-f0-9]{64}$/.test(entry.name))continue;
   const record=this.readProject(entry.name);
   if(record)records.set(entry.name,record);
  }
  this.state.memories??={};this.state.chatSessions??={};
  this.state.chat=(this.state.chat??[]).filter(message=>!records.has(this.projectKey(message.projectPath)));
  for(const [key,record] of records){
   if(record.memory)this.state.memories[key]=record.memory;else delete this.state.memories[key];
   if(record.session)this.state.chatSessions[key]=record.session;else delete this.state.chatSessions[key];
   this.state.chat.push(...record.chat);
  }
  this.state.chat.sort((a,b)=>a.at.localeCompare(b.at));
 }
 private readProject(key:string){
  const file=path.join(this.projects,key,'project.json');
  if(!fs.existsSync(file))return;
  const raw=fs.readFileSync(file,'utf8');
  const data=projectRecordSchema.parse(JSON.parse(raw));
  // Eski sürümlerde proje yolu henüz seçilmemişken oluşmuş boş yollu bir hafıza
  // kaydı bulunabilir. Boş yol sahiplik iddiası taşımaz; kayıt silinmez, bulunduğu
  // klasörde olduğu gibi korunur. Dolu yollu kayıtlar için katı sahiplik denetimi
  // sürer: başka klasöre ait veri sessizce karıştırılmaz.
  const foreignChat=data.chat.some(message=>this.projectKey(message.projectPath)!==key);
  const foreignMemory=Boolean(data.memory?.projectPath&&this.projectKey(data.memory.projectPath)!==key);
  if(foreignChat||foreignMemory)throw Error('Proje hafızası farklı bir klasöre ait.');
  this.savedProjects.set(key,raw);
  return data as ProjectRecord;
 }
 private saveProjects(){
  const records=new Map<string,ProjectRecord>();
  for(const key of this.savedProjects.keys())records.set(key,{chat:[]});
  for(const [key,memory] of Object.entries(this.state.memories??{})){
   if(/^[a-f0-9]{64}$/.test(key))records.set(key,{chat:[],memory});
  }
  for(const [key,session] of Object.entries(this.state.chatSessions??{})){
   if(!/^[a-f0-9]{64}$/.test(key))continue;
   const record=records.get(key)??{chat:[]};record.session=session;records.set(key,record);
  }
  for(const message of this.state.chat??[]){
   const key=this.projectKey(message.projectPath);
   const record=records.get(key)??{chat:[]};record.chat.push(message);records.set(key,record);
  }
  for(const [key,record] of records){
   const payload=JSON.stringify(record,null,2);
   if(this.savedProjects.get(key)===payload)continue;
   const directory=path.join(this.projects,key),file=path.join(directory,'project.json'),tmp=file+'.tmp';
   fs.mkdirSync(directory,{recursive:true});
   fs.writeFileSync(tmp,payload,{mode:0o600});replaceAtomically(tmp,file);
   this.savedProjects.set(key,payload);
  }
 }
 /** Bir projenin ayrı kayıt klasörünü kaldırır; sonraki save() onu yeniden oluşturmaz. */
 forgetProject(directory:string){
  const key=this.projectKey(directory);
  this.savedProjects.delete(key);
  try{fs.rmSync(path.join(this.projects,key),{recursive:true,force:true});}catch{/* Eski kayıt sonraki açılışta okunamazsa durumu etkilemez. */}
 }
 save() {
  if(this.pendingSave){clearTimeout(this.pendingSave);this.pendingSave=undefined;}
  const {chat,chatSessions,memories,...global}=compactState(this.state);
  this.saveProjects();
  const tmp=this.file+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(global,null,2),{mode:0o600});
  if(fs.existsSync(this.file)){
   try{
    const {chat,chatSessions,memories,...backup}=stateSchema.parse(JSON.parse(fs.readFileSync(this.file,'utf8')));
    const backupFile=this.file+'.bak';
    fs.writeFileSync(backupFile+'.tmp',JSON.stringify(backup,null,2),{mode:0o600});
    replaceAtomically(backupFile+'.tmp',backupFile);
   }catch{/* Keep last valid backup. */}
  }
  replaceAtomically(tmp,this.file);
 }
 create(title: string, prompt: string) { const now = new Date().toISOString(); const task: Task = { id: randomUUID(), title:redact(title), prompt:redact(prompt), status: 'Pending', createdAt: now, updatedAt: now, logs: [], attempts: 0 }; this.state.tasks.unshift(task); this.save(); return task; }
 get(id: string) { const task = this.state.tasks.find(t => t.id === id); if (!task) throw Error('Görev bulunamadı.'); return task; }
 update(id: string, status: Status, error?: string) { const task = this.get(id); task.status = status; task.updatedAt = new Date().toISOString(); task.error = error ? redact(error) : undefined; this.save(); }
 log(id: string, kind: string, message: string) { const task = this.get(id); task.logs.push({ at: new Date().toISOString(), kind, text: redact(message).slice(0,16000) }); if (task.logs.length > 1200) task.logs.splice(0, task.logs.length - 1200); this.save(); }
}
