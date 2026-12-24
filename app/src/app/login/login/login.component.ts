import {notifySignupTab} from '../../services/signup-handoff';
import {requestPasswordReset} from '../request-password-reset';
import {gdPhonePolicy} from '../../services/gd-phone-policy';
import {signInWithCustomToken} from 'firebase/auth';
import {adminLoginDestination, isLegacySpacesUrl, gdOwnerDestination, gdLoginLoop} from '../../services/login-destination';
import {AssetAccessService} from '../../services/asset-access.service';
import {siteReturn} from '../../services/site-return';
import {ManagementEntryService} from '../../services/management-entry.service';
import {ReservationAuthService} from '../../services/reservation-auth.service';
import {HttpClient} from '@angular/common/http';import {firstValueFrom} from 'rxjs';
import {portalFor,dedicatedPortalHome} from '../../services/portal-policy';
import {GoogleSessionService} from '../../services/google-session.service';
import { Component, inject, ChangeDetectorRef } from '@angular/core';
import { FormBuilder, Validators, FormGroup } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';

import { Users, UsersService } from 'godigital-lib';               // adjust path if needed
import { StoreDbService, OBJECTNAME, AUTHSTATUS } from 'godigital-lib'; // adjust path if needed
import { UtilsService } from 'godigital-lib';
import { LoginService } from '../login.service';

declare var $: any;

@Component({
  standalone: false,
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.css'],
})
export class LoginComponent {
  loginForm: FormGroup;
  sending = false;
  showPassword = false;

  // modal
  showErrorModal = false;
  errorModalTitle = 'Authentication failed';
  errorModalMessage = 'Please try again.';

  // forgot password mini-UI
  showReset = false;
  resetEmail = '';
  resetSending = false;
  resetSent = false;
  accountCreatedMessage = '';

  // redirection
  private redirectTo: string | null = null;

  constructor(
    private fb: FormBuilder,
    private users: UsersService,
    private router: Router,
    private route: ActivatedRoute,
    public utilSvc: UtilsService,
    private storeDb: StoreDbService,
    private loginSvc: LoginService,
    private entry:ManagementEntryService,private session:ReservationAuthService,private http:HttpClient,private googleSession:GoogleSessionService,private access:AssetAccessService
  ) {
    try{localStorage.removeItem('rememberPassword');}catch{}
    this.loginForm = this.fb.group({
      email: [localStorage.getItem('rememberEmail') || '', [Validators.required, Validators.email]],
      password: ['', [Validators.required]],
      rememberme: [localStorage.getItem('rememberLogin') === 'true' || !!localStorage.getItem('rememberEmail')],
    });

    this.redirectTo = this.route.snapshot.queryParamMap.get('returnUrl')
      || this.route.snapshot.queryParamMap.get('redirect')
      || localStorage.getItem('redirectAfterLogin')
      || sessionStorage.getItem('redirectAfterLogin');
    if (this.route.snapshot.queryParamMap.get('created') === 'true') {
      this.accountCreatedMessage = 'Account created successfully. Please check your inbox and your Junk/Spam folder for the password setup/reset email before signing in.';
    }
  }

  async ngOnInit(){
    if(portalFor(location.hostname)==='asset'){
      const arrival=this.route.snapshot.queryParamMap.get('customerArrival');
      if(arrival){await this.redeemCustomerEntry(arrival);return;}
    }
    if(this.route.snapshot.queryParamMap.get('chooseAccount')==='1'){
      if(this.route.snapshot.queryParamMap.get('expired')==='1')this.gdExpired=true;
      return;
    }
    const returnUrl=this.route.snapshot.queryParamMap.get('returnUrl');
    if(!returnUrl&&this.route.snapshot.queryParamMap.has('created'))return;
    if(!gdLoginLoop(this.router.url)&&!gdLoginLoop(location.pathname)&&!returnUrl)return;
    // Firebase can restore the account after the component's initial session check.
    window.addEventListener('gd-session-check',this.gdLateSession);
    try{await this.session.user();}catch{
      if(this.gdGone||this.gdTried)return;
      const store:any=this.storeDb;
      const auth=store?.firebaseauth||store?.firebaseAuth||store?.auth;
      if(auth?.onAuthStateChanged)this.gdUnsubscribe=auth.onAuthStateChanged(this.gdLateSession);
    }
    this.gdLateSession();
  }

