import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import type {LaunchProfile,LaunchService} from '../src/shared.js';

const projectFile=/\.(?:csproj|fsproj|vbproj)$/i;
const ignored=new Set(['node_modules','bin','obj','packages','testresults','release','publish','dist','build','artifacts','coverage','vendor','venv']);
const read=(file:string)=>{try{if(fs.statSync(file).size>256000)return '';return fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');}catch{return '';}};
const key=(value:string)=>createHash('sha256').update(value).digest('hex').slice(0,16);
/** Solutions explicitly list deeply nested projects; bounded scanning also supports folders without a solution. */
export function dotnetProjectFiles(root:string){
 const files=new Set<string>();let visited=0;
 const add=(file:string)=>{const full=path.resolve(root,file.replaceAll('\\','/')),relative=path.relative(root,full);if(relative.startsWith('..')||path.isAbsolute(relative)||!projectFile.test(relative))return;try{const real=path.relative(fs.realpathSync(root),fs.realpathSync(full));if(real.startsWith('..')||path.isAbsolute(real))return;files.add(real.replaceAll('\\','/'));}catch{}};
 const walk=(dir:string,depth:number)=>{if(visited++>=1500||depth>6)return;let entries:fs.Dirent[];try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch{return;}for(const entry of entries){const full=path.join(dir,entry.name);if(entry.isDirectory()&&!entry.name.startsWith('.')&&!ignored.has(entry.name.toLowerCase()))walk(full,depth+1);else if(entry.isFile()){if(projectFile.test(entry.name))add(path.relative(root,full));else if(/\.slnx?$/i.test(entry.name)){const text=read(full);for(const match of text.matchAll(/"([^"\r\n]+\.(?:csproj|fsproj|vbproj))"/gi))add(path.relative(root,path.resolve(dir,match[1].replaceAll('\\','/'))));}}}};
 walk(root,0);return [...files].sort();
}
function healthPath(root:string,file:string,program:string){
 const dir=path.dirname(path.join(root,file)),texts=[program];
 for(const match of read(path.join(root,file)).matchAll(/ProjectReference\s+Include\s*=\s*"([^"]+)"/gi)){
  const reference=path.resolve(dir,match[1].replaceAll('\\','/'));if(path.relative(root,reference).startsWith('..'))continue;
  try{for(const name of fs.readdirSync(path.dirname(reference)).filter(name=>name.endsWith('.cs')).slice(0,16))texts.push(read(path.join(path.dirname(reference),name)));}catch{}
 }
 const text=texts.join('\n');return /MapHealthChecks\s*\(\s*"\/health\/live"/.test(text)?'/health/live':/MapHealthChecks\s*\(\s*"\/health"/.test(text)?'/health':undefined;
}
export function dotnetLaunchProfiles(root:string):LaunchProfile[]{
 const profiles:LaunchProfile[]=[];
 for(const file of dotnetProjectFiles(root)){
  const xml=read(path.join(root,file));if(/<OutputType>\s*Library\s*<|<IsTestProject>\s*true\s*<|Microsoft\.NET\.Test\.Sdk/i.test(xml))continue;
  const isWeb=/Microsoft\.NET\.Sdk\.Web\b/.test(xml)||/<OutputType>\s*Exe\s*</i.test(xml)&&/Microsoft\.AspNetCore\.App/.test(xml)&&/WebApplication|WebHost/.test(read(path.join(root,path.dirname(file),'Program.cs'))),desktop=/<(?:UseWPF|UseWindowsForms)>\s*true\s*<|<OutputType>\s*WinExe\s*</i.test(xml),consoleApp=/<OutputType>\s*Exe\s*</i.test(xml);if(!isWeb&&!desktop&&!consoleApp)continue;
  const dir=path.posix.dirname(file),name=path.posix.basename(file).replace(projectFile,''),kind=isWeb?'web':desktop?'desktop':'terminal',health=isWeb?healthPath(root,file,read(path.join(root,dir,'Program.cs'))):undefined;
  // Keep launch-profile environment variables while letting Director own the listening port and browser.
  let environment:Record<string,string>={};try{const launch=JSON.parse(read(path.join(root,dir,'Properties/launchSettings.json')));const selected=Object.values(launch.profiles??{}).find((value:any)=>value.commandName==='Project') as any;for(const [key,value] of Object.entries(selected?.environmentVariables??{}))if(typeof value==='string')environment[key]=value;}catch{}
  const service:LaunchService={id:'net-'+key(file),name,cwd:dir,kind,argv:['dotnet','run','--project',path.posix.basename(file),'--no-launch-profile',...(isWeb?['--','--urls','http://127.0.0.1:{port}']:[])],...(isWeb?{url:'http://127.0.0.1:{port}',...(health?{healthUrl:'http://127.0.0.1:{port}'+health}:{}),env:{ASPNETCORE_ENVIRONMENT:'Development',...environment,ASPNETCORE_URLS:'http://127.0.0.1:{port}',DOTNET_NOLOGO:'1'}}:{env:environment})};
  profiles.push({id:'detected-dotnet-'+key(file),name:'.NET · '+name,kind,description:file+' · Proje klasöründe çalışır; test ve kütüphane projeleri çalıştırma listesine alınmaz.',services:[service],source:'detected'});
 }
 // Use a project's own orchestration when one exists; never start it during discovery.
 const script='scripts/start-local.ps1',text=read(path.join(root,script));if(text&&profiles.length){const urls=[...text.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1):\d+(?:\/[a-zA-Z0-9/_-]*)?/g)].map(match=>match[0]),url=urls.at(-1);profiles.unshift({id:'detected-dotnet-local-script',name:'.NET · Projenin başlangıç betiği',kind:url?'web':'terminal',description:script+' · Projenin kendi kurulum ve servis sırası kullanılır; gerekli ortam değişkenlerini betik denetler.',source:'detected',services:[{id:'dotnet-script',name:'Yerel başlangıç',cwd:'.',kind:url?'web':'terminal',argv:[process.platform==='win32'?'powershell.exe':'pwsh','-NoProfile','-NonInteractive',...(process.platform==='win32'?['-ExecutionPolicy','Bypass']:[]),'-File',script],...(url?{url}:{})}]});}

 return profiles;
}
