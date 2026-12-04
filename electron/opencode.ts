import {openDirectorTools,type DirectorTool} from './opencode-director-tools.js';
import {developmentQuotaMessage,isDevelopmentQuotaError,isOpenCodeBalanceError,isProviderUnavailableError,openCodeBalanceMessage,providerUnavailableMessage} from '../src/development-quota.js';
import {quotaPause,type QuotaKind} from '../src/model-rate-limits.js';
import {attachmentPrompt} from './development-attachments.js';
import type {DevelopmentAttachment} from '../src/shared.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {z} from 'zod';
import {safeEnvironment} from './rpc.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {LocalExecutor} from './local-executor.js';

export class OpenCodeQuotaError extends Error {
 readonly kind:QuotaKind;
 readonly waitMs:number;
 // Sağlayıcının ham metni, teşhis için kısaltılarak taşınır.
 readonly detail:string;
 constructor(detail=''){
  super(developmentQuotaMessage);
  const pause=quotaPause(detail);
  this.kind=pause.kind;
  this.waitMs=pause.waitMs;
  this.detail=detail.slice(0,4000);
 }
}

// Aynı istek üzerinde tekrarlanan sağlayıcı denemeleri ilerleme üretmiyorsa
// Director turu bitirir; aynı görevle yeni bir OpenCode çağrısı yapılmaz.
export class OpenCodeRetryLoopError extends Error {
 readonly attempts:number;
 readonly detail:string;
 constructor(attempts:number,detail=''){
  super(`OpenCode aynı isteği ${attempts} kez yeniden gönderdi; sağlayıcı yanıt vermiyor. ${providerUnavailableMessage}`);
  this.name='OpenCodeRetryLoopError';
  this.attempts=attempts;
  this.detail=detail.slice(0,4000);
 }
}

// Tek seferlik 502/PROVIDER_UNAVAILABLE da kota değildir; sınıfı belli bir
// hata olarak yukarı taşınır ki otomatik katman aynı isteği yeniden göndermesin.
export class OpenCodeProviderUnavailableError extends Error {
 readonly detail:string;
 constructor(detail=''){
  super(providerUnavailableMessage);
  this.name='OpenCodeProviderUnavailableError';
  this.detail=detail.slice(0,4000);
 }
}

export class OpenCodeInvalidOutputError extends Error {
 readonly detail:string;
 constructor(detail=''){
  super('OpenCode geçersiz veya eksik yapılandırılmış çıktı döndürdü. Aynı istek otomatik olarak yeniden gönderilmez.');
  this.name='OpenCodeInvalidOutputError';
  this.detail=detail.slice(0,4000);
 }
}

function firstJsonObject(text:string):string|undefined{
 const start=text.indexOf('{');
 if(start<0)return undefined;
 let depth=0,inString=false,escaped=false;
 for(let index=start;index<text.length;index++){
  const character=text[index];
  if(inString){
   if(escaped)escaped=false;
   else if(character==='\\')escaped=true;
   else if(character==='"')inString=false;
   continue;
  }
  if(character==='"')inString=true;
  else if(character==='{')depth++;
  else if(character==='}'){
   depth--;
   if(depth===0)return text.slice(start,index+1);
  }
 }
 return undefined;
}

function parseJsonCandidate(candidate:string):unknown{
 try{return JSON.parse(candidate);}
 catch(error){
  // Repair literal control characters only inside quoted JSON strings.
  const escaped=candidate.replace(/"(?:[^"\\]|\\[\s\S])*"/g,string=>string.replace(/[\u0000-\u001f]/g,character=>JSON.stringify(character).slice(1,-1)));
  if(escaped===candidate)throw error;
  return JSON.parse(escaped);
 }
}

export function parseOpenCodeObject(output:string):unknown{
 const json=output.trim().replace(/^```(?:json)?\s*|\s*```$/gi,'');
 try{return parseJsonCandidate(json);}
 catch(error){
  // Some models prepend a Turkish project title or wrap the object in prose.
  const object=firstJsonObject(json);
  if(!object||object===json)throw new OpenCodeInvalidOutputError(String(error));
  try{return parseJsonCandidate(object);}
  catch(nested){throw new OpenCodeInvalidOutputError(String(nested));}
 }
}

