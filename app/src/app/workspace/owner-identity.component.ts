import {Router as GdIdentityRouter} from '@angular/router';
import {Output as GdOutput,EventEmitter as GdEvent,inject as gdInject,ChangeDetectorRef as GdRef} from '@angular/core';
import {signupConfirmation} from '../services/signup-confirmation';
import {linkWithCredential, PhoneAuthProvider, RecaptchaVerifier, updatePhoneNumber} from 'firebase/auth';
import {StoreDbService} from 'godigital-lib';
import {CommonModule} from '@angular/common';
import {HttpClient} from '@angular/common/http';
import {Component, Input, OnInit, OnDestroy, ViewChild, ElementRef} from '@angular/core';
import {Router as GdGuideRouter,RouterModule} from '@angular/router';
import {firstValueFrom} from 'rxjs';
import {LanguageService} from '../services/language.service';
import {ReservationAuthService} from '../services/reservation-auth.service';

type Status = 'not_started' | 'requires_input' | 'processing' | 'verified' | 'canceled';

@Component({
  selector: 'app-owner-identity',
  standalone: true,
  imports: [CommonModule, RouterModule],
  template: `
    <p *ngIf="gd8SimulatedName" role="status">{{copy('Mode test · Identité simulée. Conservez votre prénom et votre nom dans le profil.','Test mode · Simulated identity. Keep your own first and last names in your profile.')}}</p>
    <section *ngIf="(status || error || available===false) && (context==='profile' || !checks?.nameVerified || gdWaived || error)" aria-labelledby="owner-identity-title">
      <h2 id="owner-identity-title">{{copy('Identité du propriétaire', 'Owner identity')}}</h2>
      <div *ngIf="checks && !checks.nameVerified && !gdWaived && !gd8SimulatedName" role="alert" style="border-left:4px solid #b42318;background:#fff1f0;color:#951c13;padding:12px">
        <strong>{{copy('Identité à vérifier avant d’enregistrer un bien','Verify your identity before saving a listing')}}</strong>
        <ng-container *ngIf="status==='verified' && gdFirst && gdLast; else gdWaitingForId">
          <p>{{copy('Votre profil ne correspond pas à la pièce vérifiée par Stripe.','Your profile does not match the ID verified by Stripe.')}}</p>
          <div class="gd-stripe-expected" style="overflow-wrap:anywhere">
            <div>{{copy('Prénom attendu par Stripe','First name expected by Stripe')}} · <strong>{{gdFirst}}</strong></div>
            <div>{{copy('Nom attendu par Stripe','Last name expected by Stripe')}} · <strong>{{gdLast}}</strong></div>
          </div>
          <p>{{copy('Dans Mon profil → Informations personnelles, recopiez ces deux valeurs puis enregistrez.','Copy both values into My profile → Personal information and save.')}}</p>
        </ng-container>
        <ng-template #gdWaitingForId>
          <p *ngIf="status==='verified'; else gdPendingId">{{copy('Impossible de lire le nom sur la pièce vérifiée. Rechargez la page ou contactez GoDirect.','Cannot read the name on your verified ID. Reload the page or contact GoDirect.')}}</p>
          <ng-template #gdPendingId>
            <p *ngIf="status==='processing'">{{copy('Le prénom et le nom seront disponibles après validation par Stripe.','Your first and last names will appear after Stripe verification.')}}</p>
            <p *ngIf="status!=='processing'">{{copy('Terminez la vérification avec Stripe pour connaître le prénom et le nom à utiliser dans votre profil.','Complete Stripe verification to see which first and last names to use in your profile.')}}</p>
          </ng-template>
        </ng-template>

      </div>
      <p *ngIf="gdFirst && gdLast && context==='profile' && (checks?.nameVerified || gdWaived)">{{copy('Prénom sur la pièce d’identité','First name on ID')}} · <strong>{{gdFirst}}</strong><br>{{copy('Nom sur la pièce d’identité','Last name on ID')}} · <strong>{{gdLast}}</strong></p>
      <p *ngIf="gdWaived" role="status">{{copy('Dérogation GoDirect active. Vous pouvez enregistrer vos biens.','GoDirect exemption active. You may save listings.')}}</p>
      <ul *ngIf="checks">
        <li *ngIf="gd8SimulatedName && !checks.nameVerified">{{copy('Complétez le prénom et le nom dans votre profil.','Complete your first and last names in your profile.')}}</li>
      <li *ngIf="!gd8SimulatedName && (checks.nameVerified || (!gdWaived && status!=='verified'))">{{checks.nameVerified ? copy('Nom vérifié', 'Name verified') : copy('Identité à vérifier', 'Identity verification required')}}</li>
        <li>{{checks.emailVerified ? copy('E-mail vérifié', 'Email verified') : copy('E-mail à vérifier', 'Email verification required')}}</li>
        <li>{{checks.phoneVerified ? copy('Téléphone vérifié', 'Phone verified') : copy('Téléphone à vérifier', 'Phone verification required')}}</li>
      </ul>
      <ng-container *ngIf="status!=='verified' && !gdWaived">
        <p *ngIf="context==='profile'; else listingHelp">{{copy('Vérifiez votre identité pour pouvoir publier vos biens.', 'Verify your identity so you can publish your listings.')}}</p>
        <ng-template #listingHelp><p>{{copy('La vérification est nécessaire dès le premier enregistrement.', 'Verification is required before saving a new listing.')}}</p></ng-template>
        <p *ngIf="status==='processing'" role="status">{{copy('Stripe examine votre dossier.', 'Stripe is reviewing your submission.')}}</p>
        <p *ngIf="available===false" role="status">{{copy('La vérification est momentanément indisponible.', 'Verification is currently unavailable.')}}</p>
      </ng-container>
      <p *ngIf="error" role="alert">{{error}}</p>
      <p *ngIf="notice" role="status">{{notice}}</p>
      <p *ngIf="next11f==='sms'">{{copy('Vérifiez votre numéro dans les informations personnelles avant de demander le code.', 'Check your phone number in your personal information first.')}}</p>
      <div #phoneRecaptcha></div>
      <div class="actions" data-gd="gd-identity-11f1">
        <label [hidden]="next11f!=='confirm'">{{copy('Code SMS','SMS code')}} <input #smsCode type="text" inputmode="numeric" autocomplete="one-time-code"></label>
        <button *ngIf="next11f" type="button" [disabled]="busy" (click)="run11f(smsCode.value)">{{label11f}}</button>
      </div>
    </section>
  `,
  styles: [`
    section { padding: 18px; margin: 0 0 20px; border: 1px solid #d5e0dc; border-radius: 12px; background: #fff; }
    h2 { font-size: 1.15rem; margin: 0 0 8px; }
    .actions { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
    button, .identity-help { padding: 8px 12px; border: 1px solid #27574d; border-radius: 8px; color: #173b36; background: #f0f7f3; }
    .identity-help { display: inline-flex; align-items: center; text-decoration: none; font-weight: 600; }
    .identity-help:hover { background: #deeee6; }
    .identity-help:focus-visible { outline: 2px solid #27574d; outline-offset: 3px; }
  `],
})
export class OwnerIdentityComponent implements OnInit, OnDestroy {
  @GdOutput() gdIdGate=new GdEvent<boolean>();
  private readonly gdRef=gdInject(GdRef);
  gdWaived=false;
  gd8SimulatedName=false;
  gdFirst='';
  gdLast='';

