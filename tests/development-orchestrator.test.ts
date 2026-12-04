import {afterEach,describe,expect,it,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Store} from '../electron/store';
import {assertNoSkippedStages,DevelopmentOrchestrator,stageEvidence} from '../electron/development-orchestrator';
import {formatDevelopmentMemory,type AutomaticRun,type DevelopmentAttachment,type Task} from '../src/shared';

const cleanups:(()=>void)[]=[];
afterEach(()=>{for(const clean of cleanups.splice(0))clean();vi.useRealTimers();});

const goal='Character controller. Movement physics. Enemy behavior system.';

function acceptedTask(stage:{id:string;title:string;criteria:string[]},id=randomUUID()):Task{
 return {
  id,
  title:stage.title,
  prompt:'Implement '+stage.title,
  status:'Completed',
  createdAt:'2026-11-23T00:00:00.000Z',
  updatedAt:'2026-11-23T00:01:00.000Z',
  logs:[],
  attempts:1,
  applied:true,
  directWrite:true,
  changes:[{path:'src/player.ts',kind:'modified',unexpected:false,preview:'diff'}],
  criteria:stage.criteria,
  approvedPlan:{fingerprint:'fixture',commands:['Node tests','Production build','Chromium tests'].map(name=>({name,runtime:'npm' as const,argv:[],valid:true,reason:'fixture',fingerprint:name}))},
  results:['Node tests','Production build','Chromium tests'].map(name=>({name,passed:true,detail:'fixture passed',at:'2026-11-23T00:01:00.000Z'})),
  directorAssessment:{
   decision:'ACCEPT',
   summary:stage.title+' doğrulandı',
   reasons:['Gerçek test sonuçları kullanıldı'],
   criteria:stage.criteria.map(criterion=>({criterion,passed:true,evidence:'Gerçek test çıktısı: '+criterion})),
   repairInstruction:'',
   nextTask:'Sonraki aşamaya geç'
  }
 };
}

function setup(){
 const root=path.resolve('.echo-director','orchestrator-tests',randomUUID()),project=path.join(root,'project');
 fs.mkdirSync(path.join(project,'src'),{recursive:true});
 fs.writeFileSync(path.join(project,'src','a.ts'),'export const a=1;');
 const store=new Store(path.join(root,'state'));
 store.state.settings.projectPath=project;
 const ids=['REQ-001','REQ-002','REQ-003'],titles=['Character controller','Movement physics','Enemy behavior system'];
 const stages:AutomaticRun['stages']=titles.map((title,index)=>({
  id:randomUUID(),
  title,
  goal:'Deliver '+title.toLowerCase(),
  scope:['src/'],
  criteria:[title+' works with verified checks'],
  status:(index===0?'completed':index===1?'running':'pending') as AutomaticRun['stages'][number]['status'],
  requirementIds:[ids[index]!]
 }));
 const first=stages[0]!,second=stages[1]!;
 const tasks=[acceptedTask(first),acceptedTask(second,randomUUID())];
 tasks[1]!.status='Running';tasks[1]!.applied=false;tasks[1]!.directorAssessment=undefined;tasks[1]!.results=[];tasks[1]!.changes=undefined;
 stages[0]!.taskId=tasks[0]!.id;stages[1]!.taskId=tasks[1]!.id;
 const now='2026-11-23T00:02:00.000Z';
 const run:AutomaticRun={
  id:randomUUID(),projectPath:project,goal,summary:'Aşama sürüyor',phase:'running',stages,current:1,signatures:[],createdAt:now,updatedAt:now,
  sourceDigest:'fixture-source-digest',
  coverage:{
   requirements:ids.map((requirementId,index)=>({requirementId,text:titles[index]!,stageIds:[stages[index]!.id],status:'covered' as const})),
   stages:stages.map(stage=>({stageId:stage.id,title:stage.title,requirementIds:stage.requirementIds!,outOfScope:false})),
   missingRequirementIds:[],ambiguousRequirementIds:[],outOfScopeStageIds:[],acceptable:true
  }
 };
 store.state.tasks.push(...tasks);
 store.state.automatic=run;
 store.save();
 const calls={
  prepare:vi.fn(async(_goal:string,_strategy?:string,_attachments?:DevelopmentAttachment[])=>{}),
  start:vi.fn(async()=>{}),
  pause:vi.fn(async()=>{}),
  repair:vi.fn(async()=>{}),
  verify:vi.fn(async()=>{}),
  retryQuota:vi.fn(async(_model:string)=>{}),
  setModel:vi.fn((_model:string)=>{})
 };
 const host={state:store.state,save:()=>store.save(),projectPath:()=>project,...calls};
 const orchestrator=new DevelopmentOrchestrator(host);
 cleanups.push(()=>fs.rmSync(root,{recursive:true,force:true}));
 return {root,project,store,run,stages,tasks,calls,host,orchestrator};
}

