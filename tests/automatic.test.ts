import {it,expect,vi,afterEach} from 'vitest';import fs from 'node:fs';import path from 'node:path';import {randomUUID} from 'node:crypto';
import {Store} from '../electron/store';import {ProjectOne} from '../electron/project-one';import {settleStage,repairScope} from '../electron/automatic';import type {AutomaticRun,Task} from '../src/shared';
const cleanups:(()=>void)[]=[];afterEach(()=>{for(const clean of cleanups.splice(0))clean();vi.useRealTimers();});
function setup(){vi.useFakeTimers();const root=path.resolve('.echo-director','automatic-tests',randomUUID()),project=path.join(root,'project');fs.mkdirSync(path.join(project,'src'),{recursive:true});fs.writeFileSync(path.join(project,'src/a.js'),'source');const store=new Store(path.join(root,'state'));store.state.settings.projectPath=project;store.state.settings.developmentMode='guided';store.state.settings.maxAutoFixes=3;const manager=new ProjectOne(store,()=>{},root);manager.project.exists=true;manager.connection.limit='available';vi.spyOn(manager as any,'ready').mockResolvedValue(undefined);vi.spyOn(manager,'verifyIsolation').mockResolvedValue(true);
 const stages=[{title:'First feature',goal:'Deliver the first feature',scope:['src/'],criteria:['First feature works']},{title:'Second feature',goal:'Deliver a different feature',scope:['src/'],criteria:['Second feature works']}];
 const analyze=vi.spyOn(manager as any,'analyzeAutomatic').mockImplementation(async(title:unknown)=>String(title).includes('yol haritası')?{summary:'Two distinct features',stages}:{reached:true,summary:'Goal verified',evidence:['src/a.js and actual verified reports']});
 const plan=vi.spyOn(manager as any,'runDirector').mockImplementation(async()=>{const run=store.state.automatic!,stage=run.stages[run.current];return {stage:stage.title,summary:'Implement this stage',task:{title:stage.title,instruction:stage.goal,scope:stage.scope,criteria:stage.criteria},risks:[],nextTask:'Next distinct stage',observations:[]};});
 const execute=vi.spyOn(manager,'continueFlow').mockImplementation(async()=>{const task=store.get(store.state.workflow!.taskId!);expect(task.maxFixes).toBeLessThanOrEqual(1);task.status='Completed';task.applied=true;task.directorAssessment={decision:'ACCEPT',summary:'Verified',reasons:[],criteria:task.criteria!.map(criterion=>({criterion,passed:true,evidence:'Actual checks'})),repairInstruction:'',nextTask:'Next'};});
 const tick=async()=>{const instance=manager as any;if(instance.autoTimer)clearTimeout(instance.autoTimer);instance.autoTimer=undefined;await instance.driveAutomatic();};cleanups.push(()=>manager.close());return {root,project,store,manager,analyze,plan,execute,tick};}
