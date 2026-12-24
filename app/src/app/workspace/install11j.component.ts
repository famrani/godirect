import {Component,Input,HostListener,inject,signal} from '@angular/core';
import {CommonModule} from '@angular/common';
import {Router,RouterModule} from '@angular/router';
import {LanguageService} from '../services/language.service';
import {AssetAccessService} from '../services/asset-access.service';
import {PushButtonComponent} from './push-button.component';

let qrScript:Promise<void>|undefined;
function loadQr(){
 if((window as any).gdQr11j)return Promise.resolve();
 return qrScript??=new Promise<void>((ok,fail)=>{
  const tag=document.createElement('script');
  tag.src='/assets/pwa/qr11j.js';tag.onload=()=>ok();tag.onerror=()=>{qrScript=undefined;fail();};
  document.head.appendChild(tag);
 });
}
@Component({standalone:true,selector:'gd-install11j',imports:[CommonModule,RouterModule,PushButtonComponent],
 template:`
 <section *ngIf="!reminder || offer" [class.nudge]="reminder" [class.page]="!embedded&&!reminder" aria-live="polite">
  <ng-container *ngIf="installed(); else setup">
   <h2>{{t('Notifications GoDirect','GoDirect notifications')}}</h2>
   <p>{{t('Recevez vos messages et réservations sur cet appareil.','Get messages and bookings on this device.')}}</p>
   <div *ngIf="access.isAuthenticated; else login" class="push"><app-push-button></app-push-button></div>
   <ng-template #login><a class="cta" routerLink="/account/login" [queryParams]="{returnUrl:'/installer'}">{{t('Me connecter','Sign in')}}</a></ng-template>
   <button *ngIf="reminder" class="later" type="button" (click)="dismiss()">{{t('Fermer','Close')}}</button>
  </ng-container>
  <ng-template #setup>
   <div class="layout">
    <div>
     <h2>{{t('Installer GoDirect','Install GoDirect')}}</h2>
     <p *ngIf="desktop">{{t('Scannez ce QR code avec votre téléphone pour installer l’application.','Scan this QR code with your phone to install the app.')}}</p>
     <p *ngIf="desktop&&!qr()" class="url">{{url}}</p>
     <ng-container *ngIf="ios; else other">
      <ol>
       <li>{{t('Dans Safari, touchez Partager (carré avec une flèche vers le haut), parfois dans le menu …','In Safari, tap Share (square with an up arrow), sometimes under …')}}</li>
       <li>{{t('Choisissez « Sur l’écran d’accueil ». Si besoin, touchez « Modifier les actions ».','Choose Add to Home Screen. Use Edit Actions if needed.')}}</li>
       <li>{{t('Activez « Ouvrir comme app web » si proposé, puis touchez Ajouter.','Enable Open as Web App if offered, then tap Add.')}}</li>
      </ol>
     </ng-container>
     <ng-template #other>
      <button *ngIf="ready(); else manual" class="cta" type="button" [disabled]="waiting()" (click)="install()">{{desktop?t('Installer sur cet ordinateur','Install on this computer'):t('Installer sur mon téléphone','Install on my phone')}}</button>
      <ng-template #manual>
       <p *ngIf="!desktop">{{t('Dans Chrome, ouvrez le menu ⋮ puis « Ajouter à l’écran d’accueil » ou « Installer l’application ».','In Chrome, use the ⋮ menu, then Add to Home screen or Install app.')}}</p>
       <details *ngIf="desktop"><summary>{{t('Installer sur cet ordinateur','Install on this computer')}}</summary>
        <p>{{t('Dans Chrome ou Edge, cherchez l’icône d’installation dans la barre d’adresse ou la commande Installer dans le menu du navigateur.','In Chrome or Edge, look for the install icon in the address bar or Install in the browser menu.')}}</p>
       </details>
      </ng-template>
     </ng-template>
     <p *ngIf="!desktop" class="hint">{{t('Ouvrez ensuite GoDirect depuis son icône pour activer les notifications.','Then launch GoDirect from its icon to enable notifications.')}}</p>
     <p *ngIf="message()" role="status">{{message()}}</p>
    </div>
    <img *ngIf="desktop&&qr()" [src]="qr()" width="172" height="172" [alt]="t('QR code pour installer GoDirect','GoDirect installation QR code')">
   </div>
   <details *ngIf="embedded&&!ios&&access.isAuthenticated" class="browserPush">
    <summary>{{t('Notifications du navigateur','Browser notifications')}}</summary>
    <app-push-button></app-push-button>
   </details>
  </ng-template>
 </section>`,
 styles:[`
 :host{display:block;min-width:0;color:#113e34}
 section{background:#edf6f1;border-radius:18px;border:1px solid #d5e7db;padding:20px;box-sizing:border-box}
 .page{max-width:660px;margin:32px auto}
 .layout{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
 .layout>div{flex:1 1 200px;min-width:0}
 h2{margin:0;font:inherit;font-weight:700;font-size:1.24rem}
 p,ol{font-size:1rem;margin:10px 0;line-height:1.5}ol{padding-left:22px}li+li{margin-top:7px}
 img{max-width:100%;height:auto;margin:auto;border-radius:12px;image-rendering:pixelated}
 .browserPush{margin-top:8px;font-size:.92rem}.url{overflow-wrap:anywhere}.hint{font-size:.92rem;color:#39594e}
 .cta,.push,.later{display:inline-block;background:#094c3c;color:white;border:0;border-radius:12px;text-decoration:none;font:inherit;font-weight:600;cursor:pointer}
 .push{display:block;overflow:hidden}.cta,.later{min-height:44px;padding:12px 16px;box-sizing:border-box}
 .later{background:transparent;color:inherit}summary{cursor:pointer;font-weight:600;padding:10px 0}
 .nudge{position:fixed;bottom:calc(12px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);width:min(92vw,400px);max-height:70vh;overflow:auto;z-index:110;box-shadow:0 6px 40px #10372c33}
 `]})
