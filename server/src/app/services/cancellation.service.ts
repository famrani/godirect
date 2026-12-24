import {recordBookingAcceptance} from './message-prebooking.js';
import {PLATFORM_BOOKING_ACCOUNT,stripeBookingOptions} from './booking-fee-policy.js';
import {queueNotification} from './email-notifications.js';
import { createHash, randomUUID } from 'node:crypto';
import type { FirebaseService } from './firebase.service.js';
import type Stripe from 'stripe';
import { updateExisting } from './existing-transaction.js';

const pendingStates=['refund_pending','refund_failed','review_required'];
export function cancellationLocked(b:any):boolean { return pendingStates.includes(b?.cancellation?.status); }
export function cancellationBlocksPayment(b:any):boolean {return !!b?.cashCancellationAt||b?.cancellationRequestStatus==='pending'||b?.cancellationRequestStatus==='approved'||cancellationLocked(b);}
/** A pending customer request keeps its original server timestamp. */
export function refundRequestAllowed(b:any,now=Date.now()):boolean {
  const paid=b.workflow?.balancePaid===true||b.balancePaid===true||
    ['paid','fully_paid','balance_paid'].includes(String(b.paymentStatus||'').toLowerCase())||
    (b.paymentMode==='cash'&&!!b.cashSettlement?.receivedAt&&Number(b.balanceAmount)===0)||
    (Number(b.balanceAmount)===0&&b.workflow?.depositPaid===true)||
    (b.workflow?.version!==25&&['confirmed','completed'].includes(b.status));
  if(!paid)return true;
  const start=Date.parse(b.startAt);
  if(!Number.isFinite(start))return false;
  if(b.cancellation?.mode==='past_refund')return false;
  if(['pending','approved'].includes(b.cancellationRequestStatus)&&b.cancellationRequestedBy===b.customerId){
    const requested=Date.parse(b.cancellationRequestedAt);
    if(Number.isFinite(requested)&&requested<=now&&requested<start)return true;
  }
  const gdCashBack=Date.parse(b.cashCancellationAt);
  if(gdCashBack<start&&gdCashBack<=now)return true;
  const approved=Date.parse(b.cancellation?.approvedAt);
  return now<start||(cancellationLocked(b)&&Number.isFinite(approved)&&approved<=now&&approved<start);
}
export function customerRefundDeadline(b:any):number {
  const hours=b.cancellationPolicyVersion===1?240:b.fullRefundNoticeHours;
  return Date.parse(b.startAt)-(Number.isInteger(hours)&&hours>=0&&hours<=720?hours:0)*3600000;
}
export function customerFullRefundAllowed(b:any,now=Date.now()):boolean {
  return now<(b.cancellationPolicyVersion===1?Date.parse(b.startAt):customerRefundDeadline(b))&&!b.acceptedOffer?.handoverAt&&
    !['transferring','transferred'].includes(b.acceptedOffer?.state)&&
    !['capturing','captured','transferring','refunding','transferred'].includes(b.platformRental?.state);
}
export function renterRefundPercent(startAt:string,requestedAt:number):number {
  return Math.min(100,Math.max(0,Math.floor((Date.parse(startAt)-requestedAt)/86400000)*10));
}
const fail=(code:string)=>Object.assign(new Error(code),{status:409});
const stamp=()=>new Date().toISOString();

