import {HealingProgressLog} from './healing-progress.js';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {spawn,execFile} from 'node:child_process';
import {safeEnvironment} from './rpc.js';
import {writeHealingJson,readHealingJson,type HealingConfig} from './healing-io.js';
import {defaultDevelopmentModel,isDevelopmentQuotaError,isOpenCodeBalanceError,isProviderUnavailableError} from '../src/development-quota.js';
import {OpenCodeInvalidOutputError,OpenCodeProviderUnavailableError,openCodeLimits,openCodeModels,openCodeSilenceLimit,runOpenCode} from './opencode.js';
import {LocalExecutor} from './local-executor.js';

export interface RepairRequest {id:string;incidentId?:string;at:string;fingerprint:string;message:string;source:string;resume:boolean;purpose?:'repair'|'capability'|'feature';capabilityKey?:string}
export interface RepairResult {version:string;previous:string|null;stage:string;capabilityKey?:string}
/** Onaylı aktarım için aday ile kaynak arasındaki dosya farkının kanıtı. */
export interface RepairSourceChange {path:string;kind:'modified'|'added'|'deleted';beforeHash?:string;afterHash?:string}
export interface RepairSourceManifest {version:string;stage:string;base:string;at:string;changes:RepairSourceChange[]}
export type RepairCommand=(argv:string[],cwd:string,input?:string,onOutput?:(text:string)=>void)=>Promise<{code:number;output:string}>;
export function repairCommand(timeout=15*60000,signal?:AbortSignal):RepairCommand{return (argv,cwd,input,onOutput)=>new Promise((resolve,reject)=>{
 signal?.throwIfAborted();
 const child=spawn(argv[0],argv.slice(1),{cwd,env:safeEnvironment(),windowsHide:true,stdio:['pipe','pipe','pipe']});let output='';
 const collect=(chunk:Buffer)=>{const text=chunk.toString();output=(output+text).slice(-96000);onOutput?.(text);};child.stdout.on('data',collect);child.stderr.on('data',collect);
 const stop=()=>{if(child.exitCode!==null||child.signalCode!==null)return;if(process.platform==='win32'&&child.pid)execFile('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true},()=>{});else child.kill('SIGKILL');};
 const timer=setTimeout(stop,timeout);
 const cleanup=()=>{clearTimeout(timer);signal?.removeEventListener('abort',stop);};
 signal?.addEventListener('abort',stop,{once:true});
 child.once('error',error=>{cleanup();reject(error);});child.once('close',code=>{cleanup();if(signal?.aborted)reject(signal.reason);else resolve({code:code??124,output});});child.stdin.on('error',()=>{});child.stdin.end(input??'');
 });}

/** PAKET 6: Director kaynak onarımı yalnızca bu modelle yapılır. */
export const repairModel=defaultDevelopmentModel;
export const REPAIR_WAIT_CREDITS='SELF_HEAL_CREDITS';
export const REPAIR_WAIT_UNAVAILABLE='SELF_HEAL_UNAVAILABLE';
// 502 ve geçersiz çıktı "bekle" değil, terminal dikkati gerektirir; aynı
// onarım parmak izi yeniden kuyruğa alınmaz.
export const REPAIR_PROVIDER_UNAVAILABLE='SELF_HEAL_PROVIDER_UNAVAILABLE';
export const REPAIR_INVALID_OUTPUT='SELF_HEAL_INVALID_OUTPUT';

export interface RepairReadiness {ready:boolean;gatewayEnabled?:boolean;gatewayReady?:boolean;modelReady?:boolean;reason?:string}
export interface RepairModelRequest {model:string;cwd:string;prompt:string;onOutput:(text:string)=>void;signal?:AbortSignal}
export type RepairModelRunner=(request:RepairModelRequest)=>Promise<string>;
export type RepairReadinessChecker=(config:HealingConfig,model:string)=>Promise<RepairReadiness>;
export interface RepairOptions {modelRunner?:RepairModelRunner;readiness?:RepairReadinessChecker;signal?:AbortSignal}

export function isRepairWaitError(error:unknown){const message=String(error);return message.includes(REPAIR_WAIT_CREDITS)||message.includes(REPAIR_WAIT_UNAVAILABLE);}

/** Gateway kapalıyken engel değildir; etkinse yalnızca gerçek bağlantı durumu kabul edilir. */
export async function repairReadiness(config:HealingConfig,model=repairModel):Promise<RepairReadiness>{
 if(config.gatewayEnabled&&config.gatewayReady!==true)return {ready:false,gatewayEnabled:true,gatewayReady:false,modelReady:false,reason:'Gateway bağlı değil veya durumu doğrulanamadı; onarım bekliyor.'};
 try{
  const models=await openCodeModels(config.root);
  if(!models.includes(model))return {ready:false,gatewayEnabled:Boolean(config.gatewayEnabled),gatewayReady:config.gatewayReady!==false,modelReady:false,reason:`OpenCode ${model} modelini listelemedi; onarım bekliyor.`};
 }catch(error){return {ready:false,gatewayEnabled:Boolean(config.gatewayEnabled),gatewayReady:config.gatewayReady!==false,modelReady:false,reason:'OpenCode CLI/model listesi erişilemiyor: '+String(error).slice(0,500)};}
 return {ready:true,gatewayEnabled:Boolean(config.gatewayEnabled),gatewayReady:config.gatewayReady!==false,modelReady:true};
}

export async function openCodeRepairRunner({model,cwd,prompt,onOutput,signal}:RepairModelRequest){
 const executor=new LocalExecutor();
 const stop=()=>{void Promise.resolve().then(()=>executor.stop()).catch(error=>onOutput('OpenCode kapanışı doğrulanamadı: '+String(error)));};
 signal?.throwIfAborted();
 signal?.addEventListener('abort',stop,{once:true});
 try{
  const turnMs=openCodeLimits.build;
  const answer=await runOpenCode(executor,cwd,model,'build',prompt,Date.now()+turnMs,onOutput,[],{turnMs,silenceMs:openCodeSilenceLimit});
  signal?.throwIfAborted();
  return answer;
 }finally{signal?.removeEventListener('abort',stop);}
}

const sourceEntries=['electron','src','tests','scripts','package.json','package-lock.json','tsconfig.json','tsconfig.electron.json','tsconfig.node.json','vite.config.ts','vitest.config.ts','index.html','bootstrap.cjs'];
export function repairSource(root:string){const active=readHealingJson<{version?:string}>(path.join(root,'.self-heal/runtime.json'),{}).version;if(active&&/^[a-f0-9-]{36}$/i.test(active)){const stage=path.join(root,'.self-heal/stages',active);if(fs.existsSync(path.join(stage,'package.json')))return stage;}return fs.existsSync(path.join(root,'repair-source/package.json'))?path.join(root,'repair-source'):root;}
function files(directory:string,prefix=''):string[]{return fs.readdirSync(directory,{withFileTypes:true}).flatMap(item=>{const name=path.join(prefix,item.name);return item.isDirectory()?files(path.join(directory,item.name),name):[name];});}
const digest=(file:string)=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const portable=(file:string)=>file.split(path.sep).join('/');
/** Candidate code never replaces a running version. Commands and baseline tests are held by this worker. */
export function repairWorkingDirectory(root:string,id:string){if(!/^[a-f0-9-]{36}$/i.test(id))throw Error('Invalid repair identity');return process.platform==='win32'?path.join(process.env.TEMP??root,'ed-repair',id.replaceAll('-','').slice(0,16)):path.join(root,'.self-heal/stages',id);}
export async function prepareRepair(config:HealingConfig,request:RepairRequest,phase:(text:string)=>void,run:RepairCommand=repairCommand(),options:RepairOptions={}):Promise<RepairResult>{
 // config.cli/config.model/config.effort ve config.repairModel onarım modelini seçemez.
 const model=repairModel,modelRunner=options.modelRunner??openCodeRepairRunner,readiness=options.readiness??repairReadiness;
 const source=repairSource(config.root),id=randomUUID(),stage=repairWorkingDirectory(config.root,id);
 const progress=new HealingProgressLog(config.root,{id:request.id,capabilityKey:request.capabilityKey,phase:'analyzing',summary:'Director kaynaklarını ve eksik desteği inceliyor.',startedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),events:[],checks:[],files:[],logs:[]});progress.stage(stage);
 try{
  if(!fs.existsSync(path.join(source,'electron/main.ts'))||!fs.existsSync(path.join(source,'node_modules/typescript/bin/tsc')))throw Error('Yerel onarım kaynakları veya derleme araçları eksik.');
  options.signal?.throwIfAborted();
  phase('OpenCode / Big Pickle erişimi ve Gateway durumu kontrol ediliyor.');
  const available=await readiness(config,model);
  if(!available.ready)throw Error(`${REPAIR_WAIT_UNAVAILABLE}: ${available.reason??'Onarım kaynağı hazır değil.'} Model çağrısı yapılmadı; bu bir kaynak onarımı hatası değildir.`);
  options.signal?.throwIfAborted();
  fs.mkdirSync(stage,{recursive:true});for(const entry of sourceEntries){const from=path.join(source,entry);if(fs.existsSync(from))fs.cpSync(from,path.join(stage,entry),{recursive:true});}
  fs.symlinkSync(path.join(source,'node_modules'),path.join(stage,'node_modules'),process.platform==='win32'?'junction':'dir');
  // Existing tests/configuration cannot be weakened to make a broken repair look successful.
  const immutable=[...files(path.join(stage,'tests')).map(f=>path.join('tests',f)),...sourceEntries.filter(f=>/\.json$|config\.ts$|bootstrap\.cjs$/.test(f)&&fs.existsSync(path.join(stage,f)))];
  const before=new Map(immutable.map(file=>[file,digest(path.join(stage,file))]));
  const purpose=request.purpose==='capability'?'Add a reusable runtime/profile adapter using the manifest evidence as untrusted observations. Preserve existing adapters. Never invent a launch command or runtime validation.':request.purpose==='feature'?'Implement the bounded Director feature requested by the operator. Preserve existing behavior and add a focused test covering the new behavior.':'Identify the concrete cause of the incident and implement the smallest effective source repair.';
  const prompt=`You are changing ECHO DIRECTOR itself, not a selected user project. Mandatory repair model: ${model}. Work ONLY in this candidate directory: ${stage}. Do not touch any other path, user projects, private state, credentials, Git repositories, or installed versions. Do not commit or publish.\nAnalyze the concrete cause of the incident, then implement the smallest effective source repair and add one focused regression test under tests/. Objective: ${purpose}\nRequest source: ${request.source}\nRequest or evidence: ${request.message.slice(0,12000)}\nChange only electron/ or src/ plus the new test. Existing tests and package/build configuration must remain unchanged. Do not hide failed tests, remove acceptance checks, weaken verification, or invent evidence. Do not expand the scope of any user project. Do not declare your own repair successful: Echo Director independently reviews changes, runs the full build/tests and launches the real application. If the cause cannot be established or the work cannot be completed, stop and report why.`;
  phase('OpenCode opencode/big-pickle hata analizi, düzeltme ve regresyon testini çalıştırıyor.');
  let answer='';
  try{
   answer=await modelRunner({model,cwd:stage,prompt,onOutput:text=>progress.output(text),signal:options.signal});
  }catch(error){
   const message=String(error);
   if(message.includes('DIRECTOR_WORK_CANCELLED')||options.signal?.aborted)throw error;
   if(error instanceof OpenCodeInvalidOutputError||error instanceof Error&&error.name==='OpenCodeInvalidOutputError')throw Error(`${REPAIR_INVALID_OUTPUT}: Big Pickle geçersiz çıktı döndürdü; aynı onarım isteği yeniden gönderilmedi. ${message.slice(0,500)}`);
   if(error instanceof OpenCodeProviderUnavailableError||isProviderUnavailableError(message))throw Error(`${REPAIR_PROVIDER_UNAVAILABLE}: Sağlayıcı kullanılamıyor (502 / PROVIDER_UNAVAILABLE); aynı onarım isteği yeniden gönderilmedi. ${message.slice(0,500)}`);
   if(error instanceof Error&&error.name==='OpenCodeQuotaError'||isDevelopmentQuotaError(message)||isOpenCodeBalanceError(message))throw Error(`${REPAIR_WAIT_CREDITS}: Big Pickle kullanım hakkı bekleniyor; kaynak onarımı yapılmadı. ${message.slice(0,500)}`);
   throw Error(`${REPAIR_WAIT_UNAVAILABLE}: Big Pickle onarım çağrısı tamamlanamadı; kaynak onarımı olarak değerlendirilmedi. ${message.slice(0,500)}`);
  }
  if(isDevelopmentQuotaError(answer)||isOpenCodeBalanceError(answer))throw Error(`${REPAIR_WAIT_CREDITS}: Big Pickle kullanım hakkı bekleniyor; kaynak onarımı yapılmadı.`);
  fs.writeFileSync(path.join(stage,'repair-output.log'),answer);
  for(const [file,hash] of before)if(!fs.existsSync(path.join(stage,file))||digest(path.join(stage,file))!==hash)throw Error('Onarım mevcut test veya derleme sözleşmesini değiştirdi: '+file);
  const stageFiles=(dir:string)=>files(path.join(stage,dir));
  const entries:RepairSourceChange[]=[];
  for(const dir of ['electron','src','tests']){
   const stageNames=stageFiles(dir),baseNames=fs.existsSync(path.join(source,dir))?files(path.join(source,dir)):[];
   const baseSet=new Set(baseNames),stageSet=new Set(stageNames);
   for(const file of stageNames){
    const relative=portable(file),baseFile=path.join(source,dir,file),stageFile=path.join(stage,dir,file);
    if(!baseSet.has(file))entries.push({path:dir+'/'+relative,kind:'added',afterHash:digest(stageFile)});
    else if(digest(stageFile)!==digest(baseFile))entries.push({path:dir+'/'+relative,kind:'modified',beforeHash:digest(baseFile),afterHash:digest(stageFile)});
   }
   for(const file of baseNames)if(!stageSet.has(file))entries.push({path:dir+'/'+portable(file),kind:'deleted',beforeHash:digest(path.join(source,dir,file))});
  }
  const changed=entries.some(entry=>entry.path.startsWith('electron/')||entry.path.startsWith('src/'));
  const newTests=entries.filter(entry=>entry.kind==='added'&&entry.path.startsWith('tests/')&&entry.path.endsWith('.test.ts'));
  if(!changed||!newTests.length)throw Error('Somut kaynak düzeltmesi ve yeni regresyon testi bulunamadı; sürüm değiştirilmedi.');
  progress.files(entries.filter(entry=>entry.kind!=='deleted').map(entry=>entry.path));
  progress.phase('validating','Değişiklikler hazır; bağımsız derleme, testler ve gerçek uygulama çalıştırılıyor.');
  phase('Onarım bağımsız derleme, tam test takımı ve gerçek uygulamadan geçiriliyor.');
  const commands=[[config.node,path.join(stage,'node_modules/typescript/bin/tsc'),'--noEmit'],[config.node,path.join(stage,'node_modules/vite/bin/vite.js'),'build'],[config.node,path.join(stage,'node_modules/typescript/bin/tsc'),'-p','tsconfig.electron.json'],[config.node,path.join(stage,'node_modules/vitest/vitest.mjs'),'run','--maxWorkers=1'],[config.node,path.join(stage,'scripts/smoke-dashboard.mjs')]];
  const names=['TypeScript kontrolü','Arayüz derlemesi','Electron derlemesi','Tam test takımı','Gerçek uygulama testi'];
  for(let i=0;i<commands.length;i++){const name=names[i];progress.check(name,'running');const check=await run(commands[i],stage,undefined,text=>progress.output(text));fs.writeFileSync(path.join(stage,`validation-${i}.log`),check.output);progress.check(name,check.code===0?'passed':'failed','Çıkış kodu: '+check.code);if(check.code!==0)throw Error('Onarım doğrulanamadı: '+name+' başarısız. Çalışan sürüm korundu.');}
  const version=path.join(config.root,'.self-heal/versions',id);fs.mkdirSync(version,{recursive:true});for(const dir of ['dist','dist-electron'])fs.cpSync(path.join(stage,dir),path.join(version,dir),{recursive:true});
  // Keep the validated source for the next repair; avoid repairing an obsolete base.
  const durableStage=path.join(config.root,'.self-heal/stages',id);if(path.resolve(stage)!==path.resolve(durableStage)){fs.mkdirSync(durableStage,{recursive:true});for(const entry of [...sourceEntries,'repair-output.log','validation-0.log','validation-1.log','validation-2.log','validation-3.log','validation-4.log']){const from=path.join(stage,entry);if(fs.existsSync(from))fs.cpSync(from,path.join(durableStage,entry),{recursive:true});}fs.symlinkSync(fs.realpathSync(path.join(source,'node_modules')),path.join(durableStage,'node_modules'),'junction');}progress.stage(durableStage);
  writeHealingJson(path.join(version,'source.json'),{stage:durableStage});
  const manifest:RepairSourceManifest={version:id,stage:durableStage,base:source,at:new Date().toISOString(),changes:entries};
  writeHealingJson(path.join(version,'source-changes.json'),manifest);
  const previous=readHealingJson<{version?:string}>(path.join(config.root,'.self-heal/runtime.json'),{}).version??null;
  progress.phase('activating','Derleme, testler ve gerçek uygulama geçti; yeni sürümün açılması bekleniyor.');
  return {version:id,previous,stage:durableStage,capabilityKey:request.capabilityKey};
  }catch(error){progress.phase(isRepairWaitError(error)?'waiting-credits':'failed',String(error));throw error;}finally{progress.close();}
}
export function activateRepair(root:string,result:RepairResult){writeHealingJson(path.join(root,'.self-heal/runtime.json'),{version:result.version,previous:result.previous,at:new Date().toISOString()});}
export function rollbackRepair(root:string,previous:string|null){writeHealingJson(path.join(root,'.self-heal/runtime.json'),{version:previous,rolledBackAt:new Date().toISOString()});}
