import {advanceReservation} from './reservation-workflow.js';
import {messageContext,messageParticipants,threadKey} from './messaging-policy.js';
const fail=(code:string,status=400)=>Object.assign(Error(code),{status});
export interface PrebookingDetails {startAt:string;endAt:string;guests?:number;pickupLocation?:string;returnLocation?:string;additionalDriver?:boolean;childSeat?:boolean;driverAge?:number;licenseCountry?:string;vehiclePlate?:string;}
export function prebookingDetails(input:any,type:string):PrebookingDetails|null {
 if(input===undefined||input===null)return null;
 const date=(v:any)=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))throw fail('invalid_prebooking_dates');const [y,m,d]=v.slice(0,10).split('-').map(Number),check=new Date(Date.UTC(y,m-1,d));if(check.getUTCFullYear()!==y||check.getUTCMonth()+1!==m||check.getUTCDate()!==d)throw fail('invalid_prebooking_dates');return new Date(v).toISOString();};
 const startAt=date(input.startAt),endAt=date(input.endAt);if(Date.parse(startAt)<=Date.now()||Date.parse(endAt)<=Date.parse(startAt)||Date.parse(endAt)-Date.parse(startAt)>366*2*86400000)throw fail('invalid_prebooking_dates');
 const p:PrebookingDetails={startAt,endAt};
 if(['boat','property','pool'].includes(type)&&input.guests!==undefined){const n=Number(input.guests);if(!Number.isInteger(n)||n<1||n>1000)throw fail('invalid_prebooking_guests');p.guests=n;}
 const text=(key:'pickupLocation'|'returnLocation'|'licenseCountry'|'vehiclePlate',max:number)=>{if(input[key]!==undefined){if(typeof input[key]!=='string'||input[key].length>max)throw fail('invalid_prebooking_details');p[key]=input[key].trim();}};
 if(type==='car'){text('pickupLocation',240);text('returnLocation',240);text('licenseCountry',3);for(const key of ['additionalDriver','childSeat'] as const)if(input[key]!==undefined){if(typeof input[key]!=='boolean')throw fail('invalid_prebooking_details');p[key]=input[key];}if(input.driverAge!==undefined){const n=Number(input.driverAge);if(!Number.isInteger(n)||n<18||n>100)throw fail('invalid_prebooking_details');p.driverAge=n;}}
 if(type==='parking')text('vehiclePlate',30);return p;
}
/** Called inside the booking transaction, after normal price and availability checks. */
export function linkPrebooking(root:any,booking:any,threadId?:string):void {
 if(!threadId)return;const t=root.messageThreads?.[threadId];
 if(!/^[a-f0-9]{64}$/.test(threadId)||!t||t.kind!=='asset'||!t.prebooking||t.type!==booking.assetType||t.assetId!==booking.assetId||t.ownerId!==booking.ownerId||t.customerId!==booking.customerId)throw fail('prebooking_access_denied',403);
 if(Date.parse(t.prebooking.startAt)!==Date.parse(booking.startAt)||Date.parse(t.prebooking.endAt)!==Date.parse(booking.endAt))throw fail('prebooking_dates_changed',409);
 if(t.linkedBookingId&&t.linkedBookingId!==booking.id)throw fail('prebooking_already_booked',409);
 t.linkedBookingId=booking.id;t.updatedAt=Date.now();booking.messageThreadId=threadId;root.messageSignals??={};for(const uid of messageParticipants(root,t))root.messageSignals[uid]={at:Date.now(),bookingId:booking.id};
}
export function bookingMessageContext(root:any,t:any):any {
 const id=t.kind==='reservation'?t.bookingId:t.linkedBookingId,b=root.bookings?.[t.type]?.[t.assetId]?.[id];
 if(!id||!b||b.ownerId!==t.ownerId||(t.audience==='rental'&&b.customerId!==t.customerId))return null;
 const state=advanceReservation(b);
 const proposal=b.dateChangeProposal;
 const pending=t.audience==='rental'&&proposal?.status==='pending'&&['pending','confirmed'].includes(state.status)
  ?{id:proposal.id,startAt:proposal.startAt,endAt:proposal.endAt,proposedBy:proposal.proposedBy}:undefined;
 return {id,...(pending?{dateChangeProposal:pending}:{}),startAt:b.startAt,endAt:b.endAt,status:state.status,paymentStatus:state.paymentStatus,waitingFor:state.workflow?.waitingFor,guests:b.rental?.guests,pickupLocation:b.rental?.pickupLocation,returnLocation:b.rental?.returnLocation,additionalDriver:b.extras?.additionalDriver,childSeat:b.extras?.childSeat,rentalAmount:b.pricing?.rentalAmount??b.rentalAmount,currency:b.pricing?.currency||b.currency,
 platformBookingFee:b.platformBookingFee===true,bookingDeposit:b.pricing?.bookingDeposit??b.bookingDeposit,
 securityDeposit:b.pricing?.securityDeposit??b.securityDeposit,warrantyStatus:state.warrantyStatus,
 balanceAmount:b.balanceAmount};
}

