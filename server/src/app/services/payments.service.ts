import {advanceReservation} from './reservation-workflow.js';
import {reservationViewFromLedger} from './reservation-compatibility.js';
import {offerEnabled} from './booking-offer.js';
import {matchesSite} from './portal-sites.js';
import {domainAssetId} from './asset-domain.js';
import {PLATFORM_BOOKING_ACCOUNT,stripeBookingOptions} from './booking-fee-policy.js';
import {stripeReturnOrigin} from './stripe-return-origin.js';
import {connectedCustomer} from './connected-customer.js';
import { randomUUID } from 'node:crypto';
import {bookingPaymentApproved} from './reservation-workflow.js';
import { cancellationBlocksPayment } from './cancellation.service.js';
import { ownerStripeTestMode, ownerStripeAccountId, assertOwnerTestAccount } from './owner-stripe-mode.js';
import { updateExisting } from './existing-transaction.js';
import { ensureReservationWorkflow, bookingPayments } from './reservation-compatibility.js';
import { findAsset } from './asset-paths.service.js';
import { Request, Response } from 'express';
import { z } from 'zod';
import { FirebaseService } from './firebase.service.js';
import { StripeService } from './stripe.service.js';
import { requireUser } from './stripe-auth.service.js';

// A supervised card entry pays only the same online balance as the renter checkout.
function gdOnlineDeskBalance(v:any):boolean{
  if(!v || v.platformBookingFee!==true || v.paymentMode!=='online' || v.platformRental ||
     v.clickAndBoat || v.externalBooking || v.airbnb || v.cashSettlement || v.financialReviewRequired ||
     cancellationBlocksPayment(v) || !['confirmed','completed'].includes(v.status) ||
     v.workflow?.version!==25 || !bookingPaymentApproved(v) || v.paymentStatus==='paid' ||
     v.workflow.balancePaid || v.workflow.balancePaidProof ||
     (Number(v.bookingDeposit)!==0 && v.workflow.depositPaid!==true) ||
     (Number(v.securityDeposit)!==0 && v.workflow.warrantyProvided!==true))return false;
  const minor=Math.round(Number(v.balanceAmount)*100);
  if(!Number.isSafeInteger(minor)||minor<=0)return false;
  if(!v.plan)return !v.acceptedOffer && minor===Math.round(Number(v.rentalAmount)*100);
  const offer=v.acceptedOffer;
  const early=ownerStripeTestMode() && v.stripeMode==='test' && v.status==='confirmed' &&
    offer?.state==='paid' && !!offer.paidIntentId && offer.paidIntentId===v.workflow.depositPaidProof?.intentId &&
    offerEnabled(v.assetId,v.plan.atBooking) && !v.gdPayoutHold;
  return v.plan.online===minor && (!!offer?.handoverAt || early) &&
    !v.acceptedOffer.incident && v.workflow.depositPaid===true;
}
function gdDeskBalance(v:any){
  if(gdOnlineDeskBalance(v))return true;
  const cash=v?.cashSettlement;
  return !!cash?.receivedAt && !cash.rentReturnedAt && v.paymentMode==='cash' &&
    !v.platformBookingFee && !v.platformRental && !v.acceptedOffer && !v.plan && !v.clickAndBoat &&
    !v.externalBooking && !v.airbnb && !v.financialReviewRequired && !cancellationBlocksPayment(v) &&
    ['confirmed','completed'].includes(v.status) && v.workflow?.version===25 &&
    Number.isSafeInteger(cash.cashMinor) && cash.cashMinor>=0 && Number(v.bookingDeposit)===0 &&
    Math.round(Number(v.rentalAmount)*100)-cash.cashMinor===Math.round(Number(v.balanceAmount)*100) &&
    Number(v.balanceAmount)>0;
}
const schema=z.object({gdDesk:z.object({qr:z.boolean().optional(),type:z.enum(['boat','car','parking','property','pool']),assetId:z.string().regex(/^[a-zA-Z0-9_-]+$/),minor:z.number().int().positive(),currency:z.string().regex(/^[A-Za-z]{3}$/)}).strict().optional(),reconcileHostedFee:z.literal(true).optional(),returnOrigin:z.string().optional(),cancelHostedFee:z.string().uuid().optional(),bookingId:z.string().regex(/^[a-zA-Z0-9_-]+$/),kind:z.enum(['booking_deposit','balance','security_deposit','security_payment'])});
export class PaymentsService {
  config=async(_req:Request,res:Response)=>{
    ownerStripeTestMode();
    const publishableKey=String(process.env.STRIPE_PUBLISHABLE_KEY||'').trim();
    if(!publishableKey) return res.status(503).json({error:'stripe_publishable_key_not_configured'});
    return res.json({publishableKey,mode:publishableKey.startsWith('pk_live_')?'live':'test',directCharges:true,goDirectCommissionPercent:0});
  };

  constructor(private readonly firebase: FirebaseService,private readonly stripeSvc: StripeService) {}

