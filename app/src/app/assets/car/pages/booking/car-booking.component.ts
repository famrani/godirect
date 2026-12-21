import {bookingError} from '../../../../services/booking-validation';
import {bookingEndFollowsStart} from '../../../../services/asset-calendar-view';
import {showBookingConfirmation} from '../../../../services/booking-confirmation';
import {BookingDayPickerComponent} from '../../../../shared/booking-day-picker.component';
import {applyInquiryForm,prebookingRelation} from '../../../../messaging/booking-inquiry';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {SiteTextPipe} from '../../../../home/site-text.pipe';
import {ResourceRoutePipe} from '../../../../services/resource-route.pipe';
import {ResourceContextService} from '../../../../services/resource-context.service';
import {BookingManagerService} from '../../../../services/booking-manager.service';
import {bookingPublicationMessage,bookingManagerMessage} from '../../../../services/booking-publication-message';
import {LanguageService} from '../../../../services/language.service';
import {inject} from '@angular/core';
import {UiTextService} from '../../../../services/ui-text.service';
import {localDateTime} from '../../../../services/discovery-search';
import { Component, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { StoreDbService } from 'godigital-lib';
import { HttpHeaders } from '@angular/common/http';
import { HttpClient } from '@angular/common/http';

@Component({selector:'app-car-booking',templateUrl:'./car-booking.component.html',styleUrls:['./car-booking.component.scss'],standalone:true,imports:[BookingDayPickerComponent,CommonModule,FormsModule,SiteTextPipe,ResourceRoutePipe]})
export class CarBookingComponent implements OnInit {
 private readonly uiText=inject(UiTextService);private readonly ctx=inject(ResourceContextService);private readonly manager=inject(BookingManagerService);public readonly language=inject(LanguageService);canManage=false;managementReady=false;managerText(i:number){return bookingManagerMessage(i,this.language.currentLanguage);}
  assetId=''; adminMode=false; authRequired=false; asset:any=null; quote:any=null; quotedPayload=''; saving=false;bookingSubmitted=false; calculating=false; message=''; error='';
  private quoteRequestId=0;

  form:any={customerId:'guest',customerName:'',customerEmail:'',customerPhone:'',startDate:'',startTime:'09:00',endDate:'',endTime:'18:00',pickupLocation:'',returnLocation:'',driverAge:25,licenseCountry:'FR',additionalDriver:false,childSeat:false,comments:''};
  constructor(private route:ActivatedRoute,private router:Router,private http:HttpClient,private storeDb:StoreDbService){}
  get authUser():any { const db:any=this.storeDb; return db.firebaseauth?.currentUser || db.firebaseAuth?.currentUser || db.auth?.currentUser || null; }
  private syncCustomer():void { const u=this.authUser; if(!u)return; if(!this.adminMode){this.form.customerId=u.uid;this.form.customerEmail=u.email||'';this.form.customerName=this.form.customerName||u.displayName||'';} this.authRequired=false; }
  login():void { const returnUrl=this.router.url; this.router.navigate(['/account/login'],{queryParams:{returnUrl}}); }
  signup():void { const returnUrl=this.router.url; this.router.navigate(['/account/signup'],{queryParams:{returnUrl}}); }
  private async bookingHeaders():Promise<HttpHeaders> { const u=this.authUser; if(!u?.getIdToken)throw new Error('Veuillez vous connecter pour réserver.'); return new HttpHeaders({Authorization:'Bearer '+await u.getIdToken()}); }
  ngOnInit(){const q=this.route.snapshot.queryParamMap;const start=localDateTime(q.get('startAt')||''),end=localDateTime(q.get('endAt')||'');if(start&&end&&Date.parse(q.get('startAt')||'')>Date.now()&&Date.parse(q.get('endAt')||'')>Date.parse(q.get('startAt')||'')){this.form.startDate=start.slice(0,10);this.form.startTime=start.slice(11,16);this.form.endDate=end.slice(0,10);this.form.endTime=end.slice(11,16);} this.adminMode=this.route.snapshot.queryParamMap.get('admin')==='1'; this.authRequired=!this.authUser; this.assetId=String(this.ctx.resourceId||this.route.parent?.snapshot.paramMap.get('assetId')||''); this.http.get<any>(`/api/assets/${encodeURIComponent(this.assetId)}`).subscribe({next:a=>{this.asset=a;this.form.pickupLocation=a?.location?.city||'';this.form.returnLocation=this.form.pickupLocation;applyInquiryForm(this.form,this.route.snapshot.queryParamMap);void this.detectManager().then(()=>this.onBookingChanged());},error:()=>this.error='Voiture introuvable.'}); }
  async detectManager(){this.canManage=await this.manager.allowed('car',this.assetId);this.adminMode=this.canManage;this.managementReady=true;if(this.adminMode){this.form.customerId='guest';if(this.form.customerEmail===this.authUser?.email){this.form.customerEmail='';this.form.customerName='';}}else this.syncCustomer();this.authRequired=!this.authUser;}
  bookingModeChanged(){this.form.customerId='guest';this.form.customerName='';this.form.customerEmail='';this.form.customerPhone='';if(!this.adminMode)this.syncCustomer();}
  get quoteIsCurrent():boolean { return !!this.quote && this.quotedPayload === this.pricingSignature(); }
  private pricingSignature():string { const p=this.payload(); return JSON.stringify({paymentMode:p.paymentMode,assetId:p.assetId,startAt:p.startAt,endAt:p.endAt,additionalDriver:p.additionalDriver,childSeat:p.childSeat}); }
  onBookingChanged(){
    const request=++this.quoteRequestId;
    this.quote=null;this.quotedPayload='';this.message='';this.error='';this.calculating=false;
    if(!this.datesValid()||!this.asset)return;
    this.calculating=true;
    setTimeout(()=>{if(request===this.quoteRequestId&&!this.bookingSubmitted)void this.calculate();},200);
  }
  onCustomerChanged(){this.message='';this.error='';}
  onOptionChanged(){this.onBookingChanged();}
 setBookingDay(which:'start'|'end',day:string){
  if(which==='start'){this.form.startDate=day;if(this.form.endDate<day)this.form.endDate='';}
  else if(day>=this.form.startDate)this.form.endDate=day;
  this.onBookingChanged();
 }
 paymentMode:'online'|'cash'='online';
  private payload(){const startAt=new Date(`${this.form.startDate}T${this.form.startTime}:00`).toISOString(),endAt=new Date(`${this.form.endDate}T${this.form.endTime}:00`).toISOString();return {paymentMode:this.paymentMode,...(!this.adminMode?prebookingRelation(this.route.snapshot.queryParamMap,startAt,endAt):{}),assetId:this.assetId,customerId:this.adminMode ? (this.form.customerId||'external') : (this.authUser?.uid||''),customerName:this.form.customerName,customerEmail:this.form.customerEmail,customerPhone:this.form.customerPhone,startAt:new Date(`${this.form.startDate}T${this.form.startTime}:00`).toISOString(),endAt:new Date(`${this.form.endDate}T${this.form.endTime}:00`).toISOString(),pickupLocation:this.form.pickupLocation,returnLocation:this.form.returnLocation,driverAge:Number(this.form.driverAge),licenseCountry:this.form.licenseCountry,additionalDriver:!!this.form.additionalDriver,childSeat:!!this.form.childSeat,comments:this.form.comments};}
 get invalidBookingStart():boolean {
  const {startDate,startTime}=this.form;
  return !!(startDate&&startTime)&&new Date(startDate+'T'+startTime).getTime()<=Date.now();
 }
 get invalidBookingEnd():boolean {
  const {startDate,startTime,endDate,endTime}=this.form;
  return !!(startDate&&startTime&&endDate&&endTime)&&!bookingEndFollowsStart(startDate,startTime,endDate,endTime);
 }
  private datesValid():boolean {
    const {startDate,startTime,endDate,endTime}=this.form;
    return !this.invalidBookingStart && bookingEndFollowsStart(startDate,startTime,endDate,endTime);
  }
  async calculate(){
    this.error='';this.quote=null;this.quotedPayload='';
    if(!this.datesValid()){this.calculating=false;this.error='Sélectionnez des dates et heures valides : la restitution doit être après la prise en charge.';return;}
    const p=this.payload(); const signature=this.pricingSignature(); const requestId=++this.quoteRequestId;
    this.calculating=true;
    let headers;try{if(this.adminMode)headers=await this.bookingHeaders();}catch(e:any){this.calculating=false;this.error=e.message;return;}
    this.http.post<any>('/api/car-bookings/quote'+(this.adminMode?'?admin=1':''),p,{headers}).subscribe({
      next:q=>{if(requestId!==this.quoteRequestId||signature!==this.pricingSignature())return;this.quote=q;this.quotedPayload=signature;this.calculating=false;},
      error:e=>{if(requestId!==this.quoteRequestId)return;this.calculating=false;this.error=bookingPublicationMessage(e?.error?.error,this.language.currentLanguage)||(e?.error?.error==='asset_unavailable'?this.uiText.text('Indisponible pour cette période.'):this.uiText.text('Impossible de calculer le prix')+(e?.error?.error?' : '+this.uiText.text(e.error.error):''));}
    });
  }
  fieldError(key:string){return bookingError(key,this.form,null,this.language.currentLanguage==='fr');}
 get invalidFields(){return ['startTime', 'endTime', 'pickupLocation', 'returnLocation', 'customerName', 'customerEmail', 'customerPhone', 'driverAge', 'licenseCountry', 'comments'].some(k=>!!this.fieldError(k));}
 async book(){
  if(this.invalidFields)return;
  if(this.saving||this.bookingSubmitted)return;
    this.error='';this.message='';
    if(!this.managementReady)await this.detectManager();
    if(!this.authUser||this.authUser.isAnonymous){this.login();this.authRequired=true;this.error='Connectez-vous ou créez un compte pour réserver.';return;}
    this.syncCustomer();
    if(!this.datesValid()){this.error='Dates de réservation invalides.';return;}
    if(!this.form.customerName?.trim()||!/^\S+@\S+\.\S+$/.test(String(this.form.customerEmail||''))){this.error='Renseignez le nom du conducteur et une adresse e-mail valide.';return;}
    if(!this.quoteIsCurrent){this.error='Calculez le prix avant de demander la réservation.';return;}
    this.saving=true;
    const p=this.payload();const signature=this.pricingSignature();
    let headers:HttpHeaders; try { headers=await this.bookingHeaders(); } catch(e:any){this.saving=false;this.error=e.message;return;}
    this.http.post<any>('/api/car-bookings'+(this.adminMode?'?admin=1':''),p,{headers}).subscribe({next:b=>{this.saving=false;this.quote=b.pricing;this.quotedPayload=signature;this.bookingSubmitted=true;void showBookingConfirmation(b,'car',this.assetId,this.adminMode,this.language.currentLanguage);},error:e=>{this.saving=false;if(e.status===401){this.login();return;}this.error=bookingPublicationMessage(e?.error?.error,this.language.currentLanguage)||(e?.error?.error==='asset_unavailable'?this.uiText.text('Indisponible pour cette période.'):this.uiText.text('Impossible de créer la réservation')+(e?.error?.error?' : '+this.uiText.text(e.error.error):''));}});
  }
}
