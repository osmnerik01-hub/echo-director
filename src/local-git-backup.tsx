import {useState} from 'react';
import type {LocalGitBackup,LocalGitBackupAction} from './shared';

export function LocalGitBackupPanel({project,disabled,sourceTree,action}:{
 project:string;disabled:boolean;sourceTree:boolean;action:(fn:()=>Promise<unknown>)=>Promise<void>;
}){
 const [status,setStatus]=useState<LocalGitBackup>();
 const [selected,setSelected]=useState<string[]>([]);
 const [message,setMessage]=useState('');
 const git=status?.git;
 const files=git?.exactRoot?git.files:[];
 const selection=selected.filter(file=>files.some(item=>item.path===file));
 const run=(input:LocalGitBackupAction)=>action(async()=>{
  const result=await window.director.localGitBackup(input);
  if(result.project!==project)return;
  setStatus(result);
  if(input.kind==='commit'){setSelected([]);setMessage('');}
 });
 return <details className="one-detail" onToggle={event=>{if(event.currentTarget.open&&project&&!status)void run({kind:'status'});}}>
  <summary>Yerel Git yedeği</summary>
  <p>Kaynak klasörü <code>{project}</code></p>
  <p>Yedek konumu <code>{status?.backupPath??'D:\\GitBackups'}</code>{status?.remote&&<> · {status.remote}</>}</p>
  {git&&<p>{git.branch&&<>Dal <strong>{git.branch}</strong> · </>}{status?.backedUpCommit?`Yedekteki commit ${status.backedUpCommit.slice(0,10)}`:git.message}</p>}
  <div className="tool-actions">
   {!status?.backupPath&&<button className="secondary" disabled={disabled||!status} onClick={()=>void run({kind:'prepare'})}>Yerel yedeği hazırla</button>}
   <button className="secondary" disabled={disabled||!status?.backupPath||!git?.head||!git.branch||status.backedUpCommit===git.head} onClick={()=>void run({kind:'push'})}>Commitleri yerel yedeğe gönder</button>
   <button className="secondary" disabled={disabled||!sourceTree||!git?.exactRoot} onClick={()=>void run({kind:'sourcetree'})}>Kaynak depoyu SourceTree’de aç</button>
   <button className="secondary" disabled={disabled} onClick={()=>void run({kind:'status'})}>Yenile</button>
  </div>
  {git?.exactRoot&&files.length>0&&<>
   <p>İlk commit öncesinde <code>.gitignore</code> ve seçili dosyaları gözden geçir. Yerel yedek commit geçmişini olduğu gibi saklar.</p>
   <details className="one-detail">
    <summary>Yerel commit oluştur · {files.length} dosya listeleniyor</summary>
    <div className="tool-actions">
     <button className="secondary" disabled={disabled||selection.length===files.length} onClick={()=>setSelected(files.map(file=>file.path))}>Listelenenlerin tümünü seç</button>
     <button className="secondary" disabled={disabled||!selection.length} onClick={()=>setSelected([])}>Seçimi temizle</button>
     <span>{selection.length} dosya seçili</span>
    </div>
    <div className="git-file-list">{files.map(file=><label key={file.path}>
     <input type="checkbox" checked={selection.includes(file.path)} disabled={disabled} onChange={event=>{const checked=event.target.checked;setSelected(previous=>checked?[...previous,file.path]:previous.filter(item=>item!==file.path));}}/>
     <span>{file.status}</span><code>{file.path}</code>
    </label>)}</div>
    <label>Yerel commit mesajı<input value={message} disabled={disabled} maxLength={2000} onChange={event=>setMessage(event.target.value)}/></label>
    <button className="secondary" disabled={disabled||!git.branch||Boolean(git.conflicted)||!selection.length||!message.trim()} onClick={()=>void run({kind:'commit',message,files:selection})}>Seçili dosyaları commit et</button>
   </details>
  </>}
 </details>;
}
