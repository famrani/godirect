import {ownerStripeAccountId,ownerStripeTestMode,stripeTestNamespace} from './owner-stripe-mode.js';
import {identityVerified,ownerIdentityRecord} from './owner-identity.service.js';
import {activeDelegation} from './asset-delegation.js';

function stripeCheck(owner:any){
 try{
  if(!ownerStripeAccountId(owner))return 'absent';
  const s=ownerStripeTestMode()?owner.stripeTest?.[stripeTestNamespace()]:owner.stripe;
  if(s?.chargesEnabled===false||s?.payoutsEnabled===false||s?.onboardingComplete===false)return 'incomplete';
  return s?.onboardingComplete===true||s?.chargesEnabled&&s?.payoutsEnabled?'ready':'linked';
 }catch{return 'unknown';}
}
export async function gdPeople(store:FirebaseService,extra:any,profiles:any,owners:any,identityRecords:any,assets:any){
 const [blocks,assetDelegations]=await Promise.all(['gdAccessBlocks','assetDelegations'].map(async path=>(await store.db.ref(path).once('value')).val()||{}));
 const users:any[]=extra.directory,auth=new Map<string,any>();
 for(let i=0;i<users.length;i+=100){
  const batch=users.slice(i,i+100).filter(x=>valid(x.uid));
  if(!batch.length)continue;
  try{
   const result=await store.auth.getUsers(batch.map(x=>({uid:x.uid})));
   for(const a of result.users)auth.set(a.uid,a);
  }catch{ /* Keep the directory usable, mark unavailable checks explicitly. */ }
 }
 const elevated=new Set<string>();
 for(const x of users){
  const uid=x.uid,p=profiles[uid]||{},a=auth.get(uid),lock=blocks[uid];
  if(a?.customClaims?.admin===true||['admin','superadmin'].includes(a?.customClaims?.role)){elevated.add(uid);continue;}
  if(!x.roles.includes('concierges')&&Object.entries<any>(assetDelegations[uid]||{}).some(([t,items])=>Object.keys(items||{}).some(id=>!!activeDelegation({assets,assetDelegations},uid,t,id))))x.roles.push('concierges');
  const phone=String(p.phone||'').replace(/[ ().-]/g,'').replace(/^0([1-9]\d{8})$/,'+33$1');
  Object.assign(x,{email:x.email||a?.email||'',phone,city:p.city||'',emailVerified:a?!!a.emailVerified:null,
   phoneOK:a?!!phone&&phone===a.phoneNumber:null,identityOK:identityVerified(ownerIdentityRecord({ownerIdentityVerifications:identityRecords},uid)),
   stripe:stripeCheck(owners[uid]),disabled:a?!!a.disabled:null,failed:!!lock?.failed,managed:lock?.blocked===true,reason:lock?.blocked?lock.reason:'',
   version:lock?.version||'',busyUntil:lock?.until||0});
 }
 extra.directory=users.filter(x=>!elevated.has(x.uid));
 const contacts=new Map<string,any>(extra.directory.map((person:any)=>[person.uid,person]));
 for(const trip of extra.trips){
  const owner=contacts.get(trip.ownerId),tenant=contacts.get(trip.customerId);
  trip.ownerEmail=owner?.email||trip.ownerEmail;
  trip.ownerPhone=owner?.phone||trip.ownerPhone;
  trip.customerEmail=trip.customerEmail||tenant?.email||'';
  trip.customerPhone=trip.customerPhone||tenant?.phone||'';
 }
}
export async function gdAccountAccess(store:FirebaseService,user:any,p:any){
 const uid=p.uid,blocked=p.blocked,reason=String(p.note||'').trim();
 if(!valid(uid)||uid===user.uid||typeof blocked!=='boolean'||!reason||reason.length>1000)throw reject(400,'invalid_access_request');
 const [target,profile,actor]=await Promise.all([store.auth.getUser(uid),store.db.ref('backendusers/'+uid).once('value'),store.db.ref('backendusers/'+user.uid).once('value')]);
 if(!profile.exists()||!platformManagement({backendusers:{[user.uid]:actor.val()}},user.uid,user)||
    platformManagement({backendusers:{[uid]:profile.val()}},uid,{...target.customClaims,uid})||target.customClaims?.role==='superadmin')throw reject(403,'protected_account');
 const ref=store.db.ref('gdAccessBlocks/'+uid),version=randomUUID(),at=Date.now();
 await ref.once('value');
 const result=await ref.transaction((old:any)=>{
  if((old?.version||'')!==p.version||old?.until>at)return;
  if(!blocked&&!old?.blocked||blocked&&target.disabled&&!old?.blocked)return;
  return {version,blocked:true,reason,at,by:user.uid,until:at+60000};
 },undefined,false);
 if(!result.committed)throw reject(409,'access_changed');
 const entry={version,blocked,reason,at,by:user.uid};
 try{
  if(blocked){
   await store.auth.updateUser(uid,{disabled:true});
   await store.auth.revokeRefreshTokens(uid);
  }else{
   await store.auth.revokeRefreshTokens(uid);
   await store.auth.updateUser(uid,{disabled:false});
  }
  await store.db.ref('managementAudit/'+version).set({...entry,uid,action:'user.access'});
  const saved=await ref.transaction((cur:any)=>cur?.version===version?entry:undefined,undefined,false);
  if(!saved.committed)throw reject(409,'access_changed');
  return {ok:true};
 }catch(err){
  await ref.transaction((cur:any)=>cur?.version===version?{...cur,until:0,failed:true}:undefined,undefined,false);
  throw err;
 }
}

