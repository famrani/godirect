/** Use server-recorded payment proofs; a confirmed booking alone may still owe the balance. */
export function canReviewStay(b:any,now=Date.now()):boolean {
 if(!b||!['confirmed','completed'].includes(b.status)||(!Number.isFinite(Date.parse(b.endAt))||(b.stripeMode!=='test'&&Date.parse(b.endAt)>now))||
    !b.ownerId||!b.customerId||b.ownerId===b.customerId||['guest','external'].includes(b.customerId)||
    b.cancellationRequestStatus==='pending'||(b.cancellation&&b.cancellation.mode!=='past_refund')||b.cashSettlement?.rentReturnedAt||
    b.financialReviewRequired||b.workflow?.version!==25)return false;
 if(b.plan?.external&&b.externalReceipt?.minor!==b.plan.external)return false;
 const amounts=[b.bookingDeposit,b.balanceAmount].map(v=>v==null?NaN:Number(v));
 if(!amounts.every(n=>Number.isFinite(n)&&n>=0))return false;
 const [deposit,balance]=amounts,w=b.workflow;
 return (deposit===0||w.depositPaid===true)&&
   (balance===0||w.balancePaid===true)&&(b.paymentMode!=='cash'||Number(b.rentalAmount)===0||!!b.cashSettlement?.receivedAt);
}
