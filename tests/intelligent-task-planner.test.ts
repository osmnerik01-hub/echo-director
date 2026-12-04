import {describe,expect,it} from 'vitest';
import {
 estimateTokens,
 extractRequirements,
 logicalUnits,
 planIntelligentTasks,
 splitRequirementText,
 verifyTaskOutput
} from '../electron/intelligent-task-planner';

const bigGoal=`Baştan sona profesyonel bir 2D aksiyon oyunu geliştir. Karakter sistemi, animasyonlar, düşman yapay zekâsı, bölüm tasarımı, boss savaşları, yetenek ağacı, envanter, ses efektleri, kayıt sistemi, menüler, performans optimizasyonu ve bütün testleri eksiksiz oluştur.`;

describe('intelligent-task-planner',()=>{
 it('orijinal isteği değiştirmeden saklar ve bütün gereksinimleri benzersiz kimliklerle çıkarır',()=>{
  const plan=planIntelligentTasks(bigGoal,{source:'gateway',contextWindow:8192,maxOutput:2048,modelId:'model-1'});
  expect(plan.originalGoal).toBe(bigGoal);
  expect(plan.requirements.length).toBeGreaterThanOrEqual(12);
  expect(new Set(plan.requirements.map(item=>item.id)).size).toBe(plan.requirements.length);
  expect(plan.requirements.map(item=>item.text)).toContain('Karakter sistemi');
  expect(plan.requirements.find(item=>item.text==='Karakter sistemi')?.category).toBe('gameplay');
  expect(plan.requirements.map(item=>item.text)).toContain('düşman yapay zekâsı');
  expect(plan.requirements.map(item=>item.text)).toContain('bütün testleri eksiksiz oluştur.');
  expect(plan.coverage.every(item=>item.covered)).toBe(true);
 });

 it('dört seviyeli hiyerarşi ve bağımlılık sırası üretir',()=>{
  const plan=planIntelligentTasks('Altyapı kur. Karakter sistemi. Düşman yapay zekâsı. Bütün testleri yaz. Git commit at.',{source:'gateway',contextWindow:8192,maxOutput:2048});
  expect(plan.subGoals.length).toBeGreaterThan(1);
  expect(plan.mainGoal.id).toBe('MAIN');
  expect(plan.mainGoal.subGoalIds).toEqual(plan.subGoals.map(subGoal=>subGoal.id));
  expect(plan.tasks.length).toBe(plan.requirements.length);
  expect(new Set(plan.order).size).toBe(plan.tasks.length);
  expect(plan.order.every(id=>plan.tasks.some(task=>task.id===id))).toBe(true);
  const foundation=plan.subGoals.find(subGoal=>subGoal.category==='foundation')!;
  const ai=plan.subGoals.find(subGoal=>subGoal.category==='ai')!;
  const quality=plan.subGoals.find(subGoal=>subGoal.category==='quality')!;
  expect(foundation.dependsOn).toEqual([]);
  expect(ai.dependsOn).toContain(foundation.id);
  expect(quality.dependsOn).toContain(ai.id);
  const position=(id:string)=>plan.order.indexOf(id);
  expect(position(plan.tasks.find(task=>task.subGoalId===foundation.id)!.id)).toBeLessThan(position(plan.tasks.find(task=>task.subGoalId===ai.id)!.id));
  expect(position(plan.tasks.find(task=>task.subGoalId===ai.id)!.id)).toBeLessThan(position(plan.tasks.find(task=>task.subGoalId===quality.id)!.id));
 });

 it('üst alt hedefin bütün görevlerini bağımlılık olarak taşır',()=>{
  const plan=planIntelligentTasks('Altyapı kur. Mimari kur. Karakter sistemi. Düşman yapay zekâsı.',{source:'gateway',contextWindow:8192,maxOutput:2048});
  const foundation=plan.subGoals.find(subGoal=>subGoal.category==='foundation')!;
  const gameplay=plan.subGoals.find(subGoal=>subGoal.category==='gameplay')!;
  const ai=plan.subGoals.find(subGoal=>subGoal.category==='ai')!;
  const aiTask=plan.tasks.find(task=>task.subGoalId===ai.id)!;
  expect(foundation.taskIds.length).toBeGreaterThan(1);
  expect(aiTask.dependsOn).toEqual(expect.arrayContaining([...foundation.taskIds,...gameplay.taskIds]));
 });

 it('kod bloklarını dil ve kapanış fence ile koruyarak böler',()=>{
  const block='```ts\nconst a = 1;\nconst b = 2;\nconst c = 3;\n```';
  const parts=splitRequirementText(block,12);
  expect(parts.length).toBeGreaterThan(1);
  for(const part of parts){
   expect(part.startsWith('```ts')).toBe(true);
   expect(part.trimEnd().endsWith('```')).toBe(true);
  }
  expect(parts.join('\n')).toContain('const a = 1;');
  expect(parts.join('\n')).toContain('const c = 3;');
 });

 it('mantıksal birimleri cümle ve kod bloklarına göre ayırır',()=>{
  const units=logicalUnits('İlk cümle. İkinci cümle. ```json\n{"a":1}\n```');
  expect(units).toEqual(['İlk cümle.','İkinci cümle.','```json\n{"a":1}\n```']);
 });

 it('küçük kapasitede daha çok görev üretir ve kaynak gereksinimi promptta tam tutar',()=>{
  const longRequirement='Uzun teknik gereksinim '+Array.from({length:300},(_,index)=>`parca${index}`).join(' ');
  const small=planIntelligentTasks(longRequirement,{source:'gateway',contextWindow:2048,maxOutput:512});
  const large=planIntelligentTasks(longRequirement,{source:'gateway',contextWindow:65536,maxOutput:16384});
  expect(small.tasks.length).toBeGreaterThan(large.tasks.length);
  expect(small.warnings.some(warning=>warning.includes('parçaya bölündü'))).toBe(true);
  for(const task of small.tasks){
   expect(task.prompt).toContain('KAYNAK GEREKSİNİM');
   expect(task.prompt).toContain('parca');
   expect(task.estimatedInputTokens).toBeLessThanOrEqual(small.budgets.inputTokens);
   expect(task.estimatedOutputTokens).toBeLessThanOrEqual(small.budgets.outputTokens);
  }
  expect(small.coverage.every(item=>item.covered)).toBe(true);
 });

 it('bilinmeyen kapasitede uydurma sınır kullanmaz ve uyarı verir',()=>{
  const plan=planIntelligentTasks('Karakter sistemi.',{source:'unknown'});
  expect(plan.capacity.source).toBe('unknown');
  expect(plan.warnings.some(warning=>warning.includes('Gateway kapasitesi bilinmiyor'))).toBe(true);
  expect(plan.budgets.inputTokens).toBe(4000);
  expect(plan.budgets.outputTokens).toBe(1000);
 });

 it('kesik çıktı ve eksik gereksinimi başarısız sayar',()=>{
  const plan=planIntelligentTasks('Karakter sistemi. Bütün testleri yaz.',{source:'gateway',contextWindow:8192,maxOutput:2048});
  const task=plan.tasks.find(item=>item.requirementIds.some(id=>plan.requirements.find(req=>req.id===id)?.text.startsWith('Karakter sistemi')))!;
  const missing=verifyTaskOutput(plan,task.id,'Başka bir şey yapıldı.');
  expect(missing.ok).toBe(false);
  expect(missing.missingRequirementIds).toContain(task.requirementIds[0]);
  const truncated=verifyTaskOutput(plan,task.id,'Karakter sistemi ```ts\nconst a = 1;');
  expect(truncated.truncated).toBe(true);
  expect(truncated.ok).toBe(false);
  const accepted=verifyTaskOutput(plan,task.id,'Karakter sistemi. tamamlandı.');
  expect(accepted.ok).toBe(true);
  const closedCode=verifyTaskOutput(plan,task.id,'Karakter sistemi. ```ts\nconst a = 1;\n```');
  expect(closedCode.ok).toBe(true);
  const brokenJson=verifyTaskOutput(plan,task.id,'Karakter sistemi. {"a": }');
  expect(brokenJson.malformedJson).toBe(true);
  expect(brokenJson.ok).toBe(false);
 });

 it('kapasiteye sığmayan planı kabul edilemez olarak işaretler',()=>{
  const plan=planIntelligentTasks('Altyapı kur. '+('A'.repeat(2000))+'. Bütün testleri yaz.',{source:'gateway',contextWindow:2048,maxOutput:256});
  expect(plan.acceptable).toBe(false);
  expect(plan.warnings.some(warning=>warning.includes('prompt kapasiteye sığmadı'))).toBe(true);
 });

 it('bölünmüş görevin çıktısı yalnızca kendi parçasıyla doğrulanır',()=>{
  const text='Uzun teknik gereksinim '+Array.from({length:300},(_,index)=>`parca${index}`).join(' ');
  const plan=planIntelligentTasks(text,{source:'gateway',contextWindow:2048,maxOutput:512});
  const task=plan.tasks[0]!,fragment=task.fragments[0]!.text;
  expect(plan.tasks.length).toBeGreaterThan(1);
  const check=verifyTaskOutput(plan,task.id,fragment+' tamamlandı.');
  expect(check.missingRequirementIds).toEqual([]);
  expect(check.ok).toBe(true);
 });

 it('hedef içindeki kod bloklarını tek mantıksal gereksinim olarak korur',()=>{
  const goal='Altyapı kur.\n```ts\nfunction f() {\n  return 1;\n}\n```\nBütün testleri yaz.';
  const plan=planIntelligentTasks(goal,{source:'gateway',contextWindow:8192,maxOutput:2048});
  expect(plan.requirements.some(item=>item.text==='```ts\nfunction f() {\n  return 1;\n}\n```')).toBe(true);
  expect(plan.requirements.some(item=>item.text==='function f() {')).toBe(false);
  expect(plan.acceptable).toBe(true);
  expect(plan.coverage.every(item=>item.covered)).toBe(true);
 });

 it('masaüstü noktalama ve fazla kapanış doğrulamayı bozmaz',()=>{
  const plan=planIntelligentTasks('Karakter sistemi.',{source:'gateway',contextWindow:8192,maxOutput:2048});
  const task=plan.tasks[0]!;
  expect(verifyTaskOutput(plan,task.id,'Karakter sistemi. Notlar:').ok).toBe(true);
  const extra=verifyTaskOutput(plan,task.id,'Karakter sistemi. {"a":1}}');
  expect(extra.malformedJson).toBe(true);
  const apostrophePlan=planIntelligentTasks("Sistem'in durumu.",{source:'gateway',contextWindow:8192,maxOutput:2048});
  expect(verifyTaskOutput(apostrophePlan,apostrophePlan.tasks[0]!.id,"Sistem'in durumu.").ok).toBe(true);
 });

 it('token tahmini boş metin için en az bir döndürür',()=>{
  expect(estimateTokens('')).toBe(1);
  expect(estimateTokens('a'.repeat(400))).toBeGreaterThan(estimateTokens('a'.repeat(100)));
 });

 it('gereksinim çıkarma listeleri, cümleleri ve "ve" bağlaçlarını korur',()=>{
  const requirements=extractRequirements('- Karakter hareket sistemi\n- Karakter animasyonları\n1. Düşman yapay zekâsı\n2. Boss savaşları');
  expect(requirements.map(item=>item.text)).toEqual(['Karakter hareket sistemi','Karakter animasyonları','Düşman yapay zekâsı','Boss savaşları']);
  const combined=extractRequirements('Envanter, ses efektleri ve kayıt sistemi.');
  expect(combined.map(item=>item.text)).toEqual(['Envanter','ses efektleri','kayıt sistemi.']);
 });

 it('dengeli kod bloklarını bölünce her parça kendi başına doğrulanabilir',()=>{
  const body=Array.from({length:12},(_,index)=>`function step${index}() {\n  const first${index} = ${index};\n  const second${index} = first${index} + 1;\n  return second${index};\n}`).join('\n\n');
  const goal='Altyapı kur.\n```ts\n'+body+'\n```\nBütün testleri yaz.';
  const plan=planIntelligentTasks(goal,{source:'gateway',contextWindow:8192,maxOutput:512});
  expect(plan.acceptable).toBe(true);
  const codeTasks=plan.tasks.filter(task=>task.fragments.some(fragment=>fragment.text.startsWith('```')));
  expect(codeTasks.length).toBeGreaterThan(1);
  for(const task of codeTasks){
   const fragment=task.fragments.find(item=>item.text.startsWith('```'))!;
   const check=verifyTaskOutput(plan,task.id,fragment.text+'\n tamamlandı.');
   expect(check.truncated).toBe(false);
   expect(check.malformedJson).toBe(false);
   expect(check.ok).toBe(true);
  }
 });

 it('tek parça halinde bölünemeyen kod bloğunu kabul edilemez sayar',()=>{
  const body='function draw() {\n'+Array.from({length:40},(_,index)=>`  const v${index} = ${index};`).join('\n')+'\n}';
  const plan=planIntelligentTasks('Altyapı kur.\n```ts\n'+body+'\n```',{source:'gateway',contextWindow:2048,maxOutput:512});
  expect(plan.acceptable).toBe(false);
  expect(plan.warnings.some(warning=>/kapasite aşıldı/.test(warning))).toBe(true);
 });

 it('dört backtickli kod bloğunu tek gereksinim olarak korur',()=>{
  const block='````ts\nconst x = 1;\n````';
  const requirements=extractRequirements(block);
  expect(requirements).toHaveLength(1);
  expect(requirements[0]!.text).toBe(block);
 });

 it('uzun hedefte özet yerine orijinal metnin başlangıcını gösterir',()=>{
  const longGoal='Altyapı kur. '+('A'.repeat(2600))+'. Bütün testleri yaz.';
  const plan=planIntelligentTasks(longGoal,{source:'gateway',contextWindow:2048,maxOutput:512});
  expect(plan.tasks.length).toBeGreaterThan(0);
  expect(plan.tasks[0]!.prompt).toContain('ANA HEDEF KISA YÖNLENDİRME');
  expect(plan.tasks[0]!.prompt).toContain(longGoal.slice(0,80));
  expect(plan.tasks[0]!.prompt).not.toContain('ANA HEDEF İLK CÜMLE');
 });

 it('tek tırnak içindeki süslü parantezi dengesiz kod sanıp planı reddetmez',()=>{
  const goal="engine.js:48 Uncaught SyntaxError: Unexpected token '{'\n:51026/favicon.ico:1  Failed to load resource: the server responded with a status of 404 (Not Found)";
  const plan=planIntelligentTasks(goal,{source:'gateway',contextWindow:8192,maxOutput:512});
  expect(plan.acceptable).toBe(true);
  expect(plan.warnings.some(warning=>/dengeli sınırda bölünemedi|kapasite aşıldı/.test(warning))).toBe(false);
  expect(plan.tasks.length).toBeGreaterThan(0);
 });

 it('string ve template literal içindeki parantezleri doğrularken kod bloğunu bozmaz',()=>{
  const goal="Konsol hatasını düzelt.\n```js\nconst open = '{';\nconst close = `}`;\nconsole.log(open + close);\n```";
  const plan=planIntelligentTasks(goal,{source:'gateway',contextWindow:8192,maxOutput:512});
  expect(plan.acceptable).toBe(true);
  const task=plan.tasks.find(item=>item.fragments.some(fragment=>fragment.text.startsWith('```')))!;
  const fragment=task.fragments.find(item=>item.text.startsWith('```'))!;
  expect(verifyTaskOutput(plan,task.id,fragment.text+'\n tamamlandı.').ok).toBe(true);
 });
});
