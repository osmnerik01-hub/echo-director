export function inspectPreviewElement(x:number,y:number){
 const hit=document.elementFromPoint(x,y);
 const element=hit?.closest('button,a,input,select,textarea,video,article,h1,h2,h3,img,[role=button]')??hit;
 if(!element||element===document.body||element===document.documentElement)return null;
 const parts:string[]=[];
 for(let current:Element|null=element;current&&current!==document.documentElement&&parts.length<6;current=current.parentElement){
  if(current.id&&document.querySelectorAll('#'+CSS.escape(current.id)).length===1){parts.unshift('#'+CSS.escape(current.id));break;}
  const tag=current.localName;
  const siblings=current.parentElement?Array.from(current.parentElement.children).filter(sibling=>sibling.localName===tag):[];
  parts.unshift(siblings.length>1?tag+':nth-of-type('+(siblings.indexOf(current)+1)+')':tag);
 }
 const label=element.getAttribute('aria-label')||element.getAttribute('alt')||(element instanceof HTMLElement?element.innerText:'')||element.localName;
 return {selector:parts.join(' > '),label:label.trim().replace(/\s+/g,' ').slice(0,120)};
}
