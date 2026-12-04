import path from 'node:path';
import type {ProcessIdentity} from './process-supervisor.js';

export function isDotnetValidation(command:string[]){return /^dotnet(?:\.exe)?$/i.test(path.basename(command[0]??''))&&['build','test','publish','restore','msbuild'].includes(command[1]?.toLowerCase());}
export function validationEnvironment(command:string[]):Record<string,string>{
 return isDotnetValidation(command)?{MSBUILDDISABLENODEREUSE:'1',DOTNET_CLI_USE_MSBUILD_SERVER:'0',UseSharedCompilation:'false'}:{};
}
export function projectDotnetApplications(project:string,processes:ProcessIdentity[]){
 const root=path.resolve(project);
 return processes.filter(process=>{
  if(!/^dotnet(?:\.exe)?$/i.test(path.basename(process.executable)))return false;
  const assemblies=[...process.commandLine.matchAll(/"([^"\r\n]+\.dll)"|(?:^|\s)([A-Za-z]:[\\/][^\s"]+\.dll)(?=\s|$)/gi)].map(match=>match[1]??match[2]);
  return assemblies.some(file=>{if(!path.isAbsolute(file))return false;const relative=path.relative(root,path.resolve(file));return relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);});
 });
}
export class ValidationBlockedError extends Error {
 constructor(message:string,public readonly results:import('../src/shared.js').TestResult[]=[]){super(message);this.name='ValidationBlockedError';}
}
