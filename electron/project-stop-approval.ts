import type {ForceApproval} from './process-supervisor.js';

// Yönetilen proje süreçleri zaten kimlik doğrulamasından geçmiştir. Onaylı bir
// geliştirme görevinin derleme/doğrulama adımında bu süreçleri kapatmak için
// kullanıcı penceresi beklemeden zorla kapatma izni verilir.
export const approveManagedProcesses:ForceApproval=async processes=>processes.length>0;

// Geliştirme modelinin project_stop aracı yalnızca bu görevin ve bu oturumun
// doğrulanmış süreçlerini zorla kapatabilir. Farklı görev/oturum süreçleri
// otomatik onay kapsamına girmez.
export function turnProcessesApproval(session:string,taskId:string):ForceApproval{
 return async processes=>Boolean(session&&taskId)&&processes.length>0&&
  processes.every(process=>process.session===session&&process.taskId===taskId);
}

// Derleme/test komutlarının alt süreçleri de Director tarafından başlatılmıştır.
// Zaman aşımında veya komut kapanışında bunları kapatmak için kullanıcı
// penceresi beklenmez; aksi halde otomatik geliştirme kilitlenir.
export const approveValidationProcesses:ForceApproval=async processes=>
 processes.length>0&&processes.every(process=>process.service==='validation');

// Director kendi yürüttüğü çalışma sırasında yönettiği süreçleri kullanıcıya
// sormadan kapatabilir. Otomatik geliştirme kaydı varken (duraklatılmış hariç)
// ve doğrulama komutlarının alt süreçlerinde onay penceresi açılmaz. Uygulama
// boştayken kullanıcı kendi başlattığı durdurmayı onaylar.
export interface ForceCloseState{automatic?:string;workflow?:string}
export function directorForceApproval(state:()=>ForceCloseState,prompt:ForceApproval):ForceApproval{
 return async processes=>{
  if(!processes.length)return false;
  if(processes.every(process=>process.service==='validation'))return true;
  const {automatic,workflow}=state();
  if(automatic&&automatic!=='paused')return true;
  if(!automatic&&workflow&&workflow!=='Idle'&&workflow!=='Paused')return true;
  return await prompt(processes);
 };
}
