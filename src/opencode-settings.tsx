import {useEffect,useRef,useState} from 'react';
import type {GatewayView,OpenCodeProviderView,OpenCodeSessionView,Snapshot} from './shared';
import {memoryKeyForUi} from './ui-utils';

type LoadState='idle'|'loading'|'loaded'|'failed';
const when=(value:number)=>{if(!value)return '—';try{return new Date(value).toLocaleString('tr-TR');}catch{return '—';}};

/** Bu projede sürdürülen OpenCode sohbetini gösterir; oturum proje yoluna bağlıdır. */
export function OpenCodeSessionSettings({data,action,busy,running}:{data:Snapshot;action:(fn:()=>Promise<unknown>)=>Promise<void>;busy:boolean;running:boolean}){
 const [session,setSession]=useState<OpenCodeSessionView>();
 // Yerel kayıt anlık güncellenir; CLI listesi ayrıca okunur.
 const stored=Object.values(data.state.openCodeSessions??{}).find(record=>memoryKeyForUi(record.projectPath)===memoryKeyForUi(data.project.path));
 const [sessionState,setSessionState]=useState<LoadState>('idle');
 const [notice,setNotice]=useState('');

 const refreshSession=async()=>{
  setSessionState('loading');
  try{setSession(await window.director.openCodeSession());setSessionState('loaded');}
  catch{setSession(undefined);setSessionState('failed');}
 };
 useEffect(()=>{setSession(undefined);setSessionState('idle');setNotice('');void refreshSession();},[data.project.path]);

 const active=session?.active??stored;
 const sessions=session?.sessions??[];

 const onResetProjectMemory=()=>{
  setNotice('');
  void action(async()=>{
   const result=await window.director.resetProjectMemory();
   if(!result)return;
   const details=[`${result.removedTasks} görev`,`${result.openCodeSessionsDeleted} OpenCode oturumu`,`${result.removedRuns} çalışma kopyası`,`${result.removedEvidence} kanıt klasörü`];
   setNotice('Proje hafızası sıfırlandı: '+details.join(', ')+'.'+(result.warning?' '+result.warning:''));
   await refreshSession();
  });
 };

 return <>
  <div className="auto-model-provider">
   <div className="auto-provider-head"><strong>OpenCode sohbeti</strong><div className="auto-provider-actions"><button className="secondary" type="button" disabled={busy||running} onClick={()=>void action(async()=>{await window.director.newOpenCodeSession();setNotice('Bu projede yeni OpenCode sohbeti açılacak.');await refreshSession();})}>Yeni sohbet başlat</button><button className="secondary reset-danger" type="button" disabled={busy||running||!data.project.exists} onClick={onResetProjectMemory}>Oturumları ve hafızayı sıfırla</button></div></div>
   {active?<p role="status" className="auto-session-active"><strong>Aynı sohbet sürüyor</strong> · {active.id}{active.title?' · '+active.title:''}<br/><small>{active.model??'Model seçilmedi'} · {active.turns} tur · son güncelleme {new Date(active.updatedAt).toLocaleString('tr-TR')}</small></p>:<p role="status">Bu projede henüz OpenCode sohbeti yok. İlk model turu yeni oturum açar.</p>}
   <small>Planlama ve geliştirme turları aynı OpenCode oturumunu sürdürür. Her proje kendi sohbetini açsın diye oturum proje yoluna bağlıdır; yeni proje yeni sohbet başlatır.</small>
   {sessionState==='failed'&&<small role="status">OpenCode CLI oturum listesi okunamadı; yerel kayıt gösteriliyor.</small>}
   {sessions.length>0&&<details className="one-detail"><summary>OpenCode oturum listesi · {sessions.length}</summary><ul aria-label="OpenCode oturumları">{sessions.slice(0,20).map(row=><li key={row.id}><span>{row.title||row.id}</span> <small>{when(row.updated)}{row.id===active?.id?' · aktif':''}</small></li>)}</ul></details>}
   {notice&&<small role="status">{notice}</small>}
  </div>
 </>;
}

/**
 * OpenCode sağlayıcı kataloğunu yönetir. API anahtarı yalnız form alanında tutulur
 * ve doğrudan OpenCode'un yerel API'sine iletilir; Echo Director saklamaz.
 */
