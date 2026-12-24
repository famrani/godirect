import {bookingPaymentApproved} from './reservation-workflow.js';
import {PLATFORM_BOOKING_ACCOUNT,stripeBookingOptions} from './booking-fee-policy.js';
import {recordBookingAcceptance} from './message-prebooking.js';
import {queueNotification,queueBookingChange,emitNotification} from './email-notifications.js';
import {createHash,randomUUID} from 'node:crypto';
import {messageParticipants} from './messaging-policy.js';
import {notificationName} from './notification-details.js';
import Stripe from 'stripe';
import {Request,Response} from 'express';
import {z} from 'zod';
import {FirebaseService} from './firebase.service.js';
import {assetPath} from './asset-paths.service.js';
import {gdCautionTestEnabled,ownerStripeAccountId,ownerStripeTestMode,assertOwnerTestAccount} from './owner-stripe-mode.js';
import {cancellationBlocksPayment} from './cancellation.service.js';
// Private owner / platform conversation, separate from the renter notice.
// Owner support receipts stay separate from the renter conversation.
function recordDamageSupport(root:any,b:any,key:string,at:number,amount:string,confirmation?:string){
 const uid=b.ownerId,id=createHash('sha256').update('gd-support/'+uid).digest('hex');
 const name=notificationName(root.backendusers?.[uid])||uid;
 root.messageThreads??={};
 const t=root.messageThreads[id]??={kind:'gd_support',audience:'management',type:'support',
  assetId:uid,ownerId:uid,recipientId:uid,recipientName:name,recipientGroup:'owners',
  title:name,assetName:'GoDirect',createdAt:at};
 if(t.kind!=='gd_support'||t.audience!=='management'||t.type!=='support'||
    t.ownerId!==uid||t.assetId!==uid||t.recipientId!==uid){
   if(confirmation)return false;
   throw fail('invalid_support_thread');
  }
 const asset=root.assets[b.assetType][b.assetId];
 const senderId=confirmation?'godirect-system':uid;
 const text=confirmation||['Demande de débit de caution · '+amount+' · GD-'+b.id.slice(-8),
  asset.name||b.assetId,b.gdDamageRequest.reason,'En attente d’examen par GoDirect. Aucun débit effectué.'].join('\n');
 root.messageMessages??={};
 const messages=root.messageMessages[id]??={};
 messages[key]={senderId,senderName:confirmation?'GoDirect':name,text,createdAt:at};
 t.updatedAt=Math.max(at,Number(t.updatedAt||0));
 if(!t.lastMessageId||key>t.lastMessageId)
  Object.assign(t,{lastMessageId:key,lastSenderId:senderId,preview:text.slice(0,120),previewDeleted:false});
 root.messageSignals??={};
 for(const target of messageParticipants(root,t))if(target!==senderId)root.messageSignals[target]={at,nonce:key};
 return true;
}

