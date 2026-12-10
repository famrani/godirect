import {bookingEndFollowsStart,parisDay} from '../../services/asset-calendar-view';
import {LanguageService} from '../../services/language.service';
import {showBookingConfirmation} from '../../services/booking-confirmation';
import {inject} from '@angular/core';
import {UiTextService} from '../../services/ui-text.service';
import {localDateTime} from '../../services/discovery-search';
import { ReservationAuthService } from '../../services/reservation-auth.service';
import { Component, OnInit, Input } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { HttpClient } from '@angular/common/http';

@Component({selector:'app-car-booking',templateUrl:'./car-booking.component.html',styleUrls:['./car-booking.component.scss'],standalone:false})
export class CarBookingComponent implements OnInit {
 private readonly language=inject(LanguageService);
 private readonly uiText=inject(UiTextService);
  @Input() admin=false;
  assetId=''; asset:any=null; quote:any=null; quotedPayload=''; saving=false;bookingSubmitted=false; calculating=false; message=''; error='';
  private quoteRequestId=0;

  form:any={customerId:'guest',customerName:'',customerEmail:'',customerPhone:'',startDate:'',startTime:'09:00',endDate:'',endTime:'18:00',pickupLocation:'',returnLocation:'',driverAge:25,licenseCountry:'FR',additionalDriver:false,childSeat:false,comments:''};
  constructor(private route:ActivatedRoute,private http:HttpClient,private auth:ReservationAuthService){}
  ngOnInit(){const q=this.route.snapshot.queryParamMap;const start=localDateTime(q.get('startAt')||''),end=localDateTime(q.get('endAt')||'');if(start&&end&&Date.parse(q.get('startAt')||'')>Date.now()&&Date.parse(q.get('endAt')||'')>Date.parse(q.get('startAt')||'')){this.form.startDate=start.slice(0,10);this.form.startTime=start.slice(11,16);this.form.endDate=end.slice(0,10);this.form.endTime=end.slice(11,16);} this.assetId=String(this.route.parent?.snapshot.paramMap.get('assetId')||''); this.http.get<any>(`/api/assets/${encodeURIComponent(this.assetId)}`).subscribe({next:a=>{this.asset=a;queueMicrotask(()=>this.onBookingChanged());this.form.pickupLocation=a?.location?.city||'';this.form.returnLocation=this.form.pickupLocation;},error:()=>this.error='Voiture introuvable.'}); }
  get quoteIsCurrent():boolean { return !!this.quote && this.quotedPayload === this.pricingSignature(); }
  private pricingSignature():string { const p=this.payload(); return JSON.stringify({assetId:p.assetId,startAt:p.startAt,endAt:p.endAt,additionalDriver:p.additionalDriver,childSeat:p.childSeat}); }
  onBookingChanged(){
    const request=++this.quoteRequestId;
    this.quote=null;this.quotedPayload='';this.message='';this.error='';this.calculating=false;
    if(!this.datesValid()||!this.asset)return;
    this.calculating=true;
    setTimeout(()=>{if(request===this.quoteRequestId&&!this.bookingSubmitted)void this.calculate();},200);
  }
  onCustomerChanged(){this.message='';this.error='';}
  onOptionChanged(){this.onBookingChanged();}
  private payload(){return {assetId:this.assetId,customerId:this.form.customerId||'guest',customerName:this.form.customerName,customerEmail:this.form.customerEmail,customerPhone:this.form.customerPhone,startAt:new Date(`${this.form.startDate}T${this.form.startTime}:00`).toISOString(),endAt:new Date(`${this.form.endDate}T${this.form.endTime}:00`).toISOString(),pickupLocation:this.form.pickupLocation,returnLocation:this.form.returnLocation,driverAge:Number(this.form.driverAge),licenseCountry:this.form.licenseCountry,additionalDriver:!!this.form.additionalDriver,childSeat:!!this.form.childSeat,comments:this.form.comments};}
 get minimumBookingDay(){return parisDay(Date.now());}
 setStartDate(day:string){
  this.form.startDate=day>=this.minimumBookingDay?day:'';
  this.onBookingChanged();
 }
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
    let headers;try{if(this.admin)headers=await this.auth.headers();}catch(e:any){this.calculating=false;this.error=e.message;return;}
    this.http.post<any>('/api/car-bookings/quote'+(this.admin?'?admin=1':''),p,{headers}).subscribe({
      next:q=>{if(requestId!==this.quoteRequestId||signature!==this.pricingSignature())return;this.quote=q;this.quotedPayload=signature;this.calculating=false;},
      error:e=>{if(requestId!==this.quoteRequestId)return;this.calculating=false;this.error=e?.error?.error==='asset_unavailable'?this.uiText.text('Indisponible pour cette période.'):this.uiText.text('Impossible de calculer le prix')+(e?.error?.error?' : '+this.uiText.text(e.error.error):'');}
    });
  }
  async book(){
  if(this.saving||this.bookingSubmitted)return;
    this.error='';this.message='';
    if(!this.datesValid()){this.error='Dates de réservation invalides.';return;}
    if(!this.form.customerName?.trim()||!/^\S+@\S+\.\S+$/.test(String(this.form.customerEmail||''))){this.error='Renseignez le nom du conducteur et une adresse e-mail valide.';return;}
    if(!this.quoteIsCurrent){this.error='Calculez le prix avant de demander la réservation.';return;}
    let headers;try{headers=await this.auth.headers();}catch(e:any){this.error=e.message;return;}
    this.saving=true;
    const p=this.payload();const signature=this.pricingSignature();
    this.http.post<any>(`/api/car-bookings${this.admin?'?admin=1':''}`,p,{headers}).subscribe({next:b=>{this.saving=false;this.quote=b.pricing;this.quotedPayload=signature;this.bookingSubmitted=true;void showBookingConfirmation(b,'car',this.assetId,this.admin,this.language.currentLanguage);},error:e=>{this.saving=false;this.error=e?.error?.error==='asset_unavailable'?this.uiText.text('Indisponible pour cette période.'):this.uiText.text('Impossible de créer la réservation')+(e?.error?.error?' : '+this.uiText.text(e.error.error):'');}});
  }
}
