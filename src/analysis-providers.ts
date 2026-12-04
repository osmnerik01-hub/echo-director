export const analysisProviders = {
 openrouter: {name:'OpenRouter', endpoint:'https://openrouter.ai/api/v1/chat/completions', model:'openrouter/free', note:'Ücretsiz kullanım için openrouter/free veya :free ile biten bir model seçin.'},
 meta: {name:'Meta Model API', endpoint:'https://api.meta.ai/v1/responses', model:'muse-wonder-1.0', note:'Meta geliştirici panelinden alınan Model API anahtarı gerekir. Standart kullanım ücretlidir.'},
 ollama: {name:'Ollama · yerel', endpoint:'http://127.0.0.1:11434/v1/chat/completions', model:'', note:'Ollama çalışırken bilgisayarınıza indirilmiş bir model seçin. Yerel bağlantı için anahtar gerekmez.'},
 custom: {name:'Özel uyumlu API', endpoint:'', model:'', note:'Chat Completions veya Responses uyumlu sağlayıcının tam adresini girin.'},
} as const;

export type AnalysisProviderId = keyof typeof analysisProviders;
export const analysisProviderIds = Object.keys(analysisProviders) as AnalysisProviderId[];

export interface AnalysisProfileView {
 endpoint:string;
 model:string;
 hasKey:boolean;
}
