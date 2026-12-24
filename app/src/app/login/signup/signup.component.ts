import {GdAddressComponent} from '../../shared/gd-address.component';
import {ViewChild as GdAddressChild} from '@angular/core';
import {siteReturn} from '../../services/site-return';
import {HttpHeaders as GdHeaders} from '@angular/common/http';
import {gdPhonePolicy} from '../../services/gd-phone-policy';
import { ChangeDetectorRef, ElementRef, ViewChild, inject } from '@angular/core';
import {claim11} from '../../services/preview11';
import {AssetAccessService as AccountAccess11} from '../../services/asset-access.service';
import {watchSignupTab} from '../../services/signup-handoff';
import {signupConfirmation} from '../../services/signup-confirmation';
import type { AbstractControl, ValidatorFn } from '@angular/forms';
import {portalFor} from '../../services/portal-policy';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';
import {GoogleSessionService} from '../../services/google-session.service';import {ServicesService} from 'godigital-lib';
import {LanguageService} from '../../services/language.service';
import {LegalService} from '../../services/legal.service';
import {RegistrationProfileService} from '../../services/registration-profile.service';
import { FormControl } from '@angular/forms';
import { Component } from '@angular/core';
import { FormBuilder, Validators, FormArray, FormGroup } from '@angular/forms';
import {ActivatedRoute,Router } from '@angular/router';

import { createUserWithEmailAndPassword, updateProfile } from 'firebase/auth';

import { StoreDbService, OBJECTNAME } from 'godigital-lib'; // adjust path if needed
import { UtilsService } from 'godigital-lib';

export function registrationRole(value:any):string {return ['assetOwner','boatOwner','owner'].includes(String(value))?'assetOwner':value==='concierge'?'concierge':value==='serviceProvider'?'serviceProvider':'customer';}

type SocialLink = { label: string; url: string };

export function signupPhone(raw:string) {
  return raw.trim().replace(/^00/,'+').replace(/^\+33 *\(0\)/,'+33').replace(/[ .-]/g,'');
}