const fail=(message:string,status=409)=>Object.assign(new Error(message),{status});
const objectId=(v:any):string=>typeof v==='string'?v:String(v?.id||'');
export const PLATFORM_WARRANTY_TERMS_VERSION='gd-platform-warranty-v1';
const PLATFORM_WARRANTY_TERMS='J’accepte que GoDirect enregistre ma carte pour la garantie de cette réservation dans la limite du montant indiqué. Aucun fonds n’est débité ni bloqué lors de l’enregistrement.';
export const WARRANTY_TERMS_VERSION='gd-warranty-v1';
export const WARRANTY_TERMS='J’autorise le propriétaire à débiter la carte enregistrée pour des dommages ou frais justifiés liés à cette réservation, dans la limite cumulée du montant de caution indiqué. Le motif et le montant de chaque débit seront visibles dans ma réservation. L’enregistrement de carte ne débite ni ne bloque les fonds.';
export function warrantyMinor(value:any):number{const n=Number(value);return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(Math.round(n*100))?Math.round(n*100):-1;}
export function warrantySummary(b:any,payments:any[]=[]){
 const entries=Object.entries<any>(b.warrantyCharges||{}),ids=new Set(entries.map(([,v])=>v.intentId).filter(Boolean));
 const spent=entries.filter(([,v])=>v.status==='succeeded').reduce((n,[,v])=>n+Number(v.amountMinor||0),0);
 const reserved=entries.filter(([,v])=>!['succeeded','canceled'].includes(v.status)).reduce((n,[,v])=>n+Number(v.amountMinor||0),0);
 const legacyRecords=payments.filter(p=>p.bookingId===b.id&&p.kind==='security_payment'&&!ids.has(p.stripePaymentIntentId||p.id)&&p.status!=='canceled');
 const legacy=legacyRecords.filter(p=>p.status==='succeeded').reduce((n,p)=>n+Math.max(0,warrantyMinor(p.amount)),0);
 const legacyReserved=legacyRecords.filter(p=>p.status!=='succeeded').reduce((n,p)=>n+Math.max(0,warrantyMinor(p.amount)),0);
 const reviewRequired=entries.some(([,v])=>!Number.isSafeInteger(v.amountMinor)||v.amountMinor<=0||!['creating','unknown','succeeded','canceled','processing','requires_action','requires_confirmation','requires_payment_method','requires_capture'].includes(v.status))||legacyRecords.some(p=>warrantyMinor(p.amount)<0||String(p.currency).toLowerCase()!==String(b.currency).toLowerCase());
 const limit=Math.max(0,warrantyMinor(b.securityDeposit)),proof=b.workflow?.warrantyProvidedProof;
 const card=!!(b.workflow?.warrantyProvided&&proof?.kind==='security_deposit'&&String(proof.intentId||'').startsWith('seti_')&&proof.paymentMethodId&&proof.customerId);
 const consent=!!(b.warrantyConsent?.version===(b.platformBookingFee?PLATFORM_WARRANTY_TERMS_VERSION:WARRANTY_TERMS_VERSION)&&b.warrantyConsent.acceptedBy===b.customerId&&b.warrantyConsent.intentId===proof?.intentId&&b.warrantyConsent.limitMinor===limit&&b.warrantyConsent.currency===String(b.currency).toLowerCase());
 return{reviewRequired,limitMinor:limit,chargedMinor:spent+legacy,reservedMinor:reserved+legacyReserved,remainingMinor:reviewRequired?0:Math.max(0,limit-spent-legacy-reserved-legacyReserved),hasCard:card,consent,charges:entries.map(([id,v])=>({id,amountMinor:v.amountMinor,reason:v.reason,status:v.status,intentId:v.intentId||null,createdAt:v.createdAt,updatedAt:v.updatedAt||v.createdAt})),canCharge:!b.platformBookingFee&&!reviewRequired&&String(b.currency).toLowerCase()==='eur'&&card&&consent&&limit>spent+legacy+reserved+legacyReserved&&!b.financialReviewRequired&&!['cancelled','rejected'].includes(b.status)&&!cancellationBlocksPayment(b)};
}
export function publicWarrantyBooking(b:any):any{return {...b,...(b.warrantyCharges?{warrantyCharges:Object.fromEntries(warrantySummary(b).charges.map(c=>[c.id,c]))}:{})};}
export class WarrantyChargeService{
 constructor(private store:FirebaseService,private stripe:Stripe){}
 private async uid(req:Request){const token=/^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];if(!token)throw fail('authentication_required',401);try{return (await this.store.auth.verifyIdToken(token)).uid;}catch{throw fail('authentication_required',401);}}
 private path(req:Request){const t=String(req.params.type),id=String(req.params.id),bookingId=String(req.params.bookingId);assetPath(t,id);if(!/^[a-zA-Z0-9_-]+$/.test(bookingId))throw fail('invalid_booking_scope',400);return{t,id,bookingId,path:`bookings/${t}/${id}/${bookingId}`};}
 private async scope(req:Request,owner:boolean){const uid=await this.uid(req),scope=this.path(req),b=(await this.store.db.ref(scope.path).once('value')).val();const a=(await this.store.db.ref(assetPath(scope.t,scope.id)).once('value')).val();if(!b||b.assetType!==scope.t||b.assetId!==scope.id||b.id!==scope.bookingId||!a||a.ownerId!==b.ownerId||(owner?b.ownerId:b.customerId)!==uid)throw fail('booking_not_found',404);return{...scope,b,uid};}
 consent=async(req:Request,res:Response)=>{
  const s=await this.scope(req,false);const p=z.object({accepted:z.literal(true),version:z.literal(s.b.platformBookingFee?PLATFORM_WARRANTY_TERMS_VERSION:WARRANTY_TERMS_VERSION),limitMinor:z.number().int().positive(),currency:z.string().regex(/^[a-z]{3}$/),intentId:z.string().regex(/^seti_[a-zA-Z0-9]+$/)}).parse(req.body);
  if(!bookingPaymentApproved(s.b))throw fail('owner_approval_required',409);
  const payment=(await this.store.db.ref(`payments/${p.intentId}`).once('value')).val();
  if(!payment||payment.kind!=='security_deposit'||payment.bookingPath!==s.path||payment.bookingId!==s.b.id||payment.ownerId!==s.b.ownerId)throw fail('warranty_setup_required');
  const now=new Date().toISOString();const result=await this.store.db.ref(s.path).transaction((b:any)=>{if(b===null)return null;if(!bookingPaymentApproved(b))return;if(b.customerId!==s.uid||b.ownerId!==s.b.ownerId||(b.platformBookingFee?PLATFORM_BOOKING_ACCOUNT:b.stripeConnectedAccountId)!==payment.stripeConnectedAccountId||p.limitMinor!==warrantyMinor(b.securityDeposit)||p.currency!==String(b.currency).toLowerCase()||['cancelled','rejected'].includes(b.status)||cancellationBlocksPayment(b)||warrantyMinor(b.securityDeposit)<=0)return;return {...b,warrantyConsent:{version:p.version,terms:b.platformBookingFee?PLATFORM_WARRANTY_TERMS:WARRANTY_TERMS,acceptedBy:s.uid,acceptedAt:now,intentId:p.intentId,limitMinor:warrantyMinor(b.securityDeposit),currency:String(b.currency).toLowerCase()}};},undefined,false);
  if(!result.committed||!result.snapshot.val()?.warrantyConsent)throw fail('booking_changed_reload_required');return res.json({accepted:true});
 };
 // Notifications only. Never use the guarantee payment method to collect rent.
 settlementRequest=async(req:Request,res:Response)=>{
  const s=await this.scope(req,true);
  const input=z.discriminatedUnion('kind',[
   z.object({kind:z.literal('balance'),amountMinor:z.number().int().positive()}).strict(),
   z.object({kind:z.literal('damage'),amountMinor:z.number().int().min(1).max(100000000),
    reason:z.string().trim().min(10).max(1000),acknowledged:z.literal(true)}).strict()
  ]).parse(req.body);
  const at=Date.now(),key=this.store.db.ref('messageMessages').push().key;
  if(!key)throw fail('message_unavailable',503);
  const result=await (this.store.gd9Root?.('warranty-charges.ts:88')??this.store.db.ref()).transaction((root:any)=>{
   if(root===null)return null;
   const b=root.bookings?.[s.t]?.[s.id]?.[s.bookingId];
   if(!b||b.id!==s.bookingId||b.assetType!==s.t||b.assetId!==s.id||b.ownerId!==s.uid||
      root.assets?.[s.t]?.[s.id]?.ownerId!==s.uid||!b.customerId||b.customerId!==s.b.customerId||
      !b.platformBookingFee||!['confirmed','completed'].includes(b.status)||b.financialReviewRequired||
      cancellationBlocksPayment(b)||b.acceptedOffer?.incident||String(b.currency).toLowerCase()!=='eur')return;
   const event={type:s.t,assetId:s.id,ownerId:s.uid,bookingId:b.id,customerId:b.customerId,
    actorId:s.uid,currency:'EUR',amount:input.amountMinor/100};
   const amount=event.amount.toFixed(2)+' EUR';
   if(input.kind==='balance'){
    if(Object.values<any>(root.payments||{}).some(r=>r.bookingPath===s.path&&r.kind==='balance'&&
       ['processing','succeeded','requires_capture'].includes(r.status)))return;
    if(b.platformRental||b.paymentMode!=='online'||b.workflow?.balancePaid||b.paymentStatus==='paid'||
       warrantyMinor(b.balanceAmount)!==input.amountMinor||b.gdBalanceRequestedAt||
       (b.acceptedOffer&&(!bookingPaymentApproved(b)||b.plan?.online!==input.amountMinor||!b.workflow?.depositPaid||
        (Number(b.securityDeposit)>0&&!b.workflow.warrantyProvided)||
        (!b.acceptedOffer.handoverAt&&!(ownerStripeTestMode()&&b.stripeMode==='test'&&b.acceptedOffer.state==='paid'&&!b.gdPayoutHold)))))return;
    b.gdBalanceRequestedAt=at;
    if(!recordBookingAcceptance(root,b,key,at,false,{
     fr:'Solde demandé · '+amount+'. Ouvrez Mes réservations et choisissez « Payer le solde ». Si vous avez déjà réglé, contactez le propriétaire avant tout nouveau paiement.',
     en:'Balance requested · '+amount+'. Open My bookings and select Pay balance. If already paid, contact the owner before paying again.'}))return;
    queueNotification(root,{...event,key:b.id,kind:'payment.balance_request'});
   }else{
    const w=warrantySummary(b,Object.values(root.payments||{}));
    if(b.gdDamageRequest||b.gdCautionBlock||b.plan?.manualCaution||!w.hasCard||!w.consent||
       w.reviewRequired||w.reservedMinor||input.amountMinor>w.remainingMinor||
       (!(Date.parse(b.startAt)<=at)&&!gdCautionTestEnabled(b))||b.workflow.warrantyProvidedProof.accountId!==PLATFORM_BOOKING_ACCOUNT)return;
    b.gdDamageRequest={at,amountMinor:input.amountMinor,reason:input.reason,state:'pending'};
    root.gdReviews??={};const group=root.gdReviews[s.t]??={};const rows=group[s.id]??={};
    rows[b.id]={at,by:s.uid,state:'open',note:rows[b.id]?.note||'Dommages à examiner'};
    if(!recordBookingAcceptance(root,b,key,at,false,{
     fr:'Demande de dédommagement transmise à GoDirect · '+amount+'. '+input.reason+' — Aucun débit effectué. Vous pouvez répondre ici.',
     en:'Damage request sent to GoDirect · '+amount+'. '+input.reason+' — No charge made. You can reply here.'}))return;
    recordDamageSupport(root,b,key,at,amount);
    for(const kind of ['damage.review','damage.notice'])queueNotification(root,{...event,key:b.id,kind,reason:input.reason});
   }
   return root;
  },undefined,false);
  if(!result.committed||result.snapshot.val()===null)throw fail('request_unavailable');
  return res.json({ok:true});
 };
 async testTransfer(req:Request,res:Response,admin:string){
  const s=this.path(req);
  if(!admin||!ownerStripeTestMode()||!process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_'))throw fail('sandbox_required',403);
  const input=z.object({claim:z.string().uuid(),confirmation:z.string().regex(/^[a-f0-9]{64}$/).optional()}).strict().parse(req.body);
  const booking=(root:any)=>root.bookings?.[s.t]?.[s.id]?.[s.bookingId];
  const initial=(await this.store.db.ref(s.path).once('value')).val();
  const op=initial?.warrantyCharges?.[input.claim];
  if(!op||op.mode!=='test'||initial.stripeMode!=='test'||initial.gdDamageRequest?.chargeId!==input.claim||
     op.accountId!==PLATFORM_BOOKING_ACCOUNT||op.bookingPath!==s.path||op.status!=='succeeded'||
     !/^pi_[a-zA-Z0-9]+$/.test(op.intentId)||!op.ownerId||[op.ownerId,initial.customerId].includes(admin))throw fail('invalid_damage_charge');
  if(op.payout?.state==='paid')return res.json({state:'paid'});
  const destination=ownerStripeAccountId((await this.store.db.ref('owners/'+op.ownerId).once('value')).val());
  if(!destination)throw fail('missing_connect_account');
  const account=await this.stripe.accounts.retrieve(destination);
  assertOwnerTestAccount(account,op.ownerId);
  if(account.id!==destination||account.capabilities?.transfers!=='active')throw fail('inactive_connect_account');
  const pi:any=await this.stripe.paymentIntents.retrieve(op.intentId,{expand:['latest_charge.balance_transaction']});
  const m=pi.metadata,c=pi.latest_charge,tx=c?.balance_transaction,gross=op.amountMinor;
  if(pi.id!==op.intentId||pi.livemode!==false||pi.status!=='succeeded'||pi.amount_received!==gross||
     pi.amount!==gross||pi.currency!=='eur'||m?.platform!=='godirect'||m.kind!=='security_payment'||
     m.bookingPath!==s.path||m.bookingId!==s.bookingId||m.assetId!==s.id||m.ownerId!==op.ownerId||
     m.warrantyChargeId!==input.claim||objectId(pi.customer)!==op.customerId||
     !c?.id||c.livemode!==false||objectId(c.payment_intent)!==pi.id||!c.paid||!c.captured||
     c.amount_captured!==gross||c.currency!=='eur'||c.disputed!==false||c.refunded||c.amount_refunded!==0||
     c.transfer||c.transfer_data||!tx?.id||objectId(tx.source)!==c.id||tx.currency!=='eur'||
     !Number.isSafeInteger(gross)||tx.amount!==gross||!Number.isSafeInteger(tx.fee)||tx.fee<0||
     tx.net!==gross-tx.fee||tx.net<=0)throw fail('damage_fee_or_charge_unavailable');
  const group='gd-damage-'+pi.id;
  const details={intentId:pi.id,chargeId:c.id,balanceTransaction:tx.id,destination,grossMinor:gross,feeMinor:tx.fee,netMinor:tx.net};
  const token=createHash('sha256').update(JSON.stringify([s.path,input.claim,op.ownerId,details])).digest('hex');
  if(input.confirmation&&input.confirmation!==token)throw fail('damage_quote_changed');
  const now=Date.now();
  // Reserve the exact quote before calling Stripe. Never call external services inside Firebase retries.
  const lock=await (this.store.gd9Root?.('warranty-charges.ts:163')??this.store.db.ref()).transaction(root=>{
   if(root===null)return null;
   const b=booking(root),a=root.assets?.[s.t]?.[s.id],claim=b?.gdDamageRequest;
   const current=b?.warrantyCharges?.[input.claim],payment=root.payments?.[pi.id];
   if(!a||a.deletedAt||a.ownerId!==op.ownerId||b?.ownerId!==op.ownerId||b.id!==s.bookingId||
      b.assetType!==s.t||b.assetId!==s.id||b.customerId!==op.customerUid||b.stripeMode!=='test'||
      b.platformBookingFee!==true||!['confirmed','completed'].includes(b.status)||b.financialReviewRequired||
      cancellationBlocksPayment(b)||b.acceptedOffer?.incident||b.gdCautionBlock||b.gdPayoutHold||
      root.gdReviews?.[s.t]?.[s.id]?.[s.bookingId]?.state==='open'||
      ownerStripeAccountId(root.owners?.[op.ownerId])!==destination||
      claim?.chargeId!==input.claim||claim.chargeStatus!=='succeeded'||claim.amountMinor!==gross||
      current?.status!=='succeeded'||current.intentId!==pi.id||current.amountMinor!==gross||
      current.ownerId!==op.ownerId||current.mode!=='test'||current.accountId!==PLATFORM_BOOKING_ACCOUNT||
      payment?.kind!=='security_payment'||payment.status!=='succeeded'||payment.stripeMode!=='test'||
      payment.stripeConnectedAccountId!==PLATFORM_BOOKING_ACCOUNT||payment.bookingPath!==s.path||
      payment.warrantyChargeId!==input.claim||payment.amount!==gross/100||payment.ownerId!==op.ownerId)return;
   const old=current.payout;
   if(old&&old.state!=='ready'){
    if(old.token!==token||!['sending','paid'].includes(old.state))return;
   }else if(input.confirmation){
    if(old?.token!==token)return;
    current.payout={...details,token,state:'sending',startedAt:now,approvedBy:admin};
   }else current.payout={...details,token,state:'ready'};
   return root;
  },undefined,false);
  if(!lock.committed)throw fail('damage_transfer_blocked');
  const saved=booking(lock.snapshot.val()).warrantyCharges[input.claim].payout;
  if(!input.confirmation||saved.state==='paid')return res.json({state:saved.state});
  const matches=await this.stripe.transfers.list({transfer_group:group,limit:2});
  if(matches.has_more||matches.data.length>1)throw fail('manual_transfer_review');
  let transfer=matches.data[0];
  if(!transfer){
   if(Date.now()-saved.startedAt>=23*3600000)throw fail('manual_transfer_review');
   transfer=await this.stripe.transfers.create({amount:tx.net,currency:'eur',destination,
    source_transaction:c.id,transfer_group:group,metadata:{kind:'damage_transfer',bookingId:s.bookingId,warrantyChargeId:input.claim}},
    {idempotencyKey:group});
  }
  if(!transfer.id||transfer.livemode!==false||transfer.transfer_group!==group||transfer.reversed||
     transfer.amount_reversed!==0||transfer.currency!=='eur'||transfer.amount!==tx.net||
     objectId(transfer.destination)!==destination||objectId(transfer.source_transaction)!==c.id||
     transfer.metadata?.warrantyChargeId!==input.claim)throw fail('manual_transfer_review');
  const key=this.store.db.ref('messageMessages').push().key,at=Date.now();
  const eur=(v:number)=>(v/100).toFixed(2).replace('.',',')+' €';
  const note='Test Stripe · GD-'+s.bookingId.slice(-8)+' · Dommages '+eur(gross)+' · Frais Stripe '+eur(tx.fee)+
    ' · Net transféré sur Stripe Connect '+eur(tx.net)+' · Aucun virement bancaire réel.';
  const done=await (this.store.gd9Root?.('warranty-charges.ts:208')??this.store.db.ref()).transaction(root=>{
   if(root===null)return null;
   const b=booking(root),p=b?.warrantyCharges?.[input.claim]?.payout;
   if(!key||p?.token!==token||b.ownerId!==op.ownerId||root.assets?.[s.t]?.[s.id]?.ownerId!==op.ownerId)return;
   if(p.state==='paid')return p.transferId===transfer.id?root:undefined;
   if(p.state!=='sending'||!recordDamageSupport(root,b,key,at,eur(tx.net),note))return;
   Object.assign(p,{state:'paid',transferId:transfer.id,paidAt:at,receiptId:key});
   queueNotification(root,{kind:'payment.damage_transfer',key:transfer.id,amount:tx.net/100,currency:'EUR',
    type:s.t,assetId:s.id,ownerId:b.ownerId,bookingId:b.id,reason:note});
   return root;
  },undefined,false);
  if(!done.committed)throw fail('damage_transfer_reconcile_required');
  return res.json({state:'paid'});
 }
 async testCharge(req:Request,res:Response,admin:string){
  const s=this.path(req);
  if(!admin||!ownerStripeTestMode()||!process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_'))throw fail('sandbox_required',403);
  const input=z.object({at:z.number().int().positive(),amountMinor:z.number().int().positive(),
    version:z.number().int().positive(),acknowledged:z.literal(true)}).strict().parse(req.body);
  const now=Date.now(),id=randomUUID();
  const tx=await (this.store.gd9Root?.('warranty-charges.ts:228')??this.store.db.ref()).transaction(root=>{
   if(root===null)return null;
   const b=root.bookings?.[s.t]?.[s.id]?.[s.bookingId],asset=root.assets?.[s.t]?.[s.id];
   const claim=b?.gdDamageRequest,review=root.gdReviews?.[s.t]?.[s.id]?.[s.bookingId];
   if(!b||!asset||asset.deletedAt||b.id!==s.bookingId||b.assetId!==s.id||b.assetType!==s.t||
      !b.ownerId||b.ownerId!==asset.ownerId||!b.customerId||[b.ownerId,b.customerId].includes(admin)||
      b.platformBookingFee!==true||b.stripeMode!=='test'||String(b.currency).toLowerCase()!=='eur'||
      claim?.state!=='pending'||claim.at!==input.at||claim.amountMinor!==input.amountMinor||
      review?.state!=='open'||review.at!==input.version||typeof claim.reason!=='string')return;
   const proof=b.workflow?.warrantyProvidedProof;
   if(!bookingPaymentApproved(b)||!['confirmed','completed'].includes(b.status)||b.financialReviewRequired||
      cancellationBlocksPayment(b)||b.acceptedOffer?.incident||b.gdCautionBlock||b.plan?.manualCaution||
      proof?.accountId!==PLATFORM_BOOKING_ACCOUNT||(!(Date.parse(b.endAt)<=now)&&!gdCautionTestEnabled(b)))return;
   const summary=warrantySummary(b,Object.values(root.payments||{}));
   if(!summary.hasCard||!summary.consent||summary.reviewRequired)return;
   if(claim.chargeId){
    const old=b.warrantyCharges?.[claim.chargeId];
    if(!old||old.id!==claim.chargeId||old.accountId!==PLATFORM_BOOKING_ACCOUNT||old.mode!=='test'||
       old.bookingPath!==s.path||old.amountMinor!==claim.amountMinor||old.setupIntentId!==proof.intentId||
       old.customerUid!==b.customerId||old.ownerId!==b.ownerId||old.reason!==claim.reason||
       old.paymentMethodId!==proof.paymentMethodId||old.customerId!==proof.customerId||summary.remainingMinor<0)return;
    return root;
   }
   if(summary.reservedMinor||claim.amountMinor>summary.remainingMinor)return;
   b.warrantyCharges??={};
   b.warrantyCharges[id]={id,amountMinor:claim.amountMinor,reason:claim.reason,status:'creating',
    createdAt:new Date(now).toISOString(),createdBy:admin,accountId:PLATFORM_BOOKING_ACCOUNT,mode:'test',
    ownerId:b.ownerId,customerUid:b.customerId,customerId:proof.customerId,paymentMethodId:proof.paymentMethodId,
    setupIntentId:proof.intentId,currency:'eur',bookingPath:s.path,bookingId:b.id,assetId:s.id,assetType:s.t,email:''};
   claim.chargeId=id;claim.chargeStatus='creating';
   b.checkoutOperations??={};b.checkoutOperations['warranty_'+id]=true;
   return root;
  },undefined,false);
  const saved=tx.snapshot.val()?.bookings?.[s.t]?.[s.id]?.[s.bookingId];
  const op=saved?.warrantyCharges?.[saved?.gdDamageRequest?.chargeId];
  if(!tx.committed||!op)throw fail('claim_not_eligible');
  try{return res.json(this.publicOperation(await this.execute(op)));}
  catch(e:any){
   console.warn('[GoDirect] test claim',op.id,e.code||'unknown');
   return res.status(202).json({status:'unknown'});
  }
 }
 private async reserve(s:any,p:any){
  if(s.b.platformBookingFee)throw fail('platform_warranty_managed_by_godirect');
  const mode=String(process.env.STRIPE_SECRET_KEY||'').startsWith('sk_test_')?'test':'live';let error='warranty_limit_exceeded';
  const messageKey=this.store.db.ref('messageMessages').push().key,requestedAt=Date.now();
  const result=await (this.store.gd9Root?.('warranty-charges.ts:274')??this.store.db.ref()).transaction((root:any)=>{if(root===null)return null;const b=root.bookings?.[s.t]?.[s.id]?.[s.bookingId],asset=root.assets?.[s.t]?.[s.id];
   if(!b||b.ownerId!==s.uid||asset?.ownerId!==s.uid){error='owner_required';return;}
   const existing=b.warrantyCharges?.[p.requestId];if(existing){if(existing.amountMinor!==p.amountMinor||existing.reason!==p.reason){error='warranty_request_changed';return;}return root;}
   if(['cancelled','rejected'].includes(b.status)||cancellationBlocksPayment(b)||b.financialReviewRequired){error='booking_closed';return;}
   if(b.gdCautionBlock===true){error='warranty_manual_review_required';return;}
   const accountId=ownerStripeAccountId(root.owners?.[s.uid]);const proof=b.workflow?.warrantyProvidedProof;
   if(!accountId||accountId!==b.stripeConnectedAccountId||accountId!==proof?.accountId||b.stripeMode!==mode){error='booking_stripe_account_mismatch';return;}
   const summary=warrantySummary(b,Object.values(root.payments||{}));if(summary.reviewRequired){error='warranty_manual_review_required';return;}if(String(b.currency).toLowerCase()!=='eur'){error='unsupported_currency';return;}if(!summary.hasCard){error='warranty_setup_required';return;}if(!summary.consent){error='warranty_consent_required';return;}if(p.amountMinor>summary.remainingMinor)return;
   const op={id:p.requestId,amountMinor:p.amountMinor,reason:p.reason,status:'creating',createdAt:new Date().toISOString(),createdBy:s.uid,accountId,mode,ownerId:s.uid,customerUid:b.customerId,customerId:proof.customerId,paymentMethodId:proof.paymentMethodId,setupIntentId:proof.intentId,currency:String(b.currency).toLowerCase(),bookingPath:s.path,bookingId:b.id,assetId:s.id,assetType:s.t,email:String(b.customerEmail||'')};
   b.warrantyCharges??={};b.warrantyCharges[p.requestId]=op;b.checkoutOperations??={};b.checkoutOperations['warranty_'+p.requestId]=true;
   const amount=(op.amountMinor/100).toFixed(2)+' '+op.currency.toUpperCase();
   if(messageKey)recordBookingAcceptance(root,b,messageKey,requestedAt,false,{fr:'Frais de dommages demandés : '+amount+'. Motif : '+op.reason+'\nConsultez la réservation pour suivre le paiement.',en:'Damage charge requested: '+amount+'. Reason: '+op.reason+'\nOpen the booking to track payment.'});
   queueNotification(root,{key:b.id+'|'+p.requestId,kind:'payment.damage_requested',type:s.t,assetId:s.id,ownerId:s.uid,customerId:b.customerId,actorId:s.uid,bookingId:b.id,amount:op.amountMinor/100,currency:op.currency,reason:op.reason});
   return root;
  },undefined,false);
  if(!result.committed)throw fail(error,error==='owner_required'?403:409);const op=result.snapshot.val()?.bookings?.[s.t]?.[s.id]?.[s.bookingId]?.warrantyCharges?.[p.requestId];if(!op)throw fail('booking_changed_reload_required');return op;
 }
 async applyIntent(pi:any,accountId:string,eventId?:string){
  const path=String(pi.metadata?.bookingPath||''),requestId=String(pi.metadata?.warrantyChargeId||'');
  if(!/^bookings\/(boat|car|property|parking|pool)\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(path)||!z.string().uuid().safeParse(requestId).success)throw fail('invalid_booking_scope');
  // Allocate outside the transaction so Firebase retries keep the same message key.
  const key=pi.status==='succeeded'?this.store.db.ref('messageMessages').push().key:null;
  const at=Date.now();
  const parts=path.split('/');const result=await (this.store.gd9Root?.('warranty-charges.ts:297')??this.store.db.ref()).transaction((root:any)=>{if(root===null)return null;const b=root.bookings?.[parts[1]]?.[parts[2]]?.[parts[3]],op=b?.warrantyCharges?.[requestId];if(!op)return;
   if(op.accountId!==accountId||op.mode!==(pi.livemode?'live':'test')||pi.metadata?.platform!=='godirect'||pi.metadata?.kind!=='security_payment'||pi.metadata?.bookingId!==op.bookingId||pi.metadata?.ownerId!==op.ownerId||pi.metadata?.assetId!==op.assetId||pi.amount!==op.amountMinor||pi.currency!==op.currency||objectId(pi.customer)!==op.customerId||(objectId(pi.payment_method)&&objectId(pi.payment_method)!==op.paymentMethodId)||(op.intentId&&op.intentId!==pi.id))return;
   if(pi.status==='succeeded'&&(pi.amount_received!==op.amountMinor||!pi.payment_method))return;
   const status=op.status==='succeeded'?'succeeded':op.status==='canceled'&&pi.status!=='succeeded'?'canceled':pi.status;
   op.status=status;op.intentId=pi.id;op.updatedAt=new Date().toISOString();delete b.checkoutOperations?.['warranty_'+requestId];
   if(accountId===PLATFORM_BOOKING_ACCOUNT){
    const claim=b.gdDamageRequest;
    if(op.mode!=='test'||claim?.chargeId!==requestId||claim.amountMinor!==op.amountMinor)return;
    claim.chargeStatus=status;
    if(status==='succeeded'){
     claim.state='reviewed';
     const review=root.gdReviews?.[parts[1]]?.[parts[2]]?.[parts[3]];
     if(review&&review.state!=='done')Object.assign(review,{state:'done',at:Date.now(),by:op.createdBy,note:'Débit Stripe test confirmé · '+pi.id});
    }
   }
   root.payments??={};const old=root.payments[pi.id];if(old&&(old.bookingPath!==path||old.stripeConnectedAccountId!==accountId))return;
   root.payments[pi.id]={...(old||{}),id:pi.id,bookingId:op.bookingId,bookingPath:path,ownerId:op.ownerId,assetId:op.assetId,customerUid:op.customerUid,stripeCustomerId:op.customerId,customerEmail:op.email,kind:'security_payment',warrantyChargeId:requestId,reason:op.reason,amount:op.amountMinor/100,currency:op.currency,stripeMode:op.mode,stripePaymentIntentId:pi.id,stripeConnectedAccountId:accountId,status,createdAt:op.createdAt,updatedAt:op.updatedAt,...(eventId?{webhookEventId:eventId}:{verifiedBy:'stripe_api'})};
   // The synchronous Stripe response and webhook may arrive in either order.
   if(key&&b.id===op.bookingId&&b.customerId===op.customerUid&&b.ownerId===op.ownerId&&
      b.assetType===parts[1]&&b.assetId===parts[2]&&root.assets?.[b.assetType]?.[b.assetId]?.ownerId===op.ownerId){
    const amount=(op.amountMinor/100).toFixed(2),ref='GD-'+b.id.slice(-8);
    const fr=(op.mode==='test'?'Test Stripe · Débit de caution simulé':'Débit de caution confirmé')+
      ' · '+amount.replace('.',',')+' € · '+ref+'\nMotif : '+op.reason;
    const en=(op.mode==='test'?'Stripe test · Simulated security deposit charge':'Security deposit charge confirmed')+
      ' · EUR '+amount+' · '+ref+'\nReason: '+op.reason;
    if(!op.receiptMessageId&&recordBookingAcceptance(root,b,key,at,false,{fr,en}))op.receiptMessageId=key;
    if(accountId===PLATFORM_BOOKING_ACCOUNT&&!op.supportReceiptId&&
       recordDamageSupport(root,b,key,at,amount,fr))op.supportReceiptId=key;
   }
   root.paymentsByBooking??={};root.paymentsByBooking[op.bookingId]??={};root.paymentsByBooking[op.bookingId][pi.id]=true;if(status==='succeeded')queueNotification(root,{key:pi.id,kind:'payment.security_payment',type:parts[1],assetId:parts[2],ownerId:op.ownerId,bookingId:op.bookingId,amount:op.amountMinor/100,currency:op.currency,reason:op.reason});return root;
  },undefined,false);
  const saved=result.snapshot.val()?.bookings?.[parts[1]]?.[parts[2]]?.[parts[3]]?.warrantyCharges?.[requestId];if(!result.committed||!saved)throw fail('warranty_payment_scope_mismatch');return saved;
 }
 private async execute(op:any){
  const activeMode=String(process.env.STRIPE_SECRET_KEY||'').startsWith('sk_test_')?'test':'live';if(activeMode!==op.mode)throw fail('booking_stripe_mode_mismatch');
  const platform=op.accountId===PLATFORM_BOOKING_ACCOUNT;
  if(platform&&(op.mode!=='test'||!ownerStripeTestMode()))throw fail('sandbox_required');
  const options=stripeBookingOptions(op.accountId);let pi:any;
  if(op.intentId){pi=await this.stripe.paymentIntents.retrieve(op.intentId,options);}
  else{
   if(!platform){const owner=(await this.store.db.ref('owners/'+op.ownerId).once('value')).val();if(ownerStripeAccountId(owner)!==op.accountId)throw fail('booking_stripe_account_mismatch');}
   if(Date.now()-Date.parse(op.createdAt)>23*3600000)throw fail('warranty_manual_review_required');
   const setup:any=await this.stripe.setupIntents.retrieve(op.setupIntentId,options);
   if(setup.status!=='succeeded'||setup.livemode!==(op.mode==='live')||objectId(setup.customer)!==op.customerId||objectId(setup.payment_method)!==op.paymentMethodId||setup.metadata?.bookingPath!==op.bookingPath||setup.metadata?.bookingId!==op.bookingId||setup.metadata?.platform!=='godirect')throw fail('warranty_setup_required');
   if(!platform){const account=await this.stripe.accounts.retrieve(op.accountId);if(ownerStripeTestMode())assertOwnerTestAccount(account,op.ownerId);if(!account.charges_enabled)throw fail('owner_stripe_charges_not_enabled');}
   if(platform&&(setup.metadata?.paymentScope!=='platform_booking'||setup.metadata?.kind!=='security_deposit'||
      setup.metadata?.ownerId!==op.ownerId||setup.metadata?.assetId!==op.assetId))throw fail('warranty_setup_required');
   try{pi=await this.stripe.paymentIntents.create({amount:op.amountMinor,currency:op.currency,customer:op.customerId,payment_method:op.paymentMethodId,payment_method_types:['card'],confirm:true,off_session:true,description:op.reason.slice(0,500),...(op.email?{receipt_email:op.email}:{}),metadata:{platform:'godirect',kind:'security_payment',warrantyChargeId:op.id,bookingPath:op.bookingPath,bookingId:op.bookingId,ownerId:op.ownerId,assetId:op.assetId}},{...options,idempotencyKey:'gd-warranty-v1:'+createHash('sha256').update(op.bookingPath+':'+op.accountId+':'+op.mode+':'+op.id).digest('hex')});}
   catch(e:any){const candidate=e.payment_intent||e.raw?.payment_intent;pi=typeof candidate==='string'?await this.stripe.paymentIntents.retrieve(candidate,options):candidate;if(!pi||typeof pi!=='object')throw e;}
  }
  if(pi.status==='requires_payment_method'){try{pi=await this.stripe.paymentIntents.cancel(pi.id,{},options);}catch{/* Preserve the reserved cap until Stripe confirms cancellation. */}}
  return this.applyIntent(pi,op.accountId);
 }
 charge=async(req:Request,res:Response)=>{const s=await this.scope(req,true);const p=z.object({requestId:z.string().uuid(),amountMinor:z.number().int().positive().max(100000000),reason:z.string().trim().min(10).max(2000),acknowledged:z.literal(true)}).parse(req.body);const op=await this.reserve(s,p);try{return res.status(202).json(this.publicOperation(await this.execute(op)));}catch(e:any){if(!e.status)return res.status(202).json({...this.publicOperation(op),status:'unknown',message:'warranty_status_unknown'});throw e;}};
 reconcile=async(req:Request,res:Response)=>{const s=await this.scope(req,true);const id=z.string().uuid().parse(req.params.requestId),op=s.b.warrantyCharges?.[id];if(!op||op.accountId===PLATFORM_BOOKING_ACCOUNT||op.ownerId!==s.uid)throw fail('warranty_charge_not_found',404);try{return res.json(this.publicOperation(await this.execute(op)));}catch(e:any){if(!e.status)return res.status(202).json({...this.publicOperation(op),status:'unknown'});throw e;}};
 authenticate=async(req:Request,res:Response)=>{const s=await this.scope(req,false);const id=z.string().uuid().parse(req.params.requestId),op=s.b.warrantyCharges?.[id];if(!op?.intentId||['cancelled','rejected'].includes(s.b.status)||cancellationBlocksPayment(s.b))throw fail('warranty_charge_not_found',404);const pi:any=await this.stripe.paymentIntents.retrieve(op.intentId,stripeBookingOptions(op.accountId));await this.applyIntent(pi,op.accountId);if(!['requires_action','requires_confirmation'].includes(pi.status))throw fail('payment_confirmation_pending');return res.json({clientSecret:pi.client_secret,connectedAccountId:op.accountId===PLATFORM_BOOKING_ACCOUNT?null:op.accountId,paymentId:pi.id,mode:'payment',stripeMode:op.mode});};
 private publicOperation(op:any){return{id:op.id,amountMinor:op.amountMinor,reason:op.reason,status:op.status,intentId:op.intentId||null};}
}
