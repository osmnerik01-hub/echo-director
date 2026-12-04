import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
import {redact} from './store.js';import type {Task} from '../src/shared.js';
/** Native filesystem evidence remains available when a model's shell cannot start. Never marks a task accepted. */
export function collectSourceInspection(task:Pick<Task,'projectPath'|'prompt'|'scope'|'changes'>){
 const root=fs.realpathSync(task.projectPath!),files:string[]=[],errors:string[]=[];let directories=0,truncated=false,bytes=0;
 const skip=new Set(['node_modules','bin','obj','vendor','packages','release','dist','build','coverage','artifacts','verification-evidence','testresults','instance']);
 const walk=(dir:string,depth:number)=>{if(depth>8||directories++>500){truncated=true;return;}let entries:fs.Dirent[];try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch{errors.push(path.relative(root,dir));return;}for(const item of entries){if(files.length>=600){truncated=true;break;}if(item.name.startsWith('.')&&item.name!=='.github')continue;if(skip.has(item.name.toLowerCase()))continue;const full=path.join(dir,item.name);if(item.isDirectory())walk(full,depth+1);else if(item.isFile()&&(/\.(?:[cm]?[jt]sx?|py|cs|fs|vb|csproj|fsproj|vbproj|slnx?|props|targets|json|ya?ml|toml|md|txt|ps1|sh|xml|config|html|css)$/i.test(item.name)||/^Dockerfile(?:\.|$)/i.test(item.name)))files.push(path.relative(root,full).replaceAll('\\','/'));}};
 walk(root,0);const docker=/docker|compose/i.test(task.prompt),wanted=new Set([...(task.changes??[]).map(change=>change.path),...(task.scope??[])]),references:{path:string;line:number;text:string}[]=[],sources:{path:string;sha256:string;excerpt:string;truncated:boolean}[]=[];let checked=0,excerptBytes=0;
 files.sort((a,b)=>Number(wanted.has(b))-Number(wanted.has(a))||a.localeCompare(b));
 for(const file of files){if(bytes>=2000000){truncated=true;break;}const full=path.join(root,file);let text:string;try{const stat=fs.statSync(full);if(stat.size>128000){truncated=true;continue;}text=fs.readFileSync(full,'utf8');bytes+=stat.size;checked++;}catch{errors.push(file);continue;}
  const matches=docker?text.split(/\r?\n/).flatMap((line,index)=>/docker|docker-compose|compose\.ya?ml/i.test(line)?[{path:file,line:index+1,text:redact(line).slice(0,300)}]:[]):[];references.push(...matches.slice(0,Math.max(0,30-references.length)));
  if(sources.length<10&&excerptBytes<18000&&(wanted.has(file)||/readme|start.local|docker|compose|\.csproj$|package\.json$/i.test(file)||matches.length)){
   const excerpt=redact(text).slice(0,Math.min(2500,18000-excerptBytes));excerptBytes+=excerpt.length;sources.push({path:file,sha256:createHash('sha256').update(text).digest('hex'),excerpt,truncated:excerpt.length<text.length});
  }
 }
 const presence=[...wanted].filter(file=>file!=='.'&&!file.endsWith('/')).slice(0,30).map(file=>{const full=path.resolve(root,file),relative=path.relative(root,full);return {path:file,exists:relative!== '..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative)&&fs.existsSync(full)};});
 return {at:new Date().toISOString(),reader:'native Node filesystem; no PowerShell',checkedFiles:checked,candidateFiles:files.length,truncated,readErrors:errors.slice(0,10),coverage:'Bounded source scan. Hidden/private/runtime/dependency/generated folders omitted. Excerpts and reference lists may be incomplete; inspect additional relevant files when needed.',presence,sources,...(docker?{dockerReferences:references}:{} )};
}