it('analyzes once, awaits roadmap approval, advances distinct stages, then checks the goal',async()=>{const f=setup();await f.manager.prepareAutomatic('Complete two distinct project features');expect(f.store.state.automatic?.phase).toBe('awaiting');expect(f.execute).not.toHaveBeenCalled();await f.manager.startAutomatic();await f.tick();await f.tick();await f.tick();expect(f.execute).toHaveBeenCalledTimes(2);expect(f.store.state.automatic?.current).toBe(2);expect(f.store.state.automatic?.phase).toBe('completed');expect(f.analyze).toHaveBeenCalledTimes(2);expect(f.plan).not.toHaveBeenCalled();});
it('continues the same automatic task with its attachments after an OpenCode quota failure',async()=>{
 const f=setup();
 const file={id:randomUUID(),name:'reference.png',path:path.join(f.root,'reference.png'),image:true};
 f.manager.setOpenCodeModel('opencode/big-pickle');
 f.execute.mockImplementationOnce(async()=>{
  const task=f.store.get(f.store.state.workflow!.taskId!);
  f.store.update(task.id,'Waiting for Credits','Generate content input tokens per minute limit exceeded on Free Tier.');
 });
 await f.manager.prepareAutomatic('Update the header and verify navigation','focused',[file]);
 await f.manager.startAutomatic();
 await f.tick();
 await f.tick();
 const run=f.store.state.automatic!,taskId=run.stages[0].taskId!;
 expect(run.phase).toBe('credits');
 await f.manager.retryDevelopmentQuota('opencode/minimax-m3.1-flash-free',async()=>true);
 await f.tick();
 expect(run.stages[0].taskId).toBe(taskId);
 expect(f.store.get(taskId).attachments).toEqual([file]);
 expect(f.store.state.settings.openCodeModel).toBe('opencode/minimax-m3.1-flash-free');
 expect(f.execute).toHaveBeenCalledTimes(2);
 expect(f.analyze).not.toHaveBeenCalled();
});
it('makes a provider-auth blocked stage retryable after switching to an OpenCode model',async()=>{
 const f=setup();
 f.execute.mockImplementationOnce(async()=>{
  const task=f.store.get(f.store.state.workflow!.taskId!);
  task.status='Failed';
  task.error='OpenCode turu tamamlanamadı. {"type":"provider.auth","status":403,"message":"Key limit exceeded (total limit)."}';
 });
 await f.manager.prepareAutomatic('Complete two distinct project features');
 await f.manager.startAutomatic();
 await f.tick();await f.tick();
 const run=f.store.state.automatic!,first=run.stages[0].taskId!;
 expect(run.phase).toBe('blocked');
 expect(first).toBeTruthy();
 f.manager.setOpenCodeModel('opencode/big-pickle');
 expect(run.phase).toBe('paused');
 expect(run.stages[0].taskId).toBeUndefined();
 expect(run.stages[0].status).toBe('pending');
 expect(run.summary).toContain('yeniden denenmeye hazır');
 await f.manager.startAutomatic();
 await f.tick();
 expect(f.execute).toHaveBeenCalledTimes(2);
 expect(f.store.get(first).status).toBe('Failed');
 expect(run.stages[0].taskId).not.toBe(first);
});
it('keeps a saved OpenRouter model and makes its blocked stage retryable on restart',async()=>{
 const f=setup();
 f.execute.mockImplementationOnce(async()=>{
  const task=f.store.get(f.store.state.workflow!.taskId!);
  task.status='Failed';
  task.error='OpenCode turu tamamlanamadı. {"type":"provider.auth","status":403,"message":"Key limit exceeded."}';
 });
 await f.manager.prepareAutomatic('Complete two distinct project features');
 await f.manager.startAutomatic();
 await f.tick();await f.tick();
 expect(f.store.state.automatic?.phase).toBe('blocked');
 f.store.state.settings.openCodeModel='openrouter/google/gemini-3.1-flash-lite';
 f.store.save();
 const reloaded=new Store(path.join(f.root,'state'));
 expect(reloaded.state.settings.openCodeModel).toBe('openrouter/google/gemini-3.1-flash-lite');
 const restarted=new ProjectOne(reloaded,()=>{},f.root);
 cleanups.push(()=>restarted.close());
 expect(reloaded.state.automatic?.phase).toBe('paused');
 expect(reloaded.state.automatic?.stages[0].taskId).toBeUndefined();
 expect(reloaded.state.automatic?.stages[0].status).toBe('pending');
 expect(reloaded.state.automatic?.summary).toContain('yeniden denenmeye hazır');
});
it('waits for new approval after two stages and refuses to start near the quota reserve',async()=>{
 const f=setup();
 await f.manager.prepareAutomatic('Complete three distinct project features');
 const run=f.store.state.automatic!;
 run.stages.push({...run.stages[1],id:randomUUID(),title:'Third feature'});
 await f.manager.startAutomatic();await f.tick();await f.tick();await f.tick();
 expect(run.phase).toBe('paused');expect(run.current).toBe(2);expect(f.execute).toHaveBeenCalledTimes(2);
 await f.manager.startAutomatic(false);
 expect(run.phase).toBe('paused');
 f.manager.connection.secondary=85;
 await expect(f.manager.startAutomatic()).rejects.toThrow('%85');
 expect(f.execute).toHaveBeenCalledTimes(2);
});
it('keeps a website stage blocked without a successful real browser check',async()=>{
 const f=setup();
 f.manager.verifyWebDelivery=vi.fn(async()=>{throw Error('Fixture HTTP 500');});
 await f.manager.prepareAutomatic('Baştan sona bir film sitesi oluştur');
 await f.manager.startAutomatic();await f.tick();
 const task=f.store.get(f.store.state.workflow!.taskId!);
 const result=await (f.manager as any).directorReview(task);
 expect(result).toMatchObject({decision:'BLOCKED',summary:expect.stringContaining('HTTP 500')});
 expect(f.plan).not.toHaveBeenCalled();
 expect(f.store.state.automatic!.deliveryVerified).not.toBe(true);
});
it('uses Director managed browser verification for a focused OpenCode homepage change',async()=>{
 const f=setup();
 f.manager.setOpenCodeModel('opencode/big-pickle');
 f.manager.verifyWebDelivery=vi.fn(async()=>{throw Error('Fixture managed launch failure');});
 await f.manager.prepareAutomatic('Web sitesinin ana sayfa yerleşimini referansa göre düzenle','focused');
 await f.manager.startAutomatic();await f.tick();
 const task=f.store.get(f.store.state.workflow!.taskId!);
 expect(f.store.state.automatic?.webDelivery).toBe(true);
 expect(await (f.manager as any).directorReview(task)).toMatchObject({decision:'BLOCKED',summary:expect.stringContaining('Fixture managed launch failure')});
 expect(f.manager.verifyWebDelivery).toHaveBeenCalledExactlyOnceWith(task);
 expect(f.analyze).not.toHaveBeenCalled();
});
it('resumes a saved visual redesign with browser verification and no new roadmap call',async()=>{
 const f=setup();
 await f.manager.prepareAutomatic('Sitenin görünümünü yeniden tasarla ve estetik hale getir');
 const run=f.store.state.automatic!;
 run.phase='paused';
 f.manager.verifyWebDelivery=vi.fn(async()=>{throw Error('Fixture browser unavailable');});
 await f.manager.startAutomatic();
 expect(run.webDelivery).toBe(true);
 await f.tick();
 const task=f.store.get(run.stages[0].taskId!);
 expect(task.prompt).toContain('Özgün bir kompozisyon');
 expect(await (f.manager as any).directorReview(task)).toMatchObject({decision:'BLOCKED'});
 expect(f.manager.verifyWebDelivery).toHaveBeenCalledWith(task);
 expect(f.analyze).toHaveBeenCalledTimes(1);
});
it('uses saved chat analysis during planning without selecting a chat message',async()=>{
 const f=setup();
 const memory=Object.values(f.store.state.memories!)[0];
 const {createHash}=await import('node:crypto');
 const hash=createHash('sha256').update('source').digest('hex');
 memory.discussionFiles={'src/a.js':hash,'src/removed.js':hash};
 memory.discussionSummary='Start with the saved source findings';
 memory.discussionAnalyses={analysis:{key:'fixture',text:memory.discussionSummary,refs:[{path:'src/a.js',line:1},{path:'src/removed.js',line:5}]}};
 await f.manager.prepareAutomatic('Complete two distinct project features');
 const prompt=String(f.analyze.mock.calls[0][1]);
 expect(prompt).toContain('Start with the saved source findings');
 expect(prompt).toContain('"changedOrRemoved":["src/removed.js"]');
 expect(prompt).toContain('"references":[{"path":"src/a.js","line":1}]');
});
it('preserves user attachments when a focused plan is reopened and creates its coding task',async()=>{
 const f=setup();
 const attachment={id:randomUUID(),name:'layout.png',path:path.join(f.root,'layout.png'),image:true};
 await f.manager.prepareAutomatic('Update the public catalog layout from the reference','focused',[attachment]);
 const reopened=new Store(path.join(f.root,'state'));
 expect(reopened.state.automatic?.attachments).toEqual([attachment]);
 await f.manager.startAutomatic();
 await f.tick();
 expect(f.store.get(f.store.state.automatic!.stages[0].taskId!).attachments).toEqual([attachment]);
 expect(f.analyze).not.toHaveBeenCalled();
});
it('can continue the same approved roadmap with OpenCode while Codex is out of credits',async()=>{
 const f=setup();
 await f.manager.prepareAutomatic('Complete two distinct project features');
 const run=f.store.state.automatic!;
 run.phase='credits';
 f.store.state.creditBlocked=true;
 f.manager.connection.limit='blocked';
 f.manager.connection.secondary=100;
 f.manager.setOpenCodeModel('opencode/big-pickle');
 await f.manager.startAutomatic();
 await f.tick();
 expect(f.store.state.automatic?.id).toBe(run.id);
 expect(f.execute).toHaveBeenCalledTimes(1);
 expect(f.analyze).toHaveBeenCalledTimes(1);
 expect(f.store.state.creditBlocked).toBe(true);
});
it('does not claim completion if final source review says the goal is incomplete',async()=>{const f=setup();await f.manager.prepareAutomatic('Complete two distinct project features');f.analyze.mockResolvedValue({reached:false,summary:'Goal still incomplete',evidence:['Missing required UI']});await f.manager.startAutomatic();await f.tick();await f.tick();await f.tick();expect(f.store.state.automatic?.phase).toBe('blocked');});
it('stops after a failed stage instead of repeating or silently skipping it',async()=>{const f=setup();f.execute.mockImplementation(async()=>{const task=f.store.get(f.store.state.workflow!.taskId!);task.status='Failed';task.error='Unresolved test failure';});await f.manager.prepareAutomatic('Complete two distinct project features');await f.manager.startAutomatic();await f.tick();await f.tick();await f.tick();expect(f.execute).toHaveBeenCalledTimes(1);expect(f.store.state.automatic?.phase).toBe('blocked');expect(f.store.state.automatic?.stages[1].status).toBe('pending');});
it('stops on quota and preserves the same stage for an explicit resume',async()=>{const f=setup();f.execute.mockImplementation(async()=>{f.store.get(f.store.state.workflow!.taskId!).status='Waiting for Credits';});await f.manager.prepareAutomatic('Complete two distinct project features');await f.manager.startAutomatic();await f.tick();await f.tick();expect(f.store.state.automatic?.phase).toBe('credits');expect(f.store.state.automatic?.current).toBe(0);expect(f.execute).toHaveBeenCalledTimes(1);});
it('rejects repeated task signatures and out-of-roadmap file scope',async()=>{const f=setup();await f.manager.prepareAutomatic('Complete two distinct project features');await f.manager.startAutomatic();await f.tick();f.store.state.automatic!.stages[1].title=f.store.state.automatic!.stages[0].title;await f.tick();expect(f.store.state.automatic?.phase).toBe('blocked');expect(f.execute).toHaveBeenCalledTimes(1);});
it('preserves progress on restart and never starts automatically',async()=>{const f=setup();await f.manager.prepareAutomatic('Complete two distinct project features');await f.manager.startAutomatic();f.store.save();const reloaded=new Store(path.join(f.root,'state'));expect(reloaded.state.automatic?.phase).toBe('paused');expect(reloaded.state.automatic?.stages).toHaveLength(2);});
it('requires actual acceptance and applied state when advancing a stage',()=>{const run={current:0,phase:'running',stages:[{taskId:'task',status:'running'}]} as AutomaticRun;settleStage(run,{id:'task',status:'Completed',applied:false} as Task);expect(run.phase).toBe('blocked');expect(run.current).toBe(0);});

