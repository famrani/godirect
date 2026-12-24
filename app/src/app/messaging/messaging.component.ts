import {portfolioCover} from '../services/management-entry.service';
import {handoverDayAllowed} from '../services/handover-window';
import {BookingDayPickerComponent} from '../shared/booking-day-picker.component';
import {parisDay} from '../services/asset-calendar-view';
import Swal from 'sweetalert2';
import {portalFor} from '../services/portal-policy';
import {AssetAccessService} from '../services/asset-access.service';
import {Interlocutor,interlocutor,interlocutorText,recipientLabel} from './message-interlocutor';
import {messageDeletionText} from './message-deletion-text';
import {messagesPage,readAllowed} from './message-unread';import {Router,NavigationEnd} from '@angular/router';
import {PrebookingSummaryComponent} from './prebooking-summary.component';import {inquiryFromForm,inquiryFromQuery} from './booking-inquiry';import {prebookingText} from './prebooking-text';import {localDateTime} from '../services/discovery-search';
import {bookingPaymentLabel,bookingStatusLabel,conversationLabel,conversationAudience,presentationText} from './message-presentation';
import {assetContactText} from './asset-contact-text';import {ParamMap} from '@angular/router';
import {MessageNotificationsService} from './message-notifications.service';import {Subscription} from 'rxjs';
import {ChangeDetectorRef,Component,OnInit,OnDestroy,ViewChild,ElementRef} from '@angular/core';import {CommonModule} from '@angular/common';import {FormsModule} from '@angular/forms';import {HttpClient} from '@angular/common/http';import {ActivatedRoute,RouterModule} from '@angular/router';import {firstValueFrom,timeout} from 'rxjs';
import {PlatformLayoutComponent} from '../layout/platform-layout/platform-layout.component';import {ReservationAuthService} from '../services/reservation-auth.service';import {LanguageService} from '../services/language.service';import {messagingText} from './messaging-text';
@Component({standalone:true,imports:[CommonModule,FormsModule,RouterModule,PlatformLayoutComponent,PrebookingSummaryComponent,BookingDayPickerComponent],templateUrl:'./messaging.component.html',styleUrls:['./messaging.component.scss']})
export class MessagingComponent implements OnInit,OnDestroy{
 resizeDraft(el:HTMLTextAreaElement){el.style.height='auto';el.style.height=(el.scrollHeight+2)+'px';}
 readonly today=Date.now();
 composeOpen=false;
 recipientQuery='';
 recipientsBusy=false;
 recipientsMore=false;
 recipientsError=false;
 private recipientSeq=0;
 private recipientTimer?:ReturnType<typeof setTimeout>;
 private recipientOffset=0;
 private cancelRecipients(){
  clearTimeout(this.recipientTimer);
  this.recipientSeq++;
  this.recipientsBusy=false;
  this.recipientsMore=false;
  this.recipientsError=false;
  this.recipientOffset=0;
  this.contextIndex='';
  this.contexts=[];
 }
 toggleComposer(open:boolean){
  this.cancelRecipients();
  this.composeOpen=open;
  this.recipientQuery='';
  if(open)void this.loadRecipients();
 }
 searchRecipients(value:string){
  this.recipientQuery=value;
  this.cancelRecipients();
  this.recipientsBusy=true;
  this.recipientTimer=setTimeout(()=>void this.loadRecipients(),300);
 }
 chooseGroup(value:Interlocutor|''){
  this.contextAsset='';
  this.changeInterlocutor(value);
  if(this.composeOpen)void this.loadRecipients();
 }
 chooseAsset(value:string){
  this.contextAsset=value;
  void this.loadRecipients();
 }
 async loadRecipients(append=false,direct?:ParamMap){
  if(!this.composeOpen||this.destroyed||(append&&this.recipientsBusy))return false;
  if(!append)this.cancelRecipients();
  const ticket=++this.recipientSeq;
  const current=()=>!this.destroyed&&this.composeOpen&&ticket===this.recipientSeq;
  this.recipientsBusy=true;
  this.recipientsError=false;
  try{
   const q=direct||this.route.snapshot.queryParamMap;
   const params:Record<string,string>={page:'1',offset:String(this.recipientOffset)};
   const type=q.get('type'),assetId=q.get('assetId');
   if(type&&assetId){params['type']=type;params['assetId']=assetId;}
   if(direct){
    const management=q.get('kind')==='reservation'&&(q.get('audience')||'management')==='management';
    params['targetKind']=management?'subscription':q.get('kind')||'';
    params['targetBooking']=management?'':q.get('bookingId')||'';
    params['targetAudience']=q.get('audience')||'management';
    params['targetRecipient']=q.get('recipientId')||'';
   }else{
    if(this.contextAsset){
     const [t,id]=this.contextAsset.split('/');
     if(t&&id&&t!=='support'){params['type']=t;params['assetId']=id;}
    }
    if(this.interlocutorFilter)params['group']=this.interlocutorFilter;
    if(this.recipientQuery.trim())params['search']=this.recipientQuery.trim().slice(0,100);
   }
   const opts=await this.options();
   if(!current())return false;
   const response=await firstValueFrom(this.http.get<any[]>('/api/messaging/contexts',
    {...opts,params,observe:'response' as const}).pipe(timeout(15000)));
   if(!current())return false;
   await this.options();
   if(!current())return false;
   const rows=response.body||[];
   const unique=new Map(this.contexts.map(c=>[this.contextKey(c),c] as const));
   for(const c of rows)unique.set(this.contextKey(c),c);
   this.contexts=Array.from(unique.values());
   this.recipientOffset+=rows.length;
   this.recipientsMore=!direct&&rows.length>0&&response.headers.get('X-GD-More')==='1';
   return true;
  }catch(e:any){
   if(!current())return false;
   if(e?.error?.error==='phone_verification_required'&&await this.gdLocalMessageEntry(true))return false;
   if(current())this.recipientsError=true;
   return false;
  }finally{
   if(current()){this.recipientsBusy=false;this.changeDetector?.markForCheck();}
  }
 }

