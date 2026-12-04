import fs from 'node:fs';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {inside} from './workspace.js';
import {nodeExecutable} from './rpc.js';
import {readHealingJson,writeHealingJson,processAlive} from './healing-io.js';
import {repairCommand,type RepairSourceChange,type RepairSourceManifest,type RepairCommand} from './healing-repair.js';

export type PromotionMode='director'|'project';
export interface PromotionCheck {name:string;ok:boolean;detail:string}
export interface PromotionResult {ok:boolean;version:string;target:string;mode:PromotionMode;applied:string[];skipped:string[];restored:boolean;checks:PromotionCheck[]}
export interface PromotionHistoryEntry {at:string;version:string;target:string;mode:PromotionMode;files:string[];ok:boolean;restored:boolean}
export interface HealingSourceView {version?:string;stage?:string;base?:string;changes:RepairSourceChange[];target?:string;mode:PromotionMode;valid:boolean;reason?:string;history:PromotionHistoryEntry[]}

const versionDir=(root:string,version:string)=>path.join(root,'.self-heal','versions',version);
const historyFile=(root:string)=>path.join(root,'.self-heal','promotion-history.json');
const hash=(file:string)=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const lstat=(file:string)=>{try{return fs.lstatSync(file);}catch{return undefined;}};

/** Etkin (veya belirtilen) onarımın kaynak aktarım kanıtını okur. */
export function activeRepairManifest(root:string,version?:string):RepairSourceManifest|undefined{
 if(version&&!/^[a-f0-9-]{36}$/i.test(version))return undefined;
 const runtime=readHealingJson<{version?:string}>(path.join(root,'.self-heal','runtime.json'),{}).version;
 const ids:string[]=[];
 if(version)ids.push(version);
 else if(runtime&&fs.existsSync(path.join(versionDir(root,runtime),'source-changes.json')))ids.push(runtime);
 try{
  const home=path.join(root,'.self-heal','versions');
  for(const entry of fs.readdirSync(home,{withFileTypes:true}))if(entry.isDirectory()&&/^[a-f0-9-]{36}$/i.test(entry.name)&&!ids.includes(entry.name))ids.push(entry.name);
 }catch{/* Sürüm kaydı yok. */}
 for(const id of ids){
  const manifest=readHealingJson<RepairSourceManifest|null>(path.join(versionDir(root,id),'source-changes.json'),null);
  if(manifest?.version===id&&Array.isArray(manifest.changes)&&manifest.changes.length)return manifest;
 }
 return undefined;
}

export function promotionHistory(root:string):PromotionHistoryEntry[]{
 const entries=readHealingJson<PromotionHistoryEntry[]>(historyFile(root),[]);
 return Array.isArray(entries)?entries.slice(-20).reverse():[];
}

/**
 * Hedef ya bağımsız bir Director deposu ya da seçili proje deposu olabilir.
 * Uygulamanın çalıştığı klasör, onarım alanı ve sembolik bağlantılar asla hedef olamaz.
 */
export function validatePromotionRoot(root:string,target:string|undefined,mode:PromotionMode):string|undefined{
 if(!target?.trim())return 'Kaynak ağacı seçilmedi.';
 const resolved=path.resolve(target.trim()),app=path.resolve(root);
 const stat=lstat(resolved);
 if(!stat||stat.isSymbolicLink()||!stat.isDirectory())return 'Geçerli bir klasör seçilmedi.';
 // Paketlenmiş uygulama çoğu zaman Director deposunun altında yaşar. Hedefin
 // deposu uygulamayı içerebilir; yalnızca uygulamanın kendisi ve alt klasörleri
 // hedef olamaz. Aksi hâlde meşru Director kaynak ağacı yanlış reddedilir.
 if(resolved.toLowerCase()===app.toLowerCase()||inside(app,resolved))return 'Uygulama klasörü kaynak ağacı olamaz.';
 if(path.basename(resolved).toLowerCase()==='repair-source'||resolved.split(path.sep).some(part=>part.toLowerCase()==='.self-heal'))return 'Onarım kaynağı geçerli bir hedef değil.';
 if(!fs.existsSync(path.join(resolved,'.git')))return 'Git deposu (.git) bulunamadı; SourceTree değişiklikleri göstermez.';
 if(mode==='director'){
  for(const file of ['electron/main.ts','package.json','node_modules/typescript/bin/tsc','node_modules/vitest/vitest.mjs','node_modules/vite/bin/vite.js'])if(!fs.existsSync(path.join(resolved,...file.split('/'))))return 'Director kaynak veya derleme araçları eksik: '+file;
 }
 return undefined;
}

export function healingSourceView(root:string,target:string|undefined,mode:PromotionMode):HealingSourceView{
 const manifest=activeRepairManifest(root),reason=validatePromotionRoot(root,target,mode);
 return {version:manifest?.version,stage:manifest?.stage,base:manifest?.base,changes:manifest?.changes??[],target,mode,valid:Boolean(target&&!reason),reason,history:promotionHistory(root)};
}

function atomicWrite(file:string,data:Buffer){
 const temporary=file+'.echo-director-'+randomUUID().replaceAll('-','').slice(0,12)+'.tmp';
 fs.writeFileSync(temporary,data);
 try{fs.renameSync(temporary,file);}catch(error){fs.rmSync(temporary,{force:true});throw error;}
}

export interface PromoteOptions {root:string;target:string;mode:PromotionMode;version?:string;run?:RepairCommand;verify?:boolean}

