import {Component,Input,OnInit,ChangeDetectorRef} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {HttpClient} from '@angular/common/http';
import {StoreDbService} from 'godigital-lib';
import {firstValueFrom,timeout} from 'rxjs';
import {EmailAuthProvider,GoogleAuthProvider,reauthenticateWithCredential,reauthenticateWithPopup,updatePassword,applyActionCode,checkActionCode} from 'firebase/auth';
import {ReservationAuthService} from '../services/reservation-auth.service';
import {LanguageService} from '../services/language.service';

const skin=`
:host{display:block;color:#173b36;margin:10px 0}
.actions{display:flex;gap:8px;flex-wrap:wrap}
button,a{font:inherit;font-weight:600;display:inline-flex;align-items:center;justify-content:center;text-decoration:none;background:#eef6f2;color:#16473d;border:1px solid #b7ccc3;border-radius:9px;padding:10px 14px;cursor:pointer}
.primary{color:white;background:#154c40;border-color:#154c40}button:disabled{opacity:.55;cursor:wait}
section{background:white;border:1px solid #c9dcd4;border-radius:14px;padding:18px;margin:12px 0;display:grid;gap:14px;min-width:0}
label{display:grid;gap:6px;min-width:0}input{font:inherit;font-size:16px;box-sizing:border-box;width:100%;min-width:0;padding:11px;border:1px solid #aebfb8;border-radius:8px}
input:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid #28756a;outline-offset:2px}
[aria-invalid=true]{border:2px solid #ae2525}
p,h3{margin:0;line-height:1.45;overflow-wrap:anywhere}
[role=alert]{color:#a72424}[role=status]{background:#e8f6ee;padding:12px;border-radius:9px;margin-top:8px}
`;

