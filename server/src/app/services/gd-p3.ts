import {ASSET_TYPES} from './asset-paths.service.js';

// The index owns candidate keys only. Never use a candidate as an authorization decision.
type Links=Map<string,Set<string>>;
function link(index:Links,key:string,id:string){
 let bucket=index.get(key);
 if(!bucket){bucket=new Set<string>();index.set(key,bucket);}
 bucket.add(id);
 return ()=>{
  bucket!.delete(id);
  if(!bucket!.size)index.delete(key);
 };
}
const safe=(v:any):v is string=>typeof v==='string'&&/^[-a-zA-Z0-9_]{1,128}$/.test(v)&&!['__proto__','constructor','prototype'].includes(v);
export class MessagingKeys{
 readonly bookings:Links=new Map();
 readonly grants:Links=new Map();
 readonly people:Links=new Map();
 readonly assets:Links=new Map();
 readonly management:Links=new Map();
 private undo=new Map<string,Array<()=>void>>();
 update(branch:string,id:string,row:any){
  const key=branch+'/'+id;
  for(const off of this.undo.get(key)||[])off();
  this.undo.delete(key);
  if(!row)return;
  if(!safe(id))throw Error('unsupported path');
  const ops:Array<()=>void>=[];
  this.undo.set(key,ops);
  if(branch==='messageThreads'){
   for(const uid of new Set([row.ownerId,row.recipientId,row.customerId]))
    if(typeof uid==='string'&&uid)ops.push(link(this.people,uid,id));
   if(row.type&&row.assetId)ops.push(link(this.assets,row.type+'/'+row.assetId,id));
   if((row.audience||'management')==='management')ops.push(link(this.management,'all',id));
  }else{
   const [kind,type]=branch.split('/');
   const path=type+'/'+id;
   if(kind==='bookings'){
    for(const uid of new Set(Object.values<any>(row).map(b=>b?.customerId)))
     if(typeof uid==='string'&&uid)ops.push(link(this.bookings,uid,path));
   }else for(const [uid,g] of Object.entries<any>(row))
    if(g?.active===true)ops.push(link(this.grants,uid,path));
  }
 }
 threads(uid:string,admin:boolean){
  const ids=new Set(this.people.get(uid));
  if(admin)for(const id of this.management.get('all')||[])ids.add(id);
  for(const path of this.grants.get(uid)||[])
   for(const id of this.assets.get(path)||[])ids.add(id);
  return ids;
 }
 signature(){
  return JSON.stringify([this.bookings,this.grants,this.people,this.assets,this.management].map(m=>
   [...m.keys()].sort().map(k=>[k,[...m.get(k)!].sort()])));
 }
}

