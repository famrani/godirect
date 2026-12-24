// Public listing metadata only. Unclaimed previews stay in this tab.
const key11='gd.preview11.';
function write11(store:Storage,key:string,v:any){
 const json=JSON.stringify(v);
 if(json.length>160000)throw Error('preview_size');
 store.setItem(key11+key,json);
}
function read11(store:Storage,key:string){
 const v=JSON.parse(store.getItem(key11+key)||'null');
 if(!v||!(v.until>Date.now())||!Array.isArray(v.draft?.photos)||!['boat','property'].includes(v.draft.assetType)){
  store.removeItem(key11+key);return null;
 }
 return v;
}
export function stash11(result:any,title:string,intro:string){
 const ticket=crypto.randomUUID();
 const value={...result,title:title.trim().slice(0,100),intro:intro.trim().slice(0,220),ticket,until:Date.now()+86400000};
 write11(localStorage,'probe.'+ticket,value);
 localStorage.removeItem(key11+'probe.'+ticket);
 write11(sessionStorage,'guest',value);
 return ticket;
}
export function claim11(ticket:string|null,uid:string){
 if(!uid||!ticket)return;
 try{
  const v=read11(sessionStorage,'guest');
  if(v?.ticket!==ticket)return;
  write11(localStorage,'owner.'+uid,{...v,uid});
  sessionStorage.removeItem(key11+'guest');
 }catch{}
}
export function pending11(uid:string){
 try{
  const v=uid&&read11(localStorage,'owner.'+uid);
  return uid&&v?.uid===uid?v:null;
 }catch{return null;}
}
export function remove11(uid:string){
 try{localStorage.removeItem(key11+'owner.'+uid);}catch{}
}
