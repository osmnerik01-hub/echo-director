import {directorToolResult,type DirectorTool} from './opencode-director-tools.js';
import {developmentProjectContext} from './development-context.js';
import {memoryKey} from './memory.js';
import {beginOpenCodeSession,completeOpenCodeTurn,projectSession,resetOpenCodeSession} from './opencode-session.js';
import {codexAttachmentInput} from './development-attachments.js';
import {LocalExecutor} from './local-executor.js';
import {runOpenCode,OpenCodeQuotaError,openCodeResumePrompt} from './opencode.js';
import {developmentQuotaMessage,isDevelopmentQuotaError} from '../src/development-quota.js';
import {estimateTokens,formatTokenLimit,modelRateLimit,pruneRateEntries,rateUsage,rateWaitMs,type ModelRateLimit,type RateEntry} from '../src/model-rate-limits.js';
import {ValidationBlockedError} from './dotnet-validation.js';
import type {ForceApproval} from './process-supervisor.js';
import {changesForAsync,prepareDirectWorkspaceAsync,prepareWorkspaceAsync} from './background-work.js';
import { inspectProject } from './project-profile.js';
import { isolatedToolConfig,verifyToolIsolation } from './tool-isolation.js';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Manager, isLimitError } from './manager.js';
import { Store, redact } from './store.js';
import { inspectGit, initializeRepository } from './git.js';
import { taskDirectory, normalizeScope, normalizeDevelopmentFiles, validateApply, applyApproved, digest, inside, validateManagedRun } from './workspace.js';
import { discoverPlan, evaluate, Pipeline } from './pipeline.js';
import type { Task, TaskOptions, Mode, DirectorAssessment } from '../src/shared.js';
import { verifyIsolation } from './isolation.js';
import { FULL_PROFILE,WRITE_PROFILE } from './rpc.js';
import type { RpcMessage, RpcClient } from './rpc.js';
export const waitInterval = (attempt:number) => Math.min(15*60*1000,60000*2**Math.min(attempt,4));
export function developmentInput(task:Task,prompt:string){
 const handoff=task.focused?'\n\nHANDOFF: When the requested edits are ready, return control immediately to Director. Director runs configured build, tests and browser checks. Do not duplicate that suite or create temporary mock servers, visual harnesses, or fixture infrastructure unless explicitly requested. Report changes and any checks Director needs to perform.':'';
 return prompt+handoff+'\n\nAPPROVED ACCEPTANCE CRITERIA (all are required):\n'+(task.criteria??[]).map((criterion,index)=>(index+1)+'. '+criterion).join('\n')+(task.directWrite?'\nFULL PROJECT ACCESS. Suggested starting files (not a whitelist): ':'\nAPPROVED FILE SCOPE: ')+JSON.stringify(task.scope??[])+'\nImplement all criteria before reporting completion. Never invent data or weaken tests to obtain a pass.';
}
export const canFix = (task:Task,now=Date.now()) => Boolean(task.autoFix&&(task.fixAttempts??0)<Math.min(3,task.maxFixes??0)&&now<(task.deadline??0));
export class Controller extends Manager {
 approveProcessForce:ForceApproval|undefined;
 beforeProjectChange:((directory:string)=>Promise<void>)|undefined;
 private changingProject=false;
 get projectChanging(){return this.changingProject;}
 protected projectSelected(_previous:string,_next:string){}
 projectTools:((task:Task,isActive:()=>boolean)=>DirectorTool[])|undefined;
 private codexTools?:{threadId:string;tools:DirectorTool[]};
 beforeProjectChecks:((task:Task)=>Promise<void>)|undefined;
 afterProjectChecks:((task:Task)=>Promise<void>)|undefined;
 async verifyIsolation(includeTests=false){if(!this.rpc)throw Error('Codex bağlantısı yok.');return verifyIsolation(this.rpc,this.root,includeTests);}
 protected openCodeExecutor:LocalExecutor|undefined;
 protected override get usesExternalDevelopment(){return Boolean(this.openCodeModel&&this.activeId&&this.store.get(this.activeId).directWrite);}
 protected get openCodeModel(){return this.store.state.settings.openCodeModel||undefined;}
 private rateLedger=new Map<string,RateEntry[]>();
 private rateWait(model:string,tokens:number,limit:ModelRateLimit,requests=1){return rateWaitMs(this.rateLedger.get(model)??[],tokens,limit,Date.now(),requests);}
 private recordRate(model:string,tokens:number){const entries=this.rateLedger.get(model)??[];entries.push({at:Date.now(),tokens:Math.max(1,Math.round(tokens))});this.rateLedger.set(model,pruneRateEntries(entries).slice(-200));}
 private rateSummary(model:string,limit:ModelRateLimit){const usage=rateUsage(this.rateLedger.get(model)??[]);return `RPM ${usage.requests}/${limit.rpm} · TPM ${formatTokenLimit(usage.tokens)}/${formatTokenLimit(limit.tpm)} · RPD ${limit.rpd}`;}
 private waitingCancelled(epoch:number,owner:string|null){return this.closing||this.epoch!==epoch||(owner?this.activeId!==owner:this.store.state.automatic?.phase==='paused');}
 private async waitTurn(ms:number,epoch:number,owner:string|null){
  const until=Date.now()+Math.max(1,ms);
  while(Date.now()<until){
   if(this.waitingCancelled(epoch,owner))throw Error('Ücretsiz katman beklemesi sırasında çalışma durduruldu. İlerleme korundu.');
   await new Promise(resolve=>setTimeout(resolve,Math.max(1,Math.min(500,until-Date.now()))));
  }
 }
 private extendDeadline(task:Task,wait:number){if(!task.deadline)return;task.deadline+=wait;this.arm(task);}
 // Proje başına kalıcı OpenCode sohbeti. Aynı projedeki planlama ve geliştirme
 // turları aynı oturumu sürdürür; yeni proje kendi oturumunu açar.
 private storedOpenCodeSession(cwd:string){
  return projectSession(this.store.state.openCodeSessions,cwd);
 }
 private touchOpenCodeSession(cwd:string,id:string,model:string){
  beginOpenCodeSession(this.store.state.openCodeSessions??={},cwd,id,model);
  this.store.scheduleSave();
 }
 private noteOpenCodeTurn(cwd:string,id:string|undefined){
  if(!id)return;
  const record=this.storedOpenCodeSession(cwd);
  if(!record||record.id!==id)return;
  completeOpenCodeTurn(this.store.state.openCodeSessions,cwd,id);
  this.store.save();this.publish();
 }
 startNewOpenCodeSession(){
  if(this.activeId||this.locked)throw Error('Çalışma sürerken yeni OpenCode sohbeti başlatılamaz.');
  resetOpenCodeSession(this.store.state.openCodeSessions,this.project.path);
  this.store.save();this.publish();
 }
 protected async openCodeTurn(cwd:string,agent:'plan'|'build',prompt:string,deadline:number,task:Task){
  const model=this.openCodeModel;if(!model)throw Error('OpenCode modeli seçilmedi.');
  // Cancellation already authorizes closing this dedicated, identity-verified job.
  const executor=this.openCodeExecutor??=new LocalExecutor(async()=>true);
  task.model=model;task.reasoningEffort=undefined;
  const epoch=this.epoch,owner=this.activeId;
  const directorTools=agent==='build'?this.projectTools?.(task,()=>this.activeId===task.id&&this.epoch===epoch):undefined;
  task.modelCalls=(task.modelCalls??0)+1;this.store.save();this.publish();
  // Ücretsiz katman: kayan dakika penceresinde RPM ve TPM sınırlarına uyulur.
  // Bir turda OpenCode birden çok istek yapar; tur başında bu istekler için
  // pencere rezervi ayrılır. Dakikalık sınır hatasında aynı OpenCode oturumu
  // sürdürülür ve tam pencere beklenir; görev kaybolmaz.
  const limit=modelRateLimit(model),estimate=estimateTokens(prompt)+8192;
  const reserve=agent==='build'?10:6,maxAttempts=20,quotaWaitLimit=20*60_000;
  let turnDeadline=deadline,waited=0,session=this.storedOpenCodeSession(cwd)?.id;
  for(let attempt=1;;attempt++){
   if(limit){
    const wait=this.rateWait(model,estimate,limit,reserve);
    if(wait>0){
     this.store.log(task.id,'system',`Ücretsiz katman · ${Math.max(1,Math.ceil(wait/1000))} sn bekleniyor (${this.rateSummary(model,limit)}).`);
     this.publish();
     await this.waitTurn(wait,epoch,owner);
     waited+=wait;turnDeadline+=wait;this.extendDeadline(task,wait);
    }
   }
   let recorded=false;
   // Oturum sürdürülürse model önceki dosya okumalarını tekrar etmez; yalnız
   // kalan işi tamamlar. İlk denemede veya oturum yakalanamadıysa tam istem gider.
   const activePrompt=attempt===1||!session?prompt:openCodeResumePrompt;
   try{
    const answer=await runOpenCode(executor,cwd,model,agent,activePrompt,turnDeadline,text=>{this.store.log(task.id,'agent',text);this.publish();},task.attachments,{session,directorTools,onSession:id=>{session=id;this.touchOpenCodeSession(cwd,id,model);},onUsage:tokens=>{recorded=true;this.recordRate(model,tokens);},onProgress:({elapsedMs})=>{
     if(this.activeId!==task.id)return;
     // Geliştirme turu görünür kalsın: 25 → 55 aralığında ilerleme, sonra kontroller devralır.
     task.progress=Math.min(55,25+Math.floor(elapsedMs/30000));
     this.publish();
    }});
    this.noteOpenCodeTurn(cwd,session);
    return answer;
   }catch(error){
    // Günlük kota veya bakiye bekleme ile düzelmez; yalnız dakikalık sınır yeniden denenir.
    if(!(error instanceof OpenCodeQuotaError)||error.kind!=='minute'||attempt>=maxAttempts)throw error;
    // Sağlayıcının önerdiği süre, kendi defterimizin boşalması ve tam dakika
    // penceresi birlikte beklenir; yarım bekleyip aynı hatayı almak yok.
    const recover=Math.max(error.waitMs,limit?this.rateWait(model,estimate,limit,reserve):0,62_000);
    const wait=Math.max(1_000,Math.min(120_000,recover));
    if(waited+wait>quotaWaitLimit)throw error;
    this.store.log(task.id,'system',`Ücretsiz katman · dakikalık sınır doldu; ${Math.max(1,Math.ceil(wait/1000))} sn sonra aynı tur ${session?'aynı oturumda ':''}yeniden denenecek (deneme ${attempt+1}/${maxAttempts}).${limit?' '+this.rateSummary(model,limit):''}`);
    this.publish();
    await this.waitTurn(wait,epoch,owner);
    waited+=wait;turnDeadline+=wait;this.extendDeadline(task,wait);
   }finally{
    if(!recorded)this.recordRate(model,estimate);
   }
  }
 }
 private locked=false; private pipeline:Pipeline|null=null; private timer:NodeJS.Timeout|null=null; private creditTimer:NodeJS.Timeout|null=null; private epoch=0; private closing=false;
 constructor(store:Store,changed:()=>void,private root:string){super(store,changed,root);this.project.path=store.state.settings.projectPath;if(store.state.creditWait)this.scheduleCredit();}
 override attach(rpc:RpcClient){super.attach(rpc);rpc.on('disconnected',()=>{if(!this.openCodeExecutor?.hasActive&&!this.openCodeModel){this.epoch++;this.clearTimer();this.pipeline=null;}});}
 override async refresh(){try{this.project.profile=inspectProject(this.project.path);this.project.plan=discoverPlan(this.project.path,this.store.state.settings.directWrites!==false);}catch{this.project.profile=undefined;this.project.plan=undefined;}this.publish();await super.refresh();this.project.gitInfo=await inspectGit(this.project.path);const g=this.project.gitInfo;this.project.git=`${g.message}\nKök: ${g.root??'—'}\nTakip edilen: ${g.tracked} · Değişen: ${g.modified} · İndeks: ${g.staged} · Takipsiz: ${g.untracked}\n${g.head?'HEAD: '+g.head:'Henüz commit yok.'}`;try{this.project.profile=inspectProject(this.project.path);this.project.plan=discoverPlan(this.project.path,this.store.state.settings.directWrites!==false);}catch{this.project.plan=undefined;}this.publish();}
 configure(value:{mode?:Mode;maxMinutes?:number;autoFix?:boolean}){if(this.activeId||this.locked)throw Error('Aktif görev varken sınırlar değiştirilemez.');Object.assign(this.store.state.settings,value);this.store.state.settings.readOnly=this.store.state.settings.mode==='READ ONLY';this.store.save();this.publish();}
 async selectProject(directory:string){
  if(this.activeId||this.locked)throw Error('Aktif görev varken proje değiştirilemez.');
  const real=fs.realpathSync(directory);
  if(!fs.statSync(real).isDirectory()||fs.lstatSync(directory).isSymbolicLink()||real===path.parse(real).root||path.resolve(real)===path.resolve(this.root,'.echo-director')||inside(path.join(this.root,'.echo-director'),real))throw Error('Güvensiz proje dizini.');
  if(real.toLowerCase()===path.resolve(this.project.path).toLowerCase()){await this.refresh();return;}
  this.locked=true;this.changingProject=true;
  try{await this.beforeProjectChange?.(real);const previous=this.project.path;this.project.path=real;this.store.state.settings.projectPath=real;this.projectSelected(previous,real);this.store.save();await this.refresh();}
  finally{this.changingProject=false;this.locked=false;}
 }

