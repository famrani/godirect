import type {FirebaseService} from './firebase.service.js';
import {assetPath} from './asset-paths.service.js';
import {gdIdGatePath,ownerIdentityPath} from './owner-identity.service.js';
import {listingRevision} from './listing-moderation.js';

// Serialize owner and moderator requests for the same listing in the GoDirect process.
const locks=new Map<string,Promise<void>>();
export async function gd8tWrite(store:FirebaseService,t:string,id:string,change:(root:any)=>any,adminUid?:string,draft=false){
 const path=assetPath(t,id),review='listingModeration/'+t+'/'+id;
 const previous=locks.get(path)??Promise.resolve();
 let release!:()=>void;
 const lock=new Promise<void>(resolve=>{release=resolve;});
 locks.set(path,lock);
 await previous;
 const failure=(status:number,code:string)=>Object.assign(Error(code),{status});
 const db=store.db;
 const read=async(k:string)=>(await db.ref(k).once('value')).val();
 try{
  const a=await read(path);
  if(!a?.ownerId||a.deletedAt)throw failure(409,'listing_unavailable');
  const uid=a.ownerId;
  const root:any={assets:{[t]:{[id]:{...a}}}};
  const put=(o:any,k:string,v:any)=>{
   const parts=k.split('/'),last=parts.pop()!;
   const node=parts.reduce((n:any,key:string)=>n[key]??={},o);
   node[last]=v;
  };
  put(root,review,await read(review));
  const m=root.listingModeration[t][id];
  const recipients=adminUid||!m||!['approved','pending'].includes(m.status)||m.revision!==listingRevision(a);
  const ctx=[recipients?'backendusers':'backendusers/'+uid,ownerIdentityPath(uid),gdIdGatePath()+'/'+uid];
  await Promise.all(ctx.map(async k=>put(root,k,await read(k))));
  const draftPaths=['bookings/'+t+'/'+id,'listingBilling/'+t+'/'+id,...(t==='boat'?['bnBookings','siteContent/boat/'+id]:[])];
  let baseline:string[]=[];
  if(draft){
   if(m||a.published||!a.gd8wDraft||a.status!=='active'||a.enabled!==true)throw failure(409,'listing_changed_reload_required');
   const values=await Promise.all(draftPaths.map(read));
   if(values[0]||values[1])throw failure(409,'listing_changed_reload_required');
   baseline=values.map(v=>JSON.stringify(v));
   draftPaths.forEach((key,i)=>put(root,key,values[i]));
   if(t==='boat'&&Object.values<any>(root.bnBookings||{}).some(b=>b&&(b.assetId===id||b.boatId===id)))throw failure(409,'listing_changed_reload_required');
  }
  const before=root.listingModeration[t][id];
  const result=change(root);
  const snapshot={val:()=>root};
  if(!result)return {committed:false,snapshot};
  const patch:Record<string,any>={};
  const next=root.assets[t][id];
  if(draft){
   if(next.prefix!==a.prefix)throw failure(409,'listing_changed_reload_required');
   patch[path+'/gd8wDraft']=null;
   for(const field of ['name','headline','description','location','pricing','properties','paymentPolicy','media','siteContentRevision'])
    if(JSON.stringify(a[field])!==JSON.stringify(next[field]))patch[path+'/'+field]=next[field]??null;
   if(root.resources?.[t]?.[id])patch['resources/'+t+'/'+id+'/coverImage']=root.resources[t][id].coverImage??null;
   if(t==='boat'){
    for(const [lang,content] of Object.entries<any>(root.siteContent?.boat?.[id]||{}))
     for(const key of ['boatPhotosConfigured','boatHeroImage','galleryImages'])
      if(content?.[key]!==undefined)patch['siteContent/boat/'+id+'/'+lang+'/'+key]=content[key];
    const fleet='bnFleet/boat/'+id+'/';
    patch[fleet+'boatName']=next.name;patch[fleet+'shortDescription']=next.description;
    patch[fleet+'boatType']=next.properties?.boatType||'Bateau';patch[fleet+'maxGuests']=next.properties?.capacity??1;
   }
  }
  for(const field of ['published','gd8tIntent','gd8tHold','ownerIdentityRequired','updatedAt']){
   if(adminUid&&field==='gd8tIntent')continue;
   if(next[field]!==a[field])patch[path+'/'+field]=next[field]??null;
  }
  const after=root.listingModeration[t][id];
  if(after!==before)patch[review]=after;
  for(const [k,v] of Object.entries(root.listingModerationHistory?.[t]?.[id]||{}))
   patch['listingModerationHistory/'+t+'/'+id+'/'+k]=v;
  for(const [thread,messages] of Object.entries<any>(root.messageMessages||{})){
   const current=await read('messageThreads/'+thread);
   const meta=root.messageThreads[thread];
   if(current&&(current.ownerId!==uid||current.assetId!==id||current.type!==t||current.kind!==meta.kind))
    throw failure(409,'listing_thread_conflict');
   for(const [key,msg] of Object.entries(messages))patch['messageMessages/'+thread+'/'+key]=msg;
   for(const [field,v] of Object.entries(meta))
    if(!current||['updatedAt','lastSenderId','lastMessageId','preview','previewDeleted'].includes(field))
     patch['messageThreads/'+thread+'/'+field]=v;
  }
  for(const [key,v] of Object.entries(root.messageSignals||{}))patch['messageSignals/'+key]=v;
  for(const key of Object.keys(root.notificationEvents||{})){
   if(await read('notificationEvents/'+key))continue;
   for(const branch of ['notificationEvents','notificationQueue','notificationPushQueue'])
    if(root[branch]?.[key])patch[branch+'/'+key]=root[branch][key];
  }
  if(adminUid&&JSON.stringify(await read('backendusers/'+adminUid))!==JSON.stringify(root.backendusers?.[adminUid]??null))throw failure(409,'listing_changed_reload_required');
  const [fresh,latest,profile,ident,waiver]=await Promise.all([path,review,'backendusers/'+uid,ownerIdentityPath(uid),gdIdGatePath()+'/'+uid].map(read));
  const tag=(x:any)=>JSON.stringify([x?.ownerId,x?.deletedAt,x?.updatedAt,x?.enabled,x?.status,x?.published,x?.gd8tIntent,x?.gd8tHold]);
  if(!fresh||tag(fresh)!==tag(a)||listingRevision(fresh)!==listingRevision(a)||
     JSON.stringify(latest)!==JSON.stringify(before)||
     JSON.stringify(profile)!==JSON.stringify(root.backendusers?.[uid]??null)||
     JSON.stringify(ident)!==JSON.stringify(ownerIdentityPath(uid).split('/').reduce((n:any,k:string)=>n[k],root))||
     JSON.stringify(waiver)!==JSON.stringify((gdIdGatePath()+'/'+uid).split('/').reduce((n:any,k:string)=>n[k],root)))
    throw failure(409,'listing_changed_reload_required');
  if(draft){
   const check=await Promise.all(draftPaths.map(read));
   if(JSON.stringify(fresh)!==JSON.stringify(a)||check.some((v,i)=>JSON.stringify(v)!==baseline[i]))
    throw failure(409,'listing_changed_reload_required');
  }
  if(Object.keys(patch).length){
   try{await db.ref().update(patch);}
   catch(e:any){
    if(!draft||!/^disconnect(ed)?$/i.test(String(e?.message)))throw e;
    const [persisted,decision]=await Promise.all([read(path),read(review)]);
    if(!persisted||persisted.gd8wDraft||persisted.updatedAt!==next.updatedAt||!after||decision?.revision!==after.revision)throw e;
   }
  }
  console.info('[GoDirect 8t] listing update',t,after?.status||'draft',next.published===true);
  return {committed:true,snapshot};
 }catch(e:any){
  if([e?.message,e?.code].some(v=>/^disconnect(ed)?$/i.test(String(v))))throw failure(503,'listing_save_uncertain');
  throw e;
 }finally{release();if(locks.get(path)===lock)locks.delete(path);}
}