/** Write the acceptance in the customer conversation as part of the booking transaction. */
export function recordBookingAcceptance(root:any,booking:any,key:string,at:number,review=false,customText?:{fr:string;en:string}):string|undefined {
 const scope={kind:'reservation',audience:'rental',type:booking.assetType,assetId:booking.assetId,bookingId:booking.id} as const;
 if(!booking.customerId||['guest','external'].includes(booking.customerId))return;
 const context=messageContext(root,scope);
 if(!context||context.customerId!==booking.customerId||context.ownerId!==booking.ownerId)return;
 root.messageThreads??={};
 const linked=booking.messageThreadId&&root.messageThreads[booking.messageThreadId];
 const validLinked=(linked?.kind==='asset'&&linked.linkedBookingId===booking.id||linked?.kind==='reservation'&&linked.bookingId===booking.id)&&linked.audience==='rental'&&linked.ownerId===booking.ownerId&&linked.customerId===booking.customerId&&linked.type===booking.assetType&&linked.assetId===booking.assetId;
 const id=validLinked?booking.messageThreadId:threadKey(context);
 const t=root.messageThreads[id]??={...context,createdAt:at};
 if(t.ownerId!==booking.ownerId||t.customerId!==booking.customerId||t.type!==booking.assetType||t.assetId!==booking.assetId||t.audience!=='rental')return;
 root.messageMessages??={};root.messageMessages[id]??={};
 if(root.messageMessages[id][key])return id;
 const en=String(root.backendusers?.[booking.customerId]?.language||root.backendusers?.[booking.customerId]?.preferredLanguage||'fr').startsWith('en');
 const text=customText?(en?customText.en:customText.fr):review?(en?'The rental is complete and paid. The renter can review the listing, and the owner can review the renter. Open the booking to leave a rating from 1 to 5.':'La location est terminée et réglée. Le locataire peut noter le bien et le propriétaire peut noter le locataire. Ouvrez la réservation pour laisser une note de 1 à 5.'):booking.status==='confirmed'?(en?'The owner accepted your request. Your booking is confirmed.':'Le propriétaire a accepté votre demande. Votre réservation est confirmée.'):(en?'The owner accepted your request. Open your booking to complete any remaining steps.':'Le propriétaire a accepté votre demande. Ouvrez votre réservation pour terminer les étapes restantes.');
 root.messageMessages[id][key]={senderId:'godirect-system',senderName:'GoDirect',text,createdAt:at};
 t.updatedAt=Math.max(at,Number(t.updatedAt||0));
 if(!t.lastMessageId||key>t.lastMessageId){t.lastMessageId=key;t.lastSenderId='godirect-system';t.preview=text.slice(0,120);t.previewDeleted=false;}
 root.messageSignals??={};for(const uid of messageParticipants(root,t))root.messageSignals[uid]={at,nonce:key};
 booking.messageThreadId=id;
 return id;
}
