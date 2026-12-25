import {installed11y4} from '../services/pwa11y4';
import {GdAddressComponent} from '../shared/gd-address.component';
import {ViewChild as GdAddressChild} from '@angular/core';
import {gdActiveTypes} from '../services/runtime-firebase';
import {GdAccessSettings} from './gd-access-settings.component';
import {Subject as RevenueStop, switchMap as revenueMap, takeUntil as revenueUntil} from 'rxjs';
import {signupConfirmation} from '../services/signup-confirmation';
import {bookingReference,bookingReferenceQuery,matchesBookingReference} from '../services/booking-reference';
import {portfolioCover} from '../services/management-entry.service';
import {OwnerIdentityComponent} from './owner-identity.component';
import {assetDomainSlug} from '../services/asset-domain';
import {MessageLinkComponent} from '../messaging/message-link.component';
import {ProfileRolesComponent} from '../profile-roles/profile-roles.component';
import {Component,OnInit,OnDestroy,ChangeDetectorRef,ViewChild} from '@angular/core';
import {CommonModule} from '@angular/common';import {FormsModule} from '@angular/forms';import {ActivatedRoute,RouterModule} from '@angular/router';import {HttpClient} from '@angular/common/http';import {firstValueFrom,Subscription,combineLatest,from,timeout} from 'rxjs';
import {PlatformLayoutComponent} from '../layout/platform-layout/platform-layout.component';import {ReservationAuthService} from '../services/reservation-auth.service';import {AssetAccessService} from '../services/asset-access.service';import {LanguageService} from '../services/language.service';import {accountHeaderText} from '../services/account-header';import {assetLink,ownedAssets} from '../services/workspace-navigation';
@Component({selector:'app-workspace',standalone:true,imports:[GdAddressComponent,GdAccessSettings,OwnerIdentityComponent,MessageLinkComponent,CommonModule,FormsModule,RouterModule,PlatformLayoutComponent,ProfileRolesComponent],templateUrl:'./workspace.component.html',styleUrls:['./workspace.component.scss']})
export class WorkspaceComponent implements OnInit,OnDestroy{
 readonly pwa11y4=installed11y4;

 @GdAddressChild(GdAddressComponent) gdAddress7?:GdAddressComponent;

 @ViewChild(OwnerIdentityComponent) private ownerIdentity?: OwnerIdentityComponent;
 readonly assetCover = portfolioCover;
 readonly storefront=typeof location==='undefined'?null:assetDomainSlug(location.hostname);
 get bookingScopeLabel(){const fr=this.language.currentLanguage==='fr';return this.storefront?(fr?'Vos réservations auprès de ':'Your bookings with ')+this.storefront:(fr?'Vos réservations auprès de tous les propriétaires GoDirect.':'Your bookings with all GoDirect owners.');}
 needsLogin=false;
 verifiedPhone:string|null=null;
 phoneVerificationOptional:boolean|null=null;
 verifiedEmail:string|null=null;
 confirmationBusy=false;
 confirmationNotice='';
 async resendSignupConfirmation(){
  if(this.confirmationBusy||this.emailVerified)return;
  this.confirmationBusy=true;
  this.confirmationNotice='';
  try{
   const user=await this.auth.user();
   if(user.uid!==this.uid)throw Error('authentication_changed');
   const result=await signupConfirmation(this.http,user,this.language.currentLanguage);
   if(result==='already_verified'){
    this.verifiedEmail=String(user.email||'').trim().toLowerCase();
    this.confirmationNotice=this.fr('Email already verified.','Adresse déjà vérifiée.');
   }else this.confirmationNotice=this.fr('Email sent. Check your spam folder too.','E-mail envoyé. Pensez à vérifier vos spams.');
  }catch(e:any){
   this.confirmationNotice=e?.status===429||e?.code==='auth/too-many-requests'
    ?this.fr('Please wait before retrying.','Patientez avant de réessayer.')
    :this.fr('Unable to send the email. Please retry.','Envoi impossible. Veuillez réessayer.');
  }finally{this.confirmationBusy=false;this.changeDetector.markForCheck();}
 }

 get emailVerified(){return !!this.verifiedEmail && this.verifiedEmail===(this.profile.email||'').trim().toLowerCase();}
 savedPhone='';
 normalizePhone(value:string):string {
  const raw=String(value||'').trim();
  const cleaned=raw.replace(/^00/,'+').replace(/^\+33\s*\(0\)/,'+33');
  const clean=cleaned.replace(/[\s.-]/g,'').replace(/\((\d+)\)/g,'$1');
  return /^0[1-9]\d{8}$/.test(clean)?'+33'+clean.slice(1):clean;
 }
 get phoneVerificationQuery(){
  const query=this.route.snapshot.queryParamMap;
  const entry=query.get('phoneEntry')||'';
  const returnUrl=query.get('phoneReturn')||'/account/profile';
  return {verify:1,returnUrl,customerEntry:/^[a-f0-9]{64}$/.test(entry)?entry:null};
 }
 get phoneVerified(){return this.verifiedPhone!==null&&!!this.savedPhone&&this.savedPhone===this.verifiedPhone;}
 get phoneEditPending(){return this.normalizePhone(this.profile.phone)!==this.savedPhone;}
 private gdProfileEmailProblem():string {
  const email=String(this.profile.email||'').trim();
  return email.length<=254 && /^[^\s@<>]+@[^\s@.<>]+(?:\.[^\s@.<>]+)+$/.test(email)
   ? '' : this.fr('Check your account email with support.','Contactez le support pour corriger l’adresse e-mail du compte.');
 }
 profileFieldError(key:string):string {
  if(key==='email')return this.gdProfileEmailProblem();
  const p=this.profile;
  const raw=String(p.phone||'').trim();
  const normalized=this.normalizePhone(raw);
  const issue=key==='phone' && raw && (!normalized || /[.-]{2,}|^[.-]|[.-]$/.test(raw))?'phone':gdProfileIssue(key==='phone'?{phone:normalized}:p,key);
  switch(issue){
   case 'required':return this.fr('Required field.','Ce champ est obligatoire.');
   case 'name':return this.fr('Enter a name without digits or symbols.','Saisissez un nom sans chiffres ni symboles inhabituels.');
   case 'frPhone':return this.fr('Use 9 digits after +33, e.g. +33 6 12 34 56 78.','Après +33, saisissez 9 chiffres sans le zéro initial. Exemple : +33 6 12 34 56 78.');
   case 'phone':return this.fr('Use 06 12 34 56 78 or an international number with +.','Utilisez 06 12 34 56 78 ou un numéro international commençant par +.');
   case 'addressGroup':return this.fr('Complete the address, postcode and city, or clear all three.','Renseignez l’adresse, le code postal et la ville, ou laissez les trois champs vides.');
   case 'address':return this.fr('Enter a street or locality.','Indiquez une voie ou un lieu-dit.');
   case 'frPost':return this.fr('Enter a 5-digit French postcode.','Un code postal français comporte 5 chiffres.');
   case 'postcode':return this.fr('Enter a valid postcode with 3 to 12 characters.','Saisissez un code postal de 3 à 12 caractères avec au moins un chiffre.');
   case 'city':return this.fr('Enter a city without digits.','Indiquez une ville sans chiffres.');
   default:return '';
  }
 }
 get profileValidation():string {
  return ['firstname','lastname','email','phone','address','postcode','city'].some(k=>!!this.profileFieldError(k))
   ?this.fr('Correct the highlighted fields before saving.','Corrigez les champs en rouge avant d’enregistrer.'):'';
 }
 clickAndBoat:{overallRating:number;sourceUrl:string;reviews:{summary:string;date:string}[]}|null=null;

