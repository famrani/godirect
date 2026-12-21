// R22.5: only trusted server code writes workflow proofs.
export function initialWorkflow(origin:'admin'|'customer') {
  return {version:25,origin,adminApproved:origin==='admin',depositPaid:false,warrantyProvided:false};
}
// Approval precedes payment. Final confirmation can still require payment and a card.
export function bookingPaymentApproved(b:any):boolean {
  if(b?.workflow?.adminApproved===true)return true;
  return b?.workflow?.version!==25 && b?.workflow?.adminApproved==null &&
    (b?.status==='confirmed'||b?.status==='completed');
}
export function advanceReservation(b:any):any {
  if(b.workflow?.version!==25)return b;
  if(b.airbnb||b.externalBooking)return {...b,paymentStatus:'external'};
  const w=b.workflow;
  const deposit=Number(b.bookingDeposit)===0||w.depositPaid===true;
  const cash=b.paymentMode==='cash';
  const warranty=Number(b.securityDeposit)===0||w.warrantyProvided===true;
  const flow=b.platformRental;
  const authorized=['authorized','capturing','captured','transferring','refunding','transferred'].includes(flow?.state);
  const ready=(flow ? authorized && (!flow.handoverV1 || deposit) : deposit)&&((cash&&!b.platformBookingFee)||warranty)&&w.adminApproved===true;
  const cardWarranty=b.platformBookingFee||b.clickAndBoat;
  const terminal=['cancelled','rejected','completed'].includes(b.status);
  return {...b,status:terminal?b.status:b.clickAndBoat||ready?'confirmed':'pending',
    paymentStatus:b.plan?(deposit?((!b.plan.online||w.balancePaid)&&(!b.plan.external||b.externalReceipt?.minor===b.plan.external)?'paid':'deposit_paid'):'unpaid'):b.clickAndBoat&&Number(b.balanceAmount)===0?'paid':flow ? (['captured','transferring','refunding','transferred'].includes(flow.state)?'paid':authorized?'authorized':'unpaid') : (w.balancePaid||(cash&&b.cashSettlement&&Number(b.balanceAmount)===0))?'paid':cash&&!b.platformBookingFee?(b.cashSettlement?.cashMinor>0?'partially_paid':'unpaid'):b.clickAndBoat?'unpaid':deposit?'deposit_paid':'unpaid',
    warrantyStatus:cash&&!cardWarranty?(b.cashSettlement?.warrantyReturnedAt?'returned':b.cashSettlement?.warrantyMinor>0?'cash_received':'pending'):warranty?(w.warrantyProvidedProof?.kind==='security_payment'?'paid':'provided'):'pending',
    workflow:{...w,depositComplete:deposit,warrantyComplete:warranty,
      waitingFor:!bookingPaymentApproved(b)?'admin_approval':flow&&!authorized?'rental_authorization':(!flow||flow.handoverV1)&&!deposit?'deposit':(!cash||b.platformBookingFee)&&!warranty?'warranty':'none'},
    ...(ready&&!terminal&&!b.confirmedAt?{confirmedAt:new Date().toISOString()}:{} )};
}
