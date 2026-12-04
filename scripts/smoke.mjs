import { _electron as electron } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname,'..');
fs.mkdirSync(path.join(root,'artifacts'),{recursive:true});
const env={...process.env}; delete env.ELECTRON_RUN_AS_NODE;
const packaged=process.argv[2] ? path.resolve(process.argv[2]) : null;
if (packaged) { const pathKey=Object.keys(env).find(k=>k.toLowerCase()==='path'); if(pathKey) env[pathKey]=env[pathKey].split(path.delimiter).filter(p=>!/[\\/]OpenAI[\\/]Codex[\\/]bin/i.test(p)).join(path.delimiter); }
const app = await electron.launch({executablePath:packaged || require('electron'),args:packaged?['--smoke']:[root,'--smoke'],env,timeout:30000});
const errors=[];
try {
 const window = await app.firstWindow();
 window.on('pageerror',error=>errors.push(error.message));
 await window.getByRole('heading',{name:'Derinlikleri yönet.'}).waitFor();
 await window.getByRole('heading',{name:'ChatGPT ile bağlı',exact:true}).waitFor({timeout:60000});
 let snapshot = await window.evaluate(()=>window.director.snapshot());
 assert.equal(snapshot.connection.connected,true);assert.equal(snapshot.connection.auth,'chatgpt');assert.equal(snapshot.project.exists,true);
 assert.equal(snapshot.state.settings.mode,'READ ONLY');
 await window.evaluate(()=>window.director.refresh());
 snapshot=await window.evaluate(()=>window.director.snapshot());
 assert.equal(snapshot.project.gitInfo.repository,true);
 assert.equal(snapshot.project.gitInfo.exactRoot,false);
 assert.equal(snapshot.project.gitInfo.tracked,0);
 assert.ok(snapshot.project.gitInfo.untracked>0);
 await window.screenshot({path:path.join(root,'artifacts',packaged?'packaged-dashboard.png':'dashboard.png'),fullPage:true});
 for(const name of ['Projects','Tasks','Agent Activity','Test Results','Settings']) { await window.getByRole('button',{name,exact:true}).click(); await window.waitForTimeout(100); }
 await window.getByLabel('Çalışma modu',{exact:true}).selectOption('WRITE WITH APPROVAL');
 await window.getByLabel('Maksimum çalışma süresi',{exact:true}).selectOption('5');
 await window.getByLabel('Otomatik düzeltme',{exact:true}).check();
 const taskTitle=`Arayüz testi v0.2 ${Date.now()}`;
 await window.getByRole('button',{name:'Yeni görev',exact:true}).click();
 await window.getByLabel('Görev başlığı').fill(taskTitle);
 await window.getByLabel('Codex için talimat').fill('Bu kayıt yalnızca arayüz testidir. Gerçek Codex görevi başlatılmayacak.');
 await window.getByLabel('İzin verilen yollar').fill('src/');
 await window.getByLabel('Kabul kriterleri',{exact:true}).fill('Kaynak proje değişmemeli.');
 await window.getByRole('button',{name:'Görevi kaydet'}).click();
 await window.getByText(taskTitle,{exact:true}).first().waitFor();
 snapshot = await window.evaluate(()=>window.director.snapshot());
 assert.equal(snapshot.state.tasks[0].status,'Pending');assert.equal(snapshot.state.tasks[0].attempts,0);
 assert.equal(snapshot.state.tasks[0].mode,'WRITE WITH APPROVAL');assert.equal(snapshot.state.tasks[0].maxMinutes,5);assert.equal(snapshot.state.tasks[0].autoFix,true);assert.deepEqual(snapshot.state.tasks[0].scope,['src/']);
 await window.getByRole('button',{name:`${taskTitle} başlat`,exact:true}).click();
 // Smoke mode always declines the main-process confirmation, before any model call or workspace creation.
 for(let i=0;i<300;i++){snapshot=await window.evaluate(()=>window.director.snapshot());if(snapshot.state.tasks[0].status==='Waiting for Approval')break;await window.waitForTimeout(100);}
 assert.equal(snapshot.state.tasks[0].status,'Waiting for Approval');assert.equal(snapshot.state.tasks[0].runPath,undefined);
 assert.equal(snapshot.state.tasks.some(t=>Boolean(t.threadId)),false);
 await window.getByRole('button',{name:'Test Results',exact:true}).click();
 const oldCheckAt=snapshot.state.tests[0]?.at;
 await window.getByRole('button',{name:'Denetimleri çalıştır'}).click();
 await window.getByText('Codex CLI / app-server',{exact:true}).waitFor({timeout:60000});
 let result;
 for(let i=0;i<300;i++){result=await window.evaluate(()=>window.director.snapshot());if(result.state.tests[0]?.at&&result.state.tests[0].at!==oldCheckAt)break;await window.waitForTimeout(100);}
 assert.notEqual(result.state.tests[0]?.at,oldCheckAt);
 assert.equal(result.state.tests.length,5); assert.equal(errors.length,0,errors.join('\n'));
 await window.getByRole('button',{name:'Projects',exact:true}).click();
 await window.getByRole('heading',{name:'Git güvenliği'}).waitFor();
 await window.screenshot({path:path.join(root,'artifacts',packaged?'packaged-git-v0.2.png':'git-v0.2.png'),fullPage:true});
 const report={at:new Date().toISOString(),version:'0.2.0',packaged:Boolean(packaged),cli:result.connection.cliVersion,connected:result.connection.connected,auth:result.connection.auth,limit:result.connection.limit,projectExists:result.project.exists,git:result.project.gitInfo,testPlan:result.project.plan,writeModeUiVerified:true,declinedStartVerified:true,screens:6,checks:result.state.tests,realCodexTasksStarted:0,rendererErrors:errors};
 fs.writeFileSync(path.join(root,'artifacts',packaged?'packaged-smoke-report.json':'smoke-report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({...report,git:{...report.git,files:`${report.git.files.length} dosya; ayrıntılar rapor dosyasında`},testPlan:report.testPlan?.commands.map(c=>({name:c.name,valid:c.valid}))},null,2));
} finally {await app.close();}
