import {afterEach,describe,expect,it,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Store} from '../electron/store';
import {ProjectOne} from '../electron/project-one';
import {createTaskContextManager} from '../electron/task-context-manager';
import type {GatewayPlannerCapacity} from '../electron/gateway-manager';
import type {AutomaticRun} from '../src/shared';

const cleanups:(()=>void)[]=[];
afterEach(()=>{
 for(const clean of cleanups.splice(0))clean();
 vi.useRealTimers();
});

const goal='Altyapı kur. Karakter sistemi. Düşman yapay zekâsı. Bütün testleri yaz.';
const localCapacity:GatewayPlannerCapacity={source:'unknown',contextWindow:null,maxOutput:null};

function setup(capacityValue:GatewayPlannerCapacity=localCapacity){
 vi.useFakeTimers();
 const root=path.resolve('.echo-director','intelligent-automatic-tests',randomUUID()),project=path.join(root,'project');
 fs.mkdirSync(path.join(project,'src'),{recursive:true});
 fs.writeFileSync(path.join(project,'src/a.js'),'source');
 const store=new Store(path.join(root,'state'));
 store.state.settings.projectPath=project;
 store.state.settings.maxAutoFixes=1;
 const manager=new ProjectOne(store,()=>{},root,async()=>capacityValue);
 manager.project.exists=true;
 manager.connection.limit='available';
 vi.spyOn(manager as any,'ready').mockResolvedValue(undefined);
 vi.spyOn(manager,'verifyIsolation').mockResolvedValue(true);
 const analyze=vi.spyOn(manager as any,'analyzeAutomatic').mockImplementation(async()=>{throw Error('Beklenmeyen model çağrısı.');});
 const execute=vi.spyOn(manager,'continueFlow').mockImplementation(async()=>{
  const task=store.get(store.state.workflow!.taskId!);
  task.logs.push({at:new Date().toISOString(),kind:'agent',text:'GERÇEK KODLAMA KANITI: '+task.title});
  task.status='Completed';task.applied=true;
  const evidence='src/'+task.id.slice(0,8)+'.ts: gerçek kaynak ve test sonucu doğrulandı';
  task.directorAssessment={decision:'ACCEPT',summary:'Doğrulandı: '+task.title,reasons:['Gerçek test kanıtı'],criteria:task.criteria!.map(criterion=>({criterion,passed:true,evidence})),repairInstruction:'',nextTask:'Sonraki göreve geç.'};
 });
 const tick=async()=>{
  const instance=manager as any;
  if(instance.autoTimer)clearTimeout(instance.autoTimer);
  instance.autoTimer=undefined;
  await instance.driveAutomatic();
 };
 cleanups.push(()=>manager.close());
 return {root,project,store,manager,analyze,execute,tick};
}

function records(run:AutomaticRun){
 return (run.intelligent!.context as {records:{taskId:string;status:string;result?:{decisions:string[]}}[]}).records;
}

function contextFor(run:AutomaticRun){
 const plan=run.intelligent!.plan as Parameters<typeof createTaskContextManager>[0];
 const manager=createTaskContextManager(plan,run.intelligent!.planId);
 manager.restore(run.intelligent!.context as ReturnType<ReturnType<typeof createTaskContextManager>['snapshot']>);
 return manager;
}

