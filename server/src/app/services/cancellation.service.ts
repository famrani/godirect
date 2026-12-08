import {PLATFORM_BOOKING_ACCOUNT,stripeBookingOptions} from './booking-fee-policy.js';
import {queueNotification} from './email-notifications.js';
import { createHash, randomUUID } from 'node:crypto';
import type { FirebaseService } from './firebase.service.js';
import type Stripe from 'stripe';
import { updateExisting } from './existing-transaction.js';

const pendingStates=['refund_pending','refund_failed','review_required'];
export function cancellationLocked(b:any):boolean { return pendingStates.includes(b?.cancellation?.status); }
export function cancellationBlocksPayment(b:any):boolean {return b?.cancellationRequestStatus==='pending'||b?.cancellationRequestStatus==='approved'||cancellationLocked(b);}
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
  const approved=Date.parse(b.cancellation?.approvedAt);
  return now<start||(cancellationLocked(b)&&Number.isFinite(approved)&&approved<=now&&approved<start);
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
  async run(path:string,ownerId:string,initiate:boolean,depositPolicy?:'keep'|'refund'):Promise<any> {
    const ref=this.firebase.db.ref(path);const token=randomUUID();
    const locked=await updateExisting(ref,(b:any)=>{
      const past=b.cancellation?.mode==='past_refund';
      if(['capturing','captured','transferring','refunding','transferred'].includes(b.platformRental?.state))throw fail('platform_rental_refund_review_required');
      if(b.ownerId===ownerId&&initiate&&(past||!refundRequestAllowed(b)))throw fail('refund_request_after_start');
      if(b.ownerId!==ownerId||['cancelled','rejected'].includes(b.status)||(!past&&b.status==='completed'))return;
      if(past&&!cancellationLocked(b))return;
      if(!past&&b.paymentMode==='cash'&&(b.cashSettlement?.cashMinor>0&&!b.cashSettlement.rentReturnedAt||b.cashSettlement?.warrantyMinor>0&&!b.cashSettlement.warrantyReturnedAt))throw fail('cash_return_required');
      if(Object.values(b.checkoutOperations||{}).some(Boolean))return;
      if(b.cancellation?.lockUntil>Date.now())return;
      if(!initiate&&!cancellationLocked(b))return;
      return {...b,cancellation:{...(b.cancellation||{}),status:'refund_pending',...(past?{mode:'past_refund'}:{}),depositPolicy:b.platformBookingFee?'refund':b.cancellation?.depositPolicy||(cancellationLocked(b)?'refund':depositPolicy||'keep'),approvedBy:b.cancellation?.approvedBy||ownerId,approvedAt:b.cancellation?.approvedAt||stamp(),lockToken:token,lockUntil:Date.now()+120000},...(!past?{cancellationRequestStatus:'approved'}:{}),updatedAt:stamp()};
    });
    if(!locked.committed)throw fail('cancellation_busy_or_booking_closed');
    const b=locked.snapshot.val(),past=b.cancellation.mode==='past_refund';let items:any[]=[];
    try{
      // Query the complete ledger, not only its optional secondary index.
      const snap=await this.firebase.db.ref('payments').orderByChild('bookingId').equalTo(b.id).once('value');
      const records:any[]=Object.entries(snap.val()||{}).map(([key,value]:any)=>({...value,ledgerKey:key}));
      const expectedMode=String(process.env.STRIPE_SECRET_KEY||'').startsWith('sk_test_')?'test':'live';
      if(b.stripeMode&&b.stripeMode!==expectedMode)throw fail('booking_stripe_mode_mismatch');
      if((b.paymentCheckoutStartedAt&&!records.length)||(!past&&!b.workflow&&b.status==='confirmed'&&Number(b.bookingDeposit)>0))throw fail('cancellation_financial_review_required');
      if(b.financialReviewRequired)throw fail('cancellation_financial_review_required');
      for(const field of ['depositPaid','balancePaid','warrantyProvided']){
        const proof=b.workflow?.[field+'Proof'];
        if(b.workflow?.[field]===true&&(!proof?.intentId||!records.some(r=>r.stripePaymentIntentId===proof.intentId)))throw fail('cancellation_financial_review_required');
      }
      if(!past&&!b.workflow&&([b.depositPaid,b.balancePaid].includes(true)||['paid','deposit_paid','fully_paid'].includes(b.paymentStatus)||['paid','provided'].includes(b.warrantyStatus)))throw fail('cancellation_financial_review_required');
      if(past&&!records.some(r=>r.status==='succeeded'&&['booking_deposit','balance','security_payment'].includes(r.kind)&&Number(r.amount)>0))throw fail('cancellation_financial_review_required');
      const seen=new Set<string>();
      for(const record of records){
        const id=String(record.stripePaymentIntentId||record.id||'');const account=String(record.stripeConnectedAccountId||'');
        const platform=account===PLATFORM_BOOKING_ACCOUNT&&b.platformBookingFee===true&&['booking_deposit','security_deposit'].includes(record.kind);
        if(record.bookingPath!==path||record.ownerId!==ownerId||record.assetId!==b.assetId||!account||(!platform&&!/^acct_[a-zA-Z0-9]+$/.test(account))||! /^(pi|seti)_[a-zA-Z0-9]+$/.test(id))throw fail('cancellation_financial_review_required');
        if(record.stripeMode&&record.stripeMode!==expectedMode)throw fail('booking_stripe_mode_mismatch');
        if(!['booking_deposit','balance','security_deposit','security_payment'].includes(record.kind))throw fail('cancellation_financial_review_required');
        const keepDeposit=!platform&&record.kind==='booking_deposit'&&b.cancellation.depositPolicy==='keep';
        const pair=account+':'+id;if(seen.has(pair))continue;seen.add(pair);
        const opts=stripeBookingOptions(account);const setup=id.startsWith('seti_');
        const requestOptions: [options?: typeof opts] = Object.keys(opts).length ? [opts] : [];
        let intent:any=setup?await this.stripe.setupIntents.retrieve(id,{},...requestOptions):await this.stripe.paymentIntents.retrieve(id,{},...requestOptions);
        if((intent.metadata?.paymentScope==='platform_booking')!==platform||intent.metadata?.kind!==record.kind||setup!==(record.kind==='security_deposit')||intent.livemode!==(expectedMode==='live')||intent.metadata?.platform!=='godirect'||intent.metadata?.bookingPath!==path||intent.metadata?.bookingId!==b.id||intent.metadata?.ownerId!==ownerId)throw fail('cancellation_payment_scope_mismatch');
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
        let collected=0,refunded=0,pending=0;let review=false;
        for(const charge of charges){
          if(!charge.paid)continue;
          if(charge.disputed)throw fail('cancellation_dispute_review_required');
          const captured=Number(charge.amount_captured??(charge.captured?charge.amount:0));
          if(!Number.isSafeInteger(captured)||captured<0||charge.currency!==record.currency)throw fail('cancellation_payment_scope_mismatch');
          collected+=captured;
          let refunds=await this.pages(this.stripe.refunds.list.bind(this.stripe.refunds),{charge:charge.id},opts);
          const success=()=>refunds.filter(r=>r.status==='succeeded').reduce((sum,r)=>sum+r.amount,0);
          const inFlight=()=>refunds.filter(r=>!['succeeded','failed','canceled'].includes(r.status)).reduce((sum,r)=>sum+r.amount,0);
          const remaining=captured-success()-inFlight();
          if(remaining>0&&initiate&&!keepDeposit){
            const digest=createHash('sha256').update(path+'|'+account+'|'+charge.id+'|'+refunds.map(r=>r.id+':'+r.status).sort().join(',')).digest('hex');
            await this.stripe.refunds.create({charge:charge.id,amount:remaining,reason:'requested_by_customer',metadata:{platform:'godirect',bookingId:b.id,bookingPath:path,ownerId}},{...opts,idempotencyKey:'gd-cancel:'+digest});
            refunds=await this.pages(this.stripe.refunds.list.bind(this.stripe.refunds),{charge:charge.id},opts);
          }
          refunded+=success();pending+=inFlight();
          if(refunds.some(r=>r.status==='failed')&&success()<captured&&inFlight()===0)review=true;
        }
        if(collected!==Number(intent.amount_received||0))throw fail('cancellation_payment_scope_mismatch');
        const settled=['succeeded','canceled'].includes(intent.status)&&Number(intent.amount_capturable||0)===0&&(keepDeposit||refunded===collected)&&pending===0;
        const item={intentId:id,kind:record.kind,accountId:account,currency:record.currency,collected,refunded,pending,status:settled?(collected===0?'no_charge':keepDeposit&&refunded<collected?'deposit_retained':'refunded'):review?'refund_failed':'refund_pending'};
        items.push(item);
        await this.firebase.db.ref(`payments/${record.ledgerKey}`).update({cancellationRefund:item,updatedAt:stamp()});
      }
      const complete=items.every(r=>['refunded','no_charge','deposit_retained'].includes(r.status));
      const state=complete?'completed':items.some(r=>r.status==='refund_failed')?'refund_failed':'refund_pending';
      const [,type,assetId,bookingId]=path.split('/');
      const saved=await updateExisting(this.firebase.db.ref(),(root:any)=>{
        const rows=root.bookings?.[type]?.[assetId],current=rows?.[bookingId];
        if(!current||current.ownerId!==ownerId||current.cancellation?.lockToken!==token||current.cancellation.lockUntil<=Date.now())return;
        rows[bookingId]={...current,...(complete&&!past?{status:'cancelled',cancelledAt:stamp(),cancellationRequestStatus:'completed'}:{}),cancellation:{...current.cancellation,status:state,items,verifiedAt:stamp(),lockToken:null,lockUntil:0,error:null},updatedAt:stamp()};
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
          for(const item of items)if(item.refunded>0)queueNotification(root,{...scope,key:item.intentId+'|'+item.refunded,kind:'payment.refunded',amount:item.refunded/100,currency:item.currency});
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
