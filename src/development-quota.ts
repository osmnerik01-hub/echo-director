export const defaultDevelopmentModel='opencode/big-pickle';

export const freeDevelopmentModels=[
 'opencode/minimax-m3.1-flash-free',
 'opencode/deepseek-v4.1-flash-free',
 'opencode/big-pickle'
] as const;

// Geliştirme, OpenCode CLI'nin listelediği her `sağlayıcı/model` kimliğiyle
// yürür: OpenCode Zen, Google, OpenRouter veya OpenCode'da bağlanan başka bir
// sağlayıcı. Model listesi sağlayıcı önekine göre süzülmez; böylece OpenCode'da
// eklenip çalıştırılabilen her model Echo Director'da da seçilebilir. Boş değer
// Codex seçeneği için geriye dönük uyumluluk taşır; biçimi geçersiz model
// varsayılana taşınır.
const modelID=/^[A-Za-z0-9][\w.-]*\/[\w][\w./:@+~-]*$/;

export function isDevelopmentModel(model:string){
 return modelID.test(model.trim());
}

export function normalizeDevelopmentModel(model?:string){
 const value=model?.trim();
 if(!value)return undefined;
 return isDevelopmentModel(value)?value:defaultDevelopmentModel;
}

export function developmentModelOptions(models:string[]){
 return [...new Set(models.map(model=>model.trim()).filter(model=>isDevelopmentModel(model)))];
}

export const developmentQuotaMessage='Geliştirme modelinin kullanım sınırına ulaşıldı. İlerleme kaydedildi.';

// 502/PROVIDER_UNAVAILABLE bir kota hatası değildir; aynı isteği tekrar
// göndermek çözüm değildir. Director bu durumda durur ve model/rota değişimi ister.
export const providerUnavailableMessage='Sağlayıcı geçici olarak kullanılamıyor (502 / PROVIDER_UNAVAILABLE). Echo Director aynı isteği yeniden göndermeyecek; model veya rota değiştirip devam edin.';
export function isProviderUnavailableError(error:unknown){
 return /PROVIDER_UNAVAILABLE|PROVIDER_CIRCUIT_OPEN|gateway_error|\bstatus"?\s*:\s*502\b|\bstatus\s*:\s*502\b/i.test(String(error));
}

export const openCodeBalanceMessage='OpenCode bakiyesi yetersiz. Seçili model OpenCode Console üzerinden faturalandırılıyor. OpenCode Console üzerinden bakiye yükleyin veya model ayarlarından farklı bir OpenCode modeli seçin.';

// OpenCode Console bakiyesi bittiğinde 402 ve "Insufficient balance" döner.
// Bu, sağlayıcı kotasından farklıdır: bekleme veya yeniden deneme sonucu değiştirmez.
export function isOpenCodeBalanceError(error:unknown){
 const text=String(error);
 return /insufficient balance|"status"\s*:\s*402|\bstatus\s*:\s*402\b/i.test(text);
}

// Sağlayıcı kimliği, anahtarı veya hizmet erişimiyle ilgili hatalar model
// değiştirilerek çözülebilir. Bunlar gerçek kod hatalarından ayrı ele alınır.
export function isModelAccessError(error:unknown){
 const text=String(error);
 return /provider\.auth|key limit exceeded|invalid (?:api )?key|unauthorized|no auth|missing (?:api )?key|insufficient balance|"status"\s*:\s*40[123]\b|\bstatus\s*:\s*40[123]\b/i.test(text);
}

export function isDevelopmentQuotaError(error:unknown){
 return /RESOURCE_EXHAUSTED|QuotaFailure|input tokens per minute limit exceeded|rate limit exceeded|quota exceeded|\b429\b|too many requests|geliştirme modelinin kullanım sınırına ulaşıldı/i.test(String(error));
}
