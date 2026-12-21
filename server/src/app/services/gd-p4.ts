import {gdDuring} from './gd-p2.js';

// Only called on rows already checked by canMessage and the portal's site filter.
const fold=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function category(c:any,uid:string,admin:boolean){
 if(c.kind==='concierge_admin')return c.recipientId===uid&&!admin?'godirect':'concierges';
 if(c.kind==='concierge')return c.ownerId===uid?'concierges':'owners';
 if(c.audience==='management')return admin&&c.ownerId!==uid?'owners':'godirect';
 return c.customerId===uid?'owners':'customers';
}
export function recipientPage(rows:any[],query:any,uid:string,admin:boolean){
 const offset=/^\d{1,9}$/.test(String(query.offset||''))?Number(query.offset):0;
 const limit=25;
 const search=fold(String(query.search||'').trim().slice(0,100));
 const subset=rows.filter(c=>{
  if(query.group&&category(c,uid,admin)!==query.group)return false;
  if(query.targetKind&&(query.targetKind!==c.kind||(query.targetBooking||'')!==(c.bookingId||'')||
    (query.targetAudience||'management')!==c.audience||(query.targetRecipient&&query.targetRecipient!==c.recipientId)))return false;
  if(!search)return true;
  return fold([c.assetName,c.assetId,c.title,c.ownerName,c.recipientName,c.listingOwner?.prefix,
   c.listingOwner?.name,c.listingOwner?.email,c.bookingId,c.bookingId?'GD-'+String(c.bookingId).slice(-8):''].join(' ')).includes(search);
 });
 const key=(c:any)=>[c.type,c.assetId,c.kind,c.bookingId,c.audience,c.recipientId].join('|');
 subset.sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);
 return {items:subset.slice(offset,offset+limit),more:offset+limit<subset.length};
}

// Never cache a completed request. Separate stores, accounts and threads cannot collide.
export function gdCursorState(store:any,id:string,uid:string):Promise<[any,any]>{
 return gdDuring(store,JSON.stringify(['read-state',uid,id]),async()=>Promise.all([
  store.db.ref('messageReads/'+id+'/'+uid).once('value'),
  store.db.ref('messageOperations/'+id+'/_cleared/'+uid).once('value')
 ]) as Promise<[any,any]>);
}
export function gdSignal(store:any,uid:string){
 return gdDuring(store,'p4-signal:'+uid,async()=>(await store.db.ref('messageSignals/'+uid).once('value')).val());
}
