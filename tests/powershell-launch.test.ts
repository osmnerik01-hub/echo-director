import {expect,it,vi} from 'vitest';
import path from 'node:path';

vi.mock('node:child_process',async importOriginal=>{
 const actual=await importOriginal<typeof import('node:child_process')>();
 const {promisify}=await import('node:util');
 const execFile=Object.assign(vi.fn(),{[promisify.custom]:async()=>({stdout:'',stderr:''})});
 return {...actual,execFile};
});

import {resolveLaunchCommand} from '../electron/project-runner';

it('runs relative and absolute PowerShell script paths through -File with literal arguments',async()=>{
 const cwd=process.cwd(),relative='scripts/start local.PS1',absolute=path.resolve(cwd,relative);
 for(const script of [relative,absolute]){
  const args=['-Project','App with spaces.csproj','a&b;$(literal)'];
  const resolved=await resolveLaunchCommand([script,...args],cwd);
  expect(resolved).toEqual({command:[process.platform==='win32'?'powershell.exe':'pwsh','-NoProfile','-NonInteractive',...(process.platform==='win32'?['-ExecutionPolicy','Bypass']:[]),'-File',absolute,...args]});
 }
});
