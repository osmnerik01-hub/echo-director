import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { safePath } from './workspace.js';
import { LocalExecutor } from './local-executor.js';
import { nodeExecutable } from './rpc.js';
import type { Task } from '../src/shared.js';
import { shopVisualWorker } from './shop-visual-worker.js';
const toolRoot=process.env.ECHO_DIRECTOR_ROOT||path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const browserTools=[path.join(toolRoot,'node_modules/playwright/index.mjs'),fileURLToPath(new URL('./browser-recovery.js',import.meta.url))];
const worker=String.raw`
import fs from 'node:fs';import path from 'node:path';import http from 'node:http';import {pathToFileURL} from 'node:url';
const [project,baseline,out,channel,bundledPlaywright,browserRecovery]=process.argv.slice(2);const {launchBrowserWithFallback}=await import(pathToFileURL(browserRecovery).href);const localPlaywright=path.join(project,'node_modules/playwright/index.mjs');const {chromium}=await import(pathToFileURL(fs.existsSync(localPlaywright)?localPlaywright:bundledPlaywright).href);const {safeLaunch}=await import(pathToFileURL(path.join(project,'scripts/browser-policy.mjs')).href);
const harness='<html><body style="margin:0;background:#040911"><canvas id="game"></canvas><div id="overlay" hidden></div><div id="hud" hidden></div></body></html>';
const server=http.createServer((req,res)=>{try{const url=new URL(req.url,'http://localhost'),parts=decodeURIComponent(url.pathname).split('/').filter(Boolean),side=parts.shift(),root=side==='before'?baseline:side==='evidence'?out:project;if(!parts.length){res.setHeader('Content-Type','text/html');res.end(harness);return;}const file=path.resolve(root,...parts);if(!file.startsWith(path.resolve(root)+path.sep)){res.writeHead(403).end();return;}res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.png')?'image/png':'text/plain');res.end(fs.readFileSync(file));}catch{res.writeHead(404).end();}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;let browser;
try{browser=await launchBrowserWithFallback(chromium,{...safeLaunch,args:[...(safeLaunch.args??[]),'--force_high_performance_gpu'],headless:true},channel);const page=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1});const shots=[];
for(const side of ['before','after']){await page.goto(base+'/'+side+'/');await page.evaluate(async(side)=>{let seed=12345;Math.random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);localStorage.setItem('echo-depths.quality','MEDIUM');const {Renderer}=await import('/'+side+'/src/renderer.js');const {Game}=await import('/'+side+'/src/game.js');const {makeEnemy}=await import('/'+side+'/src/enemies.js');const r=new Renderer(document.querySelector('canvas')),g=new Game(r.canvas,r);g.audio={unlock(){},play(){}};g.start('DIRECTOR-VISUAL-01');g.state='playing';g.transition=0;g.time=2;g.shake=0;Object.assign(g.player,{x:590,y:400,angle:0,flash:0,invuln:0});const enemy=makeEnemy(0,{x:690,y:400},1,1);enemy.angle=0;g.enemies=[enemy];g.bullets=[];g.effects=[];g.particles=[];g.numbers=[];g.hazards=[];window.scene={r,g};},side);
for(const weapon of ['pulse','scatter','rail','arc','nova']){await page.evaluate(weapon=>{window.scene.g.player.weapon=weapon;window.scene.r.draw(window.scene.g);},weapon);const full=side+'-'+weapon+'-scene.png';await page.locator('canvas').screenshot({path:path.join(out,full)});const crop=side+'-'+weapon+'.png';await page.screenshot({path:path.join(out,crop),clip:{x:440,y:270,width:400,height:260}});shots.push({side,weapon,full,crop});}}
const graphics=await page.evaluate(()=>{const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2',{powerPreference:'high-performance',failIfMajorPerformanceCaveat:true});if(!gl)return {preference:'high-performance',webglAvailable:false,note:'Hardware WebGL context could not be opened; screenshot success is not hardware proof.'};const ext=gl.getExtension('WEBGL_debug_renderer_info'),renderer=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);return {preference:'high-performance',webglAvailable:true,renderer,note:'WebGL capability probe only; Canvas 2D acceleration is separate.'};});await page.setViewportSize({width:850,height:1480});await page.goto(base+'/evidence/');await page.setContent('<html><body style="background:#09121c;color:#cfe2ed;font:14px Arial;margin:16px"><h2>Same scene, 1280×800, MEDIUM, time=2, angle=0, seed DIRECTOR-VISUAL-01</h2><p>Before (left) / After (right). Player at x590; type-0 enemy at x690. Actual game scale.</p>'+['pulse','scatter','rail','arc','nova'].map(w=>'<div style="margin:10px 0"><b>'+w+'</b><div style="display:flex;gap:8px"><img width="400" height="260" src="'+base+'/evidence/before-'+w+'.png"><img width="400" height="260" src="'+base+'/evidence/after-'+w+'.png"></div></div>').join('')+'</body></html>');await page.locator('img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));await page.screenshot({path:path.join(out,'comparison.png'),fullPage:true});await page.locator('img').evaluateAll(imgs=>imgs.forEach(img=>img.style.filter='grayscale(1)'));await page.screenshot({path:path.join(out,'comparison-grayscale.png'),fullPage:true});fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({graphics,settings:{viewport:[1280,800],quality:'MEDIUM',time:2,angle:0,seed:'DIRECTOR-VISUAL-01'},shots},null,2));console.log('Before/after screenshots generated; visual acceptance requires inspection.');}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
`;
export async function captureVisualEvidence(task:Task,log:(text:string)=>void){
 const project=task.projectPath!,baseline=path.join(task.runPath!,'baseline');
 if(!fs.existsSync(path.join(project,'src/renderer.js'))||!fs.existsSync(path.join(project,'scripts/browser-policy.mjs'))||!fs.existsSync(path.join(baseline,'src/renderer.js')))throw Error('Bu proje için önce/sonra görsel adaptörü bulunamadı.');
 const out=path.join(project,'.echo-director','evidence',task.id);fs.mkdirSync(out,{recursive:true});const script=path.join(task.runPath!,'capture-visual.mjs');fs.writeFileSync(script,worker);
 const result=await new LocalExecutor().run([await nodeExecutable(),script,project,baseline,out,task.browserChannel??'chromium',...browserTools],project,Math.min(90000,Math.max(1,(task.deadline??Date.now()+90000)-Date.now())),log);
 if(result.exitCode!==0)throw Error('Görsel kanıt üretilemedi: '+result.stderr.slice(-3000));
 return {comparison:path.join(out,'comparison.png'),grayscale:path.join(out,'comparison-grayscale.png'),manifest:path.join(out,'manifest.json'),detail:'Aynı arena, kamera, MEDIUM kalite, yön ve sabit zamanda beş silah için gerçek ölçekli önce/sonra görüntüleri. Üretim testi değildir; görsel kabul için görüntüler incelenmelidir.'};
}

