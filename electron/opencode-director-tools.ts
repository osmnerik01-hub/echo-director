import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';

export interface DirectorTool {
 name:string;
 description:string;
 inputSchema:object;
 invoke(args:unknown):Promise<unknown>;
}

export interface DirectorToolImage {
 kind:'director-preview-image';
 data:string;
 mimeType:'image/jpeg';
 summary:unknown;
}
export function directorToolResult(value:unknown){
 const preview=value as Partial<DirectorToolImage>|null;
 if(preview?.kind==='director-preview-image'&&typeof preview.data==='string'&&preview.mimeType==='image/jpeg'){
  return {text:JSON.stringify(preview.summary),image:{data:preview.data,mimeType:preview.mimeType}};
 }
 return {text:JSON.stringify(value)??''};
}

export async function openDirectorTools(tools:DirectorTool[]){
 const token=randomUUID();
 const server=createServer(async(req,res)=>{
  if(req.url!=='/mcp'||req.headers.authorization!=='Bearer '+token){res.writeHead(403).end();return;}
  if(req.method!=='POST'){res.writeHead(405).end();return;}
  let id:unknown=null;
  const reply=(body:object)=>res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id,...body}));
  try{
   let body='';
   for await(const chunk of req){
    body+=String(chunk);
    if(body.length>16384){res.writeHead(413).end();return;}
   }
   const message=JSON.parse(body);id=message.id;
   if(id===undefined){res.writeHead(202).end();return;}
   if(message.method==='initialize'){reply({result:{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'echo-director',version:'1'}}});return;}
   if(message.method==='ping'){reply({result:{}});return;}
   if(message.method==='tools/list'){reply({result:{tools:tools.map(({name,description,inputSchema})=>({name,description,inputSchema}))}});return;}
   if(message.method==='tools/call'){
    const tool=tools.find(tool=>tool.name===message.params?.name);
    if(!tool){reply({error:{code:-32602,message:'Unknown Director tool'}});return;}
    try{
     const result=directorToolResult(await tool.invoke(message.params?.arguments??{}));
     reply({result:{content:[{type:'text',text:result.text},...(result.image?[{type:'image',...result.image}]:[])]}});
    }
    catch(error){reply({result:{isError:true,content:[{type:'text',text:String(error)}]}});}
    return;
   }
   reply({error:{code:-32601,message:'Method not found'}});
  }catch{reply({error:{code:-32700,message:'Invalid request'}});}
 });
 await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const address=server.address();
 if(!address||typeof address==='string'){server.close();throw Error('Director araç bağlantısı açılamadı.');}
 return {
  config:{type:'remote',url:'http://127.0.0.1:'+address.port+'/mcp',oauth:false,codemode:false,headers:{Authorization:'Bearer {env:ECHO_DIRECTOR_TOOL_TOKEN}'}},
  environment:{ECHO_DIRECTOR_TOOL_TOKEN:token},
  close:()=>{server.close();server.closeAllConnections();}
 };
}
