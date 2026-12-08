// R22.5: only trusted server code writes workflow proofs.
export function initialWorkflow(origin:'admin'|'customer') {
  return {version:25,origin,adminApproved:origin==='admin',depositPaid:false,warrantyProvided:false};
}
export function advanceReservation(b:any):any {
  if(b.workflow?.version!==25)return b;
  const w=b.workflow;
  const deposit=Number(b.bookingDeposit)===0||w.depositPaid===true;
  const cash=b.paymentMode==='cash';
  const warranty=Number(b.securityDeposit)===0||w.warrantyProvided===true;
  const flow=b.platformRental;
  const authorized=['authorized','capturing','captured','transferring','refunding','transferred'].includes(flow?.state);
  const ready=(flow ? authorized && (!flow.handoverV1 || deposit) : deposit)&&((cash&&!b.platformBookingFee)||warranty)&&w.adminApproved===true;
  const terminal=['cancelled','rejected','completed'].includes(b.status);
  return {...b,status:terminal?b.status:ready?'confirmed':'pending',
    paymentStatus:flow ? (['captured','transferring','refunding','transferred'].includes(flow.state)?'paid':authorized?'authorized':'unpaid') : (w.balancePaid||(cash&&b.cashSettlement&&Number(b.balanceAmount)===0))?'paid':cash&&!b.platformBookingFee?(b.cashSettlement?.cashMinor>0?'partially_paid':'unpaid'):deposit?'deposit_paid':'unpaid',
    warrantyStatus:cash&&!b.platformBookingFee?(b.cashSettlement?.warrantyReturnedAt?'returned':b.cashSettlement?.warrantyMinor>0?'cash_received':'pending'):warranty?(w.warrantyProvidedProof?.kind==='security_payment'?'paid':'provided'):'pending',
    workflow:{...w,depositComplete:deposit,warrantyComplete:warranty,
      waitingFor:flow&&!authorized?'rental_authorization':(!flow||flow.handoverV1)&&!deposit?'deposit':(!cash||b.platformBookingFee)&&!warranty?'warranty':!w.adminApproved?'admin_approval':'none'},
    ...(ready&&!terminal&&!b.confirmedAt?{confirmedAt:new Date().toISOString()}:{} )};
}