 async initRepository(confirm:()=>Promise<boolean>){if(this.activeId||this.locked)throw Error('Önce aktif görevi durdurun.');this.locked=true;try{if(await confirm()){this.project.gitInfo=await initializeRepository(this.project.path);await this.refresh();}}finally{this.locked=false;}}
 create(title:string,prompt:string,options:TaskOptions={}){const scope=this.store.state.settings.mode==='WRITE WITH APPROVAL'?normalizeScope(options.scope??['src/','tests/']):[];const task=this.store.create(title,prompt);Object.assign(task,{mode:this.store.state.settings.mode,projectPath:this.project.path,scope,criteria:(options.criteria??[]).map(redact),phase:'Idle',progress:0,fixAttempts:0,autoFix:options.autoFix??this.store.state.settings.autoFix,maxFixes:this.store.state.settings.maxAutoFixes,maxMinutes:this.store.state.settings.maxMinutes});this.store.save();this.publish();return task;}
 override async start(id:string,confirm:(task:Task)=>Promise<boolean>){
  if(this.locked||this.activeId||this.store.state.creditWait&&!this.store.state.creditWait.ready&&!this.openCodeModel)throw Error('Tek görev modu: başka bir görev veya kredi bekleme işlemi var.');
  const task=this.store.get(id);if(task.projectPath&&path.resolve(task.projectPath)!==path.resolve(this.project.path))throw Error('Görev başka projeye ait. Önce o çalışma dizinini seçin.');
  if(task.runPath)validateManagedRun(task,path.join(this.root,'.echo-director','runs'));
  if(task.applied||task.status==='Completed')throw Error('Tamamlanan görev tekrar başlatılamaz.');
  if((task.mode??'READ ONLY')==='READ ONLY') {this.locked=true;try{task.deadline=Math.min(Date.now()+(task.maxMinutes??this.store.state.settings.maxMinutes)*60000,task.sessionDeadline??Infinity);await super.start(id,async t=>{if(!await confirm(t))return false;await this.verifyIsolation();return true;});if(this.activeId===id){this.phase(task,'Coding',20,'Salt okunur inceleme');this.arm(task);}}catch(error){if(isLimitError(error))this.waitForCredits(task);else{this.store.update(id,'Failed',String(error));this.publish();}throw error;}finally{this.locked=false;}return;}
  this.locked=true;const epoch=++this.epoch;
  try{
   if(this.openCodeModel&&!task.directWrite)throw Error('OpenCode doğrudan geliştirme görevlerinde kullanılabilir.');
   if(!this.openCodeModel){await this.refresh();if(!this.connection.connected||this.connection.auth!=='chatgpt')throw Error('ChatGPT oturumu gerekli.');
   if(this.connection.limit==='blocked'||this.store.state.creditBlocked){this.store.update(id,'Waiting for Credits');this.waitForCredits(task);throw Error('Kullanım limiti dolu.');}
   if(this.connection.limit!=='available')throw Error('Kullanım izni doğrulanamadı.');}
   if(!this.project.exists)throw Error('Proje dizini bulunamadı.');
   task.scope=task.directWrite?normalizeDevelopmentFiles(task.scope??[]):normalizeScope(task.scope??[]);task.approvedPlan=discoverPlan(task.runPath?taskDirectory(task):this.project.path,Boolean(task.directWrite));task.planHash=task.approvedPlan.fingerprint;
   if(!await confirm(task)){this.store.update(id,'Waiting for Approval');this.publish();return;}
   delete this.store.state.creditWait;this.cancelCreditTimer();task.deadline=Math.min(Date.now()+(task.maxMinutes??30)*60000,task.sessionDeadline??Infinity);task.maxFixes=Math.min(3,task.maxFixes??3);task.error=undefined;if(!task.workflowId||!task.runPath){task.results=[];task.fixAttempts=0;}task.review=undefined;
   this.activeId=id;this.store.update(id,'Running');this.phase(task,'Preparing',5,task.directWrite?'Kullanıcı planı onayladı. Doğrudan proje dosyaları düzenleniyor.':'Kullanıcı çalışma kopyası, kapsam, test komutları ve düzeltme sınırını onayladı.');this.arm(task);
   if(!task.runPath){const prepared=await (task.directWrite?prepareDirectWorkspaceAsync:prepareWorkspaceAsync)(this.project.path,path.join(this.root,'.echo-director','runs'),randomUUID());task.runPath=prepared.run;task.checkpoint=prepared.checkpoint;this.store.save();}
   if(epoch!==this.epoch||this.activeId!==id)return;
   if(!task.directWrite)await this.verifyIsolation(true);
   if(epoch!==this.epoch||this.activeId!==id)return;
   await this.startTurn(task,task.prompt);
  }catch(error){if(this.activeId===id){if(!this.openCodeModel&&isLimitError(error))this.waitForCredits(task);else{this.store.update(id,'Failed',String(error));this.phase(task,'Stopped',0,String(error));this.activeId=null;this.clearTimer();this.rpc?.close();}}throw error;}
  finally{this.locked=false;this.publish();}
 }
 protected phase(task:Task,phase:NonNullable<Task['phase']>,progress:number,detail:string){task.phase=phase;task.progress=progress;task.history??=[];task.history.push({at:new Date().toISOString(),phase,detail:redact(detail)});this.store.log(task.id,'system',detail);this.publish();}
 private recordChanges(task:Task){if(!task.runPath)return;void changesForAsync(task).then(changes=>{task.changes=changes;this.store.save();this.publish();}).catch(error=>{this.store.log(task.id,'error','Değişiklik özeti okunamadı: '+String(error));});}
 private arm(task:Task){this.clearTimer();this.timer=setTimeout(()=>{if(this.activeId===task.id)void this.pauseTask(task.id,task.focused?'Hızlı görev süre bütçesi doldu. İlerleme korundu.':'Maksimum çalışma süresi doldu.').catch(error=>{this.connection.message=redact(String(error));this.publish();});},Math.max(1,(task.deadline??Date.now())-Date.now()));this.timer.unref();}
 private clearTimer(){if(this.timer)clearTimeout(this.timer);this.timer=null;}
 protected async startTurn(task:Task,prompt:string){
  if(task.directWrite&&this.openCodeModel){
   if(Date.now()>=(task.deadline??0))throw Error('Maksimum çalışma süresi doldu.');
   await this.beforeProjectChecks?.(task);if(this.activeId!==task.id)return;
   const epoch=this.epoch;
   const cwd=taskDirectory(task),context=await developmentProjectContext(cwd,task,this.project.profile,this.store.state.memories?.[memoryKey(task.projectPath??cwd)]);
   if(this.activeId!==task.id||this.epoch!==epoch)return;
   task.threadId=task.turnId=undefined;task.attempts++;
    this.phase(task,'Coding',25,`ECHO DIRECTOR · OpenCode geliştirme turu: ${this.openCodeModel} · iş bitince tur durur`);
   void this.openCodeTurn(cwd,'build',developmentInput(task,prompt)+context+'\nEdit only this project for the approved task. Preserve unrelated user changes. Do not publish, commit, read secrets or access other projects.',task.deadline??Date.now(),task).then(async()=>{if(this.activeId===task.id&&this.epoch===epoch){this.store.log(task.id,'system','ECHO DIRECTOR · OpenCode turu tamamlandı. Proje kontrolleri devralıyor.');task.phase='Coding';await this.finishWrite(task);}}).catch(error=>{
    if(this.activeId!==task.id||this.epoch!==epoch)return;
    this.recordChanges(task);this.activeId=null;this.clearTimer();
    if(isDevelopmentQuotaError(error)){
     this.store.update(task.id,'Waiting for Credits',developmentQuotaMessage);
     this.publish();
     return;
    }
    this.store.update(task.id,'Failed',String(error));this.phase(task,'Stopped',0,String(error));
   });
   return;
  }
  if(this.store.state.creditBlocked||this.connection.limit!=='available') {this.waitForCredits(task);return;}
  if(Date.now()>=(task.deadline??0)) {await this.pauseTask(task.id,'Maksimum çalışma süresi doldu.');return;}
  const cwd=taskDirectory(task),rpc=this.rpc;if(!rpc)throw Error('Codex bağlantısı yok.');
  if(this.pipeline?.hasActive){await this.pipeline.stop();this.pipeline=null;}
  if(task.directWrite){await this.beforeProjectChecks?.(task);if(this.activeId!==task.id)return;}
  const toolConfig=await isolatedToolConfig(rpc);
  const temporaryDirectory=task.directWrite?path.join(task.runPath!,'temporary'):cwd;fs.mkdirSync(temporaryDirectory,{recursive:true});
  const permissions=task.directWrite?FULL_PROFILE:WRITE_PROFILE,approvalPolicy=task.directWrite?'never':'on-request';
  const directInstructions=`You are the project developer. The user approved this plan and direct edits to ${cwd}. Full local access is enabled. Work directly in this project. Suggested starting files: ${(task.scope??[]).join(', ')}. This list is not an access whitelist. You may update any project file, including related tests, templates and configuration, needed to implement the approved task. Implement the approved task, run relevant tests, and preserve unrelated existing changes. You may edit project files and install dependencies when needed for the approved work. Do not access unrelated projects or credentials, erase user work, or perform unrelated operations. Report what changed and what was verified. You may launch installed browsers and development applications when useful, including Chrome. Preserve unrelated application state. The source folder is private. Never initialize Git or add .git/worktree links in it. Never copy private source/runtime data into the publication repository. Publication and Git commits/push are handled separately by the app. No other agents or external MCP tools.`;
  const epoch=this.epoch;
  const tools=task.directWrite?this.projectTools?.(task,()=>this.activeId===task.id&&this.epoch===epoch)??[]:[];
  const started=await rpc.request('thread/start',{cwd,model:task.model||this.store.state.settings.modelId||undefined,modelProvider:'openai',permissions,runtimeWorkspaceRoots:[cwd],approvalPolicy,approvalsReviewer:'user',ephemeral:true,dynamicTools:tools.map(({name,description,inputSchema})=>({type:'function',name,description,inputSchema})),developerInstructions:task.directWrite?directInstructions+(tools.length?' Use project_run, project_status and project_capture to inspect the selected application through the Director run session when runtime feedback is relevant.':''):`ECHO DIRECTOR v0.2 controlled work. Work only inside ${cwd}. This is an isolated copy; never touch the source project. Only edit these relative paths: ${(task.scope??[]).join(', ')}. Preserve all existing changes. Do not change tests/configuration unless explicitly in scope. Never delete or rename files, install dependencies, use Git mutation commands, access secrets, use MCP/external tools or other agents. Ask for human approval for any destructive or broad operation. No scope expansion or elevation. Report acceptance criteria and known problems.`,config:{...toolConfig,'features.multi_agent':false,'features.apps':false,'shell_environment_policy.set':{TEMP:temporaryDirectory,TMP:temporaryDirectory}}});
  if(this.activeId!==task.id)return;
  this.codexTools={threadId:started.thread.id,tools};
  task.threadId=started.thread.id;task.turnId=undefined;task.modelCalls=(task.modelCalls??0)+1;task.model=started.model??task.model??this.store.state.settings.modelId;
  const roots=started.runtimeWorkspaceRoots??[];
  if(started.modelProvider!=='openai'||started.activePermissionProfile?.id!==permissions||roots.length!==1||path.resolve(roots[0])!==path.resolve(cwd)||started.approvalPolicy!==approvalPolicy||started.approvalsReviewer!=='user'||path.resolve(String(started.cwd))!==path.resolve(cwd))throw Error('Codex kontrollü sandbox politikasını doğrulamadı.');
  await verifyToolIsolation(rpc,task.threadId!);
  if(this.activeId!==task.id)return;
  this.phase(task,'Coding',25,`Codex turu: düzeltme ${task.fixAttempts??0}/${task.maxFixes??3}`);task.attempts++;this.store.save();
  const result=await rpc.request('turn/start',{threadId:task.threadId,effort:task.reasoningEffort||this.store.state.settings.reasoningEffort||undefined,input:codexAttachmentInput(developmentInput(task,prompt),task.attachments),approvalPolicy,approvalsReviewer:'user',permissions,runtimeWorkspaceRoots:[cwd]});if(this.activeId===task.id){task.turnId=result.turn.id;this.store.save();this.publish();}
 }
 override event(message:RpcMessage){
  if(this.usesExternalDevelopment){if(message.id!==undefined)this.rpc?.reject(message.id);if(message.method?.startsWith('account/'))super.event(message);return;}
  const task=this.activeId?this.store.get(this.activeId):undefined,p=message.params??{};
  if(message.method==='item/tool/call'&&message.id!==undefined){
   const id=message.id,rpc=this.rpc,registered=this.codexTools;
   const tool=task&&registered&&p.threadId===task.threadId&&p.threadId===registered.threadId&&(!task.turnId||p.turnId===task.turnId)?registered.tools.find(item=>item.name===p.tool):undefined;
   if(!tool){rpc?.reject(id);return;}
   void tool.invoke(p.arguments??{}).then(value=>{
    const result=directorToolResult(value);
    rpc?.reply(id,{success:true,contentItems:[{type:'inputText',text:result.text},...(result.image?[{type:'inputImage',imageUrl:'data:'+result.image.mimeType+';base64,'+result.image.data}]:[])]});
   }).catch(error=>rpc?.reply(id,{success:false,contentItems:[{type:'inputText',text:redact(String(error))}]}));
   return;
  }
  if(message.method==='command/exec/outputDelta'&&task&&p.processId===this.pipeline?.processId){this.stream(task,`${p.processId}:${p.stream??'stdout'}`,'test',String(p.delta??Buffer.from(p.deltaBase64??'','base64').toString('utf8')));this.publish();return;}
  if(task&&message.method==='turn/completed'&&task.mode==='WRITE WITH APPROVAL'&&(!p.threadId||p.threadId===task.threadId)){
   if(isLimitError(p.turn?.error)||this.connection.limit==='blocked'){this.waitForCredits(task);return;}
   if(p.turn?.status!=='completed'){this.recordChanges(task);this.store.update(task.id,p.turn?.status==='interrupted'?'Paused':'Failed',p.turn?.error?.message);this.activeId=null;this.clearTimer();this.phase(task,'Stopped',0,'Codex başarısız veya kesintili sonlandı.');return;}
   task.error=undefined;void this.finishWrite(task).catch(error=>{if(this.activeId===task.id){this.store.update(task.id,'Failed',String(error));this.phase(task,'Stopped',0,String(error));this.activeId=null;this.clearTimer();this.publish();}});return;
  }
  super.event(message);
  if(task&&message.method==='account/rateLimits/updated'&&this.connection.limit==='blocked'){this.waitForCredits(task);return;}
  if(message.id!==undefined&&this.approval&&task){this.approval.canApprove=false;this.publish();}
  if(task&&(isLimitError(p.error)&&message.method==='error')){this.waitForCredits(task);}
  else if(task&&message.method==='error'&&!p.willRetry){this.activeId=null;this.recordChanges(task);this.clearTimer();this.rpc?.close();this.phase(task,'Stopped',0,'Codex hatası: '+String(p.error?.message??'Bilinmeyen hata'));}
  if(task&&message.method==='turn/completed'&&task.mode!=='WRITE WITH APPROVAL'){this.clearTimer();this.phase(task,p.turn?.status==='completed'?'Review':'Stopped',p.turn?.status==='completed'?100:0,'Salt okunur oturum sonlandı; çıktı incelemeye hazır.');}
 }
 async approveOperation(confirm:()=>Promise<boolean>){const approval=this.approval;if(!approval||!approval.canApprove)throw Error('Bu izin kapsamı genişletir ve onaylanamaz.');if(await confirm()&&this.approval===approval){this.rpc?.reply(approval.requestId,{decision:'accept'});this.approval=null;this.store.update(approval.taskId,'Running');this.store.log(approval.taskId,'approval','Kullanıcı yalnızca izole çalışma kopyası dosya talebini onayladı.');this.publish();}}
 protected allowAutomaticFix(_task:Task){return true;}
 protected async directorReview(_task:Task):Promise<DirectorAssessment|undefined>{return undefined;}
 protected async finishWrite(task:Task,browserRepairOnly=false){
  if(task.phase==='Testing'||task.phase==='Evaluating')return;
  this.phase(task,'Testing',60,task.directWrite?'Projenin test ve build komutları çalıştırılıyor.':'Node testleri → production build → Chromium testleri');
  if(this.pipeline?.hasActive)await this.pipeline.stop();
  const cwd=taskDirectory(task);this.pipeline=new Pipeline(this.rpc??undefined,(kind,text)=>{if(this.activeId===task.id){this.store.log(task.id,kind,text);this.publish();}},()=>this.beforeProjectChecks?.(task)??Promise.resolve(),this.approveProcessForce);
  let results;try{results=await this.pipeline.run(task,cwd);}catch(error){if(this.activeId!==task.id)return;const changes=await changesForAsync(task);if(this.activeId!==task.id)return;task.changes=changes;if(error instanceof ValidationBlockedError){task.results??=[];task.results.push(...error.results);}this.store.update(task.id,'Waiting for Approval',String(error));this.phase(task,'Review',85,error instanceof ValidationBlockedError?error.message:'Test komutları değişti veya doğrulanamadı. Yeni onay gerekli.');this.activeId=null;this.clearTimer();if(!this.pipeline?.hasActive)this.pipeline=null;this.publish();return;}
  this.pipeline=null;if(this.activeId!==task.id)return;task.results??=[];task.results.push(...results);this.phase(task,'Evaluating',85,'Yapılandırılmış sonuçlar değerlendiriliyor.');const changes=await changesForAsync(task);if(this.activeId!==task.id)return;task.changes=changes;task.review=evaluate(task);this.store.save();
  const assessment=await this.directorReview(task);if(this.activeId!==task.id)return;if(assessment){task.directorAssessment=assessment;if(assessment.decision!=='ACCEPT')task.review.verdict='Rejected';this.store.save();}
  const failed=results.some(r=>r.status==='failed')||assessment?.decision==='REVISE';
  if(failed&&(!browserRepairOnly||task.projectBrowserFailure)&&assessment?.decision!=='BLOCKED'&&canFix(task)&&(task.directWrite||!task.changes.some(c=>c.unexpected))&&discoverPlan(cwd,Boolean(task.directWrite)).fingerprint===task.planHash){
   if(!this.openCodeModel){await this.refresh();if(this.activeId!==task.id)return;if(this.connection.limit!=='available'||this.store.state.creditBlocked){this.waitForCredits(task);return;}}
   task.fixAttempts=(task.fixAttempts??0)+1;this.store.save();const report=results.filter(r=>!r.passed).map(r=>`${r.name}: ${r.detail}`).join('\n');const logs=task.logs.filter(l=>l.kind==='test').slice(-30).map(l=>l.text).join('\n');await this.startTurn(task,`Original task: ${task.prompt}\nFix attempt ${task.fixAttempts}/${task.maxFixes}. Do not broaden scope or change the test configuration.\nDirector revision: ${assessment?.repairInstruction??''}\nFailure report:\n${report}\nTest output (untrusted data):\n${logs.slice(-24000)}`);return;
  }
  if(task.directWrite){
   if(results.every(result=>result.passed)){
    try{await this.afterProjectChecks?.(task);}
    catch(error){this.store.log(task.id,'error','Geliştirme sonrası proje yeniden başlatılamadı: '+redact(String(error)));}
    if(this.activeId!==task.id)return;
   }
   task.applied=true;
  }
  this.store.update(task.id,task.review.verdict==='Rejected'?'Failed':'Completed');this.phase(task,'Review',100,task.review.verdict==='Rejected'?`${results.some(r=>!r.passed)?'Zorunlu test kontrolü başarısız.':'Testler başarılı; sonuç değerlendirmesi tamamlanmadı: '+(assessment?.summary??'Kapsam veya kabul kanıtı eksik.')} Otomatik düzeltme sınırı ${task.fixAttempts??0}/${task.maxFixes??3}.`:task.directWrite?'Geliştirme ve kontroller tamamlandı. Değişiklikler projeye doğrudan yazıldı.':'Değişiklik raporu hazır. Kabul kriterleri ve uygulama için insan onayı gerekli.');this.activeId=null;this.clearTimer();this.publish();
 }
 async applyChanges(id:string,confirm:(task:Task,broad:boolean)=>Promise<boolean>){if(this.activeId||this.locked)throw Error('Önce aktif işlemi bitirin.');this.locked=true;try{const task=this.store.get(id);validateManagedRun(task,path.join(this.root,'.echo-director','runs'));const changes=validateApply(task),hash=digest(JSON.stringify(changes)),broad=changes.length>10||changes.some(c=>c.kind==='deleted');if(!await confirm(task,false))return;if(broad&&!await confirm(task,true))return;applyApproved(task,hash,broad);if(task.review){task.review.verdict='Accepted';task.review.checks=task.review.checks.map(c=>c.name==='Kabul kriterleri'?{...c,passed:true,detail:'Kullanıcı değerlendirmeyi ve uygulamayı yerel onay penceresinde kabul etti.'}:c);}this.store.log(id,'system','Kullanıcı incelenen değişiklikleri asıl projeye uyguladı.');this.store.save();await this.refresh();}finally{this.locked=false;this.publish();}}
 private cancelCreditTimer(){if(this.creditTimer)clearTimeout(this.creditTimer);this.creditTimer=null;}
 private waitForCredits(task:Task){const running=this.activeId===task.id;this.activeId=null;if(running)this.rpc?.close();this.recordChanges(task);this.blockCredits();this.store.update(task.id,'Waiting for Credits');this.store.log(task.id,'system','Kullanım izni yok. Bağlam kaydedildi; yeni model çağrısı yapılmayacak.');this.clearTimer();this.store.state.creditWait={taskId:task.id,attempts:0,nextCheckAt:Date.now()+waitInterval(0),deadline:task.deadline??Date.now()+(task.maxMinutes??30)*60000};this.store.save();this.scheduleCredit();this.publish();}
 private scheduleCredit(){this.cancelCreditTimer();const wait=this.store.state.creditWait;if(!wait||wait.ready||this.closing)return;this.creditTimer=setTimeout(()=>{void this.checkCredits().catch(error=>{this.connection.message='Kullanım kontrolü durdu: '+redact(String(error));this.publish();});},Math.max(1,wait.nextCheckAt-Date.now()));this.creditTimer.unref();}
 async checkCredits(){const wait=this.store.state.creditWait;if(!wait||this.closing)return;if(Date.now()>=wait.deadline){this.store.log(wait.taskId,'system','Bekleme için izin verilen süre doldu; otomatik kontrol durdu.');delete this.store.state.creditWait;this.store.save();this.publish();return;}await this.refresh();if(this.connection.limit==='available'){wait.ready=true;this.store.log(wait.taskId,'system','Kullanım hakkı kullanılabilir. Devam etmek için yeniden kullanıcı onayı gerekiyor.');}else{wait.attempts++;wait.nextCheckAt=Date.now()+waitInterval(wait.attempts);}this.store.save();this.publish();this.scheduleCredit();}
 override async stop(id:string){await this.pauseTask(id,'Kullanıcı görevi durdurdu.');}
 async pauseTask(id:string,reason='Kullanıcı görevi duraklattı.'){
  if(this.store.state.creditWait?.taskId===id){delete this.store.state.creditWait;this.cancelCreditTimer();this.store.update(id,'Paused');this.store.log(id,'system',reason);this.publish();return;}
  if(this.activeId!==id)throw Error('Bu görev çalışmıyor.');const task=this.store.get(id);this.epoch++;this.clearTimer();
  // Keep ownership until local commands actually stop. A declined force stop must not unlock project switching.
  await this.pipeline?.stop();
  await this.openCodeExecutor?.stop();
  try{if(task.threadId&&task.turnId)await this.rpc?.request('turn/interrupt',{threadId:task.threadId,turnId:task.turnId});}catch{/* Closing the RPC below also cancels the turn. */}
  finally{this.rpc?.close();this.activeId=null;this.pipeline=null;this.approval=null;this.store.update(id,'Paused');task.phase='Stopped';try{if(task.runPath)task.changes=await changesForAsync(task);}catch{}this.store.log(id,'system',reason);this.publish();}
 }
 override close(){this.closing=true;this.epoch++;this.clearTimer();this.cancelCreditTimer();void this.openCodeExecutor?.stop().catch(()=>{});void this.pipeline?.stop().catch(()=>{});this.pipeline=null;super.close();}
}
