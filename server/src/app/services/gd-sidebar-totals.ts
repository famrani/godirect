// One badge unit per dossier or booking, even when several checks are pending.
export function gdSidebarTotals(source:string,data:any,uid:string):Record<string,number>{
 const rows=(v:any):any[]=>Array.isArray(v)?v.filter(Boolean):[];
 if(source==='admin'){
  const assets=rows(data?.assets).filter(a=>!a.archived&&!a.deletedAt&&(
    a.moderation?.status==='pending'||(!a.documents?.approved&&(
    a.documents?.status==='pendingReview'||a.documents?.pendingFiles>0||a.documents?.pendingWaivers>0))));
  const trips=rows(data?.trips).filter(x=>(!!x.damage&&x.damage.state!=='reviewed'&&x.review?.state!=='done')||
   (x.mode==='test'&&x.damage?.chargeStatus==='succeeded'&&x.damagePayout?.state!=='paid'));
  return {assets:assets.length,sites:rows(data?.siteReviews).length,trips:trips.length};
 }
 if(source==='sites')return {sites:['prefix','contact','home'].filter(k=>data?.moderation?.[k]?.status==='rejected').length};
 const mine=rows(data).filter(x=>x.ownerId===uid&&!x.deletedAt&&!x.archived);
 if(source==='assets')return {assets:mine.filter(x=>x.gd8tIntent!==false&&(
   x.moderation?.status==='rejected'||['refused','expiredDossier','incomplete','draft'].includes(x.documents?.status)||
   x.gd8tHold===true||x.publicationIssue==='owner_identity_required')).length};
 if(source==='bookings'){
  const trips=mine.filter(x=>!['cancelled','canceled','completed','rejected','declined','expired'].includes(x.status)&&(
   x.cancellationRequestStatus==='pending'||(x.status==='pending'&&!x.clickAndBoat&&!x.airbnb&&!x.externalBooking&&
   (x.workflow?.waitingFor==='admin_approval'||(!x.workflow?.waitingFor&&x.workflow?.adminApproved===false)))));
  return {trips:trips.length,ratings:mine.filter(x=>x.reviewEligible===true&&!x.reviewSubmitted).length};
 }
 return {};
}
