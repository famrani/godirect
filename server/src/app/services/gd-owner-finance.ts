import type Stripe from 'stripe';
import {PLATFORM_BOOKING_ACCOUNT} from './booking-fee-policy.js';

const minor=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const options={timeout:3500,maxNetworkRetries:0};

// Read-only. A customer payment and a transfer to the owner are separate events.
async function payment(b:any,stripe:Stripe|undefined,second:boolean){
  const plan=b.plan, offer=b.acceptedOffer, w=b.workflow;
  const gross:number=second?plan.online:plan.upfront;
  const charged:number=second?gross:plan.atBooking;
  const row={second,gross,charged};
  const check={...row,state:'check'};
  const proof=second?w?.balancePaidProof:w?.depositPaidProof;
  const direct=second&&b.gdBalancePlatform!==true;
  const flow=second?b.gdBalanceTransfer:offer;
  if(!(second?w?.balancePaid:w?.depositPaid))
    return proof||flow?.transferId||flow?.paidIntentId?check:{...row,state:'unpaid'};
  if(!stripe||!proof?.intentId||!['test','live'].includes(b.stripeMode)||
      proof.kind!==(second?'balance':'booking_deposit')||
      !/^acct_[a-zA-Z0-9]+$/.test(offer.payoutAccount||'')||
      proof.accountId!==(direct?offer.payoutAccount:PLATFORM_BOOKING_ACCOUNT)||
      (direct&&(b.stripeConnectedAccountId!==proof.accountId||flow))||
      (second?flow&&flow.intentId!==proof.intentId:offer.paidIntentId!==proof.intentId))return check;
  try{
    const [pi,tr]=await Promise.all([
      stripe.paymentIntents.retrieve(proof.intentId,{expand:['latest_charge.balance_transaction']},
        direct?{...options,stripeAccount:proof.accountId}:options),
      flow?.transferId?stripe.transfers.retrieve(flow.transferId,{},options):undefined
    ]);
    const m=pi.metadata,c=pi.latest_charge;
    if(pi.id!==proof.intentId||pi.status!=='succeeded'||pi.amount_received!==charged||
        pi.currency!==String(b.currency).toLowerCase()||pi.livemode!==(b.stripeMode==='live')||
        !m||m.bookingId!==b.id||m.assetId!==b.assetId||m.ownerId!==b.ownerId||m.kind!==proof.kind||
        m.bookingPath!==['bookings',b.assetType,b.assetId,b.id].join('/')||
        (second?(m.gdBalancePlatform==='1')!==!direct:m.combinedBookingOffer!=='1')||
        !c||typeof c==='string'||!c.captured||c.disputed||c.refunded||c.amount_refunded)return check;
    const tx=c.balance_transaction;
    if(!tx||typeof tx==='string')return {...row,state:'fee',ref:pi.id};
    if(tx.currency!==pi.currency||tx.amount!==charged||!minor(tx.fee)||tx.fee>gross||
       tx.net!==charged-tx.fee)return check;
    const net=gross-tx.fee;
    const amounts={...row,fee:tx.fee,net};
    if(direct)return {...amounts,state:'direct',ref:pi.id,date:c.created*1000};
    if((flow?.stripeFeeMinor!=null&&flow.stripeFeeMinor!==tx.fee)||
       (flow?.ownerTransferMinor!=null&&flow.ownerTransferMinor!==net))return check;
    if(flow?.state!=='transferred'){
      if(tr)return check;
      return {...amounts,state:b.gdPayoutHold||offer.incident?'hold':'pending',ref:pi.id};
    }
    if(!tr||tr.id!==flow.transferId||tr.destination!==offer.payoutAccount||
       tr.source_transaction!==c.id||tr.transfer_group!==(second?'gd-balance-':'gd-offer-')+pi.id||
       tr.livemode!==pi.livemode||tr.currency!==pi.currency||tr.amount!==net||
       tr.reversed||tr.amount_reversed)return check;
    return {...amounts,state:'sent',ref:tr.id,date:tr.created*1000};
  }catch{return check;}
}

export async function gdOwnerFinance(b:any,stripe?:Stripe){
  const p=b.plan;
  if(String(b.currency).toUpperCase()!=='EUR'||!p||![p.upfront,p.online,p.external,p.atBooking].every(minor)||p.atBooking<p.upfront||
     !Array.isArray(p.items)||p.upfront+p.online+p.external!==Math.round(b.rentalAmount*100)||
     p.atBooking-p.upfront!==Math.round(b.bookingDeposit*100))return null;
  let cash=0,other=0;
  for(const item of p.items){
    if(!minor(item?.due))return null;
    if(item.method==='cash')cash+=item.due;
    if(item.method==='other')other+=item.due;
  }
  if(cash+other!==p.external)return null;
  const receipt=b.externalReceipt;
  const received=!!receipt&&receipt.minor===p.external&&Number.isFinite(Date.parse(receipt.receivedAt));
  const rows=await Promise.all((p.online?[false,true]:[false]).map(second=>payment(b,stripe,second)));
  const review=!!(b.financialReviewRequired||b.cashReturns?.rent||b.cashCancellationAt||
    ['cancelled','rejected'].includes(b.status)||['pending','approved','completed'].includes(b.cancellationRequestStatus)||
    (receipt&&!received)||rows.some(r=>r.state==='check'));
  let fees=0,credited=received?p.external:0;
  let known=true,complete=!p.external||received;
  for(const r of rows){
    if('fee' in r&&minor(r.fee))fees+=r.fee;
    else known=false;
    if('net' in r&&minor(r.net)&&(r.state==='sent'||r.state==='direct'))credited+=r.net;
    else complete=false;
  }
  const gross=p.upfront+p.online+p.external;
  return {rows,review,cash,other,received,receivedAt:received?receipt.receivedAt:null,
    gross,platformFee:p.atBooking-p.upfront,fees:known?fees:null,
    credited:review?null:credited,net:review||!known?null:gross-fees,complete:!review&&complete};
}
