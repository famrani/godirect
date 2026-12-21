import {HttpClient,HttpHeaders} from '@angular/common/http';
import {firstValueFrom,timeout} from 'rxjs';

// An in-flight query can satisfy a concurrent role lookup. Never cache after settlement.
const active=new WeakMap<HttpClient,Map<string,Promise<any>>>();
function share(http:HttpClient,key:string,load:()=>Promise<any>){
 let pool=active.get(http);
 if(!pool){pool=new Map();active.set(http,pool);}
 const existing=pool.get(key);
 if(existing)return existing;
 const task=load().finally(()=>pool!.delete(key));
 pool.set(key,task);
 return task;
}
// Allow the independent startup subscribers to join, regardless of call order.
// The first context reserves the phone lookup. A late phone request stays independent.
const sent=new WeakSet<Promise<any>>();
const bundled=new WeakSet<Promise<any>>();
const pause=(http:HttpClient,auth:string)=>share(http,JSON.stringify(['batch',auth]),()=>new Promise<void>(resolve=>setTimeout(resolve,12)));
function contextFor(http:HttpClient,auth:string,phone=false){
 if(!auth)return;
 for(const [key,job] of active.get(http)??[]){
  const [kind,owner]=JSON.parse(key);
  if(kind==='context'&&owner===auth&&(!phone||!sent.has(job)||bundled.has(job)))return job;
 }
 return;
}
export function gdContext(http:HttpClient,token:string,target?:{assetType:string;assetId:string}|null){
 const auth='Bearer '+token;
 const params:Record<string,string>=target?{type:target.assetType,id:target.assetId}:{};
 const key=JSON.stringify(['context',auth,params]);
 return share(http,key,async()=>{
  await pause(http,auth);
  const pool=active.get(http)!;
  const own=pool.get(key)!;
  const selected=contextFor(http,auth,true);
  sent.add(own);
  if(pool.has(JSON.stringify(['phone',auth]))&&selected===own){
   params['includePhone']='1';
   bundled.add(own);
  }
  return firstValueFrom(http.get<any>('/api/me/context',{headers:{Authorization:auth},params}).pipe(timeout(10000)));
 });
}
export function gdRoles(http:HttpClient,headers:HttpHeaders){
 const auth=headers.get('Authorization')||'';
 return share(http,JSON.stringify(['roles',auth]),async()=>{
  await pause(http,auth);
  const job=contextFor(http,auth);
  if(job){
   const value=await job.catch(()=>null);
   if(Array.isArray(value?.accountRoles?.roles))return value.accountRoles;
  }
  return firstValueFrom(http.get('/api/me/roles',{headers}).pipe(timeout(10000)));
 });
}
export function gdPhoneRead(http:HttpClient,headers:HttpHeaders){
 const auth=headers.get('Authorization')||'';
 return share(http,JSON.stringify(['phone',auth]),async()=>{
  await pause(http,auth);
  const job=contextFor(http,auth,true);
  if(job){
   const value=await job.catch(()=>null);
   if(value?.phonePolicy)return value.phonePolicy;
  }
  return firstValueFrom(http.get('/api/me/phone-verification',{headers}).pipe(timeout(10000)));
 });
}
