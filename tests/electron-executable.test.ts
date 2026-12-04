import {afterEach,expect,it} from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {resolveElectronExecutable} from '../scripts/electron-executable.mjs';

const temporary:string[]=[];
afterEach(()=>{for(const root of temporary.splice(0))fs.rmSync(root,{recursive:true,force:true});});

it('finds the packaged executable when the repair source has no electron package',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ed-electron-'));
 temporary.push(root);
 const appRoot=path.join(root,'resources','app'),exe=path.join(root,'ECHO DIRECTOR.exe');
 fs.mkdirSync(path.join(appRoot,'repair-source','scripts'),{recursive:true});
 fs.writeFileSync(exe,'');
 const script=path.join(appRoot,'repair-source','scripts','smoke-dashboard.mjs');
 expect(resolveElectronExecutable(pathToFileURL(script).href,appRoot)).toBe(exe);
 expect(()=>resolveElectronExecutable(pathToFileURL(script).href,undefined)).toThrow(/Electron/);
});
