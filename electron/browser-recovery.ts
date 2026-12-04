/** Try real installed browser engines; never replace screenshots with fabricated evidence. */
export async function launchBrowserWithFallback<T>(chromium:{launch:(options:any)=>Promise<T>},options:Record<string,unknown>,preferred:string,log:(message:string)=>void=console.log):Promise<T>{
 const channels=[...new Set([preferred==='chrome'?'chrome':preferred==='msedge'?'msedge':'chromium','chrome','chromium','msedge'])];const errors:string[]=[];
 for(const channel of channels){try{const browser=await chromium.launch({...options,channel:channel==='chromium'?undefined:channel,timeout:20000});log('Görsel doğrulama tarayıcısı: '+channel);return browser;}catch(error){const detail=String(error).slice(-1200);errors.push(channel+': '+detail);log('Tarayıcı açılamadı; alternatif deneniyor: '+channel);}}
 throw Error('Kullanılabilir görsel doğrulama tarayıcısı bulunamadı. '+errors.join('\n'));
}
