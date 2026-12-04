import {describe,expect,it} from 'vitest';
import {planIntelligentTasks} from '../electron/intelligent-task-planner';
import {extractUserRequirements} from '../electron/requirements-extractor';
import {buildE2EReport,realisticGameGoal,runLocalScenarios} from '../electron/e2e-verification';
import {managementE2E} from '../src/management-status';
import type {E2EEvidence} from '../electron/e2e-verification';
import type {Snapshot} from '../src/shared';

const realApp:E2EEvidence={ok:true,detail:'5/5 Electron smoke doğrulaması geçti.',source:'smoke-fixture:smoke',durationMs:12};
const releaseVerification:E2EEvidence={ok:true,detail:'PAKET 9 · 8/8 zorunlu adım',source:'release-gate: zorunlu 8 adım kaydı'};
const gitCommit:E2EEvidence={ok:true,detail:'c3e5e6ca · main · 9 dosya',source:'release-gate:commit'};
const gitPush:E2EEvidence={ok:true,detail:'main → origin',source:'release-gate:push'};
const evidence={realApp,releaseVerification,gitCommit,gitPush};

describe('PAKET 10 · uçtan uca yerel doğrulama',()=>{
 it('gerçekçi uzun oyun hedefi yüz gereksinime ayrılıp kapasiteye göre parçalanıyor',()=>{
  const goal=realisticGameGoal(),requirements=extractUserRequirements(goal);
  const plan=planIntelligentTasks(goal,{source:'unknown',contextWindow:32768,maxOutput:8192});
  expect(goal.length).toBeGreaterThan(4000);
  expect(requirements.length).toBeGreaterThanOrEqual(100);
  expect(plan.acceptable).toBe(true);
  expect(plan.tasks.length).toBeGreaterThanOrEqual(requirements.length);
  expect(plan.subGoals.length).toBeGreaterThan(1);
  expect(plan.coverage.every(item=>item.covered)).toBe(true);
 },30000);

 it('on yerel senaryo ve ilk sekiz büyük-test adımı gerçek motorlarla doğrulanıyor',async()=>{
  const local=await runLocalScenarios();
  expect(local.scenarios.map(item=>item.id)).toEqual([
   'long-request','many-requirements','missing-roadmap','minute-quota','daily-quota',
   'gateway-disconnect','wrong-output','code-error','repair-failure','app-close'
  ]);
  expect(local.scenarios.every(item=>item.ok)).toBe(true);
  expect(local.flow.map(item=>item.id)).toEqual([1,2,3,4,5,6,7,8]);
  expect(local.flow.every(item=>item.ok)).toBe(true);
  expect(local.flow.find(item=>item.id===7)?.detail).toContain('gerçek model çalıştırılmadı');
  expect(local.coverage.total).toBeGreaterThanOrEqual(100);
  expect(local.coverage.covered).toBe(local.coverage.total);
  expect(local.coverage.missingAfterRevision).toBe(0);
  expect(local.repairAttempts).toEqual({successful:1,failed:1});
  expect(local.appClose.status).toBe('Retry Pending');
 },30000);

 it('rapor on üç senaryoyu, on iki adımı ve gerçek kanıt kaynaklarını ayrı etiketliyor',async()=>{
  const report=buildE2EReport({local:await runLocalScenarios(),...evidence});
  expect(report.scenarios).toHaveLength(13);
  expect(report.flow).toHaveLength(12);
  expect(report.flow?.every(item=>item.ok)).toBe(true);
  expect(report.acceptable).toBe(true);
  expect(report.scenarios.filter(item=>item.ok)).toHaveLength(13);
  expect(report.scenarios.find(item=>item.id==='real-app')?.evidenceSource).toBe('smoke-fixture:smoke');
  expect(report.scenarios.find(item=>item.id==='git-push')?.detail).toBe('main → origin');
  expect(report.flow?.find(item=>item.id===9)?.source).toBe('smoke-fixture:smoke');
  expect(report.flow?.find(item=>item.id===10)?.source).toBe('release-gate: zorunlu 8 adım kaydı');
  expect(report.metrics.providerModelCalls).toBe(0);
  expect(report.metrics.unnecessaryModelCalls).toBe(0);
  expect(report.metrics.failedProviderModelCalls).toBe(0);
  expect(report.metrics.estimatedTokens).toBeGreaterThan(0);
  expect(report.metrics.requirementCoverageRatio).toBe(1);
  expect(report.metrics.repairSuccessRatio).toBe(0.5);
  expect(report.metrics.realAppTestRatio).toBe(1);
  expect(report.metrics.gitPublishOk).toBe(true);
  expect(JSON.stringify(report)).not.toContain('.echo-director/e2e-verification');
  expect(report.notes.join(' ')).toContain('tek başına "v0.7 tamamlandı" iddiası değildir');
 },30000);

 it('gerçek uygulama, yayın kapısı veya Git kanıtı yoksa kabul kararı vermiyor',async()=>{
  const local=await runLocalScenarios();
  expect(buildE2EReport({local,...evidence,realApp:{...realApp,ok:false}}).acceptable).toBe(false);
  expect(buildE2EReport({local,...evidence,releaseVerification:{...releaseVerification,ok:false}}).acceptable).toBe(false);
  expect(buildE2EReport({local,...evidence,gitPush:{...gitPush,ok:false}}).acceptable).toBe(false);
  const report=buildE2EReport({local,...evidence,releaseVerification:{...releaseVerification,ok:false}});
  expect(report.flow?.find(item=>item.id===10)?.ok).toBe(false);
 },30000);

 it('yönetim paneli yalnızca yazılmış rapor kaydını gösteriyor',async()=>{
  const report=buildE2EReport({local:await runLocalScenarios(),...evidence});
  expect(managementE2E({} as unknown as Snapshot)).toMatchObject({available:false,passed:0,total:0,flow:'—'});
  expect(managementE2E({e2e:report} as unknown as Snapshot)).toMatchObject({
   available:true,acceptable:true,passed:13,total:13,flow:'12/12 adım',
   git:'Commit ve push kaydı doğrulandı',flowFailures:[]
  });
 },30000);
});
