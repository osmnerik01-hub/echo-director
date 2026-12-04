import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach,expect,it} from 'vitest';
import {commitLocalGitBackup,localGitBackup,prepareLocalGitBackup,pushLocalGitBackup} from '../electron/local-git-backup';
import {userGit} from '../electron/repository-hub';

const fixtures:string[]=[];
afterEach(()=>{for(const root of fixtures.splice(0))fs.rmSync(root,{recursive:true,force:true});});
function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'director-git-backup-'));
 fixtures.push(root);
 const project=path.join(root,'source'),backups=path.join(root,'backups');
 fs.mkdirSync(project);
 return {project,backups};
}

it('backs up selected committed files and preserves a separate origin',async()=>{
 const {project,backups}=fixture();
 fs.writeFileSync(path.join(project,'.gitignore'),'.env\n');
 fs.writeFileSync(path.join(project,'.env'),'PRIVATE=fixture\n');
 fs.writeFileSync(path.join(project,'app.txt'),'version one');
 fs.writeFileSync(path.join(project,'draft.txt'),'uncommitted');
 await userGit(project,['init','--initial-branch=main']);
 await userGit(project,['remote','add','origin','https://github.com/example/fixture.git']);
 await userGit(project,['config','user.name','Fixture']);
 await userGit(project,['config','user.email','fixture@example.invalid']);
 await prepareLocalGitBackup(project,backups);
 await prepareLocalGitBackup(project,backups);
 const {backupPath,remote,git}=await localGitBackup(project,backups);
 expect(remote).toBe('backup');
 expect(git.files.map(file=>file.path)).not.toContain('.env');
 const hash=await commitLocalGitBackup(project,'Initial backup',['.gitignore','app.txt']);
 expect(await pushLocalGitBackup(project,backups)).toBe(hash);
 expect((await localGitBackup(project,backups)).backedUpCommit).toBe(hash);
 expect((await userGit(project,['remote','get-url','origin'])).stdout.trim()).toBe('https://github.com/example/fixture.git');
 expect((await userGit(backupPath!,['ls-tree','--name-only','main'])).stdout.trim().split(/\r?\n/)).toEqual(['.gitignore','app.txt']);
 expect((await userGit(backupPath!,['show','main:app.txt'])).stdout).toBe('version one');
});

it('reuses an existing local bare origin and protects the parent repository',async()=>{
 const {project,backups}=fixture();
 const target=path.join(backups,'existing.git');
 fs.mkdirSync(target,{recursive:true});
 await userGit(target,['init','--bare']);
 await userGit(project,['init','--initial-branch=main']);
 await userGit(project,['remote','add','origin',target]);
 await prepareLocalGitBackup(project,backups);
 expect(await localGitBackup(project,backups)).toMatchObject({remote:'origin',backupPath:target});
 const nested=path.join(project,'nested');
 fs.mkdirSync(nested);
 await expect(prepareLocalGitBackup(nested,backups)).rejects.toThrow('deponun kökünü seçin');
 expect(fs.existsSync(path.join(nested,'.git'))).toBe(false);
});
