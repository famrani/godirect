import {offerEnabled} from './booking-offer.js';
import {matchesSite} from './portal-sites.js';
import {domainAssetId} from './asset-domain.js';
import {PLATFORM_BOOKING_ACCOUNT,stripeBookingOptions} from './booking-fee-policy.js';
import {stripeReturnOrigin} from './stripe-return-origin.js';
import {connectedCustomer} from './connected-customer.js';
import { randomUUID } from 'node:crypto';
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

const schema=z.object({reconcileHostedFee:z.literal(true).optional(),returnOrigin:z.string().optional(),cancelHostedFee:z.string().uuid().optional(),bookingId:z.string().regex(/^[a-zA-Z0-9_-]+$/),kind:z.enum(['booking_deposit','balance','security_deposit','security_payment'])});
export class PaymentsService {
  config=async(_req:Request,res:Response)=>{
    ownerStripeTestMode();
    const publishableKey=String(process.env.STRIPE_PUBLISHABLE_KEY||'').trim();
    if(!publishableKey) return res.status(503).json({error:'stripe_publishable_key_not_configured'});
    return res.json({publishableKey,mode:publishableKey.startsWith('pk_live_')?'live':'test',directCharges:true,goDirectCommissionPercent:0});
  };

  constructor(private readonly firebase: FirebaseService,private readonly stripeSvc: StripeService) {}
  checkout=async(req:Request,res:Response)=>{
    const uid=await requireUser(req,this.firebase); const p=schema.parse(req.body); let bookingPath=`bookings/${p.bookingId}`; let b=(await this.firebase.db.ref(`bookings/${p.bookingId}`).once('value')).val();
    if(!b){
      for(const type of ['boat','car','parking','property','pool']) { const index=(await this.firebase.db.ref(`bookingsByCustomer/${uid}/${type}/${p.bookingId}`).once('value')).val(); if(typeof index==='string' && /^bookings\/(boat|car|parking|property|pool)\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(index)) { b=(await this.firebase.db.ref(index).once('value')).val(); if(b){bookingPath=index;break;} } }
    }
    if(!b)return res.status(404).json({error:'booking_not_found'});
    if(![b.customerId,b.userId,b.customerUid].includes(uid)) return res.status(403).json({error:'booking_access_denied'});
    b=await ensureReservationWorkflow(this.firebase,bookingPath);
    if(!b)return res.status(404).json({error:'booking_not_found'});
    if(p.reconcileHostedFee){
      res.setHeader('Cache-Control','private, no-store');
      if(p.kind!=='booking_deposit'||b.platformBookingFee!==true||b.id!==p.bookingId)return res.status(400).json({error:'invalid_booking_scope'});
      if(!await matchesSite(this.firebase,String(req.headers.host||''),b.assetType,b.assetId))return res.status(404).json({error:'booking_not_found'});
      if(b.workflow?.depositPaid)return res.json({confirmed:true});
      if(b.hostedBookingFee?.uid!==uid)return res.json({confirmed:false});
      return res.json({confirmed:await this.stripeSvc.reconcileHostedFee(bookingPath,b)});
    }
    if(p.kind==='security_deposit'&&b.securityDepositProposal?.status==='pending')return res.status(409).json({error:'security_deposit_proposal_pending'});
    const platform=b.platformBookingFee===true&&(p.kind==='booking_deposit'||p.kind==='security_deposit');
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
    if(!asset || !asset.ownerId) return res.status(409).json({error:'asset_owner_missing'});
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
    if(b.acceptedOffer&&p.kind==='balance')return res.status(409).json({error:'booking_offer_total_required'});
    const combined=!!b.acceptedOffer&&p.kind==='booking_deposit';
    let payoutAccount='';
    if(combined&&!p.cancelHostedFee){
      const totalMinor=Math.round((Number(b.rentalAmount)+Number(b.bookingDeposit))*100);
      if(!offerEnabled(b.assetId,totalMinor))return res.status(503).json({error:'booking_offer_not_enabled'});
      payoutAccount=ownerStripeAccountId(owner);
      if(!payoutAccount)return res.status(409).json({error:ownerStripeTestMode()?'owner_stripe_test_not_connected':'owner_stripe_not_connected'});
      const destination=await this.stripeSvc.stripe.accounts.retrieve(payoutAccount);
      if(ownerStripeTestMode())assertOwnerTestAccount(destination,canonicalOwnerId);
      if(destination.capabilities?.transfers!=='active')return res.status(409).json({error:'owner_stripe_transfers_not_enabled'});
    }
    const amount=combined?Math.round((Number(b.rentalAmount)+Number(b.bookingDeposit))*100)/100:p.kind==='booking_deposit'?b.bookingDeposit:p.kind==='balance'?b.balanceAmount:b.securityDeposit; if(!Number.isFinite(Number(amount)) || Number(amount)<=0) return res.status(400).json({error:'invalid_amount'});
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
      if(p.kind==='security_deposit'&&current.securityDepositProposal?.status==='pending')return;
      if(current?.platformBookingFee!==b.platformBookingFee||!!current.acceptedOffer!==!!b.acceptedOffer)return;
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
    const metadata={bookingId:String(b.id),bookingPath,kind:p.kind,assetId:String(b.assetId),ownerId:canonicalOwnerId,platform:'godirect',...(platform?{paymentScope:'platform_booking'}:{})};
    const warranty=p.kind==='security_deposit';const options=stripeBookingOptions(accountId);
    const requestOptions: [options?: typeof options] = Object.keys(options).length ? [options] : [];
    const pending=existing.filter(r=>r.kind===p.kind&&r.status!=='canceled'&&r.status!=='succeeded');
    if(pending.length>1)return res.status(409).json({error:'multiple_pending_payments_review_required'});
    let pi:any=null;
    if(pending.length){
      const previous=pending[0];const previousId=String(previous.stripePaymentIntentId||previous.id||'');
      pi=warranty?await this.stripeSvc.stripe.setupIntents.retrieve(previousId,{},...requestOptions):await this.stripeSvc.stripe.paymentIntents.retrieve(previousId,{},...requestOptions);
      if(['succeeded','processing','requires_capture'].includes(pi.status))return res.status(409).json({error:'payment_confirmation_pending'});
      if(pi.status==='canceled'&&!hosted)return res.status(409).json({error:'payment_cancellation_pending'});
      if(Object.entries(metadata).some(([key,value])=>pi.metadata?.[key]!==value)||(!warranty&&(pi.amount!==Math.round(Number(amount)*100)||pi.currency!==String(b.currency||'eur').toLowerCase())))return res.status(409).json({error:'payment_scope_mismatch'});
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
          if(current.workflow?.depositPaid||cancellationBlocksPayment(current)||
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
          ...(combined?[{quantity:1,price_data:{currency,unit_amount:Math.round(Number(b.rentalAmount)*100),product_data:{name:b.pricing?.offerDiscount?'Location après remise':'Location',...(b.pricing?.offerDiscount?{description:`Prix initial : ${(b.pricing.offerDiscount.originalRentalMinor/100).toFixed(2)} EUR · Remise : ${(b.pricing.offerDiscount.discountMinor/100).toFixed(2)} EUR`}:{})}}}]:[]),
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
       :await this.stripeSvc.stripe.paymentIntents.create({amount:Math.round(Number(amount)*100),currency:String(b.currency||'eur').toLowerCase(),automatic_payment_methods:{enabled:true},metadata},{...options,idempotencyKey:`gd25:${idempotencyScope}:${p.kind}:${Math.round(Number(amount)*100)}:${attempt}`});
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
    return res.json({clientSecret:pi.client_secret,connectedAccountId:platform?null:accountId,paymentId,mode:warranty?'setup':'payment',stripeMode});
    }finally{
      await updateExisting(this.firebase.db.ref(bookingPath),(current:any)=>{const operations={...(current.checkoutOperations||{})};delete operations[operation];return {...current,checkoutOperations:operations};});
    }
  };
}
