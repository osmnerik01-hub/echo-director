import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it} from 'vitest';
import {HealingPanel} from '../src/healing-panel';
import type {Snapshot} from '../src/shared';

it.each(['director-feature','director-report'])('makes %s requests collapsible while keeping unfinished requests visible',source=>{
 const statuses=['resolved','queued','recovering','repair-requested','attention','waiting-credits'];
 const data={state:{settings:{selfImprovementEnabled:true}},healing:{enabled:false,status:null,incidents:statuses.map(status=>({id:status,at:'2026-11-10T12:00:00Z',source,status,message:`Request ${status}`,detail:`Evidence ${status}`}))}} as unknown as Snapshot;
 const html=renderToStaticMarkup(createElement(HealingPanel,{data,action:async()=>{}}));
 const list=html.match(/<ol aria-label="Director istekleri">([\s\S]*?)<\/ol>/)![1];
 const items=[...list.matchAll(/<li><details([^>]*)><summary>([\s\S]*?)<\/summary>([\s\S]*?)<\/details><\/li>/g)];
 expect(items).toHaveLength(statuses.length);
 items.forEach((item,index)=>{
  expect(item[1].includes('open=""')).toBe(statuses[index]!=='resolved');
  expect(item[2]).toContain(source==='director-feature'?'Yeni özellik':'Director hatası');
  expect(item[3]).toContain(`Request ${statuses[index]}`);
  expect(item[3]).toContain(`Evidence ${statuses[index]}`);
 });
 expect(items[0][2]).toContain('Tamamlandı');
 expect(items[4][3]).toContain('Bu isteği yeniden dene');
});