it('accepts full-access file hints without turning them into an access whitelist',async()=>{const f=setup();await f.manager.prepareAutomatic('Complete two distinct project features');f.store.state.automatic!.stages[0].scope=['../shared','D:/other-project/config.py'];await f.manager.startAutomatic();await f.tick();expect(f.execute).toHaveBeenCalledTimes(1);expect(f.store.state.automatic?.phase).toBe('running');});
it('honors zero repairs and resumes only after an explicit start',async()=>{const f=setup();f.store.state.settings.maxAutoFixes=0;await f.manager.prepareAutomatic('Complete two distinct project features');await f.manager.startAutomatic();await f.tick();expect(f.store.get(f.store.state.automatic!.stages[0].taskId!).maxFixes).toBe(0);await f.manager.pauseAutomatic();await f.tick();expect(f.execute).toHaveBeenCalledTimes(1);expect(f.store.state.automatic?.phase).toBe('paused');});

it('runs the actual plan approval/start handoff automatically for successive stages',async()=>{const f=setup();f.execute.mockRestore();const start=vi.spyOn(f.manager,'start').mockImplementation(async(id,confirm)=>{const task=f.store.get(id);expect(await confirm(task)).toBe(true);expect(task.maxFixes).toBe(1);task.status='Completed';task.applied=true;task.directorAssessment={decision:'ACCEPT',summary:'Verified handoff',reasons:[],criteria:task.criteria!.map(criterion=>({criterion,passed:true,evidence:'Verified checks'})),repairInstruction:'',nextTask:'Next'};});await f.manager.prepareAutomatic('Complete two distinct project features');await f.manager.startAutomatic();await f.tick();await f.tick();await f.tick();expect(start).toHaveBeenCalledTimes(2);expect(f.store.state.automatic?.phase).toBe('completed');});
it('stops if automatic start cannot begin instead of retrying the same pending plan',async()=>{const f=setup();f.execute.mockImplementation(async()=>{});await f.manager.prepareAutomatic('Complete two distinct project features');await f.manager.startAutomatic();await f.tick();await f.tick();expect(f.store.state.automatic?.phase).toBe('blocked');expect(f.execute).toHaveBeenCalledTimes(1);});

