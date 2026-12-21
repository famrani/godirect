'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const strip=s=>require('node:module').stripTypeScriptTypes(s,{mode:'transform'});
const src=fs.readFileSync('server/src/app/services/gd-owner-finance.ts','utf8');
const finance=Function('PLATFORM_BOOKING_ACCOUNT',strip(src.replace(/^import .*$/gm,'').replace('export async','async'))+'\nreturn gdOwnerFinance')('godirect_platform');
function fixture(direct=false){
  const platform='godirect_platform',acct='acct_qa';
  const b={id:'b1',assetId:'boat1',assetType:'boat',ownerId:'owner',stripeMode:'test',status:'confirmed',
    rentalAmount:4200,bookingDeposit:210,securityDeposit:5000,currency:'EUR',stripeConnectedAccountId:acct,
    plan:{upfront:115000,atBooking:136000,online:275000,external:30000,items:[{method:'cash',due:30000},{method:'online',due:275000}]},
    externalReceipt:{minor:30000,receivedAt:'2026-12-18T16:56:00Z'},
    acceptedOffer:{state:'transferred',transferId:'tr_a',paidIntentId:'pi_a',ownerTransferMinor:110691,stripeFeeMinor:4309,payoutAccount:acct},
    workflow:{depositPaid:true,depositPaidProof:{intentId:'pi_a',kind:'booking_deposit',accountId:platform},
      balancePaid:true,balancePaidProof:{intentId:'pi_b',kind:'balance',accountId:direct?acct:platform}}};
  if(!direct)Object.assign(b,{gdBalancePlatform:true,gdBalanceTransfer:{state:'transferred',intentId:'pi_b',transferId:'tr_b'}});
  const pi={},tr={};
  for(const [k,amount,fee,net] of [['a',136000,4309,110691],['b',275000,8000,267000]]){
    pi['pi_'+k]={id:'pi_'+k,livemode:false,status:'succeeded',amount_received:amount,currency:'eur',
      metadata:{bookingPath:'bookings/boat/boat1/b1',ownerId:'owner',bookingId:'b1',assetId:'boat1',
        ...(k==='a'?{kind:'booking_deposit',combinedBookingOffer:'1'}:{kind:'balance',gdBalancePlatform:direct?'0':'1'})},
      latest_charge:{captured:true,id:'ch_'+k,created:123,balance_transaction:{amount,fee,net:amount-fee,currency:'eur'}}};
    tr['tr_'+k]={id:'tr_'+k,source_transaction:'ch_'+k,destination:acct,currency:'eur',amount:net,created:456,livemode:false,
      transfer_group:(k==='a'?'gd-offer-':'gd-balance-')+'pi_'+k};
  }
  const stripe={paymentIntents:{retrieve:async(id,params,opts)=>{
    assert.equal(opts.stripeAccount,id==='pi_b'&&direct?acct:undefined);
    return pi[id];
  }},transfers:{retrieve:async id=>tr[id]}};
  return {b,pi,tr,run:()=>finance(b,stripe)};
}
(async()=>{
  for(const direct of [true,false]){
    const f=fixture(direct),r=await f.run();
    assert.deepEqual(r.rows.map(x=>x.net),[110691,267000]);
    assert.deepEqual(r.rows.map(x=>x.state),['sent',direct?'direct':'sent']);
    assert.equal(r.fees,12309);assert.equal(r.net,407691);assert.equal(r.credited,r.net);
    assert.equal(r.complete,true);assert.equal(r.platformFee,21000);
    delete f.b.externalReceipt;
    const pending=await f.run();
    assert.equal(pending.complete,false);assert.equal(pending.credited,377691);
    f.pi.pi_b.latest_charge.balance_transaction=null;
    const partial=await f.run();
    assert.equal(partial.net,null);assert.equal(partial.fees,null);assert.equal(partial.credited,110691);
  }
  const f=fixture();
  delete f.b.gdBalanceTransfer;
  assert.equal((await f.run()).credited,140691);
  f.b.gdPayoutHold=true;
  assert.equal((await f.run()).rows[1].state,'hold');
  f.b.workflow.balancePaid=false;delete f.b.workflow.balancePaidProof;
  assert.equal((await f.run()).net,null);
  f.b.plan.online=0;f.b.rentalAmount=1450;f.b.plan.items=[{method:'cash',due:20000},{method:'other',due:10000}];
  const single=await f.run();
  assert.equal(single.rows.length,1);assert.equal(single.net,140691);assert.equal(single.cash,20000);assert.equal(single.other,10000);
  for(const change of [
    x=>x.tr.tr_b.reversed=true,x=>x.pi.pi_a.metadata=null,x=>x.b.status='cancelled',
    x=>x.b.externalReceipt.minor=1,x=>x.pi.pi_a.latest_charge.amount_refunded=100,
    x=>x.tr.tr_a.destination='acct_wrong',x=>x.pi.pi_b.livemode=true,x=>x.b.workflow.balancePaidProof.accountId='acct_wrong'
  ]){
    const x=fixture();change(x);const r=await x.run();
    assert.equal(r.review,true);assert.equal(r.net,null);assert.equal(r.credited,null);
  }
  assert.equal((await finance(fixture().b)).net,null);
  console.log('PASS owner recap, direct and deferred Stripe, fees, cash, other, pending, missing data, cancellation, refund, reversal, account checks (mocked)');
})().catch(err=>{console.error(err);process.exitCode=1});

async function adminTest(){
  const svc=fs.readFileSync('server/src/app/services/bookings.service.ts','utf8');
  const web=fs.readFileSync('server/src/app/components/webServer.component.ts','utf8');
  const code=svc.slice(svc.indexOf('  platformTripFinance='),svc.indexOf('  adminBookingGet='));
  const api=Function('gdOwnerFinance',strip('class API {\n'+code+'}\n')+'return new API();')(finance);
  const x=fixture();let reads=0,owner='owner';
  api.firebase={db:{ref:path=>({once:async()=>{reads++;return {val:()=>path==='assets/boat/boat1/ownerId'?owner:x.b}}})}};
  const res={setHeader(k,v){assert.match(v,/no-store/)},status(s){this.code=s;return this},json(v){return v}};
  const req={params:{type:'boat',id:'boat1',bookingId:'b1'}};
  const route=web.split("'/api/platform/admin/trips/:type/:id/:bookingId/finance',this.asyncRoute(")[1].split('}));')[0]+'}';
  const handler=Function('return '+route).call({accounts:{verifiedChargeAdmin:async()=>{throw Error('forbidden')}},bookings:api});
  await assert.rejects(handler(req,res),/forbidden/);assert.equal(reads,0);
  await api.platformTripFinance({params:{...req.params,id:'../x'}},res);assert.equal(res.code,400);assert.equal(reads,0);
  owner='other';await api.platformTripFinance(req,res);assert.equal(res.code,404);
  owner='owner';x.b.workflow={};x.b.acceptedOffer={state:'unpaid'};
  const r=await api.platformTripFinance(req,res);assert.equal(r.rows.length,2);assert.equal(r.net,null);
  delete x.b.plan;delete x.b.acceptedOffer;x.b.cashSettlement={cashMinor:9900,receivedAt:'2026-01-01'};
  assert.equal((await api.platformTripFinance(req,res)).cash,9900);
  console.log('PASS admin authentication gate, invalid scope, owner mismatch, split and legacy (mocked)');
}
adminTest().catch(err=>{console.error(err);process.exitCode=1});
