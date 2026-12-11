import { assertPublicContent,sanitizePublication } from './publication-privacy.js';
import { buildPrivacyContext,type PrivacyContext } from './privacy-context.js';
import fs from 'node:fs';
import path from 'node:path';
import { execFile,spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { emptyGit,parsePorcelain } from './git.js';
import { safePath,inside } from './workspace.js';
import { redact } from './store.js';
import type { GitInfo } from '../src/shared.js';
const exec=promisify(execFile);
export async function userGit(cwd:string,args:string[]){const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('GIT_'))delete env[key];try{return await exec('git',['-c','core.fsmonitor=false',...args],{cwd,windowsHide:true,timeout:120000,maxBuffer:12*1024*1024,env:{...env,GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}});}catch(error){const e=error as any;throw Error(redact(String(e.stderr||e.message)).replace(/https:\/\/[^\s/@]+:[^\s/@]+@/g,'https://[REDACTED]@'));}}
const cleanRemote=(value:string)=>value.replace(/https:\/\/[^\s/@]+:[^\s/@]+@/g,'https://[REDACTED]@');
// GitHub kimligini isletim sisteminin Git kimlik yoneticisinden okur; token diske yazilmaz.
export async function githubCredentialToken():Promise<string|null>{
 const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('GIT_'))delete env[key];
 return await new Promise<string|null>(resolve=>{
  let timer:ReturnType<typeof setTimeout>|undefined,done=false,output='';
  const finish=(value:string|null)=>{if(done)return;done=true;if(timer)clearTimeout(timer);resolve(value);};
  let child:ReturnType<typeof spawn>;
  try{child=spawn('git',['-c','core.fsmonitor=false','credential','fill'],{windowsHide:true,env:{...env,GIT_TERMINAL_PROMPT:'0'}});}catch{return finish(null);}
  timer=setTimeout(()=>{try{child.kill();}catch{}finish(null);},8000);
  child.on('error',()=>finish(null));
  child.stdout?.on('data',chunk=>{output+=chunk;});
  child.on('close',()=>{const match=/^password=(.+)$/m.exec(output);finish(match?.[1]?.trim()||null);});
  child.stdin?.end('protocol=https\nhost=github.com\n\n');
 });
}
export function managedLocation(project:string,hubRoot:string){const slug=path.basename(project).replace(/[^\p{L}\p{N}._-]/gu,'-').slice(0,80)||'project';return path.join(hubRoot,slug);}
export async function inspectUserRepository(project:string,hubRoot='PRIVATE_LOCAL_PATH'):Promise<GitInfo>{
 if(!project||!fs.existsSync(project))return emptyGit('Önce bir proje seçin.');
 try{const root=(await userGit(project,['rev-parse','--show-toplevel'])).stdout.trim(),gitDir=(await userGit(project,['rev-parse','--absolute-git-dir'])).stdout.trim(),prefix=(await userGit(project,['rev-parse','--show-prefix'])).stdout.trim();
 let commonDir=gitDir;try{commonDir=(await userGit(project,['rev-parse','--path-format=absolute','--git-common-dir'])).stdout.trim();}catch{}
 const raw=(await userGit(project,['status','--porcelain=v1','-z','--untracked-files=all','--','.'])).stdout;
 const files=parsePorcelain(raw).map(file=>({...file,path:prefix&&file.path.startsWith(prefix)?file.path.slice(prefix.length):file.path}));
 let head:string|undefined,branch:string|undefined,remote:string|undefined,upstream:string|undefined,ahead=0,behind=0;
 try{head=(await userGit(project,['rev-parse','--verify','HEAD'])).stdout.trim();}catch{}try{branch=(await userGit(project,['symbolic-ref','--short','HEAD'])).stdout.trim();}catch{}
 try{remote=cleanRemote((await userGit(project,['remote','get-url','origin'])).stdout.trim());}catch{}try{upstream=(await userGit(project,['rev-parse','--abbrev-ref','--symbolic-full-name','@{upstream}'])).stdout.trim();const counts=(await userGit(project,['rev-list','--left-right','--count','HEAD...@{upstream}'])).stdout.trim().split(/\s+/).map(Number);[ahead,behind]=counts;}catch{}
 const exactRoot=path.resolve(root).toLowerCase()===path.resolve(project).toLowerCase(),tracked=(await userGit(project,['ls-files','-z','--','.'])).stdout.split('\0').filter(Boolean).length;
 return {repository:true,root,gitDir,commonDir,managedPath:managedLocation(project,hubRoot),exactRoot,head,branch,remote,upstream,ahead,behind,tracked,staged:files.filter(f=>f.status[0]!==' '&&f.status[0]!=='?').length,modified:files.filter(f=>f.status[1]!==' '&&f.status[1]!=='?').length,untracked:files.filter(f=>f.status==='??').length,conflicted:files.filter(f=>/U|AA|DD/.test(f.status)).length,files:files.slice(0,500),message:!exactRoot?'Üst klasörün deposu bulundu; proje için bağımsız Git bağlantısı kurulacak.':!head?'Git hazır. Yeni dosyalar ilk commit ile izlenmeye başlayacak.':files.length?'Değişiklikler SourceTree ile ortak çalışma klasöründe.':'Çalışma klasörü temiz.'};
 }catch(error){return {...emptyGit('Git deposu henüz bağlanmadı.'),managedPath:managedLocation(project,hubRoot),error:String(error)};}
}
export async function ensureManagedRepository(source:string,hubRoot='PRIVATE_LOCAL_PATH',chosen?:string){
 const real=fs.realpathSync(source),hub=path.resolve(hubRoot),repository=chosen?path.resolve(chosen):managedLocation(real,hub);if(repository.toLowerCase()===hub.toLowerCase()||!inside(hub,repository))throw Error('Yayın deposu PRIVATE_LOCAL_PATH altında bir proje klasörü olmalı.');
 fs.mkdirSync(repository,{recursive:true});if(!inside(fs.realpathSync(hub),fs.realpathSync(repository)))throw Error('Yayın deposu merkez klasörü dışında.');
 let info=await inspectUserRepository(repository,hub);if(!info.exactRoot){if(fs.existsSync(path.join(repository,'.git')))throw Error('Mevcut Git girdisi korunuyor.');await userGit(repository,['-c','init.templateDir=','init','--initial-branch=main']);info=await inspectUserRepository(repository,hub);}
 // Source is private and deliberately remains outside this repository: no .git file, worktree or automatic copy.
 return {...info,sourcePath:real,repositoryPath:repository,managedPath:repository};
}
export async function setGitHubRemote(project:string,url:string){if(!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?\/?$/.test(url)&&!/^git@github\.com:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/.test(url))throw Error('https://github.com/kullanıcı/depo.git veya git@github.com:kullanıcı/depo.git biçiminde bir adres girin.');const info=await inspectUserRepository(project);if(!info.exactRoot)throw Error('Önce Git bağlantısını hazırlayın.');await userGit(project,['remote',info.remote?'set-url':'add','origin',url]);}
export async function commitSelected(project:string,message:string,files:string[],publicOwner?:string,privacy?:PrivacyContext){
 if(!message.trim()||message.length>2000||!files.length||files.length>500)throw Error('Commit mesajı ve en az bir dosya seçin.');const info=await inspectUserRepository(project);if(!info.exactRoot||info.conflicted)throw Error('Git deposu hazır değil veya çözülmemiş çakışmalar var.');
 const context=privacy??buildPrivacyContext({projectRoot:project,publicIdentifiers:publicOwner?[publicOwner]:[]});
 if(sanitizePublication('message.txt',message,context).text!==message)throw Error('Commit mesajında kişisel bilgi veya anahtar belirtisi var.');
 const selected=[...new Set(files)];for(const file of selected){safePath(project,file);if(!info.files.some(f=>f.path===file))throw Error('Dosya artık değişiklik listesinde değil: '+file);if(fs.existsSync(safePath(project,file)))assertPublicContent(file,fs.readFileSync(safePath(project,file)),context);}
 return commitWorktreeFiles(project,message,selected,publicOwner);
}
export async function commitWorktreeFiles(project:string,message:string,files:string[],publicOwner?:string){
 const selected=[...files];
 // Include both paths of selected renames; leave unrelated staged user work alone.
 const raw=(await userGit(project,['status','--porcelain=v1','-z','--untracked-files=all'])).stdout.split('\0');for(let i=0;i<raw.length;i++){const line=raw[i];if(/[RC]/.test(line.slice(0,2))){const old=raw[++i];if(selected.includes(line.slice(3))&&old){safePath(project,old);selected.push(old);}}}
 await userGit(project,['--literal-pathspecs','add','-A','--',...selected]);await userGit(project,[...(publicOwner?['-c','user.name='+publicOwner,'-c','user.email='+publicOwner+'@users.noreply.github.com']:[]),'--literal-pathspecs','commit','--only','-m',message.trim(),'--',...selected]);return (await userGit(project,['rev-parse','HEAD'])).stdout.trim();
}
export async function pushCurrentBranch(project:string,privacy?:PrivacyContext){const info=await inspectUserRepository(project);if(!info.exactRoot||!info.head||!info.branch||!info.remote)throw Error('Önce bir commit ve origin uzak depo adresi gerekir.');const context=privacy??buildPrivacyContext({projectRoot:project});const commits=(await userGit(project,['rev-list','--max-count=101','HEAD','--not','--remotes=origin'])).stdout.trim().split(/\s+/).filter(Boolean);if(commits.length>100)throw Error('100’den fazla gönderilmemiş commit var; geçmiş ayrı gizlilik incelemesi gerektiriyor.');for(const commit of commits){const email=(await userGit(project,['show','-s','--format=%ae',commit])).stdout.trim();if(sanitizePublication('author.txt',email,context).text!==email)throw Error('Gönderilecek geçmişte kişisel yazar e-postası var. GitHub gizli e-posta kimliğiyle commit gerekir.');const message=(await userGit(project,['show','-s','--format=%B',commit])).stdout;if(sanitizePublication('message.txt',message,context).text!==message)throw Error('Gönderilecek commit mesajında kişisel bilgi belirtisi var.');const files=(await userGit(project,['diff-tree','--no-commit-id','--name-only','-r','-z','--root',commit])).stdout.split('\0').filter(Boolean);for(const file of files){let content:string;try{content=(await userGit(project,['show',commit+':'+file])).stdout;}catch{continue;}assertPublicContent(file,content,context);}}await userGit(project,['push','--set-upstream','origin',info.branch]);}

export async function linkExistingRepository(source:string,repository:string,hubRoot='PRIVATE_LOCAL_PATH'){
 const real=fs.realpathSync(repository),hub=fs.realpathSync(hubRoot);if(!inside(hub,real))throw Error('Mevcut yayın deposu PRIVATE_LOCAL_PATH altında olmalı.');const info=await inspectUserRepository(real,hub);if(!info.exactRoot)throw Error('Seçilen klasör bir Git deposu değil.');return {...info,sourcePath:fs.realpathSync(source),repositoryPath:real,managedPath:real};
}
