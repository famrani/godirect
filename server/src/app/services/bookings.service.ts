import {gdSidebarTotals} from './gd-sidebar-totals.js';
import {gdActiveTypes} from './asset-paths.service.js';
import {validBookingName,validBookingPhone,validBookingPlate,validBookingEmail} from './booking-fields.js';
import {gdQuote,gdBooking,offerEnabled as splitEnabled} from './booking-offer.js';
import {notificationName} from './notification-details.js';
import type Stripe from 'stripe';
import {randomUUID} from 'node:crypto';
import {handoverCode,offerHandoverCodeAvailable,confirmOfferHandover,offerFastTrackEnabled,offerSettlementAmounts} from './booking-offer.js';
import {gdOwnerFinance} from './gd-owner-finance.js';
import {bookingFee,bookingFeeStripeMode} from './booking-fee-policy.js';
import {legacySearchInterval} from './asset-search.service.js';
import {gdCautionTestEnabled,stripeTestNamespace} from './owner-stripe-mode.js';
import {platformRentalPilot} from './platform-rental-payment.js';
import {renterReviewCards,ratingSummary,stayReviewState} from './workspace-feedback.js';
import {billableDailyPeriods,blocked,periodTotal} from './calendar-rates.js';
import {queueMobileAlert} from './mobile-alerts.js';
import {customerScopeFilter,matchesSite,siteOrigin} from './portal-sites.js';
import {portalFor} from './portal-policy.js';
import {linkPrebooking,recordBookingAcceptance} from './message-prebooking.js';
import {queueNotification,queueBookingChange} from './email-notifications.js';
import {hasAssetPermission,assetPermission,conciergeBookingView} from './asset-delegation.js';
import {listingPublicationIssue} from './listing-billing.service.js';
import { CancellationService, cancellationLocked, cancellationBlocksPayment, refundRequestAllowed, customerRefundDeadline, customerFullRefundAllowed, renterRefundPercent } from './cancellation.service.js';
import { updateExisting } from './existing-transaction.js';
import { reservationView, bookingPayments } from './reservation-compatibility.js';
import { initialWorkflow, advanceReservation } from './reservation-workflow.js';
import { findAsset, bookingIndexPaths } from './asset-paths.service.js';
import { Request, Response } from 'express';
import { z } from 'zod';
import { FirebaseService } from './firebase.service.js';
import { UtilsService } from './utils.service.js';

const genericSchema = z.object({ assetId:z.string().min(1), customerId:z.string().min(1), startAt:z.string().min(1), endAt:z.string().min(1), rentalAmount:z.number().nonnegative(), bookingDeposit:z.number().nonnegative().default(0), securityDeposit:z.number().nonnegative().default(0), currency:z.string().default('eur') });
const carSchema = z.object({
 paymentMode:z.enum(['online','cash']).default('online'),
 prebookingThreadId:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  assetId: z.string().min(1), customerId: z.string().min(1), startAt: z.string().min(1), endAt: z.string().min(1),
  customerName:z.string().trim().refine(validBookingName), customerEmail:z.string().trim().refine(validBookingEmail), customerPhone:z.string().trim().refine(validBookingPhone).optional().default(''),
  pickupLocation: z.string().trim().min(1).max(200), returnLocation: z.string().trim().min(1).max(200), driverAge: z.number().int().min(18).max(100),
  licenseCountry: z.string().trim().regex(/^[a-z]{2,3}$/i), additionalDriver: z.boolean().default(false), childSeat: z.boolean().default(false), comments:z.string().max(2000).optional().default('')
});


const resourceSchema = z.object({
 paymentMode:z.enum(['online','cash']).default('online'),
 prebookingThreadId:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  assetId:z.string().min(1), customerId:z.string().min(1), startAt:z.string().min(1), endAt:z.string().min(1),
  customerName:z.string().trim().refine(validBookingName), customerEmail:z.string().trim().refine(validBookingEmail), customerPhone:z.string().trim().refine(validBookingPhone).optional().default(''),
  guests:z.number().int().min(1).optional().default(1), vehiclePlate:z.string().trim().refine(validBookingPlate).optional().default(''), comments:z.string().max(2000).optional().default('')
});

// A quote is available before the renter has supplied personal details.
const resourceQuoteSchema=resourceSchema.pick({assetId:true,startAt:true,endAt:true,guests:true,paymentMode:true});

function validBookingDates(startAt:string,endAt:string):boolean {
  // Require an ISO date/time with explicit timezone, avoiding server-local timezone ambiguity.
  const iso=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
  if(!iso.test(startAt)||!iso.test(endAt)) return false;
  for(const stamp of [startAt,endAt]){
    const day=new Date(stamp.slice(0,10)+'T00:00:00Z');
    if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==stamp.slice(0,10)||Number(stamp.slice(11,13))>23)return false;
  }
  const start=Date.parse(startAt),end=Date.parse(endAt);
  return Number.isFinite(start)&&Number.isFinite(end)&&start>Date.now()&&end>start;
}

export class BookingsService {
  constructor(private readonly firebase: FirebaseService, private readonly utils = new UtilsService(), private readonly cancellations?:CancellationService, private readonly stripe?:Stripe) {}

