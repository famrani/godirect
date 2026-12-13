import {bookingReference,matchesBookingReference} from '../../services/booking-reference';
import {OWNER_CUSTOMERS_TEXT} from '../../services/owner-customers-text';
import {PAYMENT_CONFIRMATION_TEXT} from '../../services/payment-confirmation-text';
import {inject} from '@angular/core';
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
  async ngOnInit(){void this.texts?.getContent().then(c=>this.offerCopy=c).catch(()=>{});this.route.queryParamMap.subscribe(params=>{this.createOpen=this.admin&&params.get('create')==='1';});await this.refresh();const id=this.route.snapshot.queryParamMap.get('bookingId');const booking=this.bookings.find(b=>b.id===id);if(booking){
    await this.open(booking);
    const params=this.route.snapshot.queryParamMap;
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
      if(selected?.acceptedOffer?.paidIntentId&&!this.editing&&!selected.offerPayout&&!Number.isSafeInteger(selected.acceptedOffer.stripeFeeMinor)){
        try{
          const detail=await firstValueFrom(this.http.get<any>(this.url(selected),{headers:await this.auth.headers()}));
          if(this.selected===selected&&detail.offerPayout)this.selected={...selected,offerPayout:detail.offerPayout};
        }catch{/* The booking remains available when the fee cannot be loaded. */}
      }
    }catch(e:any){this.error=this.explain(e);}finally{this.loading=false;}
  }
  private paymentText(key:string){return PAYMENT_CONFIRMATION_TEXT[this.language?.currentLanguage||'fr']?.[key]||PAYMENT_CONFIRMATION_TEXT.en[key];}
  warrantyText(key:string){return OWNER_CUSTOMERS_TEXT[this.language?.currentLanguage||'fr']?.[key]||OWNER_CUSTOMERS_TEXT.en[key];}
  warrantyCharges(b:any):any[]{return Object.values(b?.warrantyCharges||{});}
  warrantyConsentDone(b:any){return b?.warrantyConsent?.version===(b?.platformBookingFee?'gd-platform-warranty-v1':'gd-warranty-v1')&&b.warrantyConsent.intentId===b.workflow?.warrantyProvidedProof?.intentId&&b.warrantyConsent.limitMinor===Math.round(Number(b.securityDeposit)*100)&&b.warrantyConsent.currency===String(b.currency).toLowerCase();}
  async saveWarrantyConsent(b:any,intentId:string){if(!this.warrantyAccepted)throw Error(this.warrantyText('authorize'));await firstValueFrom(this.http.post(this.url(b)+'/warranty-consent',{accepted:true,version:b.platformBookingFee?'gd-platform-warranty-v1':'gd-warranty-v1',intentId,limitMinor:Math.round(Number(b.securityDeposit)*100),currency:String(b.currency).toLowerCase()},{headers:await this.auth.headers()}));}
  async authorizeWarranty(){if(this.busy||!this.selected||this.paymentBlocked(this.selected))return;this.busy='consent';this.error='';try{await this.saveWarrantyConsent(this.selected,this.selected.workflow.warrantyProvidedProof.intentId);this.paymentMessage=this.warrantyText('authorized');this.warrantyAccepted=false;await this.refresh();}catch(e:any){this.error=this.explain(e);}finally{this.busy='';}}
  async validateWarrantyCharge(b:any,c:any){if(this.busy||this.paymentBlocked(b))return;this.busy='warranty';this.error='';try{const checkout=await firstValueFrom(this.http.get<any>(this.url(b)+'/warranty-charges/'+encodeURIComponent(c.id)+'/payment',{headers:await this.auth.headers()}));const stripe=await this.stripePayments.stripeForConnectedAccount(checkout.connectedAccountId);const result=await stripe.confirmCardPayment(checkout.clientSecret);if(result.error)throw Error(result.error.message);this.pendingPayment={bookingId:b.id,kind:'security_payment',chargeId:c.id};this.paymentMessage=this.paymentText('pending');await this.refresh();let attempts=0;clearInterval(this.timer);if(this.pendingPayment)this.timer=setInterval(()=>{void this.refresh();if(++attempts>=12)clearInterval(this.timer);},5000);}catch(e:any){this.error=this.explain(e);}finally{this.busy='';}}
  private updatePaymentMessage(){
    const pending=this.pendingPayment;if(!pending)return;const booking=this.bookings.find(b=>b.id===pending.bookingId);if(!booking)return;
    if(pending.kind==='security_payment'){if(booking.warrantyCharges?.[pending.chargeId||'']?.status==='succeeded'){this.paymentMessage=this.warrantyText('warrantyPaid');this.pendingPayment=null;clearInterval(this.timer);}return;}
    const field=pending.kind==='booking_deposit'?'depositPaid':pending.kind==='balance'?'balancePaid':'warrantyProvided';
    if(booking.workflow?.[field]===true){this.paymentMessage=pending.kind==='booking_deposit'&&booking.acceptedOffer?this.reviewLabel('Paiement intégral confirmé.','Full payment confirmed.'):this.paymentText(pending.kind==='security_deposit'?'warranty':pending.kind==='balance'?'balance':'deposit');this.pendingPayment=null;clearInterval(this.timer);}
  }
  reviewKey='';reviewScore:number|null=null;reviewComment='';reviewNotice='';reviewSaving=false;
  readonly reviewScores=[1,2,3,4,5];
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
  paymentBlocked(b:any){return b?.cancellationRequestStatus==='pending'||b?.cancellationRequestStatus==='approved'||this.cancellationLocked(b);}
  canWithdrawCancellation(b:any){return !this.admin&&this.active(b)&&b.cancellationRequestStatus==='pending'&&!b.cashSettlement?.rentReturnedAt&&!this.cancellationLocked(b);}
  reservationStatus(b:any){if(b.status==='cancelled')return 'Annulée';const state=b.cancellation?.status;return state==='refund_pending'?'Remboursement en cours':state==='refund_failed'?'Remboursement à reprendre':state==='review_required'?'Vérification financière requise':b.cancellationRequestStatus==='pending'?'Annulation demandée':b.status==='pending'&&b.acceptedOffer?.state==='paid'&&b.workflow?.waitingFor==='warranty'?this.reviewLabel('Payée · carte pour la caution à enregistrer','Paid · add card for the security deposit'):this.statusLabel(b.status);}
  refundLabel(state:string){return ({deposit_retained:'Acompte conservé',refunded:'Remboursé intégralement',no_charge:'Aucun débit à rembourser',refund_pending:'Remboursement en attente',refund_failed:'Remboursement échoué',processing:'Paiement en traitement'} as any)[state]||state;}
  refundKind(kind:string){return ({booking_deposit:'Acompte',balance:'Solde',security_payment:'Caution payée',security_deposit:'Garantie par carte'} as any)[kind]||kind;}
  active(b:any){return !!b&&!['cancelled','rejected','completed'].includes(b.status);}
  cashReceived:number|null=null;
  cashWarrantyReceived=false;
  async recordCash(b:any,action:'receive'|'return_warranty'|'return_rent'){
    if(!this.admin||this.busy||b.paymentMode!=='cash')return;
    const cash=Number(this.cashReceived),minor=Math.round(cash*100);
    if(action==='receive'&&(this.cashReceived==null||!Number.isFinite(cash)||cash<0||cash>b.rentalAmount||Math.abs(cash*100-minor)>0.000001))return;
    if(!window.confirm(this.uiText.text(action==='receive'?'Confirmer les espèces effectivement reçues ?':'Confirmer que les espèces ont bien été rendues ?')))return;
    this.busy=b.id;this.error='';
    try{this.selected=await firstValueFrom(this.http.post<any>(this.url(b)+'/cash-handover',{action,...(action==='receive'?{cashMinor:minor,warrantyReceived:this.cashWarrantyReceived}:{})},{headers:await this.auth.headers()}));await this.refresh();}
    catch(e:any){this.error=this.explain(e);}finally{this.busy='';}
  }
  depositDone(b:any){return Number(b.bookingDeposit)===0||b.workflow?.depositPaid===true;}
  warrantyDone(b:any){return Number(b.securityDeposit)===0||b.workflow?.warrantyProvided===true;}
  balanceDone(b:any){return Number(b.balanceAmount)===0||b.workflow?.balancePaid===true;}
  financialLocked(b:any){return !!(b.clickAndBoat||b.cashSettlement||b.financialChangesLocked||b.paymentCheckoutStartedAt||b.financialReviewRequired||b.workflow?.depositPaid||b.workflow?.warrantyProvided||b.workflow?.balancePaid);}
  warrantyLabel(b:any){if(Number(b.securityDeposit)===0)return 'Non requise';if(b.paymentMode==='cash'&&!b.platformBookingFee&&!b.clickAndBoat)return b.cashSettlement?.warrantyReturnedAt?'Restituée en espèces':b.cashSettlement?.warrantyMinor?'Reçue en espèces':'À remettre en espèces';if(b.warrantyStatus==='paid'||b.workflow?.warrantyProvidedProof?.kind==='security_payment')return 'Caution payée';return this.warrantyDone(b)?'Carte enregistrée — aucun montant bloqué':'Carte à enregistrer — aucun débit ni blocage';}
  canPay(b:any,kind:PaymentKind){if(kind==='security_deposit'&&b?.securityDepositProposal?.status==='pending')return false;if(kind==='booking_deposit'&&this.pendingPayment?.bookingId===b?.id&&this.pendingPayment?.kind===kind)return false;if(b?.acceptedOffer&&kind==='balance')return false;if(b?.platformBookingFee&&kind==='balance'&&(b.paymentMode==='cash'||!['confirmed','completed'].includes(b.status)))return false;if(b?.platformRental&&kind!=='security_deposit'&&!(b.platformRental.handoverV1&&kind==='booking_deposit'))return false;return ['booking_deposit','balance','security_deposit'].includes(kind)&&!this.admin&&(this.active(b)||(b?.status==='completed'&&kind==='balance'))&&!b.financialReviewRequired&&!this.paymentBlocked(b)&&(b.platformBookingFee||b.paymentMode!=='cash'||b.clickAndBoat&&kind==='security_deposit'||kind==='balance'&&!!b.cashSettlement&&!b.cashSettlement.rentReturnedAt)&&this.money(b,kind)>0&&(kind==='booking_deposit'?!this.depositDone(b):kind==='balance'?!this.balanceDone(b):!this.warrantyDone(b));}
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
  backToBookings(){this.handoverCode='';this.selected=null;this.editing=false;this.reviewKey='';this.reviewNotice='';this.closePayment();}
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
    this.ownerHandoverCode='';this.ownerHandoverError='';
    this.editingSecurityDeposit=false;this.securityDepositDraft=null;
    this.handoverCode='';
    if(this.checkout?.bookingId!==b.id)this.closePayment();
    this.cashReceived=null;this.cashWarrantyReceived=false;this.refundCancellationDeposit=false;this.cancellationNotice='';this.error='';this.editing=false;this.warrantyAccepted=false;
    try{this.selected=await firstValueFrom(this.http.get<any>(this.url(b),{headers:await this.auth.headers()}));window.scrollTo({top:0});}
    catch(e:any){this.error=this.explain(e);}
  }
  refundCancellationDeposit=false;
  async cancelAdmin(b:any,asOwner=false){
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
    this.busy=b.id;this.error='';
    try{await firstValueFrom(this.http.patch(this.url(b),{status:'confirmed'},{headers:(await this.auth.headers()).set('If-Match',b.updatedAt||b.createdAt)}));await this.refresh();}
    catch(e:any){this.error=this.explain(e);}finally{this.busy='';}
  }
  async pay(b:any,kind:PaymentKind){
    if(this.busy||!this.canPay(b,kind))return;
    this.error='';this.paymentMessage='';this.pendingPayment=null;this.warrantyAccepted=false;clearInterval(this.timer);this.busy=b.id;this.editing=false;
    try{
      this.closePayment();
      this.selected=await firstValueFrom(this.http.get<any>(this.url(b),{headers:await this.auth.headers()}));
      if(this.selected.platformBookingFee&&kind==='booking_deposit'){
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
      if(!this.canPay(latest,c.kind)){this.closePayment();this.selected=latest;throw Error('booking_changed_reload_required');}
      if(c.kind==='security_deposit'&&c.checkout.mode!=='setup')throw new Error('warranty_setup_required');const args={elements:c.elements,confirmParams:{return_url:window.location.href},redirect:'if_required'};
      if(c.kind==='security_deposit')await this.saveWarrantyConsent(latest,c.checkout.paymentId);
      const result=c.checkout.mode==='setup'?await c.stripe.confirmSetup(args):await c.stripe.confirmPayment(args);
      if(result.error)throw new Error(result.error.message);
      this.pendingPayment={bookingId:c.bookingId,kind:c.kind};this.closePayment();this.paymentMessage='Validation en cours auprès de Stripe. Le statut sera actualisé après réception de la confirmation du serveur.';
      await this.refresh();let attempts=0;clearInterval(this.timer);
      if(this.pendingPayment)this.timer=setInterval(()=>{void this.refresh();if(++attempts>=12){clearInterval(this.timer);if(this.pendingPayment)this.paymentMessage=this.paymentText('pending');}},5000);
    }catch(e:any){this.error=this.explain(e);}finally{this.busy='';}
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
      !this.cancellationLocked(b)&&b.cancellationRequestStatus!=='pending';
  }
  canAnswerDateChange(b:any):boolean{
    return this.hasDateChangeParties(b)&&(!this.admin||b.ownerHandoverAccess===true)&&
      b.dateChangeProposal?.status==='pending'&&b.dateChangeProposal.proposedBy!==(this.admin?'owner':'customer');
  }
  beginDateChange(b:any){
    this.dateChangeDraft={bookingId:b.id,start:this.localDate(b.startAt),end:this.localDate(b.endAt)};
    void this.checkDateChangeRange(b);
  }
  async changeDates(b:any,action:'propose'|'accept'|'decline' | 'withdraw'){
    if(this.busy)return;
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
    if(this.busy||!this.active(b)||this.cancellationLocked(b))return;
    await this.open(b);if(this.error||!this.selected)return;this.closePayment();const s=this.selected;
    this.editForm={customerName:s.customerName||'',customerEmail:s.customerEmail||'',customerPhone:s.customerPhone||'',comments:s.comments||'',startLocal:this.localDate(s.startAt),endLocal:this.localDate(s.endAt),pickupLocation:s.rental?.pickupLocation||'',returnLocation:s.rental?.returnLocation||'',driverAge:s.rental?.driverAge||25,licenseCountry:s.rental?.licenseCountry||'FR',additionalDriver:!!s.extras?.additionalDriver,childSeat:!!s.extras?.childSeat,guests:s.rental?.guests||1,vehiclePlate:s.rental?.vehiclePlate||'',rentalAmount:Number(s.rentalAmount),bookingDeposit:Number(s.bookingDeposit),securityDeposit:Number(s.securityDeposit)};
    this.editing=true;
  }
  async saveEdit(){
    if(!this.selected||this.busy)return;this.busy='edit';this.error='';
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
    }catch(e:any){this.error=this.explain(e);}finally{this.busy='';}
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
      const paidMinor=booking.acceptedOffer?.paidIntentId?Math.round((Number(booking.rentalAmount)+Number(booking.bookingDeposit))*100):0;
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
  ngOnDestroy(){clearInterval(this.timer);this.closePayment();}
}