export async function captureProjectEvidence(task:Task,log:(text:string)=>void):Promise<Task['visualEvidence']>{
 const project=task.projectPath!,config=path.join(project,'.echo-director.json');
 if(fs.existsSync(config)){
  const capture=JSON.parse(fs.readFileSync(config,'utf8')).visualEvidence;
  if(capture){if(!Array.isArray(capture.files)||capture.files.length<1||capture.files.length>12)throw Error('visualEvidence.files 1–12 görüntü yolu içermeli.');
   const files=capture.files.map((file:unknown)=>{if(typeof file!=='string'||!/\.(png|jpe?g|webp)$/i.test(file))throw Error('Görsel kanıt yolu geçersiz.');const absolute=safePath(project,file);if(!fs.statSync(absolute).isFile())throw Error('Görsel kanıt dosyası bulunamadı: '+file);return absolute;});
   return {files,detail:'Projenin kendi görsel kontrolü tarafından üretilen görüntüler. Kabul için içerikleri incelenmelidir.'};
  }
 }
 const pkg=path.join(project,'package.json');let name='';try{name=JSON.parse(fs.readFileSync(pkg,'utf8')).name;}catch{}
 if(name==='echo-depths'&&task.changes?.some(change=>change.path==='src/ui.js')){
  const out=path.join(project,'.echo-director','evidence',task.id,'shop');fs.mkdirSync(out,{recursive:true});
  const script=path.join(task.runPath!,'capture-shop.mjs');fs.writeFileSync(script,shopVisualWorker);
  const result=await new LocalExecutor().run([await nodeExecutable(),script,project,out,task.browserChannel??'chrome',...browserTools],project,90000,log);
  if(result.exitCode!==0)throw Error('Chrome mağaza doğrulaması başarısız: '+result.stderr.slice(-3000));
  const manifest=path.join(out,'manifest.json'),data=JSON.parse(fs.readFileSync(manifest,'utf8'));
  return {files:data.shots.map((file:string)=>path.join(out,file)),manifest,detail:'Yerleşim bulguları: '+JSON.stringify(data.checks.filter((check:any)=>check.status!=="passed"))+'. Görünür Chrome: gerçek mağaza kodu ve stilleri, 1280/390 piksel; düşük bakiye, satın alma ve satılmış ürün. Kontrollü oyun durumu; tam oyun rotası testi değildir. Görüntüler incelenmelidir.'};
 }
 if(name==='echo-depths'&&task.changes?.some(change=>change.path==='src/renderer.js'))return captureVisualEvidence(task,log);
 return undefined;
}

