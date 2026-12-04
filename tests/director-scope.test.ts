import {describe,it,expect} from 'vitest';
import {normalizeDirectorScope,normalizeScope} from '../electron/workspace';
describe('AI plan file scope',()=>{
 it('accepts a file annotated with a symbol and deduplicates file permissions',()=>{
  expect(normalizeDirectorScope(['src/ui.js: shopHTML','src/ui.js: renderShop()','src/game.ts: Player.update','tests/'])).toEqual(['src/ui.js','src/game.ts','tests/']);
 });
 it.each(['../ui.js: shopHTML','C:/src/ui.js: shopHTML','.env: secret','src/ui.js: ../secret','src/ui.js: shopHTML; rm','src/ui.js: arbitrary description'])('rejects unsafe or ambiguous scope %s',entry=>{
  expect(()=>normalizeDirectorScope([entry])).toThrow();
 });
 it('keeps the ordinary permission validator strict',()=>{expect(()=>normalizeScope(['src/ui.js: shopHTML'])).toThrow();});
});

it('accepts ordinary project configuration paths without filename protection rules',()=>{expect(normalizeScope(['.env.example','.env','.git/config','node_modules/'])).toEqual(['.env.example','.env','.git/config','node_modules/']);expect(normalizeDirectorScope(['.git/config.js: shopHTML'])).toEqual(['.git/config.js']);});

it('full-access file hints support Windows and external project locations',()=>{expect(normalizeDirectorScope(['D:\\shared\\config.py','../shared/','.env.example'],true)).toEqual(['D:/shared/config.py','../shared/','.env.example']);});
