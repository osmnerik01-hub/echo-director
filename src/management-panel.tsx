import {Activity,Cpu,GitBranch,ShieldCheck,Workflow} from 'lucide-react';
import type {Snapshot} from './shared';
import {managementStatus,type ManagementQuotaLine} from './management-status';

const unknown='Bilinmiyor';
function Counts({items}:{items:Array<{label:string;value:number;key:string}>}){
 return <dl className="management-counts">{items.map(item=><div key={item.key}>
  <dt>{item.label}</dt><dd data-management-count={item.key}>{item.value}</dd>
 </div>)}</dl>;
}
function Facts({items}:{items:Array<{label:string;value:string}>}){
 return <dl className="management-facts">{items.map(item=><div key={item.label}>
  <dt>{item.label}</dt><dd>{item.value}</dd>
 </div>)}</dl>;
}
function Quota({lines,source}:{lines:ManagementQuotaLine[];source:string}){
 if(lines.length===0)return <small className="management-note">Kota yalnızca seçili model için Gateway kaydından okunur.</small>;
 return <dl className="management-quota">{lines.map(line=><div key={line.label} data-management-quota={line.label}>
  <dt>{line.label}</dt><dd className={line.known?'is-known':''}>{line.value}</dd>
 </div>)}<div className="management-quota-source"><dt>Kaynak</dt><dd>{source}</dd></div></dl>;
}