 pane:'list'|'chat'|'details'='list';
 filter='all';
 private headerObserver?:ResizeObserver;
 @ViewChild('shell') shell?:ElementRef<HTMLElement>;
 ngAfterViewInit(){
  const header=document.querySelector('app-shared-header');
  if(header&&typeof ResizeObserver!=='undefined'){
   this.headerObserver=new ResizeObserver(()=>this.shell?.nativeElement.style.setProperty('--top',header.getBoundingClientRect().height+'px'));
   this.headerObserver.observe(header);
  }
 }
 ui(i:number){
  const copy:Record<string,string[]>={
   fr:['Tous','Non lus','Favoris','Détails','Réservation','Retour','Rechercher','Fermer','Messages'],
   en:['All','Unread','Favorites','Details','Booking','Back','Search','Close','Messages'],
   es:['Todos','No leídos','Favoritos','Detalles','Reserva','Volver','Buscar','Cerrar','Mensajes'],
   it:['Tutti','Non letti','Preferiti','Dettagli','Prenotazione','Indietro','Cerca','Chiudi','Messaggi'],
   de:['Alle','Ungelesen','Favoriten','Details','Buchung','Zurück','Suchen','Schließen','Nachrichten'],
   nl:['Alle','Ongelezen','Favorieten','Details','Boeking','Terug','Zoeken','Sluiten','Berichten'],
   ru:['Все','Непрочитанные','Избранное','Детали','Бронирование','Назад','Поиск','Закрыть','Сообщения']
  };
  return (copy[this.language.currentLanguage]||copy['en'])[i];
 }
 private stars=new Set<string>();
 private starUser='';
 favorite(t:any){
  if(this.starUser!==this.uid){
   this.starUser=this.uid;this.stars.clear();
   try{this.stars=new Set<string>(JSON.parse(localStorage.getItem('gd.favorites.'+this.uid)||'[]'));}catch{}
  }
  return this.stars.has(t.id);
 }
 toggleStar(t:any){
  if(this.favorite(t))this.stars.delete(t.id);else this.stars.add(t.id);
  try{localStorage.setItem('gd.favorites.'+this.uid,JSON.stringify([...this.stars]));}catch{}
 }
 contactName(t:any){
  const role=this.group(t);
  return (role==='customers'?t.title:role==='owners'?t.ownerName||t.listingOwner?.name||t.recipientName:role==='concierges'?t.recipientName:'GoDirect')||this.recipient(t);
 }
 cover(t:any){return portfolioCover({coverImage:t.assetCover});}
 chat(){
  this.pane='chat';
  requestAnimationFrame(()=>this.readVisible());
 }
 bookingLabel(t:any){
  const status=t.bookingContext?.status;
  return status?bookingStatusLabel(status,this.language.currentLanguage):'';
 }
 // Only follow an empty reservation placeholder to a visible owner conversation
 // for the exact same booking. Never match by date, guest name or asset alone.
 historyThread(t:any){
  if(t.kind!=='reservation'||t.audience!=='rental'||!t.bookingId||t.lastMessageId||t.preview||t.previewDeleted)return t;
  const found=this.threads.filter(x=>x.kind==='asset'&&x.audience==='rental'&&
   x.linkedBookingId===t.bookingId&&x.type===t.type&&x.assetId===t.assetId&&
   x.ownerId===t.ownerId&&x.customerId===t.customerId&&x.recipientId===t.ownerId&&
   x.bookingContext?.id===t.bookingId&&x.lastMessageId&&x.preview);
  return found.length===1?found[0]:t;
 }
 chooseThread(t:any){
  if(this.selected?.id===t.id){this.chat();if(!this.messages.length&&!this.openingThreads)void this.history();return;}
  void this.open(t);
 }
 @ViewChild('messageStream')stream?:ElementRef<HTMLElement>;
 prebookingForm:any={startDate:'',startTime:'09:00',endDate:'',endTime:'18:00',guests:1};
 @ViewChild('messageDraft') draftInput?:ElementRef<HTMLTextAreaElement>;
 replyTarget:{id:string;senderName:string;text:string}|null=null;
 deleting='';
 openingMessaging=true;
 openingThreads=0;
 availabilityRequest=false;availabilityMessage='';availabilitySending=false;availabilitySent=false;
 contactMode=false;bookingContact=false;contactLoading=false;contactInfo:any=null;recipientId='';private contactKey='';private contactRequest=0;private lastContextRoute='';
 threads:any[]=[];contexts:any[]=[];messages:any[]=[];selected:any=null;contextIndex='';search='';draft='';error='';loading=false;sending=false;hasMore=false;live='connecting';uid='';
 private readTimer:any;private readCursors=new Map<string,string>();private reading='';private subscriptions=new Subscription();private destroyed=false;private debounce:any;private selection=0;private loadSequence=0;private pendingNonce='';private pendingText='';
 constructor(private http:HttpClient,private auth:ReservationAuthService,public language:LanguageService,private route:ActivatedRoute,private notifications:MessageNotificationsService,private router:Router,private access:AssetAccessService,private changeDetector?:ChangeDetectorRef){}
 dt(i:number){return messageDeletionText(this.language.currentLanguage,i);}
 replyLabel(i:number){const labels:Record<string,string[]>={fr:['Répondre','Annuler la réponse','Message d’origine indisponible'],en:['Reply','Cancel reply','Original message unavailable'],es:['Responder','Cancelar respuesta','Mensaje original no disponible'],it:['Rispondi','Annulla risposta','Messaggio originale non disponibile'],de:['Antworten','Antwort abbrechen','Originalnachricht nicht verfügbar'],nl:['Beantwoorden','Antwoord annuleren','Oorspronkelijk bericht niet beschikbaar'],ru:['Ответить','Отменить ответ','Исходное сообщение недоступно']};return (labels[this.language.currentLanguage]||labels['en'])[i];}
 replyTo(message:any){if(!this.selected||message.deletedAt||this.sending||this.deleting)return;this.replyTarget={id:message.id,senderName:message.senderName,text:Array.from(String(message.text||'')).slice(0,180).join('')};this.draftInput?.nativeElement.focus();}
 bt(i:number){return prebookingText(this.language.currentLanguage,i);}
 get minimumBookingDay(){return parisDay(Date.now());}
 setInquiryStart(day:string){
  this.prebookingForm.startDate=day>=this.minimumBookingDay?day:'';
  this.inquiryChanged();
 }
 inquiryChanged(){this.contactRequest++;this.contactLoading=false;this.selected=null;this.replyTarget=null;this.messages=[];this.selection++;}
 get inquiryValid(){try{inquiryFromForm(this.contactInfo?.type,this.prebookingForm);return true;}catch{return false;}}
 ct(i:number){return assetContactText(this.language.currentLanguage,i);}
 t(i:number){return messagingText(this.language.currentLanguage,i);}
 starting=false;
 interlocutorFilter: Interlocutor | '' = '';
 contextAsset='';
 interlocutorCopy(index: number){return interlocutorText(this.language.currentLanguage,index);}
 get adminInbox(){return this.access?.isPlatformAdmin===true||typeof location!=='undefined'&&portalFor(location.hostname)==='admin';}
 recipient(thread:any){return recipientLabel(thread,this.uid,this.language.currentLanguage,this.adminInbox);}
 private group(thread:any){return interlocutor(thread,this.uid,this.adminInbox);}
 get interlocutorOptions(){
  const groups = new Set([...this.threads,...this.contexts].map(t=>this.group(t)));
  const role=this.adminInbox?'admin':this.access.viewMode==='client'?'client':this.access.accountMode;
  if(role==='owner'||role==='concierge')groups.add('godirect');
  if(role==='owner'||role==='concierge')groups.add('customers');
  if(role==='client')groups.add('concierges');
  if(role==='concierge'||role==='client'||role==='admin')groups.add('owners');
  const options: Array<{value:Interlocutor; index:number}> = [
   {value:'godirect',index:2},{value:'customers',index:3},{value:'owners',index:4},{value:'concierges',index:5}
  ];
  const permitted: Record<string,Interlocutor[]> = {
   admin:['owners','customers','concierges'],owner:['godirect','customers','concierges'],
   concierge:['customers','godirect','owners'],client:['owners','concierges','godirect']
  };
  return options.filter(option=>(!permitted[role]||permitted[role].includes(option.value))&&
   (this.composeOpen||groups.has(option.value)||option.value===this.interlocutorFilter));
 }
 private matchesInterlocutor(t:any){return !this.interlocutorFilter||this.group(t)===this.interlocutorFilter;}
 assetKey(t:any){return t.type+'/'+t.assetId;}
 get contextAssets(){
  return [...new Map([...this.contexts,...this.threads].filter(t=>this.matchesInterlocutor(t)).map(t=>[this.assetKey(t),t.assetName])).entries()];
 }
 get filteredContexts(){
  return this.contexts.filter(t=>this.matchesInterlocutor(t)&&(!this.contextAsset||this.assetKey(t)===this.contextAsset));
 }
 changeInterlocutor(value:Interlocutor|''){
  this.interlocutorFilter=value;
  this.contextIndex='';
  if(this.selected&&!this.matchesInterlocutor(this.selected)){
   this.selected=null;
   this.messages=[];
   this.replyTarget=null;
   this.hasMore=false;
   this.selection++;
  }
 }
 orderBy='recent';
 bookingFilter='';
 fromDay='';
 toDay='';
 resetInbox(){
  this.orderBy='recent';this.bookingFilter='';this.fromDay='';this.toDay='';this.search='';this.filter='all';
 }
 private startTime(t:any){
  const value=t.bookingContext?.startAt||t.prebooking?.startAt;
  return typeof value==='number'?value:Date.parse(value);
 }
 activity(t:any){return Math.max(Number(t.updatedAt)||0,Number(t.bookingContext?.settlementAt)||0);}
 settlementText(t:any){
  const b=t?.bookingContext;
  if(!b)return '';
  const status=b.paymentDisplayStatus;
  const cancelled=b.status==='cancelled';
  const refunded=['fully_refunded','partially_refunded'].includes(status);
  if(!cancelled&&!refunded)return '';
  const parts=cancelled?[this.bookingLabel(t)]:[];
  if(refunded||['refund_pending','refund_failed','not_refunded'].includes(status)){
   const sums=(b.refundTotals||[]).map((v:any)=>new Intl.NumberFormat(this.language.currentLanguage||'en',{
    style:'currency',currency:v.currency,minimumFractionDigits:2,maximumFractionDigits:2
   }).format(v.minor/100)).join(' + ');
   parts.push(bookingPaymentLabel(status,this.language.currentLanguage)+(sums?' · '+sums:''));
  }
  return parts.join(' — ');
 }
 previewText(t:any){
  if(t.previewDeleted)return this.dt(4);
  if(!t.preview||t.bookingContext?.settlementAt>=t.updatedAt||
    ((t.lastSenderId==='godirect-system'||!t.lastSenderId)&&/^(La location est terminée et réglée|The rental is complete and paid)/i.test(t.preview.trim()))){
   const event=this.settlementText(t);
   if(event)return event;
  }
  return t.preview||this.recipient(t);
 }
 // Display-only rows must never become read cursors, page boundaries or reply targets.
 get timeline():any[]{
  const text=this.settlementText(this.selected);
  if(!text)return this.messages;
  const b=this.selected.bookingContext;
  // The booking update can arrive before the history refresh.
  const visible=b.status==='cancelled'?this.messages.filter(m=>!(
   m.senderId==='godirect-system'&&!m.bookingOffer&&(m.eventType==='review_invitation'||
   /^(La location est terminée et réglée|The rental is complete and paid)/i.test(String(m.text||'').trim()))
  )):this.messages;
  const existing=visible.find(m=>m.senderId==='godirect-system'&&!m.deletedAt&&
   /^(Stripe a confirmé le remboursement|Stripe confirmed a refund|La réservation est annulée|The booking is cancelled)/.test(m.text||''));
  if(existing){
   return visible.map(m=>m===existing?{...m,settlement:true,
    text:b.status==='cancelled'&&m.text.startsWith('Stripe')?this.bookingLabel(this.selected)+' — '+m.text:(!m.text.startsWith('Stripe')&&b.refundTotals?.length?text:m.text)}:m);
  }
  const at=b.settlementAt||null;
  const row={id:'settlement:'+b.id,senderId:'godirect-system',senderName:'GoDirect',createdAt:at,text,summaryOnly:true,settlement:true};
  const index=at?visible.findIndex(m=>m.createdAt>at):-1;
  const result=visible.slice();
  result.splice(index<0?result.length:index,0,row);
  return result;
 }
 get filtered(){
  const query=this.search.trim().toLocaleLowerCase();
  const rows=this.threads.filter(t=>{
   const b=t.bookingContext;
   if(this.bookingFilter==='refunded'){
    if(!['fully_refunded','partially_refunded'].includes(b?.paymentDisplayStatus))return false;
   }else if(this.bookingFilter==='inquiry'?!!b:this.bookingFilter&&b?.status!==this.bookingFilter)return false;
   if(this.fromDay||this.toDay){
    const start=this.startTime(t);
    if(!Number.isFinite(start))return false;
    const day=parisDay(start);
    if((this.fromDay&&day<this.fromDay)||(this.toDay&&day>this.toDay))return false;
   }
   return this.historyThread(t)===t&&(this.filter==='all'||(this.filter==='unread'?t.unread:this.favorite(t)))&&this.matchesInterlocutor(t)&&(!this.contextAsset||this.assetKey(t)===this.contextAsset)&&
    (!query||[t.preview,this.bookingLabel(t),t.assetName,t.assetId,t.title,t.bookingId,t.listingOwner?.name,t.listingOwner?.email,t.listingOwner?.prefix,this.recipient(t)].join(' ').toLocaleLowerCase().includes(query));
  });
  return rows.sort((a,b)=>{
   const recent=this.activity(b)-this.activity(a);
   if(this.orderBy==='recent')return recent;
   if(this.orderBy==='oldest')return -recent;
   const x=this.startTime(a),y=this.startTime(b);
   if(!Number.isFinite(x)||!Number.isFinite(y))return Number(Number.isFinite(y))-Number(Number.isFinite(x))||recent;
   return (this.orderBy==='asc'?x-y:y-x)||recent;
  });
 }
 trackOption(_index:number,option:{value:string}){return option.value;}
 trackAsset(_index:number,asset:[string,string]){return asset[0];}
 readonly trackContext=(_index:number,context:any)=>this.contextKey(context);
 trackThread(_index:number,thread:any){return thread.id;}
 trackMessage(_index:number,message:{id:string}):string{return message.id;}
 contextKey(c:any){return [c.kind,c.type,c.assetId,c.bookingId||'',c.audience,c.recipientId||''].join('|');}
 shortThreadLabel(thread:any){
  return this.label(thread).split(' — ')[0].replace(/^Projet de réservation · Échanges avec (le |la )?/, 'Projet · ').replace(/^Échanges avec (le |la )?/, '');
 }
 label(t:any){if(t.kind==='gd_support')return this.recipient(t);if(t.kind==='concierge'||t.kind==='concierge_admin')return [this.recipient(t),t.assetName].filter(Boolean).join(' — ');return conversationLabel(t,this.uid,this.language.currentLanguage);}
 audience(t:any){if(t.kind==='gd_support')return 'Conversation privée avec GoDirect';if(t.kind==='concierge')return this.interlocutorCopy(10);if(t.kind==='concierge_admin')return this.language.currentLanguage==='fr'?'Échange entre GoDirect et le concierge désigné.':'Conversation between GoDirect and the selected concierge.';return conversationAudience(t,this.uid,this.language.currentLanguage);}
 pt(i:number){return presentationText(this.language.currentLanguage,i);}
 private async options(){const u=await this.auth.user();if(this.uid&&u.uid!==this.uid){this.threads=[];this.contexts=[];this.messages=[];this.selected=null;this.replyTarget=null;this.readCursors.clear();throw Error('session_changed');}return {headers:await this.auth.headers()};}
 private gdEntryBusy=false;
 private async gdLocalMessageEntry(phone:boolean):Promise<boolean>{
   if(typeof location==='undefined'||portalFor(location.hostname)!=='asset')return false;
   if(this.destroyed||this.gdEntryBusy)return true;
   this.gdEntryBusy=true;
   const returnUrl=this.router.url;
   try{
     if(!/^\/messages(?:[?#/]|$)/.test(returnUrl))return false;
     if(phone){
       const status=await firstValueFrom(this.http.get<{required:boolean}>(
         '/api/me/phone-verification',await this.options()).pipe(timeout(12000)));
       if(this.destroyed||returnUrl!==this.router.url)return true;
       if(status.required!==true){
         this.error=this.language.currentLanguage==='fr'
           ?'La vérification du téléphone ne semble plus nécessaire. Actualisez la messagerie.'
           :'Phone verification no longer appears necessary. Refresh your inbox.';
         return true;
       }
     }
     if(this.destroyed||returnUrl!==this.router.url)return true;
     return await this.router.navigate([phone?'/account/verify-phone':'/account/login'],{
       queryParams:phone?{returnUrl}:{role:'customer',returnUrl},replaceUrl:true
     });
   }catch{
     if(!this.destroyed)this.error=this.language.currentLanguage==='fr'
       ?'Impossible de vérifier votre session. Réessayez sur ce site.'
       :'Unable to check your session. Try again on this site.';
     return true;
   }finally{
     this.gdEntryBusy=false;
     if(!this.destroyed)this.changeDetector?.markForCheck();
   }
 }
 get latestReceivedOffer(){
  if(this.selected?.customerId!==this.uid)return undefined;
  for(let i=this.messages.length-1;i>=0;i--){
   const message=this.messages[i];
   if(message.bookingOffer&&!message.deletedAt&&!message.bookingOffer.withdrawnAt&&message.senderId!==this.uid)return message;
  }
  return undefined;
 }
 showReceivedOffer(id:string){
  const card=document.getElementById('booking-offer-'+id) as HTMLDetailsElement|null;
  if(!card)return;
  this.chat();card.open=true;requestAnimationFrame(()=>{
  card.scrollIntoView({block:'nearest'});
  card.querySelector('summary')?.focus({preventScroll:true});});
 }
 private offerRefreshPending=false;
 private offerRefreshTimer?:ReturnType<typeof setInterval>;
 private async refreshReceivedOffers(){
  if(!this.foreground()||this.destroyed||this.sending||this.deleting||this.offerAction)return;
  // Recover missed WS events, including zero-unread edits and withdrawn offers.
  if(Date.now()-this.lastReconcile>=(this.live==='live'?120000:30000)){
   this.queueInbox(null);return;
  }
  if(!this.latestReceivedOffer&&!this.dateProposals.length&&!this.pendingOffers.length)return;
  if(this.syncRunning||this.messages.length>50||this.offerRefreshPending||!this.selected||this.selected.customerId!==this.uid)return;
  this.offerRefreshPending=true;
  try{await this.history(false,true);}finally{this.offerRefreshPending=false;}
 }
 async ngOnInit(){try{
  this.availabilityRequest=this.isAvailability(this.route.snapshot.queryParamMap);
  const user=await this.auth.user().catch(()=>null);
  if(!user){
    const params=this.route.snapshot.queryParamMap;
    if(typeof location!=='undefined' && portalFor(location.hostname)==='asset' &&
       params.get('contactAsset') && params.get('contactType') &&
       !['threadId','availability','prebooking','contactRecipient'].some(key=>params.has(key))){
      await this.router.navigateByUrl('/contact',{replaceUrl:true});
      return;
    }
    if(!(await this.gdLocalMessageEntry(false)))this.error=this.t(26);return;}
  this.uid=user.uid;this.lastReconcile=Date.now();this.offerRefreshTimer=setInterval(()=>void this.refreshReceivedOffers(),15000);
  const initial=this.route.snapshot.queryParamMap;
  let needsInbox=this.isAvailability(initial);
  if(!needsInbox)await this.reload();
  if(this.destroyed)return;
  this.subscriptions.add(this.route.queryParamMap.subscribe(params=>{
   const availability=this.isAvailability(params);
   const loadInbox=needsInbox&&!availability&&!this.availabilitySent;
   needsInbox=availability;
   void this.showMessageRoute(params,loadInbox);
  }));
  this.subscriptions.add(this.notifications.connection.subscribe(value=>this.live=value));this.subscriptions.add(this.notifications.changes.subscribe(ids=>this.queueInbox(ids)));window.addEventListener('focus',this.onForeground);window.addEventListener('scroll',this.onViewport,{capture:true,passive:true});window.addEventListener('resize',this.onViewport);document.addEventListener('visibilitychange',this.onForeground);if(this.router?.events)this.subscriptions.add(this.router.events.subscribe(event=>{if(event instanceof NavigationEnd)this.onForeground();}));}catch{this.error=this.t(26);}finally{this.openingMessaging=false;if(!this.destroyed)this.changeDetector?.markForCheck();}}
 ngOnDestroy(){this.cancelRecipients();this.headerObserver?.disconnect();clearInterval(this.offerRefreshTimer);clearTimeout(this.readTimer);window.removeEventListener('focus',this.onForeground);window.removeEventListener('scroll',this.onViewport,true);window.removeEventListener('resize',this.onViewport);document.removeEventListener('visibilitychange',this.onForeground);this.readCursors.clear();this.subscriptions.unsubscribe();this.destroyed=true;this.contactRequest++;this.selection++;this.loadSequence++;clearTimeout(this.debounce);}
 private async contextRoute(q:ParamMap){
  const managementBooking=q.get('kind')==='reservation'&&(q.get('audience')||'management')==='management';
  const kind=managementBooking?'subscription':q.get('kind');
  const filter=q.get('interlocutor');
  const key=JSON.stringify([kind,filter,q.get('type'),q.get('assetId'),q.get('bookingId'),q.get('audience'),q.get('recipientId'),q.get('open')]);
  if(key===this.lastContextRoute)return;
  this.lastContextRoute=key;
  this.toggleComposer(false);
  const type=q.get('type'),assetId=q.get('assetId');
  this.contextAsset=type&&assetId?type+'/'+assetId:'';
  this.changeInterlocutor(filter==='customers'||filter==='godirect'||filter==='concierges'||filter==='owners'?filter:'');
  if(!kind&&!this.contextAsset&&!filter)this.search='';
  if(!kind)return;
  this.composeOpen=true;
  if(!await this.loadRecipients(false,q)||key!==this.lastContextRoute||!this.composeOpen)return;
  const matches=this.contexts.filter(c=>c.kind===kind&&c.type===q.get('type')&&c.assetId===q.get('assetId')&&
   (c.bookingId||'')===(managementBooking?'':q.get('bookingId')||'')&&c.audience===(q.get('audience')||'management')&&
   (!q.get('recipientId')||c.recipientId===q.get('recipientId')));
  if(matches.length){
   this.changeInterlocutor(this.group(matches[0]));
   this.contextAsset=this.assetKey(matches[0]);
   if(matches.length===1){
    this.contextIndex=this.contextKey(matches[0]);
    if(q.get('open')==='moderation'||q.get('open')==='1')await this.start();
   }
  }else if(q.get('open')==='moderation')this.error=this.t(16);
 }
 gdQuestionOnly=false;
 gdQuestionText='';
 gdQuestionBusy=false;
 async gdAskOwner(){
   const key=this.contactKey, text=this.gdQuestionText.trim();
   if(!this.gdQuestionOnly||!text||text.length>4000||!this.recipientId||!this.contactInfo||
      this.gdQuestionBusy||this.contactLoading||this.sending||this.deleting)return;
   this.gdQuestionBusy=true;
   try{
     if(!this.selected?.id)await this.changeContact();
     if(this.destroyed||key!==this.contactKey||!this.gdQuestionOnly||!this.selected?.id)return;
     const id=this.selected.id,seq=this.selection;
     const ok=await this.sendMessage(text,undefined,true);
     if(!ok||this.destroyed||key!==this.contactKey||seq!==this.selection)return;
     this.gdQuestionText='';
     await this.gdShowSentThread(id);
   }catch{
     if(!this.destroyed&&key===this.contactKey)this.error=this.t(16);
   }finally{
     this.gdQuestionBusy=false;
     if(!this.destroyed)this.changeDetector?.markForCheck();
   }
 }
 private async contactRoute(q:ParamMap){
   const type=q.get('contactType'), assetId=q.get('contactAsset');
   if(!type||!assetId||q.get('contactRecipient')||q.get('prebooking')||q.get('availability')==='1'||q.get('threadId')){
     if(this.gdQuestionOnly){
       this.gdQuestionOnly=false;this.gdQuestionText='';this.contactRequest++;
       this.contactLoading=false;this.contactInfo=null;this.recipientId='';this.bookingContact=false;
       this.selected=null;this.selection++;this.error='';
     }
     return this.gdOtherContactRoute(q);
   }
   const key=JSON.stringify(['direct',type,assetId]);
   if(this.gdQuestionOnly&&this.contactKey===key)return;
   const request=++this.contactRequest;
   this.contactKey=key;this.contactMode=true;this.bookingContact=true;
   this.gdQuestionOnly=true;this.gdQuestionText='';this.recipientId='';
   this.availabilityRequest=false;this.availabilitySent=false;this.contactLoading=true;
   this.contactInfo=null;this.selected=null;this.replyTarget=null;this.messages=[];
   this.offerForm=null;this.error='';this.selection++;
   this.changeDetector?.markForCheck();
   try{
     const options=await this.options();
     if(this.destroyed||request!==this.contactRequest)return;
     const info=await firstValueFrom(this.http.get<any>('/api/messaging/contact',
       {...options,params:{type,assetId}}).pipe(timeout(15000)));
     if(this.destroyed||request!==this.contactRequest)return;
     await this.options();
     if(this.destroyed||request!==this.contactRequest)return;
     const owner=Array.isArray(info?.contacts)&&info.contacts.find((c:any)=>c?.role==='owner');
     if(!owner?.id)throw Error('missing_owner');
     this.contactInfo={...info,type,assetId};this.recipientId=owner.id;
   }catch(e:any){
     if(this.destroyed||request!==this.contactRequest)return;
     if(e?.error?.error==='phone_verification_required'&&await this.gdLocalMessageEntry(true))return;
     if(request===this.contactRequest)this.error=this.t(e?.status===503?27:16);
   }finally{
     if(!this.destroyed&&request===this.contactRequest){
       this.contactLoading=false;this.changeDetector?.markForCheck();
     }
   }
 }
 private async gdOtherContactRoute(q:ParamMap){const type=q.get('contactType'),assetId=q.get('contactAsset'),recipient=q.get('contactRecipient'),key=type&&assetId?JSON.stringify([type,assetId,q.get('prebooking'),recipient,q.get('availability')]):'';if(key===this.contactKey&&this.availabilityRequest===this.isAvailability(q))return;this.contactKey=key;this.contactMode=!!key;this.availabilityRequest=!!key&&q.get('availability')==='1';this.availabilityMessage='';this.availabilitySent=false;this.bookingContact=!!key&&!!recipient&&!this.availabilityRequest;
 this.recipientId='';this.contactInfo=null;const request=++this.contactRequest;if(!key){this.contactLoading=false;return;}this.contactLoading=true;this.changeDetector?.markForCheck();this.error='';this.selected=null;this.replyTarget=null;this.messages=[];this.selection++;
 try{const info=await firstValueFrom(this.http.get<any>('/api/messaging/contact',{...await this.options(),params:{type:type!,assetId:assetId!}}).pipe(timeout(12000)));if(this.destroyed||request!==this.contactRequest)return;await this.options();
 if(this.destroyed||request!==this.contactRequest)return;
 if(!Array.isArray(info?.contacts))throw Error('missing_contacts');
 this.contactInfo={...info,type,assetId};this.recipientId=this.availabilityRequest?(info.contacts.find((c:any)=>c.role==='owner')?.id||''):info.defaultRecipientId;this.prebookingForm={startDate:'',startTime:'09:00',endDate:'',endTime:'18:00',guests:1};const p=inquiryFromQuery(q);if(p){const a=localDateTime(p.startAt),b=localDateTime(p.endAt);this.prebookingForm={...this.prebookingForm,...p,startDate:a.slice(0,10),startTime:a.slice(11,16),endDate:b.slice(0,10),endTime:b.slice(11,16)};}
 if(this.availabilityRequest&&!this.recipientId)throw Error('missing_owner');
 const selected = recipient && info.contacts.some((contact:any)=>contact.id===recipient);
 if (selected && !this.availabilityRequest) this.recipientId = recipient;
 if (!this.availabilityRequest && recipient && !selected) { this.error=this.t(16); return; }
 if (!this.availabilityRequest&&(p || selected)) await this.changeContact();
 }catch(e:any){
  if(this.destroyed||request!==this.contactRequest)return;
  if(this.availabilityRequest){this.contactInfo=null;this.recipientId='';}
  if(request===this.contactRequest && e?.error?.error==='phone_verification_required' && await this.gdLocalMessageEntry(true))return;
  if(request===this.contactRequest)this.error=this.t(e.status===503?27:16);}finally{if(!this.destroyed&&request===this.contactRequest){
   this.contactLoading=false;this.changeDetector?.markForCheck();
  }}}
 private messageRouteVersion=0;
 private isAvailability(q:ParamMap){
  return q.get('availability')==='1'&&!!q.get('contactType')&&!!q.get('contactAsset');
 }
 private async showMessageRoute(params:ParamMap,loadInbox:boolean){
  const version=++this.messageRouteVersion;
  const stale=()=>this.destroyed||version!==this.messageRouteVersion;
  try{
   if(this.isAvailability(params)){
    this.inboxRequest++;this.loading=false;
    await this.contactRoute(params);
    return;
   }
   if(this.availabilityRequest)this.error='';
   await this.contactRoute(params);
   if(stale())return;
   if(loadInbox)await this.reload();
   if(stale())return;
   const id=params.get('threadId');
   if(id){if(id!==this.selected?.id)await this.openRequested(id);}
   else await this.contextRoute(params);
  }catch{if(!stale())this.error=this.t(16);}
  finally{if(!stale())this.changeDetector?.markForCheck();}
 }
 retryAvailability(){
  if(this.contactLoading||this.availabilitySending||!this.availabilityRequest)return;
  this.contactKey='';
  void this.showMessageRoute(this.route.snapshot.queryParamMap,false);
 }

 private async gdShowSentThread(id:string){
  this.contactKey='';this.contactRequest++;this.contactLoading=false;
  this.gdQuestionOnly=false;this.contactMode=false;this.availabilityRequest=false;this.bookingContact=false;
  this.contactInfo=null;this.availabilityMessage='';this.availabilitySent=true;
  this.resetInbox();this.interlocutorFilter='';this.contextAsset='';
  this.pane='chat';this.toggleComposer(false);
  this.changeDetector?.markForCheck();
  try{
   await this.router.navigate(['/messages'],{queryParams:{threadId:id},replaceUrl:true});
  }catch{if(!this.destroyed)this.error=this.t(16);}
  if(this.destroyed||this.selected?.id!==id)return;
  this.changeDetector?.detectChanges();
  requestAnimationFrame(()=>{
   const el=this.stream?.nativeElement;
   if(!this.destroyed&&this.selected?.id===id&&el&&this.pane==='chat'){
    el.scrollTop=el.scrollHeight;this.readVisible();
   }
  });
 }
 gd6eSaving=false;
 async sendAvailability(){
  const initialKey=this.contactKey;
  const message=this.availabilityMessage.trim();
  if(this.availabilitySending||!message||!this.recipientId||!this.inquiryValid)return;
  this.availabilitySending=true;this.availabilitySent=false;
  this.changeDetector?.markForCheck();
  try{
  const fr=this.language.currentLanguage==='fr';
  const period=inquiryFromForm(this.contactInfo.type,this.prebookingForm);
  // Focus 6d: separate calendar numbers from free text.
  const locale=fr?'fr-FR':'en-GB';
  const dayFmt=new Intl.DateTimeFormat(locale,{dateStyle:'long'});
  const timeFmt=new Intl.DateTimeFormat(locale,{timeStyle:'short',hour12:false});
  const stamp=(iso:string)=>{
   const date=new Date(iso);
   return dayFmt.format(date)+(fr?' à ':' at ')+timeFmt.format(date);
  };
  const dates=stamp(period.startAt)+(fr?' au ':' to ')+stamp(period.endAt);
  if(!this.selected?.id)await this.changeContact();
   if(this.destroyed||this.contactKey!==initialKey||!this.selected?.id||!this.availabilityRequest)return;
   this.draft=(fr?'Demande de disponibilité et d’offre':'Availability and quote request')+' · '+dates+'\n\nMessage\n'+message;
   const id=this.selected.id;
   const seq=this.selection;
   const sent=await this.sendMessage(this.draft.trim(),undefined,true);
   if(sent&&!this.destroyed&&this.selection===seq&&this.contactKey===initialKey&&this.availabilityRequest){
    await this.gdShowSentThread(id);
   }
  }finally{this.availabilitySending=false;if(!this.destroyed)this.changeDetector?.markForCheck();}
 }
 async changeContact(){if(!this.contactInfo||this.sending||this.deleting)return;const request=++this.contactRequest;this.contactLoading=true;this.error='';try{const thread=await firstValueFrom(this.http.post<any>('/api/messaging/contact',{type:this.contactInfo.type,assetId:this.contactInfo.assetId,recipientId:this.recipientId,...(this.bookingContact?{}:{prebooking:inquiryFromForm(this.contactInfo.type,this.prebookingForm)})},await this.options()).pipe(timeout(20000)));if(this.destroyed||request!==this.contactRequest)return;await this.options();
 if(this.destroyed||request!==this.contactRequest)return;
 if(this.gdQuestionOnly||(this.availabilitySending&&this.availabilityRequest)){
   if(!thread?.id)throw Error('missing_thread');
   await this.open(thread);
 }else{
   await this.reload();
   if(!this.destroyed&&request===this.contactRequest)await this.open(this.threads.find(t=>t.id===thread.id)||thread);
 }}catch(e:any){if(request===this.contactRequest){this.error=e.message==='invalid_prebooking_dates'||e.error?.error?.startsWith('invalid_prebooking')?this.bt(6):this.t(e.status===503?27:16);this.selected=null;this.replyTarget=null;this.messages=[];}}finally{if(request===this.contactRequest)this.contactLoading=false;}}
 async refreshInbox(){await this.sync();}
 private inboxRequest=0;
 async reload(_keepContexts=false){const request=++this.inboxRequest;this.loading=true;this.error='';try{const opts=await this.options();const q=this.route.snapshot.queryParamMap;
 const type=q.get('type'),assetId=q.get('assetId');
 const params=type&&assetId?{type,assetId}:undefined;
 const threads=await firstValueFrom(this.http.get<any[]>('/api/messaging/threads',{...opts,params}).pipe(timeout(15000)));
 if(this.destroyed||request!==this.inboxRequest)return;
 await this.options();
 if(this.destroyed||request!==this.inboxRequest)return;
 this.threads=threads;
 if(this.selected){const fresh=threads.find(t=>t.id===this.selected.id);if(fresh)this.selected=fresh;else{this.selected=null;this.replyTarget=null;this.messages=[];this.draft='';if(this.draftInput)this.draftInput.nativeElement.style.height='auto';}}}catch(e:any){if(this.destroyed||request!==this.inboxRequest)return;if(e.error?.error==='phone_verification_required'&& (await this.gdLocalMessageEntry(true)))return;this.error=this.t(e.status===503?27:16);}finally{if(request===this.inboxRequest)this.loading=false;if(!this.destroyed)this.changeDetector?.markForCheck();}}
 async start(){const c=this.filteredContexts.find(c=>this.contextKey(c)===this.contextIndex);if(!c||this.starting||this.sending||this.deleting)return;this.starting=true;this.error='';try{const t=await firstValueFrom(this.http.post<any>('/api/messaging/threads',c,await this.options()));if(this.destroyed)return;await this.reload();await this.open(this.threads.find(x=>x.id===t.id)||t);}catch{this.error=this.t(16);}finally{this.starting=false;}}
 private async openRequested(id:string){if(this.deleting||this.sending)return;const existing=this.threads.find(t=>t.id===id);if(existing){await this.open(existing);return;}try{const thread=await firstValueFrom(this.http.post<any>(`/api/messaging/threads/${id}/open`,{},await this.options()));if(this.destroyed)return;await this.options();await this.reload();await this.open(this.threads.find(t=>t.id===id)||thread);}catch{this.error=this.t(16);}}
 private confirmingConversationDeletion=false;
 async deleteConversation(){
  const thread=this.selected;
  if(!thread||this.deleting||this.sending||this.confirmingConversationDeletion)return;
  this.confirmingConversationDeletion=true;
  const fr=this.language.currentLanguage==='fr';
  const uid=this.uid;
  let confirmed=false;
  try{
   const result=await Swal.fire({
    titleText:this.dt(0)+' ?',
    text:[thread.assetName,this.dt(1)].filter(Boolean).join(' — '),
    width:'min(25rem, calc(100vw - 2rem))',
    padding:'1.25rem',
    backdrop:'rgba(19, 43, 37, .28)',
    customClass:{popup:'gd-conversation-delete'},
    showCancelButton:true,
    confirmButtonText:this.dt(2),
    cancelButtonText:fr?'Annuler':'Cancel',
    confirmButtonColor:'#a5222e',
    reverseButtons:true,
    focusCancel:true,
    allowOutsideClick:false
   });
   confirmed=result.isConfirmed;
  }finally{this.confirmingConversationDeletion=false;}
  if(!confirmed||this.destroyed||this.uid!==uid||this.selected?.id!==thread.id||this.deleting||this.sending)return;
  this.deleting='conversation';this.error='';this.selection++;this.loadSequence++;clearTimeout(this.readTimer);
 try{await firstValueFrom(this.http.delete(`/api/messaging/threads/${thread.id}`,await this.options()));if(this.destroyed)return;await this.options();if(this.selected?.id===thread.id){this.selected=null;this.replyTarget=null;this.messages=[];this.draft='';if(this.draftInput)this.draftInput.nativeElement.style.height='auto';this.hasMore=false;}this.threads=this.threads.filter(t=>t.id!==thread.id);await this.reload();void this.notifications.refresh();}catch{if(!this.destroyed)this.error=this.dt(6);}finally{this.deleting='';}}
 async deleteMessage(message:any){const thread=this.selected;if(!thread||message.deletedAt||this.deleting||this.sending||!window.confirm(this.dt(message.senderId===this.uid?8:3)))return;this.deleting=message.id;this.error='';this.loadSequence++;
 try{await firstValueFrom(this.http.delete(`/api/messaging/threads/${thread.id}/messages/${message.id}`,await this.options()));if(this.destroyed)return;await this.options();if(this.replyTarget?.id===message.id)this.replyTarget=null;this.messages=this.messages.filter(m=>m.id!==message.id);await this.reload();if(this.selected?.id===thread.id)await this.history();void this.notifications.refresh();}catch{if(!this.destroyed)this.error=this.dt(6);}finally{this.deleting='';}}
 async open(thread:any){if(this.sending||this.deleting)return;
 if(!this.contactMode)thread=this.historyThread(thread);
 if(!this.contactMode&&!this.matchesInterlocutor(thread))this.interlocutorFilter=this.group(thread);this.toggleComposer(false);this.pane='chat';this.selected=thread;this.dateProposals=[];this.replyTarget=null;this.messages=[];this.draft='';if(this.draftInput)this.draftInput.nativeElement.style.height='auto';this.pendingNonce='';this.pendingText='';this.error='';this.hasMore=false;this.selection++;
 this.offerForm=null;this.editingOffer=null;this.pendingOffers=[];this.offerSent=false;this.handoverCodes={};this.offerFeedback={};this.handoverInputs={};
 const query=this.route.snapshot.queryParamMap;
 const requestedBooking=query.get('bookingId');
 const matchesOfferScope=requestedBooking?(thread.bookingId||thread.linkedBookingId)===requestedBooking:
   thread.type===query.get('type')&&thread.assetId===query.get('assetId');
 if(query.get('composeOffer')==='1'&&matchesOfferScope)this.startOffer();
  this.openingThreads++;
  try{if(!this.gdQuestionOnly&&!(this.availabilitySending&&this.availabilityRequest))await this.history();}finally{this.openingThreads--;if(!this.destroyed)this.changeDetector?.markForCheck();}
 }
 private async history(older=false,silent=false){const t=this.selected;if(!t)return;const seq=this.selection,n=++this.loadSequence,el=this.stream?.nativeElement,oldHeight=el?.scrollHeight||0,nearBottom=!this.messages.length||!el||el.scrollHeight-el.scrollTop-el.clientHeight<100;try{const opts=await this.options();const params:Record<string,string>=older&&this.messages[0]?{before:String(this.messages[0].id)}:{};const r:any=await firstValueFrom(this.http.get(`/api/messaging/threads/${t.id}/messages`,{...opts,params}).pipe(timeout(15000)));if(this.destroyed||seq!==this.selection||n!==this.loadSequence)return;await this.options();if(this.destroyed||seq!==this.selection||n!==this.loadSequence)return;if(!older)this.pendingOffers=r.pendingOffers||[];if(!older)this.dateProposals=Array.isArray(r.dateChangeProposals)?r.dateChangeProposals:[];
 this.messages=older?[...r.messages,...this.messages]:r.messages;this.hasMore=r.hasMore;if(!this.destroyed)this.changeDetector?.markForCheck();requestAnimationFrame(()=>{const e=this.stream?.nativeElement;if(e&&seq===this.selection){if(older)e.scrollTop+=e.scrollHeight-oldHeight;else if(nearBottom)e.scrollTop=e.scrollHeight;if(!older)this.scheduleRead(seq);}});}catch(e:any){if((!silent||[401,403,404].includes(e?.status))&&seq===this.selection&&n===this.loadSequence){this.error=this.t(16);this.selected=null;this.replyTarget=null;this.messages=[];}}}
 private pageUrl(){return this.router?.url||(typeof location==='undefined'?'':location.pathname);}
 private foreground(){return !this.destroyed&&messagesPage(this.pageUrl())&&typeof document!=='undefined'&&document.visibilityState==='visible'&&document.hasFocus();}
 private readonly onViewport=()=>{if(this.foreground())this.scheduleRead();};
 private readonly onForeground=()=>this.queueInbox(null);
 private lastReconcile=0;
 private syncRunning=false;
 private queuedAll=false;
 private changedThreads=new Set<string>();
 private queueInbox(ids:string[]|null){
  if(!this.foreground())return;
  if(ids===null)this.queuedAll=true;
  else for(const id of ids)this.changedThreads.add(id);
  if(this.syncRunning)return;
  clearTimeout(this.debounce);
  this.debounce=setTimeout(()=>void this.drainInbox(),200);
 }
 private async drainInbox(){
  if(!this.foreground()||this.syncRunning)return;
  if(this.sending||this.deleting||this.offerAction||this.offerRefreshPending||this.loading||this.openingThreads){
   this.debounce=setTimeout(()=>void this.drainInbox(),500);return;
  }
  const full=this.queuedAll,ids=this.changedThreads;
  this.changedThreads=new Set<string>();this.queuedAll=false;
  this.syncRunning=true;
  try{await this.sync(full?null:ids);}
  finally{
   this.syncRunning=false;
   if(this.queuedAll||this.changedThreads.size)this.queueInbox([]);
  }
 }
 private scheduleRead(seq=this.selection){clearTimeout(this.readTimer);this.readTimer=setTimeout(()=>{if(seq===this.selection)void this.markVisibleRead();},0);}
 readVisible(){this.scheduleRead();}
 private mayRead(threadId:string){if(this.deleting)return false;const e=this.stream?.nativeElement,rect=e?.getBoundingClientRect();return readAllowed({url:this.pageUrl(),visible:typeof document!=='undefined'&&document.visibilityState==='visible',focused:typeof document!=='undefined'&&document.hasFocus(),threadId,selectedId:this.selected?.id||'',streamVisible:!!e&&e.getClientRects().length>0&&!!rect&&rect.bottom>0&&rect.top<window.innerHeight&&rect.right>0&&rect.left<window.innerWidth,atBottom:!!e&&e.scrollHeight-e.scrollTop-e.clientHeight<100});}
 private async markVisibleRead(){const t=this.selected,last=this.messages[this.messages.length-1],seq=this.selection;if(!t||!last||!this.mayRead(t.id))return;const key=this.uid+'|'+t.id;if(this.readCursors.get(key)===last.id||this.reading===key+'|'+last.id)return;this.reading=key+'|'+last.id;
 try{const opts=await this.options();if(this.destroyed||seq!==this.selection||!this.mayRead(t.id))return;await firstValueFrom(this.http.post(`/api/messaging/threads/${t.id}/read`,{lastMessageId:last.id},opts));if(this.destroyed||seq!==this.selection){void this.notifications.refresh();return;}this.readCursors.set(key,last.id);const item=this.threads.find(x=>x.id===t.id);if(item&&(!item.lastMessageId||this.messages.some(m=>m.id===item.lastMessageId))&&this.messages[this.messages.length-1]?.id===last.id){
 item.unread=false;
 item.unreadCount=0;
 this.changeDetector?.markForCheck();
}
void this.notifications.refresh();}catch{/* Keep unread badge when acknowledgement fails. */}finally{if(this.reading===key+'|'+last.id)this.reading='';}}
 older(){if(!this.deleting)void this.history(true);}
 onDraftEnter(event: Event): void {
  if (!(event instanceof KeyboardEvent)) return;
  if(event.shiftKey||event.isComposing||event.keyCode===229)return;
  event.preventDefault();
  if(!event.repeat)void this.send();
 }
 offerForm:{terms:any;start:string;end:string;amount:number|string|null;discount:number|string|null;caution:number|string|null;note:string;charges:Record<string,number|string|null>}|null=null;
 pendingOffers:{id:string;bookingOffer:any;text?:string}[]=[];
 editingOffer:{id:string;revision:number}|null=null;
 legacyOfferPrice=false;
 offerSent=false;
 
 gdOfferGuests:number|null=null;
 get gdNeedsGuests(){return ['boat','property'].includes(this.selected?.type);}
 gdMoney(value:unknown):number {
  if(value==null||value==='')return 0;
  const parts=/^([0-9]+)(?:[.,]([0-9]{1,2}))?$/.exec(String(value).trim());
  if(!parts)return NaN;
  const cents=Number(parts[1])*100+Number((parts[2]||'').padEnd(2,'0'));
  return Number.isSafeInteger(cents)&&cents<=100000000?cents/100:NaN;
 }
 get gdOfferProblem():string {
  const f=this.offerForm;
  if(!f)return '';
  const invalid=(name:string)=>name+this.frOffer(' — saisissez un montant de 0 à 1 000 000 € avec deux décimales maximum.',' — enter €0 to €1,000,000 with up to two decimals.');
  if(!Number.isFinite(this.gdMoney(f.amount)))return invalid(this.offerBaseLabel);
  for(const line of this.offerChargeLines)if(!Number.isFinite(this.gdMoney(f.charges[line.key])))return invalid(line.label);
  if(!Number.isFinite(this.gdMoney(f.caution)))return invalid(this.frOffer('Caution','Security deposit'));
  if(!Number.isFinite(this.gdMoney(f.discount)))return invalid(this.frOffer('Remise','Discount'));
  if(this.gdMoney(f.amount)<1)return this.frOffer('Indiquez un prix de location d’au moins 1 €.','Enter a rental price of at least €1.');
  if(this.offerSubtotalMinor>100000000)return this.frOffer('Le sous-total dépasse 1 000 000 €.','Subtotal exceeds €1,000,000.');
  if(this.offerRentalMinor<100)return this.frOffer('Après remise, le total doit atteindre 1 €.','The discounted total must be at least €1.');
  if(this.gdNeedsGuests&&(!Number.isInteger(this.gdOfferGuests)||Number(this.gdOfferGuests)<1||Number(this.gdOfferGuests)>1000))
    return this.frOffer('Indiquez un nombre entier de personnes entre 1 et 1 000.','Enter a whole number of guests from 1 to 1,000.');
  if(![f.start,f.end].every(s=>Number.isFinite(Date.parse(s))&&localDateTime(new Date(s).toISOString())===s))
    return this.frOffer('Vérifiez les dates et les horaires.','Check dates and times.');
  if(Date.parse(f.start)<=Date.now()||Date.parse(f.end)<=Date.parse(f.start))
    return this.frOffer('Choisissez un début à venir et une fin après le début.','Choose a future start and a later end.');
  const t=f.terms;
  if(!Number.isInteger(t.percent)||t.percent<0||t.percent>100)
    return this.frOffer('Indiquez un pourcentage entier entre 0 et 100.','Enter a whole percentage from 0 to 100.');
  if(t.enabled&&Object.values(t).includes('other')&&!t.other?.trim())
    return this.frOffer('Précisez le moyen de paiement.','Specify the payment method.');
  const v=this.gdSplitPreview;
  if(v&&(v.now<=this.offerFeeMinor||v.due<=0||v.now<50||(v.online>0&&v.online<50)))
    return this.frOffer('Prévoyez un acompte et un solde positifs, avec au moins 0,50 € par paiement en ligne.','Use a positive deposit and balance with at least €0.50 per online payment.');
  return f.note.length>2000?this.frOffer('Note limitée à 2 000 caractères.','Maximum 2,000 characters.'):'';
 }
 get gdSplitPreview(){
  const form=this.offerForm;
  if(!form?.terms.enabled||!this.offerSubtotalMinor||this.offerRentalMinor<=0)return null;
  const t=form.terms,net=this.offerRentalMinor,gross=this.offerSubtotalMinor;
  let sum=0,allocated=0,now=0,online=0;
  for(const key of ['rental','cleaning','extras','skipper','hostess','fuel']){
   sum+=Math.round(this.gdMoney(key==='rental'?form.amount:form.charges[key]||0)*100);
   const target=Math.round(sum/gross*net),amount=target-allocated;
   allocated=target;
   const first=key==='rental'?Math.round(amount*t.percent/100):t[key]==='now'?amount:0;
   now+=first;
   if(t[key]==='online')online+=amount-first;
  }
  return {now:now+this.offerFeeMinor,due:net-now,online};
 }
 get offerDiscountMinor(){return Math.round(this.gdMoney(this.offerForm?.discount||0)*100);}
 trackOfferCharge(_index:number,line:{key:string}):string{return line.key;}
 get offerChargeLines(){
  const standard=[{key:'cleaning',label:this.frOffer('Nettoyage','Cleaning')},{key:'extras',label:this.frOffer('Extras','Extras')}];
  if(this.selected?.type!=='boat')return standard;
  return [{key:'skipper',label:'Skipper'},{key:'fuel',label:this.frOffer('Essence','Fuel')},
   {key:'hostess',label:this.frOffer('Hôtesse','Hostess')},standard[0],
   {key:'extras',label:this.frOffer('Autre','Other')}];
 }
 get offerBaseLabel(){
  switch(this.selected?.type){
   case 'boat':return this.frOffer('Location du bateau','Boat rental');
   case 'property':return this.frOffer('Location du logement','Accommodation rental');
   case 'car':return this.frOffer('Location de la voiture','Car rental');
   case 'parking':return this.frOffer('Location du parking','Parking rental');
   default:return this.frOffer('Location','Rental');
  }
 }
 get offerSubtotalMinor(){
  return Math.round(this.gdMoney(this.offerForm?.amount||0)*100)+this.offerChargeLines.reduce(
   (total,line)=>total+Math.round(this.gdMoney(this.offerForm?.charges[line.key]||0)*100),0);
 }
 get offerRentalMinor(){return this.offerSubtotalMinor-this.offerDiscountMinor;}
 get offerFeeMinor(){return Math.round(this.offerRentalMinor*5/100);}
 get gdOfferLocked7e():boolean {
  const thread=this.selected;
  if(!thread)return true;
  const booking=thread.bookingContext;
  if(!booking&&(thread.kind==='reservation'||thread.linkedBookingId))return true;
  const summary=booking||thread.prebooking;
  if(!summary)return false;
  if(booking&&booking.status!=='pending')return true;
  if(['confirmed','completed','cancelled','rejected'].includes(summary.status))return true;
  return [summary.paymentStatus,summary.paymentDisplayStatus].some(v=>
   ['paid','deposit_paid','partially_paid','authorized'].includes(v));
 }
 get canOffer():boolean {
  const thread=this.selected;
  if(this.gdOfferLocked7e)return false;
  return !!thread&&thread.bookingContext?.paymentStatus!=='paid'&&thread.ownerId===this.uid&&!!thread.customerId&&thread.customerId!==this.uid&&
    thread.audience==='rental'&&['asset','reservation'].includes(thread.kind)&&
    (!thread.recipientId||thread.recipientId===this.uid);
 }
 startOffer(){
  if(!this.canOffer||this.sending||this.pendingOffers.length)return;
  this.pane='details';this.editingOffer=null;this.legacyOfferPrice=false;
  const details=this.selected.bookingContext||this.selected.prebooking||{};
  this.gdOfferGuests=details.guests??null;
  const amount=Number(details.rentalAmount??details.amount);
  this.offerForm={terms:{enabled:true,card:true,percent:30,rental:'online',cleaning:'now',extras:'now',fuel:'cash',skipper:'online',hostess:'online',other:''},start:localDateTime(details.startAt||''),end:localDateTime(details.endAt||''),
   amount:Number.isFinite(amount)&&amount>0?amount:null,discount:null,caution:null,note:'',charges:{}};
  this.offerSent=false;
  this.error='';
 }
 private recoverOfferBreakdown(text:string,subtotal:number):Record<string,number>|null{
  const labels:Record<string,string>={
   'location du bateau':'base','boat rental':'base','location du logement':'base','accommodation rental':'base',
   'location de la voiture':'base','car rental':'base','location du parking':'base','parking rental':'base',
   location:'base',rental:'base',skipper:'skipper',essence:'fuel',gazole:'fuel',fuel:'fuel',
   hotesse:'hostess',hostess:'hostess',nettoyage:'cleaning',cleaning:'cleaning',autre:'extras',other:'extras',extras:'extras'
  };
  const amounts:Record<string,number>={};
  // Legacy offer messages put the price lines after the heading and dates, before any free-text note.
  for(const row of text.split(/\r?\n/).slice(2,8)){
   const [label,display,...rest]=row.split(' · ');
   const key=labels[label.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()];
   if(!key||!display||rest.length)break;
   if(Object.hasOwn(amounts,key))return null;
   const amount=display.replace(/\s/g,'');
   const fr=/^(\d+),(\d{2})€$/.exec(amount);
   const en=/^€(\d+|\d{1,3}(?:,\d{3})+)\.(\d{2})$/.exec(amount);
   const value=fr||en;
   if(!value)return null;
   const minor=Number(value[1].replace(/,/g,''))*100+Number(value[2]);
   if(!Number.isSafeInteger(minor))return null;
   amounts[key]=minor;
  }
  return Object.hasOwn(amounts,'base')&&Object.values(amounts).reduce((sum,value)=>sum+value,0)===subtotal
   ?amounts:null;
 }
 startOfferEdit(message:{id:string;bookingOffer:any;text?:string}){
  if(!this.canOffer||this.sending||this.offerAction||this.pendingOffers.length!==1)return;
  const offer=message.bookingOffer;
  this.gdOfferGuests=offer.guests??this.selected?.bookingContext?.guests??this.selected?.prebooking?.guests??null;
  this.editingOffer={id:message.id,revision:offer.revision??0};
  const subtotal=offer.originalRentalMinor??offer.rentalMinor+(offer.discountMinor??0);
  const text=message.text??this.messages.find(row=>row.id===message.id)?.text??'';
  const breakdown=offer.breakdown??this.recoverOfferBreakdown(text,subtotal);
  this.legacyOfferPrice=!breakdown;
  const charges:Record<string,number|null>={};
  for(const line of this.offerChargeLines)charges[line.key]=breakdown?.[line.key]===undefined?null:breakdown[line.key]/100;
  this.offerForm={terms:{...{enabled:true,card:true,percent:30,rental:'online',cleaning:'now',extras:'now',fuel:'cash',skipper:'online',hostess:'online',other:''},...{enabled:false},...(offer.plan?.terms||{})},start:localDateTime(offer.startAt),end:localDateTime(offer.endAt),
   amount:(breakdown?.base??subtotal)/100,
   discount:offer.discountMinor?offer.discountMinor/100:null,caution:offer.cautionMinor/100,
   note:offer.note||'',charges};
  this.offerSent=false;
  this.error='';
 }
 async withdrawOffer(message:{id:string;bookingOffer:any}){
  if(!this.canOffer||this.sending||this.offerAction||!window.confirm(
   this.frOffer('Retirer cette offre ? Le locataire ne pourra plus l’accepter.','Withdraw this offer? The renter will no longer be able to accept it.')))return;
  if(await this.updateOffer(message.id,{action:'withdraw',revision:message.bookingOffer.revision??0})){
   if(this.editingOffer?.id===message.id){this.offerForm=null;this.editingOffer=null;}
   this.offerSent=false;
  }
 }
 private async updateOffer(id:string,payload:object):Promise<boolean>{
  const thread=this.selected,selection=this.selection;
  this.offerAction=id;this.error='';
  try{
   const result=await firstValueFrom(this.http.patch<{replacementId?:string}>(`/api/messaging/threads/${thread.id}/offers/${id}`,payload,await this.options()));
   if(this.selection!==selection||this.destroyed)return false;
   await this.history(false,true);
   if(result.replacementId)requestAnimationFrame(()=>{
    const stream=this.stream?.nativeElement;
    if(stream&&!this.destroyed&&this.selection===selection)stream.scrollTop=stream.scrollHeight;
   });
   void this.notifications.refresh();
   return this.selection===selection&&!this.destroyed;
  }catch(error){
   if(this.selection===selection&&!this.destroyed){this.error=this.offerError(error);await this.history(false,true);}
   return false;
  }finally{this.offerAction='';}
 }
 setOfferDay(field:'start'|'end',day:string){
  const offer=this.offerForm;
  if(!offer)return;
  const time=offer[field].slice(11,16)||(field==='start'?'09:00':'18:00');
  offer[field]=day+'T'+time;
  if(field==='start'&&offer.end.slice(0,10)<day)offer.end='';
 }
 setOfferTime(field:'start'|'end',time:string){
  const offer=this.offerForm;
  if(offer?.[field])offer[field]=offer[field].slice(0,10)+'T'+(time||'');
 }
 async sendOffer(){
  if(!this.canOffer||!this.offerForm||this.sending||this.offerAction||(!this.editingOffer&&this.pendingOffers.length))return;
  if(this.gdOfferProblem)return;
  const form=this.offerForm;
  const start=new Date(form.start),end=new Date(form.end),amount=this.gdMoney(form.amount);
  if(Number.isFinite(+start)&&+start<=Date.now()){
   this.error=this.frOffer("La date et l’heure de début doivent être dans le futur.","The booking must start in the future.");return;
  }
  if(!Number.isFinite(+start)||!Number.isFinite(+end)||end<=start||!Number.isFinite(amount)||amount<1||amount>1000000||this.offerDiscountMinor<0||this.offerRentalMinor<100||form.note.length>2000){
   this.error=this.frOffer('Renseignez une période valide et un montant positif.','Enter valid dates and a positive amount.');return;
  }
  if(this.offerChargeLines.some(line=>{
   const value=this.gdMoney(form.charges[line.key]??0);
   return !Number.isFinite(value)||value<0;
  })||!Number.isSafeInteger(this.offerSubtotalMinor)||this.offerSubtotalMinor>100000000){
   this.error=this.frOffer('Vérifiez les frais. Le sous-total ne peut pas dépasser 1 000 000 €.', 'Check the charges. The subtotal cannot exceed €1,000,000.');return;
  }
  const cautionMinor=form.caution==null||form.caution===''?undefined:Math.round(this.gdMoney(form.caution)*100);
  if(cautionMinor!==undefined&&(!Number.isSafeInteger(cautionMinor)||cautionMinor<0||cautionMinor>100000000)){
   this.error=this.frOffer('Saisissez une caution valide ou laissez le champ vide.','Enter a valid security deposit or leave the field blank.');return;
  }
  const fr=this.language.currentLanguage==='fr';
  const date=new Intl.DateTimeFormat(fr?'fr-FR':'en-GB',{dateStyle:'medium',timeStyle:'short'});
  const formatter=new Intl.NumberFormat(fr?'fr-FR':'en-GB',{style:'currency',currency:'EUR'});
  const breakdown=[this.offerBaseLabel+' · '+formatter.format(amount),
   ...this.offerChargeLines.filter(line=>this.selected?.type==='boat'||this.gdMoney(form.charges[line.key])>0)
    .map(line=>line.label+' · '+formatter.format(this.gdMoney(form.charges[line.key]??0))),
   ...(this.offerDiscountMinor?[this.frOffer('Remise','Discount')+' · '+formatter.format(-this.offerDiscountMinor/100)]:[])];
  const text=[this.frOffer('Offre de réservation','Booking offer'),
   this.frOffer('Du ','From ')+date.format(start)+this.frOffer(' au ',' to ')+date.format(end),
   ...(this.gdNeedsGuests?[this.frOffer('Personnes','Guests')+' · '+this.gdOfferGuests]:[]),
   ...breakdown,form.note.trim()].filter(Boolean).join('\n');
  if(form.terms.enabled&&(!Number.isInteger(form.terms.percent)||form.terms.percent<0||form.terms.percent>100||
    (Object.values(form.terms).includes('other')&&!form.terms.other.trim()))){
    this.error='Vérifiez le pourcentage et précisez tout autre moyen de paiement.';return;
  }
  const bookingOffer={...(this.gdNeedsGuests?{guests:this.gdOfferGuests}:{}),terms:form.terms,startAt:start.toISOString(),endAt:end.toISOString(),rentalMinor:this.offerSubtotalMinor,
   breakdown:{base:Math.round(amount*100),...Object.fromEntries(this.offerChargeLines.map(line=>
    [line.key,Math.round(this.gdMoney(form.charges[line.key]??0)*100)]))},
   ...(this.offerDiscountMinor?{discountMinor:this.offerDiscountMinor}:{}),
   ...(cautionMinor!==undefined?{cautionMinor}:{}),note:form.note.trim()};
  const edit=this.editingOffer;
  const saved=edit
   ?await this.updateOffer(edit.id,{action:'edit',revision:edit.revision,text,bookingOffer})
   :await this.sendMessage(text,undefined,false,bookingOffer);
  if(saved){this.offerForm=null;this.editingOffer=null;this.offerSent=true;}

 }
 offerAction='';
 handoverInputs:Record<string,string>={};
 handoverCodes:Record<string,string>={};
 offerFeedback:Record<string,string>={};
 async acceptBookingOffer(message:any){
  if(this.offerAction||this.selected?.customerId!==this.uid)return;
  this.offerAction=message.id;this.error='';
  try{
   const result=await firstValueFrom(this.http.post<{type:string;assetId:string;bookingId:string}>(
    `/api/messaging/threads/${this.selected.id}/offers/${message.id}/accept`,{revision:message.bookingOffer.revision??0},await this.options()));
   await this.router.navigate(['/',result.type,result.assetId,'my-bookings'],{queryParams:{bookingId:result.bookingId}});
  }catch(e:any){this.error=this.offerError(e);await this.history(false,true);}
  finally{this.offerAction='';}
 }
 offerHandoverDayAllowed(offer:any):boolean{return handoverDayAllowed(offer?.startAt,Date.now());}
 async offerHandover(message:any,action:'code'|'confirm'|'incident'){
  if(this.offerAction||!this.selected||(action==='confirm'&&!this.offerHandoverDayAllowed(message.bookingOffer)))return;
  this.offerAction=message.id;this.error='';
  try{
   const result=await firstValueFrom(this.http.post<{code?:string}>(
    `/api/messaging/threads/${this.selected.id}/offers/${message.id}/handover`,
    {action,...(action==='confirm'?{code:this.handoverInputs[message.id]}:{})},await this.options()));
   if(action==='code'&&result.code)this.handoverCodes[message.id]=result.code;
   if(action==='confirm'){
    delete this.handoverInputs[message.id];
    this.offerFeedback[message.id]=this.frOffer('Remise confirmée.','Handover confirmed.');
   }
   if(action==='incident')this.offerFeedback[message.id]=this.frOffer('Incident signalé.','Issue reported.');
  }catch(e:any){this.error=this.offerError(e);}
  finally{this.offerAction='';}
 }
 private offerError(e:any):string{
  switch(e?.error?.error){
   
   case 'booking_offer_already_active':return this.frOffer('Retirez les autres offres en attente avant de continuer.','Withdraw the other pending offers before continuing.');
   case 'booking_offer_changed':return this.frOffer('Cette offre a changé. Consultez la version actualisée.','This offer has changed. Check the updated version.');
   case 'booking_offer_locked':return this.frOffer('Cette offre a déjà été acceptée ou retirée.','This offer has already been accepted or withdrawn.');
   case 'booking_offer_withdrawn':return this.frOffer('Le propriétaire a retiré cette offre.','The owner withdrew this offer.');
   case 'booking_offer_live_limit':return this.frOffer('En essai Stripe live, le total avec frais est limité à 5 €. Saisissez au maximum 4,76 € pour la location.','In the Stripe live pilot, the total including fees is limited to €5. Enter a rental price of €4.76 or less.');
   case 'invalid_payment_schedule':return 'Prévoyez une part à la réservation et un solde sur place. Minimum par paiement en ligne de 0,50 €.';
   case 'booking_offer_guests_invalid':return this.frOffer('Vérifiez le nombre de personnes et la capacité du bien.','Check guest count and capacity.');
   case 'booking_offer_price_invalid':return this.frOffer('Vérifiez le prix et la remise. Le montant de la location après remise doit être d’au moins 1 €.', 'Check the price and discount. The discounted rental amount must be at least €1.');
   case 'booking_offer_dates_invalid':return this.frOffer('Choisissez une date de début future et une date de fin postérieure.','Choose a future start and an end after the start.');
   case 'booking_offer_forbidden':return this.frOffer('Cette conversation ne permet pas l’envoi d’une offre à ce destinataire.','Offers cannot be sent to this recipient in this conversation.');
   case 'booking_offer_not_enabled':return this.frOffer('Le parcours d’offre est indisponible sur cet environnement.','Booking offers are unavailable in this environment.');
   case 'booking_offer_unavailable':return this.frOffer('Cette offre a expiré ou les dates ne sont plus disponibles.','The offer expired or the dates are no longer available.');
   case 'booking_offer_existing_booking_locked':return this.frOffer('Cette réservation est déjà engagée. Continuez la conversation avec le propriétaire.','This booking is already in progress. Continue the conversation with the owner.');
   case 'booking_handover_code_invalid':return this.frOffer('Code de remise incorrect.','Incorrect handover code.');
   case 'booking_handover_rate_limited':return this.frOffer('Trop de tentatives. Réessayez dans 15 minutes.','Too many attempts. Try again in 15 minutes.');
   case 'booking_handover_unavailable':return this.frOffer('La remise est accessible à partir du début de la location, après confirmation du paiement et de la caution.','Handover opens at the start of the rental after payment and card registration are confirmed.');
   default:{
    const code=e?.error?.error;
    const reference=typeof code==='string'&&/^[a-z][a-z0-9_]{2,79}$/.test(code)?code:e?.status?'HTTP '+e.status:'';
    return this.frOffer('Impossible de terminer cette action. Réessayez.','This action could not be completed. Try again.')+(reference?' ('+reference+')':'');
   }
  }
 }
 dateChangeComment={proposalId:'',text:''};
 dateChangeResponding=false;
 dateProposals:{id:string;bookingId:string;startAt:string;endAt:string;canRespond:boolean}[]=[];
 async respondToDateProposal(action:'accept'|'decline',proposal:typeof this.dateProposals[number]){
  const thread=this.selected;
  if(this.dateChangeResponding||!thread||!proposal.canRespond||!this.dateProposals.includes(proposal))return;
  const bookingId=proposal.bookingId;
  const comment=this.dateChangeComment.proposalId===proposal.id?this.dateChangeComment.text.trim():'';
  const url='/api/me/bookings/'+[thread.type,thread.assetId,bookingId].map(encodeURIComponent).join('/')+'/date-change';
  this.dateChangeResponding=true;
  this.error='';
  try{
   await firstValueFrom(this.http.post(url,{action,proposalId:proposal.id,comment},await this.options()));
   if(this.dateChangeComment.proposalId===proposal.id)this.dateChangeComment={proposalId:'',text:''};
   await this.sync();
   void this.notifications.refresh();
  }catch(error:any){
   if(this.selected?.id!==thread.id)return;
   const code=error?.error?.error;
   if(code==='date_change_conflict')await this.sync();
   if(this.selected?.id!==thread.id)return;
   this.error=code==='asset_unavailable'
    ?this.frOffer('Ces dates ne sont plus disponibles.','These dates are no longer available.')
    :code==='date_change_too_long'
    ?this.frOffer('La période proposée dépasse la durée de la réservation.','The proposed period exceeds the booking duration.')
    :code==='date_change_conflict'
    ?this.frOffer('Cette proposition a déjà changé.','This proposal has already changed.')
    :this.frOffer('Impossible d’enregistrer votre réponse. Réessayez.','Could not save your response. Try again.');
  }finally{this.dateChangeResponding=false;}
 }
 frOffer(fr:string,en:string){return this.language.currentLanguage==='fr'?fr:en;}
 async send(){await this.sendMessage(this.draft.trim(),this.replyTarget?.id,true);}
 private async sendMessage(text:string,replyToId?:string,clearDraft=false,bookingOffer?:object):Promise<boolean>{
  if(this.deleting||this.contactLoading||this.sending||!this.selected||!text||text.length>4000)return false;
  const thread=this.selected,seq=this.selection,signature=JSON.stringify([text,replyToId,bookingOffer]);
  this.sending=true;this.gd6eSaving=true;this.error='';this.changeDetector?.markForCheck();
  try{
   if(this.pendingText!==signature||!this.pendingNonce){this.pendingNonce=crypto.randomUUID();this.pendingText=signature;}
   const result=await firstValueFrom(this.http.post<{bookingOffer?:object}>(`/api/messaging/threads/${thread.id}/messages`,
    {text,nonce:this.pendingNonce,...(replyToId?{replyToId}:{}),...(bookingOffer?{bookingOffer}:{})},await this.options()).pipe(timeout(30000)));
   if(this.destroyed||seq!==this.selection)return false;
   if(bookingOffer&&!result?.bookingOffer){
    this.error=this.frOffer('Le serveur n’a pas enregistré cette offre comme offre de réservation. Vérifiez la version du backend.','The server did not save this as a booking offer. Check the backend version.');
    return false;
   }
   if(clearDraft){this.draft='';if(this.draftInput)this.draftInput.nativeElement.style.height='auto';this.replyTarget=null;}
   this.pendingNonce='';this.pendingText='';
   this.gd6eSaving=false;this.changeDetector?.markForCheck();
   if(this.availabilitySending)this.availabilityMessage='';
   await Promise.all([this.history(),this.reload()]);
   if(this.destroyed||seq!==this.selection)return false;
   void this.notifications.refresh();
   return !this.destroyed&&seq===this.selection;
  }catch(e:any){if(this.destroyed||seq!==this.selection)return false;
   this.error=e?.name==='TimeoutError'?this.frOffer('Envoi non confirmé. Vérifiez la conversation avant de réessayer.','Delivery unconfirmed. Check the conversation before retrying.'):bookingOffer?this.offerError(e):e.error?.error==='invalid_reply'?this.replyLabel(2):this.t(e.status===429?25:18);return false;}
  finally{this.sending=false;this.gd6eSaving=false;if(!this.destroyed)this.changeDetector?.markForCheck();}
 }
 private async sync(ids:Set<string>|null=null){
  if(this.deleting||this.destroyed||this.availabilityRequest)return;
  const selection=this.selection,previous=this.selected?.lastMessageId;
  if(ids===null)this.lastReconcile=Date.now();
  await this.reload(ids!==null);
  if(this.destroyed||selection!==this.selection||!this.selected)return;
  if(ids===null||ids.has(this.selected.id)||previous!==this.selected.lastMessageId)
   await this.history(false,true);
 }

}
