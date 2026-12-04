import {useEffect,useState} from 'react';import type {Log} from './shared';
const logFormatter=new Intl.DateTimeFormat('tr-TR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Europe/Istanbul'});
export const logDate=(at:string)=>{
 const date=new Date(at);
 return Number.isNaN(date.getTime())?'Tarih bilinmiyor':logFormatter.format(date).replace(',','');
};
export function TechnicalLogs({id}:{id:string}){
 const [open,setOpen]=useState(false),[offset,setOffset]=useState(0),[data,setData]=useState<{total:number;logs:Log[]}>({total:0,logs:[]}),[error,setError]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{setOffset(0);setData({total:0,logs:[]});},[id]);
 useEffect(()=>{if(!open)return;let alive=true;window.director.taskLogs(id,offset).then(result=>{if(alive){setData(result);setError('');}}).catch(e=>{if(alive)setError(String(e));});return()=>{alive=false;};},[id,open,offset,refresh]);
 return <details className="one-detail" onToggle={e=>setOpen(e.currentTarget.open)}><summary>Teknik günlükler</summary>{open&&<><button className="secondary" onClick={()=>setRefresh(r=>r+1)}>Günlükleri yenile</button><p>{offset+1}–{Math.min(offset+50,data.total)} / {data.total} · En yeni kayıt önce</p>{error&&<p role="alert">{error}</p>}{data.logs.map((log,i)=><details key={id+':'+offset+':'+i}><summary>{logDate(log.at)}</summary><small>{log.kind}</small><pre>{log.text}</pre></details>)}<button className="secondary" disabled={offset===0} onClick={()=>setOffset(n=>Math.max(0,n-50))}>Daha yeni</button><button className="secondary" disabled={offset+50>=data.total} onClick={()=>setOffset(n=>n+50)}>Daha eski</button></>}</details>;
}
