import {describe,expect,it} from 'vitest';
import path from 'node:path';
import os from 'node:os';
import type {OpenCodeSessionRecord} from '../src/shared';
import {beginOpenCodeSession,completeOpenCodeTurn,projectSession,resetOpenCodeSession} from '../electron/opencode-session';
import {memoryKey} from '../electron/memory';

const projectA=path.join(os.tmpdir(),'echo-session-project-a');
const projectB=path.join(os.tmpdir(),'echo-session-project-b');

describe('OpenCode proje sohbeti',()=>{
 it('aynı projede aynı oturumu sürdürür ve tur sayısını artırır',()=>{
  const records:Record<string,OpenCodeSessionRecord>={};
  beginOpenCodeSession(records,projectA,'ses_a1','opencode/big-pickle','2026-01-01T00:00:00.000Z');
  beginOpenCodeSession(records,projectA,'ses_a1','opencode/big-pickle','2026-01-01T00:10:00.000Z');
  completeOpenCodeTurn(records,projectA,'ses_a1','2026-01-01T00:11:00.000Z');
  completeOpenCodeTurn(records,projectA,'ses_a1','2026-01-01T00:12:00.000Z');
  const record=projectSession(records,projectA);
  expect(record).toMatchObject({id:'ses_a1',model:'opencode/big-pickle',turns:2});
  expect(record?.updatedAt).toBe('2026-01-01T00:12:00.000Z');
  expect(Object.keys(records)).toEqual([memoryKey(projectA)]);
 });

 it('yeni projede ayrı oturum açar ve diğer projeyi etkilemez',()=>{
  const records:Record<string,OpenCodeSessionRecord>={};
  beginOpenCodeSession(records,projectA,'ses_a1','opencode/big-pickle','2026-01-01T00:00:00.000Z');
  beginOpenCodeSession(records,projectB,'ses_b1','google/gemini-3.1-flash-lite','2026-01-01T00:01:00.000Z');
  completeOpenCodeTurn(records,projectB,'ses_b1','2026-01-01T00:02:00.000Z');
  expect(projectSession(records,projectA)).toMatchObject({id:'ses_a1',turns:0});
  expect(projectSession(records,projectB)).toMatchObject({id:'ses_b1',model:'google/gemini-3.1-flash-lite',turns:1,projectPath:path.resolve(projectB)});
  expect(Object.keys(records)).toHaveLength(2);
 });

 it('yeni sohbet yalnız o projenin kaydını sıfırlar',()=>{
  const records:Record<string,OpenCodeSessionRecord>={};
  beginOpenCodeSession(records,projectA,'ses_a1','opencode/big-pickle');
  beginOpenCodeSession(records,projectB,'ses_b1','opencode/big-pickle');
  resetOpenCodeSession(records,projectA);
  expect(projectSession(records,projectA)).toBeUndefined();
  expect(projectSession(records,projectB)?.id).toBe('ses_b1');
 });

 it('aynı projede farklı oturum kimliği gelirse yeni kayıt başlatır',()=>{
  const records:Record<string,OpenCodeSessionRecord>={};
  beginOpenCodeSession(records,projectA,'ses_a1','opencode/big-pickle','2026-01-01T00:00:00.000Z');
  completeOpenCodeTurn(records,projectA,'ses_a1');
  beginOpenCodeSession(records,projectA,'ses_a2','opencode/big-pickle','2026-01-02T00:00:00.000Z');
  expect(projectSession(records,projectA)).toMatchObject({id:'ses_a2',turns:0,createdAt:'2026-01-02T00:00:00.000Z'});
 });

 it('eşleşmeyen tur kimliğini saymaz',()=>{
  const records:Record<string,OpenCodeSessionRecord>={};
  beginOpenCodeSession(records,projectA,'ses_a1','opencode/big-pickle');
  completeOpenCodeTurn(records,projectA,'ses_other');
  completeOpenCodeTurn(records,projectA,undefined);
  expect(projectSession(records,projectA)?.turns).toBe(0);
 });
});
