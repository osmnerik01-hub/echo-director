import {expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';

const require=createRequire(import.meta.url);
const {MARKER,autoPackageName,resolveAutoPackage,isOwnedDevPackage}=require('../scripts/auto-package-target.cjs') as {
  MARKER:string;
  autoPackageName:(version:string)=>string;
  resolveAutoPackage:(root:string,version:string)=>{name:string;target:string;marker:string};
  isOwnedDevPackage:(target:string,marker:string,root:string)=>boolean;
};

it('uses a distinct, versioned development package name',()=>{
 expect(autoPackageName('0.7.0')).toBe('ECHO-DIRECTOR-0.7.0-CANLI');
 expect(()=>autoPackageName('../escape')).toThrow('Geçersiz sürüm');
 const root=path.join(os.tmpdir(),'ed-auto-'+randomUUID());
 const resolved=resolveAutoPackage(root,'0.7.0');
 expect(path.dirname(resolved.target)).toBe(path.join(root,'release'));
 expect(resolved.marker).toBe(path.join(resolved.target,'.auto-package.json'));
});

it('only allows replacing a package owned by this tool and repository',()=>{
 const root=path.join(os.tmpdir(),'ed-auto-'+randomUUID());
 const {target,marker}=resolveAutoPackage(root,'0.7.0');
 fs.mkdirSync(target,{recursive:true});
 try{
  expect(isOwnedDevPackage(target,marker,root)).toBe(false);
  fs.writeFileSync(marker,JSON.stringify({marker:MARKER,root}));
  expect(isOwnedDevPackage(target,marker,root)).toBe(true);
  expect(isOwnedDevPackage(target,marker,path.join(root,'baska'))).toBe(false);
  fs.writeFileSync(marker,JSON.stringify({marker:'biri',root}));
  expect(isOwnedDevPackage(target,marker,root)).toBe(false);
 }finally{
  fs.rmSync(root,{recursive:true,force:true});
 }
});