@Component({standalone:true,selector:'gd-access-settings',imports:[CommonModule,FormsModule],styles:[skin],template:`
<div class="actions">
<button type="button" [disabled]="busy" [attr.aria-expanded]="mode==='email'" (click)="open('email')">{{t('Changer mon e-mail','Change email')}}</button>
<button type="button" [disabled]="busy" [attr.aria-expanded]="mode==='password'" (click)="open('password')">{{t('Changer mon mot de passe','Change password')}}</button>
</div>
<section *ngIf="mode" (keydown.enter)="$event.preventDefault();submit()" (keydown.escape)="!busy && close()">
<h3>{{mode==='email'?t('Nouvelle adresse e-mail','New email address'):t('Nouveau mot de passe','New password')}}</h3>
<p *ngIf="mode==='email'">{{t('Votre adresse actuelle reste active jusqu’à la confirmation de la nouvelle adresse.','Your current address stays active until you confirm the new one.')}}</p>
<ng-container *ngIf="ready">
<label *ngIf="!google">{{t('Mot de passe actuel','Current password')}}<input type="password" autocomplete="current-password" [(ngModel)]="current" [ngModelOptions]="solo" [disabled]="busy" [attr.aria-invalid]="attempt && !current"></label>
<p *ngIf="google">{{t('Confirmez votre identité avec Google pour continuer.','Confirm your identity with Google to continue.')}}</p>
<label *ngIf="mode==='email'">{{t('Nouvel e-mail','New email')}}<input type="email" autocomplete="email" autocapitalize="none" maxlength="254" [(ngModel)]="email" [ngModelOptions]="solo" [disabled]="busy" [attr.aria-invalid]="(attempt || email) && !!emailError ? 'true':'false'"></label>
<p role="alert" *ngIf="mode==='email' && (email || attempt) && emailError">{{emailError}}</p>
<ng-container *ngIf="mode==='password'">
<label>{{t('Nouveau mot de passe (8 caractères minimum)','New password (at least 8 characters)')}}<input type="password" autocomplete="new-password" maxlength="128" [(ngModel)]="next" [ngModelOptions]="solo" [disabled]="busy" [attr.aria-invalid]="(attempt || next) && !!passError?'true':'false'"></label>
<p role="alert" *ngIf="(attempt || next) && passError">{{passError}}</p>
<label>{{t('Confirmer le mot de passe','Confirm password')}}<input type="password" autocomplete="new-password" maxlength="128" [(ngModel)]="repeat" [ngModelOptions]="solo" [disabled]="busy" [attr.aria-invalid]="(attempt || repeat) && repeat!==next?'true':'false'"></label>
<p role="alert" *ngIf="(attempt || repeat) && repeat!==next">{{t('Les mots de passe diffèrent.','Passwords do not match.')}}</p>
</ng-container>
</ng-container>
<p *ngIf="error" role="alert">{{error}}</p>
<div class="actions"><button type="button" *ngIf="ready" class="primary" [disabled]="busy" (click)="submit()">{{busy?t('En cours…','Working…'):google?t('Continuer avec Google','Continue with Google'):mode==='email'?t('Envoyer le lien de confirmation','Send confirmation link'):t('Enregistrer le mot de passe','Save password')}}</button>
<button type="button" [disabled]="busy" (click)="close()">{{t('Annuler','Cancel')}}</button></div>
</section>
<p role="status" *ngIf="notice">{{notice}}</p>
`})
export class GdAccessSettings {
 @Input() uid='';
 readonly solo={standalone:true};
 current='';next='';repeat='';email='';original='';mode='';error='';notice='';
 busy=false;google=false;ready=false;attempt=false;private user:any;
 constructor(private auth:ReservationAuthService,private http:HttpClient,private lang:LanguageService,private cd:ChangeDetectorRef){}
 t(fr:string,en:string){return this.lang.currentLanguage==='en'?en:fr;}
 close(){this.mode=this.error=this.current=this.next=this.repeat=this.email=this.notice='';this.attempt=this.ready=false;this.user=null;}
 async open(mode:string){
  if(this.busy)return;
  const was=this.mode;this.close();if(was===mode)return;
  this.mode=mode;this.busy=true;
  try{
   const u=await this.auth.user();
   if(u.uid!==this.uid||!u.email)throw Error();
   const ids=u.providerData.map((p:any)=>p.providerId);
   this.google=!ids.includes('password')&&ids.includes('google.com');
   if(!this.google&&!ids.includes('password'))throw Error();
   this.original=u.email.toLowerCase();this.user=u;this.ready=true;
  }catch{this.error=this.t('Reconnectez-vous avec votre e-mail ou Google.','Sign in again with email or Google.');}
  finally{this.busy=false;this.cd.markForCheck();}
 }
 get emailError(){
  const v=this.email.trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))return this.t('Adresse e-mail invalide.','Invalid email.');
  return v===this.original?this.t('Choisissez une autre adresse.','Choose a different email.'):'';
 }
 get passError(){
  if(this.next.trim().length<8)return this.t('Saisissez au moins 8 caractères.','Enter at least 8 characters.');
  return this.next===this.current?this.t('Choisissez un mot de passe différent.','Choose a different password.'):'';
 }
 async submit(){
  if(this.busy||!this.ready)return;
  this.attempt=true;this.error='';
  if(!this.google&&!this.current){this.error=this.t('Saisissez votre mot de passe actuel.','Enter your current password.');return;}
  if(this.mode==='email'?!!this.emailError:!!this.passError||this.next!==this.repeat)return;
  this.busy=true;
  try{
   const u=this.user;
   if(this.google)await reauthenticateWithPopup(u,new GoogleAuthProvider());
   else await reauthenticateWithCredential(u,EmailAuthProvider.credential(u.email,this.current));
   if((await this.auth.user()).uid!==u.uid||u.uid!==this.uid)throw Error();
   if(this.mode==='email'){
    const email=this.email.trim();
    const headers={Authorization:'Bearer '+await u.getIdToken(true)};
    await firstValueFrom(this.http.post('/api/me/change-email',{email,language:this.lang.currentLanguage},{headers}).pipe(timeout(45000)));
    this.close();this.notice=this.t('Confirmez votre nouvelle adresse en ouvrant le lien envoyé à ','Confirm your new address by opening the link sent to ')+email+'.';
   }else{
    await updatePassword(u,this.next);
    this.close();this.notice=this.t('Votre mot de passe GoDirect a été modifié.','Your GoDirect password has been changed.');
   }
  }catch(e:any){
   const code=e?.code||'';
   this.error=['auth/wrong-password','auth/invalid-credential','auth/invalid-login-credentials'].includes(code)?this.t('Mot de passe actuel incorrect.','Incorrect current password.'):
   e.status===429||code==='auth/too-many-requests'?this.t('Patientez avant de réessayer.','Please wait before retrying.'):
   e.status===409?this.t('Cette adresse ne peut pas être utilisée.','This email cannot be used.'):
   code==='auth/weak-password'||code==='auth/password-does-not-meet-requirements'?this.t('Choisissez un mot de passe plus fort.','Choose a stronger password.'):
   this.t('Modification non confirmée. Reconnectez-vous et réessayez.','Change not confirmed. Sign in again and retry.');
  }finally{this.busy=false;this.cd.markForCheck();}
 }
}

