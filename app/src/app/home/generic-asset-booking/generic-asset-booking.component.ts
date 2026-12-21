import {Router} from '@angular/router';
import {bookingError} from '../../services/booking-validation';
import {bookingEndFollowsStart} from '../../services/asset-calendar-view';
import {showBookingConfirmation} from '../../services/booking-confirmation';
import {applyInquiryForm,prebookingRelation} from '../../messaging/booking-inquiry';
import {BookingManagerService} from '../../services/booking-manager.service';
import {bookingPublicationMessage,bookingManagerMessage} from '../../services/booking-publication-message';
import {LanguageService} from '../../services/language.service';
import {inject} from '@angular/core';
import {UiTextService} from '../../services/ui-text.service';
import {ActivatedRoute} from '@angular/router';
import {localDateTime} from '../../services/discovery-search';
import { ReservationAuthService } from '../../services/reservation-auth.service';
import { firstValueFrom } from 'rxjs';
import { Component, Input, OnInit } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { ResourceContextService } from '../../services/resource-context.service';
@Component({selector:'app-generic-asset-booking',templateUrl:'./generic-asset-booking.component.html',styleUrls:['./generic-asset-booking.component.scss'],standalone:false})
export class GenericAssetBookingComponent implements OnInit {
 private readonly uiText=inject(UiTextService);private readonly manager=inject(BookingManagerService);public readonly language=inject(LanguageService);canManage=false;managementReady=false;managerText(i:number){return bookingManagerMessage(i,this.language.currentLanguage);}
 @Input() kind:'parking'|'property'|'pool'|'boat'='parking'; @Input() admin=false; asset:any=null; quote:any=null; error=''; message=''; saving=false;bookingSubmitted=false;
 form:any={startDate:'',startTime:'09:00',endDate:'',endTime:'18:00',customerId:'guest',customerName:'',customerEmail:'',customerPhone:'',guests:1,vehiclePlate:'',comments:''};
 constructor(private http:HttpClient,public ctx:ResourceContextService,private auth:ReservationAuthService,private route:ActivatedRoute){}
 ngOnInit(){this.http.get<any>(`/api/assets/${encodeURIComponent(this.ctx.resourceId)}`).subscribe(a=>{this.asset=a;if(this.kind==='parking'){this.form.startTime=a.availability?.defaultStart||'00:00';this.form.endTime=a.availability?.defaultEnd||'23:59';}else{this.form.startTime=a.properties?.checkIn||'16:00';this.form.endTime=a.properties?.checkOut||'10:00';}const q=this.route?.snapshot.queryParamMap;const start=localDateTime(q?.get('startAt')||''),end=localDateTime(q?.get('endAt')||'');if(start&&end&&Date.parse(q?.get('endAt')||'')>Date.parse(q?.get('startAt')||'')){this.form.startDate=start.slice(0,10);this.form.startTime=start.slice(11,16);this.form.endDate=end.slice(0,10);this.form.endTime=end.slice(11,16);}applyInquiryForm(this.form,this.route.snapshot.queryParamMap);void this.detectManager().then(()=>this.onPricingChanged());});}
 async detectManager(){this.canManage=await this.manager.allowed(this.kind,this.ctx.resourceId);this.admin=this.canManage;
  await this.syncBookingContact();
  this.managementReady=true;}
 private router=inject(Router);
 async syncBookingContact(){
  this.form.customerName=this.form.customerEmail=this.form.customerPhone='';
  this.form.customerId='guest';
  if(this.admin)return;
  try{
   const user=await this.auth.user();
   if(user.isAnonymous)throw Error();
   if(this.admin)return;
   this.form.customerId=user.uid;
   this.form.customerEmail=user.email||'';
   this.form.customerName=user.displayName||'';
  }catch{this.login();}
 }
 login(){void this.router.navigate(['/account/login'],{queryParams:{returnUrl:this.router.url}});}
 get isParking(){return this.kind==='parking';}
 private dateTime(date:string,time:string):string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date||'') || !/^\d{2}:\d{2}$/.test(time||'')) throw new Error('missing_booking_dates');
  const local=`${date}T${time}:00`;
  const parsed=new Date(local);
  if (!Number.isFinite(parsed.getTime()) || parsed.getFullYear()!==Number(date.slice(0,4)) || parsed.getMonth()+1!==Number(date.slice(5,7)) || parsed.getDate()!==Number(date.slice(8,10)) || parsed.getHours()!==Number(time.slice(0,2)) || parsed.getMinutes()!==Number(time.slice(3,5))) throw new Error('invalid_booking_dates');
  return parsed.toISOString();
 }
 get maxGuests():number|null {
  if(this.isParking)return null;
  for(const value of [this.asset?.properties?.guests,this.asset?.properties?.capacity,this.asset?.capacity]){
   const count=Number(value);
   if(Number.isSafeInteger(count)&&count>0)return count;
  }
  return null;
 }
 get guestCapacityExceeded():boolean {
  return this.maxGuests!==null&&Number(this.form.guests)>this.maxGuests;
 }
 get invalidBookingStart():boolean {
  const {startDate,startTime}=this.form;
  return !!(startDate&&startTime)&&new Date(startDate+'T'+startTime).getTime()<=Date.now();
 }
 get invalidBookingEnd():boolean {
  const {startDate,startTime,endDate,endTime}=this.form;
  return !!(startDate&&startTime&&endDate&&endTime)&&!bookingEndFollowsStart(startDate,startTime,endDate,endTime);
 }
 private validatedPayload(requireCustomer=false):any {
  const startAt=this.dateTime(this.form.startDate,this.form.startTime);
  const endAt=this.dateTime(this.form.endDate,this.form.endTime);
  if(Date.parse(startAt)<=Date.now()) throw new Error('La date et l’heure de début doivent être dans le futur.');
  if(this.invalidBookingEnd) throw new Error('end_before_start');
  if(!this.isParking&&this.fieldError('guests'))throw new Error('too_many_guests');
  if(this.guestCapacityExceeded) throw new Error('too_many_guests');
  if(requireCustomer && (!String(this.form.customerName||'').trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(this.form.customerEmail||'')))) throw new Error('missing_customer_details');
  return {paymentMode:this.paymentMode,...(!this.admin?prebookingRelation(this.route.snapshot.queryParamMap,startAt,endAt):{}),assetId:this.ctx.resourceId,customerId:this.form.customerId||'guest',customerName:this.form.customerName,customerEmail:this.form.customerEmail,customerPhone:this.form.customerPhone,startAt,endAt,guests:this.isParking?1:this.form.guests,vehiclePlate:this.form.vehiclePlate,comments:this.form.comments};
 }
 setBookingDay(which:'start'|'end',day:string){
  if(which==='start'){this.form.startDate=day;if(this.form.endDate<day)this.form.endDate='';}
  else if(day>=this.form.startDate)this.form.endDate=day;
  this.onPricingChanged();
 }
 paymentMode:'online'|'cash'='online';
 private explain(e:any):string {
  const code=e?.error?.error||e?.message;const publication=bookingPublicationMessage(code,this.language.currentLanguage);if(publication)return publication;
  if(code==='missing_booking_dates') return this.uiText.text('Sélectionnez les dates et heures d’entrée et de sortie.');
  if(code==='invalid_booking_dates') return this.uiText.text('Dates ou heures de réservation invalides.');
  if(code==='end_before_start') return this.uiText.text('La sortie doit être postérieure à l’entrée.');
  if(code==='missing_customer_details') return this.uiText.text('Renseignez votre nom et une adresse e-mail valide.');
  if(code==='asset_unavailable') return this.uiText.text('Indisponible pour cette période.');
  if(code==='too_many_guests') return this.uiText.text('Capacité maximale du logement')+' : '+(e?.error?.maxGuests??this.maxGuests??'—');
  return this.uiText.text('Erreur')+' '+(e?.status||'')+' : '+this.uiText.text(code||'Service indisponible');
 }
 private quotedRental = '';
 private quoteRequest=0;
 calculating=false;
 onPricingChanged(){
  this.quote=null;this.quotedRental='';this.error='';this.calculating=false;
  const request=++this.quoteRequest;
  try{this.validatedPayload();}catch{return;}
  this.calculating=true;
  setTimeout(()=>{if(request===this.quoteRequest&&!this.bookingSubmitted)void this.calculate();},200);
 }
 private quoteKey(p:any){return JSON.stringify([this.kind,p.assetId,p.startAt,p.endAt,p.paymentMode,p.guests]);}
 async calculate(){
  const request=this.quoteRequest;
  try{
   const payload=this.validatedPayload();
   const headers=this.admin?await this.auth.headers():undefined;
   if(request!==this.quoteRequest)return;
   const {assetId,startAt,endAt,guests,paymentMode}=payload;
   const quote=await firstValueFrom(this.http.post<any>(`/api/${this.kind}-bookings/quote${this.admin?'?admin=1':''}`,
    {assetId,startAt,endAt,guests,paymentMode},{headers}));
   if(request===this.quoteRequest){this.quote=quote;this.quotedRental=this.quoteKey(payload);}
  }catch(e){if(request===this.quoteRequest)this.error=this.explain(e);}
  finally{if(request===this.quoteRequest)this.calculating=false;}
 }
 fieldError(key:string){return bookingError(key,this.form,this.maxGuests,this.language.currentLanguage==='fr');}
 get invalidFields(){return ['startTime', 'endTime', 'customerName', 'customerEmail', 'customerPhone', 'vehiclePlate', 'guests', 'comments'].some(k=>!!this.fieldError(k));}
 async book(){
  if(this.invalidFields)return;
  if(this.saving||this.bookingSubmitted)return;
  this.error='';this.message='';
  if(!this.managementReady)await this.detectManager();
  let payload:any;
  try {payload=this.validatedPayload(true);} catch(e){this.error=this.explain(e);return;}
  if(!this.quote||this.quotedRental!==this.quoteKey(payload)){this.error=this.uiText.text('Calculez le prix avant de demander la réservation.');return;}
  let headers;try{headers=await this.auth.headers();}catch{this.login();return;}
  this.saving=true;
  this.http.post<any>(`/api/${this.kind}-bookings${this.admin?'?admin=1':''}`,payload,{headers}).subscribe({next:b=>{this.saving=false;this.quote={...b.pricing,platformBookingFee:b.platformBookingFee};this.bookingSubmitted=true;void showBookingConfirmation(b,this.kind,this.ctx.resourceId,this.admin,this.language.currentLanguage);},error:e=>{this.saving=false;if(e.status===401){this.login();return;}this.error=this.explain(e);}});
 }
}