// Start only after a connection, and never publish a partial snapshot.
// Use an independent database connection for discovery, leaving primary reads untouched.
export function startMessagingKeys(store:any,db:any,checkOnly=false){
 const branches=['messageThreads',...ASSET_TYPES.flatMap(t=>['bookings/'+t,'assetDelegations/'+t])];
 let generation=0,stops:Array<()=>void>=[],failed=false;
 const reset=()=>{
  generation++;
  store.gdP3=undefined;
  for(const off of stops.splice(0))off();
 };
 function failure(){
  if(failed)return;
  failed=true;reset();
  console.warn('[GoDirect P3] index unavailable, using P2');
 }
 async function start(){
  const gen=generation,keys=new MessagingKeys(),started=Date.now();
  try{
   await Promise.all(branches.map(async path=>{
    const ref=db.ref(path);
    if(gen!==generation)return;
    for(const event of ['child_added','child_changed','child_removed']){
     const change=(snap:any)=>{
      if(gen!==generation)return;
      try{keys.update(path,snap.key,event==='child_removed'?null:snap.val());}
      catch{failure();}
     };
     stops.push(()=>ref.off(event,change));
     ref.on(event,change,()=>{if(gen===generation)failure();});
     if(gen!==generation)return;
    }
    await ref.once('value');
   }));
   if(gen!==generation)return;
   {
    const baseline=new MessagingKeys();
    await Promise.all(branches.map(async path=>{
     const rows=(await store.db.ref(path).once('value')).val()||{};
     for(const [id,v] of Object.entries(rows))baseline.update(path,id,v);
    }));
    if(gen!==generation)return;
    if(keys.signature()!==baseline.signature())throw Error('changed during audit');
    console.info('[GoDirect P3] check OK');
    if(checkOnly){reset();return;}
   }
   store.gdP3=keys;
   console.info('[GoDirect P3] ready',Date.now()-started,'ms');
  }catch{if(gen===generation)failure();}
 }
 const connection=db.ref('.info/connected');
 const connected=(s:any)=>{reset();if(s.val()&&!failed)void start();};
 connection.on('value',connected,failure);
 return ()=>{connection.off('value',connected);reset();};
}
export async function eachKey<T>(values:Iterable<T>,fn:(value:T)=>Promise<void>){
 const list=Array.from(values);
 for(let i=0;i<list.length;i+=16)await Promise.all(list.slice(i,i+16).map(fn));
}
export async function scopedInbox(store:any,keys:MessagingKeys,user:any,profile:any,admin:boolean,site:any,stats:any){
 const uid=user.uid;
 const read=async(path:string)=>(await store.db.ref(path).once('value')).val();
 const threads:any=Object.create(null),root:any={assets:{},bookings:{},assetDelegations:{},backendusers:Object.create(null),owners:Object.create(null),assetPrefixes:Object.create(null)};
 root.backendusers[uid]=profile;
 const paths=new Set<string>(),bookings=new Set<string>(),profiles=new Set<string>(),owners=new Set<string>();
 const start=Date.now();
 await eachKey(keys.threads(uid,admin),async id=>{
  const t=await read('messageThreads/'+id);
  if(!t||(site&&!site.belongs(t)))return;
  threads[id]=t;
  if(t.kind==='gd_support')return;
  if(!ASSET_TYPES.includes(t.type)||!safe(t.assetId))return;
  const path=t.type+'/'+t.assetId;
  paths.add(path);
  const b=t.kind==='reservation'?t.bookingId:t.linkedBookingId;
  if(safe(b))bookings.add(path+'/'+b);
  if(safe(t.ownerId)){
   if(t.ownerId!==uid)profiles.add(t.ownerId);
   if(admin&&t.audience==='management')owners.add(t.ownerId);
  }
  if(safe(t.recipientId)&&t.recipientId!==uid)profiles.add(t.recipientId);
 });
 const mid=Date.now();
 await Promise.all([
  eachKey(paths,async path=>{
   const [type,id]=path.split('/') as [string,string];
   const [a,g]=await Promise.all([site?site.assets[type]?.[id]:read('assets/'+path),read('assetDelegations/'+path)]);
   (root.assets[type]??=Object.create(null))[id]=a;
   (root.assetDelegations[type]??=Object.create(null))[id]=g;
  }),
  eachKey(bookings,async path=>{
   const [type,id,b]=path.split('/') as [string,string,string];
   const group=(root.bookings[type]??=Object.create(null));
   (group[id]??=Object.create(null))[b]=await read('bookings/'+path);
  }),
  eachKey(profiles,async id=>{root.backendusers[id]=await read('backendusers/'+id);}),
  eachKey(owners,async id=>{
   const sitePrefix=await read('owners/'+id+'/sitePrefix');
   if(typeof sitePrefix==='string'&&/^[a-z0-9-]{1,63}$/.test(sitePrefix)){
    root.owners[id]={sitePrefix};
    root.assetPrefixes[sitePrefix]=await read('assetPrefixes/'+sitePrefix);
   }
  })
 ]);
 if(stats)Object.assign(stats,{keyRowsMs:mid-start,linkedMs:Date.now()-mid,linkedAssets:paths.size});
 return {root,threads};
}

// Store only counts and last incoming keys. Never reuse messages, profiles or rights.
export class UnreadCounts{
 private values=new Map<string,{until:number,count:number,last:string}>();
 async get(key:string,load:()=>Promise<{count:number,last:string}>){
  const now=Date.now(),v=this.values.get(key);
  if(v&&v.until>now)return v;
  const value=await load();
  if(this.values.size>=2048)this.values.delete(this.values.keys().next().value!);
  this.values.set(key,{...value,until:now+3000});
  return value;
 }
}