export function openCodeExecutable(){
 const name=process.platform==='win32'?'opencode.exe':'opencode';
 const paths=(process.env.PATH??'').split(path.delimiter).filter(path.isAbsolute).map(dir=>path.join(dir,name));
 if(process.platform==='win32'&&process.env.LOCALAPPDATA)paths.unshift(path.join(process.env.LOCALAPPDATA,'Programs','ai.opencode.desktop','resources','opencode-cli.exe'));
 const cli=paths.find(file=>fs.existsSync(file));
 if(!cli)throw Error('OpenCode CLI bulunamadı. OpenCode Desktop veya PATH üzerinde OpenCode CLI gerekli.');
 return cli;
}

export async function openCodeModels(cwd:string){
 const result=await new LocalExecutor().run([openCodeExecutable(),'models'],cwd,15000,()=>{});
 if(result.exitCode!==0)throw Error('OpenCode model listesi alınamadı.');
 return [...new Set(result.stdout.split(/\r?\n/).map(line=>line.trim()).filter(line=>/^[\w.-]+\/[\w./:@+~-]+$/.test(line)))];
}

// OpenCode oturumları proje dizinine göre listelenir. Bu yalnızca kimlik ve
// başlık bilgisidir; anahtar, mesaj içeriği veya gizli veri döndürmez.
const sessionSchema=z.array(z.object({id:z.string(),title:z.string().optional(),updated:z.number().optional(),created:z.number().optional(),directory:z.string().optional()}).passthrough());
export async function openCodeSessions(cwd:string){
 const {stdout}=await promisify(execFile)(openCodeExecutable(),['session','list','--format','json'],{
  cwd,windowsHide:true,timeout:12000,maxBuffer:2*1024*1024,env:safeEnvironment()
 });
 const parsed=sessionSchema.parse(JSON.parse(stdout));
 return parsed.map(row=>({id:row.id,title:row.title,created:row.created??0,updated:row.updated??0})).sort((a,b)=>b.updated-a.updated);
}

export type OpenCodeSessionReset=(cwd:string,additionalIds?:string[])=>Promise<{found:number;deleted:number;failed:number}>;

export async function deleteOpenCodeSession(cwd:string,id:string){
 await promisify(execFile)(openCodeExecutable(),['session','delete',id],{
  cwd,windowsHide:true,timeout:12000,maxBuffer:1024*1024,env:safeEnvironment()
 });
}

/** Kimlikleri tek tek siler; bir oturumun hatası diğerlerini durdurmaz. */
export async function removeOpenCodeSessions(ids:string[],remove:(id:string)=>Promise<void>){
 let deleted=0;const failed:string[]=[];
 for(const id of new Set(ids.filter(Boolean))){try{await remove(id);deleted++;}catch{failed.push(id);}}
 return {found:deleted+failed.length,deleted,failed:failed.length};
}

/** Projenin OpenCode oturumlarını ve bilinen aktif oturumu siler. */
export async function deleteOpenCodeSessions(cwd:string,additionalIds:string[]=[]){
 const sessions=await openCodeSessions(cwd);
 return removeOpenCodeSessions([...additionalIds,...sessions.map(session=>session.id)],id=>deleteOpenCodeSession(cwd,id));
}

const usageNumber=z.number().finite().nonnegative();
const usageSchema=z.object({
 sessions:usageNumber,steps:usageNumber,cost:usageNumber,
 models:z.array(z.object({model:z.object({id:z.string(),providerID:z.string()}),steps:usageNumber,
  cost:usageNumber,tokens:z.object({input:usageNumber,output:usageNumber})})).default([])
});
export async function openCodeUsage(cwd:string){
 const {stdout}=await promisify(execFile)(openCodeExecutable(),['stats','--days','0','--models','--cost','--json'],{
  cwd,windowsHide:true,timeout:12000,maxBuffer:1024*1024,env:safeEnvironment()
 });
 const parsed=usageSchema.parse(JSON.parse(stdout));
 return {sessions:parsed.sessions,steps:parsed.steps,cost:parsed.cost,models:parsed.models.map(row=>({
  id:row.model.providerID+'/'+row.model.id,steps:row.steps,cost:row.cost,input:row.tokens.input,output:row.tokens.output
 }))};
}