export class Install11jComponent {
 @Input() reminder=false;
 @Input() embedded=false;
 readonly access=inject(AssetAccessService);
 private router=inject(Router);
 private lang=inject(LanguageService);
 readonly installed=signal(false);
 readonly ready=signal(false);
 readonly waiting=signal(false);
 readonly message=signal('');
 readonly qr=signal('');
 private closed=signal('');
 readonly ios=/iPhone|iPad|iPod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 readonly desktop=!this.ios&&!/Android|Mobile/i.test(navigator.userAgent);
 readonly url=location.origin+'/installer';
 t(fr:string,en:string){return this.lang.currentLanguage==='fr'?fr:en;}
 get offer(){
  const uid=this.access.authenticatedUid;
  if(!this.installed()||!uid||this.closed()===uid||!('Notification' in window)||Notification.permission==='denied')return false;
  if(/^\/(installer|owner\/dashboard|account|checkout|payment)(\/|$)/.test(this.router.url.split(/[?#]/)[0]))return false;
  try{return !localStorage.getItem('gd.later11j.'+uid)&&!(Notification.permission==='granted'&&localStorage.getItem('gd.push.uid')===uid&&localStorage.getItem('gd.push.token'));}catch{return false;}
 }
 dismiss(){const uid=this.access.authenticatedUid;this.closed.set(uid);try{localStorage.setItem('gd.later11j.'+uid,'1');}catch{}}
 ngOnInit(){
  this.sync();
  if(!this.reminder&&this.desktop&&!this.installed())void loadQr().then(()=>this.qr.set((window as any).gdQr11j(this.url))).catch(()=>{});
 }
 @HostListener('window:gd-install-state')
 @HostListener('window:pageshow')
 sync(){
  const api=(window as any).gdInstall11j;
  this.installed.set(!!(api?.installed||window.matchMedia('(display-mode: standalone)').matches||(navigator as any).standalone));
  this.ready.set(!!api?.ready);
  if(this.installed())this.message.set('');
 }
 async install(){
  if(!this.ready()||this.waiting()||this.installed())return;
  this.waiting.set(true);this.message.set('');
  try{
   const choice=await (window as any).gdInstall11j.start();
   if(choice==='accepted'&&!this.installed())this.message.set(this.t('Ouvrez GoDirect depuis son icône.','Open GoDirect from its icon.'));
  }catch{this.message.set(this.t('Utilisez le menu de votre navigateur.','Use your browser menu.'));}
  finally{this.waiting.set(false);this.sync();}
 }
}
