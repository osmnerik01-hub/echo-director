import {executeDiskJob} from './background-work.js';
process.once('message',async(message:{name:string;args:any[]})=>{try{const result=await executeDiskJob(message.name,message.args);process.send?.({ok:true,result},()=>process.exit(0));}catch(error){process.send?.({ok:false,error:String(error)},()=>process.exit(1));}});
process.on('disconnect',()=>process.exit(0));
