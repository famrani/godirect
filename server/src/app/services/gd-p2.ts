import {createHash} from 'node:crypto';
import type {Request,Response} from 'express';
import type {FirebaseService} from './firebase.service.js';

// In-flight only. Never reuse completed results or store auth tokens as keys.
const pending=new WeakMap<object,Map<string,Promise<any>>>();
export function gdDuring<T>(store:object,key:string,load:()=>Promise<T>):Promise<T>{
 let pool=pending.get(store);
 if(!pool){pool=new Map();pending.set(store,pool);}
 const existing=pool.get(key);
 if(existing)return existing;
 const job=Promise.resolve().then(load).finally(()=>{pool!.delete(key);});
 pool.set(key,job);
 return job;
}
export function gdAuthRead(req:Request,store:FirebaseService,token:string){
 const verify=()=>store.auth.verifyIdToken(token,true);
 if(req.method!=='GET'||!/^\/(?:messaging\/|owner\/listings$|me\/|review-access$|ui-content$|assets(?:$|\/)|listing-content\/|resources\/|listings\/)/.test(req.path))return verify();
 return gdDuring(store,'auth:'+createHash('sha256').update(token).digest('hex'),verify);
}
export async function gdStage<T>(res:Response,key:string,job:()=>Promise<T>):Promise<T>{
 if(process.env.GD_API_TIMINGS!=='true')return job();
 const start=Date.now();
 try{return await job();}finally{
  const stages=res.locals.gdP2??={};
  stages[key]=Date.now()-start;
 }
}

// Older support notifications used UUIDs. Map them to comparable cursors,
// without changing any stored message key or public message ID.
export const legacyNotice=(key:string)=>key==='gd-owner-registration'||/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key);
export function cursorRank(key:string,message:any):string{
 if(!legacyNotice(key))return key;
 let stamp=Number(message?.createdAt);
 if(!Number.isSafeInteger(stamp)||stamp<=0||stamp>=2**48)return '';
 const digits='-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
 let prefix='';
 for(let i=0;i<8;i++){prefix=digits.charAt(stamp%64)+prefix;stamp=Math.floor(stamp/64);}
 return prefix+(key==='gd-owner-registration'?'gdOwnerReg01':key.replace(/-/g,'').slice(0,12));
}
export function orderedSupport(values:any){
 const rank=(k:string)=>cursorRank(k,values[k]);
 const rows=Object.entries<any>(values).sort(([a],[b])=>rank(a)<rank(b)?-1:rank(a)>rank(b)?1:0);
 return {rank,rows};
}
