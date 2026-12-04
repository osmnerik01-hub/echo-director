import {describe,expect,it} from 'vitest';
import {
 auditRequirementCompletion,
 auditRoadmapCoverage,
 reviseRoadmapCoverage,
 type CoverageStage
} from '../electron/roadmap-coverage';
import type {UserRequirement} from '../electron/requirements-extractor';

const requirement=(id:string,text:string,index=Number(id.slice(4))):UserRequirement=>({id,text,index,fingerprint:text.toLocaleLowerCase('tr-TR')});
const stage=(id:string,goal:string,extra:Partial<CoverageStage>={}):CoverageStage=>({id,title:goal.slice(0,60),goal,status:'pending',...extra});

describe('roadmap-coverage · PAKET 3',()=>{
 it('aşamaları gereksinimlerle eşleştirir ve karşılıksız gereksinimi bulur',()=>{
  const requirements=[
   requirement('REQ-001','Karakter hareket sistemi',1),
   requirement('REQ-002','Ses efektleri',2),
   requirement('REQ-003','Kayıt sistemi',3)
  ];
  const stages=[
   stage('S1','Karakter hareket sistemi'),
   stage('S2','Ses efektleri')
  ];
  const report=auditRoadmapCoverage({originalGoal:requirements.map(item=>item.text).join('. '),requirements,stages});
  expect(report.requirements.map(item=>item.status)).toEqual(['covered','covered','missing']);
  expect(report.missingRequirementIds).toEqual(['REQ-003']);
  expect(report.acceptable).toBe(false);
 });

 it('eksik gereksinim için yerel telafi aşaması ekler',()=>{
  const requirements=[
   requirement('REQ-001','Karakter hareket sistemi',1),
   requirement('REQ-002','Kayıt sistemi',2)
  ];
  const stages=[stage('S1','Karakter hareket sistemi')];
  const revised=reviseRoadmapCoverage({originalGoal:requirements.map(item=>item.text).join('. '),requirements,stages});
  expect(revised.stages.map(item=>item.id)).toContain('COVERAGE-002');
  expect(revised.report.acceptable).toBe(true);
  expect(revised.report.revision?.addedStageIds).toEqual(['COVERAGE-002']);
  expect(revised.stages.find(item=>item.id==='COVERAGE-002')?.requirementIds).toEqual(['REQ-002']);
 });

 it('kullanıcı hedefiyle ilgisiz aşamayı kapsam dışı sayar ve kaldırır',()=>{
  const requirements=[requirement('REQ-001','Kayıt sistemi',1)];
  const stages=[stage('S1','Çevrimiçi hesap sistemi',{goal:'Kullanıcıların buluta giriş yapmasını sağla.'})];
  const first=auditRoadmapCoverage({originalGoal:'Kayıt sistemi.',requirements,stages});
  expect(first.outOfScopeStageIds).toEqual(['S1']);
  const revised=reviseRoadmapCoverage({originalGoal:'Kayıt sistemi.',requirements,stages});
  expect(revised.stages.some(item=>item.id==='S1')).toBe(false);
  expect(revised.report.acceptable).toBe(true);
  expect(revised.report.revision?.removedStageIds).toEqual(['S1']);
 });

 it('başka aşamanın bağımlılığı olan kapsam dışı aşamayı sessizce kaldırmaz',()=>{
  const requirements=[requirement('REQ-001','Kayıt sistemi',1)];
  const stages=[
   stage('S1','Çevrimiçi hesap sistemi',{goal:'Bulut girişi.'}),
   stage('S2','Kayıt sistemi',{dependsOn:['S1']})
  ];
  const revised=reviseRoadmapCoverage({originalGoal:'Kayıt sistemi.',requirements,stages});
  expect(revised.stages.some(item=>item.id==='S1')).toBe(true);
  expect(revised.report.acceptable).toBe(false);
  expect(revised.report.revision?.notes.join(' ')).toContain('bağımlılığı');
 });

 it('tamamlanma denetiminde üç durumu gerçek kanıtla ayırır',()=>{
  const requirements=[
   requirement('REQ-001','Karakter hareket sistemi',1),
   requirement('REQ-002','Ses efektleri',2),
   requirement('REQ-003','Kayıt sistemi',3)
  ];
  const stages=[
   stage('S1','Karakter hareket sistemi',{status:'completed',taskId:'T1'}),
   stage('S2','Ses efektleri',{status:'completed',taskId:'T2'}),
   stage('S3','Kayıt sistemi',{status:'pending'})
  ];
  const coverage=auditRoadmapCoverage({originalGoal:requirements.map(item=>item.text).join('. '),requirements,stages});
  const tasks=new Map([
   ['T1',{status:'Completed',applied:true,directorAssessment:{decision:'ACCEPT',criteria:[{criterion:'Hareket',passed:true,evidence:'src/player.ts: input read'}]},outputCheck:{ok:true}}],
   ['T2',{status:'Completed',applied:true,directorAssessment:{decision:'ACCEPT',criteria:[{criterion:'Ses efektleri',passed:true,evidence:'Ses efektleri'}]}}]
  ]);
  const report=auditRequirementCompletion({requirements,coverage,stages,tasks});
  expect(report.items.map(item=>item.status)).toEqual(['verified','applied-unverified','not-started']);
  expect(report.verifiedRequirementIds).toEqual(['REQ-001']);
  expect(report.appliedUnverifiedRequirementIds).toEqual(['REQ-002']);
  expect(report.notStartedRequirementIds).toEqual(['REQ-003']);
  expect(report.acceptable).toBe(false);
 });

 it('bütün gereksinimler doğrulandığında tamamlanma denetimi geçer',()=>{
  const requirements=[requirement('REQ-001','Karakter hareket sistemi',1)];
  const stages=[stage('S1','Karakter hareket sistemi',{status:'completed',taskId:'T1'})];
  const coverage=auditRoadmapCoverage({originalGoal:'Karakter hareket sistemi.',requirements,stages});
  const tasks=new Map([['T1',{status:'Completed',applied:true,directorAssessment:{decision:'ACCEPT',criteria:[{criterion:'Hareket',passed:true,evidence:'src/player.ts'}]}}]]);
  expect(auditRequirementCompletion({requirements,coverage,stages,tasks}).acceptable).toBe(true);
 });
});