  // Read only existing Stripe objects. No charge, confirmation or capture here.
  reconcileDeposit=async(req:Request,res:Response)=>{
    res.setHeader('Cache-Control','private, no-store');
    const uid=await requireUser(req,this.firebase);
    const key=z.string().regex(/^[-a-zA-Z0-9_]{1,180}$/);
    const input=z.object({type:z.enum(['boat','car','property','parking','pool']),assetId:key,bookingId:key,qrAttempt:z.string().uuid().optional(),cancelBalance:z.string().uuid().optional(),kind:z.enum(['booking_deposit','security_deposit','balance']).optional()}).strict().safeParse(req.body);
    if(!input.success)return res.status(400).json({error:'invalid_booking_scope'});
    const {type,assetId,bookingId,kind='booking_deposit'}=input.data;
    const deposit=kind==='booking_deposit',setup=kind==='security_deposit';
    const field=deposit?'depositPaid':setup?'warrantyProvided':'balancePaid';
    const price=deposit?'bookingDeposit':setup?'securityDeposit':'balanceAmount';
    const path='bookings/'+type+'/'+assetId+'/'+bookingId;
    const ref=this.firebase.db.ref(path);
    const b=(await ref.once('value')).val();
    const denied=()=>res.status(404).json({error:'booking_not_found'});
    const review=()=>res.status(409).json({error:'deposit_review_required'});
    const reply=(state:string)=>res.json({state});
    if(!b||b.id!==bookingId||b.assetId!==assetId||b.assetType!==type||!b.ownerId||
       (uid!==b.ownerId&&uid!==b.customerId))return denied();
    if(!await matchesSite(this.firebase,String(req.headers.host||''),type,assetId))return denied();
    const asset=await findAsset(this.firebase,assetId,type);
    if(!asset||asset.deletedAt||asset.ownerId!==b.ownerId)return denied();
    const mode=String(process.env.STRIPE_SECRET_KEY||'').startsWith('sk_test_')?'test':'live';
    const eligible=(v:any)=>v&&(['pending','confirmed'].includes(v.status)||kind==='balance'&&v.status==='completed')&&!v.airbnb&&!v.externalBooking&&!v.clickAndBoat&&
      !v.financialReviewRequired&&!cancellationBlocksPayment(v)&&(!v.stripeMode||v.stripeMode===mode);
    if(!eligible(b)||!(Number(b[price])>0))return review();
    const paid=b.workflow?.[field]===true,prior=b.workflow?.[field+'Proof'];
    if(paid&&(!prior?.intentId||prior.source!=='stripe_retrieve'||b.paymentMessages?.[prior.intentId]))return reply('confirmed');
    if(input.data.qrAttempt){
      if(kind!=='balance'||uid!==b.ownerId)return denied();
      if(b.hostedBalance?.attempt!==input.data.qrAttempt||b.hostedBalance?.role!=='qr')return reply('expired');
      return reply(await this.stripeSvc.syncHostedBalance(path,b,input.data.cancelBalance));
    }
    if(kind==='balance'&&b.hostedBalance){
      const cancel=b.hostedBalance.role===(uid===b.ownerId?'admin/reservations':'my-bookings')?input.data.cancelBalance:undefined;
      return reply(await this.stripeSvc.syncHostedBalance(path,b,cancel));
    }
    if(deposit&&b.platformBookingFee){
      if(b.workflow?.version!==25||b.stripeMode!==mode)return review();
      if(!b.hostedBookingFee?.sessionId)return reply('missing');
      return reply(await this.stripeSvc.reconcileHostedFee(path,b)?'confirmed':'pending');
    }
    if((!setup&&(b.platformRental||deposit&&b.acceptedOffer||b.paymentMode==='cash'&&!(kind==='balance'&&gdDeskBalance(b))))||(!deposit&&b.workflow?.version!==25))return review();
    const platform=b.platformBookingFee===true&&(setup||kind==='balance'&&b.gdBalancePlatform===true);
    const consent=(v:any)=>v.warrantyConsent;
    if(setup&&!consent(b)?.intentId)return reply('missing');
    const records=await bookingPayments(this.firebase,bookingId);
    const candidates=records.filter(r=>r.kind===kind&&r.status!=='canceled'&&(!setup||r.stripePaymentIntentId===consent(b).intentId));
    if(!candidates.length)return reply('missing');
    if(candidates.length!==1)return review();
    const r=candidates[0],id=String(r.stripePaymentIntentId||r.id||'');
    const account=String(r.stripeConnectedAccountId||'');
    const expected=Math.round(Number(b[price])*100),currency=String(b.currency||'').toLowerCase();
    if(!(setup?/^seti_[a-zA-Z0-9]+$/:/^pi_[a-zA-Z0-9]+$/).test(id)||(platform?account!==PLATFORM_BOOKING_ACCOUNT:!/^acct_[a-zA-Z0-9]+$/.test(account))||
       (paid&&(prior.intentId!==id||prior.accountId!==account))||
       (!deposit&&(r.bookingPath!==path||r.customerUid!==b.customerId||!r.stripeCustomerId||r.stripeMode!==mode))||
       (setup&&(consent(b).acceptedBy!==b.customerId||consent(b).limitMinor!==expected||consent(b).currency!==currency||
         consent(b).version!==(platform?'gd-platform-warranty-v1':'gd-warranty-v1')))||!Number.isSafeInteger(expected)||
       expected<=0||!currency||r.bookingId!==bookingId||r.ownerId!==b.ownerId||r.assetId!==assetId||
       (r.bookingPath&&r.bookingPath!==path)||(r.customerUid&&r.customerUid!==b.customerId)||
       (!platform&&b.stripeConnectedAccountId&&b.stripeConnectedAccountId!==account)||(r.stripeMode&&r.stripeMode!==mode)||
       Math.round(Number(r.amount)*100)!==expected||String(r.currency).toLowerCase()!==currency)return review();
    const owner=(await this.firebase.db.ref('owners/'+b.ownerId).once('value')).val();
    if(owner?.uid!==b.ownerId||(!platform&&ownerStripeAccountId(owner)!==account))return review();
    const opts={...stripeBookingOptions(account),timeout:7000,maxNetworkRetries:0};
    const pi=setup?await this.stripeSvc.stripe.setupIntents.retrieve(id,{},opts):
      await this.stripeSvc.stripe.paymentIntents.retrieve(id,{expand:['latest_charge']},opts);
    const m=pi.metadata;
    if(pi.id!==id||pi.livemode!==(mode==='live')||('amount' in pi&&(pi.amount!==expected||pi.currency!==currency))||
       m?.platform!=='godirect'||m.kind!==kind||(kind==='balance'&&platform&&(m.gdBalancePlatform!=='1'||b.plan?.online!==expected))||(m.paymentScope==='platform_booking')!==platform||
       m.bookingId!==bookingId||m.ownerId!==b.ownerId||m.assetId!==assetId||
       (m.bookingPath?m.bookingPath!==path:!!r.bookingPath)||
       (r.stripeCustomerId&&r.stripeCustomerId!==(typeof pi.customer==='string'?pi.customer:pi.customer?.id)))return review();
    if(pi.status!=='succeeded')return reply(pi.status==='processing'?'processing':'pending');
    const method=typeof pi.payment_method==='string'?pi.payment_method:pi.payment_method?.id;
    if('amount_received' in pi){
    const charge=pi.latest_charge;
    if(setup||pi.amount_received!==expected||!charge||typeof charge==='string'||!charge.paid||!charge.captured||
       charge.amount_captured!==expected||charge.currency!==currency||charge.refunded||charge.amount_refunded!==0||charge.disputed)return review();
    }else if(!setup||!method||pi.usage!=='off_session')return review();
    const stamp=new Date().toISOString();
    const legacy=b.workflow?.version!==25;
    const baseline=legacy?reservationViewFromLedger(b,records.filter(x=>x!==r)):null;
    if(legacy&&(baseline.financialReviewRequired||b.workflow?.depositPaidProof))return review();
    const saved=paid?{committed:true}:await updateExisting(ref,(v:any)=>{
      if(!eligible(v)||kind==='balance'&&v.paymentMode==='cash'&&!gdDeskBalance(v)||v.workflow?.version!==b.workflow?.version||v.workflow?.[field]||v.workflow?.[field+'Proof']||
         (setup&&JSON.stringify(consent(v))!==JSON.stringify(consent(b)))||
         ['id','assetId','assetType','ownerId','customerId','currency',price,'stripeConnectedAccountId',
          'paymentMode','platformBookingFee','updatedAt','status'].some(k=>v[k]!==b[k]))return;
      const workflow=legacy?baseline.workflow:v.workflow;
      const next=advanceReservation({...v,workflow:{...workflow,[field]:true,[field+'Proof']:{
        kind,...(setup?{paymentMethodId:method,customerId:r.stripeCustomerId}:{}),intentId:id,accountId:account,source:'stripe_retrieve',verifiedAt:stamp}},updatedAt:stamp});
      if(v.status==='confirmed'&&next.status!=='confirmed')return;
      return next;
    });
    if(!saved.committed){
      const live=(await ref.once('value')).val();
      if(live?.workflow?.[field+'Proof']?.intentId!==id||!live.workflow[field])return review();
    }
    // Preserve actual webhook event IDs. Older records may use a random Firebase key.
    const direct=this.firebase.db.ref('payments/'+id);
    let ledger=direct;
    if(!r.bookingPath&&!(await direct.once('value')).val()){
      const matches=await this.firebase.db.ref('payments').orderByChild('stripePaymentIntentId').equalTo(id).once('value');
      matches.forEach(child=>{if(child.val()?.bookingId===bookingId)ledger=child.ref;});
    }
    await updateExisting(ledger,(old:any)=>{
      if(old.bookingId!==bookingId||old.ownerId!==b.ownerId||old.stripeConnectedAccountId!==account||
         (old.stripePaymentIntentId||old.id)!==id||old.kind!==kind||!['processing','requires_action','requires_payment_method','requires_confirmation','requires_capture'].includes(old.status))return;
      return {...old,status:'succeeded',stripeCheckedAt:stamp,updatedAt:stamp};
    });
    try{await this.stripeSvc.notifyRetrievedPayment(path,pi,kind);}
    catch{console.error('[GoDirect] payment notification retry required',bookingId,kind);
      return res.json({state:'confirmed',notificationRetry:true});}
    return reply('confirmed');
  };
  checkout=async(req:Request,res:Response)=>{
    const actor=await requireUser(req,this.firebase);
    const p=schema.parse(req.body),desk=p.gdDesk;
    let bookingPath='bookings/'+p.bookingId;
    const permitted=(v:any)=>!!desk && v?.ownerId===actor && v.id===p.bookingId && v.assetId===desk.assetId &&
      v.assetType===desk.type && gdDeskBalance(v) && !v.workflow?.balancePaid && !v.workflow?.balancePaidProof &&
      typeof v.customerId==='string' && /^[a-zA-Z0-9_-]+$/.test(v.customerId) &&
      !['guest','external',actor].includes(v.customerId) && Math.round(v.balanceAmount*100)===desk.minor &&
      String(v.currency).toLowerCase()===desk.currency.toLowerCase();
    let b:any;
    if(desk){
      res.setHeader('Cache-Control','private, no-store');
      if(p.kind!=='balance'||p.reconcileHostedFee||p.cancelHostedFee)return res.status(400).json({error:'invalid_booking_scope'});
      bookingPath='bookings/'+desk.type+'/'+desk.assetId+'/'+p.bookingId;
      b=(await this.firebase.db.ref(bookingPath).once('value')).val();
      if(!permitted(b)||!await matchesSite(this.firebase,String(req.headers.host||''),desk.type,desk.assetId))
        return res.status(404).json({error:'booking_not_found'});
    }else{
      const uid=actor;
      b=(await this.firebase.db.ref(`bookings/${p.bookingId}`).once('value')).val();
    if(!b){
      for(const type of ['boat','car','parking','property','pool']) { const index=(await this.firebase.db.ref(`bookingsByCustomer/${uid}/${type}/${p.bookingId}`).once('value')).val(); if(typeof index==='string' && /^bookings\/(boat|car|parking|property|pool)\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(index)) { b=(await this.firebase.db.ref(index).once('value')).val(); if(b){bookingPath=index;break;} } }
    }

    }
    const uid=desk?b.customerId:actor;
    if(!b)return res.status(404).json({error:'booking_not_found'});
    if(![b.customerId,b.userId,b.customerUid].includes(uid)) return res.status(403).json({error:'booking_access_denied'});
    b=await ensureReservationWorkflow(this.firebase,bookingPath);
    if(!b)return res.status(404).json({error:'booking_not_found'});
    if(desk&&(!permitted(b)||b.customerId!==uid))return res.status(409).json({error:'booking_changed_reload_required'});
    if(p.reconcileHostedFee){
      res.setHeader('Cache-Control','private, no-store');
      if(p.kind!=='booking_deposit'||b.platformBookingFee!==true||b.id!==p.bookingId)return res.status(400).json({error:'invalid_booking_scope'});
      if(!await matchesSite(this.firebase,String(req.headers.host||''),b.assetType,b.assetId))return res.status(404).json({error:'booking_not_found'});
      if(b.workflow?.depositPaid)return res.json({confirmed:true});
      if(b.hostedBookingFee?.uid!==uid)return res.json({confirmed:false});
      return res.json({confirmed:await this.stripeSvc.reconcileHostedFee(bookingPath,b)});
    }
    // Reconciliation and expiration of an existing session do not create a payment.
    if(!p.cancelHostedFee&&!bookingPaymentApproved(b))
      return res.status(409).json({error:'owner_approval_required'});
    if(p.kind==='security_deposit'&&b.securityDepositProposal?.status==='pending')return res.status(409).json({error:'security_deposit_proposal_pending'});
    // Keep an early checkout on the same Stripe account even if handover occurs while Elements is open.
    const deferred=p.kind==='balance'&&!!b.plan&&(!b.acceptedOffer?.handoverAt||b.gdBalancePlatform===true);
    if(deferred&&(!ownerStripeTestMode()||b.stripeMode!=='test'||b.customerId!==uid||!gdOnlineDeskBalance(b)))
      return res.status(409).json({error:'balance_payment_not_available'});
    const platform=b.platformBookingFee===true&&(deferred||p.kind==='booking_deposit'||p.kind==='security_deposit');
    if((b.platformBookingFee||b.clickAndBoat)&&p.kind==='security_payment')return res.status(409).json({error:'security_payment_disabled'});
    if(b.platformBookingFee&&p.kind==='balance'&&(b.paymentMode==='cash'||!['confirmed','completed'].includes(b.status)))return res.status(409).json({error:'balance_payment_not_available'});
    if(platform&&!process.env.STRIPE_PLATFORM_BOOKING_WEBHOOK_SECRET)return res.status(503).json({error:'platform_booking_webhook_not_configured'});
    if(b.platformRental&&p.kind!=='security_deposit'&&!(b.platformRental.handoverV1&&p.kind==='booking_deposit'))return res.status(409).json({error:'platform_rental_authorization_required'});
    if(!platform&&b.paymentMode==='cash'&&!(b.clickAndBoat&&p.kind==='security_deposit')&&(p.kind!=='balance'||!b.cashSettlement||b.cashSettlement.rentReturnedAt))return res.status(409).json({error:'cash_handover_required'});
    if(cancellationBlocksPayment(b))return res.status(409).json({error:'cancellation_in_progress'});
    if(b.financialReviewRequired)return res.status(409).json({error:'legacy_payment_review_required'});
    if((['cancelled','rejected'].includes(b.status)||(b.status==='completed'&&p.kind!=='balance')))return res.status(409).json({error:'booking_closed'});
    const stripeMode=String(process.env.STRIPE_SECRET_KEY||'').startsWith('sk_test_')?'test':'live';
    if(b.stripeMode&&b.stripeMode!==stripeMode)return res.status(409).json({error:'booking_stripe_mode_mismatch'});
    const proof=p.kind==='booking_deposit'?'depositPaid':p.kind==='balance'?'balancePaid':'warrantyProvided';
    if(b.workflow?.[proof])return res.status(409).json({error:'already_completed'});
    const asset=await findAsset(this.firebase,b.assetId,b.assetType);
    if(!asset || !asset.ownerId || desk&&asset.deletedAt) return res.status(409).json({error:'asset_owner_missing'});
    // Resolve payment destination from the current asset, never from a client amount or stale booking owner.
    const canonicalOwnerId=String(asset.ownerId);
    if(canonicalOwnerId!==String(b.ownerId))return res.status(409).json({error:'booking_owner_changed_review_required'});
    const owner=(await this.firebase.db.ref(`owners/${canonicalOwnerId}`).once('value')).val();
    if(!owner || owner.uid!==canonicalOwnerId) return res.status(409).json({error:'owner_profile_invalid'}); const accountId=platform?PLATFORM_BOOKING_ACCOUNT:ownerStripeAccountId(owner); if(!accountId)return res.status(409).json({error:ownerStripeTestMode()?'owner_stripe_test_not_connected':'owner_stripe_not_connected'});
    if(!platform&&b.stripeConnectedAccountId&&b.stripeConnectedAccountId!==accountId)return res.status(409).json({error:'booking_stripe_account_mismatch'});
    if(!platform){
      const account=await this.stripeSvc.stripe.accounts.retrieve(accountId);
      if(ownerStripeTestMode())assertOwnerTestAccount(account,canonicalOwnerId);
      if((account as any).deleted || !(account as any).charges_enabled) return res.status(409).json({error:ownerStripeTestMode()?'stripe_test_account_not_ready':'owner_stripe_charges_not_enabled'});
    }
    if((b.acceptedOffer||b.plan)&&p.kind==='balance'&&(!b.plan||!gdOnlineDeskBalance(b)))return res.status(409).json({error:'booking_offer_total_required'});
    const combined=!!b.acceptedOffer&&p.kind==='booking_deposit';
    let payoutAccount='';
    if((combined||deferred)&&!p.cancelHostedFee){
      const totalMinor=(b.plan?.atBooking??Math.round((Number(b.rentalAmount)+Number(b.bookingDeposit))*100));
      if(!offerEnabled(b.assetId,totalMinor))return res.status(503).json({error:'booking_offer_not_enabled'});
      payoutAccount=ownerStripeAccountId(owner);
      if(!payoutAccount)return res.status(409).json({error:ownerStripeTestMode()?'owner_stripe_test_not_connected':'owner_stripe_not_connected'});
      const destination=await this.stripeSvc.stripe.accounts.retrieve(payoutAccount);
      if(ownerStripeTestMode())assertOwnerTestAccount(destination,canonicalOwnerId);
      if(destination.capabilities?.transfers!=='active')return res.status(409).json({error:'owner_stripe_transfers_not_enabled'});
    }
    const amount=combined?(b.plan?.atBooking??Math.round((Number(b.rentalAmount)+Number(b.bookingDeposit))*100))/100:p.kind==='booking_deposit'?b.bookingDeposit:p.kind==='balance'?b.balanceAmount:b.securityDeposit; if(!Number.isFinite(Number(amount)) || Number(amount)<=0) return res.status(400).json({error:'invalid_amount'});
    const hosted=platform&&p.kind==='booking_deposit';
    if(p.cancelHostedFee){
      const flow=b.hostedBookingFee;
      if(!hosted||flow?.attempt!==p.cancelHostedFee||flow.uid!==uid||!flow.sessionId)return res.json({released:false});
      const sessions=this.stripeSvc.stripe.checkout.sessions;
      let session=await sessions.retrieve(flow.sessionId);
      if(session.status==='open'){
        try{session=await sessions.expire(session.id);}
        catch(error){session=await sessions.retrieve(session.id);if(session.status==='open')throw error;}
      }
      if(session.status!=='expired')return res.json({released:false});
      await updateExisting(this.firebase.db.ref(bookingPath),current=>{
        if(current.hostedBookingFee?.attempt!==flow.attempt)return;
        const checkoutOperations={...current.checkoutOperations};
        delete checkoutOperations.hostedBookingFee;
        return {...current,checkoutOperations};
      });
      return res.json({released:true});
    }
    const existing=await bookingPayments(this.firebase,String(b.id));
    if(existing.some(r=>r.status!=='canceled'&&(!b.platformBookingFee||r.kind===p.kind)&&r.stripeConnectedAccountId&&r.stripeConnectedAccountId!==accountId))return res.status(409).json({error:'booking_stripe_account_mismatch'});
    const idempotencyScope=ownerStripeTestMode()?`${accountId}:${b.id}`:String(b.id);
    let attempt=0;
    for(const r of existing){if(r?.kind===p.kind&&r?.status==='succeeded')return res.status(409).json({error:'already_completed'});if(r?.kind===p.kind&&r?.status==='canceled')attempt++;}
    const operation=randomUUID();
    const locked=await updateExisting(this.firebase.db.ref(bookingPath),(current:any)=>{
      if(!bookingPaymentApproved(current))return;
      if(p.kind==='security_deposit'&&current.securityDepositProposal?.status==='pending')return;
      if(desk&&(!permitted(current)||current.customerId!==uid))return;
      if(current?.platformBookingFee!==b.platformBookingFee||!!current.acceptedOffer!==!!b.acceptedOffer)return;
      if(p.kind==='balance'&&!!current.plan!==!!b.plan)return;
      if(current.plan&&p.kind==='balance'){
        if(!gdOnlineDeskBalance(current)||current.customerId!==uid||
           current.acceptedOffer.payoutAccount!==(deferred?payoutAccount:accountId)||
           deferred!==(!current.acceptedOffer.handoverAt||current.gdBalancePlatform===true))return;
        if(deferred)current={...current,gdBalancePlatform:true};
      }
      if(current?.platformBookingFee&&p.kind==='balance'&&!['confirmed','completed'].includes(current.status))return;
      if(current?.platformRental&&p.kind!=='security_deposit'&&!(current.platformRental.handoverV1&&p.kind==='booking_deposit'))return;
      if(cancellationBlocksPayment(current)||!platform&&current?.paymentMode==='cash'&&!(current.clickAndBoat&&p.kind==='security_deposit')&&(p.kind!=='balance'||!current.cashSettlement||current.cashSettlement.rentReturnedAt))return;
      if(!current||(current.stripeMode&&current.stripeMode!==stripeMode)||(!platform&&current.stripeConnectedAccountId&&current.stripeConnectedAccountId!==accountId)||![current.customerId,current.userId,current.customerUid].includes(uid)||(['cancelled','rejected'].includes(current.status)||(current.status==='completed'&&p.kind!=='balance'))||current.workflow?.[proof])return;
      if(['rentalAmount','bookingDeposit','balanceAmount','securityDeposit','balanceAmount','currency','startAt','endAt','ownerId'].some(k=>current[k]!==b[k]))return;
      return {...current,checkoutOperations:{...(current.checkoutOperations||{}),[operation]:true},...(p.kind==='security_deposit'?{securityDepositCheckoutStartedAt:current.securityDepositCheckoutStartedAt||new Date().toISOString()}:{}),stripeMode,...(!platform?{stripeConnectedAccountId:accountId}:{}),paymentCheckoutStartedAt:current.paymentCheckoutStartedAt||new Date().toISOString()};
    });
    if(locked.missing)return res.status(404).json({error:'booking_not_found'});
    if(!locked.committed)return res.status(409).json({error:'booking_changed_reload_required'});
    try{
    const metadata={bookingId:String(b.id),bookingPath,kind:p.kind,assetId:String(b.assetId),ownerId:canonicalOwnerId,platform:'godirect',...(deferred?{gdBalancePlatform:'1'}:{}),...(platform?{paymentScope:'platform_booking'}:{})};
    const warranty=p.kind==='security_deposit';const options=stripeBookingOptions(accountId);
    const requestOptions: [options?: typeof options] = Object.keys(options).length ? [options] : [];
    const pending=existing.filter(r=>r.kind===p.kind&&r.status!=='canceled'&&r.status!=='succeeded');
    if(pending.length>1)return res.status(409).json({error:'multiple_pending_payments_review_required'});
    let pi:any=null;
    if(pending.length){
      const previous=pending[0];
      if((desk||p.kind==='balance'&&b.platformBookingFee)&&(previous.customerUid!==uid||previous.bookingPath!==bookingPath||previous.ownerId!==canonicalOwnerId||previous.stripeConnectedAccountId!==accountId))return res.status(409).json({error:'payment_scope_mismatch'});
      const previousId=String(previous.stripePaymentIntentId||previous.id||'');
      pi=warranty?await this.stripeSvc.stripe.setupIntents.retrieve(previousId,{},...requestOptions):await this.stripeSvc.stripe.paymentIntents.retrieve(previousId,{},...requestOptions);
      if(['succeeded','processing','requires_capture'].includes(pi.status))return res.status(409).json({error:'payment_confirmation_pending'});
      if(pi.status==='canceled'&&!hosted)return res.status(409).json({error:'payment_cancellation_pending'});
      if(Object.entries(metadata).some(([key,value])=>pi.metadata?.[key]!==value)||(!warranty&&(pi.amount!==Math.round(Number(amount)*100)||pi.currency!==String(b.currency||'eur').toLowerCase())))return res.status(409).json({error:'payment_scope_mismatch'});
    }
    if(p.kind==='balance'){
      res.setHeader('Cache-Control','private, no-store');
      const host=String(req.headers.host||'').toLowerCase();
      const origin=p.returnOrigin==='https://'+host&&/^[-a-z0-9]+\.godirect\.fr$/.test(host)&&domainAssetId(host)&&
        await matchesSite(this.firebase,host,b.assetType,b.assetId)
        ? 'https://'+host
        : await stripeReturnOrigin(this.firebase,canonicalOwnerId,p.returnOrigin||'',process.env.FRONTEND_URL||'');
      const ref=this.firebase.db.ref(bookingPath);
      const sessions=this.stripeSvc.stripe.checkout.sessions;
      const minor=Math.round(Number(amount)*100),currency=String(b.currency).toLowerCase();
      const conflict=()=>res.status(409).json({error:'payment_confirmation_pending'});
      if(!/^bookings\/(boat|car|property|parking|pool)\/[\w-]+\/[\w-]+$/.test(bookingPath)||
         !Number.isSafeInteger(minor)||minor<1||b.customerId!==uid)return conflict();
      // Retire an unconfirmed Elements intent before issuing a hosted checkout.
      if(pi){
        if(!['requires_payment_method','requires_confirmation'].includes(pi.status))return conflict();
        const canceled=await this.stripeSvc.stripe.paymentIntents.cancel(pi.id,{},...requestOptions);
        if(canceled.status!=='canceled')return conflict();
        await updateExisting(this.firebase.db.ref('payments/'+pi.id),v=>({...v,status:'canceled'}));
      }
      const old=locked.snapshot.val().hostedBalance;
      const role=desk?.qr?'qr':desk?'admin/reservations':'my-bookings';
      const response=(url:string,flow:any)=>res.json({url,...(role==='qr'?{attempt:flow.attempt,expiresAt:flow.expiresAt}:{})});
      if(old&&(old.accountId!==accountId||old.uid!==uid||old.minor!==minor||old.currency!==currency))return conflict();
      if(old?.sessionId){
        let prior=await sessions.retrieve(old.sessionId,{},...requestOptions);
        if(prior.status==='open'&&prior.url&&old.role===role&&old.origin===origin)return response(prior.url,old);
        // Only switch devices/roles after Stripe confirms the old checkout cannot be paid.
        if(prior.status==='open')prior=await sessions.expire(old.sessionId,{},...requestOptions);
        if(prior.status!=='expired')return conflict();
      }
      const now=Math.floor(Date.now()/1000);
      const flow=old&&!old.sessionId&&old.expiresAt>now?old:{
        attempt:randomUUID(),accountId,uid,minor,currency,role,origin,expiresAt:now+(desk?.qr?2100:3600)
      };
      if(flow.role!==role||flow.origin!==origin)return conflict();
      const reserve=await updateExisting(ref,v=>{
        if(v.hostedBalance?.attempt!==old?.attempt||v.hostedBalance?.sessionId!==old?.sessionId||
           v.workflow?.balancePaid||v.workflow?.balancePaidProof||!bookingPaymentApproved(v)||cancellationBlocksPayment(v)||
           v.financialReviewRequired||v.status!==b.status||v.customerId!==uid||v.ownerId!==canonicalOwnerId||
           v.balanceAmount!==b.balanceAmount||v.currency!==b.currency||v.acceptedOffer?.incident||
           (desk&&!permitted(v))||(v.plan&&!gdOnlineDeskBalance(v)))return;
        return {...v,hostedBalance:flow,checkoutOperations:{...v.checkoutOperations,hostedBalance:true}};
      });
      if(!reserve.committed)return conflict();
      const back=new URL('/'+b.assetType+'/'+b.assetId+'/'+role,origin);
      back.searchParams.set('bookingId',b.id);
      back.searchParams.set('balanceCheckout','returned');
      const success_url=back.href;
      back.searchParams.set('balanceCheckout','canceled');
      back.searchParams.set('balanceAttempt',flow.attempt);
      const tags={...metadata,gdHostedBalance:flow.attempt};
      const session=await sessions.create({
        mode:'payment',payment_method_types:['card'],expires_at:flow.expiresAt,
        // The paying phone must never be redirected to the owner's authenticated workspace.
        success_url:desk?.qr?origin+'/api/payments/qr-return':success_url,
        cancel_url:desk?.qr?origin+'/api/payments/qr-return?cancel=1':back.href,metadata:tags,payment_intent_data:{metadata:tags},
        line_items:[{quantity:1,price_data:{currency,unit_amount:minor,
          product_data:{name:'Solde de location GoDirect · GD-'+String(b.id).slice(-8)}}}]
      },{...options,idempotencyKey:'gd-balance-checkout-'+flow.attempt}).catch(async (err:any)=>{
        if(err?.type==='StripeInvalidRequestError'&&err?.statusCode===400){
          await updateExisting(ref,v=>{
            if(v.hostedBalance?.attempt!==flow.attempt||v.hostedBalance.sessionId)return;
            const checkoutOperations={...v.checkoutOperations};
            delete checkoutOperations.hostedBalance;
            return {...v,checkoutOperations,hostedBalance:null};
          });
        }
        throw err;
      });
      const saved=await updateExisting(ref,v=>{
        if(v.hostedBalance?.attempt!==flow.attempt||v.workflow?.balancePaid)return;
        return {...v,hostedBalance:{...flow,sessionId:session.id}};
      });
      if(!saved.committed||session.status!=='open'||!session.url)return conflict();
      return response(session.url,flow);
    }
    if(hosted){
      if(pi&&pi.status!=='canceled'){
        const canceled=await this.stripeSvc.stripe.paymentIntents.cancel(pi.id);
        if(canceled.status!=='canceled')return res.status(409).json({error:'payment_cancellation_pending'});
        await updateExisting(this.firebase.db.ref(`payments/${pi.id}`),old=>({...old,status:'canceled'}));
      }
      const host=String(req.headers.host||'').toLowerCase();
      const tenantOrigin=`https://${host}`;
      const origin=p.returnOrigin===tenantOrigin&&/^[-a-z0-9]+\.godirect\.fr$/.test(host)&&domainAssetId(host)&&
        await matchesSite(this.firebase,host,b.assetType,b.assetId)
        ? tenantOrigin
        : await stripeReturnOrigin(this.firebase,canonicalOwnerId,p.returnOrigin||'',process.env.FRONTEND_URL||'');
      const ref=this.firebase.db.ref(bookingPath);
      let flow=locked.snapshot.val().hostedBookingFee;
      if(flow?.sessionId){
        const previous=await this.stripeSvc.stripe.checkout.sessions.retrieve(flow.sessionId);
        if(previous.status==='open'&&previous.url)return res.json({url:previous.url});
        if(previous.status!=='expired')return res.status(409).json({error:'payment_confirmation_pending'});
      }
      if(!flow||flow.sessionId||flow.expiresAt<=Math.floor(Date.now()/1000)){
        const priorAttempt=flow?.attempt;
        const proposed={attempt:randomUUID(),origin,expiresAt:Math.floor(Date.now()/1000)+3600,uid,...(combined?{payoutAccount}:{})};
        const reserved=await updateExisting(ref,current=>{
          if(!bookingPaymentApproved(current)||current.workflow?.depositPaid||cancellationBlocksPayment(current)||
              current.hostedBookingFee?.attempt!==priorAttempt)return;
          return {...current,hostedBookingFee:proposed,checkoutOperations:{...current.checkoutOperations,hostedBookingFee:true}};
        });
        if(!reserved.committed)return res.status(409).json({error:'booking_changed_reload_required'});
        flow=reserved.snapshot.val().hostedBookingFee;
      }
      const back=new URL(`/${b.assetType}/${b.assetId}/my-bookings`,flow.origin);
      back.searchParams.set('bookingId',b.id);
      back.searchParams.set('feeCheckout','canceled');
      back.searchParams.set('feeAttempt',flow.attempt);
      const cancelUrl=back.href;
      back.searchParams.delete('feeAttempt');
      back.searchParams.set('feeCheckout','returned');
      const hostedMetadata={...metadata,hostedFeeAttempt:flow.attempt,...(combined?{combinedBookingOffer:'1'}:{})};
      const currency=String(b.currency||'eur').toLowerCase();
      const session=await this.stripeSvc.stripe.checkout.sessions.create({
        mode:'payment',payment_method_types:['card'],expires_at:flow.expiresAt,
        cancel_url:cancelUrl,success_url:back.href,
        ...(b.customerEmail?{customer_email:String(b.customerEmail)}:{}),
        line_items:[
          ...(combined?[{quantity:1,price_data:{currency,unit_amount:b.plan?.upfront??Math.round(Number(b.rentalAmount)*100),product_data:{name:b.plan?'Part de la location à la réservation':b.pricing?.offerDiscount?'Location après remise':'Location',...(!b.plan&&b.pricing?.offerDiscount?{description:`Prix initial : ${(b.pricing.offerDiscount.originalRentalMinor/100).toFixed(2)} EUR · Remise : ${(b.pricing.offerDiscount.discountMinor/100).toFixed(2)} EUR`}:{})}}}]:[]),
          {quantity:1,price_data:{currency,unit_amount:Math.round(Number(b.bookingDeposit)*100),
            product_data:{name:'Frais de réservation GoDirect (5 %)'}}},
        ],
        metadata:hostedMetadata,payment_intent_data:{metadata:hostedMetadata},
      },{idempotencyKey:`gd-hosted-fee-${flow.attempt}`});
      const saved=await updateExisting(ref,current=>{
        if(current.hostedBookingFee?.attempt!==flow.attempt)return;
        return {...current,hostedBookingFee:{...current.hostedBookingFee,sessionId:session.id}};
      });
      if(!saved.committed||session.status!=='open'||!session.url)return res.status(409).json({error:'payment_confirmation_pending'});
      return res.json({url:session.url});
    }
    const linked=pi?.customer?(typeof pi.customer==='string'?pi.customer:pi.customer.id):'';
    const customer=await connectedCustomer(this.firebase,this.stripeSvc.stripe,{uid,ownerId:canonicalOwnerId,accountId,mode:stripeMode,email:String(b.customerEmail||''),name:b.customerName,bookingId:String(b.id),candidateId:linked});
    if(linked&&linked!==customer.id)return res.status(409).json({error:'stripe_customer_migration_required'});
    if(!pi){
      // Preserve the previous idempotency recipe. Attach the Customer before returning to Elements.
      pi=warranty
       ?await this.stripeSvc.stripe.setupIntents.create({customer:customer.id,usage:'off_session',payment_method_types:['card'],metadata},{...options,idempotencyKey:`gd25:${idempotencyScope}:warranty:${attempt}`})
       :await this.stripeSvc.stripe.paymentIntents.create({amount:Math.round(Number(amount)*100),currency:String(b.currency||'eur').toLowerCase(),...(deferred?{payment_method_types:['card']}:{automatic_payment_methods:{enabled:true}}),metadata},{...options,idempotencyKey:`gd25:${idempotencyScope}:${p.kind}:${Math.round(Number(amount)*100)}:${attempt}`});
    }
    if(['succeeded','processing','requires_capture'].includes(pi.status))return res.status(409).json({error:'payment_confirmation_pending'});
    if(pi.status==='canceled')return res.status(409).json({error:'payment_cancellation_pending'});
    if(!warranty){
      if(pi.customer&&(typeof pi.customer==='string'?pi.customer:pi.customer.id)!==customer.id)return res.status(409).json({error:'stripe_customer_scope_mismatch'});
      pi=await this.stripeSvc.stripe.paymentIntents.update(pi.id,{customer:customer.id,receipt_email:customer.email},...requestOptions);
    }else if((typeof pi.customer==='string'?pi.customer:pi.customer?.id)!==customer.id)return res.status(409).json({error:'stripe_customer_scope_mismatch'});

    const paymentId=pi.id;
    const payment={id:paymentId,stripeMode,bookingId:b.id,bookingPath,ownerId:canonicalOwnerId,assetId:b.assetId,customerUid:uid,stripeCustomerId:customer.id,customerEmail:customer.email,kind:p.kind,amount:Number(amount),currency:String(b.currency||'eur').toLowerCase(),stripePaymentIntentId:pi.id,stripeConnectedAccountId:accountId,goDirectCommissionAmount:0,goDirectCommissionPercent:0,...(platform&&p.kind==='booking_deposit'?{goDirectBookingFeeAmount:Number(amount)}:{}),status:pi.status,createdAt:new Date().toISOString()};
    await this.firebase.db.ref(`payments/${paymentId}`).transaction((old:any)=>{
      if(!old)return payment;
      if(old.bookingId!==b.id||old.stripeConnectedAccountId!==accountId||old.kind!==p.kind)throw Object.assign(new Error('payment_scope_mismatch'),{status:409});
      return {...old,customerUid:uid,stripeCustomerId:customer.id,customerEmail:customer.email};
    },undefined,false);
    await this.firebase.db.ref(`paymentsByBooking/${b.id}/${paymentId}`).set(true);
    return res.json({clientSecret:pi.client_secret,connectedAccountId:platform?null:accountId,gdBalancePlatform:deferred,paymentId,mode:warranty?'setup':'payment',stripeMode});
    }finally{
      await updateExisting(this.firebase.db.ref(bookingPath),(current:any)=>{const operations={...(current.checkoutOperations||{})};delete operations[operation];return {...current,checkoutOperations:operations};});
    }
  };
}
