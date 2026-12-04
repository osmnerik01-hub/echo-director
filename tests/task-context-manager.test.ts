import {describe,expect,it} from 'vitest';
import {planIntelligentTasks} from '../electron/intelligent-task-planner';
import {createTaskContextManager,parseTaskContextState} from '../electron/task-context-manager';

const goal='Altyapı kur. Karakter sistemi. Bütün testleri yaz.';
const makePlan=()=>planIntelligentTasks(goal,{source:'gateway',contextWindow:8192,maxOutput:2048,modelId:'model-1'});
const taskByText=(text:string,plan=makePlan())=>plan.tasks.find(task=>task.title.startsWith(text))!;

describe('task-context-manager',()=>{
 it('yalnızca tamamlanmış bağımlılık kapanışını yeni göreve taşır',()=>{
  const plan=makePlan();
  const manager=createTaskContextManager(plan,'plan-test');
  const foundation=taskByText('Altyapı kur.',plan);
  const gameplay=taskByText('Karakter sistemi.',plan);
  const quality=taskByText('Bütün testleri yaz.',plan);
  const first=manager.complete(foundation.id,{
   summary:'Altyapı kuruldu.',
   output:'Altyapı kur. tamamlandı.',
   decisions:['Zod ile doğrulama kullanıldı'],
   changedFiles:['electron/store.ts'],
   tests:[{command:'npm test',status:'pass'}],
   knownIssues:['Eski yol haritası eksik'],
   nextNotes:['Karakter sistemine geç']
  });
  expect(first.check.ok).toBe(true);
  manager.complete(quality.id,{summary:'Testler yazıldı.',output:'Bütün testleri yaz. tamamlandı.',decisions:[],changedFiles:[],tests:[],knownIssues:[],nextNotes:[]});
  const prepared=manager.prepare(gameplay.id);
  expect(prepared.includedDependencyIds).toContain(foundation.id);
  expect(prepared.includedDependencyIds).not.toContain(quality.id);
  expect(prepared.prompt).toContain('Zod ile doğrulama kullanıldı');
  expect(prepared.prompt).toContain('electron/store.ts');
  expect(prepared.prompt).toContain('npm test');
  expect(prepared.prompt).not.toContain(quality.title+' tamamlandı');
  expect(prepared.prompt).toContain('ANA HEDEF: MAIN');
  expect(prepared.prompt).toContain('TAMAMLANAN BAĞIMLI İŞLER: Altyapı kur.');
  expect(prepared.prompt).toContain('Karakter sistemi.');
 });

 it('kesik veya gereksinimi kaçıran çıktıyı başarısız işaretler',()=>{
  const plan=makePlan();
  const manager=createTaskContextManager(plan,'plan-test');
  const gameplay=taskByText('Karakter sistemi.',plan);
  manager.start(foundationId(plan));
  manager.complete(foundationId(plan),{summary:'Altyapı.',output:'Altyapı kur. tamamlandı.',decisions:[],changedFiles:[],tests:[],knownIssues:[],nextNotes:[]});
  manager.start(gameplay.id);
  const bad=manager.complete(gameplay.id,{summary:'Eksik.',output:'Yarım kod ```ts\nconst x = 1;',decisions:[],changedFiles:[],tests:[],knownIssues:[],nextNotes:[]});
  expect(bad.record.status).toBe('failed');
  expect(bad.check.ok).toBe(false);
  expect(bad.check.truncated).toBe(true);
  expect(bad.record.attempts).toBe(1);
 });

 it('bağımlılıklar tamamlanmadan sonraki görevi başlatmaz',()=>{
  const plan=makePlan();
  const manager=createTaskContextManager(plan,'plan-test');
  const foundation=taskByText('Altyapı kur.',plan);
  const gameplay=taskByText('Karakter sistemi.',plan);
  expect(manager.readyTasks()).toEqual([foundation.id]);
  expect(()=>manager.start(gameplay.id)).toThrow(/Bağımlılıklar/);
  manager.complete(foundation.id,{summary:'Altyapı.',output:'Altyapı kur. tamamlandı.',decisions:[],changedFiles:[],tests:[],knownIssues:[],nextNotes:[]});
  expect(manager.readyTasks()).toContain(gameplay.id);
  expect(manager.readyTasks()).not.toContain(taskByText('Bütün testleri yaz.',plan).id);
 });

 it('checkpoint kaydını geri yükler ve planla uyuşmayan kaydı reddeder',()=>{
  const plan=makePlan();
  const manager=createTaskContextManager(plan,'plan-test');
  const foundation=taskByText('Altyapı kur.',plan);
  const snapshot=manager.snapshot();
  const parsed=parseTaskContextState(JSON.parse(JSON.stringify(snapshot)));
  manager.complete(foundation.id,{summary:'Altyapı.',output:'Altyapı kur. tamamlandı.',decisions:[],changedFiles:[],tests:[],knownIssues:[],nextNotes:[]});
  expect(manager.snapshot(foundation.id).records[0]!.status).toBe('completed');
  manager.restore(parsed);
  expect(manager.snapshot(foundation.id).records[0]!.status).toBe('pending');
  expect(()=>manager.restore({...parsed,originalGoalHash:'deadbeef'})).toThrow(/eşleşmiyor/);
  expect(()=>manager.restore({...parsed,records:parsed.records.map(record=>({...record,status:'completed' as const,result:undefined,outputCheck:undefined}))})).toThrow(/geçersiz tamamlandı/);
 });

 it('orijinal hedefi ve kaynak gereksinim kimliklerini her kayıtta tutar',()=>{
  const plan=makePlan();
  const manager=createTaskContextManager(plan,'plan-test');
  const state=manager.snapshot();
  expect(state.originalGoal).toBe(goal);
  expect(state.originalGoalHash).toMatch(/^[0-9a-f]{64}$/);
  expect(state.records.every(record=>record.sourceRequirementIds.length===1)).toBe(true);
  expect(state.records.every(record=>record.definition.includes('KAYNAK GEREKSİNİM'))).toBe(true);
  expect(plan.originalGoal).toBe(goal);
 });

 it('doğrulanmış parça kimliğiyle gereksinim metnini kopyalamadan tamamlar',()=>{
  const plan=makePlan(),manager=createTaskContextManager(plan,'plan-test');
  const foundation=taskByText('Altyapı kur.',plan);
  const decisions=Array.from({length:12},(_,index)=>'Karar '+index+' — ayrıntılı teknik not '+index);
  const files=Array.from({length:12},(_,index)=>'src/dosya'+index+'.ts');
  const completed=manager.complete(foundation.id,{
   summary:'GERÇEK KANIT',output:'Kaynaklar ve testler doğrulandı.',
   coveredFragmentIds:foundation.fragments.map(fragment=>fragment.id),
   decisions,changedFiles:files,tests:[],knownIssues:[],nextNotes:[]
  });
  expect(completed.check.ok).toBe(true);
  const prepared=manager.prepare(taskByText('Karakter sistemi.',plan).id);
  for(const value of [...decisions,...files])expect(prepared.prompt).toContain(value);
 });
});

function foundationId(plan:ReturnType<typeof makePlan>):string {
 return taskByText('Altyapı kur.',plan).id;
}