  private gdChange=inject(ChangeDetectorRef);
  private gdUnsubscribe?:()=>void;
  private gdGone=false;
  private gdTried=false;
  gdExpired=false;
  gdResumeError='';
  private gdLateSession=()=>{
    if(this.gdGone||this.gdTried||this.sending||!this.signedIn)return;
    void this.gdResumeSession(false);
  };
  ngOnDestroy(){
    this.gdGone=true;
    this.gdUnsubscribe?.();
    window.removeEventListener('gd-session-check',this.gdLateSession);
  }
  private async gdResumeSession(manual:boolean){
    if(this.sending||this.gdGone)return;
    this.gdTried=true;
    this.sending=true;
    this.gdResumeError='';
    this.closeError();
    this.gdChange.markForCheck();
    const uid=this.access.authenticatedUid;
    try{
      const user=await this.session.user();
      if(this.gdGone||user.uid!==uid)return;
      if(this.route.snapshot.queryParamMap.get('gd8OwnerReturn')==='1'&&
         this.route.snapshot.queryParamMap.get('returnUrl')==='/owner/listings'){
        const current:any=user;
        if(typeof current.reload==='function')await this.withTimeout(current.reload(),15000);
        if(this.gdGone||uid!==this.access.authenticatedUid)return;
        await this.withTimeout(current.getIdToken(true),15000);
        if(this.gdGone||uid!==this.access.authenticatedUid)return;
      }
      if(manual)await this.withTimeout(this.gdRecordCustomerLogin(),15000);
      if(this.gdGone||uid!==this.access.authenticatedUid)return;
      await this.postLoginRedirect();
    }catch(e:any){
      if(this.gdGone)return;
      if(e?.status===401||['auth/user-token-expired','auth/invalid-user-token','auth/user-disabled'].includes(e?.code)){
        this.gdExpired=true;
      }else{
        this.gdResumeError=e?.status===403?'Accès refusé pour ce compte. Vérifiez le compte utilisé.':
          'Impossible de reprendre la session. Réessayez ou ouvrez vos réservations.';
      }
    }finally{
      this.sending=false;
      if(!this.gdGone)this.gdChange.markForCheck();
    }
  }

  private async redeemCustomerEntry(state:string){
    this.sending=true;
    try{
      const current=await this.session.user().catch(()=>null);
      const entry=await firstValueFrom(this.http.post<{uid:string;token:string;returnUrl:string}>('/api/customer-entry/redeem',{state}));
      if(current && current.uid!==entry.uid)throw Error('Un autre compte est déjà connecté sur cette vitrine. Déconnectez-le puis réessayez.');
      const store:any=this.storeDb;
      const auth=store.firebaseauth||store.firebaseAuth||store.auth;
      if(!auth)throw Error('La connexion est indisponible. Réessayez.');
      await (auth.signInWithCustomToken?auth.signInWithCustomToken(entry.token):signInWithCustomToken(auth,entry.token));
      await this.gdRecordCustomerLogin();
      location.replace(siteReturn(entry.returnUrl,location.hostname,'/'));
    }catch(error:any){
      this.openError(error?.status===403?'Ce lien est expiré. Revenez sur la vitrine pour relancer la connexion.':this.normalizeAuthError(error));
    }finally{this.sending=false;}
  }

  get accessOwner():boolean{return this.access.isOwner;}
  get gdPublicContact(): boolean {
    if(typeof location==='undefined'||portalFor(location.hostname)!=='asset')return false;
    const dest=this.route.snapshot.queryParamMap.get('returnUrl')||'';
    return dest==='/contact'||(dest.startsWith('/messages?')&&!!new URLSearchParams(dest.slice(10)).get('contactAsset'));
  }
  get signedIn(): boolean {
    return this.access.isAuthenticated;
  }

  async continueWithCurrentAccount():Promise<void>{
    await this.gdResumeSession(true);
  }

  private async openLoginDestination(target: string): Promise<void> {
    if(this.gdGone)return;
    const handoffUid=this.access.authenticatedUid;
    const navigated = await this.router.navigateByUrl(target, {replaceUrl: true});
    if(navigated&&handoffUid&&!/\/account\/login\/?$/.test(location.pathname)){
      void this.session.user().then(u=>{
        if(u.uid===handoffUid)notifySignupTab(u);
      }).catch(()=>{});
    }
    if (!navigated && /\/account\/login\/?$/.test(location.pathname)) {
      throw new Error('Connexion réussie. Impossible d’ouvrir votre espace. Réessayez avec le bouton Continuer.');
    }
  }

  get f() { return this.loginForm.controls; }

