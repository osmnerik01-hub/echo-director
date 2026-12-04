import fs from 'node:fs';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import {launchBrowserWithFallback} from './browser-recovery.js';
import {defaultWebStartupMs,type ProjectRunner} from './project-runner.js';
import type {Task} from '../src/shared.js';
import type {ForceApproval} from './process-supervisor.js';

import {WebDeliveryFailure} from './web-delivery-failure.js';
import {isBrowserGameGoal} from './task-strategy.js';

export async function verifyWebDelivery(runner:ProjectRunner,task:Task,log:(text:string)=>void,reuse?:{profileId?:string;debug?:boolean;approveForce?:ForceApproval;keepRunning:()=>boolean;onRetained:(session:string)=>void}) {
 const project=task.projectPath;
 if(!project||!task.runPath)throw Error('Çalıştırma veya görev klasörü bulunamadı.');
 if(runner.hasActive)throw Error('Önce açık uygulama oturumunu kapatın.');
 const profiles=runner.profiles(project).filter(profile=>profile.kind==='web');
 const configured=profiles.filter(profile=>profile.source==='configured');
 const integrated=profiles.filter(profile=>profile.services.length>1);
 const profile=reuse?.profileId?profiles.find(item=>item.id===reuse.profileId):configured.length===1?configured[0]:configured.length===0&&integrated.length===1?integrated[0]:profiles.length===1?profiles[0]:undefined;
 if(!profile)throw Error('Tek bir web teslim profili tanımlayın. Ön yüz ve API bağımlılıkları aynı profilde başlatılmalı.');
 const output=path.join(task.runPath,'verification-evidence');
 fs.mkdirSync(output,{recursive:true});
 let browser;
 let session:string|undefined;
 let restoredSession=false;
 let primaryFailure=false;
 try{
  await runner.start(project,profile.id,reuse?.debug??false,task.id);
  session=runner.snapshot().id;
  const startupBudget=Math.max(defaultWebStartupMs,...profile.services.map(service=>service.startupTimeoutMs??defaultWebStartupMs));
  const deadline=Math.min(Date.now()+startupBudget+15000,task.deadline??Infinity);
  log('Proje hazır yanıtı bekleniyor. Başlangıç bütçesi: '+Math.max(0,Math.ceil((deadline-Date.now())/1000))+' saniye.');
  let url:string|undefined;
  while(Date.now()<deadline&&task.status!=='Paused'){
   const state=runner.snapshot();
   if(state.id!==session){
    const sameProject=typeof state.projectPath==='string'&&path.resolve(state.projectPath).toLowerCase()===path.resolve(project).toLowerCase();
    const sameSession=!restoredSession&&Boolean(state.id)&&sameProject&&state.profileId===profile.id&&(state.status==='starting'||state.status==='running');
    if(!sameSession)throw Error('Tarayıcı doğrulama oturumu değişti.');
    session=state.id;restoredSession=true;
    log('Tarayıcı doğrulaması aynı profille yenilenen oturuma bağlandı: '+session);
   }
   if(state.status==='failed'||state.status==='stopped'){
    const last=state.logs.filter(item=>item.kind==='stderr').slice(-4).map(item=>item.text).join(' ').slice(-1300);
    throw Error(state.message+(last?' '+last:''));
   }
   if(state.previewReady)url=await runner.requirePreview().catch(()=>undefined);
   if(url)break;
   await delay(450);
  }
  if(!url)throw Error('Uygulama süresi içinde doğrulanmış bir önizleme adresi açmadı.');
  const targetLine=task.prompt.match(/^Önizleme hedefi \(sayfadan alınmış veri\): (\{[^\r\n]*\})/m)?.[1];
  let target:{sayfa?:string;seçici?:string}|undefined;
  if(targetLine){try{target=JSON.parse(targetLine);}catch{/* Older task drafts may omit structured selection. */}}
  const destination=new URL(url);
  if(typeof target?.sayfa==='string'&&target.sayfa.startsWith('/'))destination.pathname=target.sayfa;
  browser=await launchBrowserWithFallback(chromium,{headless:true},task.browserChannel??'chrome',log);
  const files:string[]=[];
  const browserGame=isBrowserGameGoal(task.prompt);
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
   const page=await browser.newPage({viewport});
   const errors:string[]=[];
   const origin=new URL(url).origin;
   page.on('pageerror',error=>errors.push(error.stack??error.message));
   page.on('console',message=>{if(message.type()==='error'){const source=message.location();errors.push(message.text()+'\n'+source.url+':'+(source.lineNumber+1));}});
   page.on('response',response=>{
    const address=new URL(response.url());
    const missingAsset=browserGame&&response.status()===404&&['script','stylesheet','image'].includes(response.request().resourceType());
    if(address.origin===origin&&(response.status()>=500||missingAsset))errors.push('HTTP '+response.status()+' '+address.pathname);
   });
   const response=await page.goto(destination.href,{waitUntil:'domcontentloaded',timeout:60000});
   await page.locator('body').waitFor({state:'visible',timeout:15000});
   await page.waitForLoadState('load',{timeout:30000});
   const layout=await page.evaluate(()=>({
    content:Boolean(document.body.innerText.trim()||document.querySelector('canvas, video, main img')),
    overflow:document.documentElement.scrollWidth>window.innerWidth+2
   }));
   let blankCanvas=false;
   if(browserGame&&(await page.locator('canvas').count()||/\bcanvas\b/i.test(task.prompt))){
    blankCanvas=!await page.waitForFunction(()=>{
     const sample=document.createElement('canvas');
     sample.width=64;sample.height=36;
     const context=sample.getContext('2d',{willReadFrequently:true});
     if(!context)return false;
     return [...document.querySelectorAll('canvas')].some(canvas=>{
      const bounds=canvas.getBoundingClientRect();
      if(bounds.width<8||bounds.height<8||!canvas.width||!canvas.height||getComputedStyle(canvas).visibility==='hidden')return false;
      try{
       context.clearRect(0,0,sample.width,sample.height);
       context.drawImage(canvas,0,0,sample.width,sample.height);
       const pixels=context.getImageData(0,0,sample.width,sample.height).data;
       for(let i=4;i<pixels.length;i+=4){
        if(pixels[i+3]!==pixels[3]||pixels[i]!==pixels[0]||pixels[i+1]!==pixels[1]||pixels[i+2]!==pixels[2])return true;
       }
      }catch{/* A tainted canvas cannot be checked through pixel reads. */}
      return false;
     });
    },undefined,{timeout:3000}).then(()=>true,error=>{if(error instanceof Error&&error.name==='TimeoutError')return false;throw error;});
   }
   if(typeof target?.seçici==='string'&&target.seçici.length<=1000){
    const selected=page.locator(target.seçici).first();
    if(await selected.isVisible().catch(()=>false))await selected.scrollIntoViewIfNeeded({timeout:3000}).catch(()=>{});
   }
   const file=path.join(output,viewport.width===390?'delivery-mobile.png':'delivery-desktop.png');
   await page.screenshot({path:file,caret:'initial',timeout:20000});
   if(!response?.ok()||new URL(page.url()).origin!==origin||!layout.content||layout.overflow||blankCanvas||errors.length){
    throw new WebDeliveryFailure(destination.pathname+' · '+viewport.width+' px: HTTP '+(response?.status()??'yanıt yok')+(layout.overflow?' · yatay taşma':'')+
     (!layout.content?' · görünür içerik yok':'')+(blankCanvas?' · canvas üzerinde çizilmiş oyun karesi görülmedi':'')+(errors.length?' · '+errors[0].slice(0,4500):'')+'\nGörüntü: '+file);
   }
   files.push(file);await page.close();
  }
  return {files,detail:'Gerçek yerel web profili masaüstü ve mobil tarayıcıda açıldı. HTTP, görünür içerik ve yatay taşma kontrolleri geçti. Tasarım onayı görüntüler üzerinden verilir.'};
 }catch(error){
  primaryFailure=true;
  throw error;
 }finally{
  const cleanupErrors:unknown[]=[];
  try{await browser?.close();}catch(error){cleanupErrors.push(error);}
  const state=runner.snapshot();
  if(session&&state.id===session&&runner.hasActive){
   const keep=reuse?.keepRunning()&&state.status==='running'&&state.previewReady;
   if(keep&&reuse)reuse.onRetained(session);
   else try{await runner.stop(reuse?.approveForce);}catch(error){cleanupErrors.push(error);}
  }
  for(const error of cleanupErrors)log('Tarayıcı doğrulaması kapanış hatası: '+String(error));
  if(!primaryFailure&&cleanupErrors.length)throw cleanupErrors[0];
 }
}
