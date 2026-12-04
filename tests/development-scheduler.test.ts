import {afterEach,describe,expect,it,vi} from 'vitest';
import {initialState} from '../electron/store';
import {DevelopmentScheduler,effectivePriority,type SchedulerHost} from '../electron/development-scheduler';
import {OpenCodeProviderUnavailableError} from '../electron/opencode';
import type {GatewayQuotaView,State} from '../src/shared';

const minute=60_000;
const day=24*60*60_000;
const now=Date.parse('2026-11-22T10:00:00.000Z');
afterEach(()=>{vi.useRealTimers();});

function host(){let saves=0;const state:State=initialState();const value:SchedulerHost={state,save(){saves++;}};return {host:value,state,saves:()=>saves};}
function quota(overrides:Partial<GatewayQuotaView>={}):GatewayQuotaView {
 return {
  rpm:null,tpm:null,rpd:null,tpd:null,concurrent:null,
  inputTokens:32768,outputTokens:8192,contextWindow:32768,
  inputReservation:null,outputReservation:null,quotaWaitMs:null,
  source:'unknown',reservationSource:'unknown',...overrides
 };
}

describe('DevelopmentScheduler · PAKET 5',()=>{
 it('işleri kalıcı duruma yazar ve yeniden açılışta yarım kalan işi kurtarır',async()=>{
  const f=host(),scheduler=new DevelopmentScheduler(f.host,async()=>undefined);
  const job=scheduler.enqueue({projectPath:'/p',goal:'Kaynak değişikliği',kind:'activeStage'},now);
  expect(job.status).toBe('Queued');
  expect(f.saves()).toBeGreaterThan(0);
  await scheduler.admit(job.id,now);
  const recovered=new DevelopmentScheduler(f.host,async()=>undefined);
  recovered.recover(now+1000);
  const saved=recovered.find(job.id)!;
  expect(saved.status).toBe('Retry Pending');
  expect(saved.reservation?.releasedAt).toBeTruthy();
  expect(recovered.snapshot().jobs).toHaveLength(1);
 });

 it('öncelik yaşlandırmasıyla uzun bekleyen arka plan işini öne alır',()=>{
  const f=host(),scheduler=new DevelopmentScheduler(f.host,async()=>undefined);
  const verification=scheduler.enqueue({projectPath:'/p',goal:'Doğrulama',kind:'verification'},now);
  const background=scheduler.enqueue({projectPath:'/p',goal:'Arka plan analizi',kind:'background'},now-120*minute);
  expect(effectivePriority(background,now)).toBeGreaterThan(effectivePriority(verification,now));
  expect(scheduler.next(now)?.id).toBe(background.id);
 });

 it('Gateway remaining=0 ve quota-wait başlığıyla isteği göndermeden bekler',async()=>{
  const f=host(),gateway=quota({rpm:60,tpm:1_000_000,rpd:1000,tpd:1000,concurrent:2,rpmRemaining:0,tpmRemaining:1000,rpdRemaining:10,tpdRemaining:10,concurrentInUse:0,quotaWaitMs:1500,reservationSource:'gateway-headers'});
  const scheduler=new DevelopmentScheduler(f.host,async()=>gateway);
  const job=scheduler.enqueue({projectPath:'/p',goal:'Kısa metin',kind:'simple-text'},now);
  const decision=await scheduler.admit(job.id,now);
  expect(decision.allowed).toBe(false);
  expect(decision.waitUntil).toBe(now+1500);
  expect(decision.reason).toMatch(/rpm/);
  expect(scheduler.find(job.id)?.status).toBe('Waiting for Quota');
 });

 it('Gateway atomik rezervasyon kimliği varsa gerçek onayı kullanır',async()=>{
  const f=host(),gateway=quota({rpmRemaining:0,reservationId:'gw-reservation-1',reservationSource:'gateway-headers'});
  const scheduler=new DevelopmentScheduler(f.host,async()=>gateway);
  const job=scheduler.enqueue({projectPath:'/p',goal:'Kritik onarım',kind:'criticalRepair'},now);
  const decision=await scheduler.admit(job.id,now);
  expect(decision.allowed).toBe(true);
  expect(decision.reservation?.atomic).toBe(true);
  expect(decision.reservation?.gatewayRequestId).toBe('gw-reservation-1');
 });

 it('eşzamanlılık ve token kotasını gönderim öncesinde rezerve eder',async()=>{
  const f=host(),gateway=quota({tpm:100,tpmRemaining:40,concurrent:2,concurrentInUse:2,reservationSource:'gateway-headers'});
  const scheduler=new DevelopmentScheduler(f.host,async()=>gateway);
  const job=scheduler.enqueue({projectPath:'/p',goal:'Küçük görev',kind:'small-code',inputTokens:25,outputTokens:20},now);
  const decision=await scheduler.admit(job.id,now);
  expect(decision.allowed).toBe(false);
  expect(decision.reason).toMatch(/eşzamanlılık/);
  expect(decision.reason).toMatch(/tpm/);
 });

 it('429 Retry-After değerini tam olarak uygular',async()=>{
  const f=host(),scheduler=new DevelopmentScheduler(f.host,async()=>undefined);
  const job=scheduler.enqueue({projectPath:'/p',goal:'Kısa görev',kind:'simple-text'},now);
  await scheduler.admit(job.id,now);
  scheduler.fail(job.id,{message:'429 Too Many Requests',code:'QUOTA_EXCEEDED',status:429,retryAt:now+42_000},now);
  const saved=scheduler.find(job.id)!;
  expect(saved.status).toBe('Retry Pending');
  expect(saved.availableAt).toBe(now+42_000);
  expect(saved.failureKind).toBe('minute-quota');
  expect(saved.reservation?.releasedAt).toBeTruthy();
 });

 it('günlük kotada Retry-After yoksa günlük yenilenmeye kadar bekler',async()=>{
  const f=host(),scheduler=new DevelopmentScheduler(f.host,async()=>undefined);
  const job=scheduler.enqueue({projectPath:'/p',goal:'Günlük kota testi',kind:'simple-text'},now);
  await scheduler.admit(job.id,now);
  scheduler.fail(job.id,{message:'QUOTA_EXCEEDED',code:'QUOTA_EXCEEDED',status:429,constraints:['rpd']},now);
  const saved=scheduler.find(job.id)!;
  expect(saved.failureKind).toBe('daily-quota');
  expect(saved.availableAt).toBe(now+day);
 });

 it('bozuk çıktı veya erişim hatasında aynı isteği yeniden denemez',async()=>{
  const f=host(),scheduler=new DevelopmentScheduler(f.host,async()=>undefined);
  const job=scheduler.enqueue({projectPath:'/p',goal:'Şema doğrulaması',kind:'verification'},now);
  await scheduler.admit(job.id,now);
  scheduler.fail(job.id,new Error('Invalid JSON output'),now);
  const saved=scheduler.find(job.id)!;
  expect(saved.status).toBe('Failed');
  expect(saved.failureKind).toBe('wrong-output');
  expect(saved.finishedAt).toBeTruthy();
 });

 it('502/provider unavailability is terminal and is never requeued',async()=>{
  const f=host(),scheduler=new DevelopmentScheduler(f.host,async()=>undefined);
  const job=scheduler.enqueue({projectPath:'/p',goal:'Sağlayıcı isteği',kind:'activeStage'},now);
  await scheduler.admit(job.id,now);
  scheduler.fail(job.id,new OpenCodeProviderUnavailableError('status:502 PROVIDER_UNAVAILABLE'),now);
  const saved=scheduler.find(job.id)!;
  expect(saved.status).toBe('Failed');
  expect(saved.failureKind).toBe('provider-unavailable');
  expect(saved.finishedAt).toBeTruthy();
  expect(scheduler.tick(now+120_000)).toBe(false);
  expect(scheduler.find(job.id)?.status).toBe('Failed');
 });

 it('süresi dolan kota beklemesini otomatik olarak kuyruğa alır',async()=>{
  const f=host(),scheduler=new DevelopmentScheduler(f.host,async()=>undefined);
  const job=scheduler.enqueue({projectPath:'/p',goal:'Bekleyen istek',kind:'background',availableAt:now+5000},now);
  await scheduler.admit(job.id,now);
  expect(scheduler.find(job.id)?.status).toBe('Waiting for Quota');
  expect(scheduler.tick(now+5000)).toBe(true);
  expect(scheduler.find(job.id)?.status).toBe('Queued');
 });

 it('aynı model için açık kota beklemesi varsa yeni isteği göndermez',async()=>{
  const f=host(),scheduler=new DevelopmentScheduler(f.host,async()=>undefined);
  const first=scheduler.enqueue({projectPath:'/p',goal:'İlk istek',kind:'simple-text',modelId:'gemini'},now);
  await scheduler.admit(first.id,now);
  scheduler.fail(first.id,{message:'QUOTA_EXCEEDED',code:'QUOTA_EXCEEDED',status:429,constraints:['rpd']},now);
  const second=scheduler.enqueue({projectPath:'/p',goal:'İkinci istek',kind:'simple-text',modelId:'gemini'},now);
  const decision=await scheduler.admit(second.id,now);
  expect(decision.allowed).toBe(false);
  expect(decision.waitUntil).toBe(now+day);
  expect(decision.reason).toMatch(/kota beklemesi/);
  expect(scheduler.find(second.id)?.status).toBe('Waiting for Quota');
 });

 it('Gateway kota verisi yoksa sınır uydurmaz ve bilinmeyen rezervasyon kaydeder',async()=>{
  const f=host(),scheduler=new DevelopmentScheduler(f.host,async()=>undefined);
  const job=scheduler.enqueue({projectPath:'/p',goal:'Bilinmeyen kapasite',kind:'general'},now);
  const decision=await scheduler.admit(job.id,now);
  expect(decision.allowed).toBe(true);
  expect(decision.reservation).toMatchObject({rpm:null,tpm:null,rpd:null,tpd:null,concurrent:null,source:'unknown',atomic:false});
  expect(decision.warnings.join(' ')).toMatch(/tahmin edilmedi/);
 });
});
