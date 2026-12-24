import {recipientPage,gdCursorState,gdSignal} from './gd-p4.js';
import {UnreadCounts,scopedInbox,eachKey} from './gd-p3.js';
import {validPrefix} from './asset-prefix.js';
import {workspaceData} from './gd-indexed.js';
import {offerDraft,ownerMayOffer,makeOffer,acceptOffer,confirmOfferHandover,offerHandoverCodeAvailable,handoverCode} from './booking-offer.js';
import {updateExisting} from './existing-transaction.js';
import {cancellationBlocksPayment} from './cancellation.service.js';
import {ownerSitePrefix} from './asset-prefix.js';
import {platformManagement} from './asset-delegation.js';
import {cursorRank,legacyNotice,orderedSupport,gdDuring,gdStage} from './gd-p2.js';
import {gdVerified,assertRegistrationPhone} from './registration-phone.js';
import {notifyDevices} from './portal-push.js';
import {queueMobileAlert} from './mobile-alerts.js';
import {messageCursor,messageQuery} from './messaging-query.js';
import {reopenConversation,personalThread,hiddenConversation,clearConversation,deleteOwnMessage} from './messaging-deletion.js';
import {prebookingDetails,bookingMessageContext,obsoleteReviewNotice} from './message-prebooking.js';
import {assetMessageContacts,defaultMessageContact} from './messaging-contact.js';
import {verifyMessagingRules} from './messaging-storage.js';
import {createHash,randomUUID} from 'node:crypto';
import type {Request,Response,Express} from 'express';
import type {FirebaseService} from './firebase.service.js';
import {messageScope,messageContext,canMessage,messageParticipants,threadKey} from './messaging-policy.js';
const fail=(code:string,status=403)=>Object.assign(Error(code),{status});
const gdPrefixCache=new WeakMap<object,Map<string,string>>();
function gdPrefix(root:any,uid:string){
 let cache=gdPrefixCache.get(root);
 if(!cache){cache=new Map();gdPrefixCache.set(root,cache);}
 if(!cache.has(uid)){
  const saved=root.owners?.[uid]?.sitePrefix;
  cache.set(uid,validPrefix(saved||'')&&root.assetPrefixes?.[saved]?.ownerId===uid?saved:ownerSitePrefix(root,uid));
 }
 return cache.get(uid);
}
function listingOwnerDetails(root:any,user:any,thread:any){
 if(thread.audience!=='management'||!platformManagement(root,user.uid,user))return {};
 const owner=root.backendusers?.[thread.ownerId]||{};
 const asset=root.assets?.[thread.type]?.[thread.assetId];
 return {listingOwner:{
  name:String(owner.displayName||[owner.firstname||owner.firstName,owner.lastname||owner.lastName].filter(Boolean).join(' ')||thread.ownerId),
  email:String(owner.email||''),
  prefix:gdPrefix(root,thread.ownerId)||String(asset?.prefix||'')
 }};
}
export class MessagingService{
 public ready=false;
 async init(){try{this.ready=String(process.env.MESSAGING_ENABLED||'true')!=='false'&&await verifyMessagingRules();}catch{this.ready=false;}console.log(this.ready?'[Messaging] WebSocket messaging ready':'[Messaging] Disabled: private Firebase rules required (or MESSAGING_ENABLED=false)');}
 private rates=new Map<string,{at:number,count:number}>();
 constructor(public readonly store:FirebaseService,private readonly publicCheck?:(type:string,id:string,asset:any)=>Promise<boolean>){}
 private async contactContext(user:any,type:string,assetId:string){
 messageScope({kind:'subscription',type,assetId});const root=await this.root(),a=root.assets?.[type]?.[assetId];if(!a||a.deletedAt||!a.ownerId||a.ownerId===user.uid)throw fail('asset_contact_unavailable',404);
 const booked=Object.values<any>(root.bookings?.[type]?.[assetId]||{}).some(b=>b.customerId===user.uid&&b.ownerId===a.ownerId);if(!booked&&!await this.publicCheck?.(type,assetId,a))throw fail('asset_contact_unavailable',404);
 const contacts=assetMessageContacts(root,type,assetId).filter(c=>c.id!==user.uid);return {root,asset:a,contacts,defaultRecipientId:defaultMessageContact(contacts)};
 }
 async identity(token:string):Promise<any>{if(!this.ready)throw fail('messaging_private_rules_required',503);if(!token)throw fail('authentication_required',401);let identity;try{identity=await this.store.auth.verifyIdToken(token,true);}catch{throw fail('invalid_authentication',401);}await assertRegistrationPhone(this.store,identity);return identity;}
 private async user(req:Request){
  const token=/^Bearer (.+)$/i.exec(String(req.headers.authorization||''))?.[1]||'';
  const verified=gdVerified(req,this.store,token);
  if(!this.ready||!verified?.phone)return this.identity(token);
  return verified.identity;
 }
 private async root():Promise<any>{const paths=['assets','bookings','backendusers','assetDelegations','owners','assetPrefixes'];const snaps=await Promise.all(paths.map(p=>this.store.db.ref(p).once('value')));return Object.fromEntries(paths.map((p,i)=>[p,snaps[i].val()||{}]));}
 // Share only concurrent reads. No saved response, token or authorization decision.
 private readonly messagesInFlight=new Map<string,Promise<any>>();
 private async concurrent(key:string,load:()=>Promise<any>):Promise<any>{
  const running=this.messagesInFlight.get(key);
  if(running)return running;
  const job=load();
  this.messagesInFlight.set(key,job);
  try{return await job;}finally{this.messagesInFlight.delete(key);}
 }
 private async scopedContexts(uid:string,site:any,scope:any){
  const read=async(path:string)=>(await this.store.db.ref(path).once('value')).val();
  const assets:any=Object.create(null),bookings:any=Object.create(null);
  const assetDelegations:any=Object.create(null),backendusers:any=Object.create(null);
  const profiles=new Set<string>([uid]);
  const keys:{type:string,id:string}[]=[];
  for(const type of scope?[scope.type]:['boat','car','property','parking','pool']){
   assets[type]=Object.create(null);bookings[type]=Object.create(null);
   assetDelegations[type]=Object.create(null);
   const rows=site?site.assets[type]:{[scope.assetId]:await read('assets/'+type+'/'+scope.assetId)};
   for(const [id,a] of Object.entries<any>(rows||{})){
    if(!/^[-a-zA-Z0-9_]{1,128}$/.test(id)||!a||a.deletedAt||(scope&&scope.assetId!==id))continue;
    if(site&&!site.belongs({type,assetId:id}))continue;
    assets[type][id]=a;keys.push({type,id});
    if(a.ownerId)profiles.add(a.ownerId);
   }
  }
  for(let i=0;i<keys.length;i+=12)await Promise.all(keys.slice(i,i+12).map(async({type,id})=>{
   const k=type+'/'+id;
   // Read this property's reservations directly, including pre-index bookings.
   const [b,g]=await Promise.all([read('bookings/'+k),read('assetDelegations/'+k)]);
   bookings[type][id]=b||{};assetDelegations[type][id]=g||{};
   for(const who of Object.keys(g||{}))profiles.add(who);
  }));
  await Promise.all([...profiles].map(async who=>{
   if(who===uid||/^[-a-zA-Z0-9_]{1,128}$/.test(who))backendusers[who]=await read('backendusers/'+who);
  }));
  return {assets,assetDelegations,bookings,backendusers};
 }
 private async contextData(user:any,site?:any,scope?:any,stats?:any){
  if(site||scope)return this.scopedContexts(user.uid,site,scope);
  const uid=user.uid;
  const read=async(path:string)=>(await this.store.db.ref(path).once('value')).val();
  const profile=await read('backendusers/'+uid);
  const keys=this.store.gdP3;
  if(platformManagement({backendusers:{[uid]:profile}},uid,user)){
   if(!keys)return this.concurrent('admin-root',()=>this.root());
   // All assets are needed for management contacts. Rental contexts still
   // require participation, even for an administrator.
   const [assets,assetDelegations,backendusers,owners,assetPrefixes]=await Promise.all(
    ['assets','assetDelegations','backendusers','owners','assetPrefixes'].map(read));
   const bookings:any=Object.create(null);
   const paths=new Set<string>([...(keys.bookings.get(uid)||[]),...(keys.grants.get(uid)||[])]);
   for(const type of ['boat','car','property','parking','pool'])
    for(const [id,a] of Object.entries<any>(assets?.[type]||{}))
     if(a?.ownerId===uid)paths.add(type+'/'+id);
   await eachKey(paths,async path=>{
    const [type,id]=path.split('/') as [string,string];
    (bookings[type]??=Object.create(null))[id]=await read('bookings/'+path);
   });
   return {assets:assets||{},bookings,assetDelegations,backendusers,owners,assetPrefixes};
  }
  if(keys){
   const start=Date.now();
   const workspace=await workspaceData(this.store,uid);
   const assets:any=Object.create(null);
   for(const type of Object.keys(workspace.assets))assets[type]={...workspace.assets[type]};
   await eachKey<string>(keys.bookings.get(uid)||[],async path=>{
    const [type,id]=path.split('/') as [string,string];
    if(!assets[type][id]){
     const a=await read('assets/'+path);
     if(a)assets[type][id]=a;
    }
   });
   if(stats)stats.workspaceMs=Date.now()-start;
   return this.scopedContexts(uid,{assets,belongs:()=>true},null);
  }
  return this.concurrent('contexts:'+uid,async()=>{
   // Keep legacy reservations without bookingsByCustomer pointers discoverable.
   const [workspace,bookings]=await Promise.all([workspaceData(this.store,uid),read('bookings')]);
   const {assets,grants}=workspace;
   const users=new Set<string>(),tasks:Promise<void>[]=[];
   for(const type of ['boat','property','pool','car','parking']){
    for(const [id,rows] of Object.entries<any>(bookings?.[type]||{})){
     if(assets[type][id]||!Object.values<any>(rows||{}).some(b=>b?.customerId===uid))continue;
     tasks.push(read('assets/'+type+'/'+id).then(a=>{if(a)assets[type][id]=a;}));
    }
    for(const [id,a] of Object.entries<any>(assets[type])){
     const g=grants?.[type]?.[id];
     if(!g)continue;
     if(a.ownerId===uid)for(const key of Object.keys(g))users.add(key);
     else if(g[uid]?.active===true)users.add(a.ownerId);
    }
   }
   const backendusers:any=Object.create(null);
   backendusers[uid]=profile;
   users.delete(uid);
   for(const id of users)if(typeof id==='string'&&/^[-a-zA-Z0-9_]{1,128}$/.test(id))
    tasks.push(read('backendusers/'+id).then(p=>{backendusers[id]=p;}));
   await Promise.all(tasks);
   return {assets,assetDelegations:grants,bookings:bookings||{},backendusers};
  });
 }
 private async inboxData(user:any,site?:any,stats?:any){
  const uid=user.uid;
  const read=async(path:string)=>(await this.store.db.ref(path).once('value')).val();
  const profile=await read('backendusers/'+uid);
  const keys=this.store.gdP3;
  if(keys){
   const admin=platformManagement({backendusers:{[uid]:profile}},uid,user);
   const load=()=>scopedInbox(this.store,keys,user,profile,admin,site,stats);
   return gdDuring(site?.assets||keys,'p3:'+JSON.stringify([uid,admin]),load);
  }
  if(platformManagement({backendusers:{[uid]:profile}},uid,user)){
   const [root,threads]=await Promise.all([this.concurrent('admin-root',()=>this.root()),read('messageThreads')]);
   return {root,threads:threads||{}};
  }
  const load=async()=>{
   const query=async(field:string,key:string)=>(await this.store.db.ref('messageThreads')
    .orderByChild(field).equalTo(key).once('value')).val()||{};
   const [grants,owned,rented,direct]=await Promise.all([read('assetDelegations'),
    query('ownerId',uid),query('customerId',uid),query('recipientId',uid)]);
   const ids=new Set<string>();
   for(const type of ['boat','property','pool','car','parking'])
    for(const [id,g] of Object.entries<any>(grants?.[type]||{}))
     if(g?.[uid]?.active===true)ids.add(id);
   const threads:any=Object.assign(Object.create(null),owned,rented,direct,
    ...await Promise.all([...ids].map(id=>query('assetId',id))));
   const root:any={assets:{},bookings:{},backendusers:Object.create(null),assetDelegations:grants||{}};
   root.backendusers[uid]=profile;
   const tasks=new Map<string,Promise<void>>();
   function fill(path:string,node:any,key:string){
    if(!tasks.has(path))tasks.set(path,read(path).then(v=>{node[key]=v;}));
   }
   for(const t of Object.values<any>(threads)){
    if(t?.kind==='gd_support'||(site&&!site.belongs(t)))continue;
    let scope;
    try{scope=messageScope(t);}catch{continue;}
    const {type,assetId}=scope;
    const path=type+'/'+assetId;
    if(site)(root.assets[type]??=Object.create(null))[assetId]=site.assets[type]?.[assetId];
    else fill('assets/'+path,root.assets[type]??=Object.create(null),assetId);
    const booking=scope.kind==='reservation'?scope.bookingId:t.linkedBookingId;
    if(typeof booking==='string'&&/^[-a-zA-Z0-9_]{1,128}$/.test(booking)){
     const group=root.bookings[type]??=Object.create(null);
     fill('bookings/'+path+'/'+booking,group[assetId]??=Object.create(null),booking);
    }
    if(t.audience==='rental'&&!t.ownerName&&typeof t.ownerId==='string'&&/^[-a-zA-Z0-9_]{1,128}$/.test(t.ownerId)&&t.ownerId!==uid)
     fill('backendusers/'+t.ownerId,root.backendusers,t.ownerId);
   }
   await Promise.all(tasks.values());
   return {root,threads};
  };
  // Only share data scoped by the exact same site snapshot and principal.
  return site?gdDuring(site.assets,'inbox:'+uid,load):this.concurrent('inbox:'+uid,load);
 }
 private id(req:Request){const id=String(req.params.threadId||'');if(!/^[a-f0-9]{64}$/.test(id))throw fail('invalid_thread',400);return id;}
 async access(user:any,id:string,withDateProposals=false){
  // Recheck the current user, asset, booking and delegations on every access.
  const read=async(path:string)=>(await this.store.db.ref(path).once('value')).val();
  const [t,profile]=await Promise.all([read('messageThreads/'+id),read('backendusers/'+user.uid)]);
  const root:any={backendusers:{[user.uid]:profile}};
  if(t&&t.kind!=='gd_support'){
   const scope=messageScope(t),type=scope.type,key=scope.assetId,path=type+'/'+key;
   const [asset,grants,bookings]=await Promise.all([
    read('assets/'+path),read('assetDelegations/'+path),
    withDateProposals?read('bookings/'+path):scope.kind==='reservation'?
      read('bookings/'+path+'/'+scope.bookingId).then(b=>({[scope.bookingId!]:b})):null
   ]);
   root.assets={[type]:{[key]:asset}};
   root.assetDelegations={[type]:{[key]:grants}};
   root.bookings={[type]:{[key]:bookings}};
  }
  if(!t||!canMessage(root,user,t))throw fail('message_access_denied');
  if(!withDateProposals)return t;
  const rows=root.bookings?.[t.type]?.[t.assetId]||{};
  const dateChangeProposals=t.audience==='rental'?Object.entries<any>(rows).flatMap(([bookingId,b])=>{
    const proposal=b?.dateChangeProposal;
    if(!b||b.ownerId!==t.ownerId||b.customerId!==t.customerId||b.ownerId===b.customerId||
       (user.uid!==b.ownerId&&user.uid!==b.customerId)||
       (b.messageThreadId!==id&&bookingId!==(t.kind==='reservation'?t.bookingId:t.linkedBookingId))||
       !['pending','confirmed'].includes(b.status)||cancellationBlocksPayment(b)||proposal?.status!=='pending'||
       !['owner','customer'].includes(proposal.proposedBy))return [];
    const proposedByUid=proposal.proposedBy==='owner'?b.ownerId:b.customerId;
    return [{id:proposal.id,bookingId,startAt:proposal.startAt,endAt:proposal.endAt,canRespond:user.uid!==proposedByUid}];
  }):[];
  return {...t,dateChangeProposals,cancelled:bookingMessageContext(root,t)?.status==='cancelled'};}
 private async transact(change:(root:any)=>any):Promise<any>{
  const ref=(this.store.gd9Root?.('messaging.service.ts:249')??this.store.db.ref());
  let error:unknown;
  const result=await ref.transaction((root:any)=>{
   error=undefined;
   if(root===null)return null;
   try{return change(root);}catch(e){error=e;return undefined;}
  },undefined,false);
  if(error){
   throw error;
  }
  if(!result.committed||!result.snapshot.exists())throw fail('message_access_denied');
  return result.snapshot.val();
 }
 private async mutate(user:any,id:string,change:(root:any)=>void):Promise<any>{
  return this.transact(root=>{
   if(!canMessage(root,user,root.messageThreads?.[id]))return;
   change(root);
   return root;
  });
 }
 private readonly counts=new UnreadCounts();
 private async countIncoming(uid:string,id:string,t:any,read:string,state:any,cancelled:boolean,signal:any){
  const load=async()=>{
   const messages=await messageQuery(this.store.db,id,read).once('value');
   const incoming=Object.entries<any>(messages.val()||{}).filter(([key,m])=>
    key>read&&!state?.messages?.[key]&&!m.deletedAt&&m.senderId!==uid&&!obsoleteReviewNotice(cancelled,m));
   return {count:incoming.length,last:incoming.at(-1)?.[0]||''};
  };
  if(!this.store.gdP3||!signal?.nonce)return load();
  const key=JSON.stringify([uid,id,signal.nonce,read,t.lastMessageId,t.updatedAt,cancelled,state?.through,state?.messages]);
  if(key.length>1024)return load();
  return gdDuring(this.counts,key,()=>this.counts.get(key,load));
 }
 private async supportState(id:string,uid:string,read:any,clear:any,lastKey?:string){
  const throughKey=String(clear?.through||'');
  if(lastKey&&messageCursor(lastKey)&&!legacyNotice(throughKey)&&messageCursor(read)===lastKey){
   return {incoming:[] as [string,any][],through:throughKey,rank:(k:string)=>k};
  }
  const values=(await this.store.db.ref('messageMessages/'+id).once('value')).val()||{};
  const {rank,rows}=orderedSupport(values);
  const through=rank(String(clear?.through||''));
  const cursor=[through,rank(String(read||''))].sort().at(-1)||'';
  const incoming=rows.filter(([k,m])=>rank(k)>cursor&&!clear?.messages?.[k]&&!m.deletedAt&&m.senderId!==uid);
  return {incoming,through,rank};
 }
 private pendingOffers(messages:any,ownerId:string){
  return Object.entries<any>(messages||{}).filter(([,m])=>m?.bookingOffer&&!m.deletedAt&&
   !m.bookingOffer.withdrawnAt&&!m.bookingOffer.bookingId&&m.senderId===ownerId);
 }
 routes(app:Express){const wrap=(fn:(req:Request,res:Response)=>Promise<any>)=>(req:Request,res:Response,next:any)=>{res.setHeader('Cache-Control','no-store');void fn(req,res).catch(next);};
 app.delete('/api/messaging/threads/:threadId',wrap(async(req,res)=>{const user=await this.user(req),id=this.id(req);await this.mutate(user,id,root=>{
 const t=root.messageThreads[id];
 const active=Object.values<any>(root.messageMessages?.[id]||{}).some(m=>{
  if(!m.bookingOffer?.bookingId)return false;
  const booking=root.bookings?.[t.type]?.[t.assetId]?.[m.bookingOffer.bookingId];
  return booking?.acceptedOffer&&booking.acceptedOffer.state!=='transferred'&&!['cancelled','rejected'].includes(booking.status);
 });
 if(active)throw fail('booking_offer_handover_pending',409);
 clearConversation(root,id,user);
 });return res.json({ok:true,scope:'self'});}));
 app.delete('/api/messaging/threads/:threadId/messages/:messageId',wrap(async(req,res)=>{const user=await this.user(req),id=this.id(req),messageId=String(req.params.messageId||'');if(!/^[-\w]{20}$/.test(messageId))throw fail('invalid_message',400);const result=await this.mutate(user,id,root=>{const m=root.messageMessages?.[id]?.[messageId];if(m?.bookingOffer?.bookingId)throw fail('booking_offer_handover_pending',409);if(m?.bookingOffer&&!m.bookingOffer.withdrawnAt&&m.senderId===user.uid)throw fail('booking_offer_withdraw_required',409);deleteOwnMessage(root,id,messageId,user);});return res.json({ok:true,scope:result.messageMessages?.[id]?.[messageId]?.senderId===user.uid?'everyone':'self'});}));
 app.post('/api/messaging/threads/:threadId/open',wrap(async(req,res)=>{const user=await this.user(req),id=this.id(req),root=await this.mutate(user,id,r=>reopenConversation(r,id,user.uid));return res.json({...personalThread(root,id,root.messageThreads[id],user.uid),...listingOwnerDetails(root,user,root.messageThreads[id]),bookingContext:bookingMessageContext(root,root.messageThreads[id])});}));
 app.get('/api/messaging/contact',wrap(async(req,res)=>{const user=await this.user(req),type=String(req.query.type||''),assetId=String(req.query.assetId||'');const c=await this.contactContext(user,type,assetId);return res.json({assetName:String(c.asset.name||assetId),contacts:c.contacts,defaultRecipientId:c.defaultRecipientId,pricing:{basePrice:Number(c.asset.pricing?.basePrice||0),currency:String(c.asset.pricing?.currency||'EUR'),pricingUnit:String(c.asset.pricing?.pricingUnit||'day')}});}));
 app.post('/api/messaging/contact',wrap(async(req,res)=>{
 const user=await this.user(req),type=String(req.body?.type||''),assetId=String(req.body?.assetId||''),c=await this.contactContext(user,type,assetId);
 const recipientId=String(req.body?.recipientId||c.defaultRecipientId);if(!c.contacts.some(p=>p.id===recipientId))throw fail('invalid_message_recipient',403);
 const prebooking=prebookingDetails(req.body?.prebooking,type);const scope=messageScope({kind:'asset',type,assetId,audience:'rental',customerId:user.uid,recipientId}),context={...messageContext(c.root,scope),...(prebooking?{prebooking}:{})},id=threadKey(context),now=Date.now();
 const result=await (this.store.gd9Root?.('messaging.service.ts:316')??this.store.db.ref()).transaction((r:any)=>{if(r===null)return null;const current=messageContext(r,scope);if(!current||current.ownerId!==context.ownerId||!assetMessageContacts(r,type,assetId).some(p=>p.id===recipientId))return;
 r.messageThreads??={};r.messageThreads[id]??={...current,...(prebooking?{prebooking,prebookingRate:{basePrice:Number(c.asset.pricing?.basePrice||0),currency:String(c.asset.pricing?.currency||'EUR'),pricingUnit:String(c.asset.pricing?.pricingUnit||'day')}}:{}),title:String(r.backendusers?.[user.uid]?.displayName||[r.backendusers?.[user.uid]?.firstName||r.backendusers?.[user.uid]?.firstname,r.backendusers?.[user.uid]?.lastName||r.backendusers?.[user.uid]?.lastname].filter(Boolean).join(' ')||r.backendusers?.[user.uid]?.email||'Client'),recipientName:c.contacts.find(p=>p.id===recipientId)?.name||'',recipientRole:c.contacts.find(p=>p.id===recipientId)?.role||'owner',createdAt:now,updatedAt:now};reopenConversation(r,id,user.uid);return r;},undefined,false);
 if(!result.committed)throw fail('message_access_denied');return res.json(personalThread(result.snapshot.val(),id,result.snapshot.val().messageThreads[id],user.uid));
 }));
 app.get('/api/messaging/contexts',wrap(async(req,res)=>{
 const user=await gdStage(res,'identity',()=>this.user(req)),out:any[]=[];
 const scope=req.query.type||req.query.assetId?messageScope({kind:'subscription',type:req.query.type,assetId:req.query.assetId}):null;
 const root=await gdStage(res,'contexts',()=>this.contextData(user,res.locals.gdSite,scope,res.locals.gdP2));
 const renderStart=Date.now();
 const admin=platformManagement(root,user.uid,user);
 for(const type of scope?[scope.type]:['boat','car','property','parking','pool']){
  const assets=root.assets[type]||{};
  for(const [assetId,a]of scope?[[scope.assetId,assets[scope.assetId]]]:Object.entries<any>(assets)){
   if(!a||a.deletedAt)continue;
   const owner=user.uid===a.ownerId;
   const ids=owner||admin?new Set([user.uid,...Object.keys(root.assetDelegations?.[type]?.[assetId]||{})]):[user.uid];
   for(const recipientId of ids)for(const kind of ['concierge','concierge_admin'] as const){
    const c=messageContext(root,{kind,type,assetId,recipientId,audience:'management'});
    if(c&&canMessage(root,user,c))out.push(c);
   }
   const sub=messageContext(root,{kind:'subscription',type,assetId,audience:'management'});
   if(sub&&canMessage(root,user,sub))out.push({...sub,...listingOwnerDetails(root,user,sub)});
   for(const bookingId of Object.keys(root.bookings[type]?.[assetId]||{})){
    const c=messageContext(root,{kind:'reservation',type,assetId,bookingId,audience:'rental'});
    if(c&&canMessage(root,user,c))out.push({...c,bookingContext:bookingMessageContext(root,c)});
   }
  }
 }
 if(req.query.page==='1'){
  const allowed=res.locals.gdSite?out.filter(c=>res.locals.gdSite.belongs(c)):out;
  const page=recipientPage(allowed,req.query,user.uid,admin);
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-GD-More',page.more?'1':'0');
  if(res.locals.gdP2)Object.assign(res.locals.gdP2,{renderMs:Date.now()-renderStart,items:page.items.length,candidates:allowed.length});
  return res.json(page.items);
 }
 if(res.locals.gdP2)Object.assign(res.locals.gdP2,{renderMs:Date.now()-renderStart,items:out.length});
 return res.json(out);
 }));
 app.get('/api/messaging/unread',wrap(async(req,res)=>{
 const user=await gdStage(res,'identity',()=>this.user(req)),{root,threads:inbox}=await gdStage(res,'inbox',()=>this.inboxData(user,res.locals.gdSite,res.locals.gdP2));
 const threads=Object.entries<any>(inbox).filter(([,t])=>(!res.locals.gdSite||res.locals.gdSite.belongs(t))&&canMessage(root,user,t)&&t.lastMessageId).sort(([,a],[,b])=>b.updatedAt-a.updatedAt);
 const signal=this.store.gdP3?await gdSignal(this.store,user.uid):null;
 const latest:any[]=[];let unreadMessages=0,unreadThreads=0;
 const rowStart=Date.now();
 // Bound simultaneous Firebase reads; include every accessible thread, not only the inbox's first 200.
 for(let i=0;i<threads.length;i+=10){const rows=await Promise.all(threads.slice(i,i+10).map(async([id,t])=>{const [readSnap,clearSnap]=await gdCursorState(this.store,id,user.uid);if(t.kind==='gd_support'){
  const {incoming}=await this.supportState(id,user.uid,readSnap.val(),clearSnap.val(),t.lastMessageId);
  if(!incoming.length)return null;
  await this.access(user,id);
  return {id,lastMessageId:incoming[incoming.length-1]![0],assetName:t.assetName,type:t.type,assetId:t.assetId,count:incoming.length};
 }
 const read=[messageCursor(readSnap.val()),messageCursor(clearSnap.val()?.through)].sort().at(-1)||'';if(read>=t.lastMessageId)return null;
 const cancelled=bookingMessageContext(root,t)?.status==='cancelled';const incoming=await this.countIncoming(user.uid,id,t,read,clearSnap.val(),cancelled,signal);if(!incoming.count)return null;
 await this.access(user,id);return {id,lastMessageId:incoming.last,assetName:t.assetName,type:t.type,assetId:t.assetId,count:incoming.count};}));for(const row of rows)if(row){unreadMessages+=row.count;unreadThreads++;latest.push({id:row.id,lastMessageId:row.lastMessageId,assetName:row.assetName,type:row.type,assetId:row.assetId,count:row.count});}}
 if(res.locals.gdP2)Object.assign(res.locals.gdP2,{rowsMs:Date.now()-rowStart,threads:threads.length});
 return res.json({unreadMessages,unreadThreads,latest});
 }));
 app.get('/api/messaging/threads',wrap(async(req,res)=>{const user=await gdStage(res,'identity',()=>this.user(req)),{root,threads:inbox}=await gdStage(res,'inbox',()=>this.inboxData(user,res.locals.gdSite,res.locals.gdP2));const scope=req.query.type||req.query.assetId?messageScope({kind:'subscription',type:req.query.type,assetId:req.query.assetId}):null;const rows=Object.entries<any>(inbox).filter(([,t])=>(!res.locals.gdSite||res.locals.gdSite.belongs(t))&&(!scope||(t.type===scope.type&&t.assetId===scope.assetId))&&canMessage(root,user,t)).sort(([,a],[,b])=>b.updatedAt-a.updatedAt);const out:any[]=[];
 const signal=this.store.gdP3?await gdSignal(this.store,user.uid):null;
 const rowStart=Date.now();
 for(let i=0;i<rows.length&&out.length<200;i+=10){const batch=await Promise.all(rows.slice(i,i+10).map(async([id,t])=>{const [readSnap,clearSnap]=await gdCursorState(this.store,id,user.uid);const state=clearSnap.val()||{};
 if(t.kind==='gd_support'){
  const {incoming,rank,through}=await this.supportState(id,user.uid,readSnap.val(),state,t.lastMessageId);
  const latest=rank(String(t.lastMessageId||''));
  if(state.hidden&&latest<=through)return null;
  const empty=latest<=through||state.messages?.[t.lastMessageId];
  return {...t,id,preview:empty?'':String(t.preview||''),previewDeleted:!empty&&t.previewDeleted===true,
   ...listingOwnerDetails(root,user,t),bookingContext:bookingMessageContext(root,t),...inboxAsset(root,t),
   unread:incoming.length>0,unreadCount:incoming.length};
 }
 if(hiddenConversation(t,state))return null;const read=[messageCursor(readSnap.val()),messageCursor(state.through)].sort().at(-1)||'';const bookingContext=bookingMessageContext(root,t);let unreadCount=0;if(String(t.lastMessageId||'')>read){unreadCount=(await this.countIncoming(user.uid,id,t,read,state,bookingContext?.status==='cancelled',signal)).count;}const clearedRoot={messageOperations:{[id]:{_cleared:{[user.uid]:state}}}};return {...personalThread(clearedRoot,id,t,user.uid),...listingOwnerDetails(root,user,t),bookingContext,
 ...inboxAsset(root,t),unread:unreadCount>0,unreadCount};}));out.push(...batch.filter(Boolean));}
 if(res.locals.gdP2)Object.assign(res.locals.gdP2,{rowsMs:Date.now()-rowStart,threads:rows.length});
 return res.json(out.slice(0,200));
 }));
 app.post('/api/messaging/threads',wrap(async(req,res)=>{const user=await this.user(req),requested=messageScope(req.body);
 const scope=requested.kind==='reservation'&&requested.audience==='management'
  ?messageScope({kind:'subscription',type:requested.type,assetId:requested.assetId,audience:'management'})
  :requested;
 if(scope.kind==='asset')throw fail('use_asset_contact_endpoint',400);const root=await this.root(),context=messageContext(root,scope);if(!context||!canMessage(root,user,context))throw fail('message_access_denied');const canonical=threadKey(context),now=Date.now();
 const saved=await (this.store.gd9Root?.('messaging.service.ts:397')??this.store.db.ref()).transaction((r:any)=>{
  if(r===null)return null;
  const c=messageContext(r,scope);
  if(!c||threadKey(c)!==canonical||!canMessage(r,user,c))return;
  r.messageThreads??={};
  const id=reservationConversation(r,user,c);
  if(!r.messageThreads[id])r.messageThreads[id]={...c,createdAt:now,updatedAt:now};
  reopenConversation(r,id,user.uid);
  return r;
 },undefined,false);
 if(!saved.committed)throw fail('message_access_denied');
 const state=saved.snapshot.val(),id=reservationConversation(state,user,context),thread=state.messageThreads[id];
 return res.json({...personalThread(state,id,thread,user.uid),...listingOwnerDetails(state,user,thread),
  ...inboxAsset(state,thread),bookingContext:bookingMessageContext(state,thread)});
 }));
 app.get('/api/messaging/threads/:threadId/messages',wrap(async(req,res)=>{const user=await this.user(req),id=this.id(req);const before=String(req.query.before||'');if(before&&!/^[-\w]{20}$/.test(before)&&!legacyNotice(before))throw fail('invalid_message_cursor',400);const [dateChangeThread,clearSnap]=await Promise.all([this.access(user,id,true),
  this.store.db.ref(`messageOperations/${id}/_cleared/${user.uid}`).once('value')]);
 const state=clearSnap.val()||{},support=dateChangeThread.kind==='gd_support';
 if(!support&&legacyNotice(before))throw fail('invalid_message_cursor',400);
 let query=messageQuery(this.store.db,id,support?'':messageCursor(state.through));
 if(before&&!support)query=query.endAt(before);
 const values:any=await gdStage(res,'messages',async()=>(await query.once('value')).val()||{});
 const {rank,rows:ordered}=support?orderedSupport(values):{rank:(key:string)=>key,rows:Object.entries<any>(values)};
 const cleared=support?rank(String(state.through||'')):messageCursor(state.through);
 const rows=ordered.filter(([key,m])=>(!before||rank(key)<rank(before))&&rank(key)>cleared&&!state.messages?.[key]&&!obsoleteReviewNotice(dateChangeThread.cancelled,m));
 const originals=new Map<string,Promise<any>>();
 const messages=await Promise.all(rows.slice(-50).map(async ([key,m])=>{
  const row={...m,id:key};const target=m.replyToId;
  if(typeof target!=='string'||!/^[-\w]{20}$/.test(target))return row;
  row.replyTo={unavailable:true};
  if(rank(target)<=cleared||state.messages?.[target])return row;
  if(!originals.has(target))originals.set(target,values[target]?Promise.resolve(values[target]):this.store.db.ref(`messageMessages/${id}/${target}`).once('value').then(s=>s.val()));
  const original=await originals.get(target);
  if(original&&!original.deletedAt&&!obsoleteReviewNotice(dateChangeThread.cancelled,original))row.replyTo={senderName:String(original.senderName||''),text:Array.from(String(original.text||'')).slice(0,180).join('')};
  return row;
 }));
 const pendingOffers=!before&&ownerMayOffer(dateChangeThread,user.uid)
  ?this.pendingOffers(cleared?(await this.store.db.ref(`messageMessages/${id}`).once('value')).val():values,user.uid)
    .map(([id,m])=>({id,bookingOffer:m.bookingOffer,...(!m.bookingOffer.breakdown?{text:m.text||''}:{})}))
  :undefined;
 const current=await this.access(user,id);
 if(current.ownerId!==dateChangeThread.ownerId||current.customerId!==dateChangeThread.customerId||
    current.kind!==dateChangeThread.kind||current.assetId!==dateChangeThread.assetId||
    current.type!==dateChangeThread.type||current.audience!==dateChangeThread.audience||
    current.recipientId!==dateChangeThread.recipientId||current.bookingId!==dateChangeThread.bookingId)
  throw fail('message_access_denied');
 const contactsLocked=false;
 return res.json({contactsLocked,dateChangeProposals:dateChangeThread.dateChangeProposals,messages,hasMore:rows.length>50,...(pendingOffers?{pendingOffers}:{})});}));
 app.post('/api/messaging/threads/:threadId/messages',wrap(async(req,res)=>{const user=await this.user(req),id=this.id(req);const text=String(req.body?.text||'').trim(),nonce=String(req.body?.nonce||''),replyToId=req.body?.replyToId;if(replyToId!==undefined&&(typeof replyToId!=='string'||!/^[-\w]{20}$/.test(replyToId)))throw fail('invalid_reply',400);if(!text||text.length>4000||!/^[a-f0-9-]{36}$/i.test(nonce))throw fail('invalid_message',400);const draft=req.body?.bookingOffer===undefined?null:offerDraft.parse(req.body.bookingOffer);const now=Date.now();let rate=this.rates.get(user.uid);if(!rate||now-rate.at>60000){rate={at:now,count:0};this.rates.set(user.uid,rate);}if(++rate.count>30)throw fail('message_rate_limited',429);if(this.rates.size>10000)for(const [k,v]of this.rates)if(now-v.at>60000)this.rates.delete(k);
 await this.access(user,id);const key=String(this.store.db.ref(`messageMessages/${id}`).push().key),op=createHash('sha256').update(user.uid+'|'+nonce).digest('hex');let resultKey=key;const saved=await this.transact((r:any)=>{const t=r.messageThreads?.[id];if(!canMessage(r,user,t))return;const existing=r.messageOperations?.[id]?.[op];if(existing){resultKey=existing;return r;}if(draft&&this.pendingOffers(r.messageMessages?.[id],t.ownerId).length)throw fail('booking_offer_already_active',409);if(replyToId){const state=r.messageOperations?.[id]?._cleared?.[user.uid];const original=r.messageMessages?.[id]?.[replyToId];if(!original||original.deletedAt||replyToId<=messageCursor(state?.through)||state?.messages?.[replyToId])throw fail('invalid_reply',409);}const p=r.backendusers?.[user.uid]||{};const message={senderId:user.uid,senderName:String(p.displayName||[p.firstname||p.firstName,p.lastname||p.lastName].filter(Boolean).join(' ')||'GoDirect'),text,createdAt:now,...(draft?{bookingOffer:makeOffer(r,t,user.uid,draft,now)}:{}),...(replyToId?{replyToId}:{})};r.messageMessages??={};r.messageMessages[id]??={};r.messageMessages[id][key]=message;r.messageOperations??={};r.messageOperations[id]??={};r.messageOperations[id][op]=key;if(t.kind==='asset'&&t.customerId===user.uid)queueMobileAlert(r,{kind:'inquiry',type:t.type,assetId:t.assetId,ownerId:t.ownerId,reference:id});t.updatedAt=now;t.lastMessageId=key;t.lastSenderId=user.uid;t.preview=text.slice(0,120);t.previewDeleted=false;r.messageSignals??={};for(const uid of messageParticipants(r,t))r.messageSignals[uid]={at:now,nonce:randomUUID()};resultKey=key;return r;});if(resultKey===key){const root=saved,t=root.messageThreads[id];void notifyDevices(root,[...messageParticipants(root,t)].filter(uid=>uid!==user.uid),t.type,t.assetId,id).catch(()=>console.warn('[Push] message unavailable'));}const savedMessage=saved.messageMessages?.[id]?.[resultKey];return res.status(201).json({id:resultKey,...(savedMessage?.bookingOffer?{bookingOffer:savedMessage.bookingOffer}:{})});
 }));
 app.patch('/api/messaging/threads/:threadId/offers/:messageId',wrap(async(req,res)=>{
  const user=await this.user(req),id=this.id(req),messageId=String(req.params.messageId||'');
  if(!/^[-\w]{20}$/.test(messageId))throw fail('invalid_message',400);
  const action=req.body?.action,revision=req.body?.revision;
  if(!['edit','withdraw'].includes(action)||!Number.isSafeInteger(revision)||revision<0)throw fail('invalid_message',400);
  const draft=action==='edit'?offerDraft.parse(req.body.bookingOffer):null;
  const text=String(req.body?.text||'').trim();
  if(draft&&(!text||text.length>4000))throw fail('invalid_message',400);
  const now=Date.now(),nonce=randomUUID();
  let replacementId:string|undefined;
  await this.mutate(user,id,r=>{
   const t=r.messageThreads[id],message=r.messageMessages?.[id]?.[messageId],offer=message?.bookingOffer;
   if(!ownerMayOffer(t,user.uid)||r.assets?.[t.type]?.[t.assetId]?.ownerId!==user.uid||
    !offer||message.deletedAt||message.senderId!==user.uid)throw fail('booking_offer_forbidden',403);
   if(offer.bookingId||offer.withdrawnAt)throw fail('booking_offer_locked',409);
   if((offer.revision??0)!==revision)throw fail('booking_offer_changed',409);
   if(draft&&this.pendingOffers(r.messageMessages[id],user.uid).some(([key])=>key!==messageId))
    throw fail('booking_offer_already_active',409);
   if(draft){
    
    const editedAt=Date.now();
    const updatedOffer={...makeOffer(r,t,user.uid,draft,editedAt),revision:revision+1,editedAt};
    replacementId=String(this.store.db.ref(`messageMessages/${id}`).push().key);
    r.messageMessages[id][replacementId]={
     senderId:message.senderId,senderName:message.senderName,text,createdAt:editedAt,bookingOffer:updatedOffer
    };
    message.bookingOffer={...offer,withdrawnAt:editedAt,replacedBy:replacementId};
    t.lastMessageId=replacementId;
    t.lastSenderId=message.senderId;
    t.updatedAt=editedAt;
    t.preview=text.slice(0,120);
    t.previewDeleted=false;
   }else{
    message.bookingOffer={...offer,withdrawnAt:now,revision:revision+1};
    if(t.lastMessageId===messageId)t.preview='Offre retirée';
   }
   r.messageSignals??={};
   for(const uid of messageParticipants(r,t))r.messageSignals[uid]={at:now,nonce};
  });
  return res.json({ok:true,...(replacementId?{replacementId}:{})});
 }));
 app.post('/api/messaging/threads/:threadId/offers/:messageId/accept',wrap(async(req,res)=>{
  const user=await this.user(req),id=this.id(req),messageId=String(req.params.messageId||'');
  if(!/^[-\w]{20}$/.test(messageId))throw fail('invalid_message',400);
  const proposed=String(this.store.db.ref('bookings').push().key);
  let bookingId='';
  const now=Date.now();
  const root=await this.mutate(user,id,r=>{
    const offer=r.messageMessages?.[id]?.[messageId]?.bookingOffer;
    if(offer&&!offer.withdrawnAt&&(offer.revision??0)!==(req.body?.revision??0))throw fail('booking_offer_changed',409);
    bookingId=acceptOffer(r,r.messageThreads[id],r.messageMessages?.[id]?.[messageId],user.uid,String(user.email||''),proposed,now);
    const source=r.messageThreads[id];
    const booking=r.bookings?.[source.type]?.[source.assetId]?.[bookingId];
    if(booking && source.audience==='rental' && booking.customerId===source.customerId && booking.ownerId===source.ownerId)
      booking.messageThreadId=id;
    r.messageSignals??={};
    r.messageSignals[r.messageThreads[id].ownerId]={at:now,nonce:proposed};
  });
  const t=root.messageThreads[id];
  return res.json({bookingId,type:t.type,assetId:t.assetId});
 }));
 app.post('/api/messaging/threads/:threadId/offers/:messageId/handover',wrap(async(req,res)=>{
  const user=await this.user(req),id=this.id(req),messageId=String(req.params.messageId||'');
  if(!/^[-\w]{20}$/.test(messageId))throw fail('invalid_message',400);
  const t=await this.access(user,id);
  const message=(await this.store.db.ref(`messageMessages/${id}/${messageId}`).once('value')).val();
  const bookingId=message?.bookingOffer?.bookingId;
  if(!bookingId)throw fail('booking_offer_unavailable',404);
  const ref=this.store.db.ref(`bookings/${t.type}/${t.assetId}/${bookingId}`);
  const action=req.body?.action,now=Date.now();
  if(action==='code'){
    const b=(await ref.once('value')).val();
    if(b?.customerId!==user.uid||!offerHandoverCodeAvailable(b,now))throw fail('booking_handover_unavailable',409);
    return res.json({code:handoverCode(b)});
  }
  let outcome='booking_handover_unavailable';
  const result=await updateExisting(ref,b=>{
    const f=b.acceptedOffer;
    if(f?.state!=='paid'||b.status!=='confirmed'||cancellationBlocksPayment(b))return;
    if(action==='incident'&&b.customerId===user.uid&&!f.incident&&now>=Date.parse(b.startAt)){
      outcome='ok';return {...b,acceptedOffer:{...f,incident:{at:now,by:user.uid,note:String(req.body?.note||'').trim().slice(0,2000)}}};
    }
    if(action!=='confirm')return;
    const confirmation=confirmOfferHandover(b,user.uid,String(req.body?.code||''),now);
    outcome=confirmation.outcome;
    return confirmation.booking;
  });
  if(!result.committed||outcome!=='ok')throw fail(outcome,409);
  return res.json({ok:true});
 }));
 app.post('/api/messaging/threads/:threadId/read',wrap(async(req,res)=>{
  const user=await this.user(req),id=this.id(req),thread=await this.access(user,id);
  const key=String(req.body?.lastMessageId||'');
  const rejectCursor=(reason:string)=>{
   if(process.env.GD_API_TIMINGS==='true')console.info('[GoDirect P2] read rejected',reason);
   return fail('invalid_message_cursor',400);
  };
  if(!/^[-\w]{20}$/.test(key)&&!(thread.kind==='gd_support'&&legacyNotice(key)))throw rejectCursor('format');
  const snap=await this.store.db.ref('messageMessages/'+id+'/'+key).once('value');
  if(!snap.exists())throw rejectCursor('absent');
  const last=cursorRank(key,snap.val());
  if(!last)throw rejectCursor('timestamp');
  const ref=this.store.db.ref('messageReads/'+id+'/'+user.uid);
  const previous=thread.kind==='gd_support'?(await ref.once('value')).val():null;
  const prior=typeof previous==='string'&&legacyNotice(previous)?
   cursorRank(previous,(await this.store.db.ref('messageMessages/'+id+'/'+previous).once('value')).val()):'';
  await ref.transaction((v:any)=>{
   if(v&&legacyNotice(String(v))&&v!==previous)return v;
   const current=prior&&v===previous?prior:String(v||'');
   return current>last?current:last;
  },undefined,false);
  return res.json({ok:true});
 }));
 }
}

