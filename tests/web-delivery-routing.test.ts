import {it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {ProjectOne} from '../electron/project-one';

it('sends console and runtime error repair goals through the real browser check',()=>{
 const project=path.resolve('.echo-director','web-delivery-routing',randomUUID(),'project');
 fs.mkdirSync(project,{recursive:true});
 fs.writeFileSync(path.join(project,'index.html'),'<!doctype html><html><body>game</body></html>');
 const needs=(goal:string)=>(ProjectOne.prototype as any).needsWebDelivery.call({verifyWebDelivery:()=>{},project:{path:project,profile:{kinds:[]}}},goal);
 expect(needs('Oyunun konsol hatasını düzelt')).toBe(true);
 expect(needs('JavaScript error düzelt')).toBe(true);
 expect(needs('Runtime error gider')).toBe(true);
 expect(needs('README güncelle')).toBe(false);
});
