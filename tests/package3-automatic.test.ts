import {afterEach,describe,expect,it,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {Store} from '../electron/store';
import {ProjectOne} from '../electron/project-one';
import {extractUserRequirements} from '../electron/requirements-extractor';
import type {CoverageStage} from '../electron/roadmap-coverage';

const cleanups:(()=>void)[]=[];
afterEach(()=>{for(const clean of cleanups.splice(0))clean();vi.useRealTimers();});

function setup(stages:CoverageStage[]){
 vi.useFakeTimers();
 const root=path.resolve('.echo-director','package3-tests',randomUUID()),project=path.join(root,'project');
 fs.mkdirSync(path.join(project,'src'),{recursive:true});
 fs.writeFileSync(path.join(project,'src/a.js'),'source');
 const store=new Store(path.join(root,'state'));
 store.state.settings.projectPath=project;
 store.state.settings.maxAutoFixes=1;
 const manager=new ProjectOne(store,()=>{},root);
 manager.project.exists=true;
 manager.connection.limit='available';
 vi.spyOn(manager as any,'ready').mockResolvedValue(undefined);
 vi.spyOn(manager,'verifyIsolation').mockResolvedValue(true);
 const analyze=vi.spyOn(manager as any,'analyzeAutomatic').mockImplementation(async(title:unknown)=>
  String(title).includes('yol haritası')?{summary:'Yerel test yol haritası',stages}:{reached:true,summary:'Hedef doğrulandı',evidence:['src/a.js gerçek sonuç']});
 vi.spyOn(manager as any,'runDirector').mockImplementation(async()=>{
  const run=store.state.automatic!,stage=run.stages[run.current];
  return {stage:stage.title,summary:'Aşama uygulanacak',task:{title:stage.title,instruction:stage.goal,scope:stage.scope,criteria:stage.criteria},risks:[],nextTask:'',observations:[]};
 });
 const execute=vi.spyOn(manager,'continueFlow').mockImplementation(async()=>{
  const task=store.get(store.state.workflow!.taskId!);
  task.status='Completed';task.applied=true;
  task.directorAssessment={decision:'ACCEPT',summary:'Doğrulandı',reasons:[],criteria:task.criteria!.map(criterion=>({criterion,passed:true,evidence:'src/'+task.id.slice(0,8)+'.ts: gerçek test sonucu'})),repairInstruction:'',nextTask:''};
 });
 const tick=async()=>{const instance=manager as any;if(instance.autoTimer)clearTimeout(instance.autoTimer);instance.autoTimer=undefined;await instance.driveAutomatic();};
 cleanups.push(()=>manager.close());
 return {store,manager,analyze,execute,tick};
}

const features=[
 'Karakter hareket sistemi','Karakter animasyonları','Düşman yapay zekâsı','Boss savaşları',
 'Yetenek ağacı','Envanter sistemi','Ses efektleri','Kayıt sistemi','Menüler','Performans optimizasyonu',
 'Bölüm tasarımı','Harita editörü','Hikâye modu','Çok oyunculu mod','Sıralama sistemi','Başarımlar',
 'Görev günlüğü','Diyalog sistemi','Kamera sistemi','Fizik motoru','Parçacık efektleri','Gölgeler',
 'Gece gündüz döngüsü','Hava durumu','Araç kullanımı','Silah sistemleri','Zırh sistemleri','Büyü sistemi',
 'Kayıt noktaları','Otomatik kayıt','Ayarlar paneli','Klavye yeniden ataması','Gamepad desteği',
 'Erişilebilirlik seçenekleri','Yerelleştirme','Eğitim modu','Açılış sahnesi','Final sahnesi',
 'Hata ayıklama paneli','Birim testleri'
];
const bigGoal='Profesyonel bir 2D oyun geliştir: '+features.join(', ')+'. Bütün testleri yaz.';

function stagesFor(requirements:ReturnType<typeof extractUserRequirements>,count:number,groupSize=4):CoverageStage[]{
 const chunks=[];
 for(let i=0;i<count;i+=groupSize)chunks.push(requirements.slice(i,i+groupSize));
 return chunks.map((group,index)=>({
  id:'P'+(index+1),
  title:'Paket '+(index+1),
  goal:group.map(item=>item.text).join('. '),
  criteria:group.map(item=>'Kabul: '+item.text),
  scope:['src/'],
  requirementIds:group.map(item=>item.id)
 }));
}

describe('ProjectOne · v0.7 PAKET 3 gereksinim denetimi',()=>{
 it('40 gereksinimli hedefte 8 aşamalı eksik planı başlamadan yerel olarak düzeltir',async()=>{
  const requirements=extractUserRequirements(bigGoal);
  expect(requirements.length).toBeGreaterThanOrEqual(40);
  const f=setup(stagesFor(requirements,32));
  await f.manager.prepareAutomatic(bigGoal,'roadmap');
  const run=f.store.state.automatic!;
  expect(run.phase).toBe('awaiting');
  expect(run.stages.length).toBeGreaterThan(8);
  expect(run.coverage?.acceptable).toBe(true);
  expect(run.coverage?.revision?.addedStageIds.length).toBeGreaterThan(0);
  const mapped=new Set(run.stages.flatMap(stage=>stage.requirementIds??[]));
  expect(requirements.every(item=>mapped.has(item.id))).toBe(true);
  expect(f.analyze).toHaveBeenCalledTimes(1);
  expect(f.execute).not.toHaveBeenCalled();
 });

 it('kapsam dışı aşamayı başlangıçtan önce kaldırır ve boş kalan gereksinimi telafi eder',async()=>{
  const requirements=extractUserRequirements('Kayıt sistemi. Karakter hareket sistemi. Ses efektleri.');
  const f=setup([
   {id:'S1',title:'Çevrimiçi hesap sistemi',goal:'Kullanıcıların buluta giriş yapmasını sağla.',scope:['src/'],criteria:['Bulut girişi çalışır']},
   ...stagesFor(requirements.slice(1),2,1)
  ]);
  await f.manager.prepareAutomatic(requirements.map(item=>item.text).join('. '),'roadmap');
  const run=f.store.state.automatic!;
  expect(run.phase).toBe('awaiting');
  expect(run.stages.some(stage=>stage.title.includes('Çevrimiçi hesap'))).toBe(false);
  expect(run.coverage?.revision?.notes.join(' ')).toContain('telafi');
  expect(run.stages.flatMap(stage=>stage.requirementIds??[])).toContain(requirements[0]!.id);
 });

 it('doğrulanmamış gereksinim varsa son model incelemesine geçmeden engeller',async()=>{
  const requirements=extractUserRequirements('Altyapı kur. Karakter hareket sistemi. Ses efektleri.');
  const f=setup(stagesFor(requirements,3,1));
  f.execute.mockImplementation(async()=>{
   const task=f.store.get(f.store.state.workflow!.taskId!);
   task.status='Completed';task.applied=true;
   task.directorAssessment={decision:'ACCEPT',summary:'Kopya kanıt',reasons:[],criteria:task.criteria!.map(criterion=>({criterion,passed:true,evidence:criterion})),repairInstruction:'',nextTask:''};
  });
  await f.manager.prepareAutomatic(requirements.map(item=>item.text).join('. '),'roadmap');
  await f.manager.startAutomatic();
  await f.tick();await f.tick();await f.tick();
  await f.manager.startAutomatic();
  await f.tick();await f.tick();
  const run=f.store.state.automatic!;
  expect(run.current).toBe(3);
  expect(run.phase).toBe('blocked');
  expect(run.completionAudit?.acceptable).toBe(false);
  expect(run.completionAudit?.appliedUnverifiedRequirementIds.length).toBeGreaterThan(0);
  expect(run.summary).toContain('Gereksinim denetimi başarısız');
  expect(f.analyze).toHaveBeenCalledTimes(1);
 });

 it('bütün gereksinimler gerçek kanıtla doğrulandığında sonucu tamamlar',async()=>{
  const requirements=extractUserRequirements('Altyapı kur. Karakter hareket sistemi. Ses efektleri.');
  const f=setup(stagesFor(requirements,3,1));
  await f.manager.prepareAutomatic(requirements.map(item=>item.text).join('. '),'roadmap');
  await f.manager.startAutomatic();
  await f.tick();await f.tick();await f.tick();
  await f.manager.startAutomatic();
  await f.tick();await f.tick();
  const run=f.store.state.automatic!;
  expect(run.current).toBe(3);
  expect(run.completionAudit?.acceptable).toBe(true);
  expect(run.phase).toBe('completed');
  expect(f.analyze).toHaveBeenCalledTimes(2);
 });
});
