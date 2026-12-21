import {portfolioCover} from '../../services/management-entry.service';
import {ChangeDetectorRef as GdCashChangeDetector} from '@angular/core';
import {bookingReference,matchesBookingReference} from '../../services/booking-reference';
import {OWNER_CUSTOMERS_TEXT} from '../../services/owner-customers-text';
import {PAYMENT_CONFIRMATION_TEXT} from '../../services/payment-confirmation-text';
import {inject,ChangeDetectorRef as GdDepositRef} from '@angular/core';
import {UiTextService} from '../../services/ui-text.service';
import {OWNER_OFFER_TEXT} from '../../services/owner-offer-text';
import {LanguageService} from '../../services/language.service';
import {SiteContentService} from '../site-content-service/site-content.service';
import { ActivatedRoute, Router } from '@angular/router';
import { Component, Input, OnInit, OnDestroy, ViewChild, ElementRef } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ReservationAuthService } from '../../services/reservation-auth.service';
import { StripeConnectPaymentService } from '../../services/stripe-connect-payment.service';
import { ResourceContextService } from '../../services/resource-context.service';

type PaymentKind='booking_deposit'|'balance'|'security_deposit'|'security_payment';

@Component({selector:'app-my-bookings',standalone:false,templateUrl:'./my-bookings.component.html',styleUrls:['./my-bookings.component.scss']})
export class MyBookingsComponent implements OnInit,OnDestroy {
  private readonly failedCovers=new Set<string>();
  bookingCover(b:any):string {
    const raw=b.assetCover || (b===this.selected && this.bookings.find(item=>
      item.assetType===b.assetType && item.assetId===b.assetId && item.assetCover)?.assetCover);
    if(!raw)return '';
    const url=portfolioCover({coverImage:raw});
    return this.failedCovers.has(url)?'':url;
  }
  hideBookingCover(url:string){this.failedCovers.add(url);}

 private readonly uiText=inject(UiTextService);
 private readonly router=inject(Router);
  @Input() admin=false;
  bookings:any[]=[];loading=true;error='';busy='';selected:any=null;
  createOpen=false;checkout:any=null;paymentMessage='';editing=false;editForm:any={};
  warrantyAccepted=false;
  private pendingPayment:{bookingId:string;kind:PaymentKind;chargeId?:string}|null=null;
  private timer:any;private mountedElement:any;
  @ViewChild('paymentHost') set paymentHost(ref:ElementRef<HTMLElement>|undefined){
    if(ref&&this.checkout&&this.mountedElement!==this.checkout.paymentElement){
      try{this.checkout.paymentElement.mount(ref.nativeElement);this.mountedElement=this.checkout.paymentElement;ref.nativeElement.scrollIntoView({behavior:'smooth',block:'center'});}
      catch(e:any){this.error=this.explain(e);}
    }
  }
  constructor(private http:HttpClient,private auth:ReservationAuthService,private stripePayments:StripeConnectPaymentService,public ctx:ResourceContextService,private route:ActivatedRoute,private language:LanguageService,private texts:SiteContentService){}
  offerCopy:any;
  bookingReferenceSearch='';
  shortBookingReference(id:unknown):string{return bookingReference(id)||'—';}
  get referenceMatches(){return this.bookings.filter(b=>matchesBookingReference(b.id||b.bookingId,this.bookingReferenceSearch));}
  compactLabel(fr:string,en:string,full:string){const lang=this.language.currentLanguage;return lang==='fr'?fr:lang==='en'?en:full;}
  offer(key:string){const lang=this.language?.currentLanguage||'fr';return this.texts?.tFromContent(this.offerCopy,'ui.ownerOffer.'+key,lang,OWNER_OFFER_TEXT[lang]?.[key]||OWNER_OFFER_TEXT.en[key])||OWNER_OFFER_TEXT[lang]?.[key]||OWNER_OFFER_TEXT.en[key];}
  openingDetail=false;
  async ngOnInit(){void this.texts?.getContent().then(c=>this.offerCopy=c).catch(()=>{});this.route.queryParamMap.subscribe(params=>{this.createOpen=this.admin&&params.get('create')==='1';});
    const id=this.route.snapshot.queryParamMap.get('bookingId');
    if(!id||!/^[-a-zA-Z0-9_]+$/.test(id)){await this.refresh();return;}
    this.openingDetail=true;
    await this.open({id,assetType:this.ctx.resourceType,assetId:this.ctx.resourceId});
    if(this.gdStopped)return;
    if(!this.selected){
      // The list endpoint can associate a legacy guest booking with this user.
      await this.refresh();
      const row=this.bookings.find(b=>b.id===id);
      if(row)await this.open(row);
    }
    this.openingDetail=false;
    this.loading=false;
    if(this.gdStopped)return;
    this.gdDepositRef.markForCheck();
    const booking=this.selected;
    if(booking){
    const params=this.route.snapshot.queryParamMap;
    if(params.get('balanceCheckout')==='returned'&&!this.balanceDone(booking)){
      this.paymentMessage='Vérification du solde auprès de Stripe. Ne payez pas une seconde fois.';
      this.pendingPayment={bookingId:booking.id,kind:'balance'};
      let attempts=0;
      clearInterval(this.timer);
      this.timer=setInterval(()=>{
        if(this.gdStopped||!this.pendingPayment||this.selected?.id!==booking.id||++attempts>10){
          clearInterval(this.timer);return;
        }
        void this.gdRestorePayments(this.selected,true);
      },2500);
    }
    if(params.get('balanceCheckout')==='canceled'&&!this.balanceDone(booking)){
      this.paymentMessage='Retour de Stripe. Vérifiez le solde avant de reprendre le paiement.';
    }
    const feeAttempt=params.get('feeAttempt');
    if(!this.admin&&params.get('feeCheckout')==='canceled'&&feeAttempt&&!this.depositDone(booking)){
      try{
        await firstValueFrom(this.http.post('/api/payments/checkout',
          {bookingId:booking.id,kind:'booking_deposit',cancelHostedFee:feeAttempt},{headers:await this.auth.headers()}));
        await this.refresh();
      }catch(e:any){this.error=this.explain(e);}
    }
    if(this.route.snapshot.queryParamMap.get('feeCheckout')==='returned'&&!this.depositDone(booking)){
      this.pendingPayment={bookingId:booking.id,kind:'booking_deposit'};
      this.paymentMessage=this.paymentText('pending');
      let attempts=0;
      await this.refresh();
      if(this.pendingPayment)this.timer=setInterval(()=>{void this.refresh();if(++attempts>=12)clearInterval(this.timer);},5000);
    }
  }}
  private checkingHostedPayment=false;

