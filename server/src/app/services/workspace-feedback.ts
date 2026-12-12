const types=new Set(['boat','car','property','parking','pool']);
export function feedbackRows(data:any):any[]{const out:any[]=[];for(const [key,value]of Object.entries<any>(data||{})){if(types.has(key)){for(const [id,items]of Object.entries<any>(value||{}))for(const [fid,row]of Object.entries<any>(items||{}))if(row&&typeof row==='object')out.push({...row,feedbackId:fid,assetType:key,assetId:id});}else if(value&&typeof value==='object'){const type=value.assetType||value.resourceType||(value.boatId?'boat':null),id=value.assetId||value.resourceId||value.boatId;if(types.has(type)&&typeof id==='string'&&/^[a-z0-9][a-z0-9_-]*$/.test(id))out.push({...value,feedbackId:key,assetType:type,assetId:id});}}return out.filter(r=>r.status!=='deleted');}
function validStayReview(r:any){
 return !!r && r.status!=='deleted' && !!r.bookingId && !!r.ownerId && !!r.customerId &&
  r.ownerId!==r.customerId && Number.isInteger(r.rating) && r.rating>=1 && r.rating<=5 &&
  (r.authorRole==='owner'?r.userId===r.ownerId:r.authorRole==='client'&&r.userId===r.customerId);
}
function pairKey(r:any){
 return JSON.stringify([r.assetType,r.assetId,r.bookingId,r.ownerId,r.customerId]);
}
function pairedKeys(rows:any[]){
 const owners=new Set(rows.filter(r=>validStayReview(r)&&r.authorRole==='owner').map(pairKey));
 return new Set(rows.filter(r=>validStayReview(r)&&r.authorRole==='client').map(pairKey).filter(k=>owners.has(k)));
}
export function privateReviews(rows:any[],uid:string){
 const paired=pairedKeys(rows);
 return rows.map(r=>!r.bookingId||!['owner','client'].includes(r.authorRole)||r.userId===uid||paired.has(pairKey(r))&&validStayReview(r)
  ?r:{locked:true,authorRole:r.authorRole,assetType:r.assetType,assetId:r.assetId,bookingId:r.bookingId});
}
export function stayReviewState(b:any,role:'owner'|'client',owner:any,client:any){
 const matches=(r:any,author:string)=>validStayReview(r)&&r.authorRole===author&&r.bookingId===b.id&&r.ownerId===b.ownerId&&r.customerId===b.customerId;
 const mine=role==='owner'?owner:client,other=role==='owner'?client:owner;
 const reviewSubmitted=matches(mine,role);
 const received=matches(other,role==='owner'?'client':'owner');
 return {reviewSubmitted,reviewLocked:received&&!reviewSubmitted,
  receivedReview:received&&reviewSubmitted?{rating:other.rating,comments:String(other.comments||''),date:String(other.date||'')}:null};
}
export function publicFeedback(row:any){
 if(row.locked)return {locked:true,direction:row.authorRole==='owner'?'owner-to-client':'client-to-owner',assetType:row.assetType,assetId:row.assetId,bookingId:row.bookingId};
 return {direction:row.authorRole==='owner'?'owner-to-client':row.authorRole==='client'?'client-to-owner':'legacy',feedbackId:row.feedbackId,assetType:row.assetType,assetId:row.assetId,bookingId:String(row.bookingId||''),rating:Number(row.rating??row.rate)||0,comments:String(row.comments||row.description||''),date:String(row.date||'')};}

export function ratingSummary(reviews:{rating:number}[]){
 return reviews.length?{count:reviews.length,average:reviews.reduce((total,r)=>total+r.rating,0)/reviews.length}:null;
}
export function listingReviewCards(data:any,ownerId:string){
 const rows=Object.values<any>(data||{}),paired=pairedKeys(rows);
 return rows.filter(r=>r?.authorRole==='client'&&(!r.bookingId||paired.has(pairKey(r)))&&r.ownerId===ownerId&&r.userId===r.customerId&&r.status!=='deleted'&&Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5)
  .map(r=>({rating:r.rating,comments:String(r.comments||''),date:String(r.date||'')}))
  .sort((a,b)=>b.date.localeCompare(a.date));
}

export function renterReviewCards(data:any,customerId:string){
 if(!customerId||['guest','external'].includes(customerId))return [];
 const rows=feedbackRows(data),paired=pairedKeys(rows);
 return rows.filter(r=>paired.has(pairKey(r))&&r.authorRole==='owner'&&r.customerId===customerId&&r.ownerId&&r.userId===r.ownerId&&r.ownerId!==customerId&&r.bookingId&&Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5)
  .map(r=>({rating:r.rating,comments:String(r.comments||''),date:String(r.date||'')}))
  .sort((a,b)=>b.date.localeCompare(a.date));
}

export function clickAndBoatReviewDisplay(data:any){
 if(data?.source!=='Click&Boat'||typeof data.sourceUrl!=='string'||typeof data.overallRating!=='number'||!Number.isFinite(data.overallRating)||data.overallRating<1||data.overallRating>5)return null;
 let url:URL;try{url=new URL(data.sourceUrl);}catch{return null;}
 if(url.origin!=='https://www.clickandboat.com'||url.username||url.password||!/^\/(location-bateau|en\/boat-rental)\//.test(url.pathname))return null;
 const reviews=Object.values<any>(data.reviews||{}).filter(r=>typeof r?.summary==='string'&&r.summary.trim()&&typeof r.reviewDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.reviewDate))
  .map(r=>({summary:r.summary.slice(0,2000),date:r.reviewDate})).sort((a,b)=>b.date.localeCompare(a.date));
 if(!reviews.length)return null;
 return {overallRating:data.overallRating,sourceUrl:url.origin+url.pathname,reviews};
}