  private async bookingUser(req:Request,res:Response){
    const user=await this.authenticatedCustomer(req,res);
    if(!user)return null;
    if(!user.uid||user.anonymous){res.status(401).json({error:'authentication_required'});return null;}
    if(!user.email){res.status(403).json({error:'email_required'});return null;}
    return user;
  }
  private async creationIdentity(req:Request,res:Response,asset:any,p:any,user:{uid:string;email:string;admin:boolean}):Promise<any> {
    const admin=String(req.query.admin||'')==='1';
    if(admin&&!await hasAssetPermission(this.firebase,user.uid,asset.assetType,asset.id||p.assetId,'bookings',user)){res.status(403).json({error:'owner_required'});return null;}
    if(!admin&&!user.email){res.status(403).json({error:'email_required'});return null;}
    let customerId=user.uid;
    if(admin){try{customerId=(await this.firebase.auth.getUserByEmail(p.customerEmail)).uid;}catch(e:any){if(e.code!=='auth/user-not-found')throw e;customerId='guest';}}
    return {customerId,customerEmail:admin?p.customerEmail:user.email,
      actorUid:admin?user.uid:null,actorClaims:admin?{uid:user.uid,admin:user.admin===true}:null,workflow:initialWorkflow(admin?'admin':'customer')};
  }
  private async bookingSite(req:Request,res:Response,asset:any,id:string):Promise<boolean>{
    const host=String(req.headers.host||''),portal=portalFor(host),type=String(asset.assetType);
    if(['godirect.fr','test-platform.godirect.fr'].includes(host.toLowerCase().split(':')[0]))return true;
    if(portal==='local'&&['localhost','127.0.0.1','alegriaboat.eu','www.alegriaboat.eu'].includes(host.toLowerCase().replace(/:\d+$/,'')))return true;
    if(portal==='asset'&&await matchesSite(this.firebase,host,type,id))return true;
    if(portal!=='asset'&&String(req.query.admin||'')==='1'){
      const token=/^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];
      if(token){try{const u=await this.firebase.auth.verifyIdToken(token);if(await hasAssetPermission(this.firebase,u.uid,type,id,'bookings',u))return true;}catch{}}
    }
    res.status(409).json({error:'booking_site_required',siteUrl:siteOrigin(asset,id)});return false;
  }
  // R17 canonical layout: bookings/{assetType}/{assetId}/{bookingId}.
  private bookingPath(type:string, assetId:string, id?:string):string {
    if (!['boat','car','parking','property','pool'].includes(type) || !/^[a-zA-Z0-9_-]+$/.test(assetId)) throw new Error('invalid_asset_scope');
    return ['bookings',type,assetId,id].filter(Boolean).join('/');
  }
  private async scopedBookings(assetId:string):Promise<any[]> {
    if(typeof assetId !== 'string' || !assetId) return [];
    const asset=await findAsset(this.firebase,assetId);
    if(!asset) return [];
    const path=this.bookingPath(String(asset.assetType),assetId);
    const snap=await this.firebase.db.ref(path).once('value');
    return Object.values(snap.val()||{});
  }
  private async bookingsForIndex(index:string,id:string):Promise<any[]> {
    const tree=(await this.firebase.db.ref(`${index}/${id}`).once('value')).val()||{};
    const pointers:string[]=[];
    const walk=(node:any)=>{if(typeof node==='string'){if(/^bookings\/(boat|car|parking|property|pool)\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(node))pointers.push(node);return;} if(node&&typeof node==='object')Object.values(node).forEach(walk);};
    walk(tree);
    const results=await Promise.all([...new Set(pointers)].map(async path=>(await this.firebase.db.ref(path).once('value')).val()));
    return results.filter(Boolean);
  }
  private async overlaps(assetId:string, startAt:string, endAt:string) {
    const existing = await this.scopedBookings(assetId);
    const start = new Date(startAt).getTime(), end = new Date(endAt).getTime();
    return existing.some((b:any) => !['cancelled','rejected'].includes(String(b.status||'').toLowerCase()) && new Date(b.startAt).getTime() < end && new Date(b.endAt).getTime() > start);
  }

  private async saveNewBooking(booking:any,actorUid?:string,actorClaims?:any,prebookingThreadId?:string):Promise<boolean>{
    const path=this.bookingPath(booking.assetType,booking.assetId,booking.id);
    const result=await (this.firebase.gd9Root?.('bookings.service.ts:125')??this.firebase.db.ref()).transaction((root:any)=>{
      if(root===null)return null;if(root.assets?.[booking.assetType]?.[booking.assetId]?.ownerId!==booking.ownerId||root.assets[booking.assetType][booking.assetId].deletedAt)return;if(actorUid&&!assetPermission(root,actorUid,booking.assetType,booking.assetId,'bookings',actorClaims))return;root.bookings??={};root.bookings[booking.assetType]??={};const rows=root.bookings[booking.assetType][booking.assetId]||{};
      const liveAsset=root.assets[booking.assetType][booking.assetId];if(liveAsset.gd9aLock?.until>Date.now())return;if(blocked(liveAsset,booking.startAt,booking.endAt))return;
      const check=booking.assetType==='car'?this.carPrice(liveAsset,booking.startAt,booking.endAt,booking.extras?.additionalDriver,booking.extras?.childSeat):this.resourcePrice(liveAsset,booking.startAt,booking.endAt,booking.assetType);
      if(booking.paymentMode==='cash'&&liveAsset.properties?.acceptCash!==true)return;
      if(booking.pricing?.breakdown&&Object.entries(check.breakdown).some(([key,value])=>booking.pricing.breakdown[key]!==value))return;
      const plan=gdQuote(liveAsset,check);
      if(JSON.stringify(plan)!==JSON.stringify(booking.plan??null))return;
      if(check.rentalAmount!==booking.rentalAmount||(booking.platformBookingFee?bookingFee(check.rentalAmount):booking.paymentMode==='cash'||booking.platformRental?0:check.bookingDeposit)!==booking.bookingDeposit||(plan&&!plan.terms.card?0:check.securityDeposit)!==booking.securityDeposit)return;
      if(Object.values(rows).some((b:any)=>!['cancelled','rejected'].includes(b.status)&&Date.parse(b.startAt)<Date.parse(booking.endAt)&&Date.parse(b.endAt)>Date.parse(booking.startAt)))return;
      const assetName = typeof liveAsset.name === 'string' ? liveAsset.name.trim() : '';
      booking.fullRefundNoticeHours=liveAsset.paymentPolicy?.fullRefundNoticeHours??0;
      linkPrebooking(root,booking,prebookingThreadId);root.bookings[booking.assetType][booking.assetId]={...rows,[booking.id]:assetName ? {...booking, assetName} : booking};if(actorUid){root.managementAudit??={};root.managementAudit['create_'+booking.id]={action:'booking.create',actorId:actorUid,ownerId:booking.ownerId,assetType:booking.assetType,assetId:booking.assetId,bookingId:booking.id,at:booking.createdAt};}if(!actorUid)queueMobileAlert(root,{kind:'booking',type:booking.assetType,assetId:booking.assetId,ownerId:booking.ownerId,reference:booking.id});queueNotification(root,{key:booking.id,kind:'booking.created',...(actorUid?{actorId:actorUid}:{}),type:booking.assetType,assetId:booking.assetId,ownerId:booking.ownerId,bookingId:booking.id,customerId:booking.customerId});return root;
    },undefined,false);
    if(!result.committed)return false;
    await this.firebase.db.ref().update(bookingIndexPaths(booking,path));
    return true;
  }
  private validatePrice(pricing:any):any {
    if(![pricing.rentalAmount,pricing.bookingDeposit,pricing.securityDeposit].every(v=>Number.isFinite(v)&&v>=0)||pricing.rentalAmount<=0||pricing.bookingDeposit>pricing.rentalAmount)throw Object.assign(new Error('invalid_asset_payment_policy'),{status:409});
    return pricing;
  }
  private priceLines(asset:any,type:string,base:number,options=0) {
    const fees=asset.pricing?.fees;
    const money=(value:number)=>Math.round(value*100)/100;
    const fee=(key:string)=>money(Number(fees?.[key]??0));
    const breakdown={rental:money(base),cleaning: type==='pool'?0:fee('cleaning'),
      extras:money(options+(type==='pool'?0:fee('extras'))),
      ...(type==='boat'?{skipper:fee('skipper'),hostess:fee('hostess'),fuel:fee('fuel')}:{})};
    const values=Object.values(breakdown);
    if(values.some(value=>!Number.isFinite(value)||value<0))
      throw Object.assign(new Error('invalid_asset_payment_policy'),{status:409});
    return {breakdown,rentalAmount:money(values.reduce((sum,value)=>sum+value,0))};
  }
  private carPrice(asset:any, startAt:string, endAt:string, additionalDriver=false, childSeat=false) {
    const start = new Date(startAt), end = new Date(endAt);
    const ms = end.getTime() - start.getTime();
    if (!Number.isFinite(ms) || ms <= 0) throw new Error('invalid_booking_dates');
    const quantity = billableDailyPeriods(ms);
    const basePrice = Number(asset?.pricing?.basePrice || 0);
    const cfg = asset?.bookingConfig || {};
    const additionalDriverAmount = additionalDriver ? Number(cfg?.extras?.additionalDriver?.pricePerDay || 0) * quantity : 0;
    const childSeatAmount = childSeat ? Number(cfg?.extras?.childSeat?.pricePerBooking || 0) : 0;
    const extras = additionalDriverAmount + childSeatAmount;
    const baseAmount = periodTotal(asset,startAt,quantity,false);
    const {breakdown,rentalAmount} = this.priceLines(asset,'car',baseAmount,extras);
    const dep = asset?.paymentPolicy?.bookingDeposit || {type:'fixed',value:0};
    const bookingDeposit = dep.type === 'percentage' ? Math.round(rentalAmount * Number(dep.value||0))/100 : Number(dep.value||0);
    return { quantity, pricingUnit: asset?.pricing?.pricingUnit || 'day', basePrice, baseAmount, additionalDriverAmount, childSeatAmount, extrasAmount:breakdown.extras, breakdown, rentalAmount, bookingDeposit, securityDeposit:Number(asset?.paymentPolicy?.securityDeposit?.value||0), currency:String(asset?.pricing?.currency||'EUR').toUpperCase() };
  }

  carQuote = async (req:Request,res:Response) => {
    const p = carSchema.omit({customerId:true,customerName:true,customerEmail:true,customerPhone:true,comments:true}).parse(req.body);
    if(!validBookingDates(p.startAt,p.endAt))return res.status(400).json({error:'invalid_booking_dates'});
    const asset=await findAsset(this.firebase,p.assetId,'car'); if(!asset) return res.status(404).json({error:'asset_not_found'}); if(String(asset.assetType)!=='car') return res.status(400).json({error:'asset_is_not_car'});
    if(!await this.bookingSite(req,res,asset,p.assetId))return;
    const publicationIssue=await listingPublicationIssue(this.firebase,String(asset.assetType),String(p.assetId),asset);if(publicationIssue)return res.status(409).json({error:publicationIssue});
    if(blocked(asset,p.startAt,p.endAt)||await this.overlaps(p.assetId,p.startAt,p.endAt)) return res.status(409).json({error:'asset_unavailable'});
    if(p.paymentMode==='cash'&&asset.properties?.acceptCash!==true)return res.status(409).json({error:'cash_not_available'});
    const quote=this.carPrice(asset,p.startAt,p.endAt,p.additionalDriver,p.childSeat);
    return res.json({...quote,plan:gdQuote(asset,quote),fullRefundNoticeHours:asset.paymentPolicy?.fullRefundNoticeHours??0,platformBookingFee:true,bookingDeposit:bookingFee(quote.rentalAmount)});
  };

  createCar = async (req:Request,res:Response) => {
    if(!gdActiveTypes.includes('car'))return res.status(409).json({error:'inactive_asset_type'});
    const user=await this.bookingUser(req,res);if(!user)return;
    const parsed=carSchema.safeParse(req.body);
    if(!parsed.success)return res.status(400).json({error:'invalid_booking_fields',fields:parsed.error.issues.map(i=>i.path[0])});
    const p=parsed.data; const asset=await findAsset(this.firebase,p.assetId,'car');
    if(!asset||asset.assetType!=='car')return res.status(404).json({error:'asset_not_found'});
    if(!await this.bookingSite(req,res,asset,p.assetId))return;
    const publicationIssue=await listingPublicationIssue(this.firebase,String(asset.assetType),String(p.assetId),asset);if(publicationIssue)return res.status(409).json({error:publicationIssue});
    const identity=await this.creationIdentity(req,res,asset,p,user);if(!identity)return;
    const {customerId,customerEmail}=identity;
    if(!validBookingDates(p.startAt,p.endAt))return res.status(400).json({error:'invalid_booking_dates'});
    if(blocked(asset,p.startAt,p.endAt)||await this.overlaps(p.assetId,p.startAt,p.endAt)) return res.status(409).json({error:'asset_unavailable'});
    if(p.paymentMode==='cash'&&asset.properties?.acceptCash!==true)return res.status(409).json({error:'cash_not_available'});
    const price=this.carPrice(asset,p.startAt,p.endAt,p.additionalDriver,p.childSeat);
    const pricing=this.validatePrice({...price,bookingDeposit:bookingFee(price.rentalAmount)});
    const ref=this.firebase.db.ref(this.bookingPath('car',p.assetId)).push(), id=String(ref.key);
    const booking:any={id,platformBookingFee:true,stripeMode:bookingFeeStripeMode(),paymentMode:p.paymentMode,assetId:p.assetId,assetType:'car',ownerId:String(asset.ownerId),customerId,startAt:p.startAt,endAt:p.endAt,customerName:p.customerName,customerEmail,customerPhone:p.customerPhone,rental:{pickupLocation:p.pickupLocation,returnLocation:p.returnLocation,driverAge:p.driverAge,licenseCountry:p.licenseCountry},extras:{additionalDriver:p.additionalDriver,childSeat:p.childSeat},comments:p.comments,pricing,rentalAmount:pricing.rentalAmount,bookingDeposit:pricing.bookingDeposit,securityDeposit:pricing.securityDeposit,currency:pricing.currency,balanceAmount:pricing.rentalAmount,status:'pending',paymentStatus:'unpaid',createdAt:this.utils.nowIso()};
    const plan=gdQuote(asset,price);
    if(plan){
      if(!splitEnabled(booking.assetId,Math.round((booking.rentalAmount+booking.bookingDeposit)*100)))return res.status(409).json({error:'booking_offer_not_enabled'});
      Object.assign(booking,gdBooking(plan));
      booking.pricing.securityDeposit=booking.securityDeposit;
    }else this.initiatePlatformRental(booking);
    const {actorUid,actorClaims,...customerIdentity}=identity;Object.assign(booking,advanceReservation({...booking,...customerIdentity}));
    
    if(!await this.saveNewBooking(booking,identity.actorUid,identity.actorClaims,p.prebookingThreadId))return res.status(409).json({error:'asset_unavailable'});
    return res.status(201).json(booking);
  };


  private initiatePlatformRental(booking:any) {
    if (!['car','property','boat'].includes(booking.assetType) || booking.paymentMode !== 'online' ||
        booking.rentalAmount <= 0 || !platformRentalPilot(booking.startAt,booking.endAt,true)) return;
    booking.platformRental = {mode:'test',namespace:stripeTestNamespace(),state:'awaiting_authorization',handoverV1:true};
  }

  private resourcePrice(asset:any,startAt:string,endAt:string,type:'parking'|'property'|'pool'|'boat') {
    const start=new Date(startAt), end=new Date(endAt), ms=end.getTime()-start.getTime();
    if(!Number.isFinite(ms)||ms<=0) throw new Error('invalid_booking_dates');
    const unit=String(asset?.pricing?.pricingUnit||(type==='property'?'night':'day'));
    const quantity=unit==='day'?billableDailyPeriods(ms):Math.max(1,Math.ceil(ms/(unit==='hour'?3600000:86400000)));
    const basePrice=Number(asset?.pricing?.basePrice||0), baseAmount=periodTotal(asset,startAt,quantity,unit==='hour');
    const {breakdown,rentalAmount}=this.priceLines(asset,type,baseAmount);
    const dep=asset?.paymentPolicy?.bookingDeposit||{type:'fixed',value:0};
    const bookingDeposit=dep.type==='percentage'?Math.round(rentalAmount*Number(dep.value||0))/100:Number(dep.value||0);
    return {quantity,pricingUnit:asset?.pricing?.pricingUnit||(type==='property'?'night':'day'),basePrice,baseAmount,extrasAmount:breakdown.extras,breakdown,rentalAmount,bookingDeposit,securityDeposit:Number(asset?.paymentPolicy?.securityDeposit?.value||0),currency:String(asset?.pricing?.currency||'EUR').toUpperCase()};
  }

  resourceQuote = (type:'parking'|'property'|'pool'|'boat') => async (req:Request,res:Response) => {
    const p=resourceQuoteSchema.parse(req.body);
    if(!validBookingDates(p.startAt,p.endAt)) return res.status(400).json({error:'invalid_booking_dates'});
    const asset=await findAsset(this.firebase,p.assetId,type);
    if(!asset) return res.status(404).json({error:'asset_not_found'});
    if(!await this.bookingSite(req,res,asset,p.assetId))return;
    const publicationIssue=await listingPublicationIssue(this.firebase,String(asset.assetType),String(p.assetId),asset);if(publicationIssue)return res.status(409).json({error:publicationIssue});
    if(String(asset.assetType)!==type) return res.status(400).json({error:`asset_is_not_${type}`});
    const maxGuests=type==='parking'?null:propertyGuestCapacity(asset);
    if(maxGuests!==null&&p.guests>maxGuests)return res.status(400).json({error:'too_many_guests',maxGuests});
    if(blocked(asset,p.startAt,p.endAt)||await this.overlaps(p.assetId,p.startAt,p.endAt)) return res.status(409).json({error:'asset_unavailable'});
    if(p.paymentMode==='cash'&&asset.properties?.acceptCash!==true)return res.status(409).json({error:'cash_not_available'});
    const quote=this.resourcePrice(asset,p.startAt,p.endAt,type);return res.json({...quote,plan:gdQuote(asset,quote),fullRefundNoticeHours:asset.paymentPolicy?.fullRefundNoticeHours??0,platformBookingFee:true,bookingDeposit:bookingFee(quote.rentalAmount)});
  };

  createResource = (type:'parking'|'property'|'pool'|'boat') => async (req:Request,res:Response) => {
    if(!gdActiveTypes.includes(type))return res.status(409).json({error:'inactive_asset_type'});
    const user=await this.bookingUser(req,res);if(!user)return;
    const parsed=resourceSchema.safeParse(req.body);
    if(!parsed.success)return res.status(400).json({error:'invalid_booking_fields',fields:parsed.error.issues.map(i=>i.path[0])});
    const p=parsed.data;
    if(!validBookingDates(p.startAt,p.endAt)) return res.status(400).json({error:'invalid_booking_dates'});
    const asset=await findAsset(this.firebase,p.assetId,type);
    if(!asset) return res.status(404).json({error:'asset_not_found'});
    if(!await this.bookingSite(req,res,asset,p.assetId))return;
    const publicationIssue=await listingPublicationIssue(this.firebase,String(asset.assetType),String(p.assetId),asset);if(publicationIssue)return res.status(409).json({error:publicationIssue});
    if(String(asset.assetType)!==type) return res.status(400).json({error:`asset_is_not_${type}`});
    const maxGuests=type==='parking'?null:propertyGuestCapacity(asset);
    if(maxGuests!==null&&p.guests>maxGuests)return res.status(400).json({error:'too_many_guests',maxGuests});
    if(blocked(asset,p.startAt,p.endAt)||await this.overlaps(p.assetId,p.startAt,p.endAt)) return res.status(409).json({error:'asset_unavailable'});
    const identity=await this.creationIdentity(req,res,asset,p,user);if(!identity)return;
    if(p.paymentMode==='cash'&&asset.properties?.acceptCash!==true)return res.status(409).json({error:'cash_not_available'});
    const price=this.resourcePrice(asset,p.startAt,p.endAt,type);
    const pricing=this.validatePrice({...price,bookingDeposit:bookingFee(price.rentalAmount)}), ref=this.firebase.db.ref(this.bookingPath(type,p.assetId)).push(), id=String(ref.key);
    const booking:any={id,platformBookingFee:true,stripeMode:bookingFeeStripeMode(),paymentMode:p.paymentMode,assetId:p.assetId,assetType:type,ownerId:String(asset.ownerId),customerId:identity.customerId,startAt:p.startAt,endAt:p.endAt,customerName:p.customerName,customerEmail:identity.customerEmail,customerPhone:p.customerPhone,comments:p.comments,pricing,rentalAmount:pricing.rentalAmount,bookingDeposit:pricing.bookingDeposit,securityDeposit:pricing.securityDeposit,currency:pricing.currency,balanceAmount:pricing.rentalAmount,status:'pending',paymentStatus:'unpaid',createdAt:this.utils.nowIso()};
    const plan=gdQuote(asset,price);
    if(plan){
      if(!splitEnabled(booking.assetId,Math.round((booking.rentalAmount+booking.bookingDeposit)*100)))return res.status(409).json({error:'booking_offer_not_enabled'});
      Object.assign(booking,gdBooking(plan));
      booking.pricing.securityDeposit=booking.securityDeposit;
    }else this.initiatePlatformRental(booking);
    if(type==='parking') booking.rental={vehiclePlate:p.vehiclePlate}; else booking.rental={guests:p.guests};
    const {actorUid,actorClaims,...customerIdentity}=identity;Object.assign(booking,advanceReservation({...booking,...customerIdentity}));
    
    if(!await this.saveNewBooking(booking,identity.actorUid,identity.actorClaims,p.prebookingThreadId))return res.status(409).json({error:'asset_unavailable'});
    return res.status(201).json(booking);
  };

  create = async(req:Request,res:Response)=>{
    if(!await this.bookingUser(req,res))return;
    const asset=await findAsset(this.firebase,String(req.body?.assetId||''));
    if(!asset)return res.status(404).json({error:'asset_not_found'});
    if(!await this.bookingSite(req,res,asset,String(req.body.assetId)))return;
    const publicationIssue=await listingPublicationIssue(this.firebase,String(asset.assetType),String(req.body.assetId),asset);if(publicationIssue)return res.status(409).json({error:publicationIssue});
    if(asset.assetType==='car')return this.createCar(req,res);
    return this.createResource(asset.assetType)(req,res);
  };
  customerBookings=async(req:Request,res:Response)=>{return this.customerMyBookings(req,res);};
  private async reservationOfferPayout(b:any){
    const offer=b.acceptedOffer;
    if(!offer)return {};
    if(Number.isSafeInteger(offer.stripeFeeMinor)&&Number.isSafeInteger(offer.ownerTransferMinor))
      return {offerPayout:{stripeFeeMinor:offer.stripeFeeMinor,ownerTransferMinor:offer.ownerTransferMinor}};
    if(!this.stripe||!offer.paidIntentId||offer.paidIntentId!==b.workflow?.depositPaidProof?.intentId)return {};
    try{
      const intent=await this.stripe.paymentIntents.retrieve(offer.paidIntentId,{expand:['latest_charge.balance_transaction']});
      if(intent.status!=='succeeded'||intent.metadata?.combinedBookingOffer!=='1'||intent.metadata.bookingId!==b.id||
        intent.metadata.assetId!==b.assetId||intent.metadata.ownerId!==b.ownerId||intent.livemode!==(b.stripeMode==='live')||
        intent.amount_received!==(b.plan?.atBooking??Math.round((Number(b.rentalAmount)+Number(b.bookingDeposit))*100))||
        intent.currency!==String(b.currency).toLowerCase())return {};
      const amounts=offerSettlementAmounts(intent,b.plan);
      if(!amounts)return {};
      return {offerPayout:offer.state==='transferred'?{stripeFeeMinor:amounts.stripeFeeMinor}:amounts};
    }catch{return {};}
  }
  private async reviewableBooking(b:any,role:'owner'|'client',knownAsset?:any){
    const deadline=customerRefundDeadline(b);
    const refundDetails={
      ...(Number.isFinite(deadline)?{fullRefundDeadline:new Date(deadline).toISOString()}:{}),
      ...(role==='client'?{refundRequestAllowed:customerFullRefundAllowed(b)}:{})
    };
    const view = {...await reservationView(this.firebase, b),...refundDetails};
    if(role==='owner'&&!view.customerName?.trim()&&typeof b.customerId==='string'&&
       /^[a-zA-Z0-9_-]+$/.test(b.customerId)&&!['guest','external'].includes(b.customerId)){
      const profile=(await this.firebase.db.ref(`backendusers/${b.customerId}`).once('value')).val();
      view.customerName=notificationName(profile);
    }
    if(role==='client'&&view.clickAndBoat){
      const {reference,lines,serviceFeeMinor,platformPaidMinor,directMinor,totalMinor}=view.clickAndBoat;
      view.clickAndBoat={reference,lines,serviceFeeMinor,platformPaidMinor,directMinor,totalMinor};
    }
    view.gdCautionTest=role==='owner'&&gdCautionTestEnabled(b);
    if(b.acceptedOffer)view.offerFastTrack=offerFastTrackEnabled(b);
    const savedName = typeof b.assetName === 'string' ? b.assetName.trim() : '';
    const asset = knownAsset === undefined ? await findAsset(this.firebase, b.assetId, b.assetType) : knownAsset;
    if (savedName) view.assetName = savedName;
    if (asset && asset.ownerId === b.ownerId) {
      if (!savedName && typeof asset.name === 'string') view.assetName = asset.name.trim();
      const raw = asset.media?.cover || asset.media?.hero || asset.media?.gallery?.[0] || asset.coverImage;
      const cover = typeof raw === 'string' ? raw : raw?.url || raw?.path;
      if (typeof cover === 'string' && !asset.deletedAt) view.assetCover = cover;
    }
    if(role==='client'&&/^[-\w]+$/.test(b.ownerId)){
      const contact=(await this.firebase.db.ref('owners/'+b.ownerId+'/publicContact').once('value').catch(()=>null))?.val();
      if(contact)view.ownerContact={email:String(contact.email||''),phone:String(contact.phone||'')};
    }
    if(!view.reviewEligible)return view;
    const key=`backendfeedbacks/${b.assetType}/${b.assetId}/${b.id}_`;
    const [owner,client]=await Promise.all(['owner','client'].map(author=>this.firebase.db.ref(key+author).once('value')));
    return {...view,...stayReviewState(b,role,owner.val(),client.val())};
  }
  ownerBookingRevenue=async(req:Request,res:Response)=>{
    res.setHeader('Cache-Control','private, no-store');
    const user=await this.authenticatedCustomer(req,res);if(!user)return;
    const ownerId=String(req.params.ownerId);
    if(user.uid!==ownerId)return res.status(403).json({error:'owner_required'});
    if(!this.stripe)return res.status(503).json({error:'booking_revenue_unavailable'});
    const stripe=this.stripe;
    const live=bookingFeeStripeMode()==='live';
    const yearOf=(ms:number)=>Number(new Intl.DateTimeFormat('fr-FR',{year:'numeric',timeZone:'Europe/Paris'}).format(ms));
    const currentYear=yearOf(Date.now());
    const rawYear=req.query.year;
    if(rawYear!==undefined&&(typeof rawYear!=='string'||!/^\d{4}$/.test(rawYear)||Number(rawYear)<1970||Number(rawYear)>currentYear))
      return res.status(400).json({error:'invalid_revenue_year'});
    const year=rawYear===undefined?currentYear:Number(rawYear);
    const years=new Set([currentYear,year]);
    const bookings=await this.bookingsForIndex('bookingsByOwner',ownerId);
    const candidates=bookings.filter(b=>b.ownerId===ownerId&&(!b.stripeMode||(b.stripeMode==='live')===live))
      .flatMap(b=>{
        const offer=b.acceptedOffer, checkout=b.platformRental?.checkout;
        if(offer?.state==='transferred'&&offer.transferId&&offer.paidIntentId&&offer.payoutAccount)
          return [{booking:b,id:offer.transferId,destination:offer.payoutAccount,group:'gd-offer-'+offer.paidIntentId}];
        if(b.platformRental?.state==='transferred'&&b.platformRental.transferId&&checkout?.accountId&&checkout.attempt)
          return [{booking:b,id:b.platformRental.transferId,destination:checkout.accountId,group:'gd_rental_'+checkout.attempt}];
        return [];
      });
    const rows:{bookingId:string;assetName:string;transferredAt:string;currency:string;netMinor:number}[]=[];
    const seen=new Set<string>();
    for(let i=0;i<candidates.length;i+=5){
      const results=await Promise.all(candidates.slice(i,i+5).map(async candidate=>{
        if(seen.has(candidate.id))return null;
        seen.add(candidate.id);
        const transfer=await stripe.transfers.retrieve(candidate.id);
        if(transfer.destination!==candidate.destination||transfer.transfer_group!==candidate.group||
           transfer.livemode!==live||!Number.isSafeInteger(transfer.amount)||!Number.isSafeInteger(transfer.amount_reversed)||
           transfer.amount_reversed<0||transfer.amount_reversed>transfer.amount||!/^[a-z]{3}$/.test(transfer.currency))
          throw new Error('booking_revenue_transfer_mismatch');
        const timestamp=transfer.created*1000;
        const transferYear=yearOf(timestamp);
        if(transferYear<=currentYear)years.add(transferYear);
        if(transferYear!==year)return null;
        return {bookingId:String(candidate.booking.id),assetName:String(candidate.booking.assetName||candidate.booking.assetId),
          transferredAt:new Date(timestamp).toISOString(),currency:transfer.currency.toUpperCase(),
          netMinor:transfer.amount-transfer.amount_reversed};
      }));
      for(const row of results)if(row)rows.push(row);
    }
    const totals:Record<string,number>={};
    for(const row of rows)totals[row.currency]=(totals[row.currency]||0)+row.netMinor;
    return res.json({year,years:[...years].sort((a,b)=>b-a),test:!live,totals,rows:rows.sort((a,b)=>b.transferredAt.localeCompare(a.transferredAt))});
  };
  createAirbnbBooking=async(req:Request,res:Response)=>{
    const actor=await this.authenticatedCustomer(req,res);if(!actor)return;
    const ownerId=String(req.params.ownerId);
    if(actor.uid!==ownerId)return res.status(403).json({error:'owner_required'});
    const minor=z.number().int().min(0).max(100000000);
    const parsed=z.object({
      source:z.enum(['airbnb','booking','other','samboat']).default('airbnb'),
      sourceName:z.string().trim().max(80).optional(),assetId:z.string().regex(/^[-\w]{1,128}$/),reference:z.string().trim().min(1).max(80),
      name:z.string().trim().min(1).max(150),startAt:z.string().datetime({offset:true}),endAt:z.string().datetime({offset:true}),
      accommodationMinor:minor,cleaningMinor:minor,taxesMinor:minor,extrasMinor:minor,guestFeeMinor:minor,payoutMinor:minor
    }).safeParse(req.body);
    if(!parsed.success)return res.status(400).json({error:'invalid_external_booking'});
    const p=parsed.data,start=Date.parse(p.startAt),end=Date.parse(p.endAt),now=Date.now();
    const type=p.source==='samboat'?'boat':'property';
    if(p.source==='other'&&!p.sourceName)return res.status(400).json({error:'invalid_external_booking'});
    const total=p.accommodationMinor+p.cleaningMinor+p.taxesMinor+p.extrasMinor+p.guestFeeMinor;
    if(!(start<end)||total<=0||p.payoutMinor>total)return res.status(400).json({error:'invalid_external_booking'});
    if(!await matchesSite(this.firebase,String(req.headers.host||''),type,p.assetId))
      return res.status(404).json({error:'asset_not_found'});
    const id=this.firebase.db.ref('bookings').push().key;
    if(!id)throw new Error('booking_key_unavailable');
    const createdAt=new Date(now).toISOString(),bookingPath=this.bookingPath(type,p.assetId,id);
    let error='asset_not_found';
    const result=await updateExisting((this.firebase.gd9Root?.('bookings.service.ts:421')??this.firebase.db.ref()),(root:any)=>{
      error='asset_not_found';
      const asset=root.assets?.[type]?.[p.assetId];
      if(!asset||asset.deletedAt||asset.gd9aLock?.until>Date.now()||asset.ownerId!==ownerId)return;
      const rows=root.bookings?.[type]?.[p.assetId]||{};
      error='external_booking_duplicate';
      if(Object.values<any>(rows).some(b=>{
        const external=b.airbnb||b.externalBooking;
        return external?.reference?.toLowerCase()===p.reference.toLowerCase()&&
          (external.source||'airbnb')===p.source&&(p.source!=='other'||external.sourceName?.toLowerCase()===p.sourceName?.toLowerCase());
      }))return;
      error='asset_unavailable';
      const legacy=type==='boat'?Object.values<any>(root.bnBookings||{}).filter(b=>
        b&&String(b.assetId||b.boatId||'alegria')===p.assetId&&(!b.ownerId||b.ownerId===ownerId)
      ).map(legacySearchInterval):[];
      if(blocked(asset,p.startAt,p.endAt)||[...Object.values<any>(rows),...legacy].some(b=>
        !['cancelled','canceled','rejected','refused'].includes(String(b.status).toLowerCase())&&
        Date.parse(b.startAt)<end&&Date.parse(b.endAt)>start))return;
      const booking={id,assetType:type,assetId:p.assetId,assetName:String(asset.name||p.assetId),ownerId,
        customerId:'external',customerName:p.name,customerEmail:'',startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString(),
        status:end<=now?'completed':'confirmed',paymentStatus:'external',currency:'EUR',createdAt,updatedAt:createdAt,paymentMode:'online',
        platformBookingFee:false,rentalAmount:0,balanceAmount:0,bookingDeposit:0,securityDeposit:0,workflow:initialWorkflow('admin'),
        pricing:{currency:'EUR',rentalAmount:0,bookingDeposit:0,securityDeposit:0},
        [p.source==='airbnb'?'airbnb':'externalBooking']:{source:p.source,...(p.source==='other'?{sourceName:p.sourceName}:{}),reference:p.reference,accommodationMinor:p.accommodationMinor,cleaningMinor:p.cleaningMinor,
          taxesMinor:p.taxesMinor,extrasMinor:p.extrasMinor,guestFeeMinor:p.guestFeeMinor,payoutMinor:p.payoutMinor,totalMinor:total}};
      root.bookings??={};root.bookings[type]??={};root.bookings[type][p.assetId]={...rows,[id]:booking};
      for(const [key,value] of Object.entries(bookingIndexPaths(booking,bookingPath))){
        if(key.startsWith('bookingsByCustomer/'))continue;
        const parts=key.split('/'),field=parts.pop()!;
        parts.reduce((node,part)=>node[part]??={},root)[field]=value;
      }
      return root;
    });
    if(!result.committed)return res.status(error==='asset_not_found'?404:409).json({error});
    return res.status(201).json({id,assetId:p.assetId});
  };
  createClickAndBoatBooking=async(req:Request,res:Response)=>{
    const actor=await this.authenticatedCustomer(req,res);if(!actor)return;
    const ownerId=String(req.params.ownerId);
    if(actor.uid!==ownerId)return res.status(403).json({error:'owner_required'});
    const categories=['boat','fuel','skipper','hostess','port','extras','tip'] as const;
    const parsed=z.object({
      assetId:z.string().regex(/^[-\w]{1,128}$/),reference:z.string().trim().min(1).max(80),
      name:z.string().trim().min(1).max(150),email:z.string().trim().email().max(254),
      startAt:z.string().datetime({offset:true}),endAt:z.string().datetime({offset:true}),
      commissionBasisPoints:z.number().int().min(0).max(10000),serviceFeeMinor:z.number().int().min(0).max(100000000),
      securityMinor:z.number().int().min(0).max(100000000),professionalWarranty:z.boolean(),
      paymentMode:z.enum(['cash','online']),
      lines:z.array(z.object({category:z.enum(categories),minor:z.number().int().min(0).max(100000000),channel:z.enum(['clickandboat','owner'])})).length(categories.length)
    }).safeParse(req.body);
    if(!parsed.success)return res.status(400).json({error:'invalid_external_booking'});
    const p=parsed.data;
    const start=Date.parse(p.startAt),end=Date.parse(p.endAt),now=Date.now();
    if(!(start<end)||new Set(p.lines.map(row=>row.category)).size!==categories.length||
       (p.securityMinor>0&&(!p.professionalWarranty||end<=now)))
      return res.status(400).json({error:'invalid_external_booking'});
    if(!await matchesSite(this.firebase,String(req.headers.host||''),'boat',p.assetId))
      return res.status(404).json({error:'asset_not_found'});
    const email=p.email.toLowerCase();
    let customer;
    try{customer=await this.firebase.auth.getUserByEmail(email);}
    catch(error:any){
      if(error?.code==='auth/user-not-found')return res.status(409).json({error:'verified_renter_account_required'});
      throw error;
    }
    if(!customer.emailVerified||customer.disabled||customer.uid===ownerId)
      return res.status(409).json({error:'verified_renter_account_required'});
    const platformBaseMinor=p.lines.reduce((sum,row)=>sum+(row.channel==='clickandboat'?row.minor:0),0);
    const directMinor=p.lines.reduce((sum,row)=>sum+(row.channel==='owner'?row.minor:0),0);
    const platformPaidMinor=platformBaseMinor+p.serviceFeeMinor;
    if(platformBaseMinor<=0||directMinor>100000000)return res.status(400).json({error:'invalid_external_booking'});
    const commissionMinor=Math.round(platformBaseMinor*p.commissionBasisPoints/10000);
    const id=this.firebase.db.ref('bookings').push().key;
    if(!id)throw new Error('booking_key_unavailable');
    const createdAt=new Date(now).toISOString();
    const bookingPath=this.bookingPath('boat',p.assetId,id);
    let error='asset_not_found';
    const result=await updateExisting((this.firebase.gd9Root?.('bookings.service.ts:498')??this.firebase.db.ref()),(root:any)=>{
      error='asset_not_found';
      const asset=root.assets?.boat?.[p.assetId];
      if(!asset||asset.deletedAt||asset.gd9aLock?.until>Date.now()||asset.ownerId!==ownerId)return;
      const rows=root.bookings?.boat?.[p.assetId]||{};
      error='external_booking_duplicate';
      if(Object.values<any>(rows).some(b=>b.clickAndBoat?.reference?.toLowerCase()===p.reference.toLowerCase()))return;
      error='asset_unavailable';
      const legacyRows=Object.entries<any>(root.bnBookings||{}).filter(([key,b])=>
        b&&String(b.assetId||b.boatId||'alegria')===p.assetId&&!rows[key]&&
        (!b.ownerId||b.ownerId===ownerId)&&!Object.values<any>(rows).some(row=>row.legacyBookingId===key)
      ).map(([,b])=>legacySearchInterval(b));
      if(blocked(asset,p.startAt,p.endAt)||[...Object.values<any>(rows),...legacyRows].some(b=>
        !['cancelled','canceled','rejected','refused'].includes(String(b.status).toLowerCase())&&
        Date.parse(b.startAt)<end&&Date.parse(b.endAt)>start))return;
      const booking=advanceReservation({id,assetType:'boat',assetId:p.assetId,assetName:String(asset.name||p.assetId),ownerId,
        customerId:customer.uid,customerName:p.name,customerEmail:email,startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString(),
        status:end<=now?'completed':'confirmed',currency:'EUR',stripeMode:bookingFeeStripeMode(),createdAt,updatedAt:createdAt,
        paymentMode:p.paymentMode,platformBookingFee:false,rentalAmount:directMinor/100,balanceAmount:directMinor/100,
        bookingDeposit:0,securityDeposit:p.securityMinor/100,workflow:initialWorkflow('admin'),
        pricing:{currency:'EUR',rentalAmount:directMinor/100,bookingDeposit:0,securityDeposit:p.securityMinor/100},
        clickAndBoat:{reference:p.reference,lines:p.lines,commissionBasisPoints:p.commissionBasisPoints,
          commissionMinor,serviceFeeMinor:p.serviceFeeMinor,platformPaidMinor,platformNetMinor:platformBaseMinor-commissionMinor,
          directMinor,totalMinor:platformPaidMinor+directMinor}});
      root.bookings??={};root.bookings.boat??={};root.bookings.boat[p.assetId]={...rows,[id]:booking};
      for(const [key,value] of Object.entries(bookingIndexPaths(booking,bookingPath))){
        const parts=key.split('/'),field=parts.pop()!;
        parts.reduce((node,part)=>node[part]??={},root)[field]=value;
      }
      return root;
    });
    if(!result.committed)return res.status(error==='asset_not_found'?404:409).json({error});
    return res.status(201).json({id,assetId:p.assetId});
  };
  ownerBookings=async(req:Request,res:Response)=>{
    const user=await this.authenticatedCustomer(req,res);if(!user)return;
    const id=String(req.params.ownerId);
    if(id!==user.uid)return res.status(403).json({error:'owner_required'});
    const rows=await this.bookingsForIndex('bookingsByOwner',id);
    const assets=new Map<string,ReturnType<typeof findAsset>>();
    const views=await Promise.all(rows.map(async b=>{
      if(b.ownerId!==id||typeof b.assetType!=='string'||!b.assetType||typeof b.assetId!=='string')return null;
      const key=JSON.stringify([b.assetType,b.assetId]);
      let lookup=assets.get(key);
      if(!lookup){lookup=findAsset(this.firebase,b.assetId,b.assetType);assets.set(key,lookup);}
      const asset=await lookup;
      if(!asset||asset.ownerId!==id||asset.deletedAt)return null;
      const view=await this.reviewableBooking(b,'owner',asset);
      const claim=b.gdDamageRequest,op=b.warrantyCharges?.[claim?.chargeId];
      if(b.stripeMode!=='test'||claim?.chargeStatus!=='succeeded'||op?.status!=='succeeded')return view;
      const p=op.payout;
      return {...view,damagePayout:{state:p?.state||'pending',grossMinor:op.amountMinor,
        feeMinor:p?.feeMinor??null,netMinor:p?.netMinor??null,paidAt:p?.paidAt??null}};
    }));
    if(req.query.gdSidebar==='1'){
      res.setHeader('Cache-Control','private, no-store');
      return res.json({gdSidebar:gdSidebarTotals('bookings',views,id)});
    }
    return res.json(views.filter(Boolean));
  };
  // R21: Firebase ID token is verified server-side. Never trust an ownerId from the request.
  private async ownedBooking(req:Request,res:Response):Promise<{asset:any;booking:any;path:string}|null> {
    res.setHeader('Cache-Control','no-store');
    const {type,assetId,bookingId}=req.params;
    if(typeof type!=='string'||!['boat','car','parking','property','pool'].includes(type)||
       typeof assetId!=='string'||typeof bookingId!=='string'||
       !/^[a-zA-Z0-9_-]+$/.test(assetId)||!/^[a-zA-Z0-9_-]+$/.test(bookingId)) {
      res.status(400).json({error:'invalid_booking_scope'});return null;
    }
    const match=/^Bearer (.+)$/i.exec(String(req.headers.authorization||''));
    if(!match){res.status(401).json({error:'authentication_required'});return null;}
    let uid:string;let actorClaims:any;
    try{actorClaims=await this.firebase.auth.verifyIdToken(match[1]);uid=actorClaims.uid;}
    catch{res.status(401).json({error:'invalid_authentication'});return null;}
    const asset=await findAsset(this.firebase,assetId,type);
    if(!asset||String(asset.assetType)!==type){res.status(404).json({error:'asset_not_found'});return null;}
    if(!await hasAssetPermission(this.firebase,uid,type,assetId,'bookings',actorClaims)){res.status(403).json({error:'not_asset_owner'});return null;}
    const path=this.bookingPath(type,assetId,bookingId);
    const booking=(await this.firebase.db.ref(path).once('value')).val();
    if(!booking||String(booking.assetId)!==assetId||String(booking.ownerId)!==String(asset.ownerId)){res.status(404).json({error:'booking_not_found'});return null;}
    return {asset,booking,path,actorId:uid,actorClaims} as any;
  }
  // R22.4: customer operations are bound to the verified Firebase identity.
  private async authenticatedCustomer(req:Request,res:Response):Promise<{uid:string;email:string;admin:boolean;anonymous:boolean}|null> {
    const match=/^Bearer (.+)$/i.exec(String(req.headers.authorization||''));
    if(!match){res.status(401).json({error:'authentication_required'});return null;}
    try{
      const claims:any=await this.firebase.auth.verifyIdToken(match[1]);
      return {anonymous:claims.firebase?.sign_in_provider==='anonymous',uid:String(claims.uid||''),email:String(claims.email||'').trim().toLowerCase(),admin:claims.admin===true||claims.role==='admin'};
    } catch { res.status(401).json({error:'invalid_authentication'});return null; }
  }

  // Safely adopt legacy guest bookings when their e-mail exactly matches the verified
  // Firebase e-mail. This repairs old R22 bookings without exposing bookings by e-mail alone.
  private async claimLegacyGuestBookings(uid:string,email:string):Promise<void> {
    if(!email)return;
    const root=(await this.firebase.db.ref('bookings').once('value')).val()||{};
    const updates:Record<string,unknown>={};
    for(const type of ['boat','car','parking','property','pool']) {
      const byAsset=root?.[type]||{};
      for(const [assetId,node] of Object.entries(byAsset) as [string,any][]) {
        for(const [bookingId,booking] of Object.entries(node||{}) as [string,any][]) {
          if(!booking||String(booking.customerId)!=='guest')continue;
          if(String(booking.customerEmail||'').trim().toLowerCase()!==email)continue;
          const path=this.bookingPath(type,assetId,bookingId);
          updates[`${path}/customerId`]=uid;
          updates[`bookingsByCustomer/${uid}/${type}/${bookingId}`]=path;
          updates[`bookingsByCustomer/guest/${type}/${bookingId}`]=null;
        }
      }
    }
    if(Object.keys(updates).length)await this.firebase.db.ref().update(updates);
  }

  rentedAssets=async(req:Request,res:Response)=>{
    const u=await this.authenticatedCustomer(req,res);if(!u)return;
    if(!['godirect.fr','test-platform.godirect.fr','client.godirect.fr','localhost','127.0.0.1'].includes(String(req.headers.host||'').toLowerCase().split(':')[0]))return res.sendStatus(404);
    res.setHeader('Cache-Control','private, no-store');
    await this.claimLegacyGuestBookings(u.uid,u.email);
    const rows=await this.bookingsForIndex('bookingsByCustomer',u.uid), out=new Map<string,any>();
    for(const b of rows){if(b.customerId!==u.uid||!(b.status==='completed'||b.status==='confirmed'&&Date.parse(b.endAt)<=Date.now()))continue;
      const key=b.assetType+'/'+b.assetId;if(out.has(key)){out.get(key).stays.push({startAt:b.startAt||null,endAt:b.endAt||null});continue;}
      const a=(await this.firebase.db.ref('assets/'+key).once('value')).val();const candidate=a&&!a.deletedAt?siteOrigin({...a,assetType:b.assetType},b.assetId):null;const valid=candidate&&await matchesSite(this.firebase,new URL(candidate).hostname,b.assetType,b.assetId);out.set(key,{name:a?.name||b.assetName||b.assetId,origin:valid?candidate:null,stays:[{startAt:b.startAt||null,endAt:b.endAt||null}]});}
    return res.json([...out.values()]);};
  customerMyBookings=async(req:Request,res:Response)=>{
    const customer=await this.authenticatedCustomer(req,res);if(!customer)return;
    await this.claimLegacyGuestBookings(customer.uid,customer.email);
    res.setHeader('Cache-Control','private, no-store');
    let bookings=await this.bookingsForIndex('bookingsByCustomer',customer.uid);
    bookings=bookings.filter(await customerScopeFilter(this.firebase,String(req.headers.host||''),customer.uid,req.query.preview==='owner'));
    // Never trust the index alone: stale or forged pointers must not expose other customers.
    return res.json(await Promise.all(bookings.filter((b:any)=>String(b.customerId)===customer.uid).map((b:any)=>this.reviewableBooking(b,'client'))));
  };
  customerMyBooking=async(req:Request,res:Response)=>{
    const customer=await this.authenticatedCustomer(req,res);if(!customer)return; const uid=customer.uid;
    const {type,assetId,bookingId}=req.params;
    if(typeof type!=='string'||!['boat','car','parking','property','pool'].includes(type)||
       typeof assetId!=='string'||typeof bookingId!=='string'||
       !/^[a-zA-Z0-9_-]+$/.test(assetId)||!/^[a-zA-Z0-9_-]+$/.test(bookingId))return res.status(400).json({error:'invalid_booking_scope'});
    if(!await matchesSite(this.firebase,String(req.headers.host||''),type,assetId))return res.status(404).json({error:'booking_not_found'});
    const booking=(await this.firebase.db.ref(this.bookingPath(type,assetId,bookingId)).once('value')).val();
    if(!booking||String(booking.customerId)!==uid)return res.status(404).json({error:'booking_not_found'});
    if(req.query.handoverCode==='1'){
      res.setHeader('Cache-Control','private, no-store');
      if(!offerHandoverCodeAvailable(booking,Date.now()))return res.status(409).json({error:'booking_handover_unavailable'});
      return res.json({code:handoverCode(booking)});
    }
    return res.json({...await this.reviewableBooking(booking,'client'),...await this.reservationOfferPayout(booking)});
  };
  customerCancelRequest=async(req:Request,res:Response)=>{
    const customer=await this.authenticatedCustomer(req,res);if(!customer)return; const uid=customer.uid;
    const {type,assetId,bookingId}=req.params;
    if(typeof type!=='string'||!['boat','car','parking','property','pool'].includes(type)||
       typeof assetId!=='string'||typeof bookingId!=='string'||
       !/^[a-zA-Z0-9_-]+$/.test(assetId)||!/^[a-zA-Z0-9_-]+$/.test(bookingId))return res.status(400).json({error:'invalid_booking_scope'});
    if(!await matchesSite(this.firebase,String(req.headers.host||''),type,assetId))return res.status(404).json({error:'booking_not_found'});
    const requestedAt=new Date().toISOString();
    const noticeKey=this.firebase.db.ref('messageMessages').push().key;
    let failure=404,reason='booking_not_cancellable';
    const result=await updateExisting((this.firebase.gd9Root?.('bookings.service.ts:653')??this.firebase.db.ref()),(root:any)=>{
      failure=404;
      const rows=root.bookings?.[type]?.[assetId],current=rows?.[bookingId],asset=root.assets?.[type]?.[assetId];
      if(!current||String(current.customerId)!==uid||!asset?.ownerId||asset.deletedAt||current.ownerId!==asset.ownerId)return;
      failure=409;reason='booking_not_cancellable';
      if(current.clickAndBoat||current.airbnb||current.externalBooking){reason='external_cancellation_required';return;}
      if(current.cashCancellationAt)return;
      if(current.cancellationRequestStatus!=='pending'&&!customerFullRefundAllowed(current,Date.parse(requestedAt))){reason='full_refund_unavailable';return;}
      if(Object.values(current.checkoutOperations||{}).some(Boolean)||cancellationLocked(current)||['approved','completed'].includes(current.cancellationRequestStatus)||['cancelled','rejected','completed'].includes(String(current.status||'').toLowerCase()))return;
      const scheduled=current.cancellationPolicyVersion===1;
      const percent=scheduled?renterRefundPercent(current.startAt,Date.parse(requestedAt)):100;
      if(scheduled&&current.cancellationRequestStatus!=='pending'&&req.body?.refundPercent!==percent){
        reason='cancellation_quote_changed';return;
      }
      if(current.cancellationRequestStatus==='pending')return root;
      rows[bookingId]={...current,cancellationRequestedAt:requestedAt,cancellationRequestedBy:uid,...(scheduled?{cancellationRequestedRefundPercent:percent}:{}),cancellationRequestStatus:'pending'};
      const threadId=this.recordReservationUpdate(root,rows[bookingId],noticeKey,Date.parse(requestedAt),{
        fr:'Le locataire demande l’annulation de la réservation. Le propriétaire doit examiner la demande dans Réservations.',
        en:'The renter requested cancellation. The owner needs to review the request in Bookings.'
      });
      if(!threadId){failure=503;reason='message_unavailable';return;}
      queueNotification(root,{threadId,cashHost:String(req.headers.host||'').toLowerCase(),key:bookingId+'|cancellation_requested|'+rows[bookingId].cancellationRequestedAt,kind:'booking.cancellation_requested',type,assetId,ownerId:asset.ownerId,bookingId,customerId:uid,actorId:uid});
      return root;
    });
    if(result.missing||!result.committed)return res.status(failure).json({error:failure===404?'booking_not_found':reason});
    return res.json({ok:true,status:'cancellation_requested'});
  };
  private recordReservationUpdate(root:any,booking:any,key:string|null,at:number,text:{fr:string;en:string}){
    if(!key)return;
    const threads=root.messageThreads||{};
    if(!threads[booking.messageThreadId]){
      const matches=Object.entries<any>(threads).filter(([,thread])=>
        thread?.kind==='asset'&&thread.audience==='rental'&&thread.linkedBookingId===booking.id&&
        thread.type===booking.assetType&&thread.assetId===booking.assetId&&
        thread.ownerId===booking.ownerId&&thread.customerId===booking.customerId);
      if(matches.length===1)booking.messageThreadId=matches[0][0];
    }
    return recordBookingAcceptance(root,booking,key,at,false,text);
  }

  bookingDateChange=async(req:Request,res:Response)=>{
    const actor=await this.authenticatedCustomer(req,res);if(!actor)return;
    const {type,assetId,bookingId}=req.params;
    if(typeof type!=='string'||!['boat','car','parking','property','pool'].includes(type)||
       typeof assetId!=='string'||typeof bookingId!=='string'||!/^[-\w]+$/.test(assetId)||!/^[-\w]+$/.test(bookingId))
      return res.status(400).json({error:'invalid_booking_scope'});
    if(!await matchesSite(this.firebase,String(req.headers.host||''),type,assetId))return res.status(404).json({error:'booking_not_found'});
    const parsed=z.discriminatedUnion('action',[
      z.object({action:z.literal('propose'),startAt:z.string(),endAt:z.string()}),
      z.object({action:z.enum(['accept','decline','withdraw']),proposalId:z.string().uuid(),comment:z.string().trim().max(1000).optional()})
    ]).safeParse(req.body);
    if(!parsed.success)return res.status(400).json({error:'invalid_booking_changes'});
    const action=parsed.data,id=randomUUID();
    const messageKey=this.firebase.db.ref('messageMessages').push().key;
    let failure='booking_not_found';
    const result=await updateExisting((this.firebase.gd9Root?.('bookings.service.ts:708')??this.firebase.db.ref()),(root:any)=>{
      failure='booking_not_found';
      const asset=root.assets?.[type]?.[assetId],rows=root.bookings?.[type]?.[assetId],b=rows?.[bookingId];
      if(!b||!asset||asset.deletedAt||asset.ownerId!==b.ownerId||!b.customerId||['guest','external',b.ownerId].includes(b.customerId))return;
      const role=actor.uid===b.ownerId?'owner':actor.uid===b.customerId?'customer':null;
      if(!role)return;
      const pending=b.dateChangeProposal;
      failure='date_change_conflict';
      if(action.action==='propose'){
        if(pending?.status==='pending')return;
      }else if(!('proposalId' in action)||pending?.status!=='pending'||pending.id!==action.proposalId||
        (action.action==='withdraw'?pending.proposedBy!==role:pending.proposedBy===role))return;
      const now=Date.now();
      const at=new Date(now).toISOString();
      let next={...b};
      if(action.action==='decline'||action.action==='withdraw'){
        next.dateChangeProposal={...pending,status:action.action==='withdraw'?'withdrawn':'declined',resolvedAt:at};
      }else{
        failure='date_change_unavailable';
        if(!['pending','confirmed'].includes(b.status)||!(Date.parse(b.startAt)>now)||b.platformRental||b.clickAndBoat||b.airbnb||b.externalBooking||
           b.cashSettlement?.receivedAt||b.acceptedOffer?.handoverAt||
           ['transferring','transferred'].includes(b.acceptedOffer?.state)||
           cancellationBlocksPayment(b)||Object.values(b.checkoutOperations||{}).some(Boolean))return;
        const dates='startAt' in action?action:pending;
        const {startAt,endAt}=dates;
        failure='invalid_booking_dates';
        if(!validBookingDates(startAt,endAt)||
           Date.parse(startAt)===Date.parse(b.startAt)&&Date.parse(endAt)===Date.parse(b.endAt))return;
        const oldDuration=Date.parse(b.endAt)-Date.parse(b.startAt);
        const proposedDuration=Date.parse(endAt)-Date.parse(startAt);
        failure='date_change_too_long';
        if(!(proposedDuration<=oldDuration))return;
        failure='asset_unavailable';
        if(blocked(asset,startAt,endAt)||Object.entries<any>(rows).some(([key,other])=>key!==bookingId&&
           !['cancelled','rejected'].includes(other.status)&&Date.parse(other.startAt)<Date.parse(endAt)&&Date.parse(other.endAt)>Date.parse(startAt)))return;
        if(action.action==='propose'){
          next.dateChangeProposal={id,status:'pending',proposedBy:role,startAt,endAt,requestedAt:at,
            originalStartAt:b.startAt,originalEndAt:b.endAt};
        }else{
          failure='date_change_conflict';
          if(b.startAt!==pending.originalStartAt||b.endAt!==pending.originalEndAt)return;
          next={...next,startAt,endAt,dateChangeProposal:{...pending,status:'accepted',resolvedAt:at}};
        }
      }
      next.updatedAt=new Date(Math.max(now,(Date.parse(b.updatedAt||b.createdAt)||0)+1)).toISOString();
      rows[bookingId]=next;
      const updates={
        propose:{kind:'booking.date_change_requested',fr:'Nouvelles dates proposées',en:'New booking dates proposed'},
        accept:{kind:'booking.date_change_accepted',fr:'Nouvelles dates acceptées',en:'New booking dates accepted'},
        decline:{kind:'booking.date_change_declined',fr:'Proposition de dates refusée',en:'Date change declined'},
        withdraw:{kind:'booking.date_change_withdrawn',fr:'Proposition de dates retirée',en:'Date change withdrawn'}
      };
      const update=updates[action.action];
      const proposal=next.dateChangeProposal;
      const comment='comment' in action&&(action.action==='accept'||action.action==='decline')?action.comment:'';
      const note=comment?'\n\n'+comment:'';
      const window=(locale:string)=>{
        const format=new Intl.DateTimeFormat(locale,{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Paris'});
        return format.format(new Date(proposal.startAt))+' → '+format.format(new Date(proposal.endAt));
      };
      const threadId=this.recordReservationUpdate(root,next,messageKey,now,{
        fr:update.fr+' · '+window('fr-FR')+' (heure de Paris)'+note,
        en:update.en+' · '+window('en-GB')+' (Paris time)'+note
      });
      if(!threadId){failure='message_unavailable';return;}
      queueNotification(root,{cashHost:String(req.headers.host||'').toLowerCase(),
        periodStart:Date.parse(proposal.startAt),periodEnd:Date.parse(proposal.endAt),kind:update.kind,key:proposal.id+'|'+update.kind,type,assetId,bookingId,ownerId:b.ownerId,
        customerId:b.customerId,actorId:actor.uid,...(threadId?{threadId}:{})});
      return root;
    });
    if(!result.committed)return res.status(failure==='booking_not_found'?404:409).json({error:failure});
    return res.json(await this.reviewableBooking(result.snapshot.child('bookings/'+type+'/'+assetId+'/'+bookingId).val(),
      result.snapshot.child('bookings/'+type+'/'+assetId+'/'+bookingId).val().ownerId===actor.uid?'owner':'client'));
  };
  customerWithdrawCancellation=async(req:Request,res:Response)=>{
    const customer=await this.authenticatedCustomer(req,res);if(!customer)return;
    const {type,assetId,bookingId}=req.params;
    if(typeof type!=='string'||!['boat','car','parking','property','pool'].includes(type)||
       typeof assetId!=='string'||typeof bookingId!=='string'||!/^[-\w]+$/.test(assetId)||!/^[-\w]+$/.test(bookingId))return res.status(400).json({error:'invalid_booking_scope'});
    if(!await matchesSite(this.firebase,String(req.headers.host||''),type,assetId))return res.status(404).json({error:'booking_not_found'});
    let failure=404;
    const withdrawnAt=new Date().toISOString();
    const noticeKey=this.firebase.db.ref('messageMessages').push().key;
    const result=await updateExisting((this.firebase.gd9Root?.('bookings.service.ts:791')??this.firebase.db.ref()),(root:any)=>{
      failure=404;
      const rows=root.bookings?.[type]?.[assetId],current=rows?.[bookingId],asset=root.assets?.[type]?.[assetId];
      if(!current||String(current.customerId)!==customer.uid||!asset?.ownerId||asset.ownerId!==current.ownerId)return;
      failure=409;
      if(current.cancellationRequestStatus!=='pending'||current.cashReturns?.rent||current.cashReturns?.warranty?.forCancellation||current.cashSettlement?.rentReturnedAt||cancellationLocked(current)||['cancelled','rejected','completed'].includes(String(current.status||'').toLowerCase()))return;
      rows[bookingId]={...current,cancellationRequestStatus:'withdrawn',cancellationWithdrawnAt:withdrawnAt,updatedAt:withdrawnAt};
      const threadId=this.recordReservationUpdate(root,rows[bookingId],noticeKey,Date.parse(withdrawnAt),{
        fr:'Le locataire a retiré sa demande d’annulation.',en:'The renter withdrew the cancellation request.'
      });
      if(!threadId){failure=503;return;}
      queueNotification(root,{threadId,cashHost:String(req.headers.host||'').toLowerCase(),key:bookingId+'|withdrawn|'+(current.cancellationRequestedAt||withdrawnAt),kind:'booking.cancellation_withdrawn',type,assetId,ownerId:asset.ownerId,bookingId,customerId:customer.uid,actorId:customer.uid});
      return root;
    });
    if(result.missing||!result.committed)return res.status(failure).json({error:failure===404?'booking_not_found':'cancellation_withdrawal_unavailable'});
    return res.json({ok:true,status:'withdrawn'});
  };
  private ownerCancellationNotice(root:any,b:any,key:string,now:number,undo:boolean,host:string){
    const threadId=this.recordReservationUpdate(root,b,key,now,undo?
      {fr:'Le propriétaire a retiré sa demande d’annulation.',en:'The owner withdrew the cancellation request.'}:
      {fr:'Le propriétaire a engagé une annulation. Consultez la réservation pour suivre la restitution des espèces.',
       en:'The owner started cancellation. Open your booking to track the cash return.'});
    if(!threadId)return false;
    queueNotification(root,{key,threadId,cashHost:host.toLowerCase(),type:b.assetType,assetId:b.assetId,bookingId:b.id,
      ownerId:b.ownerId,customerId:b.customerId,actorId:b.ownerId,kind:undo?'booking.owner_cancel_withdrawn':'booking.owner_cancel_started'});
    return true;
  }
  gdCashBack=async(req:Request,res:Response)=>{
    res.setHeader('Cache-Control','no-store');
    const {type,assetId,bookingId}=req.params;
    if(typeof type!=='string'||!['boat','car','property','pool','parking'].includes(type)||
       typeof assetId!=='string'||typeof bookingId!=='string'||!/^[-\w]+$/.test(assetId)||!/^[-\w]+$/.test(bookingId))
      return res.status(400).json({error:'invalid_booking_scope'});
    const input=z.object({action:z.enum(['begin','undo','declare','confirm','dispute']),part:z.enum(['rent','warranty']),
      minor:z.number().int().positive(),currency:z.string().length(3),reason:z.string().trim().max(500).optional()}).strict().safeParse(req.body);
    if(!input.success)return res.status(400).json({error:'invalid_return'});
    const {action,part,minor,currency,reason}=input.data;
    const owner=action==='begin'||action==='undo'||action==='declare';
    if(owner!==req.path.includes('/admin/')||action==='dispute'&&!reason)return res.status(400).json({error:'invalid_return'});
    const actor=owner?await this.ownedBooking(req,res):await this.authenticatedCustomer(req,res);
    if(!actor)return;
    const uid=owner?(actor as any).actorId:(actor as any).uid;
    if(!uid||!await matchesSite(this.firebase,String(req.headers.host||''),type,assetId))return res.status(404).json({error:'booking_not_found'});
    const key=this.firebase.db.ref('messageMessages').push().key;
    if(!key)return res.status(503).json({error:'message_unavailable'});
    const now=Date.now(),at=new Date(now).toISOString();
    let failure=403;
    const tx=await updateExisting((this.firebase.gd9Root?.('bookings.service.ts:838')??this.firebase.db.ref()),(root:any)=>{
      failure=403;
      const v=root.bookings?.[type]?.[assetId]?.[bookingId],asset=root.assets?.[type]?.[assetId],cash=v?.cashSettlement;
      if(!v||v.id!==bookingId||v.assetType!==type||v.assetId!==assetId||!asset||asset.deletedAt||asset.ownerId!==v.ownerId||
         !v.customerId||['guest','external',v.ownerId].includes(v.customerId)||uid!==(owner?v.ownerId:v.customerId))return;
      failure=409;
      const rent=part==='rent',field=rent?'rentReturnedAt':'warrantyReturnedAt';
      if(v.paymentMode!=='cash'||!cash?.receivedAt||cash[field]||cash[rent?'cashMinor':'warrantyMinor']!==minor||
         (v.currency||'EUR')!==currency||v.airbnb||v.externalBooking||v.financialReviewRequired||cancellationLocked(v))return;
      const cancelling=v.cancellationRequestStatus==='pending'||!!v.cashCancellationAt;
      if(action==='undo'){
        if(!v.cashCancellationAt||v.cancellationRequestStatus==='pending'||v.cashReturns?.rent||v.cashReturns?.warranty?.forCancellation||v.status!=='confirmed')return;
        if(!this.ownerCancellationNotice(root,v,key,now,true,String(req.headers.host||''))){failure=503;return;}
        delete v.cashCancellationAt;v.updatedAt=at;return root;
      }
      if(action==='begin'){
        if(cancelling||v.clickAndBoat||v.status!=='confirmed'||!refundRequestAllowed(v)||v.cancellation?.mode==='past_refund'||
           Object.values(v.checkoutOperations||{}).some(Boolean)||!(now<Date.parse(v.startAt)))return;
        if(!this.ownerCancellationNotice(root,v,key,now,false,String(req.headers.host||''))){failure=503;return;}
        v.cashCancellationAt=at;v.updatedAt=at;
        return root;
      }
      const old=v.cashReturns?.[part];
      if(action==='declare'){
        if(old||!['confirmed','completed','cancelled'].includes(v.status))return;
        if(rent&&(!cancelling||v.status!=='confirmed'||v.clickAndBoat||!refundRequestAllowed(v)))return;
        if(!rent&&!cancelling&&v.status!=='cancelled'&&!(Date.parse(v.endAt)<=now)&&!gdCautionTestEnabled(v))return;
        v.cashReturns??={};
        v.cashReturns[part]={state:'pending',minor,currency,declaredAt:at,declaredBy:uid,customerId:v.customerId,forCancellation:cancelling};
      }else{
        if(old?.state!=='pending'||old.customerId!==uid||old.declaredBy!==v.ownerId||old.minor!==minor||old.currency!==currency)return;
        if(action==='confirm'){
          old.state='confirmed';old.confirmedAt=at;old.confirmedBy=uid;
          cash[field]=at;cash[field+'By']=uid;
          if(!rent)v.warrantyStatus='returned';
        }else{
          old.state='disputed';old.disputedAt=at;old.disputedBy=uid;
        }
      }
      v.updatedAt=at;
      const label=rent?'du loyer':'de la caution',en=rent?'rent':'security deposit',amount=(minor/100).toFixed(2)+' '+currency;
      const text=owner?{fr:'Le propriétaire déclare avoir rendu '+amount+' en espèces au titre '+label+'. Ouvrez la réservation pour confirmer la réception ou signaler un litige.',
        en:'The owner reports returning '+amount+' in cash for the '+en+'. Open the booking to confirm receipt or report a dispute.'}:
        action==='confirm'?{fr:'Le locataire confirme la réception de '+amount+' en espèces au titre '+label+'.',en:'The renter confirmed receiving '+amount+' for the '+en+'.'}:
        {fr:'Le locataire conteste la restitution '+label+' ('+amount+'). Litige signalé à GoDirect.',en:'The renter disputes the '+en+' return ('+amount+'). Reported to GoDirect.'};
      if(!this.recordReservationUpdate(root,v,key,now,text)){failure=503;return;}
      const kind='cash.'+part+'.'+action;
      const host=String(req.headers.host||'').toLowerCase();
      queueNotification(root,{...(owner&&/^[a-z0-9-]+[.]godirect[.]fr$/.test(host)?{cashHost:host}:{}),kind,key:[type,assetId,bookingId,kind].join('|'),type,assetId,bookingId,actorId:uid,
        ownerId:v.ownerId,customerId:v.customerId,amount:minor/100,currency,...(action==='dispute'?{reason}:{})});
      return root;
    });
    if(!tx.committed||tx.missing)return res.status(failure).json({error:'cash_return_unavailable'});
    return res.json({ok:true});
  };
  adminCashHandover=async(req:Request,res:Response)=>{
    const scoped=await this.ownedBooking(req,res);if(!scoped)return;
    const uid=(scoped as any).actorId;
    if(uid!==scoped.booking.ownerId)return res.status(403).json({error:'financial_owner_required'});
    const p=z.object({action:z.enum(['receive','return_warranty','return_rent']),cashMinor:z.number().int().nonnegative().optional(),warrantyReceived:z.boolean().optional()}).parse(req.body);
    const at=new Date().toISOString();
    const result=await updateExisting(this.firebase.db.ref(scoped.path),(b:any)=>{
      if(!b||b.ownerId!==uid)return;
      if(b.plan){
        if(p.action!=='receive'||b.status!=='confirmed'||cancellationBlocksPayment(b)||b.externalReceipt||
          !b.acceptedOffer?.handoverAt||!b.workflow?.depositPaid||!b.plan.external||p.cashMinor!==b.plan.external)return;
        return advanceReservation({...b,externalReceipt:{minor:b.plan.external,receivedAt:at,receivedBy:uid},updatedAt:at});
      }
      if(b.paymentMode!=='cash')return;
      if(p.action==='receive'){
        if(b.status!=='confirmed'||cancellationBlocksPayment(b)||b.cashSettlement||(!b.platformBookingFee&&b.paymentCheckoutStartedAt)||!Number.isSafeInteger(p.cashMinor))return;
        const total=Math.round(Number(b.rentalAmount)*100),warranty=b.platformBookingFee||b.clickAndBoat?0:Math.round(Number(b.securityDeposit)*100),cash=p.cashMinor!;
        if(!Number.isSafeInteger(total)||!Number.isSafeInteger(warranty)||cash>total||(b.platformBookingFee||b.clickAndBoat)&&cash!==total||(warranty>0&&p.warrantyReceived!==true))return;
        return advanceReservation({...b,balanceAmount:(total-cash)/100,cashSettlement:{cashMinor:cash,warrantyMinor:warranty,receivedAt:at,receivedBy:uid},updatedAt:at});
      }
      return; // replaced by gdCashBack
    });
    if(!result.committed)return res.status(409).json({error:'cash_handover_unavailable'});
    return res.json(await reservationView(this.firebase,result.snapshot.val()));
  };
  // Called only after verifiedChargeAdmin has checked the platform administrator.
  platformTripFinance=async(req:Request,res:Response)=>{
    res.setHeader('Cache-Control','private, no-store');
    const {type,id,bookingId}=req.params;
    if(![type,id,bookingId].every(v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,160}$/.test(v))||
        !['boat','car','pool','parking','property'].includes(String(type)))
      return res.status(400).json({error:'invalid_booking_scope'});
    const [booking,asset]=await Promise.all([
      this.firebase.db.ref(['bookings',type,id,bookingId].join('/')).once('value'),
      this.firebase.db.ref(['assets',type,id,'ownerId'].join('/')).once('value')
    ]);
    const b=booking.val();
    if(!b||!b.ownerId||b.ownerId!==asset.val()||b.assetId!==id||b.assetType!==type||b.id!==bookingId)
      return res.status(404).json({error:'booking_not_found'});
    if(!b.plan){
      const cash=b.cashSettlement,offer=b.acceptedOffer;
      const payout:any=offer?await this.reservationOfferPayout(b):{};
      const fee=offer?.stripeFeeMinor??payout.offerPayout?.stripeFeeMinor;
      const net=offer?.ownerTransferMinor??payout.offerPayout?.ownerTransferMinor;
      return res.json({legacy:true,fee:fee??null,net:net??null,sent:offer?.state==='transferred',
        cash:cash?.receivedAt&&!cash.rentReturnedAt&&!b.cashReturns?.rent?cash.cashMinor??null:null});
    }
    const result=b.acceptedOffer&&await gdOwnerFinance(b,this.stripe);
    if(!result)return res.status(409).json({error:'finance_unavailable'});
    return res.json(result);
  };
  adminBookingGet=async(req:Request,res:Response)=>{
    const scoped=await this.ownedBooking(req,res);if(!scoped)return;
    if((scoped as any).actorId!==scoped.booking.ownerId)return res.json(conciergeBookingView({...await reservationView(this.firebase,scoped.booking),reviewEligible:false}));
    const b=scoped.booking;
    const [details,financial]=await Promise.all([
      this.reviewableBooking(b,'owner'),
      b.plan&&b.acceptedOffer?gdOwnerFinance(b,this.stripe).then(ownerFinance=>({ownerFinance})):this.reservationOfferPayout(b)
    ]);
    const view={...details,...financial,ownerHandoverAccess:true};
    if(view.status!=='pending'||!view.customerId||['guest','external'].includes(view.customerId))return res.json(view);
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{
      const data=await Promise.race([
        this.firebase.db.ref('backendfeedbacks').once('value').then(snap=>snap.val()),
        new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('renter_reviews_timeout')),1500);})
      ]);
      const reviews=renterReviewCards(data,view.customerId);
      return res.json({...view,renterReviews:reviews,renterRating:ratingSummary(reviews)});
    }catch{return res.json({...view,renterReviewsUnavailable:true});}
    finally{clearTimeout(timer);}
  };
  customerBookingPatch=async(req:Request,res:Response)=>req.body?.securityDepositChange
    ?this.changeSecurityDeposit(req,res,false):this.editReservation(req,res,false);
  adminBookingPatch=async(req:Request,res:Response)=>{
    if(req.body?.confirmOfferHandover!==undefined)return this.confirmReservationHandover(req,res);
    return req.body?.securityDepositChange?this.changeSecurityDeposit(req,res,true):this.editReservation(req,res,true);
  };

  private async confirmReservationHandover(req:Request,res:Response){
    const scoped=await this.ownedBooking(req,res);
    if(!scoped)return;
    const ownerId=(scoped as any).actorId;
    if(ownerId!==scoped.booking.ownerId)return res.status(403).json({error:'not_asset_owner'});
    const code=req.body.confirmOfferHandover;
    if(typeof code!=='string'||!/^\d{6}$/.test(code))return res.status(400).json({error:'booking_handover_code_invalid'});
    const now=Date.now();
    let outcome='booking_handover_unavailable';
    const result=await updateExisting(this.firebase.db.ref(scoped.path),b=>{
      const confirmation=confirmOfferHandover(b,ownerId,code,now);
      outcome=confirmation.outcome;
      return confirmation.booking;
    });
    if(!result.committed||outcome!=='ok')return res.status(409).json({error:outcome});
    return res.json({...await this.reviewableBooking(result.snapshot.val(),'owner'),ownerHandoverAccess:true});
  }

  private async changeSecurityDeposit(req:Request,res:Response,ownerAction:boolean){
    res.setHeader('Cache-Control','private, no-store');
    const {type,assetId,bookingId}=req.params;
    if(typeof type!=='string'||!['boat','car','parking','property','pool'].includes(type)||
        typeof assetId!=='string'||typeof bookingId!=='string'||
        !/^[-\w]+$/.test(assetId)||!/^[-\w]+$/.test(bookingId))return res.status(400).json({error:'invalid_booking_scope'});
    const actor=await this.authenticatedCustomer(req,res);
    if(!actor)return;
    if(!await matchesSite(this.firebase,String(req.headers.host||''),type,assetId))return res.status(404).json({error:'booking_not_found'});
    const input=ownerAction
      ?z.object({action:z.literal('propose'),amountMinor:z.number().int().min(0).max(100000000)}).safeParse(req.body.securityDepositChange)
      :z.object({action:z.enum(['accept','decline']),proposalId:z.string().uuid()}).safeParse(req.body.securityDepositChange);
    if(!input.success)return res.status(400).json({error:'invalid_security_deposit_change'});
    const path=this.bookingPath(type,assetId,bookingId),ref=this.firebase.db.ref(path);
    const booking=(await ref.once('value')).val();
    const actorField=ownerAction?'ownerId':'customerId';
    if(booking?.[actorField]!==actor.uid)return res.status(404).json({error:'booking_not_found'});
    const asset=await findAsset(this.firebase,assetId,type);
    if(booking.plan||!asset||asset.deletedAt||asset.ownerId!==booking.ownerId)return res.status(409).json({error:'security_deposit_change_unavailable'});
    const ledger=await bookingPayments(this.firebase,bookingId);
    if(ledger.some(row=>['security_deposit','security_payment'].includes(row.kind)&&row.status!=='canceled'))
      return res.status(409).json({error:'security_deposit_change_unavailable'});
    const data=input.data,now=new Date(),at=now.toISOString(),proposalId=randomUUID();
    const result=await updateExisting(ref,current=>{
      if(current[actorField]!==actor.uid||current.ownerId!==asset.ownerId||current.acceptedOffer?.state!=='paid'||
          current.workflow?.depositPaid!==true||current.workflow?.balancePaid!==true||
          current.workflow?.warrantyProvided||current.workflow?.warrantyProvidedProof||current.warrantyConsent||
          current.securityDepositCheckoutStartedAt||Object.values(current.checkoutOperations||{}).some(Boolean)||
          Object.keys(current.warrantyCharges||{}).length||cancellationBlocksPayment(current)||
          !['pending','confirmed'].includes(current.status)||Date.parse(current.startAt)<=now.getTime())return;
      if(data.action==='propose'){
        const currentMinor=Math.round(Number(current.securityDeposit)*100);
        if(data.amountMinor===currentMinor)return;
        return {...current,securityDepositProposal:{id:proposalId,amountMinor:data.amountMinor,previousMinor:currentMinor,status:'pending',proposedAt:at},updatedAt:at};
      }
      const proposal=current.securityDepositProposal;
      if(proposal?.status!=='pending'||proposal.id!==data.proposalId||
          proposal.previousMinor!==Math.round(Number(current.securityDeposit)*100))return;
      const decision={...proposal,status:data.action==='accept'?'accepted':'declined',respondedAt:at};
      if(data.action==='decline')return {...current,securityDepositProposal:decision,updatedAt:at};
      const securityDeposit=proposal.amountMinor/100;
      return advanceReservation({...current,securityDeposit,pricing:{...current.pricing,securityDeposit},securityDepositProposal:decision,updatedAt:at});
    });
    if(!result.committed)return res.status(409).json({error:'security_deposit_change_unavailable'});
    const view=await this.reviewableBooking(result.snapshot.val(),ownerAction?'owner':'client');
    return res.json(ownerAction?{...view,ownerHandoverAccess:true}:view);
  }

  private async editReservation(req:Request,res:Response,admin:boolean){
    let scoped:any;let uid='';
    if(admin){scoped=await this.ownedBooking(req,res);if(!scoped)return;uid=String(scoped.actorId);}
    else{
      const user=await this.authenticatedCustomer(req,res);if(!user)return;uid=user.uid;
      const {type,assetId,bookingId}=req.params;
      if(!['boat','car','parking','property','pool'].includes(String(type))||!/^[a-zA-Z0-9_-]+$/.test(String(assetId))||!/^[a-zA-Z0-9_-]+$/.test(String(bookingId)))return res.status(400).json({error:'invalid_booking_scope'});
      const path=this.bookingPath(String(type),String(assetId),String(bookingId));
      const booking=(await this.firebase.db.ref(path).once('value')).val();
      if(!booking||booking.customerId!==uid)return res.status(404).json({error:'booking_not_found'});
      const asset=await findAsset(this.firebase,String(assetId),String(type));
      if(!asset)return res.status(404).json({error:'asset_not_found'});
      scoped={asset,booking,path};
    }
    const common={customerName:z.string().min(1).max(200).optional(),customerPhone:z.string().max(80).optional(),comments:z.string().max(4000).optional(),
      startAt:z.string().optional(),endAt:z.string().optional(),additionalDriver:z.boolean().optional(),childSeat:z.boolean().optional(),
      pickupLocation:z.string().max(200).optional(),returnLocation:z.string().max(200).optional(),driverAge:z.number().int().min(18).max(100).optional(),licenseCountry:z.string().min(2).max(3).optional(),guests:z.number().int().min(1).optional(),vehiclePlate:z.string().max(80).optional()};
    const schema=admin?z.object({...common,customerEmail:z.string().email().optional(),status:z.enum(['pending','confirmed','cancelled']).optional(),rentalAmount:z.number().positive().optional(),bookingDeposit:z.number().nonnegative().optional(),securityDeposit:z.number().nonnegative().optional()}).strict():z.object(common).strict();
    const parsed=schema.safeParse(req.body);
    if(!parsed.success)return res.status(400).json({error:'invalid_booking_changes',details:parsed.error.issues});
    const p:any=parsed.data,old=scoped.booking,type=String(old.assetType);

    if((old.clickAndBoat||old.airbnb||old.externalBooking)&&(p.startAt!==undefined||p.endAt!==undefined||['rentalAmount','bookingDeposit','securityDeposit'].some(key=>p[key]!==undefined)))return res.status(409).json({error:'external_booking_terms_locked'});
    if(admin&&p.status==='cancelled')return res.status(409).json({error:'use_refund_cancellation_action'});
    if(cancellationBlocksPayment(old))return res.status(409).json({error:'cancellation_in_progress'});
    const expected=String(req.headers['if-match']||'');
    if(!expected)return res.status(428).json({error:'revision_required'});
    const startAt=p.startAt??old.startAt,endAt=p.endAt??old.endAt;
    if(!Number.isFinite(Date.parse(startAt))||!Number.isFinite(Date.parse(endAt))||Date.parse(endAt)<=Date.parse(startAt))return res.status(400).json({error:'invalid_booking_dates'});
    const datesChanged=Date.parse(startAt)!==Date.parse(old.startAt)||Date.parse(endAt)!==Date.parse(old.endAt);
    if(datesChanged&&old.customerId&&!['guest','external',old.ownerId].includes(old.customerId))
      return res.status(409).json({error:'date_change_request_required'});
    if(datesChanged&&!validBookingDates(startAt,endAt))return res.status(400).json({error:'invalid_booking_dates'});
    const carFields=['additionalDriver','childSeat','pickupLocation','returnLocation','driverAge','licenseCountry'];
    if(type!=='car'&&carFields.some(k=>p[k]!==undefined))return res.status(400).json({error:'car_only_fields'});
    if(p.guests!==undefined&&type==='car')return res.status(400).json({error:'invalid_resource_fields'});
    const capacity=type==='property'?propertyGuestCapacity(scoped.asset):Number(scoped.asset?.properties?.guests||scoped.asset?.pool?.capacity||scoped.asset?.capacity||999);
    if(p.guests!==undefined&&capacity!==null&&p.guests>capacity)return res.status(400).json({error:'too_many_guests',maxGuests:capacity});
    const extras={...(old.extras||{}),additionalDriver:p.additionalDriver??old.extras?.additionalDriver??false,childSeat:p.childSeat??old.extras?.childSeat??false};
    const extrasChanged=type==='car'&&(extras.additionalDriver!==!!old.extras?.additionalDriver||extras.childSeat!==!!old.extras?.childSeat);
    const moneyChanged=['rentalAmount','bookingDeposit','securityDeposit'].some(k=>p[k]!==undefined&&Number(p[k])!==Number(old[k]));
    const priceChanged=datesChanged||extrasChanged||moneyChanged;
    const ledger=priceChanged?await bookingPayments(this.firebase,String(old.id)):[];
    const view=await reservationView(this.firebase,old);
    const changes:any={};
    for(const key of ['customerName','customerPhone','comments',...(admin?['customerEmail']:[])])if(p[key]!==undefined)changes[key]=p[key];
    if(datesChanged){changes.startAt=startAt;changes.endAt=endAt;}
    const rental={...(old.rental||{})};
    for(const key of ['pickupLocation','returnLocation','driverAge','licenseCountry','guests','vehiclePlate'])if(p[key]!==undefined)rental[key]=p[key];
    if(Object.keys(rental).length)changes.rental=rental;
    if(type==='car')changes.extras=extras;
    if(priceChanged){
      if(['cancelled','rejected','completed'].includes(old.status))return res.status(409).json({error:'booking_closed'});
      if(old.cashSettlement||old.paymentCheckoutStartedAt||ledger.length||view.financialReviewRequired||view.workflow?.depositPaid||view.workflow?.warrantyProvided||view.workflow?.balancePaid)return res.status(409).json({error:'financial_changes_locked'});
      let pricing=datesChanged||extrasChanged?(type==='car'?this.carPrice(scoped.asset,startAt,endAt,extras.additionalDriver,extras.childSeat):this.resourcePrice(scoped.asset,startAt,endAt,type as any)):{...(old.pricing||{}),rentalAmount:Number(old.rentalAmount),bookingDeposit:Number(old.bookingDeposit),securityDeposit:Number(old.securityDeposit)};
      for(const key of ['rentalAmount','bookingDeposit','securityDeposit'])if(p[key]!==undefined)pricing[key]=p[key];
      if(old.platformBookingFee)pricing.bookingDeposit=bookingFee(pricing.rentalAmount);
      else if(old.paymentMode==='cash'||old.platformRental)pricing.bookingDeposit=0;
      pricing=this.validatePrice(pricing);
      Object.assign(changes,{pricing,rentalAmount:pricing.rentalAmount,bookingDeposit:pricing.bookingDeposit,securityDeposit:pricing.securityDeposit,balanceAmount:old.platformBookingFee?pricing.rentalAmount:Math.round(Math.max(0,pricing.rentalAmount-pricing.bookingDeposit)*100)/100});
    }
    if(old.platformRental&&datesChanged&&!platformRentalPilot(String(startAt),String(endAt),old.platformRental.handoverV1===true))return res.status(409).json({error:'platform_rental_duration_not_available'});
    let failure='booking_changed_reload_required';
    const changeMessageKey=this.firebase.db.ref('messageMessages').push().key;
    const acceptanceKey=admin&&p.status==='confirmed'?this.firebase.db.ref('messageMessages').push().key:null;
    const parent=this.bookingPath(type,String(old.assetId));
    const result=await updateExisting((this.firebase.gd9Root?.('bookings.service.ts:1104')??this.firebase.db.ref()),(root:any)=>{
      if(admin&&(!assetPermission(root,uid,type,String(old.assetId),'bookings',scoped.actorClaims)||root.assets?.[type]?.[String(old.assetId)]?.ownerId!==old.ownerId)){failure='not_asset_owner';return;}const rows=root?.bookings?.[type]?.[String(old.assetId)];
      failure='booking_changed_reload_required';
      if((datesChanged||admin&&p.status==='confirmed'&&old.status==='pending')&&blocked(root.assets?.[type]?.[old.assetId],startAt,endAt)){failure='asset_unavailable';return;}
      const current=rows?.[old.id];
      if(cancellationBlocksPayment(current)){failure='cancellation_in_progress';return;}
      if(!current||String(current.updatedAt||current.createdAt||'')!==expected||(admin?current.ownerId!==scoped.asset.ownerId:current.customerId!==uid))return;
      if(!admin&&['cancelled','rejected','completed'].includes(current.status)){failure='booking_closed';return;}
      if(priceChanged&&(current.acceptedOffer||current.cashSettlement||current.paymentCheckoutStartedAt)){failure='financial_changes_locked';return;}
      if(datesChanged&&Object.values(rows).some((b:any)=>b.id!==old.id&&!['cancelled','rejected'].includes(b.status)&&Date.parse(b.startAt)<Date.parse(endAt)&&Date.parse(b.endAt)>Date.parse(startAt))){failure='asset_unavailable';return;}
      let next:any={...current,...changes,updatedAt:new Date(Math.max(Date.now(),Date.parse(current.updatedAt||current.createdAt||'')+1||0)).toISOString()};
      if(!view.financialReviewRequired)next.workflow={...(current.workflow?.version===25?current.workflow:view.workflow)};
      if(next.workflow?.version===25){
        if(datesChanged&&next.workflow.origin==='customer')next.workflow={...next.workflow,adminApproved:false};
        if(admin&&p.status==='confirmed'&&current.status==='pending'&&(current.workflow?.adminApproved!==true||!current.workflow?.approvedAt&&next.workflow.origin==='admin'))next.workflow={...next.workflow,adminApproved:true,approvedAt:next.updatedAt};
        if(admin&&p.status==='pending')next.workflow={...next.workflow,adminApproved:next.workflow.origin==='admin'};
        next=advanceReservation(next);
      }
      const ownerApproved=!!acceptanceKey&&next.workflow?.approvedAt===next.updatedAt&&current.workflow?.approvedAt!==next.workflow.approvedAt&&['pending','confirmed'].includes(next.status);
      if(ownerApproved&&acceptanceKey){
        recordBookingAcceptance(root,next,acceptanceKey,Date.parse(next.updatedAt));
      }
      queueBookingChange(root,current,next,ownerApproved?uid:undefined);
      if(Object.keys(changes).some(key=>JSON.stringify(current[key])!==JSON.stringify(next[key]))){
        const threadId=this.recordReservationUpdate(root,next,changeMessageKey,Date.parse(next.updatedAt),{
          fr:'Les informations de la réservation ont été modifiées. Consultez le détail de la réservation.',
          en:'The booking details were updated. Open the booking to see the changes.'
        });
        if(!threadId&&next.customerId&&!['guest','external',next.ownerId].includes(next.customerId)&&!next.externalBooking&&!next.airbnb&&!next.clickAndBoat){
          failure='message_unavailable';return;
        }
        queueNotification(root,{cashHost:String(req.headers.host||'').toLowerCase(),...(threadId?{threadId}:{}),
          key:next.id+'|'+next.updatedAt,kind:'booking.updated',type:String(type),assetId:String(old.assetId),
          bookingId:next.id,ownerId:next.ownerId,customerId:next.customerId,actorId:uid});
      }
      root.bookings[type][String(old.assetId)]={...rows,[old.id]:next};root.managementAudit??={};root.managementAudit['edit_'+old.id+'_'+Date.parse(next.updatedAt)]={actorId:uid,ownerId:current.ownerId,assetType:type,assetId:old.assetId,bookingId:old.id,action:'booking.edit',at:next.updatedAt};return root;
    });
    if(result.missing)return res.status(404).json({error:'booking_not_found'});
    if(!result.committed)return res.status(409).json({error:failure});
    const updated=await reservationView(this.firebase,result.snapshot.child('bookings/'+type+'/'+old.assetId+'/'+old.id).val());return res.json(admin&&uid!==old.ownerId?conciergeBookingView(updated):updated);
  }
  adminBookingDelete=async(req:Request,res:Response)=>this.cancelReservation(req,res,true);
  adminCancellationReconcile=async(req:Request,res:Response)=>this.cancelReservation(req,res,false);
  private async cancelReservation(req:Request,res:Response,initiate:boolean){
    const scoped=await this.ownedBooking(req,res);if(!scoped)return;
    if((scoped as any).actorId!==scoped.booking.ownerId)return res.status(403).json({error:'financial_owner_required'});
    if(scoped.booking.clickAndBoat||scoped.booking.airbnb||scoped.booking.externalBooking)return res.status(409).json({error:'external_cancellation_required'});
    if(!this.cancellations)return res.status(503).json({error:'cancellation_service_unavailable'});
    const policy=req.query.depositPolicy;
    if(initiate&&policy!==undefined&&policy!=='keep'&&policy!=='refund')return res.status(400).json({error:'invalid_deposit_policy'});
    const booking=await this.cancellations.run(scoped.path,String(scoped.booking.ownerId),initiate,policy==='refund'?'refund':'keep',req.query.cancelAsOwner==='1',String(req.headers.host||'').toLowerCase());
    return res.status(booking.cancellation?.status==='completed'?200:202).json(await reservationView(this.firebase,booking));
  }
  assetBookings=async(req:Request,res:Response)=>{
    const {type,assetId}=req.params;
    if(typeof type !== 'string' || !['boat','car','parking','property','pool'].includes(type)) return res.status(400).json({error:'invalid_asset_type'});
    if(typeof assetId !== 'string' || !assetId) return res.status(400).json({error:'invalid_asset_id'});
    const asset=await findAsset(this.firebase,assetId);
    if(!asset || asset.assetType!==type) return res.status(404).json({error:'asset_not_found'});
    // Production MUST authenticate and authorize the owner before exposing customer PII.
    // Refuse access until a verified authorization layer is wired to this endpoint.
    return res.status(403).json({error:'owner_auth_required'});
  };
}

function propertyGuestCapacity(asset:any):number|null{
  for(const value of [asset?.properties?.guests,asset?.properties?.capacity,asset?.capacity]){
    const count=Number(value);
    if(Number.isSafeInteger(count)&&count>0)return count;
  }
  return null;
}

// GoDirect Focus 6c active categories
