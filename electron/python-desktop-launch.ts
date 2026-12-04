import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import type {LaunchProfile} from '../src/shared.js';

// Ignore comments and string contents so documentation is not entry-point evidence.
function executableText(source:string){
 return source.replace(/"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'|#[^\r\n]*/g,token=>
  /^(?:"__main__"|'__main__')$/.test(token)?token:token.replace(/[^\r\n]/g,' '));
}

/** Read-only discovery of explicitly executable Tkinter scripts, regardless of filename. */
export function pythonDesktopLaunchProfiles(directory:string,python:string):LaunchProfile[]{
 const profiles:LaunchProfile[]=[];
 const files=fs.readdirSync(directory,{withFileTypes:true}).filter(entry=>entry.isFile()&&entry.name.endsWith('.py')).sort((a,b)=>a.name.localeCompare(b.name));
 for(const file of files.slice(0,80)){
  if(/[\x00-\x1f]/.test(file.name)||file.name.length>150)continue;
  const target=path.join(directory,file.name);
  if(fs.lstatSync(target).size>128000)continue;
  const text=executableText(fs.readFileSync(target,'utf8'));
  if(!/^\s*(?:from\s+tkinter(?:\.[\w.]+)?\s+import\b|import\s+tkinter\b)/m.test(text))continue;
  if(!/^if\s+(?:__name__\s*==\s*(['"])__main__\1|(['"])__main__\2\s*==\s*__name__)\s*:/m.test(text))continue;
  const id=createHash('sha256').update(file.name).digest('hex').slice(0,16);
  profiles.push({id:'detected-python-tkinter-'+id,name:'Python · '+file.name,kind:'desktop',source:'detected',
   description:'Tkinter import and __main__ guard detected in source. Runtime availability has not been checked.',
   services:[{id:'app',name:file.name,cwd:'.',kind:'desktop',argv:[python,'./'+file.name],debug:'python',env:{PYTHONUNBUFFERED:'1',PYTHONIOENCODING:'utf-8'}}]});
 }
 return profiles;
}
