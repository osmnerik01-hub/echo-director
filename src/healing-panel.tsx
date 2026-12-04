import {useEffect,useState} from 'react';import type {Snapshot,HealingSourceView,PromotionMode,PromotionResult} from './shared';import {logDate} from './technical-logs';import {defaultDevelopmentModel} from './development-quota';
export function HealingPanel({data,action}:{data:Snapshot;action:(fn:()=>Promise<unknown>)=>unknown}){
  const healing=data.healing,enabled=Boolean(data.state.settings.selfHealingEnabled),improving=Boolean(data.state.settings.selfImprovementEnabled),progress=healing?.progress;
  const [checked,setChecked]=useState(enabled),[pending,setPending]=useState(false),[improveChecked,setImproveChecked]=useState(improving);useEffect(()=>setImproveChecked(improving),[improving]);useEffect(()=>setChecked(enabled),[enabled]);
  const [kind,setKind]=useState<'feature'|'repair'>('feature');
  const [description,setDescription]=useState('');
  const [submitted,setSubmitted]=useState(false);
  const sourceRoot=typeof data.state.settings.healingSourceRoot==='string'?data.state.settings.healingSourceRoot:undefined;
  const projectRoot=typeof data.state.settings.projectPath==='string'?data.state.settings.projectPath:undefined;
  const [sourceView,setSourceView]=useState<{director?:HealingSourceView;project?:HealingSourceView}>({});
  const [transferTargets,setTransferTargets]=useState<Record<PromotionMode,boolean>>({director:true,project:true});
  const [transferStatus,setTransferStatus]=useState('');
  const refreshSources=async()=>{
   try{
    const [director,project]=await Promise.all([
     window.director.healingSourceView(sourceRoot,'director'),
     window.director.healingSourceView(projectRoot,'project')
    ]);
    setSourceView({director,project});
   }catch{setSourceView({});}
  };
  useEffect(()=>{void refreshSources();},[sourceRoot,projectRoot,progress?.id,progress?.phase]);
  const promote=async()=>{
   const manifest=sourceView.director;
   if(!manifest?.version||!manifest.changes.length)return;
   const modes=(['director','project'] as PromotionMode[]).filter(mode=>transferTargets[mode]&&sourceView[mode]?.valid);
   if(!modes.length)return;
   const targets=modes.map(mode=>({mode,target:(mode==='director'?sourceRoot:projectRoot)??''})).filter(item=>item.target);
   const fileList=manifest.changes.map(change=>'· '+change.path+' ('+change.kind+')').join('\n');
   if(!window.confirm('Doğrulanmış onarım değişiklikleri seçili kaynak ağaçlarına kopyalansın mı?\n\n'+fileList+'\n\n'+targets.map(item=>item.target).join('\n')+'\n\nGit commit veya push yapılmaz; değişiklikler SourceTree’de incelemeniz için kalır.'))return;
   setPending(true);setTransferStatus('');
   const results:PromotionResult[]=[];
   try{
    await action(async()=>{
     for(const {mode,target} of targets)results.push(await window.director.promoteHealingSource(target,mode));
    });
    const applied=results.flatMap(result=>result.applied);
    const skipped=results.flatMap(result=>result.skipped);
    setTransferStatus(results.some(result=>!result.ok)?'Aktarım doğrulaması başarısız; dosyalar geri alındı.':applied.length?'Aktarıldı: '+applied.join(', ')+(skipped.length?' · Eşleşmeyen projede atlanan: '+skipped.join(', '):''):'Aktarılacak eşleşen dosya yok.');
   }catch(error){setTransferStatus('Aktarım yapılamadı: '+String(error));}
   finally{setPending(false);void refreshSources();}
  };
  const manifest=sourceView.director;
  return <section className="one-stage" aria-label="Kendini iyileştir">{data.devMode&&<p role="status"><strong>Geliştirme modu.</strong> Kaynak değişiklikleri anında yeniden derlenir; onarımın anlık görüntüsü bu oturumda devre dışıdır. Release gerekmez.</p>}<label style={{display:'flex',alignItems:'center',gap:10}}><input type="checkbox" checked={checked} disabled={pending} onChange={async event=>{const value=event.target.checked;setChecked(value);setPending(true);await action(()=>window.director.setSelfHealing(value));setPending(false);}}/> <strong>Kendini iyileştir</strong></label>
  <label style={{display:'flex',alignItems:'center',gap:10,marginTop:12}}><input type="checkbox" checked={improveChecked} disabled={pending} onChange={async event=>{const value=event.target.checked;setImproveChecked(value);setPending(true);let done=false;try{await action(async()=>{await window.director.setSelfImprovement(value);done=true;});}finally{if(!done)setImproveChecked(improving);setPending(false);}}}/> <strong>Kendini geliştir</strong></label>
  <p>{improving?'Eksik teknoloji profillerini algılar. Proje önizlemesinde gözlenen hataları düzeltme fikirlerine ekler. Director için yenilik ve onarım isteklerini aşağıdan verebilirsiniz.':'Kendini geliştir modu, teknoloji desteğini ve proje çalışma hatalarını izler.'}</p>
  {healing?.improvement&&<small>{healing.improvement.learnedProfiles} kayıtlı profil · {healing.improvement.verifiedProfiles} projede çalıştırma doğrulandı</small>}
  <p>{enabled||improving?(healing?.status?.summary||'Yerel kurtarma ve bağımsız çökme gözetmeni hazırlanıyor.'):`Hata ve takılmaları izle; önce yerel kurtarma, gerekirse OpenCode ${defaultDevelopmentModel} ile Director kaynak onarımı yap.`}</p>
  {healing?.request&&['repairing','validating','activating','waiting-credits'].includes(healing.status?.phase??'')&&<p><strong>{healing.request.purpose==='feature'?'Yeni Director özelliği':'Director onarımı'}</strong> · {healing.request.message}</p>}
  {(enabled||improving)&&<button className="secondary" onClick={()=>action(()=>window.director.setDirectorWorkPaused(!healing?.workPaused))}>{healing?.workPaused?'Director kuyruğunu devam ettir':'Director çalışmasını durdur'}</button>}
  {healing?.rollbackAvailable&&<button className="secondary" disabled={pending||data.projectBusy} onClick={()=>action(()=>window.director.rollbackDirector())}>Önceki Director sürümüne dön</button>}
  <small>Kaynak onarımı yalnızca OpenCode {defaultDevelopmentModel} ile yapılır; Gateway veya model erişilemezse bekler. Saatte en fazla 2 onarım; aynı hata için 30 dakikada 1. Derleme, tam test ve gerçek uygulama kontrolü geçtikten sonra otomatik yeniden açılır. Başarısız sürüm geri alınır. Proje testlerinin sonucu değiştirilmez.</small>
  {(enabled||improving)&&<section className="one-detail" aria-label="Director geliştirme isteği">
   <h3>Director’a görev ver</h3>
   <p>Bu görev Director’ın kendi aday sürümü içindir. Seçili projenin hatalarını Çalıştırma panelindeki geliştirme fikirlerinden yönetebilirsiniz.</p>
   <form onSubmit={event=>{
    event.preventDefault();
    if(description.trim().length<10||pending)return;
    setPending(true);setSubmitted(false);
    void Promise.resolve(action(async()=>{
     await window.director.submitDirectorImprovement(kind,description.trim());
     setDescription('');setSubmitted(true);
    })).finally(()=>setPending(false));
   }}>
    <label>İstek türü <select value={kind} disabled={pending} onChange={event=>setKind(event.target.value as typeof kind)}><option value="feature">Yeni Director özelliği</option><option value="repair">Director hatasını düzelt</option></select></label>
    <label>İstenen sonuç<textarea value={description} disabled={pending} maxLength={6000} onChange={event=>{setDescription(event.target.value);setSubmitted(false);}} placeholder={kind==='feature'?'Örnek: Uzun analizlerde kalan parça sayısını görev geçmişinde göster.':'Hatayı, nasıl oluştuğunu ve beklenen sonucu yazın.'}/></label>
    <button className="secondary" disabled={pending||description.trim().length<10}>Kuyruğa ekle</button>
   </form>
   {submitted&&<p role="status">İstek kaydedildi. Geliştirme durumunu aşağıdan takip edebilirsiniz.</p>}
   {Boolean(healing?.incidents.some(item=>['director-feature','director-report'].includes(item.source)))&&<ol aria-label="Director istekleri">
    {healing?.incidents.filter(item=>['director-feature','director-report'].includes(item.source)).map(item=><li key={item.id}><details open={item.status!=='resolved'}>
     <summary><strong>{item.source==='director-feature'?'Yeni özellik':'Director hatası'} · {({queued:'Kuyrukta',recovering:'Hazırlanıyor','repair-requested':'İşleme alındı',attention:'İnceleme gerekli',resolved:'Tamamlandı','waiting-credits':'Erişim bekliyor'} as Record<string,string>)[item.status]??item.status}</strong></summary>
     <p>{item.message}</p><small>{logDate(item.at)}{item.detail?' · '+item.detail:''}</small>
     {item.status==='attention'&&<button type="button" className="one-small-link" onClick={()=>action(()=>window.director.retryHealing(item.id))}>Bu isteği yeniden dene</button>}
    </details></li>)}
   </ol>}
  </section>}
  {(enabled||improving)&&<section className="one-detail" aria-label="Kendini geliştirme süreci"><h3>Kendini geliştirme süreci</h3>{progress?<><strong role="status">{{analyzing:'İnceliyor ve geliştiriyor',validating:'Derleme ve test çalışıyor',activating:'Yeni sürüm açılıyor',completed:'Yeni sürüm kullanıma alındı',failed:'Doğrulamada durdu',cancelled:'Çalışma durduruldu','waiting-credits':'Erişim bekliyor',unknown:'Durum doğrulanamadı'}[progress.phase]}</strong><p>{progress.summary}</p><small>Başlangıç: {logDate(progress.startedAt)} · Son işlem: {logDate(progress.updatedAt)}{progress.legacy?' · Önceki kayıtlar':''}</small><ol aria-label="Geliştirme kontrolleri">{progress.checks.map(check=><li key={check.name}>{check.status==='passed'?'✓':check.status==='failed'?'✕':check.status==='running'?'↻':'•'} {check.name} · {{passed:'Geçti',failed:'Başarısız',running:'Çalışıyor',unknown:'Sonuç bilinmiyor'}[check.status]}{check.detail&&<small> · {check.detail}</small>}</li>)}</ol><details><summary>Yapılan değişiklikler · {progress.files.length}</summary>{progress.files.length?<ul>{progress.files.map(file=><li key={file}>{file}</li>)}</ul>:<p>Dosya değişikliği kaydı henüz yok.</p>}</details><details><summary>Canlı günlük ve işlem geçmişi</summary>{progress.events.map((event,index)=><p key={index}>{logDate(event.at)} · {event.text}</p>)}<pre style={{maxHeight:260,overflow:'auto',whiteSpace:'pre-wrap'}}>{progress.logs.join('\n')||'İlk günlük bekleniyor.'}</pre>{progress.stage&&<small>Kanıt klasörü: {progress.stage}</small>}</details>{['failed','waiting-credits'].includes(progress.phase)&&<button className="secondary" disabled={pending} onClick={()=>action(()=>window.director.retryHealing())}>Geliştirmeyi yeniden dene</button>}</>:<p>Henüz kendini geliştirme işlemi yok. Eksik profil veya Director hatası bulunduğunda aşamalar burada görünecek.</p>}</section>}
  {manifest?.version&&<section className="one-detail" aria-label="Onaylı kaynak aktarımı">
   <h3>Onaylı kaynak aktarımı</h3>
   <p>Doğrulanmış onarımın dosya farkı aşağıda listelenir. Onay verilirse değişiklikler seçili kaynak ağaçlarına kopyalanır; commit/push yapılmaz.</p>
   <details open><summary>Değişiklikler · {manifest.changes.length} · {manifest.version.slice(0,8)}</summary><ul>{manifest.changes.map(change=><li key={change.path}><code>{change.path}</code> · {({modified:'değiştirildi',added:'eklendi',deleted:'silindi'} as Record<string,string>)[change.kind]}{change.beforeHash&&change.afterHash?' · '+change.beforeHash.slice(0,8)+' → '+change.afterHash.slice(0,8):''}</li>)}</ul></details>
   <label style={{display:'flex',alignItems:'center',gap:8,marginTop:8}}><input type="checkbox" checked={transferTargets.director} disabled={pending||!sourceView.director?.valid} onChange={event=>setTransferTargets({...transferTargets,director:event.target.checked})}/> Director kaynak deposu {sourceRoot||'(klasör seçilmedi)'}</label>
   {sourceView.director?.reason&&<small>{sourceView.director.reason}</small>}
   <button className="secondary" disabled={pending} onClick={()=>action(()=>window.director.chooseHealingSourceRoot().then(value=>{if(value)void refreshSources();}))}>Director kaynak klasörünü seç</button>
   <label style={{display:'flex',alignItems:'center',gap:8,marginTop:8}}><input type="checkbox" checked={transferTargets.project} disabled={pending||!sourceView.project?.valid} onChange={event=>setTransferTargets({...transferTargets,project:event.target.checked})}/> Seçili proje {projectRoot||'(proje seçilmedi)'}</label>
   {sourceView.project?.reason&&<small>{sourceView.project.reason}</small>}
   <p><button className="secondary" disabled={pending||!manifest.changes.length||!(['director','project'] as PromotionMode[]).some(mode=>transferTargets[mode]&&sourceView[mode]?.valid)} onClick={()=>void promote()}>Seçili kaynak ağaçlarına onaylı aktar</button></p>
   {transferStatus&&<p role="status">{transferStatus}</p>}
   {manifest.history.length>0&&<details><summary>Aktarım geçmişi · {manifest.history.length}</summary><ul>{manifest.history.map((item,index)=><li key={index}>{logDate(item.at)} · {item.mode} · {item.target} · {item.ok?'başarılı':'geri alındı'} · {item.files.join(', ')}</li>)}</ul></details>}
  </section>}
  {(enabled||improving)&&<details className="one-detail"><summary>İyileştirme günlüğü · {healing?.incidents.length??0}</summary><p>Onarım modeli: OpenCode {defaultDevelopmentModel} · Seçili geliştirme modeli: {data.state.settings.modelId||'Codex varsayılanı'} · {data.state.settings.reasoningEffort||'Varsayılan düşünme'}</p>{healing?.status&&<p>{logDate(healing.status.at)} · {healing.status.summary}</p>}{healing?.incidents.map(item=><details key={item.id}><summary>{logDate(item.at)} · {({queued:'Bekliyor',recovering:'Kurtarılıyor',resolved:'Yerel kurtarma uygulandı','repair-requested':'Kaynak onarımı istendi',attention:'İnceleme gerekiyor','waiting-credits':'Kredi bekleniyor'} as Record<string,string>)[item.status]||item.status}</summary><pre>{item.message}</pre><p>{item.detail}</p></details>)}{['attention','waiting-credits'].includes(healing?.status?.phase??'')&&<button className="secondary" onClick={()=>action(()=>window.director.retryHealing())}>Onarımı yeniden dene</button>}</details>}
  {(enabled||improving)&&<details className="one-detail"><summary>Yetenek geliştirme geçmişi · {healing?.improvement?.opportunities.length??0}</summary>{healing?.improvement?.opportunities.map(item=><article key={item.id}><strong>{{detected:'Eksik yetenek bulundu',queued:'Geliştirme kuyruğunda',available:'Profil çalıştırma doğrulaması bekliyor',verified:'Gerçek çalıştırma doğrulandı'}[item.status]}{progress?.capabilityKey===item.id&&progress.phase==='failed'?' · Son deneme başarısız':''}</strong><p>{item.project}</p><p>{item.detail}</p><small>{logDate(item.at)}</small></article>)}</details>}
  </section>;
}