/** PAKET 9 — mevcut dashboard içinde tek bir akıllı yönetim paneli. */
export function ManagementPanel({data}:{data:Snapshot}){
 const view=managementStatus(data);
 const selectedGatewayModel=view.gateway.models.find(model=>model.selected);
 const taskCounts=[
  {key:'queued',label:'Kuyrukta',value:view.tasks.queued},{key:'processing',label:'İşleniyor',value:view.tasks.processing},
  {key:'waitingForQuota',label:'Kota bekliyor',value:view.tasks.waitingForQuota},{key:'completed',label:'Tamamlandı',value:view.tasks.completed}
 ];
 return <section id="management-area" tabIndex={-1} className="dashboard-card dashboard-management" aria-label="Akıllı yönetim paneli">
  <div className="dashboard-card-heading"><span className="dashboard-card-icon"><Activity size={19}/></span>
   <div><small>SİSTEM DURUMU</small><h2>Akıllı yönetim paneli</h2></div>
   <span className={`dashboard-badge ${view.gateway.connected?'is-live':''}`}>{view.gateway.connected?'Canlı kayıtlar':'Kayıtlar'}</span>
  </div>
  <div className="management-grid">
   <details className="management-block management-collapsible" aria-label="Gateway ve model durumu">
    <summary><Cpu size={15}/> Gateway ve model durumu
     <span className="management-collapse-meta">{view.gateway.models.length} model · {view.gateway.connected?'Bağlı':'Kayıtlar'}{selectedGatewayModel?` · ${selectedGatewayModel.fullName}`:''}</span>
    </summary>
    <div className="management-block-body">
     <Facts items={[
      {label:'Echo Manipulator',value:view.gateway.label},
      {label:'Bağlantı kaydı',value:view.gateway.detail},
      {label:'Otomatik onarım modeli',value:view.gateway.repairModel?`${view.gateway.repairModel} · yapılandırılmış`:'Yapılandırma kaydı yok'}
     ]}/>
     {view.gateway.models.length===0?<small className="management-note">Gateway model kaydı yok; model durumu tahmin edilmez.</small>:<ul className="management-models">{view.gateway.models.map(model=><li key={model.id}>
      <strong>{model.name}</strong>
      {model.fullName&&model.fullName!==model.name&&<small className="management-model-full" title={model.fullName}>{model.fullName}</small>}
      <small>{model.provider} · {model.availability}{model.freeTier?' · yerel ücretsiz listesi':''}{model.selected?' · seçili':''}{view.gateway.connected?' · Echo Manipulator’dan':''}</small>
     </li>)}</ul>}
     <Quota lines={selectedGatewayModel?.quota??[]} source={selectedGatewayModel?.quotaSource??unknown}/>
     {view.gateway.quotaNote&&<small className="management-note">{view.gateway.quotaNote}</small>}
     <Counts items={taskCounts}/>
    </div>
   </details>
   <section className="management-block" aria-label="Yol haritası kapsam göstergesi">
    <h3><Workflow size={15}/> Yol haritası kapsamı</h3>
    {view.roadmap.available?<Counts items={[
     {key:'roadmapTotal',label:'Toplam gereksinim',value:view.roadmap.total},
     {key:'roadmapPlaced',label:'Aşamalara yerleştirilen',value:view.roadmap.placed},
     {key:'roadmapMissing',label:'Eksik',value:view.roadmap.missing},
     {key:'roadmapCompleted',label:'Tamamlanan',value:view.roadmap.completed},
     {key:'roadmapVerified',label:'Doğrulanmış',value:view.roadmap.verified}
    ]}/>:<small className="management-note">Yol haritası kaydı henüz yok; sayılar uydurulmaz.</small>}
    {view.roadmap.advisory&&<small className="management-note">Danışman kapsam modu: gereksinimler tüm aşamalara eşleşti; bağımsız kapsam kanıtı yok.</small>}
   </section>
   <section className="management-block" aria-label="Geliştirme izleme">
    <h3><GitBranch size={15}/> Geliştirme izleme</h3>
    <Facts items={[
     {label:'Aktif paket',value:view.development.activePackage},
     {label:'Aktif görev',value:view.development.activeTask},
     {label:'Kullanılan model',value:view.development.model},
     {label:'Tahmini bağlam tüketimi',value:view.development.context},
     {label:'Bağlam kaynağı',value:view.development.contextSource},
     {label:'Gateway kota durumu',value:view.development.gatewayQuota},
     {label:'Son test sonucu',value:view.development.lastTest},
     {label:'Son otomatik onarım',value:view.development.lastRepair},
     {label:'Git commit',value:view.development.gitCommit},
     {label:'Git push',value:view.development.gitPush}
    ]}/>
   </section>
   <section className="management-block" aria-label="Otomatik onarım paneli">
    <h3><ShieldCheck size={15}/> Otomatik onarım</h3>
    {view.repair.available?<>
     <Facts items={[
      {label:'Tespit edilen hata',value:view.repair.error},
      {label:'Hatanın kaynağı',value:view.repair.source},
      {label:'Big Pickle analizi',value:view.repair.analysis},
      {label:'Geri alma durumu',value:view.repair.rollback}
     ]}/>
     <small className="management-note">Değiştirilen dosyalar: {view.repair.files.length?view.repair.files.join(', '):'Kayıt yok'}</small>
     <div className="management-checks">{view.repair.checks.length?view.repair.checks.map(check=><div key={check.name}>
      <span className={check.status==='passed'?'check-pass':check.status==='failed'?'check-fail':''}>{check.name}</span><small>{check.status} · {check.detail}</small>
     </div>):<small className="management-note">Test kaydı yok.</small>}</div>
    </>:<small className="management-note">Onarım kaydı yok; hata veya sonuç tahmin edilmez.</small>}
   </section>
   <section className="management-block" aria-label="Uçtan uca doğrulama">
    <h3><Workflow size={15}/> Uçtan uca doğrulama</h3>
    {view.e2e.available?<>
     <Facts items={[
      {label:'Senaryolar',value:`${view.e2e.passed}/${view.e2e.total} başarılı · ${view.e2e.acceptable?'kabul edilebilir':'eksik kanıt'}`},
      {label:'Büyük test akışı',value:view.e2e.flow},
      {label:'Gereksinim kapsama',value:view.e2e.coverage},
      {label:'Sağlayıcı çağrısı',value:view.e2e.providerCalls},
      {label:'Otomatik onarım',value:view.e2e.repair},
      {label:'Gerçek uygulama testi',value:view.e2e.realApp},
      {label:'Git yayını',value:view.e2e.git},
      {label:'Rapor zamanı',value:view.e2e.generatedAt}
     ]}/>
     <small className="management-note">{[view.e2e.failures.length?`Başarısız senaryolar: ${view.e2e.failures.join(', ')}`:'',
      view.e2e.flowFailures.length?`Eksik akış adımları: ${view.e2e.flowFailures.join(', ')}`:'',
      'Simülasyon gerçek sağlayıcı kanıtı olarak sunulmaz.'].filter(Boolean).join(' · ')}</small>
    </>:<small className="management-note">Uçtan uca doğrulama raporu yok; sonuç uydurulmaz.</small>}
   </section>
  </div>
 </section>;
}
