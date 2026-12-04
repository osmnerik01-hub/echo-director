import {describe,it,expect} from 'vitest';
import {randomUUID} from 'node:crypto';
import {compactState,STATE_LIMITS} from '../electron/state-compaction';

const task=(overrides:Record<string,unknown>={})=>({
  id:randomUUID(),
  title:'görev',
  status:'Completed',
  prompt:'istem',
  logs:[],
  history:[],
  changes:[],
  results:[],
  ...overrides,
});

describe('durum sıkıştırma',()=>{
 it('tamamlanmış görevin büyük alanlarını sınırlar',()=>{
  const compacted=compactState({
   tasks:[task({
    prompt:'p'.repeat(STATE_LIMITS.promptChars+1000),
    logs:Array.from({length:STATE_LIMITS.taskLogs+50},()=>({at:'',kind:'test',text:'l'.repeat(STATE_LIMITS.logChars+10)})),
    history:Array.from({length:STATE_LIMITS.taskHistory+5},()=>({at:'',phase:'Review',detail:'h'})),
    changes:Array.from({length:STATE_LIMITS.taskChanges+5},()=>({path:'a.ts',kind:'modified',unexpected:false,preview:'c'.repeat(STATE_LIMITS.changePreview+10)})),
    results:Array.from({length:STATE_LIMITS.taskResults+5},()=>({name:'test',detail:'r'.repeat(STATE_LIMITS.resultDetail+10)})),
   })],
   chat:Array.from({length:STATE_LIMITS.chatMessages+5},()=>({id:randomUUID(),projectPath:'p',role:'user',text:'m'.repeat(STATE_LIMITS.chatChars+10),at:''})),
  } as any);
  const saved=compacted.tasks[0];
  expect(saved.prompt.length).toBeLessThanOrEqual(STATE_LIMITS.promptChars+60);
  expect(saved.logs).toHaveLength(STATE_LIMITS.taskLogs);
  expect(saved.logs[0].text.length).toBeLessThanOrEqual(STATE_LIMITS.logChars+60);
  expect(saved.history).toHaveLength(STATE_LIMITS.taskHistory);
  expect(saved.changes).toHaveLength(STATE_LIMITS.taskChanges);
  expect(saved.changes[0].preview.length).toBeLessThanOrEqual(STATE_LIMITS.changePreview+60);
  expect(saved.results).toHaveLength(STATE_LIMITS.taskResults);
  expect(saved.results[0].detail.length).toBeLessThanOrEqual(STATE_LIMITS.resultDetail+60);
  expect(compacted.chat).toHaveLength(STATE_LIMITS.chatMessages);
  expect(compacted.chat[0].text.length).toBeLessThanOrEqual(STATE_LIMITS.chatChars+60);
 });

 it('aktif görevin istemini ve günlüklerini kırpmaz',()=>{
  const active=task({
   status:'Running',
   prompt:'x'.repeat(STATE_LIMITS.promptChars+5000),
   logs:Array.from({length:STATE_LIMITS.taskLogs+100},()=>({at:'',kind:'test',text:'y'.repeat(STATE_LIMITS.logChars+500)})),
  });
  const compacted=compactState({tasks:[active]} as any);
  expect(compacted.tasks[0].prompt).toHaveLength(STATE_LIMITS.promptChars+5000);
  expect(compacted.tasks[0].logs).toHaveLength(STATE_LIMITS.taskLogs+100);
 });

 it('görev listesini sınırlarken yeni ve referanslı görevleri korur',()=>{
  const tasks=Array.from({length:STATE_LIMITS.tasks+5},(_,index)=>task({id:`id-${index}`}));
  const referenced=tasks[STATE_LIMITS.tasks+2];
  const compacted=compactState({tasks,workflow:{taskId:referenced.id}} as any);
  expect(compacted.tasks).toHaveLength(STATE_LIMITS.tasks+1);
  expect(compacted.tasks.some((item:any)=>item.id===referenced.id)).toBe(true);
  expect(compacted.tasks.some((item:any)=>item.id==='id-0')).toBe(true);
  expect(compacted.tasks.some((item:any)=>item.id===`id-${STATE_LIMITS.tasks+3}`)).toBe(false);
 });
});