export function collectVerificationArtifacts(task:Task):Task['visualEvidence']{
 const roots=[path.join(task.runPath!,'verification-evidence'),path.join(task.projectPath!,'audit'),path.join(task.projectPath!,'test-results'),path.join(task.projectPath!,'.echo-director','evidence',task.id)];
 const artifacts:{file:string;mtime:number;bytes:number}[]=[];let visited=0;
 const walk=(dir:string,depth:number)=>{if(depth>3||!fs.existsSync(dir)||fs.lstatSync(dir).isSymbolicLink())return;for(const entry of fs.readdirSync(dir,{withFileTypes:true})){if(++visited>1500)return;if(entry.isSymbolicLink())continue;const file=path.join(dir,entry.name);if(entry.isDirectory())walk(file,depth+1);else if(entry.isFile()&&/\.(png|jpe?g|webp|mp4|webm|json|md)$/i.test(file)){const stat=fs.statSync(file);artifacts.push({file,mtime:stat.mtimeMs,bytes:stat.size});}}};for(const root of roots)walk(root,0);
 artifacts.sort((a,b)=>b.mtime-a.mtime);const recent=artifacts.filter(a=>a.mtime>=Date.parse(task.startedAt??task.createdAt));
 const files=recent.filter(a=>/\.(png|jpe?g|webp)$/i.test(a.file)).slice(0,12).map(a=>a.file);
 if(!artifacts.length)return undefined;
 const manifest=path.join(task.runPath!,'verification-evidence','artifacts.json');fs.mkdirSync(path.dirname(manifest),{recursive:true});fs.writeFileSync(manifest,JSON.stringify({capturedAt:new Date().toISOString(),task:task.id,artifacts:artifacts.slice(0,80),note:'Discovery only; timestamps and existing report claims do not prove visual acceptance or source freshness.'},null,2));
 return {files,manifest,detail:'Yerel görsel/video kanıt dosyaları: '+JSON.stringify(artifacts.slice(0,30))+'. Mevcut raporlar otomatik başarı sayılmaz; gerektiğinde yeni görüntü üretip içerikleri inceleyin.'};
}
