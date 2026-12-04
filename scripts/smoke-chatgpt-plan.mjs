import {_electron as electron} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {Store} from '../dist-electron/electron/store.js';

const source=process.cwd();
const root=path.join(source,'.echo-director','chatgpt-plan-smoke',randomUUID());
fs.mkdirSync(root,{recursive:true});
for(const dir of ['dist','dist-electron'])fs.cpSync(path.join(source,dir),path.join(root,dir),{recursive:true});
for(const file of ['package.json','bootstrap.cjs','bootstrap-root.cjs'])fs.copyFileSync(path.join(source,file),path.join(root,file));
fs.symlinkSync(path.join(source,'node_modules'),path.join(root,'node_modules'),'junction');
const project=path.join(root,'project');
fs.mkdirSync(project);
fs.writeFileSync(path.join(project,'fixture.js'),'export const fixture = 1;');
const store=new Store(path.join(root,'.echo-director/smoke'));
store.state.settings.projectPath=project;
store.state.settings.selfHealingEnabled=false;
store.save();
const env={...process.env};
delete env.ELECTRON_RUN_AS_NODE;
let app;
let requests=0;
let interruptBatch=true;
let truncatedReplies=0;
let unavailableReplies=0;
const sourceCalls=new Map();
const server=createServer(async(req,res)=>{
 if(req.url==='/v1/models'){
  if(req.headers.authorization!=='Bearer fixture-key'){res.writeHead(401).end();return;}
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({data:[{id:'fixture-model'}]}));
  return;
 }
 if(req.url==='/html/chat/completions'){
  res.setHeader('Content-Type','text/html');
  res.end('<html>fixture gateway</html>');
  return;
 }
 let body='';
 for await(const chunk of req)body+=chunk;
 if(body.includes('Geçici sağlayıcı hatası testi')&&++unavailableReplies<=2){
  res.writeHead(503,{'Retry-After':'0'}).end();
  return;
 }
 if(body.includes('Yanıt ortasında bağlantıyı kes')&&++truncatedReplies===1){
  res.writeHead(200,{'Content-Type':'application/json','Content-Length':500});
  res.write('{"choices":[');
  setTimeout(()=>res.destroy(),30);
  return;
 }
 if(body.includes('Parçalı kapsam testi')&&body.includes('Bu parçadan sonraki genel rapor')){
  const prompt=JSON.parse(body).messages[0].content;
  sourceCalls.set(prompt,(sourceCalls.get(prompt)??0)+1);
  if(interruptBatch&&sourceCalls.size===2){
   interruptBatch=false;
   res.writeHead(429).end();
   return;
  }
 }
 if(req.url==='/v1/responses'){
  const request=JSON.parse(body);
  if(req.headers.authorization!=='Bearer fixture-key'||request.model!=='muse-wonder-1.0'||request.stream!==false||
     request.messages||request.input?.[0]?.role!=='user'||request.input[0].content?.[0]?.type!=='input_text'||
     !request.input[0].content[0].text.includes('Responses biçimini dene')){
   res.writeHead(400).end();
   return;
  }
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({status:'completed',output:[
   {type:'reasoning',summary:[{text:'Görünmemesi gereken test verisi'}]},
   {type:'message',role:'assistant',content:[{type:'output_text',text:'Yerel Responses yanıtı'}]}
  ]}));
  return;
 }
 if(req.headers.authorization!=='Bearer fixture-key'||!body.includes('fixture-model')){
  res.writeHead(400).end();
  return;
 }
 requests++;
 res.setHeader('Content-Type','application/json');
 res.end(JSON.stringify({choices:[{message:{content:'Yerel API yanıtı'}}]}));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try{
 app=await electron.launch({executablePath:createRequire(import.meta.url)('electron'),args:[root,'--smoke'],env});
 const page=await app.firstWindow();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.evaluate(()=>window.director.setChatProvider('chatgpt-plan'));
 const status=await page.evaluate(()=>window.director.snapshot());
 assert.equal(status.state.settings.chatProvider,'chatgpt-plan');
 assert.equal(status.chatgpt?.connected,false);
 assert.equal(status.chatgpt?.planEnabled,false);
 assert.match(status.chatgpt?.message??'',/bağlı değil|hazırlanıyor|giriş/i);
 const serialized=JSON.stringify(status);
 for(const secret of ['access_token','refresh_token','id_token','Bearer ','oaiapp_'])assert.equal(serialized.includes(secret),false,'snapshot must not expose '+secret);
 const endpoint='http://127.0.0.1:'+server.address().port+'/v1/chat/completions';
 const healingDir=path.join(root,'.self-heal');
 fs.mkdirSync(healingDir,{recursive:true});
 fs.writeFileSync(path.join(healingDir,'supervisor-status.json'),JSON.stringify({pid:process.pid,phase:'validating'}));
 await page.evaluate(async endpoint=>{
  await window.director.setAnalysisApi({endpoint,model:'fixture-model',key:'fixture-key'});
  await window.director.setChatProvider('api');
 },endpoint);
 assert.equal((await page.evaluate(()=>window.director.snapshot())).analysisApi.hasKey,true);
 assert.deepEqual(await page.evaluate(endpoint=>window.director.listAnalysisModels({provider:'custom',endpoint,key:''}),endpoint),['fixture-model']);
 await page.evaluate(async endpoint=>{
  await window.director.setAnalysisApi({provider:'meta',endpoint:'',model:'fixture-meta',key:'fixture-other-key'});
  await window.director.setAnalysisApi({provider:'custom',endpoint,model:'fixture-model',key:''});
 },endpoint);
 const profiles=await page.evaluate(()=>window.director.snapshot());
 assert.equal(profiles.analysisApi.provider,'custom');
 assert.equal(profiles.analysisProfiles.meta.hasKey,true);
 assert.equal(profiles.analysisProfiles.custom.hasKey,true);
 assert.ok(!JSON.stringify(profiles.analysisProfiles).includes('fixture-other-key'));
 await assert.rejects(page.evaluate(()=>window.director.sendChat('Projeyi incele','analysis')),/izin/);
 for(let i=0;i<2;i++)await page.evaluate(()=>window.director.sendChat('Projeyi incele','analysis',true));
 assert.equal(requests,1);
 fs.writeFileSync(path.join(project,'index.html'),'<h1>New source</h1>');
 await page.evaluate(()=>window.director.sendChat('Projeyi incele','analysis',true));
 assert.equal(requests,2);
 assert.match((await page.evaluate(()=>window.director.snapshot())).state.chat.at(-1).text,/kaynak dosya · 1 parça[\s\S]*Yerel API yanıtı/);
 assert.equal(fs.readFileSync(path.join(root,'.echo-director/data/analysis-api.json'),'utf8').includes('fixture-key'),false);
 const responsesEndpoint=endpoint.replace('/chat/completions','/responses');
 await page.evaluate(endpoint=>window.director.setAnalysisApi({endpoint,model:'muse-wonder-1.0',key:'fixture-key'}),responsesEndpoint);
 assert.deepEqual(await page.evaluate(endpoint=>window.director.listAnalysisModels({provider:'custom',endpoint,key:''}),responsesEndpoint),['fixture-model']);
 await page.evaluate(()=>window.director.sendChat('Responses biçimini dene','chat',true));
 assert.equal((await page.evaluate(()=>window.director.snapshot())).state.chat.at(-1).text,'Yerel Responses yanıtı');
 const htmlEndpoint=endpoint.replace('/v1/','/html/');
 await page.evaluate(endpoint=>window.director.setAnalysisApi({endpoint,model:'fixture-model',key:''}),htmlEndpoint);
 await assert.rejects(page.evaluate(()=>window.director.sendChat('HTML testi','chat',true)),/web sayfası döndü/);
 fs.writeFileSync(path.join(project,'large.js'),'// part\n'.repeat(2100)+'export const LATE_SOURCE_MARKER = true;');
 fs.writeFileSync(path.join(project,'package-lock.json'),'LOCKFILE_MUST_NOT_BE_SHARED'.repeat(1000));
 fs.writeFileSync(path.join(project,'.env'),'PRIVATE_SOURCE_MUST_NOT_BE_SHARED=1');
 await page.evaluate(endpoint=>window.director.setAnalysisApi({endpoint,model:'fixture-model',key:'fixture-key'}),endpoint);
 await assert.rejects(page.evaluate(()=>window.director.sendChat('Parçalı kapsam testi','analysis',true)),/2\/\d+ aşamasında durdu.*HTTP 429/);
 await page.evaluate(()=>window.director.sendChat('Parçalı kapsam testi','analysis',true));
 const prompts=[...sourceCalls.keys()];
 assert.equal(sourceCalls.get(prompts[0]),1);
 assert.equal(sourceCalls.get(prompts[1]),2);
 assert.ok(prompts.some(prompt=>prompt.includes('LATE_SOURCE_MARKER')));
 assert.ok(prompts.every(prompt=>!prompt.includes('LOCKFILE_MUST_NOT_BE_SHARED')&&!prompt.includes('PRIVATE_SOURCE_MUST_NOT_BE_SHARED')));
 await page.evaluate(()=>window.director.sendChat('Yanıt ortasında bağlantıyı kes','chat',true));
 assert.equal(truncatedReplies,2);
 assert.equal((await page.evaluate(()=>window.director.snapshot())).state.chat.at(-1).text,'Yerel API yanıtı');
 await page.evaluate(()=>window.director.sendChat('Geçici sağlayıcı hatası testi','chat',true));
 assert.equal(unavailableReplies,3);
 assert.equal((await page.evaluate(()=>window.director.snapshot())).state.chat.at(-1).text,'Yerel API yanıtı');
 await page.evaluate(()=>window.director.clearProjectChat());
 const saved=new Store(path.join(root,'.echo-director','smoke'));
 assert.equal(saved.state.chat.length,0);
 assert.ok(Object.values(saved.state.memories).some(memory=>memory.discussionAnalyses?.analysis));
 assert.deepEqual(errors,[]);
 console.log('PASS ChatGPT Plan backend and local API: consent, encrypted key, chat during validation, cached analysis and invalidation after a source edit. No paid model calls.');
}finally{
 await app?.close();
 server.close();
}
