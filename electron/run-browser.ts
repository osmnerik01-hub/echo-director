import {chromium,type BrowserContext,type Page} from 'playwright';
import {assertLocalUrl} from './launch-profiles.js';

/** Own browser session only: never attaches to personal Chrome tabs or cookies. */
export class RunBrowser {
 private context:BrowserContext|undefined;
 private opening:Promise<void>|undefined;
 private generation=0;
 constructor(private log:(text:string)=>void){}
 get currentUrl(){return this.context?.pages()[0]?.url();}
 async open(url:string){
  url=assertLocalUrl(url);
  if(this.opening)await this.opening;
  if(this.context){const page=this.context.pages()[0]??await this.context.newPage();await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});await page.bringToFront();return;}
  const generation=this.generation;
  this.opening=(async()=>{
   const browser=await chromium.launch({channel:'chrome',headless:false});
   if(generation!==this.generation){await browser.close();return;}
   const context=await browser.newContext({viewport:null});this.context=context;
   context.on('page',page=>this.watch(page));
   browser.on('disconnected',()=>{if(this.context===context)this.context=undefined;});
   const page=await context.newPage();
   this.log('[izleme] Chrome konsolu, JavaScript hataları ve HTTP hataları izleniyor.');
   await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});await page.bringToFront();
  })().finally(()=>{this.opening=undefined;});
  return this.opening;
 }
 private watch(page:Page){
  page.on('console',message=>{
   const location=message.location();
   // React formats hydration errors with console.error(format, ...args).
   // Include argument previews so the server/client diff is retained.
   const args=message.args().map(arg=>arg.toString()).join(' ');
   this.log(`[${message.type()}] ${message.text()}${args&&args!==message.text()?'\nArgümanlar: '+args:''}${location.url?'\n'+location.url+':'+location.lineNumber:''}`);
  });
  page.on('pageerror',error=>this.log('[error] JavaScript: '+(error.stack??error.message)));
  page.on('requestfailed',request=>{if(request.failure()?.errorText==='net::ERR_ABORTED')return;this.log('[error] İstek başarısız: '+request.method()+' '+request.url()+' '+request.failure()?.errorText);});
  page.on('response',response=>{if(response.status()>=400)this.log('[error] HTTP '+response.status()+' '+response.url());});
 }
 async close(){this.generation++;await this.opening?.catch(()=>{});const context=this.context;this.context=undefined;await context?.browser()?.close().catch(()=>{});}
}