 owner=false;kind='reservations';assets:any[]=[];rows:any[]=[];selected='';loading=false;error='';saved=false;profile:any={};private sub?:Subscription;private request=0;uid='';
 constructor(private http:HttpClient,private auth:ReservationAuthService,public access:AssetAccessService,public language:LanguageService,private route:ActivatedRoute,private changeDetector:ChangeDetectorRef){}
 t(key:string){return accountHeaderText(this.language.currentLanguage,key);}
 ngOnInit(){this.sub=combineLatest([this.route.paramMap,this.route.queryParamMap]).subscribe(()=>{this.owner=this.route.snapshot.data['owner']===true;this.kind=this.route.snapshot.data['kind']||this.route.snapshot.paramMap.get('section')||'reservations';if(!['profile','reservations','bookings','payments','ratings'].includes(this.kind))this.kind='reservations';const q=this.route.snapshot.queryParamMap;this.setEntryAsset('');this.selected=q.get('type')&&q.get('id')?`${q.get('type')}/${q.get('id')}`:'';void this.refresh();});}
 ngOnDestroy(){this.cancelRevenue();this.gdRenterRequest++;this.request++;this.stripeProfileRequest++;this.sub?.unsubscribe();this.rows=[];this.assets=[];}
 path(a:any,tail='home'){return assetLink(a,tail);}
 get concierge(){return this.route?.snapshot?.data?.['concierge']===true;}
 bookingReferenceSearch='';
 get hasBookingReferenceQuery(){return !!bookingReferenceQuery(this.bookingReferenceSearch);}
 profileSection:'verification'|'personal'|'payments'='verification';
 stripeProfileStatus:{connected:boolean;chargesEnabled?:boolean;payoutsEnabled?:boolean;testProvisioningEnabled?:boolean;accountId?:string;mode?:'test'|'live'}|null=null;
 stripeProfileLoading=false;
 stripeProfileError=false;
 stripeProfileConnecting=false;
 stripeProfileConnectError=false;
 async connectProfileStripe(){
  const uid=this.uid,status=this.stripeProfileStatus;
  if(!uid||!this.canManageProfileStripe||status?.connected!==false||status.testProvisioningEnabled||this.stripeProfileConnecting)return;
  this.stripeProfileConnecting=true;this.stripeProfileConnectError=false;
  try{
   const headers=await this.auth.headers();
   if(this.access.authenticatedUid!==uid)return;
   const reply=await firstValueFrom(this.http.post<{url:string}>(
    '/api/owners/'+encodeURIComponent(uid)+'/stripe/connect',{
     returnOrigin:window.location.origin,replaceExisting:false,expectedAccountId:status.accountId
    },{headers}).pipe(timeout(15000)));
   if(this.access.authenticatedUid!==uid)return;
   if(!reply?.url)throw new Error('stripe_url_missing');
   window.location.assign(reply.url);
  }catch{
   if(this.access.authenticatedUid===uid)this.stripeProfileConnectError=true;
  }finally{this.stripeProfileConnecting=false;this.changeDetector.markForCheck();}
 }
 private stripeProfileRequest=0;
 get canManageProfileStripe(){return this.access.isOwner&&this.access.viewMode==='owner'&&!this.access.isPlatformAdmin;}
 async loadProfileStripe(){
  const request=++this.stripeProfileRequest;
  const uid=this.uid;
  this.stripeProfileStatus=null;this.stripeProfileConnectError=false;this.stripeProfileError=false;this.stripeProfileLoading=false;
  if(!uid||!this.canManageProfileStripe)return;
  this.stripeProfileLoading=true;
  try{
   const headers=await this.auth.headers();
   if(request!==this.stripeProfileRequest||this.access.authenticatedUid!==uid)return;
   const status=await firstValueFrom(this.http.get<NonNullable<WorkspaceComponent['stripeProfileStatus']>>(
    '/api/owners/'+encodeURIComponent(uid)+'/stripe/status',{headers}).pipe(timeout(15000)));
   if(typeof status?.connected!=='boolean')throw new Error('invalid_stripe_status');
   if(request===this.stripeProfileRequest&&this.access.authenticatedUid===uid)this.stripeProfileStatus=status;
  }catch{
   if(request===this.stripeProfileRequest&&this.access.authenticatedUid===uid)this.stripeProfileError=true;
  }finally{
   if(request===this.stripeProfileRequest){this.stripeProfileLoading=false;this.changeDetector.markForCheck();}
  }
 }