export type OpenCodeAgent='plan'|'build';
type OpenCodePermissionValue='allow'|'deny'|'ask';
export type OpenCodePermission=Record<string,OpenCodePermissionValue|Record<string,OpenCodePermissionValue>>;
// Codex WRITE_PROFILE da .env ve auth.json okumaz. OpenCode varsayılanı --auto ile
// bu dosyaları sorabildiği için aynı sınırı burada açıkça uyguluyoruz.
const protectedReads={'*.env':'deny','*.env.*':'deny','*.env.example':'allow','**/auth.json':'deny'} as const;
export function openCodePermission(agent:OpenCodeAgent):OpenCodePermission{
 return agent==='plan'
  ?{edit:'deny',bash:'deny',webfetch:'deny',websearch:'deny',task:'deny',external_directory:'deny',read:{...protectedReads}}
  :{edit:'allow',bash:'allow',webfetch:'allow',websearch:'allow',task:'deny',external_directory:'deny',read:{...protectedReads}};
}
export function openCodeInvocation(model:string,agent:OpenCodeAgent,session?:string){
 const argv=['run','--standalone','--format','json','--model',model,'--agent',agent];
 if(agent==='build')argv.push('--auto');
 // OpenCode aynı oturumu sürdürünce önceki dosya incelemeleri ve değişiklikler
 // korunur; yeniden deneme sıfırdan başlamaz ve dakikalık istek kotası boşa gitmez.
 if(session)argv.push('--session',session);
 return {argv,config:{permission:openCodePermission(agent),share:'disabled'}};
}

// Tek bir geliştirme turu, görev bütçesinden bağımsız olarak da sınırlıdır.
// Böylece kullanıcı "sürekli çalışan" bir OpenCode süreci görmez.
export const openCodeLimits:{build:number;plan:number}={build:15*60*1000,plan:8*60*1000};
export const openCodeSilenceLimit=4*60*1000;
// OpenCode kendi içinde yeniden dener. Gerçek ilerleme olmadan üst üste
// bu kadar deneme veya bu kadar beklenen süre aşılırsa aynı istek sürdürülmez.
export const openCodeRetryLimit=4;
export const openCodeRetryWaitLimit=90*1000;
const heartbeatLimit=30*1000;

export function openCodeTurnMs(agent:OpenCodeAgent,deadline:number,now=Date.now()){
 return Math.max(1,Math.min(openCodeLimits[agent],deadline-now));
}

function duration(ms:number){
 const total=Math.max(0,Math.floor(ms/1000)),minutes=Math.floor(total/60),seconds=total%60;
 return minutes?`${minutes} dk ${seconds} sn`:`${seconds} sn`;
}

