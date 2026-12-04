import {CodexRpc,findCli} from '../dist-electron/electron/rpc.js';
const rpc=new CodexRpc(await findCli(),process.cwd());try{await rpc.initialize();const r=await rpc.request('model/list',{limit:100});console.log(JSON.stringify(r).slice(0,14000));}finally{rpc.close();}