  private readonly gdDepositRef=inject(GdDepositRef);
  private gdStopped=false;
  private gdPoll?:ReturnType<typeof setTimeout>;
  private gdSequence=0;
  gdDepositNotice='';
  gdChecking=false;
  gdBlockedId='';
  paymentApproved(b:any):boolean{
    if(b?.workflow?.adminApproved===true)return true;
    return b?.workflow?.version!==25 && b?.workflow?.adminApproved==null &&
      (b?.status==='confirmed'||b?.status==='completed');
  }
  awaitingOwner(b:any):boolean{
    return b?.status==='pending'&&!this.paymentApproved(b)&&!this.paymentBlocked(b)&&!b.externalBooking&&!b.airbnb;
  }
  approvalText(){
    return this.reviewLabel('En attente de l’accord du propriétaire','Awaiting owner approval');
  }
  gdCanSync(b:any){
    return !!b&&this.paymentApproved(b)&&(!this.admin||b.managementPermissions?.financial!==false)&&
      ['pending','confirmed'].includes(b.status)&&!this.paymentBlocked(b)&&!this.depositDone(b)&&
      Number(b.bookingDeposit)>0&&!b.externalBooking&&!b.airbnb&&!b.clickAndBoat&&
      (b.platformBookingFee||(!b.platformRental&&b.paymentMode!=='cash'));
  }
  async gdSyncDeposit(manual=false,retries=0){
    const b=this.selected;
    if(this.gdStopped||this.gdChecking||this.editing||!this.gdCanSync(b))return;
    clearTimeout(this.gdPoll);
    const seq=++this.gdSequence;
    const active=()=>!this.gdStopped&&this.gdSequence===seq&&this.selected?.id===b.id&&!this.editing;
    this.gdChecking=true;this.gdDepositNotice='';
    this.gdDepositRef.markForCheck();
    try{
      const headers=await this.auth.headers();
      const result=await firstValueFrom(this.http.post<{state:string;notificationRetry?:boolean}>('/api/payments/reconcile-deposit',
        {type:b.assetType,assetId:b.assetId,bookingId:b.id},{headers}));
      if(!active()||this.depositDone(this.selected))return;
      if(result.state==='confirmed'){
        this.gdBlockedId=b.id;
        const fresh=await firstValueFrom(this.http.get<any>(this.url(b),{headers}));
        if(!active())return;
        if(!this.depositDone(fresh))throw Error('deposit_reload_required');
        this.selected=fresh;
        this.bookings=this.bookings.map(item=>item.id===b.id?{...item,...fresh}:item);
        if(this.checkout?.bookingId===b.id&&this.checkout?.kind==='booking_deposit')this.closePayment();
        this.updatePaymentMessage();
        this.gdDepositNotice=result.notificationRetry?this.reviewLabel('Paiement validé. Actualisez pour réessayer la notification.','Paid. Refresh to retry notification.'):
          this.paymentMessage?'':this.reviewLabel('Paiement à la réservation confirmé par Stripe.','Booking payment confirmed by Stripe.');
      }else{
        this.gdBlockedId=result.state==='processing'?b.id:'';
        if(manual||result.state==='processing')this.gdDepositNotice=result.state==='missing'
          ?this.reviewLabel('Aucun paiement Stripe lié à cette réservation. Si vous avez payé, contactez GoDirect avant de réessayer.','No linked Stripe payment. If you paid, contact GoDirect before retrying.')
          :this.reviewLabel('Paiement non confirmé par Stripe. Si vous avez payé, ne payez pas à nouveau.','Stripe has not confirmed payment. If you paid, do not pay again.');
        if(retries>0&&result.state!=='missing')this.gdPoll=setTimeout(()=>{
          if(active()&&!document.hidden)void this.gdSyncDeposit(false,retries-1);
        },6000);
      }
    }catch(e:any){
      if(active()&&!this.depositDone(this.selected)){
        if(e?.status===409)this.gdBlockedId=b.id;
        this.gdDepositNotice=this.reviewLabel('Vérification Stripe impossible. Si le paiement a été effectué, ne le relancez pas. Contactez GoDirect avec la référence de réservation.','Stripe check unavailable. If paid, do not retry payment. Contact GoDirect with your booking reference.');
      }
    }finally{
      if(seq===this.gdSequence&&!this.gdStopped){this.gdChecking=false;this.gdDepositRef.markForCheck();}
    }
  }
  private gdOtherBusy=false;
  private gdVerified=new Set<string>();
  private async gdRestorePayments(b:any,manual=false){
    if(!b||!this.paymentApproved(b)||this.gdOtherBusy||this.gdStopped||this.editing||this.paymentBlocked(b)||b.externalBooking||b.airbnb||b.clickAndBoat||
      !['pending','confirmed','completed'].includes(b.status)||this.admin&&b.managementPermissions?.financial===false)return;
    const seq=this.gdSequence;
    const active=()=>!this.gdStopped&&this.gdSequence===seq&&this.selected?.id===b.id&&!this.editing;
    this.gdOtherBusy=true;
    try{
      const headers=await this.auth.headers();
      for(const kind of ['booking_deposit','security_deposit','balance'] as const){
        if(!active())return;
        const field=kind==='booking_deposit'?'depositPaid':kind==='balance'?'balancePaid':'warrantyProvided';
        const proof=b.workflow?.[field+'Proof'];
        const paid=b.workflow?.[field]===true;
        if(paid){
          if(proof?.source!=='stripe_retrieve'||!proof.intentId||b.paymentMessages?.[proof.intentId]||this.gdVerified.has(proof.intentId))continue;
        }else if(kind==='booking_deposit'||(kind==='security_deposit'?(!manual&&!b.warrantyConsent?.intentId||this.warrantyDone(b)||b.status==='completed'):
            (this.balanceDone(b)||b.platformRental||b.paymentMode==='cash'&&(!b.cashSettlement?.receivedAt||b.cashSettlement.rentReturnedAt)||!manual&&!b.cashSettlement?.receivedAt&&this.pendingPayment?.kind!=='balance'&&!b.workflow?.depositPaid)))continue;
        try{
          const result=await firstValueFrom(this.http.post<{state:string;notificationRetry?:boolean}>('/api/payments/reconcile-deposit',
            {type:b.assetType,assetId:b.assetId,bookingId:b.id,kind,
             ...(kind==='balance'&&this.route.snapshot.queryParamMap.get('balanceCheckout')==='canceled'&&
               this.route.snapshot.queryParamMap.get('bookingId')===b.id&&this.route.snapshot.queryParamMap.get('balanceAttempt')
               ?{cancelBalance:this.route.snapshot.queryParamMap.get('balanceAttempt')}:{})},{headers}));
          if(!active())return;
          if(result.state!=='confirmed')continue;
          if(result.notificationRetry)this.gdDepositNotice=this.reviewLabel('Notification à réessayer avec Actualiser.','Refresh to retry the notification.');
          else if(paid)this.gdVerified.add(proof.intentId);
          if(!paid){
            const fresh=await firstValueFrom(this.http.get<any>(this.url(b),{headers}));
            if(!active())return;
            if(fresh.workflow?.[field]!==true)continue;
            this.selected=fresh;
            this.bookings=this.bookings.map(item=>item.id===b.id?{...item,...fresh}:item);
            this.updatePaymentMessage();
            if(!this.pendingPayment){this.gdDepositNotice='';this.paymentMessage=this.paymentText(kind==='balance'?'balance':'warranty');}
          }
        }catch{
          if(active()&&(manual||paid||this.pendingPayment?.kind===kind))
            this.gdDepositNotice=this.reviewLabel('Vérification incomplète. Actualisez sans payer à nouveau.','Check incomplete. Refresh without paying again.');
        }
      }
    }finally{this.gdOtherBusy=false;if(!this.gdStopped)this.gdDepositRef.markForCheck();}
  }
  async gdReload(){
    await this.refresh();
    await this.gdSyncDeposit(true);await this.gdRestorePayments(this.selected,true);
  }
  async refresh(){
    if(this.checkingHostedPayment)return;
    this.loading=true;
    try{
      const pending=this.pendingPayment;
      if(!this.admin&&pending?.kind==='booking_deposit'&&this.route.snapshot.queryParamMap.get('feeCheckout')==='returned'){
        this.checkingHostedPayment=true;
        try{
          await firstValueFrom(this.http.post('/api/payments/checkout',
            {bookingId:pending.bookingId,kind:pending.kind,reconcileHostedFee:true},{headers:await this.auth.headers()}));
        }catch{/* Still check whether the webhook updated the booking. */}
        finally{this.checkingHostedPayment=false;}
      }
      const url=this.admin?'/api/manage/bookings':'/api/me/bookings';
      const rows=await firstValueFrom(this.http.get<any[]>(url,{headers:await this.auth.headers()}));
      this.bookings=rows.filter(b=>b.assetType===this.ctx.resourceType&&b.assetId===this.ctx.resourceId);
      this.updatePaymentMessage();
      if(this.selected&&!this.editing){const latest=this.bookings.find(b=>b.id===this.selected.id);if(latest){const {renterReviews,renterRating,renterReviewsUnavailable,ownerHandoverAccess,offerPayout}=this.selected;this.selected={...latest,renterReviews,renterRating,renterReviewsUnavailable,ownerHandoverAccess,offerPayout:latest.acceptedOffer?.state==='transferred'&&this.selected.acceptedOffer?.state!=='transferred'?undefined:offerPayout};}}
      const selected=this.selected;
      const finance=!!(this.admin&&selected?.plan&&selected?.acceptedOffer);
      if(!this.editing&&(finance||(selected?.acceptedOffer?.paidIntentId&&!selected.offerPayout&&!Number.isSafeInteger(selected.acceptedOffer.stripeFeeMinor)))){
        try{
          const detail=await firstValueFrom(this.http.get<any>(this.url(selected),{headers:await this.auth.headers()}));
          if(finance&&this.selected===selected&&detail.ownerHandoverAccess)this.selected={...selected,...detail};
          if(this.selected===selected&&detail.offerPayout)this.selected={...selected,offerPayout:detail.offerPayout};
        }catch{/* The booking remains available when the fee cannot be loaded. */}
      }
    }catch(e:any){this.error=this.explain(e);}finally{this.loading=false;if(!this.gdStopped)this.gdDepositRef.markForCheck();}
  }
  private paymentText(key:string){return PAYMENT_CONFIRMATION_TEXT[this.language?.currentLanguage||'fr']?.[key]||PAYMENT_CONFIRMATION_TEXT.en[key];}
  warrantyText(key:string){return OWNER_CUSTOMERS_TEXT[this.language?.currentLanguage||'fr']?.[key]||OWNER_CUSTOMERS_TEXT.en[key];}
  gdRequestError='';
  gdCanAsk(b:any){
    return this.admin&&b.ownerHandoverAccess===true&&b.managementPermissions?.financial!==false&&
      b.platformBookingFee&&!b.financialReviewRequired&&!this.paymentBlocked(b)&&
      ['confirmed','completed'].includes(b.status)&&!b.acceptedOffer?.incident;
  }
  gdBalanceHint(b:any):string{
    if(this.paymentBlocked(b)||b.financialReviewRequired||b.acceptedOffer?.incident||b.gdPayoutHold)
      return 'Paiement suspendu pendant le traitement de la réservation.';
    if(!this.paymentApproved(b))return 'En attente de l’accord du propriétaire.';
    if(!b.workflow?.depositPaid)return 'Le paiement à la réservation doit d’abord être validé.';
    if(!this.warrantyDone(b))return 'Le locataire doit enregistrer sa carte de caution dans Mes réservations.';
    if(!['confirmed','completed'].includes(b.status))return 'En attente de confirmation de la réservation.';
    if(!b.acceptedOffer?.handoverAt && !(b.stripeMode==='test'&&b.acceptedOffer?.state==='paid'&&b.status==='confirmed'))
      return 'Paiement disponible après la validation de la remise par le propriétaire.';
    if(this.pendingPayment?.bookingId===b.id&&this.pendingPayment?.kind==='balance')
      return 'Confirmation Stripe en cours. Ne payez pas une seconde fois.';
    if(!b.plan?.online||b.plan.online!==Math.round(Number(b.balanceAmount)*100)||b.workflow.balancePaidProof||
       b.paymentStatus==='paid'||!b.platformBookingFee||b.paymentMode!=='online'||b.platformRental||b.externalBooking||b.clickAndBoat||b.airbnb)
      return 'Solde indisponible. Actualisez la réservation.';
    if(this.admin&&(!b.ownerHandoverAccess||b.managementPermissions?.financial===false||!b.customerId||
       ['guest','external',b.ownerId].includes(b.customerId)))return 'Encaissement réservé au propriétaire de cette réservation.';
    return '';
  }
  gdCanCollect(b:any){
    return this.gdCanAsk(b)&&!b.platformRental&&b.paymentMode==='online'&&Number(b.balanceAmount)>0&&
      !this.balanceDone(b)&&b.paymentStatus!=='paid'&&(!b.acceptedOffer||!!(b.plan&&!this.gdBalanceHint(b)));
  }
  gdDamageHint(b:any){
    if(!this.gdCanAsk(b))return 'La demande nécessite une réservation confirmée, sans blocage en cours.';
    if(!this.warrantyDone(b)||!this.warrantyConsentDone(b)||b.workflow?.warrantyProvidedProof?.kind!=='security_deposit')
      return 'La carte de caution et le consentement du locataire doivent être enregistrés.';
    if(b.gdCautionTest!==true&&!(Date.parse(b.startAt)<=Date.now()))return 'Disponible à partir du début de la location. Actualisez la réservation à ce moment-là.';
    return '';
  }
  async gdAsk(b:any,kind:'balance'|'damage',value='',reason='',acknowledged=false){
    if(this.busy||this.selected!==b||!this.gdCanAsk(b))return;
    this.gdRequestError='';
    const amount=Number(kind==='balance'?b.balanceAmount:value),amountMinor=Math.round(amount*100);
    if(kind==='balance'&&!this.gdCanCollect(b))return;
    if(kind==='damage'&&(this.gdDamageHint(b)||!Number.isSafeInteger(amountMinor)||amountMinor<1||
      Math.abs(amount*100-amountMinor)>0.000001||amount>Number(b.securityDeposit)||reason.trim().length<10||!acknowledged)){
      this.gdRequestError='Vérifiez le montant, le motif (10 caractères minimum) et la confirmation.';return;
    }
    this.busy=b.id;
    try{
      const path='/api/owner/bookings/'+[b.assetType,b.assetId,b.id].map(encodeURIComponent).join('/')+'/settlement-request';
      await firstValueFrom(this.http.post(path,{kind,amountMinor,...(kind==='damage'?{reason,acknowledged}:{})},{headers:await this.auth.headers()}));
      if(this.selected?.id===b.id){
        if(kind==='balance')this.selected.gdBalanceRequestedAt=Date.now();
        else this.selected.gdDamageRequest={amountMinor,reason};
      }
      await this.refresh();
    }catch{this.gdRequestError='Envoi non confirmé. Actualisez et vérifiez les paiements, le plafond disponible et les demandes déjà envoyées.';}
    finally{this.busy='';this.gdDepositRef.markForCheck();}
  }
  warrantyCharges(b:any):any[]{return Object.values(b?.warrantyCharges||{});}
  warrantyConsentDone(b:any){return b?.warrantyConsent?.version===(b?.platformBookingFee?'gd-platform-warranty-v1':'gd-warranty-v1')&&b.warrantyConsent.intentId===b.workflow?.warrantyProvidedProof?.intentId&&b.warrantyConsent.limitMinor===Math.round(Number(b.securityDeposit)*100)&&b.warrantyConsent.currency===String(b.currency).toLowerCase();}
  async saveWarrantyConsent(b:any,intentId:string){if(!this.warrantyAccepted)throw Error(this.warrantyText('authorize'));await firstValueFrom(this.http.post(this.url(b)+'/warranty-consent',{accepted:true,version:b.platformBookingFee?'gd-platform-warranty-v1':'gd-warranty-v1',intentId,limitMinor:Math.round(Number(b.securityDeposit)*100),currency:String(b.currency).toLowerCase()},{headers:await this.auth.headers()}));}
  async authorizeWarranty(){if(this.busy||!this.selected||!this.paymentApproved(this.selected)||this.paymentBlocked(this.selected))return;this.busy='consent';this.error='';try{await this.saveWarrantyConsent(this.selected,this.selected.workflow.warrantyProvidedProof.intentId);this.paymentMessage=this.warrantyText('authorized');this.warrantyAccepted=false;await this.refresh();}catch(e:any){this.error=this.explain(e);}finally{this.busy='';}}
  async validateWarrantyCharge(b:any,c:any){if(this.busy||!this.paymentApproved(b)||this.paymentBlocked(b))return;this.busy='warranty';this.error='';try{const checkout=await firstValueFrom(this.http.get<any>(this.url(b)+'/warranty-charges/'+encodeURIComponent(c.id)+'/payment',{headers:await this.auth.headers()}));const stripe=await this.stripePayments.stripeForConnectedAccount(checkout.connectedAccountId);const result=await stripe.confirmCardPayment(checkout.clientSecret);if(result.error)throw Error(result.error.message);this.pendingPayment={bookingId:b.id,kind:'security_payment',chargeId:c.id};this.paymentMessage=this.paymentText('pending');await this.refresh();let attempts=0;clearInterval(this.timer);if(this.pendingPayment)this.timer=setInterval(()=>{void this.refresh();if(++attempts>=12)clearInterval(this.timer);},5000);}catch(e:any){this.error=this.explain(e);}finally{this.busy='';}}
  private gdWaiting(kind:PaymentKind){
    return kind==='security_deposit'?this.reviewLabel('Enregistrement de la carte de caution en cours de vérification. Aucun débit demandé.','Checking the guarantee card. No charge requested.'):
      kind==='balance'?this.reviewLabel('Vérification du solde en cours. Ne payez pas à nouveau.','Checking the balance. Do not pay again.'):this.paymentText('pending');
  }
  private updatePaymentMessage(){
    const pending=this.pendingPayment;if(!pending)return;const booking=this.bookings.find(b=>b.id===pending.bookingId)??(this.selected?.id===pending.bookingId?this.selected:null);if(!booking)return;
    if(pending.kind==='security_payment'){if(booking.warrantyCharges?.[pending.chargeId||'']?.status==='succeeded'){this.paymentMessage=this.warrantyText('warrantyPaid');this.pendingPayment=null;clearInterval(this.timer);}return;}
    const field=pending.kind==='booking_deposit'?'depositPaid':pending.kind==='balance'?'balancePaid':'warrantyProvided';
    if(booking.workflow?.[field]===true||this.selected?.id===pending.bookingId&&this.selected.workflow?.[field]===true){this.paymentMessage=pending.kind==='booking_deposit'&&booking.acceptedOffer&&!booking.plan?this.reviewLabel('Paiement intégral confirmé.','Full payment confirmed.'):this.paymentText(pending.kind==='security_deposit'?'warranty':pending.kind==='balance'?'balance':'deposit');this.pendingPayment=null;clearInterval(this.timer);}
  }
  reviewKey='';reviewScore:number|null=null;reviewComment='';reviewNotice='';reviewSaving=false;
  readonly reviewScores=[1,2,3,4,5];
  private readonly ownerEuros=new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR'});
  ownerAmount(cents:number|null|undefined){
    return cents==null?'—':this.ownerEuros.format(cents/100);
  }
  ownerPaymentState(state:string){
    const labels:Record<string,[string,string]>={
      sent:['Versé sur votre compte Stripe','Transferred to your Stripe account'],
      direct:['Paiement direct sur votre compte Stripe','Paid directly to your Stripe account'],
      pending:['Encaissé par GoDirect · versement en attente','Collected by GoDirect · transfer pending'],
      hold:['Versement suspendu','Transfer on hold'],
      unpaid:['En attente du paiement','Awaiting payment'],
      fee:['Paiement reçu · frais Stripe en attente','Paid · Stripe fee pending']
    };
    return labels[state]?this.reviewLabel(...labels[state]):this.reviewLabel('À vérifier','Needs review');
  }
  reviewLabel(fr:string,en:string){return this.language.currentLanguage==='fr'?fr:en;}
  canWriteReview(b:any){return b?.reviewEligible===true&&!b.reviewSubmitted&&b.managementPermissions?.financial!==false;}
  startReview(b:any){if(!this.canWriteReview(b)||this.reviewSaving)return;this.reviewKey=b.id;this.reviewScore=null;this.reviewComment='';this.reviewNotice='';}
  async saveReview(b:any){
    if(this.reviewSaving||!this.canWriteReview(b)||this.reviewScore===null||!this.reviewScores.includes(this.reviewScore))return;
    this.reviewSaving=true;this.reviewNotice='';
    try{
      const path=[b.assetType,b.assetId,b.id].map(encodeURIComponent).join('/');
      const result=await firstValueFrom(this.http.put<any>('/api/stay-reviews/'+path,{role:this.admin?'owner':'client',rating:this.reviewScore,comments:this.reviewComment},{headers:await this.auth.headers()}));
      this.reviewNotice=this.reviewLabel('Avis enregistré.','Review saved.');this.markReviewed(b,result.receivedReview);
    }catch(e:any){
      if(e?.error?.error==='review_already_exists')this.markReviewed(b);
      else this.reviewNotice=this.reviewLabel('Impossible d’enregistrer l’avis. Actualisez la réservation et réessayez.','Could not save the review. Refresh the booking and try again.');
    }finally{this.reviewSaving=false;}
  }
  private markReviewed(b:any,receivedReview:any=null){
    for(const row of [...this.bookings,b,this.selected])if(row?.id===b.id&&row.assetType===b.assetType&&row.assetId===b.assetId){
      Object.assign(row,{reviewSubmitted:true,reviewLocked:false,receivedReview});
    }
    this.reviewKey='';
  }
  get upcoming(){return this.referenceMatches.filter(b=>Date.parse(b.endAt||b.outingDate||'')>=Date.now());}
  hasEnded(b:any){return Date.parse(b.endAt||b.outingDate||'')<Date.now();}
  get past(){return this.referenceMatches.filter(b=>this.hasEnded(b));}
  get bookingKind():'boat'|'pool'|'property'|'parking'{return this.ctx.resourceType as any;}
  cancellationLocked(b:any){return ['refund_pending','refund_failed','review_required'].includes(b?.cancellation?.status);}
  paymentBlocked(b:any){return !!b?.cashCancellationAt||b?.cancellationRequestStatus==='pending'||b?.cancellationRequestStatus==='approved'||this.cancellationLocked(b);}
  canWithdrawCancellation(b:any){return !this.admin&&this.active(b)&&b.cancellationRequestStatus==='pending'&&!b.cashReturns?.rent&&!b.cashReturns?.warranty?.forCancellation&&!b.cashSettlement?.rentReturnedAt&&!this.cancellationLocked(b);}
  reservationStatus(b:any){
    if(!this.admin&&this.awaitingOwner(b))return this.approvalText();
    if(!this.admin&&b.status==='pending'&&this.paymentApproved(b)&&!this.paymentBlocked(b)&&b.workflow?.origin==='customer')
      return this.reviewLabel('Acceptée par le propriétaire · À finaliser','Owner approved · Action required');
    if(b.status==='cancelled')return 'Annulée';const state=b.cancellation?.status;return state==='refund_pending'?'Remboursement en cours':state==='refund_failed'?'Remboursement à reprendre':state==='review_required'?'Vérification financière requise':b.cancellationRequestStatus==='pending'?'Annulation demandée':b.status==='pending'&&b.acceptedOffer?.state==='paid'&&b.workflow?.waitingFor==='warranty'?this.reviewLabel('Payée · carte pour la caution à enregistrer','Paid · add card for the security deposit'):this.statusLabel(b.status);}
  refundLabel(state:string){return ({deposit_retained:'Acompte conservé',refunded:'Remboursé intégralement',no_charge:'Aucun débit à rembourser',refund_pending:'Remboursement en attente',refund_failed:'Remboursement échoué',processing:'Paiement en traitement'} as any)[state]||state;}
  refundKind(kind:string){return ({booking_deposit:'Acompte',balance:'Solde',security_payment:'Caution payée',security_deposit:'Garantie par carte'} as any)[kind]||kind;}
  active(b:any){return !!b&&!['cancelled','rejected','completed'].includes(b.status);}
  cashReceived:number|null=null;
  cashWarrantyReceived=false;
  gdDeskBooking(b:any){
    return this.admin && b?.ownerHandoverAccess===true && b.managementPermissions?.financial!==false &&
      b.paymentMode==='cash' && !b.clickAndBoat && !b.platformBookingFee && !b.acceptedOffer && !b.plan &&
      !b.platformRental && !b.airbnb && !b.externalBooking && !b.financialReviewRequired &&
      !this.paymentBlocked(b) && Number(b.bookingDeposit)===0 && ['confirmed','completed'].includes(b.status);
  }
  gdDeskReady(b:any){
    const cash=this.gdDeskBooking(b)&&!!b.cashSettlement?.receivedAt&&!b.cashSettlement.rentReturnedAt;
    const online=this.gdCanCollect(b)&&!b.clickAndBoat&&!b.airbnb&&!b.externalBooking&&!b.cashSettlement&&
      this.depositDone(b)&&this.warrantyDone(b)&&!b.workflow?.balancePaidProof&&
      (b.plan?!this.gdBalanceHint(b)&&b.plan.online===Math.round(b.balanceAmount*100):
        !b.acceptedOffer&&Math.round(b.balanceAmount*100)===Math.round(b.rentalAmount*100));
    return (cash||online)&&this.paymentApproved(b)&&
      !!b.customerId&&!['guest','external',b.ownerId].includes(b.customerId)&&Number(b.balanceAmount)>0&&
      !this.balanceDone(b)&&!(this.pendingPayment?.bookingId===b.id&&this.pendingPayment?.kind==='balance');
  }
  gdDeskMinor(b:any){
    const value=Number(this.cashReceived)*100;
    return this.cashReceived==null||!Number.isFinite(value)||value<0||Math.abs(value-Math.round(value))>0.000001?
      -1:Math.round(b.rentalAmount*100)-Math.round(value);
  }
  @ViewChild('gdQrDialog') gdQrDialog!:ElementRef<HTMLDialogElement>;
  gdQr:any=null;
  private gdQrTimer?:ReturnType<typeof setTimeout>;
  gdQrClose(){
    clearTimeout(this.gdQrTimer);
    this.gdQr=null;
    this.gdQrDialog?.nativeElement.close();
  }
  async gdQrCheck(cancel=false){
    const q=this.gdQr;
    if(this.gdStopped||!q||q.checking||q.done)return;
    clearTimeout(this.gdQrTimer);
    q.checking=true;
    const valid=()=>!this.gdStopped&&this.gdQr===q&&this.selected?.id===q.bookingId&&this.admin;
    try{
      const result=await firstValueFrom(this.http.post<{state:string}>('/api/payments/reconcile-deposit',{
        bookingId:q.bookingId,type:q.type,assetId:q.assetId,kind:'balance',qrAttempt:q.attempt,
        ...(cancel?{cancelBalance:q.attempt}:{})
      },{headers:await this.auth.headers()}));
      if(!valid())return;
      if(result.state==='confirmed'){
        q.done=true;q.image='';q.message='Solde payé · confirmation reçue de Stripe.';
        this.paymentMessage=q.message;
        this.gdDepositRef.markForCheck();
        await this.refresh();
      }else if(result.state==='expired'){
        q.done=true;q.image='';q.message='Ce QR code n’est plus actif.';
      }else q.message='En attente du paiement sur le téléphone…';
    }catch{
      if(valid()&&!q.done)q.message='Vérification indisponible. Ne relancez pas le paiement.';
    }finally{
      q.checking=false;
      if(valid()){
        if(!q.done&&Date.now()<q.until)this.gdQrTimer=setTimeout(()=>void this.gdQrCheck(),5000);
        else if(!q.done){q.image='';q.message='Session arrivée à échéance. Vérifiez le règlement.';}
        this.gdDepositRef.markForCheck();
      }
    }
  }
  async gdDeskOpen(b:any,qr=false){
    if(this.busy||this.checkout||this.selected?.id!==b.id||!this.gdDeskReady(b))return;
    this.busy=b.id;this.error='';this.paymentMessage='';
    const seq=this.gdSequence;
    try{
      const encoder=qr?await import('qrcode'):null;
      const result=await firstValueFrom(this.http.post<{url:string;attempt?:string;expiresAt?:number}>('/api/payments/checkout',{
        bookingId:b.id,kind:'balance',returnOrigin:window.location.origin,
        gdDesk:{qr,type:b.assetType,assetId:b.assetId,minor:Math.round(b.balanceAmount*100),currency:b.currency}
      },{headers:await this.auth.headers()}));
      if(this.gdStopped||seq!==this.gdSequence||this.selected?.id!==b.id)return;
      const url=new URL(result.url);
      if(url.origin!=='https://checkout.stripe.com')throw Error('invalid_checkout_url');
      if(encoder){
        if(!result.attempt||!result.expiresAt||url.username||url.password)throw Error('invalid_checkout_url');
        const image=await encoder.toDataURL(result.url,{errorCorrectionLevel:'M',margin:4,width:768});
        if(this.gdStopped||seq!==this.gdSequence||this.selected?.id!==b.id||!this.gdDeskReady(this.selected))return;
        this.gdQr={bookingId:b.id,type:b.assetType,assetId:b.assetId,amount:b.balanceAmount,currency:b.currency,
          attempt:result.attempt,until:result.expiresAt*1000,image,message:'En attente du paiement sur le téléphone…'};
        this.gdQrDialog.nativeElement.showModal();
        this.gdQrTimer=setTimeout(()=>void this.gdQrCheck(),5000);
        return;
      }
      window.location.assign(url.href);
    }catch(e:any){
      if(this.gdStopped||seq!==this.gdSequence)return;
      if(['already_completed','payment_confirmation_pending','booking_changed_reload_required'].includes(e?.error?.error)){
        await this.gdRestorePayments(b,true);
        await this.refresh();
        if(this.selected&&this.balanceDone(this.selected))return;
      }
      this.error=this.explain(e);
    }
    finally{this.busy='';this.gdDepositRef.markForCheck();}
  }
  @ViewChild('gdHandover') gdHandover!:ElementRef<HTMLDialogElement>;
  gdReceipt:any=null;
  private gdAnswer?: (ok:boolean)=>void;
  gdDismiss(ok:boolean){
    const answer=this.gdAnswer;
    this.gdAnswer=undefined;
    this.gdHandover?.nativeElement.close();
    this.gdReceipt=null;
    answer?.(ok);
  }
  async gdReviewCash(b:any,minor:number){
    if(this.gdAnswer||b.cashSettlement||b.status!=='confirmed')return false;
    const card=this.gdDeskMinor(b), deposit=Math.round(Number(b.securityDeposit||0)*100);
    if(![card,deposit,minor].every(n=>Number.isSafeInteger(n)&&n>=0))return false;
    const currency=b.currency||'EUR';
    const fmt=new Intl.NumberFormat(this.reviewLabel('fr-FR','en-GB'),{style:'currency',currency});
    this.gdReceipt={name:b.customerName,cash:fmt.format(minor/100),deposit:fmt.format(deposit/100),
      total:fmt.format((minor+deposit)/100),balance:fmt.format(card/100),due:card>0};
    const ok=await new Promise<boolean>(resolve=>{
      this.gdAnswer=resolve;
      this.gdHandover.nativeElement.showModal();
    });
    if(!ok)return false;
    if(this.busy||this.selected!==b||b.cashSettlement||b.status!=='confirmed'||!this.gdDeskBooking(b)||
       this.gdDeskMinor(b)!==card||Math.round(Number(this.cashReceived)*100)!==minor||
       Math.round(Number(b.securityDeposit||0)*100)!==deposit||deposit>0&&!this.cashWarrantyReceived||
       (b.currency||'EUR')!==currency){
      this.error=this.reviewLabel('Vérifiez à nouveau les montants avant de confirmer.','Review the amounts again before confirming.');
      return false;
    }
    return true;
  }
  @ViewChild('gdCashBack') gdCashBack!:ElementRef<HTMLDialogElement>;
  gdRequest:any=null;
  gdReason='';
  gdWarning='';
  gdParts=['warranty','rent'];
  gdCancelling(v:any){return !!v.cashCancellationAt||v.cancellationRequestStatus==='pending';}
  gdCashMissing(v:any){
    const x=v?.cashSettlement;
    return v?.paymentMode==='cash'&&!!x&&((x.cashMinor>0&&!x.rentReturnedAt)||(x.warrantyMinor>0&&!x.warrantyReturnedAt));
  }
  gdCashDue(v:any,p:string){
    const x=v.cashSettlement;
    if(!x||v.managementPermissions?.financial===false)return 0;
    return p==='rent'?(x.rentReturnedAt?0:x.cashMinor):(x.warrantyReturnedAt?0:x.warrantyMinor);
  }
  gdCanDeclare(v:any,p:string){
    if(!this.admin||v.ownerHandoverAccess!==true||v.cashReturns?.[p]||!this.gdCashDue(v,p)||
       v.financialReviewRequired||!v.customerId||['external','guest',v.ownerId].includes(v.customerId))return false;
    return p==='rent'?this.gdCancelling(v)&&v.status==='confirmed'&&!v.clickAndBoat:
      this.gdCancelling(v)||v.status==='cancelled'||this.hasEnded(v)||(p==='warranty'&&v.gdCautionTest===true);
  }
  gdCashTitle(p:string){return p==='rent'?this.reviewLabel('Remboursement du loyer','Rent refund'):this.reviewLabel('Restitution de la caution','Security deposit return');}
  gdCashLabel(p:string,owner:boolean){
    return owner?(p==='rent'?this.reviewLabel('J’ai remboursé le loyer','I refunded the rent'):this.reviewLabel('J’ai rendu la caution','I returned the deposit')):
      (p==='rent'?this.reviewLabel('J’ai reçu mon remboursement','I received my refund'):this.reviewLabel('J’ai reçu ma caution','I received my deposit'));
  }
  gdCashAmount(v:any,p:string){
    return new Intl.NumberFormat(this.reviewLabel('fr-FR','en-GB'),{style:'currency',currency:v.currency||'EUR'}).format(this.gdCashDue(v,p)/100);
  }
  gdAskReturn(v:any,part:string,action:string){
    if(this.busy||this.gdRequest)return;
    const undo=action==='undo',begin=action==='begin',dispute=action==='dispute';
    this.gdReason='';this.gdWarning='';
    this.gdRequest={id:v.id,part,action,minor:this.gdCashDue(v,part),currency:v.currency||'EUR',
      title:undo?this.reviewLabel('Conserver la réservation','Keep booking'):begin?this.reviewLabel('Engager l’annulation','Start cancellation'):this.gdCashTitle(part),
      amount:this.gdCashAmount(v,part),
      button:undo?this.reviewLabel('Conserver la réservation','Keep booking'):begin?this.reviewLabel('Engager l’annulation','Start cancellation'):dispute?this.reviewLabel('Signaler à GoDirect','Report to GoDirect'):this.gdCashLabel(part,this.admin),
      note:undo?this.reviewLabel('La demande d’annulation sera retirée.','Withdraw the cancellation request.'):begin?this.reviewLabel('Les paiements seront bloqués. Rendez les espèces puis attendez la confirmation du locataire avant de finaliser l’annulation.','Payments will be blocked. Return the cash and wait for confirmation before finalising cancellation.'):
        dispute?this.reviewLabel('Indiquez à GoDirect ce que vous contestez.','Tell GoDirect what you dispute.'):
        this.admin?this.reviewLabel('Déclarez uniquement une somme déjà remise en espèces. Le locataire devra confirmer sa réception.','Only report cash already returned. The renter must confirm receipt.'):
        this.reviewLabel('Confirmez uniquement si vous avez reçu la totalité de cette somme en espèces.','Confirm only if you received this entire amount in cash.')};
    this.gdCashBack.nativeElement.showModal();
  }
  gdCloseReturn(){this.gdCashBack.nativeElement.close();this.gdRequest=null;}
  async gdSendReturn(){
    const q=this.gdRequest,v=this.selected;
    if(!q||this.busy||!v||q.id!==v.id||q.minor!==this.gdCashDue(v,q.part)||q.action==='dispute'&&!this.gdReason.trim())return;
    this.busy=v.id;this.error='';this.gdWarning='';
    try{
      await firstValueFrom(this.http.post(this.url(v)+'/cash-return',{action:q.action,part:q.part,minor:q.minor,currency:q.currency,
        ...(q.action==='dispute'?{reason:this.gdReason.trim()}:{})},{headers:await this.auth.headers()}));
      this.gdCloseReturn();
      await this.refresh();
    }catch{
      this.gdWarning=this.reviewLabel('Enregistrement non confirmé. Fermez puis actualisez la réservation avant de réessayer.','Save not confirmed. Close and refresh the booking before retrying.');
    }finally{this.busy='';this.gdCashChange.markForCheck();}
  }
  private gdCashChange=inject(GdCashChangeDetector);
  async recordCash(b:any,action:'receive'|'return_warranty'|'return_rent'){
    if(!this.admin||this.busy||(!b.plan&&b.paymentMode!=='cash'))return;
    const cash=b.plan?b.plan.external/100:Number(this.cashReceived),minor=Math.round(cash*100);
    if(action==='receive'&&((!b.plan&&this.cashReceived==null)||!Number.isFinite(cash)||cash<0||cash>b.rentalAmount||Math.abs(cash*100-minor)>0.000001))return;
    if(action==='receive'&&this.gdDeskBooking(b)){
      if(this.gdDeskMinor(b)<0||b.securityDeposit>0&&!this.cashWarrantyReceived)return;
      if(!await this.gdReviewCash(b,minor))return;
    }else if(!window.confirm(b.plan?'Confirmer la réception de '+cash.toFixed(2)+' € hors GoDirect, tous modes confondus ?':this.uiText.text(action==='receive'?'Confirmer les espèces effectivement reçues ?':'Confirmer que les espèces ont bien été rendues ?')))return;
    this.busy=b.id;this.error='';
    try{const saved=await firstValueFrom(this.http.post<any>(this.url(b)+'/cash-handover',{action,...(action==='receive'?{cashMinor:minor,warrantyReceived:this.cashWarrantyReceived}:{})},{headers:await this.auth.headers()}));
      if(this.selected?.id===b.id)this.selected={...saved,ownerHandoverAccess:b.ownerHandoverAccess};
      await this.refresh();}
    catch(e:any){this.error=this.explain(e);}finally{this.busy='';this.gdDepositRef.markForCheck();}
  }
  depositDone(b:any){return Number(b.bookingDeposit)===0||b.workflow?.depositPaid===true;}
  warrantyDone(b:any){return Number(b.securityDeposit)===0||b.workflow?.warrantyProvided===true;}
  balanceDone(b:any){return Number(b.balanceAmount)===0||b.workflow?.balancePaid===true;}
  financialLocked(b:any){return !!(b.clickAndBoat||b.cashSettlement||b.financialChangesLocked||b.paymentCheckoutStartedAt||b.financialReviewRequired||b.workflow?.depositPaid||b.workflow?.warrantyProvided||b.workflow?.balancePaid);}
  warrantyLabel(b:any){if(b.plan?.manualCaution)return 'Gérée par le propriétaire';if(Number(b.securityDeposit)===0)return 'Non requise';if(b.paymentMode==='cash'&&!b.platformBookingFee&&!b.clickAndBoat)return b.cashSettlement?.warrantyReturnedAt?'Restituée en espèces':b.cashSettlement?.warrantyMinor?'Reçue en espèces':'À remettre en espèces';if(b.warrantyStatus==='paid'||b.workflow?.warrantyProvidedProof?.kind==='security_payment')return 'Caution payée';return this.warrantyDone(b)?'Carte enregistrée — aucun montant bloqué':'Carte à enregistrer — aucun débit ni blocage';}
  canPay(b:any,kind:PaymentKind){
    if(!this.paymentApproved(b))return false;
    if(kind==='balance'&&this.pendingPayment?.bookingId===b?.id&&this.pendingPayment?.kind===kind)return false;if(kind==='booking_deposit'&&(this.gdChecking||this.gdBlockedId===b?.id))return false;if(kind==='security_deposit'&&b?.securityDepositProposal?.status==='pending')return false;if(this.pendingPayment?.bookingId===b?.id&&this.pendingPayment?.kind===kind)return false;if(b?.acceptedOffer&&kind==='balance'&&(!b.plan||!!this.gdBalanceHint(b)))return false;if(b?.platformBookingFee&&kind==='balance'&&(b.paymentMode==='cash'||!['confirmed','completed'].includes(b.status)))return false;if(b?.platformRental&&kind!=='security_deposit'&&!(b.platformRental.handoverV1&&kind==='booking_deposit'))return false;return ['booking_deposit','balance','security_deposit'].includes(kind)&&!this.admin&&(this.active(b)||(b?.status==='completed'&&kind==='balance'))&&!b.financialReviewRequired&&!this.paymentBlocked(b)&&(b.platformBookingFee||b.paymentMode!=='cash'||b.clickAndBoat&&kind==='security_deposit'||kind==='balance'&&!!b.cashSettlement&&!b.cashSettlement.rentReturnedAt)&&this.money(b,kind)>0&&(kind==='booking_deposit'?!this.depositDone(b):kind==='balance'?!this.balanceDone(b):!this.warrantyDone(b));}
  clickBoatLineLabel(category:string){
    const labels:Record<string,[string,string]>={boat:['Bateau','Boat'],fuel:['Gazole','Fuel'],skipper:['Skipper','Skipper'],
      hostess:['Hôtesse','Hostess'],port:['Port','Port'],extras:['Extras','Extras'],tip:['Pourboire','Tip']};
    const copy=labels[category];
    return copy?this.reviewLabel(...copy):category;
  }
  money(b:any,kind:PaymentKind){return Number(kind==='booking_deposit'?b.bookingDeposit:kind==='balance'?b.balanceAmount:b.securityDeposit)||0;}
  rentalAuthorizationOpen(b:any) {
    const start=Date.parse(b.startAt), now=Date.now();
    return !this.admin && this.active(b) && !this.paymentBlocked(b) && b.workflow?.adminApproved &&
      ['awaiting_authorization','checkout'].includes(b.platformRental?.state) &&
      now>=start-86400000 && now<start-1800000;
  }
  rentalReportOpen(b:any,action:'completed'|'incident') {
    const flow=b.platformRental;
    if(flow?.handoverV1) {
      return !this.admin && this.active(b) && !this.paymentBlocked(b) &&
        Date.now()>=Date.parse(b.startAt) && !flow.incident &&
        (action==='incident' ? ['authorized','capturing','captured'].includes(flow.state) :
          b.status==='confirmed' && flow.state==='authorized' && !flow.handoverAt && Date.now()<flow.captureBefore);
    }
    return !this.admin && this.active(b) && !this.paymentBlocked(b) && flow?.state==='authorized' &&
      !flow.incident && !flow.resolution && (action==='incident'||!flow.completedByCustomerAt) &&
      Date.now()>=Date.parse(action==='incident'?b.startAt:b.endAt);
  }
  async platformRentalAction(b:any,action:'checkout'|'completed'|'incident') {
    if(this.busy)return;
    const message=action==='completed'
      ? (b.platformRental?.handoverV1 ? this.reviewLabel('Confirmer la prise de possession et débiter le prix de la location ?', 'Confirm handover and charge the rental amount?') : this.reviewLabel('Confirmer que la location a bien eu lieu ?', 'Confirm that the rental took place?'))
      : this.reviewLabel('Signaler un incident de location ?', 'Report a rental issue?');
    if(action!=='checkout'&&!window.confirm(message))return;
    this.busy=b.id;
    this.error='';
    try {
      const base='/api/me/platform-rentals/'+encodeURIComponent(b.assetId)+'/'+encodeURIComponent(b.id);
      const result=await firstValueFrom(this.http.post<{url?:string}>(base+(action==='checkout'?'/checkout':'/report'),
        action==='checkout'?{}:{action},{headers:await this.auth.headers(),params:{type:b.assetType}}));
      if(action==='checkout'){
        const url=new URL(result.url||'');
        if(url.origin!=='https://checkout.stripe.com')throw Error('invalid_checkout_url');
        window.location.assign(url.href);
      }else await this.refresh();
    }catch(e:any){this.error=this.explain(e);}finally{this.busy='';}
  }
  platformRentalLabel(b:any) {
    const flow=b.platformRental;
    if(flow?.handoverV1){
      if(flow.state==='refunded')return this.reviewLabel('Solde remboursé.','Balance refunded.');
      if(flow.state==='refunding')return this.reviewLabel('Remboursement du solde en cours.','Balance refund in progress.');
      if(flow.incident&&!flow.transferApproved&&['authorized','capturing','captured'].includes(flow.state))return this.reviewLabel('Incident signalé. Paiement en cours d’examen par GoDirect.','Issue reported. GoDirect is reviewing the payment.');
      if(flow.state==='captured')return this.reviewLabel('Solde débité. Transfert prévu 24 h après la remise confirmée.','Balance charged. Transfer scheduled 24 hours after confirmed handover.');
      if(flow.state==='transferring')return this.reviewLabel('Transfert en cours.','Transfer in progress.');
    }
    if(flow?.incident&&!flow.resolution&&flow.state==='authorized')return this.reviewLabel('Incident signalé. Débit suspendu.', 'Issue reported. Charge paused.');
    switch(flow?.state){
      case 'authorized':return this.reviewLabel('Montant préautorisé. Aucun débit effectué.', 'Amount authorized. No charge collected.');
      case 'capturing':return this.reviewLabel('Débit en cours.', 'Charge in progress.');
      case 'captured':return this.reviewLabel('Débité. Transfert en préparation.', 'Charged. Transfer pending.');
      case 'transferred':return this.reviewLabel('Débité et transféré au compte Stripe du propriétaire.', 'Charged and transferred to the owner’s Stripe account.');
      case 'releasing':return this.reviewLabel('Libération de la carte en cours.', 'Authorization release in progress.');
      case 'released':return this.reviewLabel('Autorisation libérée.', 'Authorization released.');
      case 'expired':return this.reviewLabel('Autorisation expirée. Contactez GoDirect.', 'Authorization expired. Contact GoDirect.');
      default:return this.reviewLabel('Préautorisation disponible de 24 h à 30 min avant le début, après acceptation.', 'Authorization opens after approval, from 24 hours to 30 minutes before pickup.');
    }
  }
  paymentTitle(kind:PaymentKind){return kind==='booking_deposit'?(this.selected?.platformBookingFee?'Payer les frais de réservation GoDirect':'Payer l’acompte'):kind==='balance'?'Payer le solde':'Enregistrer ma carte pour la caution';}
  statusLabel(status:string){return ({pending:'En attente',confirmed:'Confirmée',cancelled:'Annulée',rejected:'Refusée',completed:'Terminée'} as any)[status]||status;}
  private url(b:any){return `/api/${this.admin?'admin':'me'}/bookings/${encodeURIComponent(b.assetType)}/${encodeURIComponent(b.assetId)}/${encodeURIComponent(b.id||b.bookingId)}`;}
  backToBookings(){if(this.busy==='payment')return;this.handoverCode='';this.selected=null;this.paymentMessage='';this.pendingPayment=null;clearInterval(this.timer);this.editing=false;this.reviewKey='';this.reviewNotice='';this.closePayment();if(!this.bookings.length)void this.refresh();}
  securityDepositDraft:number|null=null;
  editingSecurityDeposit=false;
  canProposeSecurityDeposit(b:any):boolean{
    return this.admin&&b?.acceptedOffer?.state==='paid'&&['pending','confirmed'].includes(b.status)&&
      Date.parse(b.startAt)>Date.now()&&!this.paymentBlocked(b)&&!b.workflow?.warrantyProvided&&
      !b.securityDepositCheckoutStartedAt&&!b.warrantyConsent;
  }
  async changeSecurityDeposit(b:any,action:'propose'|'accept'|'decline'){
    if(this.busy)return;
    const amount=this.securityDepositDraft;
    if(action==='propose'&&(amount===null||!Number.isFinite(amount)||amount<0||amount>1000000||Math.round(amount*100)===Math.round(Number(b.securityDeposit)*100))){
      this.error=this.reviewLabel('Saisissez un nouveau montant de caution valide.','Enter a valid new security deposit amount.');return;
    }
    const change=action==='propose'?{action,amountMinor:Math.round(Number(amount)*100)}:{action,proposalId:b.securityDepositProposal?.id};
    this.busy='security-deposit-change';this.error='';
    try{
      const updated=await firstValueFrom(this.http.patch<any>(this.url(b),{securityDepositChange:change},{headers:await this.auth.headers()}));
      if(this.selected?.id===b.id)this.selected=updated;
      this.editingSecurityDeposit=false;
      this.securityDepositDraft=null;
      this.closePayment();
      await this.refresh();
    }catch(e:any){this.error=this.explain(e);}
    finally{this.busy='';}
  }
  ownerHandoverCode='';
  ownerHandoverError='';
  ownerHandoverAvailable(b:any):boolean{
    const now=Date.now();
    return b?.ownerHandoverAccess===true&&b.acceptedOffer?.state==='paid'&&b.status==='confirmed'&&
      !b.acceptedOffer.handoverAt&&!b.acceptedOffer.incident&&!this.paymentBlocked(b)&&
      (b.offerFastTrack===true||now>=Date.parse(b.startAt))&&now<Date.parse(b.endAt)+86400000;
  }
  async confirmOwnerHandover(b:any){
    const code=this.ownerHandoverCode.trim();
    if(this.busy||!this.ownerHandoverAvailable(b)||!/^\d{6}$/.test(code))return;
    this.busy='owner-handover';this.ownerHandoverError='';
    try{
      const latest=await firstValueFrom(this.http.patch<any>(this.url(b),{confirmOfferHandover:code},{headers:await this.auth.headers()}));
      if(this.selected?.id===b.id){this.selected=latest;this.ownerHandoverCode='';}
    }catch(e:any){
      if(this.selected?.id===b.id)this.ownerHandoverError=this.explain(e);
    }finally{this.busy='';}
  }
  handoverCode='';
  canShowHandoverCode(b:any):boolean{
    return !this.admin&&b?.acceptedOffer?.state==='paid'&&!b.acceptedOffer.handoverAt&&!b.acceptedOffer.incident&&
      ['pending','confirmed'].includes(b.status)&&Date.now()<Date.parse(b.endAt)+86400000;
  }
  async revealHandoverCode(b:any){
    if(this.busy||!this.canShowHandoverCode(b))return;
    this.busy='handover-code';this.error='';
    try{
      const result=await firstValueFrom(this.http.get<{code:string}>(this.url(b),{
        headers:await this.auth.headers(),params:{handoverCode:'1'}
      }));
      if(this.selected?.id===b.id)this.handoverCode=result.code;
    }catch(e:any){this.error=this.explain(e);}
    finally{this.busy='';}
  }
  async open(b:any){
    if(this.gdQr)this.gdQrClose();
    this.gdRequestError="";
    clearTimeout(this.gdPoll);this.gdSequence++;this.gdChecking=false;
    if(this.pendingPayment?.bookingId!==b.id){this.paymentMessage='';this.pendingPayment=null;clearInterval(this.timer);}this.gdDepositNotice='';
    this.ownerHandoverCode='';this.ownerHandoverError='';
    this.editingSecurityDeposit=false;this.securityDepositDraft=null;
    this.handoverCode='';
    if(this.checkout?.bookingId!==b.id)this.closePayment();
    this.cashReceived=null;this.cashWarrantyReceived=false;this.refundCancellationDeposit=false;this.cancellationNotice='';this.error='';this.editing=false;this.warrantyAccepted=false;
    try{this.selected=await firstValueFrom(this.http.get<any>(this.url(b),{headers:await this.auth.headers()}));window.scrollTo({top:0});
      this.gdDepositRef.markForCheck();
      if(this.admin||!this.selected.platformBookingFee||this.route.snapshot.queryParamMap.get('feeCheckout')!=='returned')
        void this.gdSyncDeposit(false,this.admin?10:0);
      void this.gdRestorePayments(this.selected);
    }
    catch(e:any){this.error=this.explain(e);}
  }
  refundCancellationDeposit=false;
  canApproveBooking(b:any):boolean{
    return this.admin && b?.status==='pending' && !b.workflow?.adminApproved && !this.paymentBlocked(b);
  }
  canHandleCancellation(b:any):boolean{
    return this.admin && this.active(b) && (b.status==='confirmed' || this.gdCancelling(b) ||
      b.cancellationRequestStatus==='approved' || this.cancellationLocked(b));
  }
  async cancelAdmin(b:any,asOwner=false){
    if(this.busy||!this.canHandleCancellation(b)||(asOwner&&b.status!=='confirmed'))return;
    if(this.gdCashMissing(b)){
      if(!this.gdCancelling(b))this.gdAskReturn(b,b.cashSettlement.cashMinor&&!b.cashSettlement.rentReturnedAt?'rent':'warranty','begin');
      else this.error=this.reviewLabel('Attendez la confirmation des restitutions avant de finaliser l’annulation.','Wait for the renter to confirm receipt before cancelling.');
      return;
    }

    if(b.cancellationPolicyVersion===1&&!this.cancellationLocked(b)){
      const message=asOwner||b.cancellationRequestStatus!=='pending'
        ?this.reviewLabel('Le locataire sera remboursé intégralement. Vous devrez à GoDirect les frais de réservation et les frais Stripe réels. Confirmer l’annulation ?','The renter will receive a full refund. You will owe GoDirect the booking fee and actual Stripe fees. Confirm cancellation?')
        :this.reviewLabel('Valider la demande et le remboursement prévu par le barème ?','Approve the request and apply the cancellation policy?');
      if(!confirm(message))return;
    }else if(!confirm(this.uiText.text('Confirmer l’annulation ? Le solde et toute caution débitée seront remboursés s’ils ont été encaissés. L’acompte suit votre choix.')))return;
    this.closePayment();this.editing=false;this.paymentMessage='';
    this.busy=b.id;this.error='';
    try{this.selected=await firstValueFrom(this.http.delete<any>(this.url(b),{headers:await this.auth.headers(),params:{depositPolicy:this.refundCancellationDeposit?'refund':'keep',...(asOwner?{cancelAsOwner:'1'}:{})}}));await this.refresh();}
    catch(e:any){this.error=this.explain(e);await this.refresh();}finally{this.busy='';}
  }
  async checkCancellation(b:any){
    this.busy=b.id;this.error='';
    try{this.selected=await firstValueFrom(this.http.post<any>(this.url(b)+'/cancellation/reconcile',{}, {headers:await this.auth.headers()}));await this.refresh();}
    catch(e:any){this.error=this.explain(e);await this.refresh();}finally{this.busy='';}
  }
  async approve(b:any){
    if(this.busy||!this.canApproveBooking(b))return;
    this.busy=b.id;this.error='';
    try{await firstValueFrom(this.http.patch(this.url(b),{status:'confirmed'},{headers:(await this.auth.headers()).set('If-Match',b.updatedAt||b.createdAt)}));await this.refresh();}
    catch(e:any){
      if(e?.error?.error==='cancellation_in_progress'){
        this.editing=false;
        await this.refresh();
      }
      this.error=this.explain(e);
    }finally{this.busy='';}
  }
  async pay(b:any,kind:PaymentKind){
    if(this.busy||!this.canPay(b,kind))return;
    this.error='';this.gdDepositNotice='';this.paymentMessage='';this.pendingPayment=null;this.warrantyAccepted=false;clearInterval(this.timer);this.busy=b.id;this.editing=false;
    try{
      this.closePayment();
      this.selected=await firstValueFrom(this.http.get<any>(this.url(b),{headers:await this.auth.headers()}));
      if(kind==='balance'||this.selected.platformBookingFee&&kind==='booking_deposit'){
        const result=await firstValueFrom(this.http.post<{url:string}>('/api/payments/checkout',
          {bookingId:b.id,kind,returnOrigin:window.location.origin},{headers:await this.auth.headers()}));
        const url=new URL(result.url);
        if(url.origin!=='https://checkout.stripe.com')throw Error('invalid_checkout_url');
        window.location.assign(url.href);
        return;
      }
      this.checkout={...await this.stripePayments.createPaymentElement(b.id,kind as 'booking_deposit'|'balance'|'security_deposit'),bookingId:b.id,kind,amount:this.money(this.selected,kind),currency:this.selected.currency};
    }catch(e:any){this.error=this.explain(e);}finally{this.busy='';}
  }
  closePayment(){this.checkout?.paymentElement?.destroy();this.checkout=null;this.mountedElement=null;}
  async confirmPayment(){
    if(!this.checkout||this.busy)return;this.busy='payment';this.error='';
    try{
      const c=this.checkout;
      const latest=await firstValueFrom(this.http.get<any>(this.url({id:c.bookingId,assetType:this.ctx.resourceType,assetId:this.ctx.resourceId}),{headers:await this.auth.headers()}));
      if(this.paymentBlocked(latest)){this.closePayment();this.selected=latest;await this.refresh();throw Error('cancellation_in_progress');}
      if(c.gdDesk?(!this.gdDeskReady(latest)||latest.id!==c.bookingId||Number(latest.balanceAmount)!==c.amount||latest.currency!==c.currency):!this.canPay(latest,c.kind)){this.closePayment();this.selected=latest;throw Error('booking_changed_reload_required');}
      if(c.kind==='security_deposit'&&c.checkout.mode!=='setup')throw new Error('warranty_setup_required');const args={elements:c.elements,confirmParams:{return_url:window.location.href},redirect:'if_required'};
      if(c.kind==='security_deposit')await this.saveWarrantyConsent(latest,c.checkout.paymentId);
      const result=c.gdDesk?await c.stripe.confirmCardPayment(c.checkout.clientSecret,{payment_method:{card:c.paymentElement}}):c.checkout.mode==='setup'?await c.stripe.confirmSetup(args):await c.stripe.confirmPayment(args);
      if(result.error){
        if(c.kind==='balance'&&result.error.code==='payment_intent_unexpected_state'){
          this.closePayment();
          await this.gdRestorePayments(latest,true);
          await this.refresh();
          if(this.selected&&this.balanceDone(this.selected))return;
          throw Error('payment_confirmation_pending');
        }
        throw new Error(result.error.message);
      }
      this.pendingPayment={bookingId:c.bookingId,kind:c.kind};this.closePayment();this.paymentMessage=this.gdWaiting(c.kind);
      if(c.kind==='booking_deposit')await this.gdSyncDeposit(false,8);
      else if(c.kind==='balance'||c.kind==='security_deposit')await this.gdRestorePayments(this.selected,true);
      await this.refresh();let attempts=0;clearInterval(this.timer);
      if(this.pendingPayment)this.timer=setInterval(()=>{
        if(++attempts>=12)clearInterval(this.timer);
        if(this.pendingPayment?.bookingId===this.selected?.id&&this.pendingPayment?.kind!=='booking_deposit')void this.gdRestorePayments(this.selected,true);
        void this.refresh();
      },5000);
    }catch(e:any){this.error=this.explain(e);}finally{this.busy='';this.gdDepositRef.markForCheck();}
  }
  private localDate(value:string){const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';const pad=(n:number)=>String(n).padStart(2,'0');return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;}
  dateChangeTooLong(booking:any,start:string,end:string):boolean{
    const original=Date.parse(booking.endAt)-Date.parse(booking.startAt);
    const proposed=Date.parse(end)-Date.parse(start);
    return proposed>0&&!(proposed<=original);
  }
  get dateChangeDurationMessage():string{
    return this.reviewLabel(
      'La nouvelle période dépasse la durée de la réservation actuelle. Choisissez une période plus courte ou de même durée.',
      'The proposed period is longer than the current booking. Choose a shorter period or keep the same duration.'
    );
  }
  dateChangeRangeState:'idle'|'checking'|'available'|'blocked'|'error'='idle';
  private dateChangeRangeSequence=0;
  async checkDateChangeRange(b:any){
    const sequence=++this.dateChangeRangeSequence;
    const draft=this.dateChangeDraft;
    this.dateChangeRangeState='idle';
    if(!draft||draft.bookingId!==b.id)return;
    const start=Date.parse(draft.start),end=Date.parse(draft.end);
    if(!(start>Date.now())||!(end>start))return;
    if(this.dateChangeTooLong(b,draft.start,draft.end)){
      this.dateChangeRangeState='blocked';
      return;
    }
    this.dateChangeRangeState='checking';
    const current=()=>sequence===this.dateChangeRangeSequence&&this.dateChangeDraft===draft;
    const dayInParis=(time:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(time);
    const url='/api/assets/'+[b.assetType,b.assetId].map(encodeURIComponent).join('/')+'/calendar';
    try{
      const headers=await this.auth.headers();
      const chunk=60*86400000;
      for(let from=start;from<end&&current();from+=chunk){
        const to=Math.min(end,from+chunk);
        const data=await firstValueFrom(this.http.get<any>(url,{headers,params:{
          start:new Date(from).toISOString(),end:new Date(to).toISOString(),excludeBookingId:b.id
        }}));
        if(!current())return;
        if(data.excludedBookingId!==b.id||!Array.isArray(data.events))throw new Error('calendar_scope');
        const first=dayInParis(from),last=dayInParis(to-1);
        const blockedDay=Object.entries<any>(data.days||{}).some(([day,value])=>day>=first&&day<=last&&value?.blocked);
        if(blockedDay||data.events.some((event:any)=>Date.parse(event.startAt)<to&&Date.parse(event.endAt)>from)){
          this.dateChangeRangeState='blocked';
          return;
        }
      }
      if(current())this.dateChangeRangeState='available';
    }catch{
      if(current())this.dateChangeRangeState='error';
    }
  }
  dateChangeDraft:{bookingId:string;start:string;end:string}|null=null;
  get dateChangeMinimum(){return this.localDate(new Date(Date.now()+60000).toISOString());}
  hasDateChangeParties(b:any):boolean{
    return !!b?.customerId&&!['guest','external',b.ownerId].includes(b.customerId);
  }
  canProposeDates(b:any):boolean{
    return this.hasDateChangeParties(b)&&(!this.admin||b.ownerHandoverAccess===true)&&this.active(b)&&
      Date.parse(b.startAt)>Date.now()&&!b.platformRental&&!b.clickAndBoat&&!b.cashSettlement?.receivedAt&&
      !b.acceptedOffer?.handoverAt&&!['transferring','transferred'].includes(b.acceptedOffer?.state)&&
      !this.paymentBlocked(b);
  }
  canAnswerDateChange(b:any):boolean{
    return !this.paymentBlocked(b)&&this.hasDateChangeParties(b)&&(!this.admin||b.ownerHandoverAccess===true)&&
      b.dateChangeProposal?.status==='pending'&&b.dateChangeProposal.proposedBy!==(this.admin?'owner':'customer');
  }
  beginDateChange(b:any){
    this.dateChangeDraft={bookingId:b.id,start:this.localDate(b.startAt),end:this.localDate(b.endAt)};
    void this.checkDateChangeRange(b);
  }
  async changeDates(b:any,action:'propose'|'accept'|'decline' | 'withdraw'){
    if(this.busy||this.paymentBlocked(b))return;
    const draft=this.dateChangeDraft;
    let payload:object={action,proposalId:b.dateChangeProposal?.id};
    if(action==='propose'){
      if(!draft||draft.bookingId!==b.id||this.dateChangeRangeState!=='available')return;
      const start=new Date(draft.start),end=new Date(draft.end);
      if(!(start.getTime()>Date.now())||!(end>start)){
        this.error=this.reviewLabel('Choisissez un début futur et une fin postérieure.','Choose a future start and an end after it.');
        return;
      }
      payload={action,startAt:start.toISOString(),endAt:end.toISOString()};
    }
    const url='/api/me/bookings/'+[b.assetType,b.assetId,b.id].map(encodeURIComponent).join('/')+'/date-change';
    this.busy='date-change';this.error='';
    try{
      await firstValueFrom(this.http.post(url,payload,{headers:await this.auth.headers()}));
      this.dateChangeDraft=null;
      await this.open(b);
      await this.refresh();
    }catch(error:any){
      this.error=this.explain(error);
    }finally{this.busy='';}
  }
  async startEdit(b:any){
    if(this.busy||!this.active(b)||this.paymentBlocked(b))return;
    await this.open(b);if(this.error||!this.active(this.selected)||this.paymentBlocked(this.selected))return;this.closePayment();const s=this.selected;
    this.editForm={customerName:s.customerName||'',customerEmail:s.customerEmail||'',customerPhone:s.customerPhone||'',comments:s.comments||'',startLocal:this.localDate(s.startAt),endLocal:this.localDate(s.endAt),pickupLocation:s.rental?.pickupLocation||'',returnLocation:s.rental?.returnLocation||'',driverAge:s.rental?.driverAge||25,licenseCountry:s.rental?.licenseCountry||'FR',additionalDriver:!!s.extras?.additionalDriver,childSeat:!!s.extras?.childSeat,guests:s.rental?.guests||1,vehiclePlate:s.rental?.vehiclePlate||'',rentalAmount:Number(s.rentalAmount),bookingDeposit:Number(s.bookingDeposit),securityDeposit:Number(s.securityDeposit)};
    this.editing=true;
  }
  async saveEdit(){
    if(!this.active(this.selected)||this.busy||this.paymentBlocked(this.selected))return;this.busy='edit';this.error='';
    try{
      const s=this.selected,f=this.editForm;
      const patch:any={customerName:f.customerName,customerPhone:f.customerPhone,comments:f.comments};
      if(this.admin)patch.customerEmail=f.customerEmail;
      if(s.assetType==='car')Object.assign(patch,{pickupLocation:f.pickupLocation,returnLocation:f.returnLocation,driverAge:Number(f.driverAge),licenseCountry:f.licenseCountry,additionalDriver:!!f.additionalDriver,childSeat:!!f.childSeat});
      else if(s.assetType==='parking')patch.vehiclePlate=f.vehiclePlate;
      else patch.guests=Number(f.guests);
      if(!this.financialLocked(s)){
        const start=new Date(f.startLocal),end=new Date(f.endLocal);
        if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)throw new Error('Dates invalides : la fin doit être postérieure au début.');
        const datesChanged=start.getTime()!==Date.parse(s.startAt)||end.getTime()!==Date.parse(s.endAt);
        if(datesChanged&&start.getTime()<=Date.now())throw new Error('La date et l’heure de début doivent être dans le futur.');
        if(!this.hasDateChangeParties(s)&&start.getTime()!==Date.parse(s.startAt))patch.startAt=start.toISOString();
        if(!this.hasDateChangeParties(s)&&end.getTime()!==Date.parse(s.endAt))patch.endAt=end.toISOString();
        if(this.admin)for(const key of ['rentalAmount','bookingDeposit','securityDeposit'])if(Number(f[key])!==Number(s[key]))patch[key]=Number(f[key]);
      }
      const headers=(await this.auth.headers()).set('If-Match',s.updatedAt||s.createdAt||'');
      this.selected=await firstValueFrom(this.http.patch<any>(this.url(s),patch,{headers}));
      this.editing=false;this.paymentMessage='Réservation enregistrée. Les montants et le statut ont été actualisés.';await this.refresh();
    }catch(e:any){
      if(e?.error?.error==='cancellation_in_progress'){
        this.editing=false;
        await this.refresh();
      }
      this.error=this.explain(e);
    }finally{this.busy='';}
  }
  @ViewChild('cancellationDialog') private cancellationDialog?:ElementRef<HTMLDialogElement>;
  cancellationTarget:any=null;
  cancellationNotice='';
  cancellationRefundPercent:number|null=null;
  hasCancellationPayment(b:any):boolean{
    if(!b)return false;
    return !!b.acceptedOffer?.paidIntentId||
      (Number(b.bookingDeposit)>0&&b.workflow?.depositPaid===true)||
      (Number(b.balanceAmount)>0&&b.workflow?.balancePaid===true)||
      (Number(b.cashSettlement?.cashMinor)>0&&!!b.cashSettlement?.receivedAt&&!b.cashSettlement?.rentReturnedAt)||
      ['paid','fully_paid','balance_paid','deposit_paid','partially_paid'].includes(b.paymentStatus);
  }
  get cancellationCopy(){
    if(this.cancellationTarget&&!this.hasCancellationPayment(this.cancellationTarget)){
      return {
        section:this.reviewLabel('Réservation','Booking'),
        title:this.reviewLabel('Demander l’annulation ?', 'Request cancellation?'),
        intro:this.reviewLabel('Votre demande d’annulation sera transmise au propriétaire.','Your cancellation request will be sent to the owner.'),
        note:this.reviewLabel('Aucun paiement n’a été encaissé pour cette réservation.','No payment has been collected for this booking.'),
        keep:this.reviewLabel('Garder la réservation','Keep booking'),
        send:this.reviewLabel('Envoyer la demande','Send request'),
        sent:this.reviewLabel('Demande d’annulation envoyée.','Cancellation request sent.')
      };
    }
    if(this.cancellationTarget?.cancellationPolicyVersion===1){
      const booking=this.cancellationTarget;
      const percent=this.cancellationRefundPercent??0;
      const paidMinor=booking.acceptedOffer?.paidIntentId?(booking.plan?.atBooking??Math.round((Number(booking.rentalAmount)+Number(booking.bookingDeposit))*100)):0;
      const refundMinor=Math.round(paidMinor*percent/100);
      const money=(minor:number)=>new Intl.NumberFormat(this.language.currentLanguage,{style:'currency',currency:'EUR'}).format(minor/100);
      return {
        section:this.reviewLabel('Réservation','Booking'),
        title:this.reviewLabel('Demander l’annulation ?', 'Request cancellation?'),
        intro:this.reviewLabel('Votre demande sera transmise au propriétaire.', 'Your request will be sent to the owner.'),
        note:this.reviewLabel('Remboursement prévu selon le barème : ','Scheduled refund under the policy: ')+percent+' %. '+this.reviewLabel('Payé','Paid')+' '+money(paidMinor)+' · '+this.reviewLabel('Retenue','Retained')+' '+money(paidMinor-refundMinor)+' · '+this.reviewLabel('À rembourser','Refund')+' '+money(refundMinor)+'.',
        keep:this.reviewLabel('Garder la réservation','Keep booking'),
        send:this.reviewLabel('Envoyer la demande','Send request'),
        sent:this.reviewLabel('Demande d’annulation envoyée.','Cancellation request sent.')
      };
    }
    return this.language.currentLanguage==='fr'
      ? {section:'Réservation',title:'Demander l’annulation ?',intro:'Le propriétaire recevra votre demande d’annulation et de remboursement intégral.',note:'Après validation, les sommes encaissées par carte, frais GoDirect inclus, seront remboursées et l’autorisation de caution sera retirée.',keep:'Garder la réservation',send:'Envoyer la demande',sent:'Demande d’annulation envoyée.'}
      : {section:'Booking',title:'Request cancellation?',intro:'The owner will receive your cancellation and full refund request.',note:'Once approved, all card payments, including the GoDirect fee, will be refunded and the security deposit authorization withdrawn.',keep:'Keep booking',send:'Send request',sent:'Cancellation request sent.'};
  }
  requestCancellation(b:any){
    const dialog=this.cancellationDialog?.nativeElement;
    if(this.admin||this.busy||!b||!this.active(b)||b.cancellationRequestStatus==='pending'||this.cancellationLocked(b)||!dialog||dialog.open)return;
    this.cancellationTarget=b;
    this.cancellationRefundPercent=Math.min(100,Math.max(0,Math.floor((Date.parse(b.startAt)-Date.now())/86400000)*10));
    dialog.showModal();
  }
  dismissCancellation(){
    this.cancellationDialog?.nativeElement.close();
    this.cancellationTarget=null;
  }
  async confirmCancellation(){
    const b=this.cancellationTarget;
    if(this.busy||!b||!this.cancellationDialog?.nativeElement.open)return;
    this.busy=b.id;this.error='';this.cancellationNotice='';
    this.dismissCancellation();
    try{
      await firstValueFrom(this.http.post(this.url(b)+'/cancellation-request',{refundPercent:this.cancellationRefundPercent}, {headers:await this.auth.headers()}));
      this.closePayment();
      this.cancellationNotice=this.cancellationCopy.sent;
      await this.refresh();
    }catch(e:any){this.error=this.explain(e);}finally{this.busy='';}
  }
  async withdrawCancellation(b:any){
    if(this.busy||!this.canWithdrawCancellation(b))return;
    this.busy=b.id;this.error='';this.cancellationNotice='';
    try{
      await firstValueFrom(this.http.delete(this.url(b)+'/cancellation-request',{headers:await this.auth.headers()}));
      this.cancellationNotice=this.language.currentLanguage==='fr'?'Demande retirée. Vous pouvez reprendre vos paiements.':'Request withdrawn. You can resume payments.';
      await this.refresh();
    }catch(e:any){await this.refresh();this.error=e?.error?.error==='cancellation_withdrawal_unavailable'?(this.language.currentLanguage==='fr'?'La demande ne peut plus être retirée. Consultez le statut de votre réservation.':'The request can no longer be withdrawn. Check your booking status.'):this.explain(e);}
    finally{this.busy='';}
  }
  private explain(e:any){
    const code=e?.error?.error||e?.message||'';
    if(code==='owner_approval_required')return this.approvalText();
    if(code==='security_deposit_change_unavailable')return this.reviewLabel('La caution ne peut plus être modifiée à cette étape. Actualisez la réservation.', 'The security deposit can no longer be changed at this stage. Refresh the booking.');
    if(code==='security_deposit_proposal_pending')return this.reviewLabel('Répondez à la proposition de caution avant d’enregistrer votre carte.', 'Respond to the proposed deposit before adding your card.');
    if(code==='booking_handover_code_invalid')return this.reviewLabel('Code de remise incorrect.','Incorrect handover code.');
    if(code==='booking_handover_rate_limited')return this.reviewLabel('Trop de tentatives. Réessayez dans 15 minutes.','Too many attempts. Try again in 15 minutes.');
    if(code==='booking_handover_unavailable')return this.reviewLabel('Le code de remise est indisponible pour cette réservation.','The handover code is unavailable for this booking.');
    if(code==='payment_confirmation_pending')return this.paymentText('pending');
    const translated=this.uiText.text(code);if(translated!==code)return translated;
    const messages:any={
      date_change_conflict:this.reviewLabel('La proposition a changé. Actualisez la réservation.','The proposal has changed. Refresh the booking.'),
      date_change_unavailable:this.reviewLabel('Les dates ne peuvent plus être modifiées à cette étape.','The dates can no longer be changed at this stage.'),
      date_change_request_required:this.reviewLabel('Proposez les nouvelles dates depuis le détail de la réservation.','Propose the new dates from the booking details.'),cancellation_quote_changed:this.reviewLabel('Le délai a changé. Rouvrez la demande pour vérifier le nouveau remboursement.','The deadline changed. Reopen the request to check the new refund.'),full_refund_unavailable:this.reviewLabel('La demande de remboursement intégral est indisponible après la date limite ou la remise du bien.','A full refund request is unavailable after the deadline or handover.'),refund_request_after_start:'Pour une réservation dont le solde est payé, la demande de remboursement doit être faite avant le début de la location.',no_refundable_card_payment:'Aucun paiement par carte remboursable n’a été trouvé pour cette réservation.',cash_return_required:'Enregistrez la restitution des espèces avant de finaliser l’annulation.',cash_handover_unavailable:'Impossible d’enregistrer la remise ou la restitution. Vérifiez le statut et les montants.',security_payment_disabled:'La caution se fournit désormais par enregistrement de carte, sans débit ni blocage.',warranty_setup_required:'L’enregistrement de carte n’a pas pu être démarré. Aucun paiement de caution ne sera confirmé. Contactez le propriétaire.',cancellation_in_progress:'L’annulation est en cours : les nouveaux paiements et modifications sont bloqués.',cancellation_busy_or_booking_closed:'Une opération est en cours ou la réservation est déjà clôturée. Actualisez puis réessayez.',cancellation_financial_review_required:'Un paiement ancien ou incomplet doit être vérifié avant tout remboursement ou annulation.',cancellation_payment_scope_mismatch:'Le compte ou le paiement Stripe ne correspond pas à cette réservation. Vérification requise.',cancellation_dispute_review_required:'Un litige Stripe doit être résolu avant l’annulation.',use_refund_cancellation_action:'Utilisez l’action Annuler et rembourser pour clôturer cette réservation.',owner_stripe_test_not_connected:'Le propriétaire doit créer son compte Stripe de test dans sa page Paiements.',stripe_test_account_owner_mismatch:'Le compte Stripe de test ne correspond pas au propriétaire de cette ressource.',stripe_test_account_not_ready:'Le propriétaire doit terminer la configuration de son compte Stripe de test.',stripe_test_connected_account_not_configured:'Le compte Stripe de test doit être configuré.',stripe_test_owners_require_test_keys:'Le mode propriétaires de test nécessite les deux clés Stripe de test.',booking_stripe_mode_mismatch:'Cette réservation appartient à un autre mode Stripe. Créez une nouvelle réservation pour vos essais.',booking_stripe_account_mismatch:'Cette réservation est liée à un autre compte Stripe. Créez une nouvelle réservation de test.',owner_stripe_not_connected:'Le propriétaire doit connecter son compte Stripe avant de recevoir un paiement.',owner_stripe_charges_not_enabled:'Le compte Stripe du propriétaire n’est pas encore activé pour recevoir les paiements.',stripe_publishable_key_not_configured:'La clé publique Stripe doit être configurée sur le serveur.',legacy_payment_review_required:'Un ancien paiement doit être vérifié par l’administrateur avant un nouveau paiement.',financial_changes_locked:'Un paiement a déjà été démarré ou enregistré : les dates, options tarifaires et montants sont verrouillés. Les coordonnées et commentaires restent modifiables.',booking_changed_reload_required:'La réservation a changé. Actualisez-la puis réessayez.',asset_unavailable:'Ces dates sont déjà réservées.',already_completed:'Cette étape est déjà validée. Actualisez la réservation.',invalid_asset_payment_policy:'Les montants configurés ne sont pas valides.',authentication_required:'Connectez-vous pour continuer.',invalid_booking_changes:'Vérifiez les champs de la réservation.',too_many_guests:'Le nombre de personnes dépasse la capacité.',booking_closed:'Cette réservation est clôturée.',invalid_amount:'Aucun montant valide à payer pour cette étape.'};
    return this.uiText.text(messages[code]||code||'L’opération n’a pas pu aboutir.');
  }
  ngOnDestroy(){clearTimeout(this.gdQrTimer);if(this.gdAnswer)this.gdDismiss(false);this.gdStopped=true;clearTimeout(this.gdPoll);clearInterval(this.timer);this.closePayment();}
}
