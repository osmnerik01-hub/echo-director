import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {emptyGit,initializeRepository,inspectGit} from './git.js';
import {commitWorktreeFiles,userGit} from './repository-hub.js';
import {safePath} from './workspace.js';
import type {LocalGitBackup} from '../src/shared.js';

export const localBackupRoot='D:\\GitBackups';
const same=(left:string,right:string)=>path.relative(left,right)==='';
function within(parent:string,child:string){
 const relative=path.relative(parent,child);
 return Boolean(relative)&&!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep);
}
const gitOutput=async(cwd:string,args:string[])=>(await userGit(cwd,args)).stdout.trim();
async function backupRemote(project:string,root:string,name:string){
 try{
  const urls=(await gitOutput(project,['remote','get-url','--push','--all',name])).split(/\r?\n/);
  if(urls.length!==1||!path.isAbsolute(urls[0])||urls[0].startsWith('\\\\'))return;
  const target=fs.realpathSync(urls[0]);
  if(!within(root,target)||same(project,target)||within(project,target)||within(target,project))return;
  const gitDir=await gitOutput(target,['rev-parse','--absolute-git-dir']);
  if(same(target,gitDir)&&await gitOutput(target,['rev-parse','--is-bare-repository'])==='true')return {name,target};
 }catch{/* This remote does not point to an accessible local backup. */}
}
export async function localGitBackup(project:string,root=localBackupRoot):Promise<LocalGitBackup>{
 if(!project||!fs.existsSync(project))return {project,git:emptyGit('Önce bir proje seçin.')};
 const git=await inspectGit(project);
 if(!git.exactRoot||!fs.existsSync(root))return {project,git};
 const real=fs.realpathSync(root);
 if(!same(root,real))return {project,git};
 const source=fs.realpathSync(project);
 for(const name of ['backup','director-backup','origin']){
  const remote=await backupRemote(source,real,name);
  if(!remote)continue;
  let backedUpCommit:string|undefined;
  if(git.branch){try{backedUpCommit=await gitOutput(remote.target,['rev-parse','--verify','refs/heads/'+git.branch]);}catch{}}
  return {project,git,backupPath:remote.target,remote:name,backedUpCommit};
 }
 return {project,git};
}
export async function prepareLocalGitBackup(project:string,root=localBackupRoot){
 const source=fs.realpathSync(project),targetRoot=path.resolve(root);
 if(same(source,targetRoot)||within(source,targetRoot)||within(targetRoot,source))throw Error('Yedek klasörü proje klasörünün dışında olmalı.');
 fs.mkdirSync(targetRoot,{recursive:true});
 if(!same(targetRoot,fs.realpathSync(targetRoot)))throw Error('Yedek kökü başka bir konuma yönlendirilmiş.');
 const status=await localGitBackup(source,targetRoot);
 if(status.backupPath)return;
 if(status.git.repository&&!status.git.exactRoot)throw Error('Seçili klasör üst dizindeki Git deposuna ait. Yedeklemek için deponun kökünü seçin.');
 if(!status.git.exactRoot)await initializeRepository(source);
 const remotes=(await gitOutput(source,['remote'])).split(/\r?\n/);
 const remote=['backup','director-backup'].find(name=>!remotes.includes(name));
 if(!remote)throw Error('backup ve director-backup adları mevcut Git bağlantılarında kullanılıyor.');
 const slug=(path.basename(source).replace(/[^\p{L}\p{N}._-]/gu,'-').replace(/^[.]+|[.]+$/g,'').slice(0,70)||'proje');
 const hash=createHash('sha256').update(source.toLowerCase()).digest('hex').slice(0,10);
 const original=path.join(targetRoot,slug+'.git');
 const target=fs.existsSync(original)?path.join(targetRoot,slug+'-'+hash+'.git'):original;
 fs.mkdirSync(target);
 await userGit(target,['-c','init.templateDir=','init','--bare','--initial-branch='+ (status.git.branch??'main')]);
 await userGit(source,['remote','add',remote,target]);
}
export async function commitLocalGitBackup(project:string,message:string,files:string[]){
 const info=await inspectGit(project);
 if(!info.exactRoot||info.conflicted||!info.branch)throw Error('Commit için proje deposunda bir dal seçin ve çakışmaları çözün.');
 const selected=[...new Set(files)];
 for(const file of selected){
  safePath(project,file);
  if(!info.files.some(item=>item.path===file))throw Error('Dosya artık değişiklik listesinde değil: '+file);
 }
 return commitWorktreeFiles(project,message,selected);
}
export async function pushLocalGitBackup(project:string,root=localBackupRoot){
 const {git,backupPath}=await localGitBackup(project,root);
 if(!backupPath||!git.head||!git.branch)throw Error('Önce yerel yedeği hazırlayın ve bir dalda commit oluşturun.');
 if(!same(backupPath,await gitOutput(project,['ls-remote','--get-url',backupPath])))throw Error('Git ayarları yedek adresini başka bir konuma yönlendiriyor.');
 const ref='refs/heads/'+git.branch;
 await userGit(project,['-c','protocol.allow=never','-c','protocol.file.allow=always','-c','core.hooksPath=','-c','push.followTags=false','push','--recurse-submodules=no','--',backupPath,git.head+':'+ref]);
 if(await gitOutput(backupPath,['rev-parse','--verify',ref])!==git.head)throw Error('Yedek dalındaki commit doğrulanamadı.');
 return git.head;
}