  private guideRouter=gdInject(GdGuideRouter);
  private get guideKey(){
    return this.context==='profile'&&this.guideRouter.url.split(/[?#]/)[0]==='/account/profile'?this.guideRouter.parseUrl(this.guideRouter.url).queryParamMap.get('gdGuide'):null;
  }
  @Input() context: 'profile' | 'new_listing' | 'listings' = 'listings';
  @Input() profilePhone = '';
  @ViewChild('phoneRecaptcha') private phoneRecaptcha?: ElementRef<HTMLElement>;
  checks?: {nameVerified: boolean; emailVerified: boolean; phoneVerified: boolean};
  notice = '';
  verificationId = '';
  private verifier?: RecaptchaVerifier;
  private verificationUid = '';
  status?: Status;
  available?: boolean;
  busy = false;
  error = '';
  private readonly url = '/api/owner/identity';

  constructor(private http: HttpClient, private auth: ReservationAuthService, private language: LanguageService, private store: StoreDbService) {}

  private readonly nav11f=gdInject(GdIdentityRouter);
  get next11f():string {
    const c=this.checks;
    if(!c)return this.error?'retry':'';
    if(this.context==='profile'&&!c.phoneVerified&&this.verificationId)return 'confirm';
    if(!this.gdWaived&&!c.nameVerified&&this.available&&this.status!=='processing'&&this.status!=='verified')return 'stripe';
    if(this.context!=='profile'){
      return !c.emailVerified||!c.phoneVerified||(!c.nameVerified&&!this.gdWaived&&this.status==='verified')?'profile':'';
    }
    if(!c.emailVerified)return 'email';
    if(!c.phoneVerified)return 'sms';
    return '';
  }
  get label11f(){
    switch(this.next11f){
      case 'stripe':return this.copy('Vérifier mon identité avec Stripe','Verify my identity with Stripe');
      case 'profile':return this.copy('Ouvrir mon profil','Open my profile');
      case 'retry':return this.copy('Réessayer','Retry');
      case 'email':return this.copy('Envoyer le lien par e-mail','Send verification email');
      case 'sms':return this.copy('Envoyer un code SMS','Send SMS code');
      case 'confirm':return this.copy('Vérifier le code','Verify code');
      default:return '';
    }
  }
  async run11f(code:string){
    if(this.busy)return;
    try{
      switch(this.next11f){
        case 'stripe':await this.start();break;
        case 'profile':await this.nav11f.navigateByUrl('/account/profile');break;
        case 'retry':await this.refresh();break;
        case 'email':await this.verifyEmail();break;
        case 'sms':await this.sendCode();break;
        case 'confirm':await this.confirmPhone(code);break;
      }
    }finally{this.gdRef.markForCheck();}
  }
  ngOnInit() { void this.refresh(); }
  ngOnDestroy() { this.verifier?.clear(); }

  async verifyEmail() {
    this.busy=true;
    this.error='';
    this.notice='';
    try {
      await signupConfirmation(this.http,await this.auth.user(),this.language.currentLanguage);
      this.notice=this.copy('Ouvrez le lien reçu par e-mail, puis rechargez cette page.', 'Open the link sent to your email, then reload this page.');
    } catch {
      this.error=this.copy('Impossible d’envoyer le lien. Réessayez.', 'Could not send the link. Please retry.');
    } finally { this.busy=false; }
  }

  async sendCode() {
    const phone=this.profilePhone.replace(/[\s().-]/g,'');
    if(!/^\+[1-9]\d{7,14}$/.test(phone)){
      this.error=this.copy('Saisissez un numéro au format international (+33…).', 'Enter a phone number in international format (+33…).');
      return;
    }
    const host=this.phoneRecaptcha?.nativeElement;
    if(!host)return;
    this.busy=true;
    this.error='';
    this.notice='';
    this.verificationId='';
    try {
      const user=await this.auth.user();
      const firebaseAuth=this.store.firebaseauth;
      this.verifier?.clear();
      this.verifier=new RecaptchaVerifier(firebaseAuth,host,{size:'invisible'});
      this.verificationId=await new PhoneAuthProvider(firebaseAuth).verifyPhoneNumber(phone,this.verifier);
      this.verificationUid=user.uid;
    } catch {
      this.error=this.copy('Impossible d’envoyer le SMS. Vérifiez le numéro ou contactez GoDirect.', 'Could not send the SMS. Check the number or contact GoDirect.');
    } finally { this.busy=false; }
  }

  async confirmPhone(code: string) {
    this.busy=true;
    this.error='';
    try {
      const user=await this.auth.user();
      if(user.uid!==this.verificationUid)throw Error('account_changed');
      const credential=PhoneAuthProvider.credential(this.verificationId,code.trim());
      if(user.phoneNumber)await updatePhoneNumber(user,credential);
      else await linkWithCredential(user,credential);
      this.verificationId='';
      await this.refresh();
    } catch (error) {
      if(['auth/code-expired','auth/session-expired','auth/invalid-verification-id'].includes(String((error as any)?.code)))this.verificationId='';
      this.error=(error as {code?:string})?.code==='auth/requires-recent-login' ?
        this.copy('Reconnectez-vous avant de vérifier ce numéro.', 'Sign in again before verifying this number.') :
        this.copy('Le code ou le numéro n’a pas pu être vérifié.', 'Could not verify the code or number.');
    } finally { this.busy=false; }
  }

  copy(fr: string, en: string) { return this.language.currentLanguage === 'fr' ? fr : en; }

  async refresh() {
    this.gdIdGate.emit(false);
    this.gd8SimulatedName=false;this.gdFirst=this.gdLast='';this.gdWaived=false;this.checks=undefined;

    this.busy = true;
    this.error = '';
    try {
      const headers = await this.auth.headers();
      const result = await firstValueFrom(this.http.get<{status: Status; waived?:boolean; gd8SimulatedName?:boolean; documentFirst?:string; documentLast?:string; available: boolean; checks: NonNullable<OwnerIdentityComponent['checks']>}>(this.url, {headers}));
      this.status = result.status;
      this.available = result.available;
      this.checks = result.checks;
      this.gdWaived=result.waived===true;
      this.gd8SimulatedName=result.gd8SimulatedName===true;
      this.gdFirst=result.documentFirst||'';
      this.gdLast=result.documentLast||'';
      this.gdIdGate.emit(result.checks?.nameVerified===true||this.gdWaived);
      const key=this.guideKey;
      if(result.checks?.emailVerified&&result.checks.phoneVerified&&
         (key==='contact'||(key==='identity'&&(result.checks.nameVerified||this.gdWaived||result.status==='processing')))){
        void this.guideRouter.navigate(['/owner/dashboard'],{queryParams:{gdAfter:key},replaceUrl:true});
      }

    } catch {
      this.error = this.copy('Impossible de lire le statut. Réessayez.', 'Could not load your status. Please retry.');
    } finally {
      this.busy = false;this.gdRef.markForCheck();
    }
  }

  async start() {
    this.busy = true;
    this.error = '';
    try {
      const headers = await this.auth.headers();
      const result = await firstValueFrom(this.http.post<{status: Status; url?: string}>(this.url, {context: this.context,gdGuide:this.guideKey==='identity'}, {headers}));
      this.status = result.status;
      if (result.url) {
        const url = new URL(result.url);
        if (url.origin !== 'https://verify.stripe.com') throw new Error('invalid_verification_url');
        window.location.assign(url.href);
      } else if (result.status === 'requires_input') {
        throw new Error('missing_verification_url');
      } else {
        await this.refresh(); // gd-stripe-sync
      }
    } catch {
      this.error = this.copy('Impossible d’ouvrir Stripe Identity. Réessayez ou contactez GoDirect.', 'Could not open Stripe Identity. Please retry or contact GoDirect.');
    } finally {
      this.busy = false;this.gdRef.markForCheck();
    }
  }
}