// OpenCode ajanına nerede çalıştığını ve ne zaman duracağını açıkça söyler.
// Bu metin görev istemine eklenir; arayüzde görünen günlükler Türkçe kalır.
export function openCodeContract(agent:OpenCodeAgent,cwd:string,turnMs:number){
 const minutes=Math.max(1,Math.round(turnMs/60000));
 if(agent==='build')return `\n\n---\nECHO DIRECTOR · BUILD AGENT

You are running inside ECHO DIRECTOR, a local Windows desktop development director. You are one bounded development turn, not an interactive session. The user is not watching this terminal and cannot answer questions while you work. Echo Director displays your steps live. On return it uses the selected project's native run profile (the same Project Run function as its UI), configured build/tests, and managed desktop/mobile browser verification for website tasks. Return control as soon as the code is ready so Director can launch the project and report real evidence.

Workspace: ${cwd}
Turn limit: about ${minutes} minutes. Echo Director stops this process when the turn limit or the inactivity limit is reached.

Rules:
1. Work only on the approved task below, inside this workspace. Never touch other projects, secrets, .env files or auth.json.
2. Deliver the complete approved outcome. For a narrow fix, keep the change small. For a feature or new project, design and implement a coherent working experience. Preserve unrelated user changes. Never weaken, delete or skip tests to obtain a pass.
3. Use the available Director project run, status and preview tools when runtime feedback helps you implement the task. Director owns the runtime and final checks. Never start development servers, watchers or browsers directly or create a parallel preview. Use finite, targeted diagnostics and avoid repeated checks.
4. Do not ask the user questions. If something is unclear, choose the safest interpretation that satisfies the task and state the assumption in your final report.
5. When the task is complete or blocked, stop immediately and write a short final report: changed files, commands run, results and remaining risks. Do not keep exploring after the report.
---
`;
 return `\n\n---\nECHO DIRECTOR · PLANNING AGENT

You are the read-only planning and review agent inside ECHO DIRECTOR, a local Windows desktop development director. You are one bounded turn, not an interactive session. The user cannot answer questions while you work.

Workspace: ${cwd}
Turn limit: about ${minutes} minutes. Echo Director stops this process when the turn limit or the inactivity limit is reached.

Rules:
1. Inspect only what the task needs, inside this workspace. Never touch other projects, secrets, .env files or auth.json.
2. Do not edit files, run shell commands, start processes or ask the user questions.
3. When a JSON object is requested, return exactly that object with no prose or markdown.
4. Stop immediately after the answer or review. Do not keep exploring.
---
`;
}

// Dakikalık sınır yüzünden yarıda kalan tur, aynı OpenCode oturumunda bu kısa
// istemle sürdürülür. Böylece model önceki dosya okumalarını tekrar etmez.
export const openCodeResumePrompt='Önceki tur dakikalık kullanım sınırı nedeniyle yarıda kaldı. Aynı görevi kaldığın yerden sürdür. Daha önce yaptığın incelemeleri ve dosya okumalarını tekrar etme; kalan değişiklikleri tamamla ve kısa raporla bitir.';

function commandSummary(command:string){
 const first=command.split(/\r?\n/).map(line=>line.trim()).find(Boolean)??'';
 return first.length>140?first.slice(0,137)+'…':first;
}

function toolTarget(tool:string,input:Record<string,unknown>|undefined,cwd:string){
 if(!input)return '';
 const filename=input.filePath??input.path;
 if(typeof filename==='string'&&filename){
  const absolute=path.resolve(cwd,filename),relative=path.relative(cwd,absolute);
  return relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)?relative:path.basename(filename);
 }
 if(tool==='bash'&&typeof input.command==='string')return commandSummary(input.command);
 if(typeof input.pattern==='string')return input.pattern.slice(0,140);
 if(typeof input.query==='string')return input.query.slice(0,140);
 return '';
}

export interface OpenCodeProgress {elapsedMs:number;silenceMs:number;activity:string}
export interface OpenCodeRunOptions {
 silenceMs?:number;
 turnMs?:number;
 progressMs?:number;
 // Devam edilecek OpenCode oturumu. İlk turda boştur; olaylardan yakalanır.
 session?:string;
 onSession?:(id:string)=>void;
 onProgress?:(info:OpenCodeProgress)=>void;
 onUsage?:(tokens:number)=>void;
 directorTools?:DirectorTool[];
}

// OpenCode adım olayı gerçek jeton kullanımını `part.tokens` içinde verir.
// Sağlayıcı bu alanı atlarsa çağıran taraf tahmini kullanır.
function consumedTokens(part:unknown){
 if(!part||typeof part!=='object')return 0;
 const tokens=(part as {tokens?:unknown}).tokens;
 if(!tokens||typeof tokens!=='object')return 0;
 const value=(key:string)=>{
  const raw=(tokens as Record<string,unknown>)[key];
  return typeof raw==='number'&&Number.isFinite(raw)&&raw>0?raw:0;
 };
 const cache=(tokens as {cache?:unknown}).cache;
 const cacheRead=cache&&typeof cache==='object'&&typeof (cache as {read?:unknown}).read==='number'?(cache as {read:number}).read:0;
 return value('input')+value('output')+value('reasoning')+cacheRead;
}

