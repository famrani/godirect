import {recordBookingAcceptance} from './message-prebooking.js';
import {PLATFORM_BOOKING_ACCOUNT} from './booking-fee-policy.js';
import {queueNotification,queueBookingChange,emitNotification} from './email-notifications.js';
import {OwnerCustomersService} from './owner-customers.service.js';
import {WarrantyChargeService} from './warranty-charges.js';
import { CancellationService } from './cancellation.service.js';
import { ownerStripeTestMode, stripeTestNamespace } from './owner-stripe-mode.js';
import { updateExisting } from './existing-transaction.js';
import { advanceReservation } from './reservation-workflow.js';
import Stripe from 'stripe';
import { Request, Response } from 'express';
import { FirebaseService } from './firebase.service.js';

export class StripeService {
  readonly stripe: Stripe;
  readonly customers:OwnerCustomersService;
  readonly warranty:WarrantyChargeService;
  readonly cancellations: CancellationService;
  constructor(private readonly firebase: FirebaseService) {
    ownerStripeTestMode();
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) console.warn('[Stripe] STRIPE_SECRET_KEY is missing; Stripe routes will fail until configured.');
    this.stripe = new Stripe(key || 'sk_test_missing');
    this.cancellations = new CancellationService(firebase,this.stripe);
    this.customers=new OwnerCustomersService(firebase);
    this.warranty=new WarrantyChargeService(firebase,this.stripe);
  }
  webhook = (req: Request, res: Response) => this.handleWebhook(req,res,false);
  platformBookingWebhook = (req: Request, res: Response) => this.handleWebhook(req,res,true);

  private async handleWebhook(req: Request,res: Response,platformBooking:boolean) {
    const sig=req.header('stripe-signature'); const secret=platformBooking?process.env.STRIPE_PLATFORM_BOOKING_WEBHOOK_SECRET:process.env.STRIPE_WEBHOOK_SECRET;
    if(!sig||!secret) return res.status(400).send('Webhook not configured');
    let event:Stripe.Event;
    try{event=this.stripe.webhooks.constructEvent(req.body,sig,secret);}catch{return res.status(400).send('Invalid webhook signature');}
    if(platformBooking&&(event.account||event.livemode!==(String(process.env.STRIPE_SECRET_KEY||'').startsWith('sk_live_'))))return res.status(400).json({error:'payment_scope_mismatch'});
    const accountId=platformBooking?PLATFORM_BOOKING_ACCOUNT:event.account;
    const obj:any=event.data.object, tags=obj.metadata;
    if(tags?.gdHostedBalance&&tags.platform==='godirect'&&tags.kind==='balance'){
      if(!['checkout.session.completed','checkout.session.expired','payment_intent.succeeded'].includes(event.type))
        return res.json({received:true});
      if(!accountId||!this.validBookingPath(tags.bookingPath))return res.status(400).json({error:'payment_scope_mismatch'});
      const b=(await this.firebase.db.ref(tags.bookingPath).once('value')).val(),f=b?.hostedBalance;
      if(f?.attempt!==tags.gdHostedBalance&&event.type==='checkout.session.expired')return res.json({received:true});
      if(!f?.sessionId)return res.status(503).json({error:'payment_record_not_ready'});
      if(f.accountId!==accountId||f.attempt!==tags.gdHostedBalance||event.livemode!==(b.stripeMode==='live')||
         (event.type.startsWith('checkout.')&&obj.id!==f.sessionId))return res.status(400).json({error:'payment_scope_mismatch'});
      const state=await this.syncHostedBalance(tags.bookingPath,b);
      if(state==='pending')return res.status(503).json({error:'payment_confirmation_pending'});
      return res.json({received:true});
    }
    if(platformBooking&&event.type==='checkout.session.expired'){
      const session=event.data.object as Stripe.Checkout.Session;
      const metadata=session.metadata;
      if(metadata?.platform==='godirect'&&metadata.paymentScope==='platform_booking'&&
          metadata.kind==='booking_deposit'&&metadata.hostedFeeAttempt&&this.validBookingPath(metadata.bookingPath)){
        await updateExisting(this.firebase.db.ref(metadata.bookingPath),b=>{
          if(b.id!==metadata.bookingId||b.hostedBookingFee?.attempt!==metadata.hostedFeeAttempt||
              (b.hostedBookingFee.sessionId&&b.hostedBookingFee.sessionId!==session.id))return;
          const checkoutOperations={...b.checkoutOperations};
          delete checkoutOperations.hostedBookingFee;
          return {...b,checkoutOperations,hostedBookingFee:{...b.hostedBookingFee,sessionId:session.id}};
        });
      }
      return res.json({received:true});
    }
    if(['refund.created','refund.updated','refund.failed','charge.refunded'].includes(event.type)&&accountId){
      const object:any=event.data.object;const id=typeof object.payment_intent==='string'?object.payment_intent:object.payment_intent?.id;
      if(id)await this.cancellations.reconcilePayment(id,accountId);
      return res.json({received:true});
    }
    if(event.type.startsWith('payment_intent.')&&(event.data.object as any).metadata?.warrantyChargeId){if(!accountId)return res.status(400).json({error:'payment_scope_mismatch'});await this.warranty.applyIntent(event.data.object,accountId,event.id);await this.cancellations.reconcilePayment((event.data.object as any).id,accountId);return res.json({received:true});}
    if(!platformBooking&&event.type==='account.updated'){
      if(ownerStripeTestMode()){
        if(event.livemode!==false)return res.json({received:true});
        const account=event.data.object as Stripe.Account;
        const ownerId=account.metadata?.goDirectOwnerId;
        const namespace=stripeTestNamespace();
        if(ownerId && /^[a-zA-Z0-9_-]+$/.test(ownerId) && account.metadata?.environment==='test' && account.metadata?.goDirectTestNamespace===namespace){
          const ref=this.firebase.db.ref(`owners/${ownerId}/stripeTest/${namespace}`);
          await ref.once('value');
          await ref.transaction((v:any)=>{
            if(v===null)return null;
            if(v.ownerId!==ownerId||v.connectedAccountId!==account.id)return;
            return {...v,chargesEnabled:!!account.charges_enabled,payoutsEnabled:!!account.payouts_enabled,onboardingComplete:!!(account.charges_enabled&&account.payouts_enabled),requirementsCurrentlyDue:account.requirements?.currently_due||[],statusUpdatedAt:new Date().toISOString()};
          },undefined,false);
        }
        return res.json({received:true});
      }
      const account=event.data.object as Stripe.Account;
      const q=await this.firebase.db.ref('owners').orderByChild('stripe/connectedAccountId').equalTo(account.id).once('value');
      const updates:Record<string,unknown>={};
      q.forEach(c=>{ const base=`owners/${c.key}/stripe`; updates[`${base}/onboardingComplete`]=!!(account.charges_enabled&&account.payouts_enabled); updates[`${base}/chargesEnabled`]=!!account.charges_enabled; updates[`${base}/payoutsEnabled`]=!!account.payouts_enabled; });
      if(Object.keys(updates).length) await this.firebase.db.ref().update(updates);
    }
    if(['payment_intent.succeeded','setup_intent.succeeded','payment_intent.payment_failed','payment_intent.canceled','setup_intent.setup_failed','setup_intent.canceled'].includes(event.type)) {
      const intent:any=event.data.object;
      if(!accountId||intent.metadata?.platform!=='godirect'||(intent.metadata?.paymentScope==='platform_booking')!==platformBooking)return res.json({received:true});
      if(platformBooking&&intent.metadata?.hostedFeeAttempt){
        if(event.type!=='payment_intent.succeeded')return res.json({received:true});
        await this.applyHostedFee(intent,event.id);
        return res.json({received:true});
      }
      const record=(await this.firebase.db.ref(`payments/${intent.id}`).once('value')).val();
      // Return a retryable error if Stripe delivered before checkout persistence.
      if(!record&&!platformBooking){
        // R22.4 stored random payment keys and did not include bookingPath metadata.
        const legacy=await this.firebase.db.ref('payments').orderByChild('stripePaymentIntentId').equalTo(intent.id).once('value');
        const updates:Record<string,unknown>={};
        legacy.forEach(child=>{const r=child.val();if(r.stripeConnectedAccountId===accountId&&r.bookingId===intent.metadata.bookingId){updates[`payments/${child.key}/status`]=r.status==='succeeded'?'succeeded':intent.status;updates[`payments/${child.key}/webhookEventId`]=event.id;}});
        if(Object.keys(updates).length){await this.firebase.db.ref().update(updates);return res.json({received:true});}
      }
      if(!record)return res.status(503).json({error:'payment_record_not_ready'});
      if(record.stripeMode&&event.livemode!==(record.stripeMode==='live'))return res.status(400).json({error:'stripe_event_mode_mismatch'});
      const deferred=platformBooking&&record.kind==='balance'&&!event.livemode&&record.stripeMode==='test'&&
        intent.metadata.gdBalancePlatform==='1'&&intent.metadata.ownerId===record.ownerId&&intent.metadata.assetId===record.assetId;
      if((platformBooking&&!deferred&&!['booking_deposit','security_deposit'].includes(record.kind))||record.stripeConnectedAccountId!==accountId||record.bookingId!==intent.metadata.bookingId||record.kind!==intent.metadata.kind||record.bookingPath!==intent.metadata.bookingPath)return res.status(400).json({error:'payment_scope_mismatch'});
      if(!/^bookings\/(boat|car|parking|property|pool)\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(record.bookingPath))return res.status(400).json({error:'invalid_booking_scope'});
      const success=event.type.endsWith('.succeeded');
      if(success&&record.kind!=='security_deposit'&&(intent.amount_received!==Math.round(record.amount*100)||intent.currency!==record.currency))return res.status(400).json({error:'payment_amount_mismatch'});
      if(success&&record.kind==='security_deposit'&&!intent.payment_method)return res.status(400).json({error:'warranty_proof_missing'});
      // Booking-level transaction preserves simultaneous deposit/warranty/approval updates.
      if(success){
        const result=await updateExisting(this.firebase.db.ref(record.bookingPath),(b:any)=>{
          if(!b||b.id!==record.bookingId||b.ownerId!==record.ownerId||(record.stripeMode&&b.stripeMode!==record.stripeMode)||(platformBooking?b.platformBookingFee!==true:b.stripeConnectedAccountId&&b.stripeConnectedAccountId!==record.stripeConnectedAccountId))return;
          if(record.kind==='balance'&&((b.gdBalancePlatform===true)!==deferred||
            deferred&&(b.plan?.online!==intent.amount_received||b.customerId!==record.customerUid)))return;
          const expected=record.kind==='booking_deposit'?b.bookingDeposit:record.kind==='balance'?b.balanceAmount:b.securityDeposit;
          if(platformBooking&&record.kind==='security_deposit'&&b.warrantyConsent?.intentId!==intent.id)return;
          if(Number(expected)!==record.amount||String(b.currency).toLowerCase()!==record.currency)return;
          const field=record.kind==='booking_deposit'?'depositPaid':record.kind==='balance'?'balancePaid':'warrantyProvided';
          if(b.workflow?.[field+'Proof']?.intentId===intent.id)return b;
          return advanceReservation({...b,workflow:{...(b.workflow||{}),[field]:true,
            [field+'Proof']:{kind:record.kind,intentId:intent.id,eventId:event.id,accountId,verifiedAt:new Date().toISOString(),...(record.kind==='security_deposit'?{paymentMethodId:String(intent.payment_method),customerId:String(intent.customer||'')}:{})}},updatedAt:new Date().toISOString()});
        });
        if(!result.committed)return res.status(409).json({error:'booking_payment_mismatch'});
      }
      const saved=await updateExisting(this.firebase.db.ref(`payments/${intent.id}`),(old:any)=>({...old,status:old.status==='succeeded'?'succeeded':intent.status,webhookEventId:event.id,updatedAt:new Date().toISOString()}));
      if(!saved.committed)return res.status(503).json({error:'payment_record_update_retry'});
      const b=(await this.firebase.db.ref(record.bookingPath).once('value')).val();
      if(success&&['booking_deposit','balance','security_deposit'].includes(record.kind))
        await this.recordPaymentMessage(record.bookingPath,intent,record.kind,false);
      if(success){await emitNotification(this.firebase,{key:intent.id,kind:platformBooking&&record.kind==='booking_deposit'?'payment.platform_booking_fee':'payment.'+record.kind,type:record.bookingPath.split('/')[1],assetId:record.bookingPath.split('/')[2],ownerId:record.ownerId,bookingId:record.bookingId,...(record.kind==='security_deposit'?{}:{amount:record.goDirectBookingFeeAmount??record.amount,currency:record.currency})});if(b?.status==='confirmed')await emitNotification(this.firebase,{key:b.id+'|confirmed',kind:'booking.confirmed',type:b.assetType,assetId:b.assetId,ownerId:b.ownerId,bookingId:b.id});}
      else if(event.type.endsWith('.payment_failed'))await emitNotification(this.firebase,{key:event.id,kind:'payment.failed',type:record.bookingPath.split('/')[1],assetId:record.bookingPath.split('/')[2],ownerId:record.ownerId,bookingId:record.bookingId});
      await this.cancellations.reconcilePayment(intent.id,accountId);
    }
    return res.json({received:true});
  };

  async syncHostedBalance(path:string,b:any,cancelAttempt?:string){
    const f=b.hostedBalance;
    if(!f?.sessionId){
      // A crashed create never returned a URL. Drop its lock only after Stripe's expiry.
      if(f?.expiresAt && Date.now()>1000*(f.expiresAt+60)){
        await updateExisting(this.firebase.db.ref(path),v=>{
          if(v.hostedBalance?.attempt!==f.attempt||v.hostedBalance.sessionId||v.workflow?.balancePaid)return;
          const checkoutOperations={...v.checkoutOperations};
          delete checkoutOperations.hostedBalance;
          return {...v,checkoutOperations,hostedBalance:null};
        });
        return 'expired';
      }
      return 'pending';
    }
    const platform=f.accountId===PLATFORM_BOOKING_ACCOUNT;
    if(!this.validBookingPath(path)||path!=='bookings/'+b.assetType+'/'+b.assetId+'/'+b.id||
        f.uid!==b.customerId||f.minor!==Math.round(Number(b.balanceAmount)*100)||
        f.currency!==String(b.currency).toLowerCase()||platform!==(b.gdBalancePlatform===true)||
        (platform?(b.stripeMode!=='test'||!b.platformBookingFee||b.plan?.online!==f.minor):
          !/^acct_[a-zA-Z0-9]+$/.test(f.accountId)||b.stripeConnectedAccountId!==f.accountId))
      throw Error('payment_scope_mismatch');
    const opts:[options?:{stripeAccount:string}]=platform?[]:[{stripeAccount:f.accountId}];
    const sessions=this.stripe.checkout.sessions;
    let s=await sessions.retrieve(f.sessionId,{expand:['payment_intent']},...opts);
    if(s.id!==f.sessionId||!s.metadata||s.metadata.gdHostedBalance!==f.attempt||s.metadata.bookingPath!==path||
       s.livemode!==(b.stripeMode==='live')||s.amount_total!==f.minor||s.currency!==f.currency)
      throw Error('payment_scope_mismatch');
    if(s.status==='open'&&cancelAttempt===f.attempt)s=await sessions.expire(s.id,{},...opts);
    const ref=this.firebase.db.ref(path);
    if(s.status==='expired'){
      await updateExisting(ref,v=>{
        if(v.hostedBalance?.attempt!==f.attempt||v.workflow?.balancePaid)return;
        const checkoutOperations={...v.checkoutOperations};
        delete checkoutOperations.hostedBalance;
        return {...v,checkoutOperations,hostedBalance:null};
      });
      return 'expired';
    }
    if(s.status!=='complete'||s.payment_status!=='paid')return 'pending';
    const pi=s.payment_intent;
    if(!pi||typeof pi==='string'||pi.status!=='succeeded'||pi.amount_received!==f.minor||pi.currency!==f.currency||
       pi.livemode!==s.livemode||pi.metadata?.gdHostedBalance!==f.attempt||pi.metadata.kind!=='balance'||
       pi.metadata.bookingId!==b.id||pi.metadata.bookingPath!==path||pi.metadata.assetId!==b.assetId||
       pi.metadata.ownerId!==b.ownerId||pi.metadata.platform!=='godirect'||(pi.metadata.paymentScope==='platform_booking')!==platform||
       (pi.metadata.gdBalancePlatform==='1')!==platform)throw Error('payment_scope_mismatch');
    const stamp=new Date().toISOString();
    const record={id:pi.id,stripePaymentIntentId:pi.id,stripeConnectedAccountId:f.accountId,stripeMode:b.stripeMode,
      bookingId:b.id,bookingPath:path,ownerId:b.ownerId,customerUid:f.uid,assetId:b.assetId,kind:'balance',
      amount:f.minor/100,currency:f.currency,status:'succeeded',createdAt:stamp,checkoutSessionId:s.id,
      goDirectCommissionAmount:0,goDirectCommissionPercent:0};
    const saved=await this.firebase.db.ref('payments/'+pi.id).transaction((v:any)=>{
      if(!v)return record;
      if(v.checkoutSessionId===s.id&&v.bookingPath===path&&v.stripeConnectedAccountId===f.accountId)return v;
      return;
    },undefined,false);
    if(!saved.committed)throw Error('payment_scope_mismatch');
    await this.firebase.db.ref('paymentsByBooking/'+b.id+'/'+pi.id).set(true);
    const updated=await updateExisting(ref,v=>{
      if(v.hostedBalance?.sessionId!==s.id||v.ownerId!==b.ownerId||v.customerId!==f.uid||
         v.balanceAmount!==b.balanceAmount||v.currency!==b.currency||v.stripeMode!==b.stripeMode||
         v.workflow?.balancePaidProof&&v.workflow.balancePaidProof.intentId!==pi.id)return;
      if(v.workflow?.balancePaidProof?.intentId===pi.id)return v;
      const checkoutOperations={...v.checkoutOperations};
      delete checkoutOperations.hostedBalance;
      return advanceReservation({...v,checkoutOperations,updatedAt:stamp,workflow:{...v.workflow,balancePaid:true,
        balancePaidProof:{intentId:pi.id,kind:'balance',accountId:f.accountId,verifiedAt:stamp,sessionId:s.id}}});
    });
    if(!updated.committed)throw Error('booking_payment_mismatch');
    await this.recordPaymentMessage(path,pi,'balance',false);
    await emitNotification(this.firebase,{key:pi.id,kind:'payment.balance',type:b.assetType,assetId:b.assetId,
      ownerId:b.ownerId,bookingId:b.id,amount:record.amount,currency:f.currency});
    await this.cancellations.reconcilePayment(pi.id,f.accountId);
    return 'confirmed';
  }

  async reconcileHostedFee(bookingPath:string,b:any):Promise<boolean>{
    const flow=b.hostedBookingFee;
    if(!flow?.sessionId)return false;
    const session=await this.stripe.checkout.sessions.retrieve(flow.sessionId,{expand:['payment_intent']});
    if(session.status!=='complete'||session.payment_status!=='paid')return false;
    const intent=session.payment_intent;
    if(!intent||typeof intent==='string'||session.mode!=='payment'||intent.metadata?.bookingPath!==bookingPath||
        intent.metadata?.hostedFeeAttempt!==flow.attempt||session.amount_total!==intent.amount_received){
      throw Object.assign(Error('booking_payment_mismatch'),{status:409});
    }
    await this.applyHostedFee(intent,undefined,flow.sessionId);
    return true;
  }

  private async applyHostedFee(intent:Stripe.PaymentIntent,eventId?:string,sessionId?:string){
    const mismatch=()=>Object.assign(Error('booking_payment_mismatch'),{status:409});
    const m=intent.metadata;
    if(m.platform!=='godirect'||m.paymentScope!=='platform_booking'||!m.hostedFeeAttempt)throw mismatch();
    const record=await this.recordHostedFee(intent);
    if(!record||record.bookingPath!==m.bookingPath||record.bookingId!==m.bookingId||record.ownerId!==m.ownerId||
        record.kind!=='booking_deposit'||record.stripeConnectedAccountId!==PLATFORM_BOOKING_ACCOUNT||
        record.stripeMode!==(intent.livemode?'live':'test')||Math.round(record.amount*100)!==intent.amount_received||
        record.currency!==intent.currency)throw mismatch();
    const combined=m.combinedBookingOffer==='1';
    const result=await updateExisting(this.firebase.db.ref(record.bookingPath),(b:any)=>{
      const flow=b.hostedBookingFee;
      if(b.id!==record.bookingId||b.ownerId!==record.ownerId||b.stripeMode!==record.stripeMode||
          b.platformBookingFee!==true||flow?.attempt!==m.hostedFeeAttempt||(sessionId&&flow.sessionId!==sessionId)||
          combined!==!!b.acceptedOffer||(combined&&!flow.payoutAccount))return;
      const expected=combined?(b.plan?.atBooking??Math.round((Number(b.rentalAmount)+Number(b.bookingDeposit))*100)):Math.round(Number(b.bookingDeposit)*100);
      if(expected!==intent.amount_received||String(b.currency).toLowerCase()!==record.currency)return;
      if(b.workflow?.depositPaidProof?.intentId===intent.id)return b;
      if(b.workflow?.depositPaid)return;
      const checkoutOperations={...b.checkoutOperations};
      delete checkoutOperations.hostedBookingFee;
      return advanceReservation({...b,checkoutOperations,
        ...(combined?{acceptedOffer:{...b.acceptedOffer,state:'paid',paidIntentId:intent.id,payoutAccount:flow.payoutAccount}}:{}),
        workflow:{...b.workflow,depositPaid:true,...(combined&&!b.plan?{balancePaid:true}:{}),
          depositPaidProof:{kind:'booking_deposit',intentId:intent.id,...(eventId?{eventId}:{}),
            accountId:PLATFORM_BOOKING_ACCOUNT,verifiedAt:new Date().toISOString()}},updatedAt:new Date().toISOString()});
    });
    if(!result.committed)throw mismatch();
    if(eventId)await this.firebase.db.ref(`payments/${intent.id}`).update({webhookEventId:eventId});
    const b=result.snapshot.val();
    await this.recordPaymentMessage(record.bookingPath,intent,'booking_deposit',combined);
    if(!combined)await emitNotification(this.firebase,{key:intent.id,kind:'payment.platform_booking_fee',type:b.assetType,assetId:b.assetId,
      ownerId:b.ownerId,bookingId:b.id,amount:record.goDirectBookingFeeAmount??record.amount,currency:record.currency});
    if(b.status==='confirmed')await emitNotification(this.firebase,{key:b.id+'|confirmed',kind:'booking.confirmed',type:b.assetType,
      assetId:b.assetId,ownerId:b.ownerId,bookingId:b.id});
    await this.cancellations.reconcilePayment(intent.id,PLATFORM_BOOKING_ACCOUNT);
  }

  async notifyRetrievedPayment(path:string,intent:Stripe.PaymentIntent|Stripe.SetupIntent,kind:string){
    await this.recordPaymentMessage(path,intent,kind,false,true);
  }
  private async recordPaymentMessage(path:string,intent:Stripe.PaymentIntent|Stripe.SetupIntent,kind:string,combined:boolean,recovered=false) {
    const [,type,assetId,id]=path.split('/');
    const key=this.firebase.db.ref('messageMessages').push().key;
    if(!key)throw Error('payment_message_key_unavailable');
    const payment='amount_received' in intent?intent:undefined;
    const amount=payment?payment.amount_received/100:0,currency=payment?.currency.toUpperCase();
    if(kind==='security_deposit' ? !!payment : !payment)return;
    const formatted=(lang:string)=>new Intl.NumberFormat(lang,{style:'currency',currency}).format(amount);
    const text=kind==='security_deposit'?{
      fr:'Carte enregistrée pour la caution. Aucun montant n’a été débité ni bloqué.',
      en:'Security deposit card saved. No money was charged or held.'
    }:combined?{
      fr:`Paiement en ligne reçu : ${formatted('fr-FR')}.`,
      en:`Online payment received: ${formatted('en-GB')}.`
    }:kind==='balance'?{
      fr:`Paiement du solde reçu : ${formatted('fr-FR')}.`,
      en:`Balance payment received: ${formatted('en-GB')}.`
    }:{
      fr:`Acompte ou frais de réservation reçus : ${formatted('fr-FR')}.`,
      en:`Deposit or booking fee received: ${formatted('en-GB')}.`
    };
    await (this.firebase.gd9Root?.('stripe.service.ts:302')??this.firebase.db.ref()).transaction(root=>{
      if(root===null)return null;
      const b=root.bookings?.[type]?.[assetId]?.[id];
      const proof=kind==='security_deposit'?b?.workflow?.warrantyProvidedProof:
        kind==='balance'?b?.workflow?.balancePaidProof:b?.workflow?.depositPaidProof;
      if(!b||proof?.intentId!==intent.id)return;
      if(recovered){
        if(!['pending','confirmed','completed'].includes(b.status)||b.financialReviewRequired||b.cancellationRequestStatus==='pending'||b.cancellationRequestStatus==='approved')return;
        queueNotification(root,{key:intent.id,kind:'payment.'+kind,type,assetId,ownerId:b.ownerId,bookingId:id,
          ...(payment?{amount,currency:payment.currency}:{})});
        if(b.status==='confirmed')queueNotification(root,{key:id+'|confirmed',kind:'booking.confirmed',type,assetId,ownerId:b.ownerId,bookingId:id});
      }
      if(b.paymentMessages?.[intent.id])return recovered?root:undefined;
      if(combined&&b.acceptedOffer?.paidIntentId!==intent.id)return;
      if(b.acceptedOffer){
        const thread=Object.entries<any>(root.messageThreads||{}).find(([threadId,t])=>
          t.audience==='rental'&&t.type===type&&t.assetId===assetId&&t.ownerId===b.ownerId&&t.customerId===b.customerId&&
          Object.values<any>(root.messageMessages?.[threadId]||{}).some(m=>m.bookingOffer?.bookingId===id));
        if(thread)b.messageThreadId=thread[0];
      }
      const threadId=recordBookingAcceptance(root,b,key,Date.now(),false,text);
      if(threadId){
        b.paymentMessages??={};
        b.paymentMessages[intent.id]=key;
      }
      if(combined)queueNotification(root,{key:intent.id,kind:b.plan?'payment.booking_partial':'payment.booking_paid',type,assetId,
        ownerId:b.ownerId,bookingId:id,customerId:b.customerId,amount,currency});
      return root;
    },undefined,false);
  }

  private validBookingPath(path: unknown): path is string {
    return typeof path==='string'&&/^bookings\/(boat|car|parking|property|pool)\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(path);
  }

  private async recordHostedFee(intent: Stripe.PaymentIntent) {
    const m=intent.metadata;
    if(m.kind!=='booking_deposit'||!this.validBookingPath(m.bookingPath))return null;
    const b=(await this.firebase.db.ref(m.bookingPath).once('value')).val();
    const flow=b?.hostedBookingFee;
    const combined=m.combinedBookingOffer==='1';
    if(combined&&(!b?.acceptedOffer||!flow?.payoutAccount))return null;
    const amount=combined?(b.plan?.atBooking??Math.round((Number(b.rentalAmount)+Number(b.bookingDeposit))*100))/100:Number(b?.bookingDeposit),currency=String(b?.currency).toLowerCase();
    const stripeMode=intent.livemode?'live':'test';
    if(b?.platformBookingFee!==true||b.id!==m.bookingId||b.assetId!==m.assetId||b.ownerId!==m.ownerId||
        b.stripeMode!==stripeMode||flow?.attempt!==m.hostedFeeAttempt||
        ![b.customerId,b.userId,b.customerUid].includes(flow.uid)||
        !(amount>0)||intent.amount!==Math.round(amount*100)||intent.amount_received!==intent.amount||
        intent.currency!==currency||intent.status!=='succeeded')return null;
    const record={id:intent.id,stripeMode,bookingId:b.id,bookingPath:m.bookingPath,ownerId:b.ownerId,
      assetId:b.assetId,customerUid:flow.uid,customerEmail:String(b.customerEmail||''),kind:'booking_deposit',
      amount,currency,stripePaymentIntentId:intent.id,stripeConnectedAccountId:PLATFORM_BOOKING_ACCOUNT,
      goDirectBookingFeeAmount:Number(b.bookingDeposit),goDirectCommissionAmount:0,goDirectCommissionPercent:0,status:'succeeded',
      createdAt:new Date(intent.created*1000).toISOString()};
    const result=await this.firebase.db.ref(`payments/${intent.id}`).transaction(old=>old||record,undefined,false);
    await this.firebase.db.ref(`paymentsByBooking/${b.id}/${intent.id}`).set(true);
    return result.snapshot.val();
  }

}