export function OpenCodeProviders({action,busy,running,onChanged}:{action:(fn:()=>Promise<unknown>)=>Promise<void>;busy:boolean;running:boolean;onChanged:()=>void}){
 const [providers,setProviders]=useState<OpenCodeProviderView[]>([]);
 const [providerState,setProviderState]=useState<LoadState>('idle');
 const [query,setQuery]=useState('');
 const [target,setTarget]=useState('');
 const [label,setLabel]=useState('');
 const [notice,setNotice]=useState('');
 // Anahtar yalnız DOM alanında tutulur; React state, günlük veya dosyaya yazılmaz.
 const keyRef=useRef<HTMLInputElement>(null);

 const refreshProviders=async(report=false)=>{
  setProviderState('loading');
  try{setProviders(await window.director.openCodeProviders());setProviderState('loaded');}
  catch{setProviderState('failed');}
  if(report)onChanged();
 };
 useEffect(()=>{void refreshProviders();},[]);

 const filtered=providers.filter(provider=>!query.trim()||(provider.name+' '+provider.id).toLowerCase().includes(query.trim().toLowerCase()));
 const selected=providers.find(provider=>provider.id===target);
 const keyProviders=filtered.filter(provider=>provider.methods.some(method=>method.type==='key'));
 const connectionCount=providers.reduce((total,provider)=>total+provider.connections.length,0);

 const connect=()=>{
  const provider=target.trim(),key=keyRef.current?.value.trim()??'';
  if(!provider||!key)return;
  setNotice('');
  void action(async()=>{
   await window.director.connectOpenCodeProvider(provider,key,label.trim()||undefined);
   if(keyRef.current)keyRef.current.value='';
   setNotice(provider+' bağlantısı OpenCode’a eklendi.');
   await refreshProviders(true);
  });
 };
 const disconnect=(provider:OpenCodeProviderView,credential:string)=>{
  setNotice('');
  void action(async()=>{
   await window.director.disconnectOpenCodeProvider(provider.id,credential);
   setNotice(provider.name+' bağlantısı kaldırıldı.');
   await refreshProviders(true);
  });
 };
 // Echo Manipulator'un OpenCode genel ayarındaki sağlayıcı tanımları kimlik
 // bilgisi değildir; auth logout bunlara dokunmaz. Gateway tarafındaki yeni
 // uç çağrılarak config temizliği de kullanıcıya tek adımda sunulur.
 const removeGatewayProviders=async()=>{
  try{
   const result=await window.director.gatewayRemoveOpenCodeProviders();
   return result.removed.length?`Echo Manipulator ayarından kaldırılan sağlayıcılar: ${result.removed.join(', ')}`:'Echo Manipulator ayarında kaldırılacak sağlayıcı yok.';
  }catch(error){
   return 'Echo Manipulator ayarı temizlenemedi: '+(error instanceof Error?error.message:String(error));
  }
 };
 const removeEcho=()=>{
  setNotice('');
  void action(async()=>{
   const result=await window.director.removeEchoManipulatorProviders();
   if(result.cancelled)return;
   const gateway=await removeGatewayProviders();
   setNotice([result.removed?`Echo Manipulator bağlantıları kaldırıldı: ${result.removed}`:'',result.failed?`kaldırılamadı: ${result.failed}`:'',gateway].filter(Boolean).join(' · ')||'Echo Manipulator kaynaklı bağlantı bulunamadı.');
   await refreshProviders(true);
  });
 };
 const removeAll=()=>{
  setNotice('');
  void action(async()=>{
   const result=await window.director.removeAllOpenCodeProviders();
   if(result.cancelled)return;
   const gateway=await removeGatewayProviders();
   setNotice([result.removed?`Bağlı sağlayıcıların tamamı kaldırıldı: ${result.removed}`:'',result.failed?`kaldırılamadı: ${result.failed}`:'',gateway].filter(Boolean).join(' · ')||'Kaldırılacak bağlı sağlayıcı bulunamadı.');
   await refreshProviders(true);
  });
 };

 return <div className="auto-model-provider">
  <div className="auto-provider-head"><strong>Sağlayıcılar</strong><div className="auto-provider-actions"><button className="secondary" type="button" disabled={busy||running||providerState==='loading'} onClick={()=>void refreshProviders(true)}>{providerState==='loading'?'Sağlayıcılar okunuyor…':'Sağlayıcıları yenile'}</button></div><div className="auto-provider-actions"><button className="secondary" type="button" disabled={busy||running} onClick={removeEcho}>Echo Manipulator bağlantılarını kaldır</button><button className="secondary reset-danger" type="button" disabled={busy||running||connectionCount===0} onClick={removeAll}>Tüm bağlantıları kaldır</button></div></div>
  <small>API anahtarı doğrudan OpenCode’a iletilir; Echo Director anahtarı saklamaz veya göstermez. Bağlantı eklendikten sonra model listesi kendiliğinden yenilenir. Echo Manipulator kaynaklı bağlantılar ayrı etiketlenir ve tek tek veya topluca kaldırılabilir. Kaldırma işlemi hem OpenCode kimlik bilgilerini hem de Echo Manipulator’un genel ayara yazdığı sağlayıcı tanımlarını temizler.</small>
  {providerState==='failed'&&<small role="status">OpenCode sağlayıcı listesi okunamadı.</small>}
  <label className="auto-provider-search">Sağlayıcı ara<input type="search" value={query} placeholder="Google, OpenRouter, Groq…" disabled={busy||providerState==='loading'} onChange={event=>setQuery(event.target.value)}/></label>
  {selected?<div className="auto-provider-form">
   <strong>{selected.name} · API anahtarı</strong>
   <small>Anahtar doğrudan OpenCode’a iletilir; Echo Director anahtarı saklamaz veya göstermez.</small>
   <label>API anahtarı<input ref={keyRef} type="password" autoComplete="off" spellCheck={false} disabled={busy} placeholder="Anahtarı yapıştırın"/></label>
   <label>Etiket (isteğe bağlı)<input type="text" value={label} maxLength={80} disabled={busy} onChange={event=>setLabel(event.target.value)} placeholder="Örn. Kişisel"/></label>
   <div className="auto-provider-actions"><button className="secondary" type="button" disabled={busy||!selected.methods.some(method=>method.type==='key')} onClick={connect}>Bağlantı ekle</button><button className="secondary" type="button" disabled={busy} onClick={()=>{if(keyRef.current)keyRef.current.value='';setTarget('');setLabel('');}}>Vazgeç</button></div>
   {!selected.methods.some(method=>method.type==='key')&&<small role="status">Bu sağlayıcı API anahtarı yerine başka bir yöntem kullanıyor.</small>}
  </div>:<>
   {keyProviders.length===0?<small role="status">{providerState==='loading'?'Sağlayıcılar okunuyor…':'API anahtarıyla eklenebilen sağlayıcı bulunamadı.'}</small>:<ul className="auto-provider-list" aria-label="OpenCode sağlayıcıları">{keyProviders.slice(0,80).map(provider=><li key={provider.id}><div><strong>{provider.name}</strong> <small>{provider.id}</small></div><div className="auto-provider-actions">{provider.connections.map(connection=><span key={connection.id} className="auto-provider-connected">{connection.label}{connection.origin==='echo-manipulator'?' · Echo Manipulator’dan geldi':''} <button className="secondary" type="button" aria-label={provider.name+' · '+connection.label+' bağlantısını kaldır'} disabled={busy} onClick={()=>disconnect(provider,connection.id)}>Kaldır</button></span>)}<button className="secondary" type="button" disabled={busy} onClick={()=>{setTarget(provider.id);setLabel('');setNotice('');}}>API anahtarı ekle</button></div></li>)}</ul>}
  </>}
  {notice&&<small role="status">{notice}</small>}
 </div>;
}

