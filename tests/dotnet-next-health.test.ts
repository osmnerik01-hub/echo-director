import {it,expect} from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {discoverLaunchProfiles} from '../electron/launch-profiles';

it.each([true,false])('preserves discovered .NET health in the Next.js profile (liveness=%s)',live=>{
 const root=fs.mkdtempSync(path.resolve('tests','.dotnet-next-health-'));
 const put=(file:string,text:string)=>{const target=path.join(root,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,text);};
 try{
  put('api/Api.csproj','<Project Sdk="Microsoft.NET.Sdk.Web"/>');
  put('api/Program.cs',`${live?'app.MapHealthChecks("/health/live");':''}\napp.MapHealthChecks("/health/ready");`);
  put('web/package.json',JSON.stringify({scripts:{dev:'next dev'},dependencies:{next:'15'}}));
  put('web/.env.example','API_BASE_URL=http://localhost:5000');
  const profiles=discoverLaunchProfiles(root);
  const combined=profiles.find(profile=>profile.services.length===2)!;
  expect(combined).toBeDefined();
  const api=combined.services[0];
  expect(api.healthUrl).toBe('http://127.0.0.1:{port}/health/'+(live?'live':'ready'));
  expect(api.url).toBe('http://127.0.0.1:{port}');
  expect(combined.services[1].env?.API_BASE_URL).toBe('{url:'+api.id+'}');
  if(live)expect(api.healthUrl).toBe(profiles.find(profile=>profile.services.length===1&&profile.services[0].argv[0]==='dotnet')!.services[0].healthUrl);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