/**
 * Doğrulanmış onarımın kaynak farkını kullanıcı onayıyla gerçek kaynak ağacına
 * aktarır. Çakışma varsa yazmaz; Director doğrulaması başarısızsa yazdıklarını
 * geri alır. Git commit/push yapmaz; değişiklik SourceTree'de incelenmek üzere kalır.
 * Proje hedefinde yalnızca aynı göreli yolda bulunan dosyalar aktarılır; Director
 * dosyaları yabancı projene eklenmez.
 */
export async function promoteHealingSource({root,target,mode,version,run=repairCommand(),verify=true}:PromoteOptions):Promise<PromotionResult>{
 const reason=validatePromotionRoot(root,target,mode);
 if(reason)throw Error(reason);
 const destination=path.resolve(target);
 const manifest=activeRepairManifest(root,version);
 if(!manifest)throw Error('Bu onarımın kaynak aktarım kaydı yok; yalnızca yeni onarımlar aktarılabilir.');
 if(!lstat(manifest.stage)?.isDirectory())throw Error('Onarım kaynak klasörü bulunamadı.');
 const status=readHealingJson<{phase?:string;pid?:number}>(path.join(root,'.self-heal','supervisor-status.json'),{});
 if(status.pid&&processAlive(status.pid)&&['repairing','validating','activating'].includes(status.phase??''))throw Error('Director onarımı sürerken kaynak aktarımı yapılamaz.');
 const prepared:Array<{change:RepairSourceChange;from:string;to:string}>=[],skipped:string[]=[],backups=new Map<string,Buffer|null>();
 for(const change of manifest.changes){
  const segments=change.path.split('/');
  if(!/^(electron|src|tests)$/.test(segments[0])||segments.length<2||segments.some(segment=>!segment||segment==='.'||segment==='..'))throw Error('İzin verilmeyen kaynak yolu: '+change.path);
  const from=path.join(manifest.stage,...segments),to=path.join(destination,...segments);
  if(!inside(manifest.stage,from)||!inside(destination,to))throw Error('Kaynak ağacı sınırı aşıldı: '+change.path);
  if(lstat(from)?.isSymbolicLink())throw Error('Sembolik bağlantı aktarılmaz: '+change.path);
  const existing=lstat(to),present=Boolean(existing);
  if(mode==='project'&&!present){skipped.push(change.path);continue;}
  if(present&&existing?.isSymbolicLink())throw Error('Hedef sembolik bağlantı: '+change.path);
  if(change.kind==='added'&&present)throw Error('Çakışma: '+change.path+' hedefte zaten var.');
  if(change.kind!=='added'&&(!present||hash(to)!==change.beforeHash))throw Error('Çakışma: '+change.path+' onarım sonrasında değişmiş; aktarım durduruldu.');
  if(change.kind!=='deleted'&&!fs.existsSync(from))throw Error('Onarım dosyası bulunamadı: '+change.path);
  prepared.push({change,from,to});backups.set(change.path,present?fs.readFileSync(to):null);
 }
 if(!prepared.length)throw Error('Hedefte eşleşen kaynak dosyası yok; aktarım yapılmadı.');
 const restore=()=>{
  for(const {change,to} of prepared){
   const backup=backups.get(change.path)??null;
   if(backup){fs.mkdirSync(path.dirname(to),{recursive:true});atomicWrite(to,backup);}
   else if(fs.existsSync(to))fs.rmSync(to,{force:true});
  }
 };
 const record=(ok:boolean,checks:PromotionCheck[],restored:boolean)=>{
  const entry:PromotionHistoryEntry={at:new Date().toISOString(),version:manifest.version,target:destination,mode,files:prepared.map(item=>item.change.path),ok,restored};
  try{writeHealingJson(historyFile(root),[entry,...promotionHistory(root)].slice(0,20));}catch{/* Aktarım kaydı yazılamazsa kaynak yine korunur. */}
  void checks;
 };
 try{
  for(const {change,from,to} of prepared){
   if(change.kind==='deleted'){if(fs.existsSync(to))fs.rmSync(to,{force:true});continue;}
   fs.mkdirSync(path.dirname(to),{recursive:true});atomicWrite(to,fs.readFileSync(from));
  }
 }catch(error){restore();record(false,[],true);throw error;}
 const checks:PromotionCheck[]=[];
 if(mode==='director'&&verify){
  const node=await nodeExecutable();
  const commands:Array<{name:string;argv:string[]}>=[
   {name:'TypeScript kontrolü',argv:[node,path.join(destination,'node_modules/typescript/bin/tsc'),'--noEmit']},
   {name:'Birim testler',argv:[node,path.join(destination,'node_modules/vitest/vitest.mjs'),'run','--maxWorkers=1']},
   {name:'Arayüz derlemesi',argv:[node,path.join(destination,'node_modules/vite/bin/vite.js'),'build']},
   {name:'Electron derlemesi',argv:[node,path.join(destination,'node_modules/typescript/bin/tsc'),'-p','tsconfig.electron.json']}
  ];
  for(const command of commands){
   const result=await run(command.argv,destination);
   checks.push({name:command.name,ok:result.code===0,detail:result.output.slice(-2000)});
  }
 }
 const ok=checks.every(check=>check.ok),restored=!ok;
 if(restored)restore();
 record(ok,checks,restored);
 return {ok,version:manifest.version,target:destination,mode,applied:restored?[]:prepared.map(item=>item.change.path),skipped,restored,checks};
}