/** Echo Manipulator Gateway bağlantısı. Anahtar yalnız form alanında tutulur. */
export function GatewaySettings({data,action,busy}:{data:Snapshot;action:(fn:()=>Promise<unknown>)=>Promise<void>;busy:boolean}){
 const gateway=data.gateway;
 const [baseUrl,setBaseUrl]=useState(gateway?.baseUrl??'http://127.0.0.1:4310');
 const [accountId,setAccountId]=useState(gateway?.accountId??'');
  const [modelId,setModelId]=useState(gateway?.modelId??'');
 const [enabled,setEnabled]=useState(gateway?.enabled??false);
 const tokenRef=useRef<HTMLInputElement>(null);
 const statusLabel:Record<string,string>={disabled:'Kapalı',disconnected:'Bağlı değil',connecting:'Bağlanıyor',connected:'Bağlı',error:'Hata'};
 const yesNo=(value:boolean|null)=>value===null?'bilinmiyor':value?'evet':'hayır';
 const size=(value:number|null)=>value===null?'—':value>=1024?Math.round(value/1024)+'K':String(value);
 const save=()=>void action(async()=>{
  await window.director.gatewayConfigure({enabled,baseUrl,token:tokenRef.current?.value??'',accountId:accountId.trim()||undefined,modelId:modelId.trim()||undefined});
  if(tokenRef.current)tokenRef.current.value='';
 });
 const view:GatewayView|undefined=gateway;
 const connected=view?.status==='connected';
 const sourceLabel=(provider:string)=>[provider||'sağlayıcı bilinmiyor',connected?'Echo Manipulator’dan':''].filter(Boolean).join(' · ');
 const connectedProviders=connected?[...new Set((view?.models??[]).map(model=>model.provider).filter(Boolean))]:[];
 return <div className="auto-model-provider">
  <div className="auto-provider-head"><strong>Echo Manipulator Gateway</strong><span className="dashboard-badge">{statusLabel[view?.status??'disabled']}</span></div>
  {connected&&<small role="status">Bağlı sağlayıcılar: {connectedProviders.length?connectedProviders.join(', '):'bilinmiyor'} · Echo Manipulator’dan geldi.</small>}
  <small>Gateway anahtarı Windows DPAPI ile şifrelenir ve arayüze gönderilmez. Yalnızca yerel adresler kabul edilir.</small>
  <label className="auto-provider-search">Gateway adresi<input type="text" value={baseUrl} maxLength={300} disabled={busy} onChange={event=>setBaseUrl(event.target.value)} placeholder="http://127.0.0.1:4310"/></label>
  <label className="auto-provider-search">Hesap UUID'si (isteğe bağlı)<input type="text" value={accountId} maxLength={80} disabled={busy} onChange={event=>setAccountId(event.target.value)} placeholder="Birden fazla hesap varsa zorunlu"/></label>
  <label className="auto-provider-search">Akıllı parçalama modeli<select value={modelId} disabled={busy} onChange={event=>setModelId(event.target.value)}><option value="">Seçilmedi · kapasite bilinmiyor</option>{(view?.models??[]).filter(model=>model.inferenceApproved).map(model=><option key={model.id} value={model.id}>{model.name} · {connected?sourceLabel(model.provider):model.upstream}</option>)}</select></label>
  <small>Akıllı parçalama, seçilen Gateway modelinin gerçek bağlam/çıktı kapasitesine göre görevleri böler.</small>
  <label className="auto-provider-search">Director anahtarı<input ref={tokenRef} type="password" autoComplete="off" spellCheck={false} disabled={busy} placeholder="Yeni anahtar; boş bırakırsanız saklanan kullanılır"/></label>
  <label><input type="checkbox" checked={enabled} disabled={busy} onChange={event=>setEnabled(event.target.checked)}/> Gateway bağlantısını etkinleştir</label>
  <div className="auto-provider-actions"><button className="secondary" type="button" disabled={busy} onClick={save}>Kaydet ve bağlan</button><button className="secondary" type="button" disabled={busy} onClick={()=>void action(async()=>{await window.director.gatewayRefresh();})}>Durumu yenile</button></div>
  {view?.error&&<p role="alert">{view.error}</p>}
  {view?.lastIncident&&<small role="alert">Son Gateway olayı: {view.lastIncident.code} · {view.lastIncident.message}{view.lastIncident.retryAt?' · yeniden deneme '+when(view.lastIncident.retryAt):''}{view.lastIncident.gatewayRequestId?' · '+view.lastIncident.gatewayRequestId:''}</small>}
  {view?.checkedAt&&<small role="status">Son kontrol: {when(new Date(view.checkedAt).getTime())} · {view.models.length} model{view.client?' · '+view.client:''}</small>}
  {view?.requestId&&<small>İstek kimliği: {view.requestId}{view.gatewayRequestId?' · Gateway: '+view.gatewayRequestId:''}</small>}
  {view&&view.models.length>0&&<ul aria-label="Gateway modelleri">{view.models.slice(0,20).map(model=><li key={model.id}><div><strong>{model.name}</strong> <small>{model.upstream} · {connected?sourceLabel(model.provider):'Gateway kaydı'}</small></div><small>Bağlam {size(model.quota.contextWindow)} · çıktı {size(model.quota.outputTokens)} · araç {yesNo(model.capabilities.toolCalling)} · görsel {yesNo(model.capabilities.vision)} · JSON {model.capabilities.jsonReliability} · ayırma {size(model.quota.inputReservation)}/{size(model.quota.outputReservation)}{model.quota.quotaWaitMs!==null?' · bekleme '+model.quota.quotaWaitMs+'ms':''}{model.quota.source==='opencode-profile'?' · profil okundu':''} · RPM/TPM/RPD/TPD/eşzamanlı bilinmiyor</small><div className="auto-provider-actions"><button className="secondary" type="button" disabled={busy||!view.accountId} onClick={()=>void action(()=>window.director.gatewayProfile(model.id))}>Profil oku</button>{model.quota.observedAt&&<small>Gözlem: {when(Date.parse(model.quota.observedAt))}</small>}</div></li>)}</ul>}
  <small>{view?.quotaNote??'Gateway kota kuralları Director anahtarıyla okunamaz; bilinmeyen alanlar tahmin edilmez.'}</small>
 </div>;
}