it('rechecks only the blocked stage and preserves completed stages when evidence becomes sufficient',async()=>{const f=setup(),original=f.execute.getMockImplementation()!;let calls=0;f.execute.mockImplementation(async confirm=>{calls++;if(calls===1)return original(confirm);f.store.get(f.store.state.workflow!.taskId!).status='Failed';});await f.manager.prepareAutomatic('Complete two distinct project features');await f.manager.startAutomatic();await f.tick();const first=f.store.state.automatic!.stages[0].taskId;await f.tick();await f.tick();expect(f.store.state.automatic?.phase).toBe('blocked');vi.spyOn(f.manager,'recheckFlow').mockImplementation(async()=>{const task=f.store.get(f.store.state.workflow!.taskId!);task.status='Completed';task.applied=true;task.directorAssessment={decision:'ACCEPT',summary:'Fresh images inspected',reasons:[],criteria:task.criteria!.map(criterion=>({criterion,passed:true,evidence:'Actual frame-zero evidence'})),repairInstruction:'',nextTask:''};});await f.manager.verifyBlockedAutomatic();expect(f.store.state.automatic?.current).toBe(2);expect(f.store.state.automatic?.stages[0].taskId).toBe(first);expect(f.execute).toHaveBeenCalledTimes(2);expect(f.plan).not.toHaveBeenCalled();await f.tick();expect(f.store.state.automatic?.phase).toBe('completed');});

