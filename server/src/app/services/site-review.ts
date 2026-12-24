import {godirectHostnameMode as gdMode11o} from './deployment-config.js';
import {createHash as gd8Hash} from 'node:crypto';
import {randomUUID} from 'node:crypto';
import {ASSET_TYPES} from './asset-paths.service.js';
import {ownerSitePrefix,prefixTaken,renameOwnerSite,validPrefix} from './asset-prefix.js';
import {platformManagement} from './asset-delegation.js';
import {messageContext,threadKey,messageParticipants} from './messaging-policy.js';
import {queueNotification} from './email-notifications.js';
import type {FirebaseService} from './firebase.service.js';

const labels={home:'Accueil et couverture',contact:'Coordonnées publiques',prefix:'Adresse du site'};
type Part=keyof typeof labels;
const fail=(status:number,code:string)=>Object.assign(Error(code),{status});
function anchor(root:any,uid:string){
 for(const type of ASSET_TYPES)for(const [assetId,a] of Object.entries<any>(root.assets?.[type]||{}))
  if(a?.ownerId===uid&&!a.deletedAt)return {type,assetId};
 return null;
}
export function reviewMessage(root:any,type:string,assetId:string,actor:string,text:string,key:string){
 const t=messageContext(root,{kind:'subscription',type,assetId,audience:'management'});
 if(!t)return;
 const id=threadKey(t);
 root.messageThreads??={};root.messageMessages??={};root.messageMessages[id]??={};
 if(root.messageMessages[id][key])return;
 const now=Date.now(),thread=root.messageThreads[id]??={...t,createdAt:now};
 const senderName=actor===t.ownerId?String(root.backendusers?.[actor]?.displayName||'Propriétaire'):'GoDirect';
 root.messageMessages[id][key]={senderId:actor,senderName,text,createdAt:now};
 Object.assign(thread,{updatedAt:now,lastSenderId:actor,lastMessageId:key,preview:text.slice(0,120),previewDeleted:false});
 root.messageSignals??={};
 for(const uid of messageParticipants(root,thread))root.messageSignals[uid]={at:now,nonce:randomUUID()};
 return id;
}
export function siteEditor(root:any,uid:string){
 const record=root.owners?.[uid]||{},reviews=root.siteModeration?.[uid]||{};
 const draft=(part:Part,live:any)=>['pending','rejected'].includes(reviews[part]?.status)?reviews[part].value:live;
 return {home:draft('home',record.siteHome||{}),contact:draft('contact',record.publicContact||{}),
  moderation:Object.fromEntries(Object.keys(labels).map(k=>[k,{status:reviews[k]?.status||'',reason:reviews[k]?.reason||'',proposed:k==='prefix'?draft('prefix',''):''}]))};
}
export function siteQueue(records:any,owners:any,profiles:any){
 const pending:any[]=[];
 for(const [ownerId,items] of Object.entries<any>(records||{}))for(const part of Object.keys(labels) as Part[]){
  const r=items?.[part];
  if(r?.status==='pending')pending.push({ownerId,part,section:labels[part],revision:r.revision,at:r.at,value:r.value,
    name:profiles?.[ownerId]?.displayName||profiles?.[ownerId]?.email||ownerId,site:owners?.[ownerId]?.sitePrefix||r.site||''});
 }
 return pending.sort((a,b)=>a.at-b.at);
}
function gd8SiteInbox(root:any,uid:string,part:Part,site:string,value:any,key:string){
 const id=gd8Hash('sha256').update('gd-support/'+uid).digest('hex');
 const profile=root.backendusers?.[uid]||{};
 const name=String(profile.displayName||[profile.firstname||profile.firstName,profile.lastname||profile.lastName].filter(Boolean).join(' ')||'Propriétaire').slice(0,120);
 const now=Date.now();
 root.messageThreads??={};root.messageMessages??={};root.messageSignals??={};
 const thread=root.messageThreads[id]??={kind:'gd_support',audience:'management',type:'support',assetId:uid,ownerId:uid,recipientId:uid,recipientName:name,recipientGroup:'owners',title:name,assetName:'GoDirect',createdAt:now};
 if(thread.kind!=='gd_support'||thread.ownerId!==uid||thread.recipientId!==uid||thread.assetId!==uid||thread.audience!=='management'||thread.type!=='support')throw fail(409,'site_thread_conflict');
 const messages=root.messageMessages[id]??={};
 if(messages[key])return id;
 const text='Site à modérer · '+labels[part]+' · '+name+(site?' · '+site+'.godirect.fr':'')+(part==='prefix'?' → '+value+'.godirect.fr':'')+'. Administration GoDirect → Sites à modérer.';
 messages[key]={senderId:uid,senderName:'GoDirect',system:true,text,createdAt:now};
 Object.assign(thread,{updatedAt:now,lastSenderId:uid,lastMessageId:key,preview:text.slice(0,120),previewDeleted:false});
 for(const who of messageParticipants(root,thread))root.messageSignals[who]={at:now,nonce:randomUUID()};
 return id;
}
export function stageSite(root:any,ownerId:string,part:Part,input:any,revision:string,key:string){
 const a=anchor(root,ownerId),p=root.backendusers?.[ownerId];
 if(!a && !(p?.roles?.assetOwner||p?.role==='assetOwner'||root.owners?.[ownerId]?.status==='active'))throw fail(403,'owner_required');
 const site=ownerSitePrefix(root,ownerId);
 if(part==='prefix'){
  if(!a)throw fail(409,'site_prefix_requires_asset');
  if(input!==site&&prefixTaken(root,input))throw fail(409,'asset_prefix_unavailable');
 }
 root.siteModeration??={};
 const records=root.siteModeration[ownerId]??={},old=records[part];
 const live=root.owners?.[ownerId]?.siteHome;
 const gd8IntroLimit=220;
 const previousHome=old?.status==='pending'||old?.status==='rejected'?old.value:live;
 if(part==='home'&&input.intro.length>gd8IntroLimit&&input.intro!==String(previousHome?.intro||'').trim())throw fail(400,'site_intro_too_long');
 const value=part==='home'?{title:input.title,intro:input.intro,coverImage:input.coverImage??previousHome?.coverImage??live?.coverImage??''}:input;
 if(old?.status==='pending'&&(typeof value==='string'?old.value===value:
   Object.keys(value).every(k=>old.value?.[k]===value[k])))return;
 const r={status:'pending',revision,at:Date.now(),site,value};
 records[part]=r;
 const threadId=gd8SiteInbox(root,ownerId,part,site,value,key);
 queueNotification(root,{kind:'site.pending',key:revision,type:'site',assetId:revision,ownerId,actorId:ownerId,threadId});
}
export async function submitSite(store:FirebaseService,uid:string,part:Part,input:any){
 return gd8qLocked(uid,async()=>{
 const name='siteModeration/'+uid+'/'+part;
 const ref=store.db.ref(name);
 const revision=randomUUID(),key=store.db.ref('messageMessages').push().key!;
 const conflict=()=>fail(409,'site_revision_changed');
 const uncertain=()=>fail(503,'site_save_uncertain');
 const stamp=(r:any)=>JSON.stringify([r?.revision,r?.status,r?.at,r?.reviewedAt]);
 const same=(r:any,w:any)=>r?.status==='pending'&&(typeof w==='string'?r.value===w:
  Object.keys(w).every(k=>r.value?.[k]===w[k]));
 const pin=()=>{};
 ref.on('value',pin);
 try{
  const thread=gd8Hash('sha256').update('gd-support/'+uid).digest('hex');
  const read9=async(k:string)=>(await store.db.ref(k).once('value')).val();
  const [assets,backendusers,assetPrefixes,bnFleet,resources,owner,prior,box9]=await Promise.all(
   ['assets','backendusers','assetPrefixes','bnFleet','resources','owners/'+uid,name,'messageThreads/'+thread].map(read9));
  const source:any={assets,backendusers,assetPrefixes,bnFleet,resources,owners:{[uid]:owner},
   siteModeration:{[uid]:{[part]:prior}},messageThreads:{[thread]:box9}};
  const prefix=ownerSitePrefix(source,uid);
  const draft:any={...source,siteModeration:{[uid]:{[part]:prior}},
   messageThreads:{[thread]:source.messageThreads?.[thread]?{...source.messageThreads[thread]}:null},
   messageMessages:{},messageSignals:{},notificationEvents:{},notificationQueue:{},notificationPushQueue:{}};
  stageSite(draft,uid,part,input,revision,key);
  const wanted=draft.siteModeration[uid][part];
  const done=()=>({ok:true,status:'pending',prefix});
  if(wanted===prior&&!prior?.gd8qDispatch)return done();
  const flush=async(r:any)=>{
   const k=r.gd8qDispatch;
   if(!k)return;
   if(!/^[-_a-zA-Z0-9]{20}$/.test(k))throw uncertain();
   const fresh=(await ref.once('value')).val();
   if(fresh?.revision!==r.revision||fresh?.status!=='pending')throw conflict();
   if(fresh.gd8qDispatch!==k)return;
   const existing=(await store.db.ref('messageThreads/'+thread).once('value')).val();
   const box:any={...source,messageThreads:{[thread]:existing?{...existing}:null},
    messageMessages:{},messageSignals:{},notificationEvents:{},notificationQueue:{},notificationPushQueue:{}};
   gd8SiteInbox(box,uid,part,r.site,r.value,k);
   queueNotification(box,{kind:'site.pending',key:r.revision,type:'site',assetId:r.revision,
    ownerId:uid,actorId:uid,threadId:thread});
   const changes:Record<string,any>={[name+'/gd8qDispatch']:null,
    ['messageMessages/'+thread+'/'+k]:box.messageMessages[thread][k]};
   for(const [field,v] of Object.entries(box.messageThreads[thread])){
    if(!existing||['updatedAt','lastSenderId','lastMessageId','preview','previewDeleted'].includes(field))
     changes['messageThreads/'+thread+'/'+field]=v;
   }
   for(const branch of ['messageSignals','notificationEvents','notificationQueue','notificationPushQueue']){
    for(const [id,v] of Object.entries(box[branch]))changes[branch+'/'+id]=v;
   }
   await store.db.ref().update(changes);
  };
  const send=async(r:any)=>{
   try{await flush(r);}
   catch(e:any){
    if(e?.status===409)throw e;
    console.warn('[GoDirect 8q] dispatch retry',part);
    try{await flush(r);}
    catch(err:any){
     if(err?.status===409)throw err;
     console.warn('[GoDirect 8q] dispatch pending',part);
     throw fail(503,'site_dispatch_pending');
    }
   }
  };
  if(prior?.gd8qDispatch){
   await send(prior);
   if(wanted===prior)return done();
  }
  const next={...wanted,gd8qDispatch:key};
  let saved:any;
  try{
   const result=await ref.transaction((current:any)=>{
    if(stamp(current)!==stamp(prior)||current?.gd8qDispatch)return;
    return next;
   },undefined,false);
   saved=result.committed?result.snapshot.val():(await ref.once('value')).val();
  }catch(e:any){
   if(![e?.code,e?.message].some(x=>/^disconnect(ed)?$/i.test(String(x))))throw e;
   console.warn('[GoDirect 8q] interrupted',part);
   saved=(await ref.once('value')).val();
   if(stamp(saved)===stamp(prior))throw uncertain();
  }
  if(!same(saved,wanted.value))throw conflict();
  if(saved.revision===revision)await send(saved);
  else if(saved.gd8qDispatch)throw fail(503,'site_dispatch_pending');
  console.info('[GoDirect 8q] saved',part);
  return done();
 }catch(e:any){
  if(e?.status)throw e;
  console.warn('[GoDirect 8q] site write unconfirmed',part);
  throw uncertain();
 }finally{ref.off('value',pin);}
 });
}
const gd8qLocks=new Map<string,Promise<void>>();
async function gd8qLocked<T>(uid:string,run:()=>Promise<T>):Promise<T>{
 const prior=gd8qLocks.get(uid)??Promise.resolve();
 let release!:()=>void;
 const lock=new Promise<void>(resolve=>{release=resolve;});
 gd8qLocks.set(uid,lock);
 await prior;
 try{return await run();}
 finally{release();if(gd8qLocks.get(uid)===lock)gd8qLocks.delete(uid);}
}
export function decideSite(root:any,user:any,body:any,key:string){
 if(!platformManagement(root,user.uid,user))throw fail(403,'platform_admin_required');
 const {ownerId,part,decision,revision}=body||{},reason=String(body?.reason||'').trim();
 if(typeof ownerId!=='string'||!/^[-\w]{1,128}$/.test(ownerId)||typeof part!=='string'||!Object.prototype.hasOwnProperty.call(labels,part)||
    !['approved','rejected'].includes(decision)||reason.length>1000||(decision==='rejected'&&!reason))throw fail(400,'invalid_site_decision');
 if(user.uid===ownerId)throw fail(403,'self_review_forbidden');
 const r=root.siteModeration?.[ownerId]?.[part];
 if(!r||r.status!=='pending'||!revision||r.revision!==revision)throw fail(409,'site_revision_changed');
 if(decision==='approved'){
  root.owners??={};const owner=root.owners[ownerId]??={uid:ownerId};
  if(part==='prefix'){
   if(renameOwnerSite(root,ownerId,r.value)!=='ok')throw fail(409,'asset_prefix_unavailable');
  }else owner[part==='home'?'siteHome':'publicContact']=r.value;
  delete r.value;
 }
 Object.assign(r,{status:decision,reviewedAt:Date.now(),reviewedBy:user.uid,reason});
 root.siteModerationHistory??={};
 root.siteModerationHistory[revision]={ownerId,part,decision,reason,at:r.at,reviewedAt:r.reviewedAt,reviewedBy:user.uid};
 const a=anchor(root,ownerId);
 if(a)reviewMessage(root,a.type,a.assetId,user.uid,labels[part as Part]+(decision==='approved'?' · Modification approuvée et publiée.':' · Modification refusée. '+reason),key);
}
export async function reviewSite(store:FirebaseService,user:any,body:any){
 const {ownerId,part,revision,decision}=body||{};
 const valid=(v:any)=>typeof v==='string'&&/^[-\w]{1,128}$/.test(v)&&
  !Object.prototype.hasOwnProperty.call(Object.prototype,v);
 if(!valid(ownerId)||!valid(revision)||typeof part!=='string'||!Object.prototype.hasOwnProperty.call(labels,part))
  throw fail(400,'invalid_site_decision');
 // Same single-process owner queue as submitSite. Prefix allocation also needs global uniqueness.
 return gd8qLocked(ownerId,async()=>{
  try{
   if(part==='prefix'&&decision==='approved')return await gd8yPrefix(store,user,body);
   const db=store.db, path='siteModeration/'+ownerId+'/'+part;
   const read=async(k:string)=>(await db.ref(k).once('value')).val();
   const reason=String(body.reason||'').trim();
   const already=(r:any)=>r?.revision===revision&&r.status===decision&&
    (decision==='approved'||decision==='rejected')&&r.reviewedBy===user.uid&&r.reason===reason;
   const [backendusers,record,ownerUid]=await Promise.all([
    read('backendusers'),read(path),read('owners/'+ownerId+'/uid')]);
   const root:any={backendusers,assets:{},owners:{[ownerId]:{}},
    siteModeration:{[ownerId]:{[part]:record}},messageThreads:{},messageMessages:{},messageSignals:{}};
   if(!platformManagement(root,user.uid,user))throw fail(403,'platform_admin_required');
   if(user.uid===ownerId)throw fail(403,'self_review_forbidden');
   if(already(record))return {ok:true};
   if(!record||record.revision!==revision||record.status!=='pending')throw fail(409,'site_revision_changed');
   if(!record.value||typeof record.at!=='number')throw fail(409,'site_record_incomplete');
   await Promise.all(ASSET_TYPES.map(async type=>{
    root.assets[type]=(await db.ref('assets/'+type).orderByChild('ownerId').equalTo(ownerId).once('value')).val()||{};
   }));
   const a=anchor(root,ownerId);
   let id='',existing:any=null;
   if(a){
    const t=messageContext(root,{kind:'subscription',type:a.type,assetId:a.assetId,audience:'management'});
    if(t){
     id=threadKey(t);
     existing=await read('messageThreads/'+id);
     if(existing){
      if(existing.ownerId!==ownerId||existing.kind!==t.kind||existing.assetId!==a.assetId||
         existing.type!==a.type||existing.audience!==t.audience)throw fail(409,'site_thread_conflict');
      root.messageThreads[id]={...existing};
     }
    }
   }
   const key=db.ref('messageMessages').push().key!;
   decideSite(root,user,body,key);
   delete record.gd8qDispatch;
   const patch:Record<string,any>={[path]:record,
    ['siteModerationHistory/'+revision]:root.siteModerationHistory[revision]};
   if(decision==='approved'){
    const field=part==='home'?'siteHome':'publicContact';
    patch['owners/'+ownerId+'/'+field]=root.owners[ownerId][field];
    if(!ownerUid)patch['owners/'+ownerId+'/uid']=ownerId;
   }
   if(id&&root.messageMessages[id]?.[key]){
    patch['messageMessages/'+id+'/'+key]=root.messageMessages[id][key];
    for(const [field,v] of Object.entries(root.messageThreads[id])){
     if(!existing||['updatedAt','lastSenderId','lastMessageId','preview','previewDeleted'].includes(field))
      patch['messageThreads/'+id+'/'+field]=v;
    }
    for(const [uid,v] of Object.entries(root.messageSignals))patch['messageSignals/'+uid]=v;
   }
   const fresh=await read(path);
   if(already(fresh))return {ok:true};
   if(fresh?.revision!==revision||fresh.status!=='pending')throw fail(409,'site_revision_changed');
   try{await db.ref().update(patch);}
   catch(err:any){
    if(!/^disconnect(ed)?$/i.test(String(err?.message))&&!/^disconnect(ed)?$/i.test(String(err?.code)))throw err;
    if(!already(await read(path)))throw fail(503,'site_review_uncertain');
   }
   console.info('[GoDirect 8s] site moderation',part,decision);
   return {ok:true};
  }catch(err:any){
   if([err?.code,err?.message].some(x=>/^disconnect(ed)?$/i.test(String(x))))
    throw fail(503,'site_review_uncertain');
   throw err;
  }
 });
}
// A lease coordinates the owner wizard and prefix review. Each new alias
// is reserved separately, without making it routable before the atomic update.
async function gd8yPrefix(store:FirebaseService,user:any,body:any){
 const {ownerId,revision}=body,reason=String(body.reason||'').trim();
 const db=store.db,path='siteModeration/'+ownerId+'/prefix',owner='owners/'+ownerId;
 const read=async(k:string)=>(await db.ref(k).once('value')).val();
 const lease='gdListingCreateLocks/'+ownerId,nonce=randomUUID();
 const busy=()=>fail(409,'site_prefix_busy');
 const conflict=()=>fail(409,'site_revision_changed');
 const taken=()=>fail(409,'asset_prefix_unavailable');
 const uncertain=()=>fail(503,'site_review_uncertain');
 const disconnected=(err:any)=>[err?.message,err?.code].some(v=>/^disconnect(ed)?$/i.test(String(v)));
 const same=(r:any)=>r?.revision===revision&&r.status==='approved'&&r.reviewedBy===user.uid&&r.reason===reason;
 const reserved:string[]=[];
 let stage='read',locked=false;
 const verify=async(expected?:string)=>{
  const [record,history,prefix]=await Promise.all([read(path),read('siteModerationHistory/'+revision),read(owner+'/sitePrefix')]);
  if(!same(record)||history?.ownerId!==ownerId||history.part!=='prefix'||history.decision!=='approved'||
     history.reviewedBy!==user.uid||!validPrefix(prefix||'')||(expected&&prefix!==expected))return false;
  return (await read('assetPrefixes/'+prefix))?.ownerId===ownerId;
 };
 try{
  const [record,operator]=await Promise.all([read(path),read('backendusers/'+user.uid)]);
  if(!platformManagement({backendusers:{[user.uid]:operator}},user.uid,user))throw fail(403,'platform_admin_required');
  if(user.uid===ownerId)throw fail(403,'self_review_forbidden');
  if(same(record)){if(await verify())return {ok:true};throw uncertain();}
  if(record?.revision!==revision||record.status!=='pending')throw conflict();
  if(typeof record.value!=='string'||!validPrefix(record.value))throw taken();
  const target=record.value;
  if(process.env.FIREBASE_WEB_CONFIG_FILE&&gdMode11o(target+'.godirect.fr')!==process.env.STRIPE_OWNER_MODE)
   throw fail(409,'site_prefix_environment_mismatch');
  stage='owner-lock';
  const lock=await db.ref(lease).transaction((v:any)=>!v||v.until<Date.now()?{nonce,until:Date.now()+90000}:undefined,undefined,false);
  if(!lock.committed)throw busy();
  locked=true;
  stage='routing';
  const [assets,aliases,bnFleet,resources,backendusers,previous]=await Promise.all(
   ['assets','assetPrefixes','bnFleet','resources','backendusers',owner+'/sitePrefix'].map(read));
  const root:any={assets,assetPrefixes:{...aliases},bnFleet,resources,backendusers,owners:{[ownerId]:{sitePrefix:previous}},
    siteModeration:{[ownerId]:{prefix:{...record}}},messageThreads:{},messageMessages:{},messageSignals:{}};
  for(const [slug,info] of Object.entries<any>(root.assetPrefixes))
   if(info?.gd8yClaim&&info.until<Date.now())delete root.assetPrefixes[slug];
  const a=anchor(root,ownerId);
  if(!a)throw fail(409,'site_prefix_requires_asset');
  const current=ownerSitePrefix(root,ownerId);
  if(current===target&&root.assetPrefixes[target]?.ownerId!==ownerId)throw taken();
  const scope=messageContext(root,{kind:'subscription',type:a.type,assetId:a.assetId,audience:'management'});
  const thread=scope?threadKey(scope):'';
  const existing=thread?await read('messageThreads/'+thread):null;
  if(existing){
   if(existing.ownerId!==ownerId||existing.kind!==scope.kind||existing.assetId!==a.assetId||
      existing.type!==a.type||existing.audience!==scope.audience)throw fail(409,'site_thread_conflict');
   root.messageThreads[thread]={...existing};
  }
  const key=db.ref('messageMessages').push().key!;
  const rows=ASSET_TYPES.flatMap(t=>Object.entries<any>(assets?.[t]||{}).filter(([,v])=>v?.ownerId===ownerId&&!v.deletedAt)
    .map(([id,v])=>({t,id,old:v.prefix})));
  const before={...root.assetPrefixes};
  decideSite(root,user,body,key);
  const decided=root.siteModeration[ownerId].prefix;
  delete decided.gd8qDispatch;
  const patch:Record<string,any>={[path]:decided,['siteModerationHistory/'+revision]:root.siteModerationHistory[revision],
    [owner+'/sitePrefix']:target};
  for(const {t,id,old} of rows){
   if(old!==target)patch['assets/'+t+'/'+id+'/prefix']=target;
  }
  if(thread&&root.messageMessages[thread]?.[key]){
   patch['messageMessages/'+thread+'/'+key]=root.messageMessages[thread][key];
   for(const [field,v] of Object.entries(root.messageThreads[thread]))
    if(!existing||['updatedAt','lastSenderId','lastMessageId','preview','previewDeleted'].includes(field))
     patch['messageThreads/'+thread+'/'+field]=v;
   for(const [uid,v] of Object.entries(root.messageSignals))patch['messageSignals/'+uid]=v;
  }
  stage='alias-lock';
  for(const [slug,value] of Object.entries<any>(root.assetPrefixes)){
   if(before[slug]===value)continue;
   if(before[slug]||value.ownerId!==ownerId||!validPrefix(slug))throw taken();
   const k='assetPrefixes/'+slug;
   reserved.push(k);
   const claim=await db.ref(k).transaction((v:any)=>v==null||(v.gd8yClaim&&v.until<Date.now())?
    {gd8yClaim:nonce,until:Date.now()+90000}:undefined,undefined,false);
   if(!claim.committed)throw taken();
   patch[k]=value;
  }
  if(!reserved.includes('assetPrefixes/'+target)&&before[target]?.ownerId!==ownerId)throw taken();
  stage='revision';
  const [fresh,guard,admin,latestPrefix,alias]=await Promise.all([read(path),read(lease),read('backendusers/'+user.uid),read(owner+'/sitePrefix'),read('assetPrefixes/'+target)]);
  if(!platformManagement({backendusers:{[user.uid]:admin}},user.uid,user))throw fail(403,'platform_admin_required');
  if(guard?.nonce!==nonce||guard.until<=Date.now())throw busy();
  if(alias?.gd8yClaim!==nonce&&alias?.ownerId!==ownerId)throw taken();
  if(fresh?.revision!==revision||fresh.status!=='pending'||fresh.value!==target||previous!==latestPrefix)throw conflict();
  await Promise.all(rows.map(async ({t,id,old})=>{
   const live=await read('assets/'+t+'/'+id);
   if(live?.ownerId!==ownerId||live.deletedAt||live.prefix!==old)throw conflict();
  }));
  await Promise.all(reserved.map(async k=>{
   const v=await read(k);
   if(v?.gd8yClaim!==nonce||v.until<=Date.now())throw busy();
  }));
  stage='update';
  try{await db.ref().update(patch);}
  catch(e:any){
   if(!disconnected(e))throw e;
   stage='verify';
   if(!await verify(target))throw uncertain();
  }
  console.info('[GoDirect 8y] prefix approved',stage);
  return {ok:true};
 }catch(e:any){
  if(disconnected(e)||e?.status===503){
   console.warn('[GoDirect 8y] prefix interrupted',stage);
   if(stage==='update'||stage==='verify')throw uncertain();
   throw fail(503,'site_review_interrupted');
  }
  throw e;
 }finally{
  const release=async(k:string,field:string)=>{
   try{await db.ref(k).transaction((v:any)=>v?.[field]===nonce?null:undefined,undefined,false);}
   catch{console.warn('[GoDirect 8y] temporary reservation cleanup pending');}
  };
  await Promise.all(reserved.map(k=>release(k,'gd8yClaim')));
  if(locked)await release(lease,'nonce');
 }
}
