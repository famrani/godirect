import {notificationName} from './notification-details.js';
import type Stripe from 'stripe';
import {createHmac,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {bookingFee,bookingFeeStripeMode} from './booking-fee-policy.js';
import {bookingIndexPaths} from './asset-paths.service.js';
import {blocked} from './calendar-rates.js';
import {advanceReservation,initialWorkflow} from './reservation-workflow.js';
import {cancellationBlocksPayment} from './cancellation.service.js';

const fail=(code:string,status=409)=>Object.assign(Error(code),{status});
const chargeMinor=z.number().int().min(0).max(100000000);
const method=z.enum(['online','cash','other']);
export const gdTerms=z.object({
  enabled:z.boolean(), card:z.boolean(), percent:z.number().int().min(0).max(100),
  rental:method,cleaning:method.or(z.literal('now')),extras:method.or(z.literal('now')),
  skipper:method.or(z.literal('now')),hostess:method.or(z.literal('now')),fuel:method.or(z.literal('now')),
  other:z.string().trim().max(120)
}).strict().refine(t=>!t.enabled||!Object.values(t).includes('other')||!!t.other,'Précisez le moyen de paiement');
export function gdSchedule(terms:any,lines:any,net:number,fee:number,caution:number){
 if(!terms?.enabled)return null;
 const t=gdTerms.parse(terms);
 const raw:Record<string,number>={rental:lines.rental??lines.base,cleaning:lines.cleaning??0,
   extras:lines.extras??0,skipper:lines.skipper??0,hostess:lines.hostess??0,fuel:lines.fuel??0};
 const gross=Object.values(raw).reduce((a,b)=>a+b,0);
 if(![...Object.values(raw),net,fee,caution,gross].every(x=>Number.isSafeInteger(x)&&x>=0)||net<100||net>gross||gross>100000000)
   throw fail('invalid_payment_schedule',400);
 let sum=0,allocated=0,upfront=0,online=0,external=0;
 const items=[];
 for(const [key,value] of Object.entries(raw)){
   if(!value)continue;
   sum+=value;
   // Cumulative allocation keeps the discount exact down to the last cent.
   const target=Math.round(sum/gross*net),amount=target-allocated;
   allocated=target;
   const how=(t as any)[key];
   const now=key==='rental'?Math.round(amount*t.percent/100):how==='now'?amount:0;
   const due=amount-now;
   upfront+=now;
   if(how==='online')online+=due;else external+=due;
   items.push({key,now,due,method:how});
 }
 if(upfront<=0||online+external<=0||online+external+upfront!==net||upfront+fee<50||(online>0&&online<50))
   throw fail('invalid_payment_schedule',400);
 return {terms:t,items,upfront,online,external,atBooking:upfront+fee,onsite:online+external,manualCaution:t.card?0:caution};
}
export function gdQuote(a:any,q:any){
 if(!a.paymentPolicy?.terms?.enabled)return null;
 const minor=(v:number)=>Math.round(v*100);
 return gdSchedule(a.paymentPolicy.terms,Object.fromEntries(Object.entries(q.breakdown).map(([k,v])=>[k,minor(Number(v))])),
  minor(q.rentalAmount),minor(bookingFee(q.rentalAmount)),minor(q.securityDeposit));
}
export function gdBooking(plan:any){
 return plan?{plan,paymentMode:'online',acceptedOffer:{state:'unpaid'},balanceAmount:plan.online/100,
  ...(plan.terms.card?{}:{securityDeposit:0})}:{};
}

function gdCheckOfferGuests(asset:any,type:string,n:unknown){
  if(!['boat','property'].includes(type))return;
  const limit=[asset.properties?.guests,asset.properties?.capacity,asset.capacity].map(Number)
    .find(v=>Number.isInteger(v)&&v>0);
  if(typeof n!=='number'||!Number.isInteger(n)||n<1||n>Math.min(limit??1000,1000))
    throw fail('booking_offer_guests_invalid',400);
}
export const offerDraft=z.object({
  guests:z.number().int().min(1).max(1000).optional(),
  terms:gdTerms.optional(),
  breakdown:z.object({base:chargeMinor,skipper:chargeMinor.optional(),fuel:chargeMinor.optional(),
    hostess:chargeMinor.optional(),cleaning:chargeMinor.optional(),extras:chargeMinor.optional()}).strict().optional(),
  startAt:z.string().datetime(),endAt:z.string().datetime(),
  rentalMinor:z.number().int().min(100).max(100000000),discountMinor:z.number().int().min(0).max(100000000).optional(),cautionMinor:z.number().int().min(0).max(100000000).optional(),note:z.string().trim().max(2000).default(''),
});
const liveTestMaxMinor=500;
export function isLiveBookingOfferTest(assetId: unknown):boolean {
  const configured=process.env.STRIPE_BOOKING_OFFER_LIVE_ASSET_ID;
  return !!configured&&/^[-a-zA-Z0-9_]{1,128}$/.test(configured)&&assetId===configured&&process.env.STRIPE_OWNER_MODE==='live'&&
    String(process.env.STRIPE_SECRET_KEY||'').startsWith('sk_live_')&&
    String(process.env.STRIPE_PUBLISHABLE_KEY||'').startsWith('pk_live_');
}
export function offerEnabled(assetId: unknown,totalMinor: number){
  if(process.env.STRIPE_BOOKING_OFFER_PILOT!=='true'||!process.env.STRIPE_PLATFORM_BOOKING_WEBHOOK_SECRET)return false;
  if(process.env.STRIPE_OWNER_MODE==='test'&&bookingFeeStripeMode()==='test')return true;
  return isLiveBookingOfferTest(assetId)&&Number.isSafeInteger(totalMinor)&&totalMinor>=100&&totalMinor<=liveTestMaxMinor;
}
export function ownerMayOffer(t:any,uid:string){
  return t?.ownerId===uid&&t.audience==='rental'&&!!t.customerId&&t.customerId!==uid&&
    !['guest','external'].includes(t.customerId)&&['asset','reservation'].includes(t.kind)&&
    ['boat','property','car','parking'].includes(t.type)&&(t.kind==='reservation'||t.recipientId===uid);
}
export function makeOffer(root:any,t:any,uid:string,draft:z.infer<typeof offerDraft>,now:number){
  if(draft.breakdown&&Object.values(draft.breakdown).reduce((sum,value)=>sum+(value??0),0)!==draft.rentalMinor)
    throw fail('booking_offer_price_invalid',400);
  const discountMinor=draft.discountMinor??0;
  const rentalMinor=draft.rentalMinor-discountMinor;
  if(rentalMinor<100)throw fail('booking_offer_price_invalid',400);
  const feeMinor=Math.round(bookingFee(rentalMinor/100)*100);
  if(isLiveBookingOfferTest(t?.assetId)&&rentalMinor+feeMinor>liveTestMaxMinor)throw fail('booking_offer_live_limit',400);
  if(!offerEnabled(t?.assetId,rentalMinor+feeMinor))throw fail('booking_offer_not_enabled',503);
  const a=root.assets?.[t.type]?.[t.assetId];
  if(!ownerMayOffer(t,uid)||a?.ownerId!==uid||a.deletedAt)throw fail('booking_offer_forbidden',403);
  
  const linkedId=t.kind==='reservation'?t.bookingId:t.linkedBookingId;
  if(linkedId||t.kind==='reservation'){
    const current=root.bookings?.[t.type]?.[t.assetId]?.[linkedId];
    const state=current&&advanceReservation(current);
    if(!current||current.ownerId!==uid||current.customerId!==t.customerId||
       current.status!=='pending'||state.status!=='pending'||current.workflow?.depositPaid||
       current.workflow?.balancePaid||current.paymentCheckoutStartedAt||
       [current.paymentStatus,state.paymentStatus].some(s=>['deposit_paid','paid','partially_paid','authorized'].includes(s)))
      throw fail('booking_offer_existing_booking_locked');
  }
  if(draft.breakdown&&draft.breakdown.base<100)throw fail('booking_offer_price_invalid',400);
  gdCheckOfferGuests(a,t.type,draft.guests);
  if(Date.parse(draft.startAt)<=now||Date.parse(draft.endAt)<=Date.parse(draft.startAt))throw fail('booking_offer_dates_invalid',400);
  const cautionMinor=draft.cautionMinor??Math.round(Number(a.paymentPolicy?.securityDeposit?.value||0)*100);
  if(!Number.isSafeInteger(cautionMinor)||cautionMinor<0||cautionMinor>100000000||String(a.pricing?.currency||'EUR').toUpperCase()!=='EUR')throw fail('booking_offer_price_invalid');
  const plan=gdSchedule(draft.terms??a.paymentPolicy?.terms,draft.breakdown??{base:draft.rentalMinor},rentalMinor,feeMinor,cautionMinor);
  return {...draft,...(plan?{plan}:{}),rentalMinor,...(discountMinor?{originalRentalMinor:draft.rentalMinor,discountMinor}:{}),feeMinor,cautionMinor,
    currency:'EUR',...(process.env.GODIRECT_CANCELLATION_10_DAY_POLICY==='true'&&t.kind==='asset'&&!t.linkedBookingId?{cancellationPolicyVersion:1}:{}),fullRefundNoticeHours:a.paymentPolicy?.fullRefundNoticeHours??0,expiresAt:Math.min(now+7*86400000,Date.parse(draft.startAt))};
}

export function acceptOffer(root:any,t:any,message:any,uid:string,email:string,id:string,now:number){
  const offer=message?.bookingOffer;
  const asset=root.assets?.[t.type]?.[t.assetId];
  if(t.customerId!==uid||!offer||message.deletedAt||message.senderId!==t.ownerId||!ownerMayOffer(t,t.ownerId)||
    asset?.ownerId!==t.ownerId||asset.deletedAt)throw fail('booking_offer_forbidden',403);
  if(offer.withdrawnAt)throw fail('booking_offer_withdrawn');
  if(offer.bookingId)return offer.bookingId as string;
  if(asset.gd9aLock?.until>Date.now())throw fail('booking_offer_unavailable');
  if(offer.guests!==undefined)gdCheckOfferGuests(asset,t.type,offer.guests);
  if(!offerEnabled(t.assetId,offer.rentalMinor+offer.feeMinor))throw fail('booking_offer_not_enabled',503);
  if(now>=offer.expiresAt||Date.parse(offer.startAt)<=now||blocked(asset,offer.startAt,offer.endAt))throw fail('booking_offer_unavailable');
  const existingId=t.kind==='reservation'?t.bookingId:t.linkedBookingId;
  root.bookings??={};root.bookings[t.type]??={};
  const rows=root.bookings[t.type][t.assetId]??={};
  const old=rows[existingId];
  if(existingId&&(!old||old.ownerId!==t.ownerId||old.customerId!==uid||old.status!=='pending'||
    old.paymentCheckoutStartedAt||old.workflow?.depositPaid||old.workflow?.warrantyProvided||
    (old.acceptedOffer&&!(old.plan&&old.acceptedOffer.state==='unpaid'&&!old.planFromOffer))||cancellationBlocksPayment(old)))throw fail('booking_offer_existing_booking_locked');
  id=old?.id||id;
  if(Object.entries<any>(rows).some(([key,b])=>key!==id&&!['cancelled','rejected'].includes(b.status)&&
      Date.parse(b.startAt)<Date.parse(offer.endAt)&&Date.parse(b.endAt)>Date.parse(offer.startAt)))throw fail('booking_offer_unavailable');
  const rentalAmount=offer.rentalMinor/100,bookingDeposit=offer.feeMinor/100,securityDeposit=offer.cautionMinor/100;
  const b=advanceReservation({...old,id,assetId:t.assetId,assetType:t.type,ownerId:t.ownerId,customerId:uid,
    customerEmail:old?.customerEmail||email,customerName:old?.customerName?.trim()||notificationName(root.backendusers?.[uid])||t.customerName||'',startAt:offer.startAt,endAt:offer.endAt,
    rental:offer.guests===undefined?(old?.rental||{guests:t.prebooking?.guests||1}):{...old?.rental,guests:offer.guests},pricing:{rentalAmount,bookingDeposit,securityDeposit:offer.plan&&!offer.plan.terms.card?0:securityDeposit,currency:'EUR',...(offer.breakdown?{offerLinesMinor:offer.breakdown}:{}),...(offer.discountMinor?{offerDiscount:{originalRentalMinor:offer.originalRentalMinor,discountMinor:offer.discountMinor}}:{})},
    platformBookingFee:true,stripeMode:bookingFeeStripeMode(),paymentMode:'online',rentalAmount,bookingDeposit,securityDeposit,
    balanceAmount:rentalAmount,currency:'EUR',status:'pending',workflow:initialWorkflow('admin'),
    platformRental:null,acceptedOffer:{state:'unpaid'},plan:null,planFromOffer:true,...gdBooking(offer.plan),createdAt:old?.createdAt||new Date(now).toISOString(),updatedAt:new Date(now).toISOString()});
  rows[id]={...b,...(!old&&offer.cancellationPolicyVersion===1?{cancellationPolicyVersion:1}:{}),fullRefundNoticeHours:old?.fullRefundNoticeHours??offer.fullRefundNoticeHours??0};
  for(const [path,value] of Object.entries(bookingIndexPaths(b,`bookings/${t.type}/${t.assetId}/${id}`))){
    const parts=path.split('/'),key=parts.pop()!;
    parts.reduce((node,part)=>node[part]??={},root)[key]=value;
  }
  offer.bookingId=id;
  t.linkedBookingId=id;
  return id;
}

export function handoverCode(b:any):string{
  const secret=process.env.STRIPE_PLATFORM_BOOKING_WEBHOOK_SECRET;
  if(!secret)throw fail('booking_offer_not_enabled',503);
  const hash=createHmac('sha256',secret).update(JSON.stringify([b.assetType,b.assetId,b.id,b.customerId,b.startAt,b.acceptedOffer.paidIntentId])).digest();
  return String(hash.readUInt32BE(0)%1000000).padStart(6,'0');
}
export function handoverMismatch(b:any,code:string):boolean{
  return !/^\d{6}$/.test(code)||!timingSafeEqual(Buffer.from(code),Buffer.from(handoverCode(b)));
}
export function offerHandoverCodeAvailable(b:any,now:number):boolean{
  const offer=b?.acceptedOffer;
  return !!offer?.paidIntentId&&offer.state==='paid'&&!offer.incident&&!offer.handoverAt&&
    ['pending','confirmed'].includes(b.status)&&!cancellationBlocksPayment(b)&&now<Date.parse(b.endAt)+86400000;
}

export function offerFastTrackEnabled(b:any):boolean{
  if(process.env.STRIPE_BOOKING_OFFER_FAST_TRACK!=='true'||process.env.STRIPE_BOOKING_OFFER_PILOT!=='true'||!b?.acceptedOffer)return false;
  const totalMinor=Math.round((Number(b.rentalAmount)+Number(b.bookingDeposit))*100);
  if(!offerEnabled(b.assetId,totalMinor))return false;
  return b.stripeMode==='test'&&process.env.STRIPE_OWNER_MODE==='test'&&String(process.env.STRIPE_SECRET_KEY||'').startsWith('sk_test_')||
    b.stripeMode==='live'&&isLiveBookingOfferTest(b.assetId);
}

export function offerHandoverReady(b:any,now:number):boolean{
  return b?.status==='confirmed'&&b.acceptedOffer?.state==='paid'&&!b.acceptedOffer.incident&&
    !cancellationBlocksPayment(b)&&(offerFastTrackEnabled(b)||now>=Date.parse(b.startAt))&&now<Date.parse(b.endAt)+86400000;
}

export function confirmOfferHandover(b:any,ownerId:string,code:string,now:number):{outcome:string; booking?:any}{
  const offer=b?.acceptedOffer;
  if(b?.ownerId!==ownerId||!offerHandoverReady(b,now)||!offer.paidIntentId||offer.handoverAt)
    return {outcome:'booking_handover_unavailable'};
  const previous=offer.handoverAttempts||{since:now,count:0};
  const attempts=now-previous.since>=15*60000?{since:now,count:0}:previous;
  if(attempts.count>=5)return {outcome:'booking_handover_rate_limited'};
  if(handoverMismatch(b,code))return {outcome:'booking_handover_code_invalid',
    booking:{...b,acceptedOffer:{...offer,handoverAttempts:{...attempts,count:attempts.count+1}}}};
  return {outcome:'ok',booking:{...b,acceptedOffer:{...offer,handoverAt:now}}};
}

export function offerSettlementAmounts(intent: Stripe.PaymentIntent,plan?:any){
  const charge=intent.latest_charge;
  if(!charge||typeof charge==='string')return null;
  const balance=charge.balance_transaction;
  if(!balance||typeof balance==='string'||balance.currency!==intent.currency||
    balance.amount!==intent.amount_received||!Number.isSafeInteger(balance.fee)||balance.fee<0)return null;
  return {stripeFeeMinor:balance.fee,ownerTransferMinor:Math.max(0,(plan?plan.upfront:Math.round(intent.amount_received*95/100))-balance.fee)};
}
