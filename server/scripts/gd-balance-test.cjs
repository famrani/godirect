'use strict';
// In-memory test only. No Firebase, Stripe, network or live credentials.
const assert=require('node:assert/strict'),fs=require('node:fs');
const read=name=>fs.readFileSync('server/src/app/services/'+name+'.ts','utf8');
const ts=s=>require('node:module').stripTypeScriptTypes(s,{mode:'transform'});
const pay=read('payments.service'), worker=read('platform-rental-payment');
const component=fs.readFileSync('app/src/app/home/my-bookings/my-bookings.component.ts','utf8');
const method=name=>{
  const start=component.indexOf('\n  '+name+'(');
  assert(start>=0,name);
  return component.slice(start+1).split(/\n(?=  [a-zA-Z])/)[0];
};
const ui=Function(ts('class UI {\n'+['paymentApproved','gdBalanceHint','gdCanAsk','gdCanCollect','gdDeskBooking','gdDeskReady','canPay','money','active','warrantyDone','depositDone','balanceDone'].map(method).join('\n')+'\n}\n')+'return new UI()')();
ui.paymentBlocked=b=>!!b.cancel;
const path='bookings/boat/test/b1',b={id:'b1',assetId:'test',assetType:'boat',customerId:'renter',ownerId:'owner',ownerHandoverAccess:true,
 status:'confirmed',stripeMode:'test',currency:'EUR',platformBookingFee:true,paymentMode:'online',bookingDeposit:210,securityDeposit:0,
 balanceAmount:2750,plan:{atBooking:136000,online:275000,external:30000},acceptedOffer:{state:'paid',payoutAccount:'acct_test',paidIntentId:'pi_first'},
 workflow:{version:25,adminApproved:true,depositPaid:true,depositPaidProof:{intentId:'pi_first'}}};
const rows={[path]:b,'owners/owner':{uid:'owner'},'bookingsByCustomer/renter/boat/b1':path};
const db={ref:k=>({k,once:async()=>({val:()=>rows[k]}),transaction:async f=>{rows[k]=f(rows[k]);return {committed:!!rows[k]}},set:async v=>{rows[k]=v}})};
let intent,transfer,creates=0,sends=0;
const stripe={accounts:{retrieve:async()=>({capabilities:{transfers:'active'}})},paymentIntents:{
 create:async(o,opts)=>{assert.equal(opts.stripeAccount,undefined);creates++;return intent={...o,id:'pi_two',client_secret:'mock',status:'requires_payment_method',livemode:false}},
 update:async(id,o)=>Object.assign(intent,o),retrieve:async()=>intent},
 transfers:{list:async()=>({data:transfer?[transfer]:[]}),create:async(o,opts)=>{assert.equal(opts.idempotencyKey,'gd-balance-pi_two');sends++;return transfer={...o,id:'tr_test'}}}};
const deps={domainAssetId:()=>true,stripeReturnOrigin:async()=>{throw Error("bad host")},PLATFORM_BOOKING_ACCOUNT:'godirect_platform',offerEnabled:()=>true,ownerStripeTestMode:()=>true,
 bookingPaymentApproved:v=>v.workflow.adminApproved,cancellationBlocksPayment:v=>!!v.cancel,closed:v=>!!v.cancel,
 ownerStripeAccountId:()=> 'acct_test',assertOwnerTestAccount:()=>{},schema:{parse:x=>x},requireUser:r=>r.actor,
 matchesSite:async()=>true,findAsset:async()=>({ownerId:'owner'}),ensureReservationWorkflow:async()=>rows[path],
 bookingPayments:async()=>Object.entries(rows).filter(([k])=>k.startsWith('payments/')).map(([,v])=>v),
 stripeBookingOptions:()=>({}),randomUUID:()=>crypto.randomUUID(),connectedCustomer:async()=>({id:'cus_test',email:'qa@example.org'}),
 updateExisting:async(ref,f)=>{const v=f(rows[ref.k]);if(v)rows[ref.k]=v;return {committed:!!v,snapshot:{val:()=>v}}},
 matchesBookingPath:()=>true,platformRentalBookingPath:()=>path,process:{env:{STRIPE_SECRET_KEY:'sk_test_mock',STRIPE_PLATFORM_BOOKING_WEBHOOK_SECRET:'mock'}}};
