import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { GitInfo } from '../src/shared.js';
const exec = promisify(execFile);
export async function git(cwd: string, args: string[]) {
 const env = {...process.env}; for(const key of Object.keys(env)) if(key.startsWith('GIT_')) delete env[key];
 return exec('git',['-c','core.fsmonitor=false','-c','core.hooksPath=','-c','commit.gpgsign=false',...args],{cwd,windowsHide:true,timeout:20000,maxBuffer:8*1024*1024,env:{...env,GIT_OPTIONAL_LOCKS:'0',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(cwd,'.echo-no-global-config'),GIT_CONFIG_COUNT:'0'}});
}
export function emptyGit(message='Kontrol edilmedi'): GitInfo { return {repository:false,exactRoot:false,tracked:0,staged:0,modified:0,untracked:0,conflicted:0,files:[],message}; }
export function parsePorcelain(text: string) {
 const tokens=text.split('\0'), files:GitInfo['files']=[];
 for(let i=0;i<tokens.length;i++){const line=tokens[i];if(line.length<4)continue;const status=line.slice(0,2);files.push({status,path:line.slice(3)});if(/[RC]/.test(status))i++;}
 return files;
}
export async function inspectGit(directory: string): Promise<GitInfo> {
 try {
  const root=(await git(directory,['rev-parse','--show-toplevel'])).stdout.trim();
  const prefix=(await git(directory,['rev-parse','--show-prefix'])).stdout.trim();
  const status=await git(directory,['status','--porcelain=v1','-z','--untracked-files=all','--','.']);
  const files=parsePorcelain(status.stdout).map(f=>({...f,path:prefix&&f.path.startsWith(prefix)?f.path.slice(prefix.length):f.path}));
  const tracked=(await git(directory,['ls-files','-z','--','.'])).stdout.split('\0').filter(Boolean).length;
  let head:string|undefined;try{head=(await git(directory,['rev-parse','--verify','HEAD'])).stdout.trim();}catch{}
  let branch:string|undefined;try{branch=(await git(directory,['symbolic-ref','--short','HEAD'])).stdout.trim();}catch{}
  const exactRoot=path.resolve(root).toLowerCase()===path.resolve(directory).toLowerCase();
  return {repository:true,root,exactRoot,head,branch,tracked,staged:files.filter(f=>f.status[0]!==' '&&f.status[0]!=='?').length,modified:files.filter(f=>f.status[1]!==' '&&f.status[1]!=='?').length,untracked:files.filter(f=>f.status==='??').length,conflicted:files.filter(f=>/U|AA|DD/.test(f.status)).length,files:files.slice(0,500),message:!exactRoot?'Proje üst klasörün deposunda. Bağımsız proje deposu bulunmuyor.':!head?'Depo var; ilk commit henüz yok.':files.length?'Mevcut değişiklikler var; korunacak.':'Çalışma ağacı temiz.'};
 }catch(error){return {...emptyGit('Git deposu bulunamadı veya okunamadı.'),error:String(error)};}
}
export async function initializeRepository(directory: string) {
 const info=await inspectGit(directory); if(info.exactRoot) throw Error('Projenin zaten kendi Git deposu var.');
 if(fs.existsSync(path.join(directory,'.git')))throw Error('Mevcut .git girdisi korunuyor.');
 await git(directory,['-c','init.templateDir=','init','--initial-branch=main',directory]); return inspectGit(directory);
}
export async function checkpoint(directory:string) {
 await git(directory,['-c','init.templateDir=','init','--initial-branch=checkpoint']);
 await git(directory,['add','--force','--all','--','.']);
 await git(directory,['-c','user.name=ECHO DIRECTOR','-c','user.email=local@echo.director','commit','--no-verify','--allow-empty','-m','ECHO DIRECTOR protected checkpoint']);
 return (await git(directory,['rev-parse','HEAD'])).stdout.trim();
}