describe('ProjectOne · v0.7 Paket 2 akıllı parçalama',()=>{
 it('büyük hedefi yerel olarak böler, kapasite sınırını kaydeder ve orijinal metni korur',async()=>{
  const f=setup();
  await f.manager.prepareAutomatic(goal,'intelligent');
  const run=f.store.state.automatic!;
  expect(f.analyze).not.toHaveBeenCalled();
  expect(run.phase).toBe('awaiting');
  expect(run.execution).toBe('roadmap');
  expect(run.goal).toBe(goal);
  expect(run.intelligent?.originalGoal).toBe(goal);
  expect(run.intelligent?.capacity).toEqual(localCapacity);
  expect(run.summary).toContain('Gateway kapasitesi bilinmiyor');
  expect(run.stages.length).toBeGreaterThanOrEqual(4);
  expect(run.stages.every(stage=>stage.plannedTaskId&&stage.requirementIds?.length===1)).toBe(true);
  const positions=run.stages.map(stage=>stage.plannedTaskId!);
  for(const [index,stage] of run.stages.entries()){
   for(const dependency of stage.dependsOn??[])expect(positions.indexOf(dependency)).toBeLessThan(index);
  }
  const restored=new Store(path.join(f.root,'state'));
  expect(restored.state.automatic?.intelligent?.originalGoal).toBe(goal);
  expect(restored.state.automatic?.intelligent?.capacity).toEqual(localCapacity);
  expect(restored.state.automatic?.stages.map(stage=>stage.plannedTaskId)).toEqual(positions);
 });

 it('bilinmeyen kapasitede model çağrısı yapmadan muhafazakâr plan kurar',async()=>{
  const f=setup({source:'unknown',contextWindow:null,maxOutput:null});
  await f.manager.prepareAutomatic(goal,'intelligent');
  const run=f.store.state.automatic!;
  expect(f.analyze).not.toHaveBeenCalled();
  expect(run.intelligent?.capacity.source).toBe('unknown');
  expect(run.intelligent?.warnings.some(warning=>warning.includes('Gateway kapasitesi bilinmiyor'))).toBe(true);
  expect(run.summary).toContain('Gateway kapasitesi bilinmiyor');
 });

 it('sonraki göreve yalnızca tamamlanmış bağımlılık kapanışını taşır',async()=>{
  const f=setup();
  await f.manager.prepareAutomatic(goal,'intelligent');
  await f.manager.startAutomatic();
  await f.tick();
  await f.tick();
  const run=f.store.state.automatic!;
  const first=run.stages[0],second=run.stages[1],later=run.stages.at(-1)!;
  expect(run.current).toBe(1);
  expect(records(run).find(record=>record.taskId===first.plannedTaskId)?.status).toBe('completed');

  const state=contextFor(run).snapshot(),unrelated=state.records.find(item=>item.taskId===later.plannedTaskId)!;
  unrelated.status='completed';unrelated.completedAt=new Date().toISOString();
  unrelated.result={summary:'İlgisiz geçmiş tamamlandı.',output:later.goal,decisions:['İLGİSİZ GEÇMİŞ KARARI'],changedFiles:[],tests:[],knownIssues:[],nextNotes:[]};
  unrelated.outputCheck={coveredRequirementIds:[],missingRequirementIds:[],truncated:false,malformedJson:false,ok:true};
  const manager=contextFor(run);manager.restore(state);run.intelligent!.context=manager.snapshot();

  await f.tick();
  const task=f.store.get(f.store.state.workflow!.taskId!);
  expect(task.prompt).toContain('TAMAMLANAN BAĞIMLI İŞLER: '+first.title);
  expect(task.prompt).toContain('TEKNİK KARARLAR: Gerçek test kanıtı');
  expect(task.prompt).not.toContain('İLGİSİZ GEÇMİŞ KARARI');
  expect(task.prompt).toContain('KAYNAK GEREKSİNİM');
  expect(second.plannedTaskId).toBeTruthy();
 });

 it('yalnızca kabul edilmiş gerçek kanıttan sonra bağlam kaydını tamamlar',async()=>{
  const f=setup();
  f.execute.mockImplementationOnce(async()=>{
   const task=f.store.get(f.store.state.workflow!.taskId!);
   task.status='Failed';task.error='Gerçek test başarısız';
  });
  await f.manager.prepareAutomatic(goal,'intelligent');
  await f.manager.startAutomatic();
  await f.tick();
  await f.tick();
  const run=f.store.state.automatic!;
  expect(run.phase).toBe('blocked');
  expect(run.current).toBe(0);
  expect(records(run).find(record=>record.taskId===run.stages[0].plannedTaskId)?.status).toBe('failed');
  expect(f.execute).toHaveBeenCalledTimes(1);
 });

 it('bağımlılığın bağlam kaydı eksikse sonraki aşamayı engeller',async()=>{
  const f=setup();
  await f.manager.prepareAutomatic(goal,'intelligent');
  await f.manager.startAutomatic();
  await f.tick();
  await f.tick();
  const run=f.store.state.automatic!;
  run.stages[1].taskId=undefined;
  run.stages[1].status='pending';
  const manager=contextFor(run);
  manager.fail(run.stages[0].plannedTaskId!,'Kayıt bozuldu.');
  run.intelligent!.context=manager.snapshot();
  f.execute.mockClear();
  await f.tick();
  expect(run.phase).toBe('blocked');
  expect(run.summary.toLocaleLowerCase('tr-TR')).toContain('bağlam kaydı eksik');
  expect(f.execute).not.toHaveBeenCalled();
 });

 it('checkpoint ve orijinal hedefi yeniden başlatmada korur, kendiliğinden devam etmez',async()=>{
  const f=setup();
  await f.manager.prepareAutomatic(goal,'intelligent');
  await f.manager.startAutomatic();
  await f.tick();
  await f.tick();
  f.store.save();
  const reloaded=new Store(path.join(f.root,'state'));
  expect(reloaded.state.automatic?.phase).toBe('paused');
  expect(reloaded.state.automatic?.intelligent?.originalGoal).toBe(goal);
  expect(records(reloaded.state.automatic!).find(record=>record.status==='completed')).toBeTruthy();
  const restarted=new ProjectOne(reloaded,()=>{},f.root,async()=>localCapacity);
  cleanups.push(()=>restarted.close());
  expect(f.analyze).not.toHaveBeenCalled();
  expect(reloaded.state.automatic?.phase).toBe('paused');
 });

 it('döngü içeren bağımlılık planını çalıştırmadan engeller',async()=>{
  const f=setup();
  await f.manager.prepareAutomatic(goal,'intelligent');
  await f.manager.startAutomatic();
  const run=f.store.state.automatic!,stages=run.stages;
  for(const [index,stage] of stages.entries())stage.dependsOn=[stages[(index+1)%stages.length]!.plannedTaskId!];
  await f.tick();
  expect(run.phase).toBe('blocked');
  expect(run.summary).toContain('döngü');
  expect(f.execute).not.toHaveBeenCalled();
 });

 it('kapasiteye sığmayan planı kabul etmez ve aşama oluşturmaz',async()=>{
  const f=setup({source:'gateway',contextWindow:2048,maxOutput:256});
  const longGoal='Altyapı kur. '+('A'.repeat(2000))+'. Bütün testleri yaz.';
  await f.manager.prepareAutomatic(longGoal,'intelligent');
  const run=f.store.state.automatic!;
  expect(f.analyze).not.toHaveBeenCalled();
  expect(run.phase).toBe('blocked');
  expect(run.stages).toHaveLength(0);
  expect(run.summary).toContain('Akıllı plan kabul edilemez');
 });

 it('Director kriterleri geçtiğinde ACCEPT kaydı gereksinim metni kopyasına gerek kalmadan yeterlidir',async()=>{
  const f=setup();
  f.execute.mockImplementationOnce(async()=>{
   const task=f.store.get(f.store.state.workflow!.taskId!);
   task.status='Completed';task.applied=true;
   task.directorAssessment={decision:'ACCEPT',summary:'Genel bir onay.',reasons:[],criteria:task.criteria!.map(criterion=>({criterion,passed:true,evidence:'Genel kanıt.'})),repairInstruction:'',nextTask:''};
  });
  await f.manager.prepareAutomatic(goal,'intelligent');
  await f.manager.startAutomatic();
  await f.tick();
  await f.tick();
  const run=f.store.state.automatic!;
  expect(run.phase).toBe('running');
  expect(run.current).toBe(1);
  expect(run.stages[0].status).toBe('completed');
  expect(records(run).find(record=>record.taskId===run.stages[0].plannedTaskId)?.status).toBe('completed');
 });

 it('çok küçük kapasitede aşama oluşturmak yerine planı engeller',async()=>{
  const f=setup({source:'gateway',contextWindow:512,maxOutput:128});
  await f.manager.prepareAutomatic(goal,'intelligent');
  const run=f.store.state.automatic!;
  expect(f.analyze).not.toHaveBeenCalled();
  expect(run.phase).toBe('blocked');
  expect(run.stages).toHaveLength(0);
  expect(run.summary).toContain('kapasiteye sığmadı');
 });

 it('kabul kanıtı yalnızca kriter metnini kopyalıysa gereksinim karşılanmış sayılmaz',async()=>{
  const f=setup();
  f.execute.mockImplementationOnce(async()=>{
   const task=f.store.get(f.store.state.workflow!.taskId!);
   task.status='Completed';task.applied=true;
   task.directorAssessment={decision:'ACCEPT',summary:'Genel onay.',reasons:[],criteria:task.criteria!.map(criterion=>({criterion,passed:true,evidence:criterion})),repairInstruction:'',nextTask:''};
  });
  await f.manager.prepareAutomatic(goal,'intelligent');
  await f.manager.startAutomatic();
  await f.tick();
  await f.tick();
  const run=f.store.state.automatic!;
  expect(run.phase).toBe('blocked');
  expect(run.summary).toContain('eksik gereksinim');
 });
});
