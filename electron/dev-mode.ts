/** Yalnızca geliştirme oturumunda kullanılan, yerel adresle sınırlı ayarlar. */
export function isDevMode(){return process.env.ECHO_DIRECTOR_DEV==='1';}

export function devUrl():string|undefined{
 const value=process.env.ECHO_DIRECTOR_DEV_URL?.trim();
 if(!value)return undefined;
 try{
  const url=new URL(value);
  if(url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||!url.port)return undefined;
  if(url.username||url.password||url.hash)return undefined;
  return url.toString();
 }catch{return undefined;}
}
