import {collectSourceInspection} from './source-inspection.js';
import {fork} from 'node:child_process';import {fileURLToPath} from 'node:url';
import * as workspace from './workspace.js';import * as memory from './memory.js';import * as analysis from './analysis-cache.js';import {prepareFullProject} from './full-project-analysis.js';
import {readonlyAnalysis} from './readonly-analysis.js';import {nodeExecutable,safeEnvironment} from './rpc.js';
import type {Task,State,ProjectMemory,DirectorPlan,ChatSendMode} from '../src/shared.js';
import {redact} from './store.js';
export async function executeDiskJob(name:string,args:any[]):Promise<any>{switch(name){case 'source-inspection':return collectSourceInspection(args[0]);case 'changes':return workspace.changesFor(args[0]);case 'inventory':return workspace.inventory(args[0],args[1]);case 'prepare-direct':return workspace.prepareDirectWorkspace(args[0],args[1],args[2]);case 'prepare-isolated':return workspace.prepareWorkspace(args[0],args[1],args[2]);case 'memory':return memory.refreshMemory({memories:{[memory.memoryKey(args[1])]:args[0]}} as State,args[1]);case 'analysis':return analysis.localAnalysisContext(args[0],args[1]);case 'full-project-analysis':return prepareFullProject(args[0]);case 'readonly-analysis':return readonlyAnalysis(args[0],args[1],args[2]);case 'observations':memory.addObservations(args[0],args[1],args[2]);return args[0];default:throw Error('Bilinmeyen disk işi.');}}
export async function backgroundJob<T>(name:string,args:any[],force=false,workerScript?:string):Promise<T>{
 if(!process.versions.electron&&!force)return executeDiskJob(name,args);
 const executable=await nodeExecutable();return new Promise<T>((resolve,reject)=>{
  const child=fork(workerScript??fileURLToPath(new URL('./disk-worker.js',import.meta.url)),[],{execPath:executable,execArgv:[],env:safeEnvironment(),windowsHide:true,stdio:['ignore','ignore','pipe','ipc']});let settled=false,diagnostic='';child.stderr?.on('data',chunk=>{diagnostic=(diagnostic+chunk.toString()).slice(-4000);});
  const finish=(error?:Error,result?:T)=>{if(settled)return;settled=true;clearTimeout(timer);if(child.connected)child.disconnect();if(error){child.kill();reject(error);}else resolve(result!);};
  const timer=setTimeout(()=>finish(Error('Arka plan disk işlemi zaman aşımına uğradı.')),30*60000);
  child.once('message',(message:any)=>finish(message.ok?undefined:Error(message.error),message.result));child.once('error',error=>finish(error));child.once('exit',code=>{if(!settled)finish(Error('Arka plan disk işlemi kapandı: '+code+' '+redact(diagnostic)));});child.send({name,args},error=>{if(error)finish(error);});
 });
}
export const changesForAsync=(task:Task)=>backgroundJob<ReturnType<typeof workspace.changesFor>>('changes',[{runPath:task.runPath,projectPath:task.projectPath,directWrite:task.directWrite,scope:task.scope}]);
export const prepareDirectWorkspaceAsync=(...args:Parameters<typeof workspace.prepareDirectWorkspace>)=>backgroundJob<Awaited<ReturnType<typeof workspace.prepareDirectWorkspace>>>('prepare-direct',args);
export const prepareWorkspaceAsync=(...args:Parameters<typeof workspace.prepareWorkspace>)=>backgroundJob<Awaited<ReturnType<typeof workspace.prepareWorkspace>>>('prepare-isolated',args);
export const inventoryAsync=(...args:Parameters<typeof workspace.inventory>)=>backgroundJob<ReturnType<typeof workspace.inventory>>('inventory',args);
export const localAnalysisContextAsync=(...args:Parameters<typeof analysis.localAnalysisContext>)=>backgroundJob<ReturnType<typeof analysis.localAnalysisContext>>('analysis',args);
export const readonlyAnalysisAsync=(directory:string,memory:ProjectMemory|undefined,options:{mode?:ChatSendMode;question?:string;maxFiles?:number;maxChars?:number;cacheKey?:string})=>backgroundJob<ReturnType<typeof readonlyAnalysis>>('readonly-analysis',[directory,memory,options]);
export async function refreshMemoryAsync(state:State,directory:string){state.memories??={};const key=memory.memoryKey(directory),current=state.memories[key]??=memory.seedMemory(directory);const result=await backgroundJob<ProjectMemory>('memory',[current,directory]);Object.assign(current,{sourceDigest:result.sourceDigest,localChanges:result.localChanges,updatedAt:result.updatedAt,stack:[...current.stack.filter(e=>e.provenance!=='source'),...result.stack.filter(e=>e.provenance==='source')]});return current;}
export async function addObservationsAsync(current:ProjectMemory,plan:DirectorPlan,directory:string){if(!plan.observations.length)return;const result=await backgroundJob<ProjectMemory>('observations',[structuredClone(current),plan,directory]);current.decisions=[...current.decisions,...result.decisions.slice(-plan.observations.length)].slice(-100);current.updatedAt=result.updatedAt;}

export const sourceInspectionAsync=(task:Task)=>backgroundJob<ReturnType<typeof collectSourceInspection>>('source-inspection',[{projectPath:task.projectPath,prompt:task.prompt,scope:task.scope,changes:task.changes?.map(change=>({path:change.path}))}]);

export const fullProjectAsync=(directory:string)=>backgroundJob<ReturnType<typeof prepareFullProject>>('full-project-analysis',[directory]);