it('reuses an unchanged pending roadmap instead of spending another analysis call',async()=>{const f=setup();await f.manager.prepareAutomatic('Complete two distinct project features');const id=f.store.state.automatic!.id;await f.manager.prepareAutomatic('Complete two distinct project features');expect(f.analyze).toHaveBeenCalledTimes(1);expect(f.store.state.automatic!.id).toBe(id);fs.writeFileSync(path.join(f.project,'src/a.js'),'changed');await f.manager.prepareAutomatic('Complete two distinct project features');expect(f.analyze).toHaveBeenCalledTimes(2);expect(f.store.state.automatic!.id).not.toBe(id);});

it('adds failing consumer tests only when already approved elsewhere in the roadmap',()=>{const run={stages:[{scope:['app/data.json']},{scope:['nested/tests/test_app.py']}]} as AutomaticRun;const task={scope:['app/data.json'],approvedPlan:{commands:[{name:'pytest',cwd:'nested'}]},results:[{name:'pytest',passed:false,detail:'FAILED tests/test_app.py::test_index - missing old fixture\nFAILED tests/test_secret.py::test_other - unrelated'}]} as unknown as Task;expect(repairScope(task,run)).toEqual(['app/data.json','nested/tests/test_app.py']);});
it('prepares one explicit repair without spending another planning call or enabling automatic fixes',async()=>{const f=setup();f.store.state.settings.maxAutoFixes=0;f.execute.mockImplementation(async()=>{const task=f.store.get(f.store.state.workflow!.taskId!);task.status='Failed';task.directorAssessment={decision:'REVISE',summary:'Missing catalogue fields',reasons:[],criteria:[],repairInstruction:'Complete every approved criterion in current files.',nextTask:''};});await f.manager.prepareAutomatic('Complete two distinct project features');await f.manager.startAutomatic();await f.tick();await f.tick();const previous=f.store.state.automatic!.stages[0].taskId;f.execute.mockRestore();const seen:Task[]=[];await f.manager.repairBlockedAutomatic(async task=>{seen.push(task);return false;});const replacement=f.store.get(f.store.state.automatic!.stages[0].taskId!);expect(replacement.id).not.toBe(previous);expect(seen).toHaveLength(1);expect(replacement.maxFixes).toBe(0);expect(replacement.autoFix).toBe(false);expect(f.store.state.settings.maxAutoFixes).toBe(0);expect(f.plan).not.toHaveBeenCalled();expect(f.analyze).toHaveBeenCalledTimes(1);expect(f.store.state.automatic?.phase).toBe('paused');});