function signupRule(key:string):ValidatorFn {
  return control=>{
    const raw=String(control.value??'');
    const v=raw.trim();
    if(!v)return raw.length || ['firstname','lastname','legalName'].includes(key)?{blank:true}:null;
    const max=key==='url'?2000:['displayName','legalName'].includes(key)?240:120;
    if(v.length>max)return {tooLong:max};
    if(key==='phone'){
      const phone=signupPhone(v);
      return /^\+[1-9]\d{7,14}$/.test(phone)&&(!phone.startsWith('+33')||/^\+33[1-9]\d{8}$/.test(phone))?null:{phone:true};
    }
    if(key==='url'){
      try{
        const u=new URL(v);
        if(/^https?:\/\//i.test(v)&&!/[\s\\]/.test(v)&&u.hostname.includes('.')&&!u.username&&!u.password)return null;
      }catch{}
      return {url:true};
    }
    if(['firstname','lastname','country'].includes(key)&&
       (!/\p{L}/u.test(v)||!/^[-\p{L}\p{M}\p{Zs}.'’ʼ‐‑–·()&]+$/u.test(v)))return {letters:true};
    if(key==='legalName'&&v.length<2)return {shortName:true};
    return /[\p{L}\p{N}]/u.test(v)?null:{text:true};
  };
}

@Component({
  standalone: false,
  selector: 'app-signup',
  templateUrl: './signup.component.html',
  styleUrls: ['./signup.component.css'],
  styles:[`
   :host form input.ng-invalid:not([disabled]),:host form select.ng-invalid:not([disabled]),:host form textarea.ng-invalid:not([disabled]){
     border:1.5px solid #b42318!important;box-shadow:inset 0 0 0 1px #b42318!important;background-color:#fff6f5!important
   }
   :host form input[type=checkbox].ng-invalid:not([disabled]){outline:2px solid #b42318;outline-offset:2px}
   :host form label:has(input.ng-invalid),:host form label:has(select.ng-invalid),:host .signature11{color:#a32118!important}
   :host .signature11{display:block;font-size:.9rem;line-height:1.4;margin:.35rem 0;text-transform:none}
   :host form input.ng-valid + .signature11{display:none}
  `],
})
export class SignupComponent {
 @GdAddressChild(GdAddressComponent) gdAddress7?:GdAddressComponent;

  gdSignupPlace:any={};
  private gdDirectorySignupData(profile:any){
    const target=this.route.snapshot.queryParamMap.get('returnUrl')||'';
    const customerEntry=target.startsWith('/account/verify-phone?')
      ? new URLSearchParams(target.slice(target.indexOf('?')+1)).get('customerEntry') : null;
    return {...profile,gdAccountSignup:true,customerEntry};
  }

  legalCatalog:any;legalLabels:any={};legalError='';private legalLoad=0;private legalLanguageSub:any;
  get customerRegistration(){return registrationRole(this.form?.get('role')?.value)==='customer';}
  legalLoading=false;
  submitted=false;
  signupStatus='';
  signupError='';
  get legalSubmitMessage(){
    if(this.legalCatalog?.accepting)return '';
    return this.legalLoading?this.legalLoadingText:(this.legalError||this.copy(
      'Les conditions ne sont pas disponibles. Rechargez-les avant de continuer.',
      'The terms are unavailable. Reload them before continuing.'));
  }

  private copy(fr:string,en:string){return this.legalLanguage.currentLanguage==='fr'?fr:en;}
  private gdEditedSignature=false;
  get gdSignaturePrompt(){
    return this.copy('Signature des conditions générales · Retapez votre prénom puis votre nom','Sign the terms · Retype your first and last names');
  }
  get gdSignedInForm():boolean {
    // All registrations require the full name.
    const field=this.form.get('legalName');
    const norm=(value:unknown)=>String(value??'').normalize('NFC').trim().replace(/\s+/g,' ').replace(/[’ʼ]/g,"'").toLowerCase();
    const first=norm(this.form.get('firstname')?.value),last=norm(this.form.get('lastname')?.value);
    return (this.customerRegistration?this.gdEditedSignature:field?.dirty===true) && !!field?.enabled && field.valid && /\p{L}/u.test(first) && /\p{L}/u.test(last) && norm(field.value)===first+' '+last;
  }
  gdSignatureInput(event:Event){
    const type=(event as InputEvent).inputType;
    this.gdEditedSignature=type!=='insertReplacementText' && !!(event.target as HTMLInputElement)?.value;
  }
  private gdConfirmTerms(){
    if(!this.gdSignedInForm||!this.legalCatalog?.accepting||this.form.value.adultConfirmed!==true||this.form.value.acceptTerms!==true){
      this.form.markAllAsTouched();
      if(!this.gdSignedInForm && typeof document!=='undefined')document.getElementById('legalName')?.focus();
      return false;
    }
    return true;
  }
  async loadLegal(){
    const request=++this.legalLoad;
    this.legalCatalog=null;this.legalError='';this.legalLoading=true;this.gdEditedSignature=false;
    for(const key of ['legalName','adultConfirmed','acceptTerms']){
      this.form.get(key)?.reset({value:key==='legalName'?'':false,disabled:false},{emitEvent:false});
    }
    try{
      const catalog=await this.legal.catalog(registrationRole(this.form.get('role')?.value));
      if(request!==this.legalLoad)return;
      this.legalCatalog=catalog;
      this.legalLabels=catalog.labels||{};
      if(!catalog.accepting)this.legalError=this.copy(
        'Les conditions de ce rôle ne sont pas publiées. L’inscription est indisponible pour le moment.',
        'The terms for this role have not been published. Registration is currently unavailable.');
    }catch{
      if(request===this.legalLoad)this.legalError=this.copy(
        'Impossible de charger les conditions. Réessayez.',
        'Unable to load the terms. Please try again.');
    }finally{if(request===this.legalLoad)this.legalLoading=false;}
  }
  photoError='';
  get removePhotoText(){return this.copy('Continuer sans photo','Continue without photo');}
  fieldError(a:AbstractControl){
    if(!a.invalid||!(a.dirty||a.touched))return '';
    const e=a.errors||{};
    if(e['signatureMismatch'])return this.copy('Retapez le prénom puis le nom indiqués en haut du formulaire.','Retype the first and last names entered above.');
    if(e['duplicate'])return this.copy('Cette adresse possède déjà un compte.','This email is already registered.');
    if(e['required']&&a===this.form.get('acceptTerms'))return this.legalLabels.required;
    if(e['required']&&a===this.form.get('adultConfirmed'))return this.copy('Confirmez votre majorité.','Confirm that you are an adult.');
    if(e['required']||e['blank'])return this.copy('Champ obligatoire.','Required field.');
    if(e['tooLong'])return this.copy(e['tooLong']+' caractères maximum.',e['tooLong']+' characters maximum.');
    if(e['phone'])return this.copy('Utilisez le format international, ex. +33 6 12 34 56 78.','Use international format, e.g. +33 6 12 34 56 78.');
    if(e['url'])return this.copy('Entrez un lien complet, ex. https://instagram.com/alegria.','Enter a complete link, e.g. https://instagram.com/alegria.');
    if(e['letters'])return this.copy('Utilisez des lettres, sans chiffres.','Use letters without numbers.');
    if(e['shortName'])return this.copy('Saisissez au moins deux caractères.','Enter at least two characters.');
    if(a===this.form.get('password'))return this.copy('Choisissez au moins 6 caractères, sans utiliser uniquement des espaces.','Use at least 6 characters, not just spaces.');
    if(a===this.form.get('email'))return this.copy('Adresse invalide. Exemple : nom@domaine.fr','Invalid address. Example: name@example.com');
    if(e['role'])return this.copy('Sélectionnez un rôle disponible.','Select an available role.');
    return this.copy('Saisie invalide.','Invalid entry.');
  }
  private focusError(){
    setTimeout(()=>document.querySelector<HTMLElement>('.gd-signup-invalid')?.focus(),0);
  }
  get missingFields():string[]{
    const fields:[string,string,string][]=[
      ['firstname','Prénom','First name'],['lastname','Nom','Last name'],
      ['email','Adresse e-mail valide','Valid email address'],['password','Mot de passe (6 caractères minimum)','Password (at least 6 characters)'],
      ['country','Pays','Country'],['displayName','Nom public','Public name'],['phone','Téléphone','Phone'],['socialnetwork','Liens sociaux','Social links'],['role','Rôle','Role'],['legalName','Signature','Signature'],
      ['adultConfirmed','Confirmation de la majorité','Confirm you are an adult'],['acceptTerms','Acceptation des conditions','Accept the terms']
    ];
    return fields.filter(([key])=>this.form.get(key)?.invalid).map(([,fr,en])=>this.copy(fr,en));
  }
  get signatureLabel(){
    return this.gdSignaturePrompt;
  }
  private checkSignature():ValidatorFn {
    return control=>{
      if(!control.value)return null; // signupRule handles blank signatures
      const norm=(s:string)=>String(s||'').normalize('NFC').trim().replace(/\s+/g,' ').replace(/[’ʼ]/g,"'").toLowerCase();
      const first=norm(this.form.get('firstname')?.value), last=norm(this.form.get('lastname')?.value);
      return first&&last&&norm(control.value)===first+' '+last?null:{signatureMismatch:true};
    };
  }
  get phoneHint(){return this.copy(
    'Le téléphone est facultatif. Si vous indiquez un numéro, vous devrez le confirmer avec un code reçu par SMS.',
    'Your phone number is optional. If you enter one, you must confirm it using a code sent by SMS.');}
  get phoneLabel(){
    if(this.customerRegistration)return this.copy('Téléphone de contact (facultatif)','Contact phone (optional)');
    return this.copy('Téléphone (vérification par SMS après l’inscription)','Phone (verified by SMS after registration)');}
  get formHelp(){return this.copy('À compléter :','Please complete:');}
  get legalLoadingText(){return this.copy('Chargement des conditions…','Loading terms…');}
  get retryLegalText(){return this.copy('Recharger les conditions','Reload terms');}
  publishIntent=false;
  private gd8OwnerSignup=false;
  private gd8ChooseRole(value:unknown){
    this.publishIntent=this.gd8OwnerSignup=registrationRole(value)==='assetOwner';
  }
  roles:Array<{id:string,labelKey:string}>=[];
  async ngOnInit():Promise<void>{
  
  const params=this.route.snapshot.queryParamMap;
  const explicitRole=params.get('role');
  this.publishIntent=explicitRole ? registrationRole(explicitRole)==='assetOwner' : params.get('returnUrl')==='/owner/listings';
  try{this.roles=await this.registrationProfile.roles();this.form.get("role")?.updateValueAndValidity({emitEvent:false});if((explicitRole==='concierge'||(!explicitRole&&params.get('returnUrl')==='/concierge'))&&this.roles.some(r=>r.id==='concierge'))this.form.patchValue({role:'concierge'});else if(this.publishIntent&&this.roles.some(r=>r.id==='assetOwner'))this.form.patchValue({role:'assetOwner'});}catch{this.error='Le catalogue des rôles est indisponible. Réessayez.';}
  for(const key of ['firstname','lastname']){
    this.form.get(key)?.valueChanges.subscribe(()=>this.form.get('legalName')?.updateValueAndValidity({emitEvent:false}));
  }
  this.form.get('role')?.valueChanges.subscribe(()=>{void this.loadLegal();});
  for(const key of ['firstname','lastname']){
    this.form.get(key)?.valueChanges.subscribe(()=>{
      // Name changes invalidate the previous signature for every role.
      this.gdEditedSignature=false;
      this.form.get('legalName')?.reset('',{emitEvent:false});
      this.form.get('acceptTerms')?.reset(false,{emitEvent:false});
    });
  }
  this.legalLanguageSub=this.legalLanguage.language$.subscribe(()=>{void this.loadLegal();});
  if(!this.legalLoad)void this.loadLegal();
  }

  private stopSignupTab=()=>{};
  ngOnDestroy(){this.stopSignupTab();this.legalLanguageSub?.unsubscribe();this.legalLoad++;}
  socialControl(index: number, key: 'label' | 'url'): FormControl {
    return this.socials.at(index).get(key) as FormControl;
  }
  onPhotosInput(event: Event): void {
    const input=event.target as HTMLInputElement;
    this.photoError='';
    void this.onPhotosSelected(input.files).then(()=>{if(this.photoError)input.value='';});
  }

  emailActionWarning='';
  sending = false;
  success = false;                // shown only for email/password flow
  error?: string;                 // non-modal errors (rare)
  // --- modal state ---
  showErrorModal = false;
  errorModalTitle = 'Authentication failed';
  errorModalMessage = 'Something went wrong. Please try again.';

  showSuccessModal = false;
  successModalTitle = 'Account created successfully';
  successModalMessage = 'Your account has been created. Please check your inbox and your Junk/Spam folder if a password setup or validation email was sent, then sign in.';

  form: FormGroup;
  photoUrls: string[] = [];

  /** If true & role is owner/provider, redirect to Stripe Connect after signup */

  constructor(
    private fb: FormBuilder,
    private storeDb: StoreDbService,
    private http: HttpClient,
    public utilSvc: UtilsService,
    private router: Router,
    private registrationProfile:RegistrationProfileService,
    private legal:LegalService,
    private legalLanguage:LanguageService,
    private route:ActivatedRoute,
    private googleSession:GoogleSessionService,private mainSvc:ServicesService
  ) {
    this.form = this.fb.group({
      email: ['', [Validators.required, Validators.email, Validators.pattern(/^[^@\s]+@[^@\s]+\.[^@\s.]+$/)]],
      password: ['', [Validators.required, Validators.minLength(6), Validators.pattern(/\S/)]],

      firstname: ['', signupRule('firstname')],
      lastname: ['', signupRule('lastname')],
      displayName: ['', signupRule('displayName')],
      phone: ['', signupRule('phone')],
      country: ['', signupRule('country')],

      role: ['customer', [Validators.required, (a:AbstractControl)=>this.roles.some(r=>r.id===a.value)?null:{role:true}]],

      socialnetwork: this.fb.array<ReturnType<typeof this.newSocial>>([]),

      acceptTerms: [false, Validators.requiredTrue],
      legalName: ['', [signupRule('legalName'),this.checkSignature()]],
      adultConfirmed: [false, Validators.requiredTrue],
    });
  }

  // ---------- helpers
  get f() { return this.form.controls; }
  get socials() { return this.form.get('socialnetwork') as FormArray; }
  newSocial() { return this.fb.group({ label: ['',signupRule('label')], url: ['', [Validators.required,signupRule('url')]] }); }

  addSocial() { if(this.socials.length>=20)return; this.socials.push(this.newSocial()); }
  removeSocial(i: number) { this.socials.removeAt(i); }

  private firebaseUser():any {const db:any=this.storeDb;return db.firebaseauth?.currentUser||db.firebaseAuth?.currentUser||db.auth?.currentUser||null;}
  // ---------- modal controls
  openErrorModal(message: string, title = 'Authentication failed') {
    this.errorModalTitle = title;
    this.errorModalMessage = message || 'Something went wrong. Please try again.';
    this.showErrorModal = true;
  }
  closeErrorModal() {
    this.showErrorModal = false;
  }

  @ViewChild('gdSignupDialog',{static:true}) gdSignupDialog!:ElementRef<HTMLDialogElement>;
  private gdChanges=inject(ChangeDetectorRef);private access11=inject(AccountAccess11);
  private gdPendingTerms='';
  openSuccessModal(message?: string, title = 'Account created successfully') {
    this.successModalTitle = title;
    this.successModalMessage = message || 'Your account has been created successfully. Please sign in to continue.';
    this.showSuccessModal = true;
    this.gdChanges.detectChanges();
    const dialog=this.gdSignupDialog.nativeElement;
    if(!dialog.open)dialog.showModal();
  }

  get gdSpamHint(){return this.copy('Pensez à vérifier vos courriers indésirables.','Please check your spam folder too.');}
  get gdContinue(){return this.verificationBusy?this.copy('Patientez…','Please wait…'):this.copy('J’ai confirmé mon adresse','I’ve confirmed my email');}
  gdMailSent=false;
  private gdConfirmationText(status:string){
    this.gdMailSent=status==='sent';
    const address=String(this.firebaseUser()?.email||'');
    return this.gdMailSent
      ? this.copy('Un e-mail de vérification a été envoyé'+(address?' à '+address:'')+'. Ouvrez le lien reçu et continuez dans le nouvel onglet. Si celui-ci reste ouvert, vous pourrez le fermer après confirmation.',
                  'A verification email has been sent'+(address?' to '+address:'')+'. Follow the email link and continue in the new tab. If this tab stays open, you can close it after confirmation.')
      : this.copy('Votre adresse e-mail est déjà vérifiée.','Your email address is already verified.');
  }
  private async gdCheckSignupEmail():Promise<boolean>{
    const user=this.firebaseUser();
    this.verificationBusy=true;
    try{
      if(!user?.uid || (this.gdImmediateUid && user.uid!==this.gdImmediateUid))throw Error();
      await user.reload();
      if(this.firebaseUser()?.uid!==user.uid)throw Error();
      if(user.emailVerified!==true){
        this.successModalMessage=this.copy(
          'Votre adresse n’est pas encore confirmée. Cliquez sur le lien reçu par e-mail, puis revenez ici pour continuer.',
          'Your email is still unconfirmed. Follow the link in your inbox, then return here to continue.');
        this.verificationRetry=true;
        return false;
      }
      await user.getIdToken(true);
      if(this.firebaseUser()?.uid!==user.uid)throw Error();
      return true;
    }catch{
      this.successModalMessage=this.copy('Vérification impossible. Réessayez ou reconnectez-vous avec le compte créé.','Could not check your email. Retry or sign in again with the new account.');
      return false;
    }finally{
      this.verificationBusy=false;
      this.gdChanges.markForCheck();
    }
  }
  async closeSuccessModal() {
    if(this.verificationBusy || !this.showSuccessModal || !await this.gdCheckSignupEmail())return;

    if(this.verificationBusy || !this.showSuccessModal)return;
    this.stopSignupTab();this.showSuccessModal = false;
    this.gdSignupDialog.nativeElement.close();
    if(this.gdPendingTerms){
      const requested=this.route.snapshot.queryParamMap.get('returnUrl');
      const returnUrl=this.gd8OwnerSignup?'/account/verify-phone?returnUrl=%2Fowner%2Fdashboard%3FgdAfter%3Dsignup':requested?.startsWith('/account/verify-phone?')?requested:'/account/verify-phone';
      void this.router.navigate(['/account/accept-terms'],{queryParams:{role:this.gdPendingTerms,returnUrl}});
      return;
    }
    void this.openPhoneVerification();
  }

  private gdLocalSignupTarget(raw:string|null):string{
    const path=siteReturn(raw,location.hostname,'/');
    const url=new URL(path,location.origin);
    if(url.origin!==location.origin || !/^\/(?:$|(?:messages|account\/(?:profile|bookings|ratings)|boat|car|property|parking|pool)(?:\/|$))/.test(url.pathname))return '/';
    return url.pathname+url.search+url.hash;
  }

  private async openPhoneVerification(emailSent=false) {
    const originalTarget=this.gd8OwnerSignup?'/owner/dashboard?gdAfter=signup':this.route.snapshot.queryParamMap.get('returnUrl');
    const requested=!this.gd8OwnerSignup && portalFor(location.hostname)==='asset' && this.customerRegistration
      ? this.gdLocalSignupTarget(originalTarget) : originalTarget;
    if(requested?.startsWith('/account/verify-phone?')&&new URL(requested,location.origin).searchParams.has('customerEntry')){
      await this.router.navigateByUrl(requested,{replaceUrl:true});
      return;
    }
    const fallback=this.publishIntent?'/owner/dashboard?gdAfter=signup':'/account/profile';
    const current=this.firebaseUser();
    if(current?.getIdToken){
      try{
        const token=await current.getIdToken();
        const policy=await gdPhonePolicy(this.http,new GdHeaders({Authorization:'Bearer '+token}));
        if(policy.phoneVerificationOptional===true){
          const safe=siteReturn(requested,location.hostname,'/account/profile');
          const dest=this.gd8OwnerSignup?'/owner/dashboard?gdAfter=signup':/^\/owner(?:[;/?#]|$)/i.test(safe)?'/locations':safe;
          const returnUrl=dest.split(/[?#]/)[0]==='/account/verify-phone'?'/account/profile':dest;
          if(policy.required){
            await this.router.navigate(['/account/verify-phone'],{queryParams:{returnUrl},replaceUrl:true});
          }else await this.router.navigateByUrl(returnUrl,{replaceUrl:true});
          return;
        }
      }catch{ /* The verification component can retry the same authenticated check. */ }
    }
    await this.router.navigate(['/account/verify-phone'],{
      queryParams:{returnUrl:requested||fallback,emailSent:emailSent?'1':null},replaceUrl:true
    });
  }

  // ---------- uploads
  async onPhotosSelected(files: FileList | null) {
    this.photoUrls = [];
    const file = files?.[0];
    if (!file) return;
    this.sending = true;
    try {
      if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 8000000) throw Error('invalid_avatar');
      const bitmap = await createImageBitmap(file);
      try {
        const side=Math.min(bitmap.width,bitmap.height), canvas=document.createElement('canvas');
        canvas.width=canvas.height=256;
        const ctx=canvas.getContext('2d');
        if(!ctx||!side)throw Error('invalid_avatar');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,256,256);
        ctx.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,256,256);
        this.photoUrls=[canvas.toDataURL('image/jpeg',0.75)];
      } finally {bitmap.close();}
    } catch {
      this.photoError=this.copy('Choisissez une image JPEG, PNG ou WebP de 8 Mo maximum.','Choose a JPEG, PNG or WebP up to 8 MB.');
    } finally {this.sending=false;}
  }

  private async saveSelectedAvatar(uid:string):Promise<string> {
    const photo=this.photoUrls[0];
    if(!photo)return '';
    try {
      const user=this.firebaseUser();
      if(user?.uid!==uid||!user?.getIdToken)throw Error('authentication_required');
      await firstValueFrom(this.http.put('/api/me/avatar',{source:'upload',photo},{headers:{Authorization:'Bearer '+await user.getIdToken()}}));
      return '';
    }catch{
      return this.legalLanguage.currentLanguage==='fr'
        ? 'Compte créé. La photo n’a pas été enregistrée ; tu peux la réessayer dans Compte → Profil.'
        : 'Account created. The photo could not be saved; you can retry from Account → Profile.';
    }
  }

  verificationRetry=false;
  verificationBusy=false;
  get verificationRetryText(){return this.copy('Renvoyer le mail de confirmation','Resend confirmation email');}
  private async sendVerificationEmail(user=this.firebaseUser()){
    return signupConfirmation(this.http,user,this.legalLanguage.currentLanguage,this.gd8OwnerSignup);
  }
  private async gd8SendSignupEmail(user:any):Promise<string>{
      let emailMessage='';
      this.signupStatus=this.copy('Envoi du mail de confirmation…','Sending your confirmation email…');
      try{
        emailMessage=this.gdConfirmationText(await this.gdImmediateVerification(user));
      }catch{
        this.verificationRetry=true;
        emailMessage=this.copy('L’envoi du mail de vérification a échoué. Utilisez le bouton de renvoi.','Verification email failed. Use the resend button.');
      }
      return emailMessage;
  }
  private gdImmediateUid='';
  private async gdImmediateVerification(user:any){
    if(!user?.uid||user.uid!==this.gdImmediateUid)throw Error('authentication_changed');
    return this.sendVerificationEmail(user);
  }
  async retryVerification(){
    if(this.verificationBusy)return;
    this.verificationBusy=true;
    try{
      const result=this.gdImmediateUid ? await this.gdImmediateVerification(this.firebaseUser()) : await this.sendVerificationEmail();
      this.successModalMessage=this.gdConfirmationText(result);
      this.verificationRetry=false;
      if(!this.gdPendingTerms)this.successModalTitle=this.copy('Compte créé','Account created');
    }catch{
      this.successModalMessage=this.copy('Le mail n’a pas pu être envoyé. Attendez deux minutes avant de réessayer.','Could not send the email. Wait two minutes before retrying.');
    }finally{this.verificationBusy=false;this.gdChanges.markForCheck();}
  }

  // ---------- email/password signup
  async signupWithEmail() {
    if(this.sending)return;
    this.submitted=true;
    if(this.gdAddress7?.invalid){this.error=this.copy('Vérifiez votre adresse ou laissez les champs vides.','Check your address or leave it blank.');return;}
    const gdInput7={...this.gdSignupPlace};
    const gdFields7=gdInput7.address?.trim()?{address:gdInput7.address.trim(),city:gdInput7.city.trim(),postcode:gdInput7.postcode.trim()}:{};
    if(!this.gdConfirmTerms())return;
    this.verificationRetry=false;
    this.signupError='';
    this.signupStatus='';
    this.error = undefined;
    this.success = false;
    if (this.photoError||this.form.invalid||!this.legalCatalog?.accepting) {this.form.markAllAsTouched();this.focusError();return;}

    this.sending = true;
    this.signupStatus=this.copy('Création du compte…','Creating your account…');
    let createdUid:string|undefined;
    this.gdImmediateUid='';
    this.gdMailSent=false;
    let emailMessage='';
    try {
      const v = this.form.value, signedCatalog=this.legalCatalog;

      const displayName =
        (v.displayName || '').trim() ||
        `${(v.firstname || '').toString().trim()} ${(v.lastname || '').toString().trim()}`.trim();

      // 1) create auth user
      this.emailActionWarning='';
      const db:any=this.storeDb,auth=db.firebaseauth||db.firebaseAuth||db.auth;
      if(!auth)throw Error(this.copy('Authentification en cours de chargement. Réessayez.','Authentication is still loading. Please retry.'));
      const credential=await (typeof auth.createUserWithEmailAndPassword==='function'
        ? auth.createUserWithEmailAndPassword(v.email.trim(),v.password)
        : createUserWithEmailAndPassword(auth,v.email.trim(),v.password));
      const user=credential.user,uid=user?.uid;
      if(!uid)throw Error('account_creation_failed');
      createdUid=uid;
      this.gdImmediateUid=uid;
      this.gd8ChooseRole(v.role);
      // A new owner's return link depends on the persisted profile.
      if(!this.gd8OwnerSignup)emailMessage=await this.gd8SendSignupEmail(user);
      try{
        if(typeof user.updateProfile==='function')await user.updateProfile({displayName});
        else await updateProfile(user,{displayName});
      }catch{/* GoDirect saves displayName in the application profile below. */}
      this.signupStatus=this.copy('Enregistrement du profil…','Saving your profile…');

      // 2) profile
      const now = Date.now();
      const profile = {
        userId: uid,
        firstname: v.firstname,
        lastname: v.lastname,
        country: (v.country || '').trim(), ...gdFields7,
        stripeAccountId: '',
        stripeAccountStatus: '',
        email: v.email,
        phone: signupPhone(v.phone || '') || '',
        role: registrationRole(v.role),
        photos: [],
        socialnetwork: (v.socialnetwork || []).map((s: any) => ({
          label: (s.label || '').trim(),
          url: (s.url || '').trim(),
        })) as SocialLink[],
        emailverified: false,
        state: 'active',
        displayName: displayName,
        createdTS: now,
        modifiedTS: now,
        photoURL: '',
        provider: 'firebase',
      };

      await this.legal.accept(signedCatalog,v.legalName,v.adultConfirmed);

      // 3) save to RTDB
      const gd8Saved=await this.registrationProfile.save(this.gdDirectorySignupData(profile),true);
      this.access11.setAccountProfile11(uid,profile);
      if(this.gd8OwnerSignup){
        this.gd8ChooseRole(gd8Saved?.role??profile.role);
        if(this.gd8OwnerSignup)claim11(this.route.snapshot.queryParamMap.get('preview11'),uid);
        emailMessage=await this.gd8SendSignupEmail(user);
      }
      const avatarWarning=await this.saveSelectedAvatar(uid);
      if(avatarWarning)this.emailActionWarning=[this.emailActionWarning,avatarWarning].filter(Boolean).join(' ');

      this.success = true;
      this.submitted=false;
      this.socials.clear();
      this.form.reset({ role: 'customer', acceptTerms: false,adultConfirmed:false });
      this.photoUrls = [];
      this.openSuccessModal(
        [emailMessage,this.emailActionWarning].filter(Boolean).join(' '),
        this.copy('Compte créé','Account created')
      );
      this.stopSignupTab();
      this.stopSignupTab=watchSignupTab(uid,()=>this.firebaseUser(),
        ()=>this.showSuccessModal&&!this.gdPendingTerms&&!this.verificationBusy,
        ()=>{
          this.gdMailSent=false;
          this.verificationRetry=false;
          this.successModalTitle=this.copy('E-mail confirmé','Email verified');
          this.successModalMessage=this.copy('Continuez dans le nouvel onglet GoDirect. Vous pouvez fermer celui-ci.','Continue in the new GoDirect tab. You can close this one.');
          this.gdChanges.markForCheck();
        });

    } catch (e: any) {
      if(!createdUid && ['auth/email-already-in-use','auth/invalid-email','auth/weak-password'].includes(e?.code)){
        const control=this.form.get(e.code==='auth/weak-password'?'password':'email');
        control?.setErrors(e.code==='auth/email-already-in-use'?{duplicate:true}:{format:true});
        control?.markAsTouched();this.focusError();
      }
      if(createdUid){
        if(this.gd8OwnerSignup&&!emailMessage)emailMessage=await this.gd8SendSignupEmail(this.firebaseUser());
        const status=Number(e?.status)||0;
        console.warn('[GoDirect signup profile]',status);
        if(status===428)this.gdPendingTerms=e?.error?.requiredRole||'customer';
        const reason=status===428
          ?this.copy('Les conditions doivent être acceptées pour finaliser le profil.','Accept the terms to finish setting up your profile.')
          :this.copy('Profil incomplet. Reconnectez-vous pour terminer.','Profile incomplete. Sign in again to finish.');
        this.signupError=reason;
        this.openSuccessModal(emailMessage+' '+reason,this.copy('Profil à finaliser','Finish setting up your profile'));
        return;
      }
      this.signupError=e?.code==='auth/email-already-in-use'
          ? this.copy('Cette adresse possède déjà un compte. Connectez-vous ou utilisez Mot de passe oublié.','This email already has an account. Sign in or reset your password.')
          : e?.message||this.copy('La création du compte a échoué.','Could not create the account.');
    } finally {
      this.signupStatus='';
      this.sending = false;
    }
  }

  // ---------- Google signup (IMMEDIATE REDIRECT TO HOME)
  async signupWithGoogle() {
    if(this.sending)return;
    this.submitted=true;
    if(this.gdAddress7?.invalid){this.error=this.copy('Vérifiez votre adresse ou laissez les champs vides.','Check your address or leave it blank.');return;}
    const gdInput7={...this.gdSignupPlace};
    const gdFields7=gdInput7.address?.trim()?{address:gdInput7.address.trim(),city:gdInput7.city.trim(),postcode:gdInput7.postcode.trim()}:{};
    if(!this.gdConfirmTerms())return;
    this.gdImmediateUid='';
    const keys=['role','country','displayName','phone','socialnetwork','legalName','adultConfirmed','acceptTerms','firstname','lastname'];
    const bad=keys.filter(k=>this.form.get(k)?.invalid && (!['firstname','lastname'].includes(k)||this.form.get(k)?.value));
    if(bad.length||this.photoError){bad.forEach(k=>this.form.get(k)?.markAllAsTouched());this.focusError();return;}
    if((!this.legalCatalog?.accepting||!this.form.value.acceptTerms||!this.form.value.adultConfirmed||this.form.get('legalName')?.invalid)){this.form.markAllAsTouched();return;}
    this.error = undefined;
    this.sending = true;

    try {
      const v = this.form.value, signedCatalog=this.legalCatalog;
      const user = await this.googleSession.signIn();
      const uid = user.userId;
      const now = Date.now();

      const displayName = (v.displayName || user.displayName || '').trim();
      const firstname = v.firstname || (displayName.split(' ')[0] || '');
      const lastname = v.lastname || (displayName.split(' ').slice(1).join(' ') || '');
      const role = ['assetOwner','boatOwner','owner','concierge','admin'].includes(String(user.role)) ? user.role : registrationRole(v.role);

      const profile = {
        userId: uid,
        firstname,
        lastname,
        country: (v.country || '').trim(), ...gdFields7,
        stripeAccountId: '',
        stripeAccountStatus: '',
        email: user.email || v.email || '',
        phone: signupPhone(v.phone || '') || user.phone || '',
        role,
        photos: user.photoURL ? [user.photoURL] : [],
        socialnetwork: (v.socialnetwork || []).map((s: any) => ({
          label: (s.label || '').trim(),
          url: (s.url || '').trim(),
        })) as SocialLink[],
        emailverified: !!user.emailverified,
        state: 'active',
        displayName,
        createdTS: now,
        modifiedTS: now,
        photoURL: (user.photoURL || ''),
        provider: 'google',
      };

      {this.gd8ChooseRole(role);const catalog=await this.legal.catalog(registrationRole(role));
      if(catalog.bundleHash!==signedCatalog?.bundleHash){await this.router.navigate(['/account/accept-terms'],{queryParams:{role:catalog.role,returnUrl:this.gd8OwnerSignup?'/account/verify-phone?returnUrl=%2Fowner%2Fdashboard%3FgdAfter%3Dsignup':'/account/verify-phone'}});return;}
      await this.legal.accept(catalog,v.legalName,v.adultConfirmed);}
      const savedProfile=await this.registrationProfile.save(this.gdDirectorySignupData(profile));this.gd8ChooseRole(savedProfile?.role??role);this.mainSvc.setLoggedUser(savedProfile);this.access11.setAccountProfile11(uid,profile);
      if(this.gd8OwnerSignup)claim11(this.route.snapshot.queryParamMap.get('preview11'),uid);
      let googleMessage='';
      this.gdMailSent=false;
      this.verificationRetry=false;
      if(savedProfile?.emailverified!==true){
        try{
          const result=await this.sendVerificationEmail();
          if(result==='sent')googleMessage=this.gdConfirmationText(result);
        }
        catch{
          this.verificationRetry=true;
          this.openSuccessModal(this.copy('Envoi du mail impossible. Réessayez ici ou depuis votre profil.','Email could not be sent. Retry here or from your profile.'));
          return;
        }
      }
      const avatarWarning=await this.saveSelectedAvatar(uid);
      if(avatarWarning||googleMessage){
        this.openSuccessModal([googleMessage,avatarWarning].filter(Boolean).join(' '),this.copy('Compte créé','Account created'));
        return;
      }

      if(this.publishIntent)try{sessionStorage.removeItem('redirectAfterLogin');}catch{}
      await this.openPhoneVerification();
    } catch (e: any) {
      this.openErrorModal(e?.message || 'Google sign-in failed.');
    } finally {
      this.sending = false;
    }
  }
}
