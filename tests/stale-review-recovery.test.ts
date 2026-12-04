import {it,expect,vi} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {SelfHealing,type HealingHooks} from '../electron/self-healing';

it.each([false,true])('rechecks stale review evidence without requesting product repair (persistent=%s)',async persistent=>{
 const root=path.resolve('.echo-director','stale-review-tests',randomUUID());
 const message='Sonuç doğrulaması tamamlanamadı: inceleme sırasında kaynaklar değişti; güncel kontrol gerekli.';
 let attempts=0;
 const hooks:HealingHooks={busy:()=>false,automatic:()=>false,activity:()=>Date.now(),error:()=>message,model:()=>({model:'fixture',effort:'low'}),rendererReady:()=>true,recover:vi.fn(async()=>{if(++attempts===1||persistent)throw Error(message);}),checkpoint:vi.fn(async()=>{}),restart:vi.fn(),changed:vi.fn()};
 const healing=new SelfHealing(root,'worker','fixture',[],hooks);
 Object.assign(healing,{enabled:true,nonce:'fixture'});
 try{
  await (healing as any).tick();
  expect(healing.snapshot().incidents[0].status).toBe('queued');
  await (healing as any).tick();
  expect(hooks.recover).toHaveBeenCalledTimes(2);
  expect(healing.snapshot().incidents[0].status).toBe(persistent?'attention':'resolved');
  await (healing as any).tick();
  expect(hooks.recover).toHaveBeenCalledTimes(2);
  expect(fs.existsSync(path.join(root,'.self-heal/request.json'))).toBe(false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
