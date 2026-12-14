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
})
export class SignupComponent {
  legalCatalog:any;legalLabels:any={};legalError='';private legalLoad=0;private legalLanguageSub:any;
  get customerRegistration(){return registrationRole(this.form?.value.role)==='customer';}
  legalLoading=false;
  submitted=false;
  signupStatus='';
  signupError='';
  get legalSubmitMessage(){
    if(this.customerRegistration||this.legalCatalog?.accepting)return '';
    return this.legalLoading?this.legalLoadingText:(this.legalError||this.copy(
      'Les conditions ne sont pas disponibles. Rechargez-les avant de continuer.',
      'The terms are unavailable. Reload them before continuing.'));
  }

  private copy(fr:string,en:string){return this.legalLanguage.currentLanguage==='fr'?fr:en;}
  async loadLegal(){
    const request=++this.legalLoad, customer=this.customerRegistration;
    this.legalCatalog=null;
    this.legalError='';
    this.legalLoading=!customer;
    for(const key of ['legalName','adultConfirmed','acceptTerms']){
      const control=this.form.get(key);
      if(customer)control?.disable({emitEvent:false});else control?.enable({emitEvent:false});
    }
    if(customer)return;
    this.form.patchValue({acceptTerms:false});
    try{
      const catalog=await this.legal.catalog(registrationRole(this.form.value.role));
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
      ['country','Pays','Country'],['displayName','Nom public','Public name'],['phone','Téléphone','Phone'],['socialnetwork','Liens sociaux','Social links'],['role','Rôle','Role'],['legalName','Nom du signataire (2 caractères minimum)','Signer name (at least 2 characters)'],
      ['adultConfirmed','Confirmation de la majorité','Confirm you are an adult'],['acceptTerms','Acceptation des conditions','Accept the terms']
    ];
    return fields.filter(([key])=>this.form.get(key)?.invalid).map(([,fr,en])=>this.copy(fr,en));
  }
  get phoneLabel(){
    if(this.customerRegistration)return this.copy('Téléphone de contact (facultatif)','Contact phone (optional)');
    return this.copy('Téléphone (vérification par SMS après l’inscription)','Phone (verified by SMS after registration)');}
  get formHelp(){return this.copy('À compléter :','Please complete:');}
  get legalLoadingText(){return this.copy('Chargement des conditions…','Loading terms…');}
  get retryLegalText(){return this.copy('Recharger les conditions','Reload terms');}
  publishIntent=false;
  roles:Array<{id:string,labelKey:string}>=[];
  async ngOnInit():Promise<void>{
  if(portalFor(location.hostname)==='asset'){
   const returnUrl=this.route.snapshot.queryParamMap.get('returnUrl')||'/';
   location.replace('/api/customer-entry/start?'+new URLSearchParams({mode:'signup',returnUrl}));
   return;
  }
  this.publishIntent=this.route?.snapshot.queryParamMap.get('returnUrl')==='/owner/listings';try{this.roles=await this.registrationProfile.roles();this.form.get("role")?.updateValueAndValidity({emitEvent:false});if(this.route.snapshot.queryParamMap.get('returnUrl')==='/concierge'&&this.roles.some(r=>r.id==='concierge'))this.form.patchValue({role:'concierge'});else if(this.publishIntent&&this.roles.some(r=>r.id==='assetOwner'))this.form.patchValue({role:'assetOwner'});}catch{this.error='Le catalogue des rôles est indisponible. Réessayez.';}this.legalLanguageSub=this.legalLanguage.language$.subscribe(()=>{void this.loadLegal();});this.form.get('role')?.valueChanges.subscribe(()=>{void this.loadLegal();});}

  ngOnDestroy(){this.legalLanguageSub?.unsubscribe();this.legalLoad++;}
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
      legalName: ['', signupRule('legalName')],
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

  openSuccessModal(message?: string, title = 'Account created successfully') {
    this.successModalTitle = title;
    this.successModalMessage = message || 'Your account has been created successfully. Please sign in to continue.';
    this.showSuccessModal = true;
  }

  closeSuccessModal() {
    this.showSuccessModal = false;
    void this.openPhoneVerification();
  }

  private async openPhoneVerification(emailSent=false) {
    const requested=this.route.snapshot.queryParamMap.get('returnUrl');
    if(requested?.startsWith('/account/verify-phone?')&&new URL(requested,location.origin).searchParams.has('customerEntry')){
      await this.router.navigateByUrl(requested,{replaceUrl:true});
      return;
    }
    const fallback=this.publishIntent?'/owner/listings':'/account/profile';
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
    return signupConfirmation(this.http,user,this.legalLanguage.currentLanguage);
  }
  async retryVerification(){
    if(this.verificationBusy)return;
    this.verificationBusy=true;
    try{
      await this.sendVerificationEmail();
      this.verificationRetry=false;
      this.successModalMessage=this.copy('Mail de confirmation envoyé. Vérifiez votre boîte de réception.','Confirmation email sent. Check your inbox.');
    }catch{
      this.successModalMessage=this.copy('Le mail n’a pas pu être envoyé. Attendez deux minutes avant de réessayer.','Could not send the email. Wait two minutes before retrying.');
    }finally{this.verificationBusy=false;}
  }