// Only called for threads already filtered by canMessage. Return listing-level fields only.
export function inboxAsset(root:any, thread:any) {
 const asset=root.assets?.[thread.type]?.[thread.assetId];
 if(!asset||asset.deletedAt||asset.ownerId!==thread.ownerId)return {};
 const raw=asset.media?.cover||asset.media?.hero||asset.media?.gallery?.[0]||asset.coverImage;
 const cover=typeof raw==='string'?raw:raw?.url||raw?.path;
 const city=asset.location?.city;
 const ownerName=thread.audience==='rental'&&!thread.ownerName
  ?assetMessageContacts(root,thread.type,thread.assetId)[0]?.name:undefined;
 return {...(ownerName?{ownerName}:{}),assetCover:typeof cover==='string'?cover:undefined,assetCity:typeof city==='string'?city:undefined};
}

// A booking created from an inquiry can already have a conversation. Keep distinct
// audiences and explicit user deletions intact, even when a booking is cancelled.
export function reservationConversation(root:any,user:any,c:any):string {
 const canonical=threadKey(c);
 if(c.kind!=='reservation'||c.audience!=='rental'||!c.bookingId||
    root.messageThreads?.[canonical]?.lastMessageId||Object.keys(root.messageMessages?.[canonical]||{}).length)return canonical;
 const booking=root.bookings?.[c.type]?.[c.assetId]?.[c.bookingId];
 if(!booking||booking.customerId!==c.customerId||booking.ownerId!==c.ownerId)return canonical;
 const matches=Object.entries<any>(root.messageThreads||{}).filter(([id,t])=>{
  if(t?.kind!=='asset'||t.audience!=='rental'||t.linkedBookingId!==c.bookingId||
    t.assetId!==c.assetId||t.type!==c.type||t.ownerId!==c.ownerId||t.customerId!==c.customerId||
    t.recipientId!==c.ownerId||!canMessage(root,user,t))return false;
  const clear=root.messageOperations?.[id]?._cleared?.[user.uid]||{};
  return !hiddenConversation(t,clear)&&!!t.lastMessageId&&t.lastMessageId>String(clear.through||'')&&!clear.messages?.[t.lastMessageId];
 });
 return matches.find(([id])=>id===booking.messageThreadId)?.[0]||
  (matches.length===1?matches[0][0]:canonical);
}