  togglePasswordVisibility() {
    this.showPassword = !this.showPassword;
  }

  private openError(message: string, title = 'Authentication failed') {
    this.errorModalTitle = title;
    this.errorModalMessage = message || 'Please try again.';
    this.showErrorModal = true;
  }
  closeError() { this.showErrorModal = false; }

  private withTimeout<T>(promise: Promise<T>, timeoutMs = 20000, message = 'Login is taking too long. Please try again.'): Promise<T> {
    let timer: any;
    const timeoutPromise = new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    });

    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
  }

  private normalizeAuthError(error: any): string {
    const code = error?.code || error?.[0] || error?.message || '';
    const rawMessage = error?.message || '';

    if (String(code).includes('EMAILNOTVERIFIED')) {
      return 'EMAIL_NOT_VERIFIED';
    }
    if (String(code).includes('auth/invalid-credential') || String(code).includes('auth/wrong-password') || String(code).includes('auth/user-not-found')) {
      return 'Adresse e-mail ou mot de passe incorrect. Vérifiez vos identifiants ou utilisez « Mot de passe oublié ». / Incorrect email or password.';
    }
    if (String(code).includes('auth/too-many-requests')) {
      return 'Too many attempts. Please wait a moment and try again.';
    }
    return rawMessage || 'Authentication failed. Please try again.';
  }

  private async gdRecordCustomerLogin(){
    if(portalFor(window.location.hostname)!=='asset')return;
    const dest=this.route.snapshot.queryParamMap.get('returnUrl')||this.route.snapshot.queryParamMap.get('redirect')||'';
    const owner=gdOwnerDestination(dest);
    await firstValueFrom(this.http.post('/api/me/session',owner?{}:{gdCustomerLogin:true},{headers:await this.session.headers()}));
  }

  private async postLoginRedirect() {
    const portal=portalFor(window.location.hostname);
    const fallback=dedicatedPortalHome(window.location.hostname)??(portal==='owner'?'/locations':'/');
    const requested=this.route.snapshot.queryParamMap.get('returnUrl')||(portal==='asset'?(this.route.snapshot.queryParamMap.get('redirect')||''):this.redirectTo);
    let target=portal==='admin'&&!/^\/(?:platform\/admin(?:[/?#]|$)|admin-access(?:[/?#]|$))/.test(requested||'')?fallback:siteReturn(requested,window.location.hostname,fallback);
    try {
      localStorage.removeItem('redirectAfterLogin');
      sessionStorage.removeItem('redirectAfterLogin');
    } catch {}
    if(gdLoginLoop(target))target=fallback;
    if(target==='/owner/listings'&&this.route.snapshot.queryParamMap.get('gd8OwnerReturn')==='1'&&(portal==='owner'||portal==='local'))target='/owner/dashboard?gdAfter=signup';
    if (/^\/account\/verify-phone\?/.test(target) && new URL(target, location.origin).searchParams.has('customerEntry')) {
      // The verification page resolves the existing handoff and checks whether a phone is required.
      await this.openLoginDestination(target);
      return;
    }
    if (portal === 'asset' && ['/','/contact','/site-client'].includes(target.split(/[?#]/)[0])) {
      await this.openLoginDestination(target);
      return;
    }
    const status=await this.withTimeout(this.session.headers().then(h=>gdPhonePolicy(this.http,h)),15000);
    if(this.gdGone)return;
    if(status.required&&!/^\/account\/verify-phone(?:[/?#]|$)/.test(target)){
      const verificationUrl = this.router.serializeUrl(this.router.createUrlTree(['/account/verify-phone'], {
        queryParams: {returnUrl: target}
      }));
      await this.openLoginDestination(verificationUrl);
      return;
    }
    if(portal!=='asset'&&await this.access.checkPlatformAdmin()){
      target=adminLoginDestination(target);
    }else if(isLegacySpacesUrl(target)||(!requested&&portal==='owner'&&!dedicatedPortalHome(window.location.hostname))){
      await this.access.refresh();
      target=this.access.isOwner?'/owner/dashboard':'/locations';
    }
    await this.openLoginDestination(target);

  }

  async loginWithEmail() {
    let status, user;
    if (this.sending||this.loginForm.invalid) return;
    this.gdTried=true;
    this.gdResumeError='';
    this.sending = true;
    try {
      const v = this.loginForm.value;

      const rememberMe = !!v.rememberme;

      if (rememberMe) {
        localStorage.setItem('rememberLogin', 'true');
        localStorage.setItem('rememberEmail', v.email || '');

      } else {
        localStorage.removeItem('rememberLogin');
        localStorage.removeItem('rememberEmail');
        localStorage.removeItem('rememberPassword');
        localStorage.removeItem('loggedUser');
      }

      [status, user] = await this.withTimeout(
        this.loginSvc.localUtilsSvc.processLogin(String(v.email||'').trim(), v.password, undefined) as Promise<any>,
        20000,
        'Login is taking too long. Please check your connection and try again.'
      ) as any;

      if (!user) {
        throw new Error('Authentication failed. Please try again.');
      }

      this.loginSvc.wnGuest = user;
      this.loginSvc.mainSvc.setLoggedUser(user);
      try {
        sessionStorage.setItem('loggedUser', JSON.stringify(user));
        if (rememberMe) {
          localStorage.setItem('loggedUser', JSON.stringify(user));
        } else {
          localStorage.removeItem('loggedUser');
        }
      } catch {}


      // OPTION: you can fetch the user profile here if you need local state
      // const profile = await this.users.loadProfile(); // depends on your lib

      await this.gdRecordCustomerLogin();
      await this.postLoginRedirect();
    } catch (e: any) {
      const message = this.normalizeAuthError(e);
      if (message === 'EMAIL_NOT_VERIFIED') {
        $('#emailNotVerifiedModal').modal('show');
      } else {
        this.openError(message, 'Connexion impossible');
      }
    } finally {
      this.sending = false;
    }
  }

  async loginWithGoogle() {
    // Keep the Firebase popup promise directly attached to the user's click.
    // Do NOT wrap popup authentication in an application timeout: choosing a
    // Google account can legitimately take more than 20 seconds and racing the
    // popup promise can leave Firebase's popup lifecycle in an inconsistent state.
    if (this.sending) return;
    this.sending = true;
    this.gdTried=true;
    this.closeError();
    try {
      const user = await this.googleSession.signIn();
      this.loginSvc.wnGuest=user;
      this.loginSvc.mainSvc.setLoggedUser(user);
      try{sessionStorage.setItem('loggedUser',JSON.stringify(user));if(localStorage.getItem('rememberLogin')==='true')localStorage.setItem('loggedUser',JSON.stringify(user));else localStorage.removeItem('loggedUser');}catch{}

      await this.gdRecordCustomerLogin();
      await this.postLoginRedirect();
    } catch (e: any) {
      const code = String(e?.code || '');
      console.error('[Google Auth]', { code, message: e?.message, error: e });

      if (code.includes('auth/popup-closed-by-user')) {
        this.openError(
          'The Google sign-in window closed before Firebase received the result. Please try again and keep the Google window open until it returns to GoDirect. If it closes immediately, verify that this site domain is listed in Firebase Authentication > Settings > Authorized domains.',
          'Google sign-in interrupted'
        );
      } else if (code.includes('auth/popup-blocked')) {
        this.openError(
          'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.',
          'Google pop-up blocked'
        );
      } else if (code.includes('auth/unauthorized-domain')) {
        this.openError(
          `This domain (${window.location.hostname}) is not authorized for Firebase Authentication. Add it in Firebase Authentication > Settings > Authorized domains.`,
          'Unauthorized domain'
        );
      } else if (code.includes('auth/operation-not-allowed')) {
        this.openError(
          'Google authentication is not enabled for this Firebase project. Enable Google in Firebase Authentication > Sign-in method.',
          'Google authentication disabled'
        );
      } else if (code.includes('auth/cancelled-popup-request')) {
        this.openError(
          'Another Google sign-in request was already in progress. Please try once more.',
          'Google sign-in interrupted'
        );
      } else {
        this.openError(`${e?.message || 'Google sign-in failed.'}${code ? ` (${code})` : ''}`);
      }
    } finally {
      this.sending = false;
    }
  }

  toggleReset() {
    this.showReset = !this.showReset;
    this.resetSent = false;
    if (!this.resetEmail) this.resetEmail = this.f.email.value || '';
  }

  async sendReset() {
    if (!this.resetEmail || !/.+@.+\..+/.test(this.resetEmail)) {
      this.openError('Enter a valid email to receive a reset link.', 'Password reset');
      return;
    }
    this.resetSending = true;
    try {
      await requestPasswordReset(this.http,this.resetEmail);
      this.resetSent = true;
    } catch (e: any) {
      this.openError(e?.message || 'Failed to send reset email.', 'Password reset');
    } finally {
      this.resetSending = false;
    }
  }
}
