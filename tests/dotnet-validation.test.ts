import {it,expect,vi,afterEach} from 'vitest';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {validationEnvironment,projectDotnetApplications,ValidationBlockedError} from '../electron/dotnet-validation';
import {LocalExecutor,CommandChildrenError} from '../electron/local-executor';
import {Pipeline} from '../electron/pipeline';
import type {Task} from '../src/shared';
afterEach(()=>vi.restoreAllMocks());
it('disables persistent build nodes only for dotnet validation commands',()=>{
 expect(validationEnvironment(['dotnet','build','App.sln'])).toEqual({MSBUILDDISABLENODEREUSE:'1',DOTNET_CLI_USE_MSBUILD_SERVER:'0',UseSharedCompilation:'false'});
 expect(validationEnvironment(['C:/tools/dotnet.exe','test'])).toHaveProperty('UseSharedCompilation','false');
 expect(validationEnvironment(['node','build.cjs'])).toEqual({});expect(validationEnvironment(['dotnet','--version'])).toEqual({});
});
it('recognizes project assemblies without confusing SDK workers, sibling projects or relative arguments',()=>{
 const root=path.resolve('fixtures/project with spaces'),app=path.join(root,'bin/Debug/App.dll');
 const process=(pid:number,commandLine:string)=>({pid,parentPid:0,birth:'1',executable:'C:/Program Files/dotnet/dotnet.exe',commandLine});
 const found=projectDotnetApplications(root,[process(1,`dotnet "${app}" --urls http://localhost:5000`),process(2,'dotnet "C:/Program Files/dotnet/sdk/MSBuild.dll" /nodemode:1'),process(3,`dotnet "${root}2/bin/Debug/App.dll"`),process(4,'dotnet App.dll')]);
 expect(found.map(p=>p.pid)).toEqual([1]);
});
function fixture(){const root=fs.mkdtempSync(path.join(os.tmpdir(),'director-validation-result-'));fs.writeFileSync(path.join(root,'App.csproj'),'<Project />');return root;}
it('preserves actual command failure and its partial results when a child remains',async()=>{
 const root=fixture();vi.spyOn(LocalExecutor.prototype,'run').mockRejectedValue(new CommandChildrenError({exitCode:1,stdout:'build output',stderr:'MSB3027: DLL is locked'},[]));
 const task={directWrite:true,id:'test-task',deadline:Date.now()+30000,fixAttempts:0} as Task;
 try{await new Pipeline({request(){throw Error('No model call');}} as any,()=>{}).run(task,root);throw Error('Expected blocked verification');}
 catch(error){expect(error).toBeInstanceOf(ValidationBlockedError);const results=(error as ValidationBlockedError).results;expect(results).toHaveLength(1);expect(results[0]).toMatchObject({passed:false,status:'failed',exitCode:1});expect(results[0].detail).toContain('MSB3027');expect(results[0].detail).toContain('build output');}
 finally{fs.rmSync(root,{recursive:true,force:true});}
});
it('records an unexecuted build as skipped when running project apps block it',async()=>{
 const root=fixture();vi.spyOn(LocalExecutor.prototype,'run').mockRejectedValue(new ValidationBlockedError('Derleme başlatılmadı; PID 42'));
 const task={directWrite:true,id:'test-task',deadline:Date.now()+30000,fixAttempts:0} as Task;
 try{await new Pipeline({request(){throw Error('No model call');}} as any,()=>{}).run(task,root);throw Error('Expected blocked verification');}
 catch(error){expect(error).toBeInstanceOf(ValidationBlockedError);expect((error as ValidationBlockedError).results[0]).toMatchObject({passed:false,status:'skipped',detail:'Derleme başlatılmadı; PID 42'});expect((error as ValidationBlockedError).results[0].exitCode).toBeUndefined();}
 finally{fs.rmSync(root,{recursive:true,force:true});}
});
