import {describe,expect,it} from 'vitest';
import {estimateTokens,formatTokenLimit,modelRateLimit,pruneRateEntries,quotaPause,rateUsage,rateWaitMs} from '../src/model-rate-limits';
import {OpenCodeQuotaError} from '../electron/opencode.js';

describe('free tier model rate limits',()=>{
 it('maps the same model family regardless of provider prefix',()=>{
  expect(modelRateLimit('google/gemini-3.8-flash')).toEqual({rpm:5,tpm:250000,rpd:20});
  expect(modelRateLimit('opencode/gemini-3.8-flash')).toEqual({rpm:5,tpm:250000,rpd:20});
  expect(modelRateLimit('gemini-4-hydrogen')).toEqual({rpm:5,tpm:250000,rpd:20});
  expect(modelRateLimit('google/gemini-3.5-flash-lite')).toEqual({rpm:15,tpm:250000,rpd:500});
  expect(modelRateLimit('opencode/gemini-3.1-flash-lite')).toEqual({rpm:15,tpm:250000,rpd:500});
 });

 it('leaves models without a published free tier unlimited',()=>{
  expect(modelRateLimit('opencode/big-pickle')).toBeUndefined();
  expect(modelRateLimit('opencode/minimax-m3.1-flash-free')).toBeUndefined();
 });

 it('estimates tokens conservatively from text length',()=>{
  expect(estimateTokens('')).toBe(0);
  expect(estimateTokens('a')).toBe(1);
  expect(estimateTokens('a'.repeat(3500))).toBe(1000);
  expect(estimateTokens('a'.repeat(3501))).toBe(1001);
 });

 it('formats token limits for Turkish readers',()=>{
  expect(formatTokenLimit(250000)).toBe('250.000');
  expect(formatTokenLimit(1000)).toBe('1.000');
 });
});

describe('sliding minute window pacing',()=>{
 const limit={rpm:5,tpm:250000,rpd:20};
 const now=1_000_000;

 it('starts immediately while the window has room',()=>{
  expect(rateWaitMs([],1000,limit,now)).toBe(0);
  expect(rateWaitMs([{at:now-10_000,tokens:1000}],1000,limit,now)).toBe(0);
 });

 it('waits until the oldest request leaves the window when RPM is full',()=>{
  const entries=Array.from({length:5},(_,i)=>({at:now-10_000+i,tokens:1000}));
  expect(rateWaitMs(entries,1000,limit,now)).toBe(50_000);
 });

 it('waits until enough tokens leave the window when TPM is full',()=>{
  const entries=[{at:now-30_000,tokens:240_000}];
  expect(rateWaitMs(entries,20_000,limit,now)).toBe(30_000);
 });

 it('does not pace a single turn that already exceeds TPM',()=>{
  expect(rateWaitMs([{at:now-10_000,tokens:1000}],300_000,limit,now)).toBe(0);
 });

 it('ignores expired entries and reports current usage',()=>{
  const entries=[{at:now-90_000,tokens:900_000},{at:now-5_000,tokens:12_000}];
  expect(pruneRateEntries(entries,now)).toEqual([{at:now-5_000,tokens:12_000}]);
  expect(rateUsage(entries,now)).toEqual({requests:1,tokens:12_000});
 });

 it('reserves room for the requests a whole turn is expected to make',()=>{
  const build=Array.from({length:10},(_,i)=>({at:now-20_000+i,tokens:1000}));
  // 10 kayıt + 10 rezerv = 20 > 15; en eski 5 kayıt pencereden çıkmalı.
  expect(rateWaitMs(build,1000,{rpm:15,tpm:250000,rpd:500},now,10)).toBe(40_004);
  // Tek istek için yer varken rezerv beklemesi gerekmez.
  expect(rateWaitMs([],1000,{rpm:15,tpm:250000,rpd:500},now,10)).toBe(0);
  // 10 kayıt + 1 istek = 11 ≤ 15.
  expect(rateWaitMs(build,1000,{rpm:15,tpm:250000,rpd:500},now)).toBe(0);
 });
});

describe('quota error classification',()=>{
 const minuteDetail=JSON.stringify({error:{code:429,status:'RESOURCE_EXHAUSTED',message:'Quota exceeded for GenerateRequestsPerMinutePerProjectPerModel-FreeTier.',details:[{'@type':'type.googleapis.com/google.rpc.QuotaFailure'},{'@type':'type.googleapis.com/google.rpc.RetryInfo',retryDelay:'28s'}]}});

 it('waits and retries for a minute limit, honouring the provider retry delay',()=>{
  expect(quotaPause(minuteDetail)).toEqual({kind:'minute',waitMs:29_000});
 });

 it('retries a plain 429 with the default one minute wait',()=>{
  expect(quotaPause('{"status":429,"message":"Too Many Requests"}')).toEqual({kind:'minute',waitMs:60_000});
 });

 it('honours the provider sentence "Please retry in Xs"',()=>{
  expect(quotaPause('Quota exceeded for GenerateRequestsPerMinutePerProjectPerModel-FreeTier on Free Tier. Please retry in 26.577863178s.')).toEqual({kind:'minute',waitMs:27_578});
 });

 it('does not wait for a daily limit',()=>{
  expect(quotaPause('Quota exceeded for GenerateRequestsPerDayPerProjectPerModel-FreeTier.'))
   .toEqual({kind:'day',waitMs:0});
  expect(quotaPause(JSON.stringify({error:{details:[{violations:[{quotaId:'GenerateRequestsPerDayPerProjectPerModel-FreeTier',quotaValue:'0'}]}]}})))
   .toEqual({kind:'day',waitMs:0});
 });

 it('treats an unrecognised provider error as a hard quota stop',()=>{
  expect(quotaPause('context length exceeded')).toEqual({kind:'unknown',waitMs:0});
 });

 it('carries the classification on the quota error itself',()=>{
  const error=new OpenCodeQuotaError(minuteDetail);
  expect(error).toBeInstanceOf(Error);
  expect(error.kind).toBe('minute');
  expect(error.waitMs).toBe(29_000);
  expect(error.message).toContain('kullanım sınırına ulaşıldı');
  expect(new OpenCodeQuotaError('daily limit reached').kind).toBe('day');
 });
});
