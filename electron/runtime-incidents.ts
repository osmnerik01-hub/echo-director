import type {RuntimeIncident} from '../src/shared.js';
export type RuntimeEvidence={kind:RuntimeIncident['kind'];service:string;code?:string|number;detail:string;action?:string};
// Structured observations establish the category; stderr text alone is not a failure.
export class RuntimeIncidents {
 private entries=new Map<string,RuntimeIncident>();
 report(evidence:RuntimeEvidence){
  const key=[evidence.kind,evidence.service,evidence.code??''].join(':'),at=new Date().toISOString(),previous=this.entries.get(key);
  this.entries.set(key,{...evidence,id:key,firstAt:previous?.firstAt??at,lastAt:at,count:(previous?.count??0)+1,status:'unresolved'});
 }
 resolve(kind:RuntimeIncident['kind'],service:string){for(const incident of this.entries.values())if(incident.kind===kind&&incident.service===service)incident.status='verified';}
 snapshot(){return [...this.entries.values()].slice(-40).map(item=>({...item}));}
}
