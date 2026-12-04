// Ücretsiz katman sınırları. OpenCode hangi sağlayıcı önekiyle sunarsa sunsun
// (`google/…`, `opencode/…`) aynı model ailesi aynı sınırlara tabidir.
// Değerler sağlayıcının ücretsiz katman tablosundan alınır: RPM = dakikadaki
// istek, TPM = dakikadaki jeton, RPD = gündeki istek.
export interface ModelRateLimit {rpm:number;tpm:number;rpd:number}

const freeTierLimits:{pattern:RegExp;limit:ModelRateLimit}[]=[
 {pattern:/gemini-3\.5-flash-lite/i,limit:{rpm:15,tpm:250000,rpd:500}},
 {pattern:/gemini-3\.8-flash/i,limit:{rpm:5,tpm:250000,rpd:20}},
 {pattern:/gemini-4-hydrogen/i,limit:{rpm:5,tpm:250000,rpd:20}},
 {pattern:/gemini-3\.1-flash-lite/i,limit:{rpm:15,tpm:250000,rpd:500}}
];

export function modelRateLimit(model:string){
 return freeTierLimits.find(({pattern})=>pattern.test(model))?.limit;
}

// Kaba ama güvenli tahmin: Türkçe/JSON içerikte yaklaşık 3,5 karakter bir jeton.
export function estimateTokens(text:string){
 return Math.ceil(text.length/3.5);
}

export interface RateEntry {at:number;tokens:number}
export interface RateUsage {requests:number;tokens:number}

const windowMs=60_000;

export function pruneRateEntries(entries:RateEntry[],now=Date.now()){
 return entries.filter(entry=>now-entry.at<windowMs);
}

export function rateUsage(entries:RateEntry[],now=Date.now()):RateUsage{
 const recent=pruneRateEntries(entries,now);
 return {requests:recent.length,tokens:recent.reduce((sum,entry)=>sum+entry.tokens,0)};
}

// Yeni bir turun başlayabileceği en erken an. Kayan dakika penceresinde hem
// istek sayısı hem jeton toplamı sınırın altında kalmalıdır. `requests` bir
// turun başında ayrılması gereken istek sayısıdır; böylece tur ortasında RPM
// dolmaz. Tek bir tur TPM sınırından büyükse bekleme sonucu değiştirmez; tur
// bölünemediği için bekleme uygulanmaz ve kararı sağlayıcının yanıtı verir.
export function rateWaitMs(entries:RateEntry[],tokens:number,limit:ModelRateLimit,now=Date.now(),requests=1){
 if(tokens>=limit.tpm)return 0;
 const recent=pruneRateEntries(entries,now);
 const reserve=Math.max(1,Math.ceil(requests));
 let wait=0;
 if(recent.length+reserve>limit.rpm){
  // En eski kayıtlar pencereden çıkana kadar bekle.
  const index=recent.length+reserve-limit.rpm-1;
  if(index>=0&&index<recent.length)wait=Math.max(wait,recent[index].at+windowMs-now);
 }
 let total=recent.reduce((sum,entry)=>sum+entry.tokens,0),index=0;
 if(total+tokens>limit.tpm){
  while(index<recent.length&&total+tokens>limit.tpm){total-=recent[index].tokens;index++;}
  wait=Math.max(wait,index>0?recent[index-1].at+windowMs-now:windowMs);
 }
 return Math.max(0,Math.min(windowMs,wait));
}

export type QuotaKind='minute'|'day'|'unknown';

// Sağlayıcı hatasını sınıflandırır. Dakikalık sınır (RPM/TPM) bekleyip aynı
// turu yeniden denemekle geçer; günlük sınır (RPD) veya sıfır kota bekleme ile
// düzelmez. Sağlayıcı `retryDelay`/`Retry-After` verdiyse o süreye uyulur.
export function quotaPause(detail:string):{kind:QuotaKind;waitMs:number}{
 const text=detail.replace(/\\(["'/])/g,'$1');
 const retry=text.match(/retry[_-]?delay"?\s*[:=]\s*"?([\d.]+)/i)??text.match(/retry[_-]?after"?\s*[:=]\s*"?([\d.]+)/i)??text.match(/retry in\s*"?([\d.]+)\s*s/i);
 const seconds=retry?Number(retry[1]):undefined;
 const parsed=Number.isFinite(seconds)?Math.min(120_000,Math.max(1_000,Math.ceil((seconds as number)*1000)+1000)):windowMs;
 const day=/per.?day|perday|\bRPD\b|daily limit|quotaValue\D{0,4}0\b/i.test(text);
 const minute=/per.?minute|perminute|\bTPM\b|\bRPM\b|rate.?limit|too many requests|"status"\s*:\s*429|\b429\b/i.test(text);
 if(day)return {kind:'day',waitMs:0};
 if(minute)return {kind:'minute',waitMs:parsed};
 return {kind:'unknown',waitMs:0};
}

export function formatTokenLimit(value:number){
 return new Intl.NumberFormat('tr-TR').format(value);
}
