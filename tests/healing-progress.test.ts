import {it,expect,afterEach,vi} from 'vitest';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {HealingProgressLog,readHealingProgress,finishHealingProgress} from '../electron/healing-progress';
import {writeHealingJson} from '../electron/healing-io';
import type {HealingProgress} from '../src/shared';
const roots:string[]=[];const temp=()=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'ed-progress-'));roots.push(root);return root;};
afterEach(()=>{vi.restoreAllMocks();for(const root of roots.splice(0))fs.rmSync(root,{recursive:true,force:true});});
const initial=():HealingProgress=>({id:'fixture',phase:'analyzing',summary:'Analyzing',startedAt:new Date().toISOString(),updatedAt:new Date().toISOString(),events:[],checks:[],files:[],logs:[]});
it('keeps live logs, changed files and real check failures across restarts',()=>{
 const root=temp(),progress=new HealingProgressLog(root,initial());progress.output('compiler failure\n');progress.files(['electron/adapter.ts']);progress.check('Tests','failed','Exit 1');progress.phase('failed','Tests did not pass');progress.close();
 expect(readHealingProgress(root)).toMatchObject({phase:'failed',files:['electron/adapter.ts'],checks:[{name:'Tests',status:'failed'}],logs:['compiler failure']});
 finishHealingProgress(root,'completed','unrelated installation');expect(readHealingProgress(root)?.phase).toBe('failed');
});
it('marks a validated candidate complete only after activation succeeds',()=>{
 const root=temp(),progress=new HealingProgressLog(root,initial());progress.phase('activating','Ready');progress.close();finishHealingProgress(root,'completed','Renderer ready');expect(readHealingProgress(root)?.phase).toBe('completed');
});
it('recovers the actual legacy failed test instead of displaying queued forever',()=>{
 const root=temp(),stage=path.join(root,'.self-heal/stages/candidate');fs.mkdirSync(stage,{recursive:true});writeHealingJson(path.join(root,'.self-heal/request.json'),{id:'legacy',at:'2020-01-01T00:00:00Z',capabilityKey:'gap'});fs.writeFileSync(path.join(stage,'repair-output.log'),'old output');for(let i=0;i<3;i++)fs.writeFileSync(path.join(stage,`validation-${i}.log`),'');fs.writeFileSync(path.join(stage,'validation-3.log'),'Filename too long\nTest Files 3 failed | 29 passed\n');
 const result=readHealingProgress(root)!;expect(result.phase).toBe('failed');expect(result.legacy).toBe(true);expect(result.checks.map(c=>c.status)).toEqual(['passed','passed','passed','failed']);expect(result.logs.join('\n')).toContain('Filename too long');
});
it('never turns a locked progress file into a repair crash',()=>{
 const root=temp(),progress=new HealingProgressLog(root,initial());vi.spyOn(fs,'renameSync').mockImplementation(()=>{throw Object.assign(Error('busy'),{code:'EPERM'});});expect(()=>progress.phase('validating','Tests')).not.toThrow();expect(()=>progress.close()).not.toThrow();
});
it('bounds streamed output and tolerates malformed progress metadata',()=>{
 const root=temp(),progress=new HealingProgressLog(root,initial());progress.output(Array.from({length:1000},(_,i)=>'line '+i).join('\n'));progress.close();expect(readHealingProgress(root)?.logs).toHaveLength(60);writeHealingJson(path.join(root,'.self-heal/progress.json'),{phase:'failed'});expect(readHealingProgress(root)).toBeUndefined();
});
