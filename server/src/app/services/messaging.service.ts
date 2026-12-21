import {offerDraft,ownerMayOffer,makeOffer,acceptOffer,confirmOfferHandover,offerHandoverCodeAvailable,handoverCode} from './booking-offer.js';
import {updateExisting} from './existing-transaction.js';
import {cancellationBlocksPayment} from './cancellation.service.js';
import {ownerSitePrefix} from './asset-prefix.js';
import {platformManagement} from './asset-delegation.js';
import {assertRegistrationPhone} from './registration-phone.js';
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
function listingOwnerDetails(root:any,user:any,thread:any){
 if(thread.audience!=='management'||!platformManagement(root,user.uid,user))return {};
 const owner=root.backendusers?.[thread.ownerId]||{};
 const asset=root.assets?.[thread.type]?.[thread.assetId];
 return {listingOwner:{
  name:String(owner.displayName||[owner.firstname||owner.firstName,owner.lastname||owner.lastName].filter(Boolean).join(' ')||thread.ownerId),
  email:String(owner.email||''),
  prefix:ownerSitePrefix(root,thread.ownerId)||String(asset?.prefix||'')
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
 private async user(req:Request){return this.identity(/^Bearer (.+)$/i.exec(String(req.headers.authorization||''))?.[1]||'');}
 private async root():Promise<any>{const paths=['assets','bookings','backendusers','assetDelegations','owners','assetPrefixes'];const snaps=await Promise.all(paths.map(p=>this.store.db.ref(p).once('value')));return Object.fromEntries(paths.map((p,i)=>[p,snaps[i].val()||{}]));}
 private id(req:Request){const id=String(req.params.threadId||'');if(!/^[a-f0-9]{64}$/.test(id))throw fail('invalid_thread',400);return id;}
 async access(user:any,id:string,withDateProposals=false){const [root,snap]=await Promise.all([this.root(),this.store.db.ref(`messageThreads/${id}`).once('value')]);const t=snap.val();if(!t||!canMessage(root,user,t))throw fail('message_access_denied');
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
  const ref=this.store.db.ref();
  await ref.once('value');
  let error:unknown;
  const result=await ref.transaction((root:any)=>{
   error=undefined;
   if(root===null)return null;
   try{return change(root);}catch(e){error=e;return undefined;}
  },undefined,false);
  if(error)throw error;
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
 const prebooking=prebookingDetails(req.body?.prebooking,type),scope=messageScope({kind:'asset',type,assetId,audience:'rental',customerId:user.uid,recipientId}),context={...messageContext(c.root,scope),...(prebooking?{prebooking}:{})},id=threadKey(context),now=Date.now();
 await this.store.db.ref().once('value');const result=await this.store.db.ref().transaction((r:any)=>{if(r===null)return null;const current=messageContext(r,scope);if(!current||current.ownerId!==context.ownerId||!assetMessageContacts(r,type,assetId).some(p=>p.id===recipientId))return;
 r.messageThreads??={};r.messageThreads[id]??={...current,...(prebooking?{prebooking,prebookingRate:{basePrice:Number(c.asset.pricing?.basePrice||0),currency:String(c.asset.pricing?.currency||'EUR'),pricingUnit:String(c.asset.pricing?.pricingUnit||'day')}}:{}),title:String(r.backendusers?.[user.uid]?.displayName||[r.backendusers?.[user.uid]?.firstName||r.backendusers?.[user.uid]?.firstname,r.backendusers?.[user.uid]?.lastName||r.backendusers?.[user.uid]?.lastname].filter(Boolean).join(' ')||r.backendusers?.[user.uid]?.email||'Client'),recipientName:c.contacts.find(p=>p.id===recipientId)?.name||'',recipientRole:c.contacts.find(p=>p.id===recipientId)?.role||'owner',createdAt:now,updatedAt:now};reopenConversation(r,id,user.uid);return r;},undefined,false);
 if(!result.committed)throw fail('message_access_denied');return res.json(personalThread(result.snapshot.val(),id,result.snapshot.val().messageThreads[id],user.uid));
 }));
 app.get('/api/messaging/contexts',wrap(async(req,res)=>{
 const user=await this.user(req),root=await this.root(),out:any[]=[];
 const scope=req.query.type||req.query.assetId?messageScope({kind:'subscription',type:req.query.type,assetId:req.query.assetId}):null;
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
 return res.json(out);
 }));
 app.get('/api/messaging/unread',wrap(async(req,res)=>{
 const user=await this.user(req),[root,snap]=await Promise.all([this.root(),this.store.db.ref('messageThreads').once('value')]);
 const threads=Object.entries<any>(snap.val()||{}).filter(([,t])=>canMessage(root,user,t)&&t.lastMessageId).sort(([,a],[,b])=>b.updatedAt-a.updatedAt);
 const latest:any[]=[];let unreadMessages=0,unreadThreads=0;
 // Bound simultaneous Firebase reads; include every accessible thread, not only the inbox's first 200.
 for(let i=0;i<threads.length;i+=10){const rows=await Promise.all(threads.slice(i,i+10).map(async([id,t])=>{const [readSnap,clearSnap]=await Promise.all([this.store.db.ref(`messageReads/${id}/${user.uid}`).once('value'),this.store.db.ref(`messageOperations/${id}/_cleared/${user.uid}`).once('value')]);const read=[messageCursor(readSnap.val()),messageCursor(clearSnap.val()?.through)].sort().at(-1)||'';if(read>=t.lastMessageId)return null;
 const cancelled=bookingMessageContext(root,t)?.status==='cancelled';const messages=await messageQuery(this.store.db,id,read).once('value');const incoming=Object.entries<any>(messages.val()||{}).filter(([key,m])=>key>read&&!clearSnap.val()?.messages?.[key]&&!m.deletedAt&&m.senderId!==user.uid&&!obsoleteReviewNotice(cancelled,m));if(!incoming.length)return null;
 await this.access(user,id);return {id,lastMessageId:incoming[incoming.length-1][0],assetName:t.assetName,type:t.type,assetId:t.assetId,count:incoming.length};}));for(const row of rows)if(row){unreadMessages+=row.count;unreadThreads++;latest.push({id:row.id,lastMessageId:row.lastMessageId,assetName:row.assetName,type:row.type,assetId:row.assetId,count:row.count});}}
 return res.json({unreadMessages,unreadThreads,latest});
 }));
 app.get('/api/messaging/threads',wrap(async(req,res)=>{const user=await this.user(req),[root,snap]=await Promise.all([this.root(),this.store.db.ref('messageThreads').once('value')]);const scope=req.query.type||req.query.assetId?messageScope({kind:'subscription',type:req.query.type,assetId:req.query.assetId}):null;const rows=Object.entries<any>(snap.val()||{}).filter(([,t])=>(!scope||(t.type===scope.type&&t.assetId===scope.assetId))&&canMessage(root,user,t)).sort(([,a],[,b])=>b.updatedAt-a.updatedAt);const out:any[]=[];
 for(let i=0;i<rows.length&&out.length<200;i+=10){const batch=await Promise.all(rows.slice(i,i+10).map(async([id,t])=>{const [readSnap,clearSnap]=await Promise.all([this.store.db.ref(`messageReads/${id}/${user.uid}`).once('value'),this.store.db.ref(`messageOperations/${id}/_cleared/${user.uid}`).once('value')]);const state=clearSnap.val()||{};if(hiddenConversation(t,state))return null;const read=[messageCursor(readSnap.val()),messageCursor(state.through)].sort().at(-1)||'';const bookingContext=bookingMessageContext(root,t);let unreadCount=0;if(String(t.lastMessageId||'')>read){const messages=(await messageQuery(this.store.db,id,read).once('value')).val()||{};unreadCount=Object.entries<any>(messages).filter(([key,m])=>key>read&&!state.messages?.[key]&&!m.deletedAt&&m.senderId!==user.uid&&!obsoleteReviewNotice(bookingContext?.status==='cancelled',m)).length;}const clearedRoot={messageOperations:{[id]:{_cleared:{[user.uid]:state}}}};return {...personalThread(clearedRoot,id,t,user.uid),...listingOwnerDetails(root,user,t),bookingContext,
 ...inboxAsset(root,t),unread:unreadCount>0,unreadCount};}));out.push(...batch.filter(Boolean));}return res.json(out.slice(0,200));
 }));
 app.post('/api/messaging/threads',wrap(async(req,res)=>{const user=await this.user(req),requested=messageScope(req.body);
 const scope=requested.kind==='reservation'&&requested.audience==='management'
  ?messageScope({kind:'subscription',type:requested.type,assetId:requested.assetId,audience:'management'})
  :requested;
 if(scope.kind==='asset')throw fail('use_asset_contact_endpoint',400);const root=await this.root(),context=messageContext(root,scope);if(!context||!canMessage(root,user,context))throw fail('message_access_denied');const canonical=threadKey(context),now=Date.now();
 await this.store.db.ref().once('value');
 const saved=await this.store.db.ref().transaction((r:any)=>{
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
 app.get('/api/messaging/threads/:threadId/messages',wrap(async(req,res)=>{const user=await this.user(req),id=this.id(req);await this.access(user,id);const before=String(req.query.before||'');if(before&&!/^[-\w]{20}$/.test(before))throw fail('invalid_message_cursor',400);const state=(await this.store.db.ref(`messageOperations/${id}/_cleared/${user.uid}`).once('value')).val()||{};const cleared=messageCursor(state.through);if(before&&before<=cleared)return res.json({messages:[],hasMore:false});let query=messageQuery(this.store.db,id,cleared);if(before)query=query.endAt(before);const snap=await query.once('value');const values=snap.val()||{};
 const dateChangeThread=await this.access(user,id,true);
 const rows=Object.entries<any>(values).filter(([key,m])=>key!==before&&key>cleared&&!state.messages?.[key]&&!obsoleteReviewNotice(dateChangeThread.cancelled,m));
 const originals=new Map<string,Promise<any>>();
 const messages=await Promise.all(rows.slice(-50).map(async ([key,m])=>{
  const row={...m,id:key};const target=m.replyToId;
  if(typeof target!=='string'||!/^[-\w]{20}$/.test(target))return row;
  row.replyTo={unavailable:true};
  if(target<=cleared||state.messages?.[target])return row;
  if(!originals.has(target))originals.set(target,values[target]?Promise.resolve(values[target]):this.store.db.ref(`messageMessages/${id}/${target}`).once('value').then(s=>s.val()));
  const original=await originals.get(target);
  if(original&&!original.deletedAt&&!obsoleteReviewNotice(dateChangeThread.cancelled,original))row.replyTo={senderName:String(original.senderName||''),text:Array.from(String(original.text||'')).slice(0,180).join('')};
  return row;
 }));const thread=await this.access(user,id);
 const pendingOffers=!before&&ownerMayOffer(thread,user.uid)
  ?this.pendingOffers((await this.store.db.ref(`messageMessages/${id}`).once('value')).val(),user.uid)
    .map(([id,m])=>({id,bookingOffer:m.bookingOffer,...(!m.bookingOffer.breakdown?{text:m.text||''}:{})}))
  :undefined;
 await this.access(user,id);
 return res.json({dateChangeProposals:dateChangeThread.dateChangeProposals,messages,hasMore:rows.length>50,...(pendingOffers?{pendingOffers}:{})});}));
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
 app.post('/api/messaging/threads/:threadId/read',wrap(async(req,res)=>{const user=await this.user(req),id=this.id(req);await this.access(user,id);const last=String(req.body?.lastMessageId||'');if(!/^[-\w]{20}$/.test(last)||!(await this.store.db.ref(`messageMessages/${id}/${last}`).once('value')).exists())throw fail('invalid_message_cursor',400);await this.store.db.ref(`messageReads/${id}/${user.uid}`).transaction((v:any)=>String(v||'')>last?v:last,undefined,false);return res.json({ok:true});}));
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