 reservationReference(b:any){return bookingReference(b.bookingId||b.id);}
 get showReferenceSearch(){return ['reservations','bookings'].includes(this.kind);}
 get ownerReservations(){return this.owner&&this.kind==='reservations';}
 get createForClient(){return this.ownerReservations&&!this.concierge&&this.route.snapshot.queryParamMap.get('create')==='1';}
 assetTypeFilter='';
 reservationStatusFilter='';
 periodStart='';
 periodEnd='';
 entryAsset='';
 entrySource='';
 externalSourceName='';
 readonly bookingDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
 get rentalAssets(){return this.assets.filter(a=>gdActiveTypes.includes(a.assetType));}
 get filterAssets(){return this.rentalAssets.filter(a=>!this.assetTypeFilter||a.assetType===this.assetTypeFilter);}
 get assetTypes():string[]{return [...new Set<string>(this.rentalAssets.map(a=>a.assetType))];}
 assetTypeLabel(type:string){
  const labels:Record<string,[string,string]>={boat:['Boat','Bateau'],property:['Accommodation','Logement'],car:['Car','Voiture'],parking:['Parking','Parking'],pool:['Pool','Piscine']};
  return labels[type]?this.fr(...labels[type]):type;
 }
 get entryType(){return this.entryAsset.split('/')[0];}
 get entryId(){return this.entryAsset.slice(this.entryType.length+1);}
 get sources(){
  if(this.entryType==='boat')return ['godirect','clickandboat','samboat'];
  if(this.entryType==='property')return ['godirect','airbnb','booking','other'];
  return this.entryAsset?['godirect']:[];
 }
 sourceLabel(source:string){
  return ({godirect:'GoDirect',clickandboat:'Click&Boat',samboat:'SamBoat',airbnb:'Airbnb',booking:'Booking.com',other:this.fr('Other','Autre')} as Record<string,string>)[source]||source;
 }
 bookingSource(b:any){
  const external=b.airbnb||b.externalBooking;
  return external?.sourceName||this.sourceLabel(external?.source||(external?'airbnb':b.clickAndBoat?'clickandboat':'godirect'));
 }
 setEntryAsset(value:string){
  this.entryAsset=value;this.entrySource='';this.airbnbOpen=false;this.clickBoatOpen=false;
  this.clickBoatLink='';this.airbnbSaved=false;
  this.airbnbForm={assetId:'',reference:'',name:'',start:'',end:''};
  this.airbnbFields.forEach(field=>field.amount=0);
  this.clickBoatForm={assetId:'',reference:'',name:'',email:'',start:'',end:'',commission:26,
   service:0,security:0,professionalWarranty:false,paymentMode:'online'};
  this.clickBoatLines.forEach(line=>{line.amount=0;line.channel=line.category==='boat'?'clickandboat':'owner';});
 }
 setEntrySource(source:string){
  if(!this.sources.includes(source))return;
  this.entrySource=source;this.airbnbOpen=false;this.clickBoatOpen=false;this.externalSourceName='';
  this.clickBoatLink='';this.airbnbSaved=false;
  if(source==='clickandboat')this.openClickBoat();
  else if(source!=='godirect'){
   this.airbnbForm={assetId:'',reference:'',name:'',start:'',end:''};
   this.airbnbFields.forEach(field=>field.amount=0);
   this.openAirbnb();
  }
 }
 setAssetTypeFilter(type:string){this.assetTypeFilter=type;this.selected='';}
 get reservationFilterCount(){
  return [this.assetTypeFilter,this.selected,this.periodStart||this.periodEnd,this.reservationStatusFilter].filter(Boolean).length;
 }
 resetReservationFilters(){
  this.assetTypeFilter='';this.selected='';this.periodStart='';this.periodEnd='';
  this.reservationStatusFilter='';this.bookingReferenceSearch='';
 }
 bookingMatchesFilters(b:any){
  if(!this.ownerReservations)return true;
  if(this.assetTypeFilter&&b.assetType!==this.assetTypeFilter)return false;
  const raw=String(b.status||'').toLowerCase();
  const status=raw==='canceled'?'cancelled':raw==='refused'?'rejected':raw;
  if(this.reservationStatusFilter&&this.reservationStatusFilter!==status)return false;
  if(!this.periodStart&&!this.periodEnd)return true;
  if(this.periodStart&&this.periodEnd&&this.periodStart>this.periodEnd)return false;
  const start=Date.parse(b.startAt||b.outingDate),end=Date.parse(b.endAt);
  if(!Number.isFinite(start))return false;
  const first=this.bookingDay.format(start),last=this.bookingDay.format(end>start?end-1:start);
  return (!this.periodStart||last>=this.periodStart)&&(!this.periodEnd||first<=this.periodEnd);
 }
 get visible(){const q=this.route.snapshot.queryParamMap,id=q.get('bookingId');return this.rows.filter(b=>this.bookingMatchesFilters(b)&&(!this.showReferenceSearch||matchesBookingReference(b.bookingId||b.id,this.bookingReferenceSearch))&&(!this.selected||`${b.assetType}/${b.assetId}`===this.selected)&&(!(this.owner&&this.kind==='reservations'||q.get('review')==='1')||!id||((b.bookingId||b.id)===id&&b.assetType===q.get('assetType')&&b.assetId===q.get('assetId'))));}
 revenue:{year:number;years:number[];test:boolean;totals:Record<string,number>;rows:{bookingId:string;assetName:string;transferredAt:string;currency:string;netMinor:number}[]}|null=null;
 revenueYear:number|null=null;
 revenueYears:number[]=[];
 private revenueSequence=0;
 revenueLoading=false;
 revenueError=false;
 private readonly revenueStop=new RevenueStop<void>();
 revenueTotals:[string,number][]=[];
 cancelRevenue(){
  this.revenueSequence++;
  this.revenueStop.next();
  this.revenueLoading=false;
  this.revenueTotals=[];
  this.revenue=null;
  this.revenueError=false;
 }
 async requestRevenue(){
  const uid=this.uid,request=this.request;
  if(!this.ownerReservations||this.concierge||!uid||this.loading||this.revenueLoading||this.access.authenticatedUid!==uid)return;
  this.cancelRevenue();
  const sequence=this.revenueSequence;
  this.revenueLoading=true;
  this.changeDetector.markForCheck();
  const params:Record<string,string>={};
  if(this.revenueYear!==null)params.year=String(this.revenueYear);
  const current=()=>request===this.request&&sequence===this.revenueSequence;
  try{
   const report=await firstValueFrom(from(this.auth.headers()).pipe(
    revenueMap(headers=>this.http.get<NonNullable<WorkspaceComponent['revenue']>>(
     '/api/owners/'+encodeURIComponent(uid)+'/booking-revenue',{headers,params})),
    timeout({first:12000}),revenueUntil(this.revenueStop)));
   if(!current()||this.access.authenticatedUid!==uid)return;
   if(!Array.isArray(report?.years)||!Array.isArray(report?.rows)||!report.totals)throw Error('invalid_report');
   this.revenueTotals=Object.entries(report.totals);
   this.revenue=report;
   this.revenueYear=report.year;
   this.revenueYears=report.years;
  }catch{
   if(current())this.revenueError=true;
  }finally{
   if(current()){this.revenueLoading=false;this.changeDetector.markForCheck();}
  }
 }
 changeRevenueYear(year:number){
  if(this.revenueLoading||!this.revenueYears.includes(year)||this.access.authenticatedUid!==this.uid)return;
  this.revenueYear=year;
  void this.requestRevenue();
 }
 revenueMajor(minor:number,currency:string){
  const precision=new Intl.NumberFormat('fr-FR',{style:'currency',currency}).resolvedOptions().maximumFractionDigits??2;
  return minor/10**precision;
 }
 downloadBookingRevenue(){
  const report=this.revenue;
  if(!report?.rows.length||report.year!==this.revenueYear||this.access.authenticatedUid!==this.uid)return;
  const cell=(value:string)=>'"'+(/^[\s]*[=+@-]|^[\t\r\n]/.test(value)?"'":"")+value.replace(/"/g,'""')+'"';
  const lines=[
   [this.fr('Reference','Référence'),this.fr('Listing','Bien'),this.fr('Transfer date (Paris)','Date du transfert (Paris)'),this.fr('Net amount transferred','Montant net transféré'),this.fr('Currency','Devise'),this.fr('Mode','Mode')],
   ...report.rows.map(row=>[bookingReference(row.bookingId),row.assetName,this.reservationDate(row.transferredAt),
    String(this.revenueMajor(row.netMinor,row.currency)).replace('.',','),row.currency,report.test?'test':'live'])
  ];
  const url=URL.createObjectURL(new Blob(['\ufeff'+lines.map(line=>line.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;link.download='GoDirect-revenus-'+report.year+(report.test?'-test':'')+'.csv';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 airbnbOpen=false;
 airbnbSaving=false;
 airbnbError='';
 airbnbSaved=false;
 airbnbForm={assetId:'',reference:'',name:'',start:'',end:''};
 readonly airbnbFields=[
  {key:'accommodationMinor',en:'Accommodation',fr:'Hébergement',amount:0},
  {key:'cleaningMinor',en:'Cleaning',fr:'Ménage',amount:0},
  {key:'taxesMinor',en:'Tourist tax and other taxes',fr:'Taxe de séjour et autres taxes',amount:0},
  {key:'extrasMinor',en:'Extras',fr:'Suppléments',amount:0},
  {key:'guestFeeMinor',en:'Guest service fee',fr:'Frais de service côté voyageur',amount:0},
  {key:'payoutMinor',en:'Net payout shown by the platform',fr:'Versement net indiqué par la plateforme',amount:0}
 ];
 get airbnbTotal(){
  return this.airbnbFields.filter(field=>field.key!=='payoutMinor')
   .reduce((total,field)=>total+this.clickBoatMinor(field.amount),0)/100;
 }
 openAirbnb(){
  this.airbnbForm.assetId=this.entryId;
  this.airbnbError='';this.airbnbSaved=false;this.airbnbOpen=true;
 }
 async saveAirbnb(){
  if(!this.owner||this.concierge||!this.uid||this.airbnbSaving)return;
  const uid=this.uid,f=this.airbnbForm;
  const start=new Date(f.start),end=new Date(f.end);
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start){
   this.airbnbError=this.fr('Choose a valid stay period.','Choisis une période de séjour valide.');
   return;
  }
  this.airbnbSaving=true;this.airbnbError='';
  try{
   const headers=await this.auth.headers();
   if(this.access.authenticatedUid!==uid)return;
   await firstValueFrom(this.http.post('/api/owners/'+encodeURIComponent(uid)+'/airbnb-bookings',{
    assetId:f.assetId,source:this.entrySource,sourceName:this.entrySource==='other'?this.externalSourceName.trim():undefined,
    reference:f.reference,name:f.name,startAt:start.toISOString(),endAt:end.toISOString(),
    ...Object.fromEntries(this.airbnbFields.map(field=>[field.key,this.clickBoatMinor(field.amount)]))
   },{headers}));
   if(this.access.authenticatedUid!==uid)return;
   this.airbnbOpen=false;this.airbnbSaved=true;
   this.airbnbForm={assetId:f.assetId,reference:'',name:'',start:'',end:''};
   this.airbnbFields.forEach(field=>field.amount=0);
   await this.refresh();
  }catch(error:any){
   const code=error?.error?.error;
   this.airbnbError=code==='asset_unavailable'
    ?this.fr('The listing is unavailable for those dates.','Le bien est indisponible sur cette période.')
    :code==='external_booking_duplicate'
    ?this.fr('This platform reference already exists for this listing.','Cette référence existe déjà pour ce bien sur cette plateforme.')
    :this.fr('Could not save this booking. Check the amounts and dates.','Impossible d’enregistrer la réservation. Vérifie les montants et les dates.');
  }finally{this.airbnbSaving=false;this.changeDetector.markForCheck();}
 }
 clickBoatOpen=false;
 clickBoatSaving=false;
 clickBoatError='';
 clickBoatLink='';
 clickBoatForm={assetId:'',reference:'',name:'',email:'',start:'',end:'',commission:26,
  service:0,security:0,professionalWarranty:false,paymentMode:'online'};
 clickBoatLines=[
  {category:'boat',fr:'Bateau',en:'Boat'},
  {category:'fuel',fr:'Gazole',en:'Fuel'},
  {category:'skipper',fr:'Skipper',en:'Skipper'},
  {category:'hostess',fr:'Hôtesse',en:'Hostess'},
  {category:'port',fr:'Port',en:'Port'},
  {category:'extras',fr:'Extras',en:'Extras'},
  {category:'tip',fr:'Pourboire',en:'Tip'}
 ].map(line=>({...line,amount:0,channel:line.category==='boat'?'clickandboat':'owner'}));
 private clickBoatMinor(amount:number):number{return Math.round(Number(amount)*100);}
 get clickBoatTotals(){
  const platform=this.clickBoatLines.filter(line=>line.channel==='clickandboat').reduce((n,line)=>n+this.clickBoatMinor(line.amount),0);
  const direct=this.clickBoatLines.filter(line=>line.channel==='owner').reduce((n,line)=>n+this.clickBoatMinor(line.amount),0);
  const service=this.clickBoatMinor(this.clickBoatForm.service);
  const commission=Math.round(platform*Math.round(this.clickBoatForm.commission*100)/10000);
  return {platformPaid:platform+service,commission,platformNet:platform-commission,direct,total:platform+service+direct};
 }
 openClickBoat(){
  this.clickBoatForm.assetId=this.entryId;
  this.clickBoatError='';this.clickBoatLink='';this.clickBoatOpen=true;
 }
 async saveClickBoat(){
  if(!this.owner||this.concierge||this.clickBoatSaving)return;
  const uid=this.uid,f=this.clickBoatForm;
  const start=new Date(f.start),end=new Date(f.end);
  if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start){
   this.clickBoatError=this.fr('Choose a valid rental period.','Choisis une période de location valide.');return;
  }
  this.clickBoatSaving=true;this.clickBoatError='';
  try{
   const headers=await this.auth.headers();
   if(this.access.authenticatedUid!==uid)return;
   const result=await firstValueFrom(this.http.post<{id:string;assetId:string}>(
    '/api/owners/'+encodeURIComponent(uid)+'/click-and-boat-bookings',{
     assetId:f.assetId,reference:f.reference,name:f.name,email:f.email,startAt:start.toISOString(),endAt:end.toISOString(),
     commissionBasisPoints:Math.round(f.commission*100),serviceFeeMinor:this.clickBoatMinor(f.service),
     securityMinor:this.clickBoatMinor(f.security),professionalWarranty:f.professionalWarranty,paymentMode:f.paymentMode,
     lines:this.clickBoatLines.map(line=>({category:line.category,channel:line.channel,minor:this.clickBoatMinor(line.amount)}))
    },{headers}));
   if(this.access.authenticatedUid!==uid)return;
   this.clickBoatLink=new URL('/boat/'+encodeURIComponent(result.assetId)+'/my-bookings?bookingId='+encodeURIComponent(result.id),location.origin).href;
   this.clickBoatOpen=false;
   this.clickBoatForm={...this.clickBoatForm,reference:'',name:'',email:'',start:'',end:'',service:0,security:0,professionalWarranty:false};
   this.clickBoatLines.forEach(line=>line.amount=0);
   await this.refresh();
  }catch(error:any){
   const code=error?.error?.error;
   this.clickBoatError=code==='verified_renter_account_required'
    ?this.fr('The renter needs a verified GoDirect account with this email.','Le locataire doit avoir un compte GoDirect vérifié avec cette adresse.')
    :code==='asset_unavailable'
    ?this.fr('The boat is unavailable for those dates.','Le bateau est indisponible sur cette période.')
    :code==='external_booking_duplicate'
    ?this.fr('This Click&Boat reference already exists for the boat.','Cette référence Click&Boat existe déjà pour ce bateau.')
    :this.fr('Could not save this booking. Check the amounts and rental dates.','Impossible d’enregistrer la réservation. Vérifie les montants et les dates.');
  }finally{this.clickBoatSaving=false;this.changeDetector.markForCheck();}
 }
 bookingTab:'current'|'history'='current';
 get bookingTabsVisible(){
  return this.showReferenceSearch&&!(this.ownerReservations&&(this.reservationStatusFilter||this.periodStart||this.periodEnd))&&!this.hasBookingReferenceQuery&&!this.route.snapshot.queryParamMap.get('bookingId');
 }
 futureCompletedBooking(booking:any,now=Date.now()):boolean{
  return booking.status==='completed'&&Date.parse(booking.endAt)>now;
 }
 private isBookingHistory(booking:any,now:number):boolean{
  if(this.futureCompletedBooking(booking,now))return false;
  return ['completed','cancelled','canceled','rejected','refused'].includes(String(booking.status).toLowerCase())||
   Date.parse(booking.endAt)<=now;
 }
 get bookingGroups(){
  const now=Date.now();
  const current:any[]=[],history:any[]=[];
  for(const booking of this.visible){
   (this.isBookingHistory(booking,now)?history:current).push(booking);
  }
  const timestamp=(b:any)=>Date.parse(b.startAt||b.outingDate)||0;
  current.sort((a,b)=>timestamp(a)-timestamp(b));
  history.sort((a,b)=>timestamp(b)-timestamp(a));
  return {current,history};
 }
 get displayedBookings(){
  if(!this.showReferenceSearch)return this.visible;
  const groups=this.bookingGroups;
  return this.bookingTabsVisible?groups[this.bookingTab]:[...groups.current,...groups.history];
 }
 trackBooking(_index:number,b:any){return [b.assetType,b.assetId,b.id||b.bookingId].join('/');}
 pendingReviews:any[]=[];
 pendingUnavailable=false;
 get reviewsPath(){
  const managing=this.kind==='profile'?this.access.viewMode==='owner'&&this.access.isOwner:this.owner;
  return managing?'/owner/activity/ratings':'/account/ratings';
 }
 get reviewFilter(){
  if(!this.owner||!this.selected)return {};
  const [type,id]=this.selected.split('/');
  return {type,id};
 }
 get bookingReturnUrl(){if(this.kind==='ratings')return this.reviewsPath;const q=this.route.snapshot.queryParamMap;const path=this.owner?'/owner/activity/reservations':'/account/bookings';if(q.get('review')!=='1')return path;return path+'?'+new URLSearchParams({bookingId:q.get('bookingId')||'',assetType:q.get('assetType')||'',assetId:q.get('assetId')||'',review:'1'});}

 gdRenterRow:any=null;
 gdRenterPhoto='';
 private gdRenterRequest=0;
 gdRenterId(b:any){
   return 'gd-renter-'+encodeURIComponent(this.trackBooking(0,b));
 }
 gdRenterName(b:any){
   return String(b.customerName||'').trim()||this.fr('Name not provided','Nom non renseigné');
 }
 gdRenterInitials(b:any){
   return String(b.customerName||'').trim().split(/\s+/).slice(0,2).map(s=>s.charAt(0)).join('').toUpperCase()||'?';
 }
 gdRenterContact(b:any,method:'email'|'phone'){
   if(method==='email'){
     const mail=String(b.customerEmail||'').trim();
     return /^[^\s@,;<>?&#%]+@[^\s@,;<>?&#%]+$/.test(mail)?'mailto:'+encodeURIComponent(mail).replace('%40','@'):'';
   }
   const phone=String(b.customerPhone||'').replace(/[\s().-]/g,'');
   return /^\+?\d{6,15}$/.test(phone)?'tel:'+phone:'';
 }
 gdRenterCount(b:any){
   if(!b.customerId||['guest','external'].includes(b.customerId))return 0;
   return this.rows.filter(row=>row.ownerId===this.uid&&row.customerId===b.customerId).length;
 }
 async gdToggleRenter(b:any){
   const uid=this.uid;
   if(!this.ownerReservations||this.concierge||!uid||uid!==this.access.authenticatedUid||b.ownerId!==uid)return;
   const seq=++this.gdRenterRequest;
   this.gdRenterPhoto='';
   this.gdRenterRow=this.gdRenterRow===b?null:b;
   if(!this.gdRenterRow||!b.customerId||['guest','external'].includes(b.customerId))return;
   const active=()=>seq===this.gdRenterRequest&&this.gdRenterRow===b&&uid===this.uid&&uid===this.access.authenticatedUid;
   try{
     // Same customer key and access check as the owner's customer directory.
     const bytes=new TextEncoder().encode(uid+'\0'+b.customerId);
     const id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
     const headers=await this.auth.headers();
     if(!active())return;
     const photos=await firstValueFrom(this.http.post<Record<string,string>>('/api/owner/customers/photos',{ids:[id]},{headers}));
     if(active()){this.gdRenterPhoto=photos[id]||'';this.changeDetector.markForCheck();}
   }catch{/* Initials remain available if the directory cannot supply a photo. */}
 }
 bookingAssetName(b:any):string{return b.assetName||this.assets.find(a=>a.assetType===b.assetType&&a.id===b.assetId)?.name||this.fr('Rental listing','Bien loué');}
 bookingCover(b:any):string {
  return this.assetCover({coverImage:b.assetCover}) ||
   this.assetCover(this.assets.find(a=>a.assetType===b.assetType && a.id===b.assetId));
 }
 bookingPrice(b:any):number|null {
  if(b.airbnb||b.externalBooking)return (b.airbnb||b.externalBooking).payoutMinor/100;
  if(b.clickAndBoat)return (this.owner?b.clickAndBoat.platformNetMinor+b.clickAndBoat.directMinor:b.clickAndBoat.totalMinor)/100;
  const amount = b.rentalAmount ?? b.pricing?.rentalAmount ?? b.totalAmount;
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  const fee = !this.owner && b.platformBookingFee && Number.isFinite(b.bookingDeposit) ? b.bookingDeposit : 0;
  return amount + fee;
 }
 detail(b:any){return assetLink(b,this.owner?'admin/reservations':'my-bookings');}
 async refresh(){this.cancelRevenue();this.gdRenterRequest++;this.gdRenterRow=null;this.gdRenterPhoto='';const request=++this.request;this.loading=true;this.revenue=null;this.revenueLoading=false;this.revenueError=false;this.needsLogin=false;this.error='';this.rows=[];this.clickAndBoat=null;this.reviewRow=null;const ratingsPage=this.kind==='ratings',deadline=Date.now()+15000;
  const wait=<T>(task:Promise<T>|import('rxjs').Observable<T>):Promise<T>=>firstValueFrom((ratingsPage||this.ownerReservations)?from(task).pipe(timeout({first:Math.max(1,deadline-Date.now())})):from(task));
  try{const user=await wait(this.auth.user()),uid=user.uid,headers=await wait(this.auth.headers());if(request!==this.request)return;if(this.uid&&this.uid!==uid){this.revenueYear=null;this.revenueYears=[];}
  this.uid=uid;
  this.pendingReviews=[];this.pendingUnavailable=false;
  const pending=ratingsPage&&!this.concierge
   ?wait(this.http.get<any[]>(this.owner?`/api/owners/${encodeURIComponent(uid)}/bookings`:'/api/me/bookings',{headers})).catch(()=>null)
   :Promise.resolve([]);
  if(this.kind==='profile'){
   if(this.profileSection==='payments')void this.loadProfileStripe();
   this.verifiedPhone=null;
   this.phoneVerificationOptional=null;
   this.verifiedEmail=null;
   void this.refreshPhoneStatus(user,request);
   void this.refreshPhonePolicy(uid,headers,request);
   const p=await wait(this.http.get<any>('/api/me/profile',{headers}));if(request!==this.request||(await wait(this.auth.user())).uid!==uid)return;if(p.accountUid11!==uid||uid!==this.access.authenticatedUid)throw Error('session_changed');
   this.access.setAccountProfile11(uid,p);this.profile=p;this.savedPhone=this.normalizePhone(p.phone);this.avatar={photo:'',googleAvailable:false};this.avatarUnavailable=false;await this.loadAvatar(uid,headers,request).catch(()=>{if(request===this.request)this.avatarUnavailable=true;});}
  else if(this.owner){
   const [list,bookings]=await Promise.all([
    wait(this.http.get<any[]>(this.concierge?'/api/concierge/assets':'/api/owner/listings?view=workspace',{headers})),
    ratingsPage?Promise.resolve([]):wait(this.http.get<any[]>(this.concierge?'/api/manage/bookings':
     '/api/owners/'+encodeURIComponent(uid)+'/bookings',{headers}))
   ]);
   if(request!==this.request||(await wait(this.auth.user())).uid!==uid)return;this.assets=this.concierge?list.filter(a=>!a.deletedAt&&a.permissions?.bookings):ownedAssets(list,uid);if(this.selected&&!this.assets.some(a=>`${a.assetType}/${a.id}`===this.selected))this.selected='';
   if(this.createForClient&&!this.entryAsset){
    const preferred=this.selected||(this.assets.length===1?this.assets[0].assetType+'/'+this.assets[0].id:'');
    if(preferred&&this.rentalAssets.some(a=>a.assetType+'/'+a.id===preferred))this.setEntryAsset(preferred);
   }
   if(ratingsPage){
    if(this.assets.length===1)this.selected=this.assets[0].assetType+'/'+this.assets[0].id;
    const targets=this.assets.filter(a=>!this.selected||this.selected===a.assetType+'/'+a.id);
    const results=await Promise.all(targets.map(a=>wait(this.http.get<any>(
     '/api/manage/assets/'+encodeURIComponent(a.assetType)+'/'+encodeURIComponent(a.id)+'/feedbacks',
     {headers,params:{includeExternal:this.selected?'1':'0'}}))));
    if(request!==this.request||(await wait(this.auth.user())).uid!==uid||request!==this.request)return;
    this.rows=results.flatMap(r=>Array.isArray(r)?r:r.reviews);
    this.clickAndBoat=results.length===1?results[0]?.clickAndBoat||null:null;
   }
   else if(request===this.request)this.rows=bookings.filter(b=>(this.concierge||b.ownerId===uid)&&this.assets.some(a=>a.assetType===b.assetType&&a.id===b.assetId));}
  else{const rows=await wait(this.http.get<any[]>(this.kind==='ratings'?'/api/me/feedbacks':'/api/me/bookings',{headers}));if(request===this.request&&(await wait(this.auth.user())).uid===uid)this.rows=rows;}
  if(ratingsPage){
   const bookings=await pending;
   if(request!==this.request||this.access.authenticatedUid!==uid)return;
   this.pendingUnavailable=bookings===null;
   this.pendingReviews=(bookings||[]).filter((b:any)=>b.reviewEligible===true&&!b.reviewSubmitted&&
    (!this.owner||b.ownerId===uid)&&(!this.selected||this.selected===b.assetType+'/'+b.assetId));
  }
 }catch{if(request===this.request){this.rows=[];this.assets=[];this.needsLogin=['bookings','reservations','ratings'].includes(this.kind)&&!this.access.authenticatedUid;this.error=this.needsLogin?'':ratingsPage?this.fr('Could not load reviews. Please refresh to try again.','Impossible de charger les avis. Clique sur Actualiser pour réessayer.'):this.t('error');}}finally{if(request===this.request){this.loading=false;this.changeDetector.markForCheck();
  // Revenue covers all assets. A scoped link only needs the selected bookings.
  if(this.ownerReservations&&!this.selected&&!this.concierge&&!this.error&&!this.needsLogin)void this.requestRevenue();
  if(this.route.snapshot.queryParamMap.get('review')==='1'){const b=this.visible.find(row=>this.canReview(row));if(b)this.openReview(b);}}}}
 private async refreshPhonePolicy(uid:string,headers:Awaited<ReturnType<ReservationAuthService['headers']>>,request:number){
  try{
   const status=await firstValueFrom(this.http.get<{phoneVerificationOptional:boolean}>('/api/me/phone-verification',{headers}));
   if(request===this.request&&uid===this.uid){
    this.phoneVerificationOptional=status.phoneVerificationOptional===true;
    this.changeDetector.markForCheck();
   }
  }catch{/* Leave the action hidden until the profile can be refreshed. */}
 }
 private async refreshPhoneStatus(user:any,request:number){
  try{
   await user.reload();
   if(request===this.request&&this.uid===user.uid){
    this.verifiedPhone=this.normalizePhone(user.phoneNumber);
    this.verifiedEmail=user.emailVerified===true?String(user.email||'').trim().toLowerCase():'';
    this.changeDetector.markForCheck();
   }
  }catch{/* Leave the status unknown until the next refresh. */}
 }
 avatar={photo:'',googleAvailable:false};avatarBusy=false;avatarUnavailable=false;avatarNotice='';
 fr(en:string,fr:string){return this.language.currentLanguage==='fr'?fr:en;}
 private async loadAvatar(uid:string,headers:Awaited<ReturnType<ReservationAuthService['headers']>>,request=this.request){
  const avatar=await firstValueFrom(this.http.get<typeof this.avatar>('/api/me/avatar',{headers}));
  if(request===this.request&&uid===this.uid)this.avatar=avatar;
 }
 async updateAvatar(source:'google'|'none'|'upload',event?:Event){
  const input=event?.target as HTMLInputElement|undefined,file=input?.files?.[0];
  if(input)input.value='';
  if(this.avatarBusy||(source==='upload'&&!file))return;
  const uid=this.uid,request=this.request;
  this.avatarBusy=true;this.avatarNotice='';
  try{
   const headers=await this.auth.headers();
   if((await this.auth.user()).uid!==uid)throw Error('authentication_changed');
   let photo='';
   if(file&&source==='upload'){
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>8000000)throw Error('invalid_avatar');
    const bitmap=await createImageBitmap(file);
    try{
     const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
     const ctx=canvas.getContext('2d');if(!ctx)throw Error('invalid_avatar');
     const side=Math.min(bitmap.width,bitmap.height);
     ctx.fillStyle='#fff';ctx.fillRect(0,0,256,256);
     ctx.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,256,256);
     photo=canvas.toDataURL('image/jpeg',0.82);
    }finally{bitmap.close();}
   }
   if((await this.auth.user()).uid!==uid)throw Error('authentication_changed');
   await firstValueFrom(this.http.put('/api/me/avatar',{source,photo},{headers}));
   await this.loadAvatar(uid,headers,request);
   void this.access.refreshAvatar();
   if(request===this.request)this.avatarNotice=this.fr('Profile photo updated.','Photo de profil mise à jour.');
  }catch{if(request===this.request)this.avatarNotice=this.fr('Unable to save the photo. Use JPEG, PNG or WebP up to 8 MB.','Impossible d’enregistrer la photo. Utilisez un JPEG, PNG ou WebP de 8 Mo maximum.');}
  finally{this.avatarBusy=false;}
 }
 get reviewInvitation(){
  return this.owner?this.fr('The renter left a review. Leave yours to read it.','Le locataire a laissé un avis. Laissez le vôtre pour le lire.'):
   this.fr('The owner left a review. Leave yours to read it.','Le propriétaire a laissé un avis. Laissez le vôtre pour le lire.');
 }
 reviewDone=new Set<string>();
 reviewKey(b:any){return [this.uid,this.owner?'owner':'client',b.assetType,b.assetId,b.id||b.bookingId].join('/');}
 trackReviewGroup(_index:number,group:{id:string}){return group.id;}
 readonly reviewIcons=[1,2,3,4,5];
 get reviewGroups(){
  const received=this.owner?'client-to-owner':'owner-to-client',given=this.owner?'owner-to-client':'client-to-owner';
  const rows=this.visible;
  const inGroup=(direction:string)=>rows.filter(r=>r.direction===direction).sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
  return [{id:'given',label:this.fr('Reviews I left','Avis que j’ai laissés'),hint:this.owner?this.fr('Your reviews of renters.','Vos avis sur les locataires.'):this.fr('Your reviews of rented listings.','Vos avis sur les biens loués.'),rows:inGroup(given)},
   {id:'received',label:this.fr('Reviews I received','Avis que j’ai reçus'),hint:this.owner?this.fr('Reviews left by renters.','Les avis laissés par vos locataires.'):this.fr('What owners wrote about you.','Les avis laissés sur vous par les propriétaires.'),rows:inGroup(received)},
   {id:'legacy',label:this.fr('Older reviews','Anciens avis'),hint:'',rows:rows.filter(r=>r.direction!==given&&r.direction!==received)}].filter(g=>g.id!=='legacy'||g.rows.length);
 }
 reservationStateLabel(status:unknown):string{
  const labels:Record<string,[string,string]>={
   pending:['Pending','En attente'],confirmed:['Confirmed','Confirmée'],completed:['Completed','Terminée'],
   cancelled:['Cancelled','Annulée'],rejected:['Declined','Refusée']
  };
  const label=typeof status==='string'?labels[status]:undefined;
  return label?this.fr(...label):this.fr('Unknown','Non renseigné');
 }
 reservationPaymentLabel(b:any):string{
  if(b.airbnb||b.externalBooking)return this.bookingSource(b);
  const refund=b.cancellation?.status;
  if(refund==='refund_pending')return this.fr('Refund pending','Remboursement en cours');
  if(refund==='refund_failed')return this.fr('Refund failed','Remboursement échoué');
  if(refund==='review_required')return this.fr('Refund under review','Remboursement à vérifier');
  if(refund==='completed'){
   const payments=(Array.isArray(b.cancellation.items)?b.cancellation.items:[]).filter((item:any)=>
    ['booking_deposit','balance'].includes(item?.kind)&&Number.isSafeInteger(item.collected)&&
    item.collected>0&&Number.isSafeInteger(item.refunded)&&item.refunded>=0);
   if(payments.some((item:any)=>item.refunded>0)){
    return payments.every((item:any)=>item.refunded>=item.collected)
     ?this.fr('Fully refunded','Remboursé intégralement')
     :this.fr('Partially refunded','Remboursé partiellement');
   }
   if(b.status==='cancelled'&&payments.length)return this.fr('No refund','Aucun remboursement');
  }
  const label:Record<string,[string,string]>={
   paid:['Paid in full','Payé intégralement'],deposit_paid:['Deposit paid','Acompte ou frais payés'],
   partially_paid:['Partially paid','Partiellement payé'],authorized:['Authorized','Paiement autorisé'],
   unpaid:['Unpaid','Non payé']
  };
  const state=b.paymentStatus;
  const copy=typeof state==='string'?label[state]:undefined;
  return copy?this.fr(...copy):this.fr('Unknown','Non renseigné');
 }
 private readonly reservationDateFormats=new Map<string,Intl.DateTimeFormat>();
 reservationDate(value:unknown):string{
  if(typeof value!=='string'||!value)return '—';
  const dateOnly=/^\d{4}-\d{2}-\d{2}$/.test(value),date=Date.parse(value);
  if(!Number.isFinite(date))return '—';
  const language=this.language.currentLanguage==='en'?'en-GB':this.language.currentLanguage;
  const key=language+':'+dateOnly;
  let format=this.reservationDateFormats.get(key);
  if(!format){
   format=new Intl.DateTimeFormat(language,{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',year:'numeric',...(dateOnly?{}:{hour:'2-digit',minute:'2-digit',hourCycle:'h23'})});
   this.reservationDateFormats.set(key,format);
  }
  return format.format(date);
 }
 reviewDate(value:string){const date=Date.parse(value);return Number.isFinite(date)?new Intl.DateTimeFormat(this.language.currentLanguage==='fr'?'fr-FR':'en-GB',{dateStyle:'long',timeZone:'Europe/Paris'}).format(date):'';}
 reviewLabel(b:any){if(b.direction==='owner-to-client')return this.owner?this.fr('Review left for the customer','Avis laissé au client'):this.fr('Review from the owner','Avis reçu du propriétaire');return b.direction==='client-to-owner'?(this.owner?this.fr('Review from the customer','Avis reçu du client'):this.fr('Review left for the listing','Avis laissé sur le bien')):this.fr('Review','Avis');}
 reviewRow:any;readonly reviewScores=[1,2,3,4,5];stars:number|null=null;comment='';reviewBusy=false;reviewNotice='';
 canReview(b:any){return !this.concierge&&!(b.ownerId&&b.ownerId===b.customerId)&&!this.reviewDone.has(this.reviewKey(b))&&['bookings','reservations'].includes(this.kind)&&b.reviewEligible===true&&!b.reviewSubmitted;}
 openReview(b:any){this.reviewRow=b;this.comment='';this.stars=null;this.reviewNotice='';}
 async submitReview(b:any){if(this.reviewBusy||!this.canReview(b)||this.stars===null||!this.reviewScores.includes(this.stars))return;this.reviewBusy=true;try{const result=await firstValueFrom(this.http.put<any>('/api/stay-reviews/'+[b.assetType,b.assetId,b.id||b.bookingId].map(encodeURIComponent).join('/'),{role:this.owner?'owner':'client',rating:Number(this.stars),comments:this.comment},{headers:await this.auth.headers()}));this.reviewDone.add(this.reviewKey(b));b.reviewSubmitted=true;b.reviewLocked=false;b.receivedReview=result.receivedReview;this.reviewRow=null;this.reviewNotice=this.fr('Review saved.','Avis enregistré.');}catch(e:any){if(e?.error?.error==='review_already_exists'){this.reviewDone.add(this.reviewKey(b));this.reviewRow=null;await this.refresh();this.reviewNotice=this.fr('You have already reviewed this booking.','Vous avez déjà laissé un avis pour cette réservation.');}else if(e?.error?.error==='stay_not_finished_or_unpaid')this.reviewNotice=this.fr('The rental must be complete and fully paid.','La location doit être terminée et entièrement réglée.');else this.reviewNotice=this.fr('Unable to save the review.','Impossible d’enregistrer cet avis.');}finally{this.reviewBusy=false;}}
 async save(){if(this.gdAddress7?.invalid||this.loading||this.profileValidation)return;this.loading=true;this.needsLogin=false;this.error='';this.saved=false;try{if((await this.auth.user()).uid!==this.uid)throw new Error('authentication_changed');if(this.profileValidation)return;
 const p={...this.profile};
 const accountUid11=this.uid;const gdProfileDraft=JSON.stringify(p);
 await firstValueFrom(this.http.put('/api/me/profile',{firstname:p.firstname||'',lastname:p.lastname||'',phone:this.normalizePhone(p.phone),country:(p.country||'').trim(),address:(p.address||'').trim(),postcode:(p.postcode||'').trim(),city:(p.city||'').trim(),displayName:[p.firstname,p.lastname].filter(Boolean).join(' ')},{headers:await this.auth.headers()}));if(this.access.authenticatedUid!==accountUid11||this.uid!==accountUid11)throw Error('session_changed');
 this.access.setAccountProfile11(this.uid,p);this.savedPhone=this.normalizePhone(p.phone);await this.access.refresh();await this.ownerIdentity?.refresh();if(JSON.stringify(this.profile)===gdProfileDraft){
   this.profile.phone=this.savedPhone;
   this.saved=true;
 }}catch{this.error=this.t('error');}finally{this.loading=false;}}
}

function gdProfileIssue(p:any,key:string):string {
 const val=(k:string)=>String(p[k]??'').trim();
 const v=val(key);
 if(key==='firstname'||key==='lastname'){
  if(!v)return 'required';
  const gdNameCharacters=/^[\p{L}][\p{L}\p{M}]*(?:[.\p{Zs}'’ʼ‐‑–·-]+[\p{L}][\p{L}\p{M}]*)*\.?$/u;
  if(v.length>120||!gdNameCharacters.test(v))return 'name';
 }
 if(key==='phone'&&v){
  if(v.startsWith('+33'))return /^\+33[1-9]\d{8}$/.test(v)?'':'frPhone';
  if(!/^\+[1-9]\d{7,14}$/.test(v))return 'phone';
 }
 if(['address','postcode','city'].includes(key)&&['address','postcode','city'].some(k=>!!val(k))){
  if(!v)return 'addressGroup';
  if(key==='address'&&(v.length>1000||/[<>\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v)||!/[\p{L}]/u.test(v)))return 'address';
  if(key==='city'&&(v.length>120||!/[\p{L}]/u.test(v)||!/^[-\p{L}\p{M}\p{Zs}.'’ʼ‐‑–·()]+$/u.test(v)))return 'city';
  if(key==='postcode'){
   if(['FR','FRA','FRANCE'].includes(val('country').toUpperCase())&&!/^\d{5}$/.test(v))return 'frPost';
   if(!/^[A-Za-z0-9][A-Za-z0-9 -]{1,10}[A-Za-z0-9]$/.test(v)||!/[0-9]/.test(v))return 'postcode';
  }
 }
 return '';
}

// GoDirect Focus 6c active categories