export async function runOpenCode(executor:LocalExecutor,cwd:string,model:string,agent:OpenCodeAgent,prompt:string,deadline:number,log:(text:string)=>void,attachments:DevelopmentAttachment[]=[],options:OpenCodeRunOptions={}){
 const invocation=openCodeInvocation(model,agent,options.session),argv=[openCodeExecutable(),...invocation.argv];
 const turnMs=Math.max(1,options.turnMs??openCodeTurnMs(agent,deadline));
 const silenceMs=Math.max(1,options.silenceMs??openCodeSilenceLimit);
 const progressMs=Math.max(1,options.progressMs??heartbeatLimit);
 const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'echo-director-opencode-'));
 const instructions=path.join(temporary,'task.txt');
 let bridge:Awaited<ReturnType<typeof openDirectorTools>>|undefined;
 const startedAt=Date.now();
 let buffer='',answer='',failure='',completed=false,lastActivity=startedAt,activity='tur hazırlanıyor',observedSession=options.session??'';
 let quotaError:OpenCodeQuotaError|undefined;
 let retryStreak=0,retryWaitMs=0,retryAttempts=0,retryStop=false,providerSeen=false,providerStop=false,providerRetryCount=0,providerDetail='';
 let silenceStop=false,budgetStop=false,finished=false;
 const requestStop=()=>{void Promise.resolve().then(()=>executor.stop()).catch(error=>log('OpenCode kapanışı doğrulanamadı: '+String(error)));};
 const timeoutError=()=>silenceStop
  ?Error(`OpenCode turu ${duration(silenceMs)} boyunca çıktı vermedi ve Echo Director tarafından durduruldu. Görev çok geniş olabilir; kapsamı daraltıp yeniden deneyin.`)
  :budgetStop
   ?Error(`OpenCode turu ${Math.max(1,Math.round(turnMs/60000))} dakikalık tur sınırını aştı ve Echo Director tarafından durduruldu. Yapılan değişiklikler korundu; kalan işi daha küçük bir görevle sürdürün.`)
   :Error('OpenCode turu süre sınırına ulaştı veya durduruldu. Yapılan değişiklikler korundu.');
 const watchdog=setInterval(()=>{
  if(finished||silenceStop||budgetStop)return;
  const now=Date.now();
  if(now-lastActivity>=silenceMs){silenceStop=true;requestStop();return;}
  if(now-startedAt>=turnMs){budgetStop=true;requestStop();}
 },Math.min(1000,Math.max(10,Math.floor(Math.min(silenceMs,turnMs)/4))));
 const heartbeat=setInterval(()=>{
  if(finished)return;
  const elapsedMs=Date.now()-startedAt,silentMs=Date.now()-lastActivity;
  log(`OpenCode çalışıyor · ${duration(elapsedMs)} · son adım: ${activity}`);
  options.onProgress?.({elapsedMs,silenceMs:silentMs,activity});
 },progressMs);
 const parse=(line:string)=>{
  let event;
  try{event=JSON.parse(line);}catch{return;}
  // Oturum kimliği her olayda bulunabilir; ilk gördüğümüzde çağırana bildiririz.
  const sessionID=typeof event.part?.sessionID==='string'?event.part.sessionID:typeof event.sessionID==='string'?event.sessionID:undefined;
  if(sessionID&&sessionID!==observedSession){observedSession=sessionID;options.onSession?.(sessionID);}
  if(event.type==='text'&&typeof event.part?.text==='string'&&event.part.text){answer=(answer+event.part.text).slice(-64000);retryStreak=0;retryWaitMs=0;activity='yanıt yazıyor';log(event.part.text);}
  if(event.type==='error'){
   const detail=JSON.stringify(event.error??event);
   if(isProviderUnavailableError(detail)){
    providerSeen=true;providerDetail=detail;failure=detail.slice(0,2000);
    log('OpenCode · sağlayıcı kullanılamıyor (502 / PROVIDER_UNAVAILABLE) bildirimi alındı.');
    // Gateway devresi üç hatada açılır; sonraki denemeler süreyi on dakikaya
    // çıkarır. İlk hatada durarak modelin diğer istemciler için de çalışmasını
    // koruruz; aynı istek yeniden gönderilmez.
    if(!providerStop){
     providerStop=true;retryStop=true;activity='sağlayıcı yanıt vermiyor';
     log('OpenCode · Gateway devresinin açılmaması için yeniden denemeden durduruluyor.');
     requestStop();
    }
   }else if(isDevelopmentQuotaError(detail))quotaError=new OpenCodeQuotaError(detail);
   else failure=detail.slice(0,2000);
  }
  if((typeof event.type==='string'&&/retry/i.test(event.type))||event.type==='session.retry.scheduled'){
   // OpenCode sağlayıcı sınırında kendi içinde bekleyip yeniden dener. Bu
   // denemeler Echo Director kotasına yansımadığı için görünür kalmalıdır.
   const part=event.part&&typeof event.part==='object'?event.part:event;
   const attempt=Number(part.attempt??part.count??0)||0;
   const target=Number(part.nextRetryAt??part.retryAt??0)||0;
   const seconds=target>0?Math.max(1,Math.ceil((target-Date.now())/1000)):0;
   retryStreak++;retryAttempts=Math.max(retryAttempts,attempt,retryStreak);retryWaitMs+=seconds*1000;
   // 502 bildirimi görüldüyse araya giren ilerleme olayları sayacı sıfırlamaz;
   // aynı isteğin toplam yeniden gönderim sayısı sınırı aşar.
   if(providerSeen)providerRetryCount++;
   const retries=providerSeen?providerRetryCount:retryStreak;
   activity='sağlayıcı sınırı bekleniyor';
   log('OpenCode · sağlayıcı sınırı'+(attempt?' · deneme '+attempt:'')+(seconds?' · '+seconds+' sn sonra yeniden denenecek':' · yeniden denenecek'));
   if(!retryStop&&(retries>=openCodeRetryLimit||retryWaitMs>=openCodeRetryWaitLimit)){
    retryStop=true;activity='sağlayıcı tekrar sınırı';
    log('OpenCode · aynı istek '+retries+' kez yeniden gönderildi; Echo Director turu durduruyor.');
    requestStop();
   }
  }
  // Kesilen bir adımın yarım metni sonraki adımın JSON çıktısına karışmasın.
  if(event.type==='step_start'){answer='';retryStreak=0;retryWaitMs=0;activity='yeni adım';log('OpenCode · yeni adım başladı');}
  if(event.type==='step_finish'){completed=true;retryStreak=0;retryWaitMs=0;const used=consumedTokens(event.part);if(used>0)options.onUsage?.(used);const reason=typeof event.part?.reason==='string'?' · '+event.part.reason:'';activity='adım tamamlandı';log('OpenCode · adım tamamlandı'+reason);}
  if(event.type==='tool_use'&&typeof event.part?.tool==='string'){
   const {tool,state}=event.part;
   const target=toolTarget(tool,state?.input,cwd);
   const status=state?.status==='error'?' · başarısız':state?.status==='running'?' · çalışıyor':'';
   retryStreak=0;retryWaitMs=0;activity=tool+(target?' · '+target:'');
   log('OpenCode · '+tool+(target?' · '+target:'')+status);
  }
 };
 try{
  if(agent==='build'&&options.directorTools?.length)bridge=await openDirectorTools(options.directorTools);
 const toolInstructions=bridge?'\nDirector tools are connected. Use director_project_run and director_project_status for readiness and logs. Use director_project_capture to inspect visible output; pass image:true only if you support images and the visual details matter. Use director_project_stop to close the session you started. If it reports that Windows did not confirm a graceful exit, call it again with force:true; that approval applies only to the verified processes of this task and session. These tools do not replace Director’s final checks.':'';
 // Aynı oturum sürdürülürken görev ve önceki çalışma zaten oturum bağlamındadır.
 const resumeNote=options.session?'\nThis is a resumed turn: the approved task and the work already done are in this session. Continue from where the previous turn stopped; do not reload files you already read or restart the analysis.':'';
 fs.writeFileSync(instructions,attachmentPrompt(prompt+openCodeContract(agent,cwd,turnMs)+toolInstructions+resumeNote,attachments),'utf8');
  argv.push('--file',instructions,...attachments.flatMap(file=>['--file',file.path]),'--',options.session
   ?'Continue the approved task in this session from where the previous turn stopped. Follow the continuation instruction in task.txt and stop as soon as the task is complete.'
   :'Follow the ECHO DIRECTOR contract and the approved task in task.txt. Start now and stop as soon as the task is complete.');
  let result;
  try{
   result=await executor.run(argv,cwd,turnMs,chunk=>{
    lastActivity=Date.now();
    buffer+=chunk;
    const lines=buffer.split('\n');buffer=lines.pop()!.slice(-262144);
    for(const line of lines)parse(line);
   },{...bridge?.environment,OPENCODE_CONFIG_CONTENT:JSON.stringify({...invocation.config,...(bridge?{mcp:{servers:{director:bridge.config}}}:{})})});
  }catch(error){
   const evidence=providerDetail||failure||String(error);
   if(quotaError&&!providerSeen)throw quotaError;
   if(retryStop&&!providerSeen)throw new OpenCodeRetryLoopError(retryAttempts,evidence);
   if(providerStop||providerSeen)throw new OpenCodeProviderUnavailableError(evidence);
   if(silenceStop||budgetStop)throw timeoutError();
   throw error;
  }
  if(buffer)parse(buffer);
  // OpenCode dakikalık sınırı kendi içinde aşıp turu yine tamamladıysa sonuç korunur.
  const quotaTurn=Boolean(quotaError)&&!providerSeen;
  if(quotaTurn&&(result.exitCode!==0||!completed||!answer))throw quotaError;
  // Kota değil, aynı istek üzerinde tekrarlanan sağlayıcı denemeleri varsa
  // yeni bir OpenCode turu başlatmadan somut bir hata döndür.
  const providerEvidence=providerDetail||failure||result.stderr||'';
  // İlk sağlayıcı hatasında turu durdurduk; araya giren ilerleme olayları
  // "tamamlandı" görünse bile bu sonuç güvenilmez, hata görünür kalmalıdır.
  if(providerStop)throw new OpenCodeProviderUnavailableError(providerEvidence);
  if(!quotaTurn&&retryStop&&!providerSeen)throw new OpenCodeRetryLoopError(retryAttempts,providerEvidence);
  const turnFailed=result.exitCode!==0||!completed||!answer;
  if(turnFailed&&providerSeen)throw new OpenCodeProviderUnavailableError(providerEvidence);
  if(turnFailed&&isProviderUnavailableError(result.stderr))throw new OpenCodeProviderUnavailableError(result.stderr);
  if((result.exitCode!==0||!completed)&&isDevelopmentQuotaError(result.stderr))throw new OpenCodeQuotaError(result.stderr);
  if(silenceStop||budgetStop)throw timeoutError();
  if(result.exitCode===124)throw timeoutError();
  if(isOpenCodeBalanceError(failure||result.stderr))throw Error(openCodeBalanceMessage);
  if(result.exitCode!==0||failure||(!answer&&!completed))throw Error('OpenCode turu tamamlanamadı. '+(failure||result.stderr.trim().slice(-1500)||'Çıkış kodu '+result.exitCode));
  return answer;
 }finally{
  finished=true;bridge?.close();clearInterval(watchdog);clearInterval(heartbeat);
  await fs.promises.rm(instructions,{force:true});await fs.promises.rmdir(temporary);
 }
}
