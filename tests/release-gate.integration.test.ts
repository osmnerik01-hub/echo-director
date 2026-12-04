import {afterEach,describe,expect,it} from 'vitest';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {ReleaseGate,type ReleaseCommandRunner} from '../electron/release-gate';
import {userGit} from '../electron/repository-hub';

const roots:string[]=[];
afterEach(()=>{for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});

function gitSync(cwd:string,args:string[]){return execFileSync('git',args,{cwd,windowsHide:true,encoding:'utf8'});}

async function fixture(){
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'echo-release-integration-'));
 roots.push(base);
 const root=path.join(base,'project'),remote=path.join(base,'origin.git');
 fs.mkdirSync(root,{recursive:true});
 gitSync(root,['init','--initial-branch=main']);
 gitSync(root,['config','user.name','Release Gate Test']);
 gitSync(root,['config','user.email','release@test.invalid']);
 fs.writeFileSync(path.join(root,'README.md'),'# Fixture\n');
 gitSync(root,['add','README.md']);
 gitSync(root,['commit','--no-verify','-m','Initial fixture']);
 gitSync(base,['init','--bare','--initial-branch=main',remote]);
 await userGit(root,['remote','add','origin',remote]);
 fs.writeFileSync(path.join(root,'README.md'),'# Fixture with package change\n');
 const runner:ReleaseCommandRunner=async()=>({stdout:'',stderr:'',code:0});
 return {base,root,remote,runner,gate:new ReleaseGate(root,{runner,stateFile:path.join(root,'.git','gate.json')})};
}

describe('PAKET 8 · ReleaseGate entegrasyonu',()=>{
 it('doğrulanmış commit yerel depoda oluşur ve uzak depoya force olmadan gönderilir',async()=>{
  const f=await fixture();
  const verified=await f.gate.verify({packageId:'v0.7.0-package8',package:'v0.7.0 - Package 8 - Real application verification'});
  expect(verified.status).toBe('verified');
  expect(verified.verification?.candidates).toContain('README.md');
  const committed=await f.gate.commit({message:'v0.7.0 - Package 8 - Real application verification',files:['README.md']});
  expect(committed.status).toBe('committed');
  expect(committed.commit?.hash).toBe(gitSync(f.root,['rev-parse','HEAD']).trim());
  const pushed=await f.gate.push();
  expect(pushed.status).toBe('pushed');
  const remoteHead=gitSync(f.remote,['rev-parse','refs/heads/main']).trim();
  expect(remoteHead).toBe(committed.commit?.hash);
  expect(gitSync(f.root,['status','--porcelain']).trim()).toBe('');
 });

 it('CRLF satır sonları doğrulanmış commiti engellemez',async()=>{
   const f=await fixture();
   fs.writeFileSync(path.join(f.root,'README.md'),'# Fixture with CRLF\r\nsecond line\r\n');
   const verified=await f.gate.verify({packageId:'pkg-crlf',package:'crlf commit'});
   expect(verified.status).toBe('verified');
   const committed=await f.gate.commit({message:'crlf commit',files:['README.md']});
   expect(committed.status).toBe('committed');
   expect(committed.commit?.hash).toBe(gitSync(f.root,['rev-parse','HEAD']).trim());
  });

  it('push başarısızsa yerel commit korunur ve hata kaydedilir',async()=>{
  const f=await fixture();
  await f.gate.verify({packageId:'pkg-push-fail',package:'push failure'});
  const committed=await f.gate.commit({message:'push failure',files:['README.md']});
  await userGit(f.root,['remote','set-url','origin',path.join(f.base,'missing.git')]);
  await expect(f.gate.push()).rejects.toThrow();
  const state=f.gate.snapshot();
  expect(state.status).toBe('committed');
  expect(state.commit?.hash).toBe(committed.commit?.hash);
  expect(state.error).toBeTruthy();
  expect(gitSync(f.root,['rev-parse','HEAD']).trim()).toBe(committed.commit?.hash);
 });
});