  // ---------- email/password signup
  async signupWithEmail() {
    if(this.sending)return;
    this.submitted=true;
    this.verificationRetry=false;
    this.signupError='';
    this.signupStatus='';
    this.error = undefined;
    this.success = false;
    if (this.photoError||this.form.invalid||(!this.customerRegistration&&!this.legalCatalog?.accepting)) {this.form.markAllAsTouched();this.focusError();return;}

    this.sending = true;
    this.signupStatus=this.copy('Création du compte…','Creating your account…');
    let createdUid:string|undefined;
    try {
      const v = this.form.value;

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
        country: (v.country || '').trim(),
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

      if(!this.customerRegistration)await this.legal.accept(this.legalCatalog,v.legalName,v.adultConfirmed);

      // 3) save to RTDB
      await this.registrationProfile.save(profile);
      const avatarWarning=await this.saveSelectedAvatar(uid);
      if(avatarWarning)this.emailActionWarning=[this.emailActionWarning,avatarWarning].filter(Boolean).join(' ');

      this.signupStatus=this.copy('Envoi du mail de confirmation…','Sending your confirmation email…');
      let emailMessage=this.copy('Votre compte est créé. Vérifiez votre boîte de réception pour confirmer votre adresse.','Your account is ready. Check your inbox to confirm your email.');
      try{
        await this.sendVerificationEmail(user);
      }catch{
        this.verificationRetry=true;
        emailMessage=this.copy('Votre compte est créé, mais le mail de confirmation n’a pas pu être envoyé. Vous pouvez réessayer ici.','Your account is ready, but the confirmation email could not be sent. You can retry here.');
      }
      this.success = true;
      this.submitted=false;
      this.socials.clear();
      this.form.reset({ role: 'customer', acceptTerms: false,adultConfirmed:false });
      this.photoUrls = [];
      if(!this.verificationRetry){await this.openPhoneVerification(true);return;}
      this.openSuccessModal(
        [emailMessage,this.emailActionWarning].filter(Boolean).join(' '),
        this.copy('Compte créé','Account created')
      );

    } catch (e: any) {
      if(!createdUid && ['auth/email-already-in-use','auth/invalid-email','auth/weak-password'].includes(e?.code)){
        const control=this.form.get(e.code==='auth/weak-password'?'password':'email');
        control?.setErrors(e.code==='auth/email-already-in-use'?{duplicate:true}:{format:true});
        control?.markAsTouched();this.focusError();
      }
      this.signupError=createdUid
        ? this.copy('Le compte de connexion a été créé, mais le profil n’a pas pu être finalisé. Essayez de vous connecter avant de refaire une inscription.','The sign-in account was created, but profile setup could not be completed. Try signing in before registering again.')
        : e?.code==='auth/email-already-in-use'
          ? this.copy('Cette adresse possède déjà un compte. Connectez-vous ou utilisez Mot de passe oublié.','This email already has an account. Sign in or reset your password.')
          : e?.message||this.copy('La création du compte a échoué.','Could not create the account.');
    } finally {
      this.signupStatus='';
      this.sending = false;
    }
  }

  // ---------- Google signup (IMMEDIATE REDIRECT TO HOME)
  async signupWithGoogle() {
    const keys=['role','country','displayName','phone','socialnetwork','legalName','adultConfirmed','acceptTerms','firstname','lastname'];
    const bad=keys.filter(k=>this.form.get(k)?.invalid && (!['firstname','lastname'].includes(k)||this.form.get(k)?.value));
    if(bad.length||this.photoError){bad.forEach(k=>this.form.get(k)?.markAllAsTouched());this.focusError();return;}
    if(!this.customerRegistration&&(!this.legalCatalog?.accepting||!this.form.value.acceptTerms||!this.form.value.adultConfirmed||this.form.get('legalName')?.invalid)){this.form.markAllAsTouched();return;}
    this.error = undefined;
    this.sending = true;

    try {
      const user = await this.googleSession.signIn();
      const uid = user.userId;
      const now = Date.now();

      const v = this.form.value;
      const displayName = (v.displayName || user.displayName || '').trim();
      const firstname = v.firstname || (displayName.split(' ')[0] || '');
      const lastname = v.lastname || (displayName.split(' ').slice(1).join(' ') || '');
      const role = ['assetOwner','boatOwner','owner','concierge','admin'].includes(String(user.role)) ? user.role : registrationRole(v.role);

      const profile = {
        userId: uid,
        firstname,
        lastname,
        country: (v.country || '').trim(),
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

      if(registrationRole(role)!=='customer'){const catalog=await this.legal.catalog(registrationRole(role));
      if(catalog.bundleHash!==this.legalCatalog?.bundleHash){await this.router.navigate(['/account/accept-terms'],{queryParams:{role:catalog.role,returnUrl:'/account/verify-phone'}});return;}
      await this.legal.accept(catalog,v.legalName,v.adultConfirmed);}
      const savedProfile=await this.registrationProfile.save(profile);this.mainSvc.setLoggedUser(savedProfile);
      if(savedProfile?.emailverified!==true){
        try{await this.sendVerificationEmail();}
        catch{
          this.verificationRetry=true;
          this.openSuccessModal(this.copy('Envoi du mail impossible. Réessayez ici ou depuis votre profil.','Email could not be sent. Retry here or from your profile.'));
          return;
        }
      }
      const avatarWarning=await this.saveSelectedAvatar(uid);
      if(avatarWarning){this.openSuccessModal(avatarWarning);return;}

      if(this.publishIntent)try{sessionStorage.removeItem('redirectAfterLogin');}catch{}
      await this.openPhoneVerification();
    } catch (e: any) {
      this.openErrorModal(e?.message || 'Google sign-in failed.');
    } finally {
      this.sending = false;
    }
  }
}