describe('PAKET 7 · DevelopmentOrchestrator',()=>{
 it('13 adımlı akışı ve modelden bağımsız hafızayı kalıcı duruma yazar',()=>{
  const f=setup(),memory=f.orchestrator.sync()!;
  expect(memory.runId).toBe(f.run.id);
  expect(memory.requirements.count).toBe(3);
  expect(memory.completed).toContain('REQ-001');
  expect(memory.inProgress).toContain('REQ-002');
  expect(memory.pending).toContain('REQ-003');
  expect(memory.currentPackage).toBe(2);
  expect(memory.lastVerified).toContain('Character controller');
  expect(memory.flow).toHaveLength(13);
  expect(memory.flow.find(step=>step.step==='requirements')?.status).toBe('completed');
  expect(memory.flow.find(step=>step.step==='stage-acceptance')?.status).toBe('completed');
  expect(formatDevelopmentMemory(memory)).toContain('CURRENT PACKAGE: 2');
  expect(formatDevelopmentMemory(memory)).toContain('REQUIREMENTS: 3');
  const reloaded=new Store(path.dirname(f.store.file));
  expect(reloaded.state.orchestration?.runId).toBe(memory.runId);
 });

 it('test sonucu olmayan aşamayı başarılı saymaz ve kanıt eksikliğini hafızada tutar',()=>{
  const f=setup();
  f.tasks[0]!.results=[];
  const memory=f.orchestrator.sync()!;
  expect(stageEvidence(f.stages[0]!,f.tasks[0]!).missing).toContain('Node tests başarılı sonucu yok');
  expect(memory.flow.find(step=>step.step==='verification')?.status).toBe('blocked');
  expect(memory.blockers.join(' ')).toContain('Kanıt eksik');
 });

 it('simülasyon sonuçlarını gerçek kabul kanıtı saymaz',()=>{
  const f=setup();
  f.tasks[0]!.simulated=true;
  f.tasks[0]!.results=f.tasks[0]!.results!.map(result=>({...result,detail:'Simüle edilmiş sonuç; gerçek test değildir.'}));
  const memory=f.orchestrator.sync()!;
  expect(stageEvidence(f.stages[0]!,f.tasks[0]!).ok).toBe(false);
  expect(memory.flow.find(step=>step.step==='verification')?.status).toBe('blocked');
  expect(memory.stages[0]?.evidence).toEqual([]);
 });

 it('başarısız veya tamamlanmamış bir aşamayı atlayarak başlatmayı reddeder',async()=>{
  const f=setup();
  f.run.stages[0]!.status='blocked';f.run.current=1;
  expect(()=>assertNoSkippedStages(f.run)).toThrow('atlanamaz');
  await expect(f.orchestrator.start()).rejects.toThrow('atlanamaz');
  expect(f.calls.start).not.toHaveBeenCalled();
 });

 it('kota beklemesinde tamamlanan işleri ve bekleyen gereksinimleri korur',()=>{
  const f=setup();
  f.run.phase='credits';f.run.summary='usageLimitExceeded: Big Pickle kullanım hakkı bekleniyor.';
  const memory=f.orchestrator.sync()!;
  expect(memory.completed).toContain('REQ-001');
  expect(memory.pending).toContain('REQ-003');
  expect(memory.blockers.join(' ')).toContain('Kota bekleniyor');
  expect(memory.next.join(' ')).toContain('aynı görevden devam et');
 });

 it('model değişince önceki kararları korur',async()=>{
  const f=setup();
  f.orchestrator.sync();
  await f.orchestrator.setModel('opencode/minimax-m3.1-flash-free');
  expect(f.calls.setModel).toHaveBeenCalledWith('opencode/minimax-m3.1-flash-free');
  const reloaded=new Store(path.dirname(f.store.file));
  expect(reloaded.state.orchestration?.decisions).toContain('Gerçek test sonuçları kullanıldı');
  expect(reloaded.state.orchestration?.stages[0]?.evidence.join(' ')).toContain('Gerçek test çıktısı');
 });

 it('yeniden açılışta kaldığı paketten devam eder ve aynı hafızayı korur',()=>{
  const f=setup(),before=f.orchestrator.sync()!;
  const reloaded=new Store(path.dirname(f.store.file));
  expect(reloaded.state.automatic?.phase).toBe('paused');
  const restarted=new DevelopmentOrchestrator({...f.host,state:reloaded.state});
  const after=restarted.sync()!;
  expect(after.runId).toBe(before.runId);
  expect(after.completed).toEqual(before.completed);
  expect(after.pending).toEqual(before.pending);
  expect(after.currentPackage).toBe(before.currentPackage);
 });

 it('engellenen aşamada Big Pickle onarımını sonraki adım olarak kaydeder',async()=>{
  const f=setup();
  f.run.phase='blocked';
  f.run.stages[1]!.status='blocked';
  f.run.stages[1]!.detail='Movement physics testi başarısız';
  f.tasks[1]!.status='Failed';
  f.tasks[1]!.directorAssessment={
   decision:'BLOCKED',summary:'Test başarısız',reasons:[],
   criteria:f.stages[1]!.criteria.map(criterion=>({criterion,passed:false,evidence:''})),
   repairInstruction:'Movement physics testini Big Pickle ile düzelt',nextTask:'Yeniden doğrula'
  };
  const memory=f.orchestrator.sync()!;
  expect(memory.flow.find(step=>step.step==='repair')?.status).toBe('active');
  expect(memory.blockers.join(' ')).toContain('Big Pickle');
  expect(memory.next.join(' ')).toContain('Big Pickle onarımı');
  await f.orchestrator.repair();
  expect(f.calls.repair).toHaveBeenCalledTimes(1);
 });

 it('nihai denetimde doğrulanmayan gereksinimi tamamlanmış listesinden çıkarmaz',()=>{
  const f=setup();
  for(const stage of f.run.stages)stage.status='completed';
  f.run.current=f.run.stages.length;f.run.phase='blocked';f.run.completionAudit={
   items:[],verifiedRequirementIds:['REQ-001','REQ-002'],appliedUnverifiedRequirementIds:[],notStartedRequirementIds:['REQ-003'],acceptable:false
  };
  const memory=f.orchestrator.sync()!;
  expect(memory.pending).toContain('REQ-003');
  expect(memory.completed).not.toContain('REQ-003');
  expect(memory.blockers.join(' ')).toContain('Tamamlanmadı: REQ-003');
  expect(memory.flow.find(step=>step.step==='goal-audit')?.status).toBe('blocked');
 });
});