it('full-access repair may include related failing tests absent from the original roadmap list',()=>{const run={stages:[{scope:['app/data.json']}]} as AutomaticRun;const task={directWrite:true,scope:['app/data.json'],approvedPlan:{commands:[{name:'pytest'}]},results:[{name:'pytest',passed:false,detail:'FAILED tests/test_catalog.py::test_filter - contract changed'}]} as unknown as Task;expect(repairScope(task,run)).toContain('tests/test_catalog.py');});

it('renews all expired deadlines after quota/pause and resumes the same task without replanning prior stages',async()=>{const f=setup();await f.manager.prepareAutomatic('Complete two distinct project features');await f.manager.startAutomatic();await f.tick();await f.tick();const run=f.store.state.automatic!,task=f.store.get(run.stages[1].taskId!),firstId=run.stages[0].taskId,taskId=task.id;run.phase='credits';task.status='Paused';task.phase='Stopped';task.applied=false;task.checkpoint='original baseline';task.deadline=Date.now()-3600000;task.sessionDeadline=task.deadline;f.store.state.workflow!.deadline=task.deadline;f.store.state.workflow!.phase='Paused';f.execute.mockRestore();const start=vi.spyOn(f.manager,'start').mockImplementation(async(id,confirm)=>{expect(id).toBe(taskId);expect(task.sessionDeadline).toBeGreaterThan(Date.now());expect(task.deadline).toBeGreaterThan(Date.now());expect(task.sessionDeadline).toBe(f.store.state.workflow!.deadline);expect(await confirm(task)).toBe(true);task.status='Running';});await f.manager.startAutomatic();await f.tick();expect(start).toHaveBeenCalledTimes(1);expect(run.current).toBe(1);expect(run.stages[0].status).toBe('completed');expect(run.stages[0].taskId).toBe(firstId);expect(run.stages[1].taskId).toBe(taskId);expect(task.checkpoint).toBe('original baseline');expect(f.analyze).toHaveBeenCalledTimes(1);expect(f.plan).not.toHaveBeenCalled();});
it('checks fresh quota on an explicit resume and preserves progress when quota is still unavailable',async()=>{const f=setup();await f.manager.prepareAutomatic('Complete two distinct project features');f.store.state.automatic!.phase='credits';const ready=vi.spyOn(f.manager as any,'ready').mockRejectedValue(Error('usageLimitExceeded'));await expect(f.manager.startAutomatic()).rejects.toThrow('usageLimitExceeded');expect(ready).toHaveBeenCalled();expect(f.store.state.automatic?.phase).toBe('credits');expect(f.store.state.automatic?.current).toBe(0);expect(f.execute).not.toHaveBeenCalled();});

