import {AssetAccessService} from '../services/asset-access.service';
import {portalFor} from '../services/portal-policy';
import {gdPhonePolicy} from '../services/gd-phone-policy';
import {CommonModule} from '@angular/common';
import {HttpClient} from '@angular/common/http';
import {Component, ElementRef, OnDestroy, OnInit, ViewChild} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute, Router, RouterLink} from '@angular/router';
import {linkWithCredential, PhoneAuthProvider, RecaptchaVerifier, updatePhoneNumber} from 'firebase/auth';
import {StoreDbService} from 'godigital-lib';
import {firstValueFrom} from 'rxjs';
import {PlatformLayoutComponent} from '../layout/platform-layout/platform-layout.component';
import {LanguageService} from '../services/language.service';
import {ReservationAuthService} from '../services/reservation-auth.service';
import {siteReturn} from '../services/site-return';

@Component({
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, PlatformLayoutComponent],
  template: `
    <app-platform-layout><main class="verify-phone">
      <p *ngIf="!ready && busy" role="status">{{copy('Connexion en cours…','Signing in…')}}</p>
      <h1 *ngIf="ready">{{copy('Confirmez votre numéro de téléphone','Confirm your phone number')}}</h1>
      <p *ngIf="ready">{{copy('GoDirect vous envoie un code par SMS. Votre numéro est transmis à Google Firebase pour la vérification et la prévention des abus.','GoDirect will send a verification code by SMS. Your number is shared with Google Firebase for verification and abuse prevention.')}}</p>
      <p *ngIf="emailSent">{{copy('Vérifiez aussi votre boîte mail pour confirmer votre adresse.','Check your inbox to confirm your email address as well.')}}</p>
      <p *ngIf="error" role="alert">{{error}}</p>
      <p *ngIf="notice" role="status">{{notice}}</p>
      <div #captcha></div>
      <form *ngIf="ready && !verified" (ngSubmit)="send()">
        <label for="verification-phone">{{copy('Numéro de téléphone','Phone number')}}</label>
        <input id="verification-phone" name="phone" type="tel" autocomplete="tel" placeholder="+33 6 12 34 56 78"
          [value]="phone" readonly>
        <p *ngIf="!phone">{{copy('Ajoutez votre numéro dans Mon profil avant de demander un SMS.','Add your phone number in My profile before requesting a text message.')}}</p>
        <button type="button" class="gd-phone-action" routerLink="/account/profile" [queryParams]="profileVerificationQuery">{{copy(phone ? 'Modifier le numéro dans Mon profil' : 'Ajouter un numéro dans Mon profil',phone ? 'Change the number in My profile' : 'Add a number in My profile')}}</button>
        <button type="submit" [disabled]="busy || !phone.trim()">{{verificationId ? copy('Renvoyer le code','Resend code') : copy('Envoyer le code SMS','Send SMS code')}}</button>
      </form>
      <form *ngIf="ready && verificationId && !verified" (ngSubmit)="confirm()">
        <label for="verification-code">{{copy('Code reçu par SMS','SMS code')}}</label>
        <input id="verification-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
          [(ngModel)]="code" [disabled]="busy" required>
        <button type="submit" [disabled]="busy || !validCode">{{copy('Confirmer le numéro','Verify number')}}</button>
      </form>
      <button *ngIf="!busy && (!ready || verified)" type="button" (click)="load()">{{copy('Réessayer','Retry')}}</button>
      <button type="button" class="gd-phone-action" routerLink="/contact">{{copy('Besoin d’aide ?','Need help?')}}</button>
    </main></app-platform-layout>`,
  styles: [`
    .verify-phone .gd-phone-action{display:block;width:100%;min-height:44px;background:white;color:#173d37;border:1px solid #75968b;border-radius:10px;font-weight:600;cursor:pointer;text-decoration:none}
    .verify-phone .gd-phone-action:hover{background:#e5eee9}
    .verify-phone .gd-phone-action:focus-visible{outline:3px solid #387260;outline-offset:3px}
    .verify-phone{box-sizing:border-box;max-width:38rem;margin:2.5rem auto;padding:1.5rem}
    form{display:grid;gap:.65rem;margin:1.5rem 0} input,button{padding:.75rem;border-radius:.5rem}
    input{border:1px solid #718983;font-size:1rem} button{background:#173d37;color:#fff;border:0}
    button:disabled{opacity:.55} [role=alert]{color:#8a2725}
  `]
})
export class VerifyPhoneComponent implements OnInit, OnDestroy {
  @ViewChild('captcha', {static:true}) captcha!: ElementRef<HTMLElement>;
  private readonly url='/api/me/phone-verification';
  private verifier?: RecaptchaVerifier;
  private uid='';
  private requestedPhone='';
  private destroyed=false;
  private lastSentAt=0;
  busy=false;
  ready=false;
  verified=false;
  phone='';
  code='';
  verificationId='';
  error='';
  notice='';
  get validCode(){return /^\d{6}$/.test(this.code.trim());}
  get profileVerificationQuery(){
    const query=this.route.snapshot.queryParamMap;
    return {phoneEntry:query.get('customerEntry'),phoneReturn:query.get('returnUrl')};
  }
  get emailSent(){return this.route.snapshot.queryParamMap.get('emailSent')==='1';}
  constructor(private gd8Access:AssetAccessService,private store:StoreDbService, private auth:ReservationAuthService, private http:HttpClient,
    private route:ActivatedRoute, private router:Router, private language:LanguageService){}
  copy(fr:string,en:string){return this.language.currentLanguage==='fr'?fr:en;}
  ngOnInit(){void this.load();}
  ngOnDestroy(){this.destroyed=true;this.clearCaptcha();}
  private clearCaptcha(){
    this.verifier?.clear();
    this.verifier=undefined;
    this.captcha.nativeElement.replaceChildren();
  }
  resetCode(){this.verificationId='';this.code='';this.notice='';this.error='';}
  async load(){
    if(this.busy)return;
    this.ready=false;
    this.busy=true;this.error='';
    try{
      const user=await this.auth.user().catch(()=>null);
      if(this.destroyed)return;
      if(!user){await this.router.navigate(['/account/login'],{queryParams:{returnUrl:this.router.url},replaceUrl:true});return;}
      this.uid=user.uid;
      const status=await gdPhonePolicy(this.http,await this.auth.headers());
      if(this.destroyed)return;
      if(status.phoneVerificationOptional===true&&!status.required){await this.continue();return;}
      if(!status.required && this.route.snapshot.queryParamMap.get('verify')!=='1' && !status.verified){
        await this.continue();return;
      }
      this.phone=status.phone||'';
      this.ready=true;
      if(!status.required&&status.phone&&!user.phoneNumber)await user.reload();
      if(status.verified===true||status.verified===undefined&&!!this.phone&&user.phoneNumber===this.phone){this.verified=true;await this.finish();}
      else if(!status.required&&this.route.snapshot.queryParamMap.get('verify')!=='1')await this.continue();
    }catch{this.error=this.copy('Impossible de poursuivre la connexion. Réessayez.','Could not continue signing in. Please retry.');}
    finally{this.busy=false;}
  }
  async send(){
    if(this.busy||!this.ready||this.verified)return;
    const phone=this.phone.replace(/[\s().-]/g,'');
    if(!/^\+[1-9]\d{7,14}$/.test(phone)){
      this.error=this.copy('Saisissez le numéro au format international, par exemple +33612345678.','Enter an international number, for example +33612345678.');
      return;
    }
    if(Date.now()-this.lastSentAt<30000){
      this.error=this.copy('Attendez 30 secondes entre deux envois.','Wait 30 seconds before sending another code.');
      return;
    }
    this.busy=true;this.error='';
    try{
      const user=await this.auth.user();
      if(user.uid!==this.uid||this.destroyed)throw Error('session_changed');
      const store:any=this.store;
      const auth=store.firebaseauth||store.firebaseAuth||store.auth;
      auth.languageCode=this.language.currentLanguage;
      this.clearCaptcha();
      const challenge=document.createElement('div');
      this.captcha.nativeElement.appendChild(challenge);
      this.verifier=new RecaptchaVerifier(auth,challenge,{size:'invisible'});
      const id=await new PhoneAuthProvider(auth).verifyPhoneNumber(phone,this.verifier);
      if(this.destroyed)return;
      this.requestedPhone=phone;
      this.verificationId=id;
      this.lastSentAt=Date.now();
      this.code='';
      this.notice=this.copy('Demande de SMS acceptée. Saisissez le code reçu.','Text message requested. Enter the code you receive.');
    }catch(e){
      this.notice='';
      this.error=this.message(e);
      const code=(e as {code?:string})?.code;
      if(code&&/^auth\/[a-z0-9-]+$/.test(code))this.error+=' ('+code+')';
      else if(e instanceof Error && e.message==='session_changed'){
        this.error=this.copy('La session a changé. Rechargez la page.','Your session changed. Reload this page.');
      }else if(!code){
        this.error=this.copy('Le navigateur n’a pas pu lancer la vérification SMS (erreur locale).','The browser could not start SMS verification (local error).');
      }
    }finally{
      this.clearCaptcha();
      this.busy=false;
    }
  }
  async confirm(){
    if(this.busy||!this.verificationId||!this.validCode)return;
    this.busy=true;this.error='';
    try{
      const user=await this.auth.user();
      if(user.uid!==this.uid||this.destroyed||this.requestedPhone!==this.phone.replace(/[\s().-]/g,''))throw Error('session_changed');
      await user.reload();
      if(this.destroyed||(await this.auth.user()).uid!==this.uid)throw Error('session_changed');
      const credential=PhoneAuthProvider.credential(this.verificationId,this.code.trim());
      if(user.phoneNumber)await updatePhoneNumber(user,credential);
      else await linkWithCredential(user,credential);
      this.verified=true;
      this.resetCode();
      await this.finish();
    }catch(e){
      this.notice='';
      this.error=this.message(e);
      const failure=e as {code?:string;error?:{error?:string};status?:number};
      const code=failure?.code||failure?.error?.error;
      if(code&&/^(?:auth\/[a-z0-9-]+|[a-z][a-z0-9_]{2,79})$/.test(code))this.error+=' ('+code+')';
      else if(failure?.status)this.error+=' (HTTP '+failure.status+')';
    }
    finally{this.busy=false;}
  }
  private async finish(){
    const user=await this.auth.user();
    if(user.uid!==this.uid||this.destroyed)throw Error('session_changed');
    await user.getIdToken(true);
    await firstValueFrom(this.http.post(this.url,{}, {headers:await this.auth.headers()}));
    await this.continue();
  }
  private async continue(){
    if(this.destroyed)return;
    const state=this.route.snapshot.queryParamMap.get('customerEntry');
    if(state){
      const result=await firstValueFrom(this.http.post<{url:string}>('/api/customer-entry/complete',{state},{headers:await this.auth.headers()}));
      location.replace(result.url);
      return;
    }
    const query=this.route.snapshot.queryParamMap;
    const requested=query.get('returnUrl');
    let target=siteReturn(requested,location.hostname,'/account/profile');
    if(/^\/account\/verify-phone(?:[/?#]|$)/.test(target))target='/account/profile';
    const portal=portalFor(location.hostname);
    const ownerRoute=/^\/owner\/(listings|start|dashboard)\/?(?:[?#]|$)/.test(target);
    const defaultRoute=['/','/locations','/account/profile'].includes(target)&&query.get('verify')!=='1'&&query.get('role')!=='customer';
    if((portal==='owner'||portal==='local')&&(ownerRoute||defaultRoute)){
      const access=this.gd8Access;
      await access.gd8RefreshAfterPhone(this.uid);
      if(this.destroyed||this.uid!==access.authenticatedUid)return;
      if(!access.isPlatformAdmin){
        if(access.isOwner){
          access.rememberSiteMode('owner');
          if(!ownerRoute)target='/owner/dashboard';
        }else if(ownerRoute&&!access.isConcierge){
          // The existing first-listing flow is available to signed-in customers.
          target='/owner/start';
        }
      }
    }
    await this.router.navigateByUrl(target,{replaceUrl:true});
  }
  private message(error:unknown):string{
    const code=(error as {code?:string})?.code;
    if(code==='auth/captcha-check-failed')return this.copy('Le contrôle reCAPTCHA a échoué. Rechargez cette page avant de demander un code.','The reCAPTCHA check failed. Reload this page before requesting a code.');
    if(error instanceof Error&&error.message==='session_changed')return this.copy('Le compte connecté a changé. Reconnectez-vous puis demandez un nouveau code.','The signed-in account changed. Sign in again and request a new code.');
    if(code==='auth/requires-recent-login')return this.copy('Reconnectez-vous au même compte avant de confirmer ce numéro.','Sign in to the same account again before confirming this number.');
    if(code==='auth/provider-already-linked')return this.copy('Un numéro est déjà associé à ce compte. Rechargez la page, puis reprenez la vérification.','A number is already linked to this account. Reload this page and resume verification.');
    if(code==='auth/account-exists-with-different-credential')return this.copy('Firebase signale un conflit entre les comptes. Utilisez un autre numéro ou contactez GoDirect pour vérifier à quel compte celui-ci est associé.','Firebase reported a conflict between accounts. Use a different number or contact GoDirect to check which account this number is associated with.');
    if(code==='auth/credential-already-in-use')return this.copy('Ce numéro est déjà associé à un compte GoDirect.','This phone number is already linked to a GoDirect account.');
    if(code==='auth/invalid-verification-code')return this.copy('Le code est incorrect. Vérifiez le SMS reçu.','The code is incorrect. Check your text message.');
    if(code==='auth/code-expired'||code==='auth/session-expired')return this.copy('Le code a expiré. Demandez un nouveau SMS.','The code expired. Request a new text message.');
    if(code==='auth/too-many-requests'||code==='auth/quota-exceeded')return this.copy('L’envoi de SMS est temporairement limité. Réessayez plus tard.','SMS delivery is temporarily limited. Try again later.');
    return this.verified?this.copy('Numéro confirmé. Réessayez pour terminer l’enregistrement.','Phone confirmed. Retry to finish saving.')
      :this.copy('La vérification a échoué. Vérifiez le numéro ou réessayez.','Verification failed. Check the phone number or retry.');
  }
}
