import {createHash} from 'node:crypto';
const rows=(v:any):[string,any][]=>Object.entries(v||{});
export const safeKey=(v:any)=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)&&!['constructor','prototype','__proto__'].includes(v);
export const fingerprint=(v:any)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export const directories:Record<string,string>={boat:'boats',property:'lodging',car:'cars',parking:'parkings',pool:'pools'};
export function protectedUser(p:any){
 return !!(p?.isAdmin||p?.admin||p?.roles?.admin||p?.roles?.superadmin||['admin','superadmin'].includes(String(p?.role||'').trim().toLowerCase()));
}
export const rejectPurge=(status:number,message:string)=>Object.assign(new Error(message),{status});
// Only explicit ownership and scoped relationships. Never search free text for identifiers.
export function planPurge(r:any,uid:string,actor:string,mode:string,force=false){
 if(!safeKey(uid)||!safeKey(actor)||actor===uid||!['test','live'].includes(mode)||(!r?.backendusers?.[uid]&&!r?.owners?.[uid])||protectedUser(r.backendusers[uid]))throw rejectPurge(403,'protected_account');
 const live=mode==='live',paths=new Set<string>(),blocks=new Set<string>(),ids=new Map<string,string>(),aliases=new Set<string>();
 const forced=live&&force,warnings=new Set<string>(),business=forced?warnings:blocks;
 const bookings=new Set<string>(),threads=new Set<string>(),payments=new Set<string>(),notice=new Set<string>();
 const counts={assets:0,aliases:0,bookings:0,messages:0,threads:0,reviews:0,payments:0,delegations:0};
 const get=(p:string)=>p.split('/').reduce((x,k)=>x?.[k],r);
 function drop(p:string){
  if(p.split('/').some(k=>!k||['constructor','prototype','__proto__'].includes(k)))throw rejectPurge(409,'unsafe_path');
  if(get(p)!=null)paths.add(p);
 }
 const involved=(v:any)=>['ownerId','customerId','customerUid','userId','recipientId','conciergeId','uid','tenantId','renterId'].some(k=>v?.[k]===uid);
 const owned=(v:any)=>ids.has(v?.assetId||v?.boatId);
 const linked=(v:any)=>involved(v)||owned(v)||bookings.has(v?.bookingId)||bookings.has(v?.linkedBookingId);
 for(const [t,g] of rows(r.assets))for(const [id,a] of rows(g))if(a.ownerId===uid){
  if(!safeKey(id)||!Object.prototype.hasOwnProperty.call(directories,t)||ids.has(id))throw rejectPurge(409,'asset_scope_conflict');
  ids.set(id,t);counts.assets++;
  const b=r.listingBilling?.[t]?.[id];
  if(live&&b?.subscriptionId&&!['canceled','cancelled','incomplete_expired'].includes(b.status))business.add('Abonnement Stripe à clôturer');
  for(const branch of ['assets','assetDelegations','assetDocuments','listingBilling','listingModeration','listingModerationHistory','externalListingReviews','gdIcalV1','siteContent','resources','bnFleet','gdVisibility/assets','bookingsByAsset','gdReviews','backendfeedbacks','reviews']){
   drop(branch+'/'+t+'/'+id);
  }
  drop('gdClickV1/'+id);drop('bookings/'+t+'/'+id);
 }
 for(const [t,g] of rows(r.assets))for(const [id,a] of rows(g))if(ids.has(id)&&a.ownerId!==uid)blocks.add('Identifiant de bien partagé');
 for(const [k,v] of rows(r.assetPrefixes))if(v.ownerId===uid||owned(v)){
  const anchor=r.assets?.[v.assetType]?.[v.assetId];
  if((anchor&&anchor.ownerId!==uid)||(v.ownerId&&v.ownerId!==uid))blocks.add('Préfixe partagé à vérifier');
  aliases.add(k);drop('assetPrefixes/'+k);counts.aliases++;
 }
 for(const [other,o] of rows(r.owners))if(other!==uid){
  if(aliases.has(o.sitePrefix))blocks.add('Préfixe partagé à vérifier');
  for(const id of ids.keys())drop('owners/'+other+'/assetIds/'+id);
 }
 for(const [t,g] of rows(r.assetDelegations))for(const [id,x] of rows(g))if(x?.[uid]){
  drop('assetDelegations/'+t+'/'+id+'/'+uid);counts.delegations++;
 }
 const issues:{key:string;type:string;id:string;legacy:boolean;reasons:string[]}[]=[];
 function booking(p:string,k:string,b:any){
  drop(p);bookings.add(k);counts.bookings++;
  if(b.id)bookings.add(b.id);
  if(!live)return;
  const status=String(b.status||'').trim().toLowerCase();
  const reasons:string[]=[];
  const settled=b.workflow?.balancePaid===true||!!b.externalReceipt||String(b.paymentStatus||'').toLowerCase()==='paid';
  const charges=rows(b.warrantyCharges);
  const review=r.gdReviews?.[b.assetType]?.[b.assetId]?.[k];
  const past=status==='confirmed'&&Date.parse(b.endAt)<=Date.now();
  const cautionOK=Number(b.securityDeposit||0)===0||['returned','released','refunded'].includes(String(b.warrantyStatus||'').toLowerCase());
  if(!['completed','cancelled','canceled','refused','rejected','expired','declined'].includes(status)){
   if(!past)reasons.push('Réservation · '+(status||'statut inconnu'));
   else {
    if(!settled)reasons.push('Séjour passé · solde à vérifier');
    if(!cautionOK)reasons.push('Séjour passé · restitution de la caution à vérifier');
   }
  }
  for(const [label,value] of [['Paiement',b.paymentStatus],['Caution',b.warrantyStatus],['Annulation',b.cancellationRequestStatus],['Versement',b.payoutStatus],['Versement plateforme',b.platformRental?.payoutStatus]]){
   if(/pending|disput|processing|unpaid|requires_|authorized|held/.test(String(value||'').toLowerCase()))reasons.push(label+' · '+String(value));
  }
  if(b.damageClaim?.status==='open'||(b.gdDamageRequest&&b.gdDamageRequest.state!=='reviewed'&&review?.state!=='done'))reasons.push('Litige à examiner');
  if(b.gdPayoutHold||b.platformRental?.state==='authorized'&&!b.platformRental?.resolution)reasons.push('Versement suspendu ou autorisation ouverte');
  for(const [,w] of charges){
   if(!['canceled','failed','refunded','paid','succeeded'].includes(w.status))reasons.push('Débit de caution · '+(w.status||'à vérifier'));
   if(w.payout&&!['paid','canceled','succeeded'].includes(w.payout.status||w.payout.state))reasons.push('Versement de caution · '+(w.payout.status||w.payout.state||'à vérifier'));
  }
  if(reasons.length){
   business.add('Réservations à vérifier avant la suppression');
   issues.push({key:k,type:b.assetType||'',id:b.assetId||'',legacy:p.startsWith('bnBookings/'),reasons:[...new Set(reasons)]});
  }
 }
 for(const [t,g] of rows(r.bookings))for(const [id,bs] of rows(g))for(const [k,b] of rows(bs)){
  if(ids.get(id)===t||involved(b)){
   booking('bookings/'+t+'/'+id+'/'+k,k,b);
   drop('bookingsByAsset/'+t+'/'+id+'/'+k);drop('gdReviews/'+t+'/'+id+'/'+k);drop('backendfeedbacks/'+t+'/'+id+'/'+k);
  }
 }
 for(const [k,b] of rows(r.bnBookings))if(involved(b)||owned(b)||ids.get(b.assetId||b.boatId||'alegria')==='boat')booking('bnBookings/'+k,k,b);
 for(const [t,g] of rows(r.bookings))for(const [id,bs] of rows(g))for(const [k,b] of rows(bs)){
  if((bookings.has(k)||bookings.has(b.id))&&!paths.has('bookings/'+t+'/'+id+'/'+k))blocks.add('Référence de réservation ambiguë');
 }
 function index(p:string,n:any){
  for(const [k,v] of rows(n)){
   const key=p+'/'+k;
   if(typeof v==='string'&&paths.has(v.replace(/^\//,'')))drop(key);
   else if(typeof v==='object'&&v)index(key,v);
   else if(bookings.has(k)&&typeof v!=='string')drop(key);
  }
 }
 for(const k of ['bookingsByCustomer','bookingsByOwner','bookingsByAsset'])index(k,r[k]);
 for(const [t,g] of rows(r.backendfeedbacks))for(const [id,bs] of rows(g))for(const [k,v] of rows(bs))if(ids.has(id)||linked(v)||bookings.has(k)){
  counts.reviews++;drop('backendfeedbacks/'+t+'/'+id+'/'+k);drop('gdReviews/'+t+'/'+id+'/'+k);
 }
 for(const [id,v] of rows(r.messageThreads))if(linked(v)||v.senderId===uid||v.participants?.[uid])threads.add(id);
 for(const [id,msgs] of rows(r.messageMessages))for(const [k,v] of rows(msgs)){
  if(threads.has(id)||v.senderId===uid||v.recipientId===uid){
   counts.messages++;drop('messageMessages/'+id+'/'+k);
   if(!threads.has(id)&&r.messageThreads?.[id]?.lastMessageId===k)for(const f of ['preview','lastMessageId','lastSenderId'])drop('messageThreads/'+id+'/'+f);
  }
 }
 for(const k of threads)for(const b of ['messageMessages','messageThreads','messageOperations','messageReads'])drop(b+'/'+k);
 counts.threads=threads.size;
 for(const [k,v] of rows(r.messageOperations?._devices))if(v.uid===uid)drop('messageOperations/_devices/'+k);
 for(const key of ['send_','check_'])drop('mobileAlertLimits/'+key+createHash('sha256').update(uid).digest('hex'));
 drop('signupEmailCooldown/'+uid);
 for(const [k] of rows(r.messageReads))drop('messageReads/'+k+'/'+uid);
 for(const [id,v] of rows(r.payments))if(linked(v)||paths.has(v.bookingPath)){
  counts.payments++;payments.add(id);
  if(live&&(!['succeeded','canceled','cancelled','refunded','failed','expired'].includes(v.status)||v.disputed||v.disputeId||v.refundPending)){
   business.add('Transaction Stripe à vérifier');
   issues.push({key:v.bookingId||'',type:v.assetType||'',id:v.assetId||'',legacy:false,reasons:['Paiement …'+id.slice(-6)+' · '+(v.status||'statut inconnu')+(v.refundPending?' · remboursement en attente':'')+(v.disputed||v.disputeId?' · litige':'')]});
  }
  if(live&&(v.disputed||v.disputeId||v.refundPending))business.add('Litige ou remboursement à vérifier');
  if(!live||forced)drop('payments/'+id);
 }
 if(!live||forced)for(const [k,g] of rows(r.paymentsByBooking)){
  if(bookings.has(k))drop('paymentsByBooking/'+k);
  else for(const id of Object.keys(g||{}))if(payments.has(id))drop('paymentsByBooking/'+k+'/'+id);
 }
 for(const [k,v] of rows(r.notificationEvents))if(linked(v)||threads.has(v.threadId)||v.actorId===uid)notice.add(k);
 for(const b of ['notificationEvents','notificationPushQueue','notificationQueue','mobileAlertQueue'])for(const [k,v] of rows(r[b]))
  if(notice.has(k)||linked(v)||threads.has(v.threadId))drop(b+'/'+k);
 for(const [other,sites] of rows(r.gdSiteMemberships))for(const [site] of rows(sites))drop('gdSiteMemberships/'+other+'/'+site+'/'+uid);
 for(const [other,v] of rows(r.backendusers))if(v.gdSignupSource?.ownerId===uid)drop('backendusers/'+other+'/gdSignupSource');
 for(const k of ['backendusers','owners','profileAvatars','bookingsByCustomer','bookingsByOwner','gdSiteMemberships','siteModeration','gdListingCreateLocks','gdChangeEmailCooldown','messageSignals','mobileAlertPreferences','mobileAlertVerification','mobileAlertLimits','gdVisibility/sites','pushTokens','pushSubscriptions','deviceTokens'])drop(k+'/'+uid);
 for(const branch of ['ownerIdentityVerifications','gdIdentityWaivers'])for(const [ns] of rows(r[branch]))drop(branch+'/'+ns+'/'+uid);
 for(const k of ['siteModerationHistory','stripeOAuthStates','stripeTestAccountOwners','assetDocumentAudit'])for(const [id,v] of rows(r[k]))if(linked(v)||v.actor===uid)drop(k+'/'+id);
 for(const [ns,all] of rows(r.stripeCustomers))for(const [acct,group] of rows(all))for(const [key,v] of rows(group))if(key===uid||involved(v))drop('stripeCustomers/'+ns+'/'+acct+'/'+key);
 for(const [ns,g] of rows(r.stripeTestProvisioning))for(const [k,v] of rows(g))if(ns===uid||k===uid||involved(v))drop('stripeTestProvisioning/'+ns+'/'+k);
 if(!live||forced)drop('legalAcceptances/'+uid);
 for(const [id,v] of rows(r.bnOutings))if(involved(v)||owned(v)||ids.get(id)==='boat')drop('bnOutings/'+id);
 for(const [id,v] of rows(r.bnProposals))if(linked(v))drop('bnProposals/'+id);
 const ordered=[...paths].sort();
 const rev=fingerprint([actor,uid,mode,forced,[...warnings],ordered.map(p=>[p,get(p)]),[...payments].sort().map(id=>r.payments[id]),[...blocks]]);
 return {counts,issues,warnings:[...warnings],blocks:[...blocks],rev,paths:ordered,assets:[...ids].map(([id,t])=>({id,t}))};
}
export function purgeRows(r:any,paths:string[]){
 for(const p of paths){
  const parts=p.split('/');const k=parts.pop()!;
  const parent=parts.reduce((x:any,f)=>x?.[f],r);if(parent)delete parent[k];
 }
}

// Targeted operations never schedule account, authentication or user-folder removal.
export function itemPlan(r:any,q:any){
 const {kind,id,type,key}=q;
 const bad=():never=>{throw rejectPurge(409,'item_scope_conflict')};
 if(!safeKey(id)||!['asset','trip','site','thread'].includes(kind))bad();
 const paths=new Set<string>(),moves:any={},book=new Set<string>(),threads=new Set<string>(),pay=new Set<string>();
 const counts={bookings:0,threads:0,messages:0,payments:0,aliases:0};
 const read=(p:string)=>p.split('/').reduce((n,k)=>n?.[k],r);
 function drop(p:string){
  if(p.split('/').some(k=>!k||['__proto__','constructor','prototype'].includes(k)))bad();
  if(read(p)!=null)paths.add(p);
 }
 const asset=kind==='asset',trip=kind==='trip',site=kind==='site';
 if((asset||trip)&&(!safeKey(type)||!Object.prototype.hasOwnProperty.call(directories,type)))bad();
 const base=type+'/'+id;
 const all=rows(r.assets).flatMap(([t,g])=>rows(g).map(([i,a])=>({t,i,a})));
 const owner=site?id:asset?r.assets?.[type]?.[id]?.ownerId:null;
 let anchor:any=null;
 if(site||asset){
  if(!safeKey(owner)||asset&&all.filter(x=>x.i===id).length!==1)bad();
  const mine=all.filter(x=>x.a.ownerId===owner);
  const other=mine.find(x=>x.i!==id&&!x.a.deletedAt&&!x.a.archived&&!x.a.disabled);
  if(asset){
   for(const b of ['assets','assetDelegations','assetDocuments','listingBilling','listingModeration','listingModerationHistory','externalListingReviews','gdIcalV1','siteContent','resources','bnFleet','gdVisibility/assets','bookingsByAsset','gdReviews','backendfeedbacks','reviews','bookings'])drop(b+'/'+base);
   drop('gdClickV1/'+id);drop('owners/'+owner+'/assetIds/'+id);
   if(other)anchor={assetType:other.t,assetId:other.i,ownerId:owner};
  }else{
   for(const field of ['sitePrefix','siteHome','publicContact'])drop('owners/'+owner+'/'+field);
   for(const b of ['siteModeration','gdSiteMemberships'])drop(b+'/'+owner);
   for(const x of mine)drop('assets/'+x.t+'/'+x.i+'/prefix');
   for(const [k,v] of rows(r.siteModerationHistory))if(v.ownerId===owner)drop('siteModerationHistory/'+k);
  }
  for(const [k,v] of rows(r.assetPrefixes)){
   const a=r.assets?.[v.assetType]?.[v.assetId];
   if(site?(v.ownerId===owner||a?.ownerId===owner):v.assetId===id){
    if(all.some(x=>x.a.ownerId!==owner&&x.a.prefix===k)||(a&&a.ownerId!==owner)||(v.ownerId&&v.ownerId!==owner)||rows(r.owners).some(([u,o])=>u!==owner&&o.sitePrefix===k))bad();
    drop('assetPrefixes/'+k);counts.aliases++;
    if(anchor)moves[k]=anchor;
    else if(r.owners?.[owner]?.sitePrefix===k)drop('owners/'+owner+'/sitePrefix');
   }
  }
 }
 if(kind==='thread'){
  if(id.startsWith('_')||!r.messageThreads?.[id])bad();
  threads.add(id);
 }
 if(trip&&!safeKey(key))bad();
 const byAsset=(v:any)=>asset&&(v.assetId===id||v.boatId===id);
 const linked=(v:any)=>byAsset(v)||book.has(v.bookingId)||book.has(v.linkedBookingId)||paths.has(v.bookingPath);
 if(asset||trip){
  const bs=r.bookings?.[type]?.[id];
  if(trip&&!bs?.[key])throw rejectPurge(409,'trip_not_found');
  function add(k:string,b:any){
   book.add(k);if(b.id)book.add(b.id);counts.bookings++;
  }
  for(const [k,b] of rows(bs))if(asset||k===key){
   add(k,b);
   for(const branch of ['bookings','bookingsByAsset','gdReviews','backendfeedbacks','reviews'])drop(branch+'/'+base+'/'+k);
  }
  for(const [k,b] of rows(r.bnBookings))if(byAsset(b)){
   add(k,b);drop('bnBookings/'+k);
  }
  for(const [k,b] of rows(r.bnBookings))if((book.has(k)||book.has(b.id))&&!paths.has('bnBookings/'+k))throw rejectPurge(409,'trip_legacy_conflict');
  for(const [t,g] of rows(r.bookings))for(const [i,h] of rows(g))for(const [k,b] of rows(h))
   if((book.has(k)||book.has(b.id))&&!paths.has('bookings/'+t+'/'+i+'/'+k))throw rejectPurge(409,'trip_duplicate');
  function index(p:string,n:any){
   for(const [k,v] of rows(n)){
    if(typeof v==='string'&&paths.has(v.replace(/^\//,'')))drop(p+'/'+k);
    else if(v&&typeof v==='object')index(p+'/'+k,v);
    else if(book.has(k)&&typeof v!=='string')drop(p+'/'+k);
   }
  }
  for(const b of ['bookingsByOwner','bookingsByCustomer','bookingsByAsset'])index(b,r[b]);
  for(const [k,v] of rows(r.payments))if(linked(v)){pay.add(k);drop('payments/'+k)}
  for(const [k,g] of rows(r.paymentsByBooking)){
   if(book.has(k))drop('paymentsByBooking/'+k);
   else for(const [i] of rows(g))if(pay.has(i))drop('paymentsByBooking/'+k+'/'+i);
  }
  for(const [k,v] of rows(r.messageThreads))if(linked(v))threads.add(k);
  for(const b of ['bnProposals','bnOutings','assetDocumentAudit'])for(const [k,v] of rows(r[b]))if(linked(v))drop(b+'/'+k);
 }
 if(threads.size)for(const [t,g] of rows(r.bookings))for(const [i,h] of rows(g))for(const [k,b] of rows(h))if(threads.has(b.messageThreadId))drop('bookings/'+t+'/'+i+'/'+k+'/messageThreadId');
 for(const k of threads){
  if(k.startsWith('_'))bad();
  counts.messages+=rows(r.messageMessages?.[k]).length;
  for(const b of ['messageThreads','messageMessages','messageReads','messageOperations'])drop(b+'/'+k);
 }
 const notices=new Set<string>();
 for(const b of ['notificationEvents','notificationPushQueue','notificationQueue','mobileAlertQueue'])for(const [k,v] of rows(r[b]))
  if(notices.has(k)||linked(v)||threads.has(v.threadId)){notices.add(k);drop(b+'/'+k)}
 counts.threads=threads.size;counts.payments=pay.size;
 const ordered=[...paths].sort();
 if(!ordered.length)bad();
 function stable(x:any):any{
  if(Array.isArray(x))return x.map(stable);
  if(!x||typeof x!=='object')return x;
  return Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])]));
 }
 return {paths:ordered,moves,counts,rev:fingerprint(stable([q,ordered.map(p=>[p,read(p)]),moves,counts]))};
}
