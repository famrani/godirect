import {gdVerified} from './registration-phone.js';
import {FirebaseService} from './firebase.service.js';
import {findAsset,isAssetType} from './asset-paths.service.js';
import {listingPublic} from './listing-billing.service.js';
import {platformAdministrator} from './account-access.service.js';
import {hasAssetPermission} from './asset-delegation.js';
import {legacySearchInterval} from './asset-search.service.js';
import {Request,Response} from 'express';

export function calendarRows(rows:any[],start:number,end:number,details:boolean):any[]{
 const valid=rows.filter(b=>Number.isFinite(Date.parse(b.startAt))&&Number.isFinite(Date.parse(b.endAt))&&Date.parse(b.endAt)>Date.parse(b.startAt)&&Date.parse(b.startAt)<end&&Date.parse(b.endAt)>start);
 if(details)return valid.map(b=>({id:String(b.id),startAt:b.startAt,endAt:b.endAt,status:String(b.status||'pending'),customerName:String(b.customerName||''),customerEmail:String(b.customerEmail||''),source:b.calendarSource||'booking'}));
 const periods=valid.filter(b=>!['cancelled','canceled','rejected','refused'].includes(String(b.status).toLowerCase())).map(b=>({a:Math.max(start,Date.parse(b.startAt)),z:Math.min(end,Date.parse(b.endAt))})).sort((a,b)=>a.a-b.a);
 const merged:Array<{a:number;z:number}>=[];
 for(const period of periods){const last=merged[merged.length-1];if(last&&period.a<=last.z)last.z=Math.max(last.z,period.z);else merged.push({...period});}
 // Public payload has no booking IDs, customer data, statuses or booking links.
 return merged.map(p=>({startAt:new Date(p.a).toISOString(),endAt:new Date(p.z).toISOString()}));
}
/** Calendar days touched by a reservation, with checkout treated as an exclusive endpoint. */
export function occupiedCalendarDays(rows:any[],start:number,end:number):string[]{
 const keys=new Set<string>();
 for(const event of calendarRows(rows,start,end,false)){
  for(const key of days(dayKey(Date.parse(event.startAt)),dayKey(Date.parse(event.endAt)-1)))keys.add(key);
 }
 return [...keys].sort();
}
import {days,dayKey} from './calendar-rates.js';
import {updateExisting} from './existing-transaction.js';
import {matchesSite} from './portal-sites.js';
export class AssetCalendarService {
 constructor(private store:FirebaseService){}
 edit=async(req:Request,res:Response)=>{
  const type=String(req.params.type),id=String(req.params.id);
  if(!isAssetType(type)||!/^[-\w]{1,128}$/.test(id)||!await matchesSite(this.store,req.hostname,type,id))return res.sendStatus(404);
  const token=/^Bearer (.+)$/.exec(req.headers.authorization||'')?.[1];let uid:string;
  try{if(!token)throw Error();uid=(await this.store.auth.verifyIdToken(token,true)).uid;}catch{return res.sendStatus(401);}
  const {start,end,action,rate}=req.body||{},keys=action==='baseRate'?[]:days(start,end);
  if((action!=='baseRate'&&!keys.length)||!['block','personal','open','rate','reset','baseRate'].includes(action)||(['rate','baseRate'].includes(action)&&(!Number.isFinite(rate)||rate<=0||rate>1000000||Math.abs(Math.round(rate*100)-rate*100)>0.000001)))return res.sendStatus(400);
  const whole=action==='block'||action==='personal';
  const ref=whole?(this.store.gd9Root?.('asset-calendar.ts:40')??this.store.db.ref()):this.store.db.ref('assets/'+type+'/'+id);let failure=403;
  const tx=await updateExisting(ref,(root:any)=>{const a=whole?root.assets?.[type]?.[id]:root;if(!a||a.deletedAt||a.ownerId!==uid)return;
   if(action==='baseRate'){a.pricing??={};a.pricing.basePrice=rate;return root;}
   if(action==='block'||action==='personal'){const legacy=type==='boat'?Object.values<any>(root.bnBookings||{}).filter(b=>String(b.assetId||b.boatId||'alegria')===id).map(legacySearchInterval):[];
   if([...Object.values<any>(root.bookings?.[type]?.[id]||{}),...legacy].some(b=>!['cancelled','canceled','rejected','refused'].includes(b.status)&&Number.isFinite(Date.parse(b.startAt))&&Number.isFinite(Date.parse(b.endAt))&&dayKey(Date.parse(b.startAt))<=end&&dayKey(Date.parse(b.endAt)-1)>=start)){failure=409;return;}}
   a.calendarDays??={};for(const k of keys){const v=a.calendarDays[k]??={};if(action==='rate')v.rate=rate;else if(action==='reset')delete v.rate;else if(action==='open')delete v.blocked;else v.blocked=true;if(!Object.keys(v).length)delete a.calendarDays[k];}return root;});
  return tx.committed?res.json({ok:true}):res.status(failure).json({error:failure===409?'booking_conflict':'owner_required'});
 };
 get=async(req:Request,res:Response)=>{
  res.setHeader('Cache-Control','private, no-store');
  const type=String(req.params.type),id=String(req.params.id);
  if(!isAssetType(type)||!/^[a-zA-Z0-9_-]{1,180}$/.test(id))return res.status(400).json({error:'invalid_asset_scope'});
  if(!await matchesSite(this.store,req.hostname,type,id))return res.status(404).json({error:'asset_not_found'});
  const start=Date.parse(String(req.query.start||'')),end=Date.parse(String(req.query.end||''));
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end-start>66*86400000)return res.status(400).json({error:'invalid_calendar_period'});
  const asset=await findAsset(this.store,id,type);if(!asset||asset.deletedAt)return res.status(404).json({error:'asset_not_found'});
  const exclude=req.query.excludeBookingId;
  if(exclude!==undefined&&(typeof exclude!=='string'||!/^[-\w]{1,128}$/.test(exclude)))
   return res.status(400).json({error:'invalid_booking_scope'});
  let requesterUid='';
  let isOwner=false;let details=false,canManageBookings=false;const token=/^Bearer (.+)$/.exec(req.headers.authorization||'')?.[1];
  if(token){let user:any;try{user=gdVerified(req,this.store,token)?.identity??await this.store.auth.verifyIdToken(token,true);}catch{return res.status(401).json({error:'authentication_required'});}
   const profile=(await this.store.db.ref(`backendusers/${user.uid}`).once('value')).val()||{};
   requesterUid=user.uid;isOwner=user.uid===asset.ownerId;canManageBookings=user.uid===asset.ownerId||await hasAssetPermission(this.store,user.uid,type,id,'bookings',user);
   details=canManageBookings||platformAdministrator(user,profile);
  }
  const data=(await this.store.db.ref(`bookings/${type}/${id}`).once('value')).val()||{};
  const excluded=typeof exclude==='string'?data[exclude]:null;
  if(exclude!==undefined&&(!requesterUid||!excluded||excluded.ownerId!==asset.ownerId||
     (requesterUid!==excluded.customerId&&requesterUid!==excluded.ownerId)))
   return res.status(404).json({error:'booking_not_found'});
  if(!excluded&&!details&&!await listingPublic(this.store,type,id,asset))return res.status(404).json({error:'asset_not_found'});
  const rows:any[]=Object.entries<any>(data).filter(([,b])=>b&&(!b.ownerId||b.ownerId===asset.ownerId)).map(([key,b])=>({...b,id:key,calendarSource:'booking'}));
  if(type==='boat'){
   const legacy=(await this.store.db.ref('bnBookings').once('value')).val()||{};
   for(const [key,b]of Object.entries<any>(legacy))if(b&&String(b.assetId||b.boatId||'alegria')===id&&(!b.assetType||b.assetType==='boat')&&(!b.ownerId||b.ownerId===asset.ownerId)&&!rows.some(row=>row.id===key||row.legacyBookingId===key))rows.push({...legacySearchInterval(b),id:key,calendarSource:'legacy'});
  }
  if(type==='boat')for(const [i,s] of (asset.gdClickBusy||[]).entries()){
   rows.push({id:'cb.'+i,calendarSource:'ical',status:'Click&Boat CSV',customerName:'Click&Boat',startAt:s.startAt,endAt:s.endAt});
  }
  const icalDepartures:string[]=[];
  if(type==='property'&&asset.gdIcalBusy?.length){
    const localBusy=new Set(occupiedCalendarDays(excluded?rows.filter(row=>row.id!==exclude):rows,start,end));
    for(const span of asset.gdIcalBusy){
      const k=dayKey(Date.parse(span.startAt));
      if(span.nights&&k>=dayKey(start)&&k<=dayKey(end)&&!localBusy.has(k)&&
        !asset.gdIcalBusy.some((x:any)=>x!==span&&Date.parse(x.startAt)<Date.parse(span.startAt)&&Date.parse(x.endAt)>Date.parse(span.startAt)))icalDepartures.push(k);
    }
  }
  // The classification is kept separately from the public asset.
  const stays=new Set<string>();
  if(details&&!excluded&&type==='property'&&asset.gdIcalBusy?.length){
   const meta=(await this.store.db.ref('gdIcalV1/property/'+id).once('value')).val();
   if(meta?.owner===asset.ownerId&&Array.isArray(meta.reserved))for(const key of meta.reserved)stays.add(key);
  }
  for(const [i,s] of (asset.gdIcalBusy||[]).entries()){
    rows.push({id:'ical.'+i,calendarSource:'ical',status:stays.has(s.startAt+'/'+s.endAt)?'airbnb_reserved':'Indisponible',customerName:type==='property'?'Airbnb':'Click&Boat',startAt:s.startAt,endAt:s.endAt});
  }
  return res.json({icalDepartures,assetName:asset.name,assetType:type,assetId:id,timeZone:'Europe/Paris',isOwner,currency:asset.pricing?.currency||'EUR',unit:asset.pricing?.pricingUnit||'day',basePrice:asset.pricing?.basePrice,days:Object.fromEntries(Object.entries<any>(asset.calendarDays||{}).filter(([k])=>k>=dayKey(start)&&k<=dayKey(end))),canViewDetails:details,canManageBookings,occupiedDays:occupiedCalendarDays(rows,start,end),events:calendarRows(excluded?rows.filter(row=>row.id!==exclude):rows,start,end,details&&!excluded),...(excluded?{excludedBookingId:exclude}:{})});
 };
}