import {randomUUID,createHash} from 'node:crypto';
import {platformManagement} from './asset-delegation.js';
import {ownerSitePrefix} from './asset-prefix.js';
import {feedbackRows,privateReviews,ratingSummary} from './workspace-feedback.js';
import type {FirebaseService} from './firebase.service.js';

const name=(p:any)=>String(p?.displayName||[p?.firstname||p?.firstName,p?.lastname||p?.lastName].filter(Boolean).join(' ')||p?.email||'');
const reject=(status:number,code:string)=>Object.assign(Error(code),{status});
const valid=(s:any)=>typeof s==='string'&&/^[-\w]{1,128}$/.test(s)&&!(s in Object.prototype);
const roles=(p:any,owns:boolean)=>{
 const r=String(p?.role||'').toLowerCase(),out:string[]=[];
 if(owns||p?.roles?.assetOwner||['assetowner','asset_owner','boatowner','owner'].includes(r))out.push('owners');
 if(p?.roles?.concierge||['concierge','propertymanager'].includes(r))out.push('concierges');
 if(p?.roles?.customer||['customer','client','renter','tenant','locataire'].includes(r)||(!out.length&&!r))out.push('customers');
 return out;
};
export function gdSiteState(records:any){
 const sections=['home','contact','prefix'].map(part=>{
  const r=records?.[part];
  const status=['pending','rejected','approved'].includes(r?.status)?String(r.status):'none';
  return {part,status,reason:status==='rejected'?String(r.reason||''):''};
 });
 const pending=sections.filter(x=>x.status==='pending').length;
 const status=pending?'pending':sections.some(x=>x.status==='rejected')?'rejected':sections.some(x=>x.status==='approved')?'approved':'none';
 return {status,pending,sections};
}