/** Only server-verified Stripe state can finish a paid cancellation. */
export class CancellationService {
  constructor(private readonly firebase:FirebaseService,private readonly stripe:Stripe) {}
  private async pages(list:any,params:any,options:any):Promise<any[]> {
    const rows:any[]=[];let after:string|undefined;
    const requestOptions = Object.keys(options).length ? [options] : [];
    for(;;){const page=await list({...params,limit:100,...(after?{starting_after:after}:{})},...requestOptions);rows.push(...page.data);if(!page.has_more)break;const last=page.data.at(-1)?.id;if(!last||last===after)throw fail('stripe_pagination_incomplete');after=last;}
    return rows;
  }
  async run(path:string,ownerId:string,initiate:boolean,depositPolicy?:'keep'|'refund',ownerInitiated=false,host=''):Promise<any> {
    const ref=this.firebase.db.ref(path);const token=randomUUID();
    const lockBooking=(b:any)=>{
      const past=b.cancellation?.mode==='past_refund';
      if(['capturing','captured','transferring','refunding','transferred'].includes(b.platformRental?.state))throw fail('platform_rental_refund_review_required');
      if(b.ownerId===ownerId&&initiate&&(past||!refundRequestAllowed(b)))throw fail('refund_request_after_start');
      if(b.ownerId!==ownerId||['cancelled','rejected'].includes(b.status)||(!past&&b.status==='completed'))return;
      // Existing requests and refund retries must remain actionable.
      if(initiate && !past && b.status!=='confirmed' && !cancellationLocked(b) &&
         !b.cashCancellationAt && (ownerInitiated || !['pending','approved'].includes(b.cancellationRequestStatus)))
        throw fail('booking_not_confirmed');
      if(!past&&(b.acceptedOffer?.handoverAt||['transferring','transferred'].includes(b.acceptedOffer?.state)))return;
      if(past&&!cancellationLocked(b))return;
      if(Object.values<any>(b.cashReturns||{}).some(r=>r.state!=='confirmed'))throw fail('cash_return_required');
      if(!past&&b.paymentMode==='cash'&&(b.cashSettlement?.cashMinor>0&&!b.cashSettlement.rentReturnedAt||b.cashSettlement?.warrantyMinor>0&&!b.cashSettlement.warrantyReturnedAt))throw fail('cash_return_required');
      if(Object.values(b.checkoutOperations||{}).some(Boolean))return;
      if(b.cancellation?.lockUntil>Date.now())return;
      if(!initiate&&!cancellationLocked(b))return;
      const scheduled=b.cancellationPolicyVersion===1&&!past;
      if(scheduled&&initiate&&!cancellationLocked(b)&&ownerInitiated&&Date.now()>=Date.parse(b.startAt))return;
      const chargePolicy=b.cancellation?.chargePolicy??(scheduled?{
        actor:!ownerInitiated&&b.cancellationRequestStatus==='pending'?'customer':'owner',
        refundPercent:!ownerInitiated&&b.cancellationRequestStatus==='pending'
          ?(b.cancellationRequestedRefundPercent??renterRefundPercent(b.startAt,Date.parse(b.cancellationRequestedAt))):100
      }:null);
      return {...b,cancellation:{...(b.cancellation||{}),status:'refund_pending',...(chargePolicy?{chargePolicy}:{}),...(past?{mode:'past_refund'}:{}),depositPolicy:b.platformBookingFee||b.cancellationRequestStatus==='pending'?'refund':b.cancellation?.depositPolicy||(cancellationLocked(b)?'refund':depositPolicy||'keep'),approvedBy:b.cancellation?.approvedBy||ownerId,approvedAt:b.cancellation?.approvedAt||stamp(),lockToken:token,lockUntil:Date.now()+120000},...(!past?{cancellationRequestStatus:'approved'}:{}),updatedAt:stamp()};
    };
    // Persist the initial owner notice with the lock, before any Stripe call. Reconciliation never sends it again.
    const [,t,a,id]=path.split('/');
    const key=initiate?this.firebase.db.ref('messageMessages').push().key:null;
    const locked=initiate?await updateExisting((this.firebase.gd9Root?.('cancellation.service.ts:86')??this.firebase.db.ref()),(root:any)=>{
      const rows=root.bookings?.[t]?.[a],before=rows?.[id];
      if(!before||before.id!==id||before.assetType!==t||before.assetId!==a||root.assets?.[t]?.[a]?.ownerId!==ownerId)return;
      const next=lockBooking(before);
      if(!next)return;
      rows[id]=next;
      if(!before.cashCancellationAt&&!before.cancellation?.approvedAt&&!cancellationLocked(before)&&
         before.customerId&&!['guest','external',ownerId].includes(before.customerId)){
        const approved=before.cancellationRequestStatus==='pending'&&!ownerInitiated;
        const threadId=key&&recordBookingAcceptance(root,next,key,Date.parse(next.updatedAt),false,approved?
          {fr:'Le propriétaire a accepté la demande d’annulation. Traitement en cours.',en:'The owner accepted the cancellation request. Processing is underway.'}:
          {fr:'Le propriétaire a engagé l’annulation de la réservation. Traitement en cours.',en:'The owner started cancelling the booking. Processing is underway.'});
        if(!threadId)throw fail('message_unavailable');
        queueNotification(root,{key:id+'|owner_cancel',threadId,cashHost:host,kind:approved?'booking.owner_cancel_approved':'booking.owner_cancel_started',
          type:t,assetId:a,bookingId:id,ownerId,customerId:before.customerId,actorId:ownerId});
      }
      return root;
    }):await updateExisting(ref,lockBooking);
    if(!locked.committed)throw fail('cancellation_busy_or_booking_closed');
    const b=initiate?locked.snapshot.child(path).val():locked.snapshot.val(),past=b.cancellation.mode==='past_refund';let items:any[]=[];let ownerStripeFeeMinor=0,ownerBookingFeeMinor=0,ownerFeeReview=false;
    try{
      // Query the complete ledger, not only its optional secondary index.
      const snap=await this.firebase.db.ref('payments').orderByChild('bookingId').equalTo(b.id).once('value');
      const records:any[]=Object.entries(snap.val()||{}).map(([key,value]:any)=>({...value,ledgerKey:key}));
      const expectedMode=String(process.env.STRIPE_SECRET_KEY||'').startsWith('sk_test_')?'test':'live';
      if(b.stripeMode&&b.stripeMode!==expectedMode)throw fail('booking_stripe_mode_mismatch');
      if((b.paymentCheckoutStartedAt&&!records.length)||(!past&&!b.workflow&&b.status==='confirmed'&&Number(b.bookingDeposit)>0))throw fail('cancellation_financial_review_required');
      if(b.financialReviewRequired)throw fail('cancellation_financial_review_required');
      for(const field of ['depositPaid','balancePaid','warrantyProvided']){
        const proof=b.workflow?.[field+'Proof']||(
          field==='balancePaid'&&b.acceptedOffer?.paidIntentId===b.workflow?.depositPaidProof?.intentId&&b.acceptedOffer?.paidIntentId
            ?b.workflow.depositPaidProof:undefined);
        if(b.workflow?.[field]===true&&(!proof?.intentId||!records.some(r=>r.stripePaymentIntentId===proof.intentId)))throw fail('cancellation_financial_review_required');
      }
      if(!past&&!b.workflow&&([b.depositPaid,b.balancePaid].includes(true)||['paid','deposit_paid','fully_paid'].includes(b.paymentStatus)||['paid','provided'].includes(b.warrantyStatus)))throw fail('cancellation_financial_review_required');
      if(past&&!records.some(r=>r.status==='succeeded'&&['booking_deposit','balance','security_payment'].includes(r.kind)&&Number(r.amount)>0))throw fail('cancellation_financial_review_required');
      const seen=new Set<string>();
      for(const record of records){
        const id=String(record.stripePaymentIntentId||record.id||'');const account=String(record.stripeConnectedAccountId||'');
        const platform=account===PLATFORM_BOOKING_ACCOUNT&&b.platformBookingFee===true&&(['booking_deposit','security_deposit'].includes(record.kind)||record.kind==='balance'&&b.gdBalancePlatform===true);
        if(record.bookingPath!==path||record.ownerId!==ownerId||record.assetId!==b.assetId||!account||(!platform&&!/^acct_[a-zA-Z0-9]+$/.test(account))||! /^(pi|seti)_[a-zA-Z0-9]+$/.test(id))throw fail('cancellation_financial_review_required');
        if(record.stripeMode&&record.stripeMode!==expectedMode)throw fail('booking_stripe_mode_mismatch');
        if(!['booking_deposit','balance','security_deposit','security_payment'].includes(record.kind))throw fail('cancellation_financial_review_required');
        const keepDeposit=!platform&&record.kind==='booking_deposit'&&b.cancellation.depositPolicy==='keep';
        const pair=account+':'+id;if(seen.has(pair))continue;seen.add(pair);
        const opts=stripeBookingOptions(account);const setup=id.startsWith('seti_');
        const requestOptions: [options?: typeof opts] = Object.keys(opts).length ? [opts] : [];
        let intent:any=setup?await this.stripe.setupIntents.retrieve(id,{},...requestOptions):await this.stripe.paymentIntents.retrieve(id,{},...requestOptions);
        if((intent.metadata?.paymentScope==='platform_booking')!==platform||intent.metadata?.kind!==record.kind||setup!==(record.kind==='security_deposit')||intent.livemode!==(expectedMode==='live')||intent.metadata?.platform!=='godirect'||intent.metadata?.bookingPath!==path||intent.metadata?.bookingId!==b.id||intent.metadata?.ownerId!==ownerId)throw fail('cancellation_payment_scope_mismatch');
        if(platform&&record.kind==='balance'){
          if(intent.metadata?.gdBalancePlatform!=='1'||intent.amount!==b.plan?.online||intent.livemode)
            throw fail('cancellation_payment_scope_mismatch');
          const sent=await this.stripe.transfers.list({transfer_group:'gd-balance-'+id,limit:1});
          if(b.gdBalanceTransfer||sent.data.length)throw fail('cancellation_transfer_review_required');
        }
        if(!setup&&intent.metadata?.combinedBookingOffer==='1'){
          if(!platform||id!==b.acceptedOffer?.paidIntentId)throw fail('cancellation_payment_scope_mismatch');
          const transfers=await this.stripe.transfers.list({transfer_group:'gd-offer-'+id,limit:1});
          if(transfers.data.some(transfer=>!transfer.reversed))throw fail('cancellation_transfer_review_required');
        }
        if(!['succeeded','canceled'].includes(intent.status)&&initiate&&!past){
          // Processing intents may reject cancellation: leave the booking active.
          intent=setup?await this.stripe.setupIntents.cancel(id,{},...requestOptions):await this.stripe.paymentIntents.cancel(id,{},...requestOptions);
        }
        if(past&&setup)continue;
        if(setup){
          items.push({intentId:id,kind:record.kind,accountId:account,collected:0,refunded:0,pending:0,status:['succeeded','canceled'].includes(intent.status)?'no_charge':'processing'});
          continue;
        }
        const charges=await this.pages(this.stripe.charges.list.bind(this.stripe.charges),{payment_intent:id},opts);
        const chargePolicy=b.cancellation.chargePolicy;
        const scheduledPayment=platform&&intent.metadata?.combinedBookingOffer==='1';
        const percent=scheduledPayment?(chargePolicy?.refundPercent??100):100;
        if(!Number.isInteger(percent)||percent<0||percent>100)throw fail('cancellation_policy_review_required');
        let collected=0,refunded=0,pending=0,target=0;let review=false;
        for(const charge of charges){
          if(!charge.paid)continue;
          if(charge.disputed)throw fail('cancellation_dispute_review_required');
          const captured=Number(charge.amount_captured??(charge.captured?charge.amount:0));
          if(!Number.isSafeInteger(captured)||captured<0||charge.currency!==record.currency)throw fail('cancellation_payment_scope_mismatch');
          collected+=captured;
          const targetForCharge=keepDeposit?0:Math.round(captured*percent/100);
          target+=targetForCharge;
          if(scheduledPayment&&chargePolicy?.actor==='owner'&&captured>0){
            ownerBookingFeeMinor=Math.round(Number(b.bookingDeposit)*100);
            if(!Number.isSafeInteger(ownerBookingFeeMinor)||ownerBookingFeeMinor<0||ownerBookingFeeMinor>captured)
              throw fail('cancellation_fee_review_required');
            try{
              const balanceId=charge.balance_transaction;
              const balance=typeof balanceId==='string'?await this.stripe.balanceTransactions.retrieve(balanceId):null;
              if(!balance||balance.currency!==record.currency||balance.amount!==captured||!Number.isSafeInteger(balance.fee)||balance.fee<0)
                ownerFeeReview=true;
              else ownerStripeFeeMinor+=balance.fee;
            }catch{ownerFeeReview=true;}
          }
          let refunds=await this.pages(this.stripe.refunds.list.bind(this.stripe.refunds),{charge:charge.id},opts);
          const success=()=>refunds.filter(r=>r.status==='succeeded').reduce((sum,r)=>sum+r.amount,0);
          const inFlight=()=>refunds.filter(r=>!['succeeded','failed','canceled'].includes(r.status)).reduce((sum,r)=>sum+r.amount,0);
          const remaining=targetForCharge-success()-inFlight();
          if(remaining>0&&initiate&&!keepDeposit){
            const digest=createHash('sha256').update(path+'|'+account+'|'+charge.id+'|'+refunds.map(r=>r.id+':'+r.status).sort().join(',')).digest('hex');
            await this.stripe.refunds.create({charge:charge.id,amount:remaining,reason:'requested_by_customer',metadata:{platform:'godirect',bookingId:b.id,bookingPath:path,ownerId}},{...opts,idempotencyKey:'gd-cancel:'+digest});
            refunds=await this.pages(this.stripe.refunds.list.bind(this.stripe.refunds),{charge:charge.id},opts);
          }
          refunded+=success();pending+=inFlight();
          if(refunds.some(r=>r.status==='failed')&&success()<targetForCharge&&inFlight()===0)review=true;
        }
        if(collected!==Number(intent.amount_received||0))throw fail('cancellation_payment_scope_mismatch');
        const settled=['succeeded','canceled'].includes(intent.status)&&Number(intent.amount_capturable||0)===0&&(refunded>=target)&&pending===0;
        const item={intentId:id,kind:record.kind,accountId:account,currency:record.currency,collected,refunded,pending,target,status:settled?(collected===0?'no_charge':refunded===0?'deposit_retained':'refunded'):review?'refund_failed':'refund_pending'};
        items.push(item);
        await this.firebase.db.ref(`payments/${record.ledgerKey}`).update({cancellationRefund:item,updatedAt:stamp()});
      }
      const complete=items.every(r=>['refunded','no_charge','deposit_retained'].includes(r.status));
      const state=complete?'completed':items.some(r=>r.status==='refund_failed')?'refund_failed':'refund_pending';
      const [,type,assetId,bookingId]=path.split('/');
      const refunded=complete?items.filter(item=>item.refunded>0):[];
      const scheduledCancellation=complete&&!!b.cancellation.chargePolicy;
      const messageKey=(refunded.length||(complete&&!past))?this.firebase.db.ref('messageMessages').push().key:null;
      const at=Date.now();
      const saved=await updateExisting((this.firebase.gd9Root?.('cancellation.service.ts:206')??this.firebase.db.ref()),(root:any)=>{
        const rows=root.bookings?.[type]?.[assetId],current=rows?.[bookingId];
        if(!current||current.ownerId!==ownerId||current.cancellation?.lockToken!==token||current.cancellation.lockUntil<=Date.now())return;
        rows[bookingId]={...current,...(complete&&!past?{status:'cancelled',cancelledAt:stamp(),cancellationRequestStatus:'completed'}:{}),cancellation:{...current.cancellation,status:state,items,...(complete&&(ownerFeeReview||ownerStripeFeeMinor+ownerBookingFeeMinor>0)?{
          ownerAmountDue:{stripeFeeMinor:ownerStripeFeeMinor,goDirectFeeMinor:ownerBookingFeeMinor,
            ...(ownerFeeReview?{}:{totalMinor:ownerStripeFeeMinor+ownerBookingFeeMinor}),currency:'EUR',status:ownerFeeReview?'review_required':'awaiting_collection'}
        }:{}),verifiedAt:stamp(),lockToken:null,lockUntil:0,error:null},updatedAt:stamp()};
        if(complete){
          if(!past){
            // Remove this booking's authorization; the Stripe card may serve other bookings.
            delete rows[bookingId].warrantyConsent;
            if(current.workflow){
              rows[bookingId].workflow={...current.workflow,warrantyProvided:false};
              delete rows[bookingId].workflow.warrantyProvidedProof;
            }
            delete rows[bookingId].warrantyStatus;
          }
          const scope={type,assetId,ownerId,bookingId,customerId:current.customerId};
          if(!past)queueNotification(root,{...scope,key:bookingId+'|cancelled',kind:'booking.cancelled'});
          let threadId:string|undefined;
          if(messageKey){
            const booking=rows[bookingId];
            if(!root.messageThreads?.[booking.messageThreadId]){
              const linked=Object.entries<any>(root.messageThreads||{}).filter(([,thread])=>
                thread?.kind==='asset'&&thread.audience==='rental'&&thread.linkedBookingId===bookingId&&
                thread.ownerId===ownerId&&thread.customerId===booking.customerId&&thread.type===type&&thread.assetId===assetId);
              if(linked.length===1)booking.messageThreadId=linked[0][0];
            }
            const totals=new Map<string,number>();
            for(const item of refunded){
              const currency=String(item.currency||'EUR').toUpperCase();
              totals.set(currency,(totals.get(currency)||0)+item.refunded);
            }
            const amount=(locale:string)=>[...totals].map(([currency,minor])=>
              (minor/100).toLocaleString(locale,{minimumFractionDigits:2,maximumFractionDigits:2})+' '+currency).join(' + ');
            threadId=recordBookingAcceptance(root,booking,messageKey,at,false,{
              fr:refunded.length?'Stripe a confirmé le remboursement de '+amount('fr-FR')+' pour cette réservation.':!scheduledCancellation?'La réservation est annulée.':'La réservation est annulée. Aucun remboursement n’est dû selon le barème applicable.',
              en:refunded.length?'Stripe confirmed a refund of '+amount('en-GB')+' for this booking.':!scheduledCancellation?'The booking is cancelled.':'The booking is cancelled. No refund is due under the applicable policy.'
            });
          }
          for(const item of refunded)queueNotification(root,{...scope,key:item.intentId+'|'+item.refunded,kind:'payment.refunded',amount:item.refunded/100,currency:item.currency,...(threadId?{threadId}:{})});
        }
        return root;
      });
      if(!saved.committed)throw fail('cancellation_changed_retry');
      return saved.snapshot.val().bookings[type][assetId][bookingId];
    }catch(e:any){
      await updateExisting(ref,(current:any)=>current.cancellation?.lockToken===token?{...current,cancellation:{...current.cancellation,status:String(e.message||'').includes('review')||String(e.message||'').includes('scope')?'review_required':'refund_failed',items,error:e.code||e.message||'refund_failed',lockToken:null,lockUntil:0},updatedAt:stamp()}:undefined);
      throw e;
    }
  }
  async reconcilePayment(intentId:string,accountId:string):Promise<void>{
    const snap=await this.firebase.db.ref('payments').orderByChild('stripePaymentIntentId').equalTo(intentId).once('value');
    for(const record of Object.values(snap.val()||{}) as any[]){
      if(record.stripeConnectedAccountId!==accountId||!/^bookings\/(boat|car|property|parking|pool)\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(record.bookingPath||''))continue;
      const b=(await this.firebase.db.ref(record.bookingPath).once('value')).val();
      if(cancellationLocked(b)){
        if(b.cancellation?.lockUntil>Date.now())throw Object.assign(new Error('cancellation_reconciliation_retry'),{status:503});
        await this.run(record.bookingPath,record.ownerId,false);
      }
    }
  }
}