@Component({standalone:true,imports:[CommonModule],styles:[skin,'section{max-width:440px;margin:10vh auto}'],template:`
<section><h3>GoDirect · {{t('Changement d’adresse e-mail','Email change')}}</h3>
<p [attr.role]="failed?'alert':'status'">{{message}}</p>
<button type="button" *ngIf="ready" class="primary" (click)="confirm()">{{t('Confirmer mon adresse','Confirm my address')}}</button>
<a href="/account/login">{{t('Se connecter','Sign in')}}</a></section>`})
export class GdEmailConfirmation implements OnInit{
 ready=false;failed=false;message='…';private code='';private auth:any;
 constructor(private store:StoreDbService,private lang:LanguageService,private cd:ChangeDetectorRef){}
 t(fr:string,en:string){return this.lang.currentLanguage==='en'?en:fr;}
 fail(){this.failed=true;this.message=this.t('Lien invalide, expiré ou déjà utilisé. Si nécessaire, demandez un nouveau lien dans Mon profil.','Invalid, expired or used link. Request a new one in My profile if needed.');}
 async ngOnInit(){
  if(typeof window==='undefined')return;
  try{
   this.code=new URLSearchParams(location.hash.slice(1)).get('code')||'';
   history.replaceState(history.state,'',location.pathname);
   if(!this.code)throw Error();
   const s:any=this.store;
   for(let i=0;i<100 && !this.auth;i++){this.auth=s.firebaseauth||s.firebaseAuth||s.auth;if(!this.auth)await new Promise(r=>setTimeout(r,100));}
   const info=await checkActionCode(this.auth,this.code);
   if(info.operation!=='VERIFY_AND_CHANGE_EMAIL'||!info.data.email)throw Error();
   this.message=this.t('Confirmer cette adresse pour votre compte GoDirect ? ','Confirm this email for your GoDirect account? ')+info.data.email;
   this.ready=true;
  }catch{this.fail();}finally{this.cd.markForCheck();}
 }
 async confirm(){
  if(!this.ready)return;
  this.ready=false;this.message='…';
  try{
   const info=await checkActionCode(this.auth,this.code);
   if(info.operation!=='VERIFY_AND_CHANGE_EMAIL')throw Error();
   await applyActionCode(this.auth,this.code);
   this.message=this.t('Adresse modifiée. Reconnectez-vous avec votre nouvelle adresse.','Email updated. Sign in again with your new address.');
   const user=this.auth.currentUser;
   if(user?.email && user.email.toLowerCase()===info.data.previousEmail?.toLowerCase())await this.auth.signOut().catch(()=>{});
  }catch{this.fail();}finally{this.cd.markForCheck();}
 }
}
