import { randomUUID } from 'node:crypto';
import type { UiConfirmation } from '../src/shared.js';
export class ConfirmationQueue {
 current:UiConfirmation|null=null;
 private resolve:((choice:number)=>void)|null=null;
 constructor(private changed:()=>void){}
 ask(title:string,detail:string,choices:string[]):Promise<number>{
  if(this.current)throw Error('Önce mevcut onayı yanıtlayın.');
  return new Promise(resolve=>{this.resolve=resolve;this.current={id:randomUUID(),title,detail,choices};this.changed();});
 }
 answer(id:string,choice:number){
  if(!this.current||this.current.id!==id||!Number.isInteger(choice)||choice<0||choice>=this.current.choices.length)throw Error('Geçersiz veya süresi dolmuş onay.');
  const resolve=this.resolve;this.current=null;this.resolve=null;this.changed();resolve?.(choice);
 }
 cancel(){if(this.current)this.answer(this.current.id,0);}
}
