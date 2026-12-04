import fs from 'node:fs';
import path from 'node:path';
import { type ProjectMemory,type MemoryEntry,type DirectorPlan,type Task,type State } from '../src/shared.js';
import { digest,inventory,safePath } from './workspace.js';
import { inspectProject } from './project-profile.js';
import { redact } from './store.js';
export const memoryKey=(directory:string)=>digest(path.resolve(directory).toLowerCase());
const entry=(text:string,provenance:MemoryEntry['provenance'],evidence:string):MemoryEntry=>({text:redact(text),provenance,evidence,at:new Date().toISOString()});
export function seedMemory(directory:string):ProjectMemory {
 return {projectPath:directory,name:path.basename(directory),description:'Yerel geliştirme projesi. Özellikler kaynak analiziyle belirlenecek.',stack:[],features:[],completedStages:[],currentStage:'Proje incelemesi',goals:[],futureStages:[],decisions:[],performance:[entry('Ölçüm olmadan performans iyileşmesi iddiası kaydetme.','user','Director doğrulama ilkesi')],issues:[],history:[],updatedAt:new Date().toISOString()};
}
export function refreshMemory(state:State,directory:string){
 state.memories??={};const key=memoryKey(directory),memory=state.memories[key]??=seedMemory(directory);
 const files=inventory(directory);memory.sourceDigest=digest(JSON.stringify(files));if(memory.analysisFiles){const before=memory.analysisFiles;memory.localChanges={added:Object.keys(files).filter(file=>!(file in before)).length,modified:Object.keys(files).filter(file=>file in before&&before[file]!==files[file]).length,deleted:Object.keys(before).filter(file=>!(file in files)).length,checkedAt:new Date().toISOString()};}
 const profile=inspectProject(directory);memory.stack=memory.stack.filter(e=>e.provenance!=='source');for(const kind of profile.kinds)memory.stack.push(entry('Proje türü: '+kind,'source','Manifestler: '+(profile.markers.join(', ')||'Belirli bir manifest bulunamadı.')));
 const packagePath=safePath(directory,'package.json');
 if(fs.existsSync(packagePath)){const pkg=JSON.parse(fs.readFileSync(packagePath,'utf8'));memory.stack.push(entry(`package.json: ${pkg.name??'adsız'} ${pkg.version??''}; modül türü ${pkg.type??'commonjs'}`,'source',`package.json SHA256 ${files['package.json']}`));for(const name of Object.keys({...pkg.dependencies,...pkg.devDependencies}).slice(0,60))memory.stack.push(entry(`Bağımlılık: ${name}`,'source',`package.json SHA256 ${files['package.json']}`));}
 memory.updatedAt=new Date().toISOString();return memory;
}
export function addObservations(memory:ProjectMemory,plan:DirectorPlan,directory:string){
 const allowed=inventory(directory);
 for(const observation of plan.observations){let evidence='Kaynak kanıtı doğrulanamadı.';try{if(!Object.hasOwn(allowed,observation.path))throw Error('Korunan veya kapsam dışı kaynak.');const file=safePath(directory,observation.path),content=fs.readFileSync(file);if(digest(content)===observation.sha256&&content.toString('utf8').includes(observation.quote))evidence=`Doğrulanmış alıntı: ${observation.path} SHA256 ${observation.sha256}: ${redact(observation.quote)}`;}catch{}
  // Exact quote verification proves only the excerpt, never the model's interpretation.
  memory.decisions.push(entry(observation.claim,'proposal',evidence));
 }memory.decisions=memory.decisions.slice(-100);memory.updatedAt=new Date().toISOString();
}
export function rememberTask(memory:ProjectMemory,task:Task){if(task.simulated)return;memory.history=memory.history.filter(h=>h.taskId!==task.id);memory.history.push({taskId:task.id,at:new Date().toISOString(),summary:redact(task.directorAssessment?.summary??task.error??task.status),applied:Boolean(task.applied)});memory.history=memory.history.slice(-200);const marker=`Görev:${task.id};`;
 const lastByName=new Map<string,NonNullable<Task['results']>[number]>();for(const result of task.results??[])if(result.attempt===(task.fixAttempts??0))lastByName.set(result.name,result);const latest=[...lastByName.values()];if(latest.length){memory.issues=memory.issues.filter(e=>!e.evidence.startsWith(marker));for(const result of latest.filter(r=>!r.passed))memory.issues.push(entry(`${result.name}: ${result.status==='skipped'?'çalıştırılmadı':'başarısız'}`,'report',`${marker} ${result.at}; çıkış kodu ${result.exitCode??'yok'}; ${redact(result.detail).slice(0,2000)}`));}
 if(task.applied&&task.directorAssessment?.decision==='ACCEPT'){const evidence=`Kullanıcı tarafından uygulanan görev ${task.id}; test ve Director raporu.`;if(!memory.features.some(e=>e.evidence===evidence))memory.features.push(entry(task.title,'report',evidence));}memory.updatedAt=new Date().toISOString();}