function gdTripPrice(b:any){
 const p=b.pricing||{},cb=b.clickAndBoat,ext=b.airbnb||b.externalBooking;
 const cents=(x:any)=>typeof x==='number'&&Number.isFinite(x)?Math.round(100*x):null;
 const minor=(x:any):number|null=>Number.isSafeInteger(x)?x:null;
 const lines:{label:string,amount:number}[]=[],settlement:{label:string,amount:number}[]=[];
 const add=(label:string,value:any)=>{if(minor(value)!==null&&value!==0)lines.push({label,amount:value});};
 const info=(label:string,value:any)=>{if(minor(value)!==null)settlement.push({label,amount:value});};
 const labels:Record<string,string>={boat:'Bateau',fuel:'Carburant',skipper:'Skipper',hostess:'Hôtesse',port:'Port',extras:'Extras',tip:'Pourboire',cleaning:'Ménage'};
 let source='GoDirect',total:number|null=null,reference='',detail=true;
 if(cb){
  source='Click&Boat';reference=String(cb.reference||'');
  for(const l of Array.isArray(cb.lines)?cb.lines:[]){
   if(l&&Object.prototype.hasOwnProperty.call(labels,l.category))add(labels[l.category]+(l.channel==='owner'?' · en direct':' · Click&Boat'),l.minor);
  }
  add('Frais de service',cb.serviceFeeMinor);
  total=minor(cb.totalMinor);
  info('Via Click&Boat',cb.platformPaidMinor);
  info('Commission Click&Boat'+(Number.isInteger(cb.commissionBasisPoints)?' ('+(cb.commissionBasisPoints/100).toLocaleString('fr-FR')+' %)':''),cb.commissionMinor);
  info('Net reversé par Click&Boat',cb.platformNetMinor);
  info('Part directe · '+(b.paymentMode==='cash'?'espèces':'carte'),cb.directMinor);
  if(minor(cb.platformNetMinor)!=null&&minor(cb.directMinor)!=null)info('Part propriétaire avant frais directs',cb.platformNetMinor+cb.directMinor);
 }else if(ext){
  source=({airbnb:'Airbnb',booking:'Booking.com',samboat:'SamBoat'} as Record<string,string>)[ext.source||'airbnb']||String(ext.sourceName||'Autre plateforme');
  reference=String(ext.reference||'');
  add(b.assetType==='boat'?'Bateau':'Hébergement',ext.accommodationMinor);
  add('Ménage',ext.cleaningMinor);add('Taxes',ext.taxesMinor);add('Extras',ext.extrasMinor);add('Frais de service',ext.guestFeeMinor);
  total=minor(ext.totalMinor);info('Net propriétaire saisi',ext.payoutMinor);
 }else{
  const rental=cents(b.rentalAmount??p.rentalAmount??b.totalAmount);
  const fee=b.platformBookingFee?cents(b.bookingDeposit??p.bookingDeposit):0;
  const offer=p.offerLinesMinor,parts=offer||p.breakdown||{};
  const val=(k:string)=>offer?minor(parts[k]):cents(parts[k]);
  const qty=Number.isInteger(p.quantity)&&p.quantity>0?p.quantity:0;
  const unit=({night:'nuit',day:'jour',hour:'heure'} as Record<string,string>)[p.pricingUnit];
  const base=val(offer?'base':'rental')??cents(p.baseAmount);
  add('Location'+(qty&&unit?' · '+qty+' '+unit+(qty>1?'s':''):''),base);
  for(const k of ['cleaning','skipper','hostess','fuel','port','tip'])add(labels[k],val(k));
  const extras=val('extras')??cents(p.extrasAmount),driver=cents(p.additionalDriverAmount)??0,seat=cents(p.childSeatAmount)??0;
  if(extras!=null&&extras>=driver+seat){
   add('Conducteur supplémentaire',driver);add('Siège enfant',seat);add('Extras',extras-driver-seat);
  }else add('Extras',extras);
  const discount=minor(p.offerDiscount?.discountMinor)??0;
  if(!lines.length){
   detail=false;
   const original=minor(p.offerDiscount?.originalRentalMinor);
   if(original!==null&&original-discount===rental){add('Offre avant remise',original);add('Remise',-discount);}
   else add('Location',rental);
  }else add('Remise',-discount);
  if(b.platformBookingFee)add('Frais de réservation GoDirect',fee);
  else info('Acompte inclus dans le prix',cents(b.bookingDeposit??p.bookingDeposit));
  if(rental!==null&&fee!==null)total=rental+fee;
 }
 const incomplete=total!==null&&lines.reduce((sum,l)=>sum+l.amount,0)!==total;
 return {source,reference,total,lines,settlement,incomplete,detail};
}
export function gdOverview(root:any,rows:any[]){
 const {assets,backendusers,owners,bookings,gdVisibility:v,gdReviews}=root;
 const ownerIds=new Set<string>([...Object.keys(owners||{}),...rows.map(a=>a.ownerId)].filter(Boolean));
 const ratings=new Map<string,number[]>(),trips:any[]=[];
 for(const r of privateReviews(feedbackRows(root.backendfeedbacks),'__gd_readonly__') as any[]){
  if(r.locked||!Number.isInteger(r.rating)||r.rating<1||r.rating>5)continue;
  const key=r.authorRole==='owner'&&r.ownerId===r.userId&&r.bookingId?'u/'+r.customerId:
   r.authorRole==='client'&&r.customerId===r.userId&&r.ownerId===assets?.[r.assetType]?.[r.assetId]?.ownerId?'a/'+r.assetType+'/'+r.assetId:'';
  if(key){if(!ratings.has(key))ratings.set(key,[]);ratings.get(key)!.push(r.rating);}
 }
 const stats=(key:string)=>ratingSummary((ratings.get(key)||[]).map(rating=>({rating})));
 const directory=Object.entries<any>(backendusers||{}).filter(([uid,p])=>p&&!platformManagement(root,uid)).map(([uid,p])=>({
  uid,name:name(p)||uid,email:p.email||'',roles:roles(p,ownerIds.has(uid)),rating:stats('u/'+uid)
 })).sort((a,b)=>a.name.localeCompare(b.name));
 const sites=Array.from(new Set([...ownerIds,...Object.keys(root.gdSiteRecords||{})])).map(uid=>{
  const o=owners?.[uid]||{};
  return {uid,name:name(backendusers[uid])||uid,moderation:gdSiteState(root.gdSiteRecords?.[uid]),prefix:ownerSitePrefix(root,uid),home:o.siteHome||{},contact:o.publicContact||{},hidden:v?.sites?.[uid]?.hidden===true,reason:v?.sites?.[uid]?.reason||''};
 }).filter(s=>s.moderation.status!=='none'||s.prefix||s.home.title||s.home.coverImage||s.home.intro);
 const prefixes=new Map(sites.map(site=>[site.uid,site.prefix] as const));
 for(const a of rows){
  const type=a.assetType,id=a.id;
  a.rating=stats('a/'+type+'/'+id);
  a.hidden=v?.assets?.[type]?.[id]?.hidden===true;
  a.siteHidden=v?.sites?.[a.ownerId]?.hidden===true;
  if(a.hidden||a.siteHidden)a.public=false;
  for(const [key,b] of Object.entries<any>(bookings?.[type]?.[id]||{})){
   if(!b||a.ownerId!==b.ownerId)continue;
   const offer=b.acceptedOffer||{},flow=b.platformRental||{},review=gdReviews?.[type]?.[id]?.[key];
   const prefix=prefixes.get(b.ownerId)||'';
   const short=prefix.replace(/-qa$/,'');
   const sitePrefix=/^owner(0[1-9]|[1-9][0-9]|100)$/.test(short)&&root.assetPrefixes?.[short]?.ownerId===b.ownerId?short:prefix;
   const contact=owners?.[b.ownerId]?.publicContact||{};
   trips.push({type,id,key,asset:a.name,prefix,siteHost:sitePrefix?sitePrefix+'.godirect.fr':'',
    ownerEmail:String(contact.email||''),ownerPhone:String(contact.phone||''),
    customerEmail:String(b.customerEmail||'').trim(),customerPhone:String(b.customerPhone||'').trim(),
    price:gdTripPrice(b),location:a.location,owner:name(backendusers[b.ownerId])||b.ownerId,ownerId:b.ownerId,
    customer:b.customerName||name(backendusers[b.customerId])||b.customerEmail||'—',customerId:b.customerId||'',
    updatedAt:b.updatedAt,start:b.startAt||'',end:b.endAt||'',status:b.status||'',currency:b.currency||'EUR',rental:b.rentalAmount??null,
    fee:b.platformBookingFee?b.bookingDeposit??null:null,paid:b.workflow?.depositPaid===true||!!offer.paidIntentId,
    stripe:offer.stripeFeeMinor??b.offerPayout?.stripeFeeMinor??null,net:offer.ownerTransferMinor??b.offerPayout?.ownerTransferMinor??null,
    plan:b.plan??null,siteOnlinePaid:!!b.workflow?.balancePaid,siteExternalPaid:!!b.externalReceipt,
    state:offer.state||flow.state||'',cap:b.securityDeposit??null,card:!!b.workflow?.warrantyProvided,
    damagePayout:b.warrantyCharges?.[b.gdDamageRequest?.chargeId]?.payout||null,
    damage:b.gdDamageRequest||null,
    charges:Object.values<any>(b.warrantyCharges||{}).map(c=>({amount:c.amountMinor,status:c.status})),
    pilot:flow.mode==='test'&&((flow.state==='authorized'&&!flow.resolution)||(flow.state==='captured'&&flow.incident&&!flow.transferReview)),
    hold:b.gdPayoutHold===true,block:b.gdCautionBlock===true,canBlock:!b.platformBookingFee&&Number(b.securityDeposit)>0,
    mode:b.stripeMode||'',refunded:Object.values<any>(b.cancellation?.items||{}).reduce((sum:number,r:any)=>sum+Number(r.refunded||0),0),
    due:b.cancellation?.ownerAmountDue?.totalMinor??null,review:review||null});
  }
 }
 return {directory,sites,trips:trips.sort((x,y)=>String(y.start).localeCompare(String(x.start)))};
}
export function gdApply(root:any,user:any,p:any,noticeKey?:string){
 if(!platformManagement(root,user.uid,user))throw reject(403,'platform_admin_required');
 const {action,uid,type,id,key}=p||{},note=String(p?.note||'').trim();
 const at=Date.now(),by=user.uid;
 if(action==='contact'){
  const profile=valid(uid)&&root.backendusers?.[uid];
  if(!profile||platformManagement(root,uid)||uid===by)throw reject(400,'invalid_recipient');
  const threadId=createHash('sha256').update('gd-support/'+uid).digest('hex');
  root.messageThreads??={};
  const role=roles(profile,!!root.owners?.[uid])[0]||'customers';
  root.messageThreads[threadId]??={kind:'gd_support',audience:'management',type:'support',assetId:uid,ownerId:uid,recipientId:uid,recipientName:name(profile)||uid,recipientGroup:role,title:name(profile)||uid,assetName:'GoDirect',createdAt:at,updatedAt:at};
  return {threadId};
 }
 if(!note||note.length>1000)throw reject(400,'admin_reason_required');
 const asset=['boat','property','car','parking','pool'].includes(type)&&valid(id)&&root.assets?.[type]?.[id];
 const log:any={action,at,by,note};
 if(action==='payout'||action==='caution'){
  const b=asset&&valid(key)&&root.bookings?.[type]?.[id]?.[key];
  if(!b||b.ownerId!==asset.ownerId||typeof p.pause!=='boolean'||b.ownerId===by||b.customerId===by)throw reject(403,'invalid_booking_control');
  const flag=action==='payout'?'gdPayoutHold':'gdCautionBlock';
  if(!!b[flag]===p.pause||b.ownerId!==p.ownerId||b.updatedAt!==p.updatedAt)throw reject(409,'booking_changed');
  if(action==='payout'&&(b.acceptedOffer?.state!=='paid'||b.acceptedOffer.transferId||b.checkoutOperations?.offerTransfer||b.status!=='confirmed'))throw reject(409,'transfer_unavailable');
  if(action==='caution'&&(b.platformBookingFee||!(Number(b.securityDeposit)>0)))throw reject(409,'caution_unavailable');
  b[flag]=p.pause;Object.assign(log,{type,id,key,pause:p.pause});
 }else if(action==='review'){
  if(!asset||!valid(key)||!root.bookings?.[type]?.[id]?.[key]||root.bookings?.[type]?.[id]?.[key]?.ownerId!==asset.ownerId||!['open','done'].includes(p.state))throw reject(400,'invalid_booking');
  root.gdReviews??={};const group=root.gdReviews[type]??={};const bucket=group[id]??={};
  if((bucket[key]?.at||0)!==p.version)throw reject(409,'review_changed');
  const claim=root.bookings[type][id][key].gdDamageRequest;
  if(claim?.chargeId&&claim.chargeStatus!=='canceled')throw reject(409,'charge_in_progress_or_paid');
  if(claim)claim.state=p.state==='done'?'reviewed':'pending';
  bucket[key]={at,by,note,state:p.state};Object.assign(log,{type,id,key,state:p.state});
 }else{
  if(typeof p.hidden!=='boolean')throw reject(400,'invalid_visibility');
  root.gdVisibility??={};
  let target:any,k:string;
  if(action==='site'&&valid(uid)&&(root.owners?.[uid]||ownerSitePrefix(root,uid))){
   target=root.gdVisibility.sites??={};k=uid;log.uid=uid;
  }else if(action==='asset'&&asset&&!asset.deletedAt){
   root.gdVisibility.assets??={};target=root.gdVisibility.assets[type]??={};k=id;Object.assign(log,{type,id});
  }else throw reject(400,'invalid_target');
  if(!!target[k]?.hidden===p.hidden)throw reject(409,'already_changed');
  const recipient=action==='site'?uid:asset.ownerId;
  const steps=String(p.steps||'').trim()||'Corrigez les éléments signalés puis répondez à ce message pour demander un réexamen à GoDirect.';
  if(!valid(recipient)||steps.length>1000)throw reject(400,'invalid_suspension');
  const subject=action==='site'?'Votre site':'Votre bien « '+String(asset.name||id).slice(0,200)+' »';
  const text=subject+(p.hidden?' est suspendu.\nMotif : '+note+'\nPour lever la suspension : '+steps:' a été rétabli.\n'+note);
  const thread=createHash('sha256').update('gd-support/'+recipient).digest('hex');
  const profile=root.backendusers?.[recipient]||{};
  root.messageThreads??={};
  const chat=root.messageThreads[thread]??={kind:'gd_support',audience:'management',type:'support',assetId:recipient,ownerId:recipient,recipientId:recipient,recipientName:name(profile)||recipient,recipientGroup:'owners',title:name(profile)||recipient,assetName:'GoDirect',createdAt:at};
  const mid=noticeKey||randomUUID();
  root.messageMessages??={};root.messageMessages[thread]??={};
  root.messageMessages[thread][mid]={senderId:by,senderName:'GoDirect',text,createdAt:at};
  Object.assign(chat,{updatedAt:at,lastSenderId:by,lastMessageId:mid,preview:text.slice(0,120),previewDeleted:false});
  root.messageSignals??={};root.messageSignals[recipient]={at,nonce:mid};
  target[k]={hidden:p.hidden,at,by,reason:note,steps:p.hidden?steps:'',ownerId:recipient,thread};log.hidden=p.hidden;
 }
 root.managementAudit??={};root.managementAudit[randomUUID()]=log;
 return {ok:true};
}
export async function gdAction(store:FirebaseService,user:any,p:any){
 const ref=(store.gd9Root?.('admin-operations.ts:275')??store.db.ref());await ref.once('value');let out:any;
 const noticeKey=store.db.ref('messageMessages').push().key!;
 const result=await ref.transaction((root:any)=>{if(!root)return null;out=gdApply(root,user,p,noticeKey);return root;},undefined,false);
 if(!result.committed||!out)throw reject(409,'admin_action_failed');
 return out;
}