it('resumes test/review work after quota without starting another coding turn',async()=>{const f=setup();await f.manager.prepareAutomatic('Complete two distinct project features');await f.manager.startAutomatic();await f.tick();const run=f.store.state.automatic!,task=f.store.get(run.stages[0].taskId!);run.phase='credits';task.status='Waiting for Credits';task.phase='Evaluating';task.runPath='saved-baseline';task.applied=false;f.store.state.workflow!.phase='WaitingCredits';const check=vi.spyOn(f.manager,'recheckFlow').mockImplementation(async()=>{task.status='Completed';task.applied=true;});await f.manager.startAutomatic();await f.tick();expect(check).toHaveBeenCalledTimes(1);expect(f.execute).toHaveBeenCalledTimes(1);expect(run.stages[0].taskId).toBe(task.id);expect(f.analyze).toHaveBeenCalledTimes(1);});
it('plans a concrete cleanup locally as one stage without a model call or scope expansion',async()=>{const f=setup(),goal='Projeden Docker ayarlarını kaldır';await f.manager.prepareAutomatic(goal);expect(f.store.state.automatic?.execution).toBe('focused');expect(f.store.state.automatic?.goal).toBe(goal);expect(f.store.state.automatic?.stages).toHaveLength(1);expect(f.analyze).not.toHaveBeenCalled();expect(f.execute).not.toHaveBeenCalled();const restored=new Store(path.dirname(f.store.file));expect(restored.state.automatic?.execution).toBe('focused');});
it('completes a verified focused task without a second goal-review model call',async()=>{const f=setup();await f.manager.prepareAutomatic('Projeden Docker ayarlarını kaldır');f.execute.mockImplementation(async()=>{const task=f.store.get(f.store.state.workflow!.taskId!);expect(task.focused).toBe(true);expect(task.maxMinutes).toBeLessThanOrEqual(10);task.approvedPlan={commands:[],fingerprint:'fixture'};task.changes=[];task.status='Completed';task.applied=true;task.directorAssessment={decision:'ACCEPT',summary:'Exact cleanup verified',reasons:[],criteria:task.criteria!.map(criterion=>({criterion,passed:true,evidence:'Verified relevant sources and checks'})),repairInstruction:'',nextTask:''};});await f.manager.startAutomatic();await f.tick();await f.tick();expect(f.store.state.automatic?.phase).toBe('completed');expect(f.execute).toHaveBeenCalledTimes(1);expect(f.analyze).not.toHaveBeenCalled();});
it('keeps an explicit roadmap choice for a bounded request',async()=>{const f=setup();await f.manager.prepareAutomatic('Projeden Docker ayarlarını kaldır','roadmap');expect(f.analyze).toHaveBeenCalledTimes(1);expect(f.store.state.automatic?.execution).toBe('roadmap');expect(f.store.state.automatic?.stages).toHaveLength(2);});
