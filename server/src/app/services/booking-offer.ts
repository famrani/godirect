import {createHmac,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {bookingFee,bookingFeeStripeMode} from './booking-fee-policy.js';
import {bookingIndexPaths} from './asset-paths.service.js';
import {blocked} from './calendar-rates.js';
import {advanceReservation,initialWorkflow} from './reservation-workflow.js';
import {cancellationBlocksPayment} from './cancellation.service.js';

const fail=(code:string,status=409)=>Object.assign(Error(code),{status});
export const offerDraft=z.object({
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
  const discountMinor=draft.discountMinor??0;
  const rentalMinor=draft.rentalMinor-discountMinor;
  if(rentalMinor<100)throw fail('booking_offer_price_invalid',400);
  const feeMinor=Math.round(bookingFee(rentalMinor/100)*100);
  if(isLiveBookingOfferTest(t?.assetId)&&rentalMinor+feeMinor>liveTestMaxMinor)throw fail('booking_offer_live_limit',400);
  if(!offerEnabled(t?.assetId,rentalMinor+feeMinor))throw fail('booking_offer_not_enabled',503);
  const a=root.assets?.[t.type]?.[t.assetId];
  if(!ownerMayOffer(t,uid)||a?.ownerId!==uid||a.deletedAt)throw fail('booking_offer_forbidden',403);
  if(Date.parse(draft.startAt)<=now||Date.parse(draft.endAt)<=Date.parse(draft.startAt))throw fail('booking_offer_dates_invalid',400);
  const cautionMinor=draft.cautionMinor??Math.round(Number(a.paymentPolicy?.securityDeposit?.value||0)*100);
  if(!Number.isSafeInteger(cautionMinor)||cautionMinor<0||cautionMinor>100000000||String(a.pricing?.currency||'EUR').toUpperCase()!=='EUR')throw fail('booking_offer_price_invalid');
  return {...draft,rentalMinor,...(discountMinor?{originalRentalMinor:draft.rentalMinor,discountMinor}:{}),feeMinor,cautionMinor,
    currency:'EUR',expiresAt:Math.min(now+7*86400000,Date.parse(draft.startAt))};
}

export function acceptOffer(root:any,t:any,message:any,uid:string,email:string,id:string,now:number){
  const offer=message?.bookingOffer;
  const asset=root.assets?.[t.type]?.[t.assetId];
  if(t.customerId!==uid||!offer||message.deletedAt||message.senderId!==t.ownerId||!ownerMayOffer(t,t.ownerId)||
    asset?.ownerId!==t.ownerId||asset.deletedAt)throw fail('booking_offer_forbidden',403);
  if(offer.bookingId)return offer.bookingId as string;
  if(!offerEnabled(t.assetId,offer.rentalMinor+offer.feeMinor))throw fail('booking_offer_not_enabled',503);
  if(now>=offer.expiresAt||Date.parse(offer.startAt)<=now||blocked(asset,offer.startAt,offer.endAt))throw fail('booking_offer_unavailable');
  const existingId=t.kind==='reservation'?t.bookingId:t.linkedBookingId;
  root.bookings??={};root.bookings[t.type]??={};
  const rows=root.bookings[t.type][t.assetId]??={};
  const old=rows[existingId];
  if(existingId&&(!old||old.ownerId!==t.ownerId||old.customerId!==uid||old.status!=='pending'||
    old.paymentCheckoutStartedAt||old.workflow?.depositPaid||old.workflow?.warrantyProvided||
    old.acceptedOffer||cancellationBlocksPayment(old)))throw fail('booking_offer_existing_booking_locked');
  id=old?.id||id;
  if(Object.entries<any>(rows).some(([key,b])=>key!==id&&!['cancelled','rejected'].includes(b.status)&&
      Date.parse(b.startAt)<Date.parse(offer.endAt)&&Date.parse(b.endAt)>Date.parse(offer.startAt)))throw fail('booking_offer_unavailable');
  const rentalAmount=offer.rentalMinor/100,bookingDeposit=offer.feeMinor/100,securityDeposit=offer.cautionMinor/100;
  const b=advanceReservation({...old,id,assetId:t.assetId,assetType:t.type,ownerId:t.ownerId,customerId:uid,
    customerEmail:old?.customerEmail||email,customerName:old?.customerName||t.customerName||'',startAt:offer.startAt,endAt:offer.endAt,
    rental:old?.rental||{guests:t.prebooking?.guests||1},pricing:{rentalAmount,bookingDeposit,securityDeposit,currency:'EUR',...(offer.discountMinor?{offerDiscount:{originalRentalMinor:offer.originalRentalMinor,discountMinor:offer.discountMinor}}:{})},
    platformBookingFee:true,stripeMode:bookingFeeStripeMode(),paymentMode:'online',rentalAmount,bookingDeposit,securityDeposit,
    balanceAmount:rentalAmount,currency:'EUR',status:'pending',workflow:initialWorkflow('admin'),
    platformRental:null,acceptedOffer:{state:'unpaid'},createdAt:old?.createdAt||new Date(now).toISOString(),updatedAt:new Date(now).toISOString()});
  rows[id]=b;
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

export function offerHandoverReady(b:any,now:number):boolean{
  return b?.status==='confirmed'&&b.acceptedOffer?.state==='paid'&&!b.acceptedOffer.incident&&
    !cancellationBlocksPayment(b)&&now>=Date.parse(b.startAt)&&now<Date.parse(b.endAt)+86400000;
}