const webhook=read('stripe.service'),flow=read('reservation-workflow');
Object.assign(deps,{advanceReservation:Function(ts(flow.replaceAll('export function','function'))+';return advanceReservation')(),emitNotification:async()=>{}});
const code=pay.slice(pay.indexOf('function gdOnlineDeskBalance'),pay.indexOf('const schema='))+
 read('booking-offer').split('export function offerSettlementAmounts')[1].split('\n}')[0].replace(/^\(/,'function offerSettlementAmounts(')+'\n}\nclass Service {\n'+
 pay.slice(pay.indexOf('  checkout=async'),pay.lastIndexOf('}'))+
 webhook.slice(webhook.indexOf('  private async handleWebhook'),webhook.indexOf('  async reconcileHostedFee'))+
 worker.slice(worker.indexOf('  private async releasePrepaidBalance'),worker.indexOf('  private async reconcileOffer'))+'\n}';
const api=Function(...Object.keys(deps),ts(code)+';return new Service()')(...Object.values(deps));
Object.assign(api,{firebase:{db},store:{db},stripeSvc:{stripe},stripe});
const checkout=(actor,minor,qr=false)=>api.checkout({actor,headers:{host:'owner01.godirect.fr'},body:{returnOrigin:'https://owner01.godirect.fr',bookingId:'b1',kind:'balance',...(minor?{gdDesk:{qr,type:'boat',assetId:'test',currency:'EUR',minor}}:{})}},
 {setHeader(){},status(){return this},json:x=>x});
(async()=>{
 for(const admin of [false,true]){
   ui.admin=admin;
   const ready=v=>admin?ui.gdDeskReady(v):ui.canPay(v,'balance');
   assert.equal(ready(b),true);
   for(const change of [{cancel:true},{status:'pending'},{stripeMode:'live'},{securityDeposit:250},{balanceAmount:3050},{workflow:{...b.workflow,adminApproved:false}},{workflow:{...b.workflow,balancePaid:true}}])
     assert.equal(ready({...b,...change}),false);
 }
 assert.ok((await checkout('owner',305000)).error);
 assert.ok((await checkout('other',275000)).error);
 for(const change of [{cancel:true},{status:'pending'},{stripeMode:'live'},{securityDeposit:250},{workflow:{...b.workflow,adminApproved:false}}]){
   rows[path]={...b,...change};assert.ok((await checkout('renter')).error);
 }
 rows[path]=b;
 let session;
 stripe.checkout={sessions:{
   create:async(o,opts)=>{
     assert.equal(opts.stripeAccount,undefined);assert.deepEqual(o.payment_method_types,['card']);
     assert.equal(o.customer,undefined);assert.equal(o.line_items.length,1);
     const {unit_amount:amount,currency}=o.line_items[0].price_data;
     assert.equal(amount,275000);
     intent={amount,currency,id:'pi_two',metadata:o.payment_intent_data.metadata,livemode:false};
     return session={...o,amount_total:amount,currency,livemode:false,id:'cs_'+(++creates),status:'open',url:'https://checkout.stripe.com/'+creates};
   },
   retrieve:async id=>{assert.equal(id,session.id);return session},
   expire:async id=>{assert.equal(id,session.id);session.status='expired';return session}
 }};
 api.validBookingPath=p=>p===path;
 rows['payments/pi_old']={bookingPath:path,ownerId:'owner',customerUid:'renter',kind:'balance',status:'requires_payment_method',
    stripeConnectedAccountId:'godirect_platform',stripePaymentIntentId:'pi_old'};
 intent={id:'pi_old',amount:275000,currency:'eur',status:'requires_payment_method',metadata:{
   bookingId:'b1',bookingPath:path,kind:'balance',assetId:'test',ownerId:'owner',platform:'godirect',gdBalancePlatform:'1',paymentScope:'platform_booking'}};
 stripe.paymentIntents.cancel=async id=>{assert.equal(id,'pi_old');return {status:'canceled'}};
 const first=await checkout('owner',275000);
 assert.equal(rows['payments/pi_old'].status,'canceled');
 assert.equal(first.url,session.url);
 assert.match(session.success_url,/owner01.godirect.fr\/boat\/test\/admin\/reservations/);
 assert.equal((await checkout('owner',275000)).url,first.url);
 assert.equal(creates,1);
 const old=session;
 const next=await checkout('renter');
 assert.equal(old.status,'expired');assert.notEqual(first.url,next.url);
 assert.match(session.success_url,/my-bookings/);
 assert.equal(await api.syncHostedBalance(path,rows[path],'wrong'),'pending');
 assert.equal(await api.syncHostedBalance(path,rows[path],session.metadata.gdHostedBalance),'expired');
 assert.equal(rows[path].checkoutOperations.hostedBalance,undefined);
 assert.ok((await checkout('other',275000,true)).error);
 assert.ok((await checkout('owner',305000,true)).error);
 const qr=await checkout('owner',275000,true);
 assert.equal(qr.url,session.url);
 assert.equal(qr.attempt,session.metadata.gdHostedBalance);
 assert.equal(qr.expiresAt,session.expires_at);
 assert.equal(session.success_url,'https://owner01.godirect.fr/api/payments/qr-return');
 assert.equal(session.cancel_url,session.success_url+'?cancel=1');
 assert.equal((await checkout('owner',275000,true)).url,qr.url);
 const tags=session.metadata;
 session.metadata=null;
 await assert.rejects(api.syncHostedBalance(path,rows[path]),/payment_scope_mismatch/);
 session.metadata=tags;
 assert.equal(await api.syncHostedBalance(path,rows[path],qr.attempt),'expired');
 const renewed=await checkout('owner',275000,true);
 assert.notEqual(renewed.attempt,qr.attempt);
 assert.equal(await api.syncHostedBalance(path,rows[path],qr.attempt),'pending');
 Object.assign(intent,{status:'succeeded',amount_received:275000,latest_charge:{id:'ch_test',captured:true,balance_transaction:{amount:275000,currency:'eur',fee:4000}}});
 Object.assign(session,{payment_status:'paid',status:'complete',payment_intent:intent});
 assert.ok((await checkout('owner',275000)).error);
 stripe.webhooks={constructEvent:body=>body};
 Object.assign(api,{recordPaymentMessage:async()=>{},cancellations:{reconcilePayment:async()=>{}}});
 const notify=async (obj,type='payment_intent.succeeded')=>api.handleWebhook({header:()=> 'mock',body:{type,id:'evt',livemode:false,data:{object:obj}}},
   {status(){return this},json:r=>r},true);
 intent.amount_received=305000;
 await assert.rejects(notify(intent),/payment_scope_mismatch/);
 intent.amount_received=275000;
 assert.equal(rows[path].workflow.balancePaid,undefined);
 assert.ok((await notify(session,'checkout.session.completed')).received);
 assert.ok((await notify(intent)).received);
 assert.equal(rows['payments/pi_two'].amount,2750);
 assert.equal(rows[path].checkoutOperations.hostedBalance,undefined);
 const v=rows[path];
 assert.equal(v.workflow.balancePaid,true);
 assert.equal(v.paymentStatus,'deposit_paid'); // external fuel still outstanding
 assert.ok((await checkout('owner',275000)).error);
 assert.ok((await checkout('renter')).error);
 const tick=()=>api.releasePrepaidBalance(db.ref(path),rows[path]);
 await tick();assert.equal(sends,0);
 v.acceptedOffer.handoverAt=123;await tick();assert.equal(sends,0);
 v.acceptedOffer.state='transferred';v.gdPayoutHold=true;await tick();assert.equal(sends,0);
 v.gdPayoutHold=false;intent.latest_charge.disputed=true;await tick();assert.equal(sends,0);
 intent.latest_charge.disputed=false;await tick();await tick();
 assert.equal(sends,1);assert.equal(transfer.amount,271000);
 assert.equal(rows[path].gdBalanceTransfer.state,'transferred');
 console.log('PASS owner, renter, blocked states, QR, null metadata, hosted sessions, cancel, account switch, webhook replay, separate cash, deferred net transfer (mocked)');
})().catch(e=>{console.error(e);process.exitCode=1});
