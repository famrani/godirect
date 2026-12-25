import {minimal11y4} from '../services/pwa11y4';
import {ChangeDetectorRef} from '@angular/core';
import {NavigationEnd} from '@angular/router';
import {Subscription} from 'rxjs';
import {MessageBadgeComponent} from './message-badge.component';import {unreadConversation} from './message-unread';
import {Router} from '@angular/router';import {AssetAccessService} from '../services/asset-access.service';import {assetContactText} from './asset-contact-text';
import {Component,OnInit,OnDestroy} from '@angular/core';import {CommonModule} from '@angular/common';import {RouterModule} from '@angular/router';import {LanguageService} from '../services/language.service';import {messagingText} from './messaging-text';import {MessageNotificationsService} from './message-notifications.service';
const COPY:Record<string,string[]>={fr:['Nouveau message','messages non lus','Fermer la notification'],en:['New message','unread messages','Dismiss notification'],es:['Nuevo mensaje','mensajes sin leer','Cerrar notificación'],it:['Nuovo messaggio','messaggi non letti','Chiudi notifica'],de:['Neue Nachricht','ungelesene Nachrichten','Benachrichtigung schließen'],nl:['Nieuw bericht','ongelezen berichten','Melding sluiten'],ru:['Новое сообщение','непрочитанных сообщений','Закрыть уведомление']};
@Component({selector:'app-message-notifications',standalone:true,imports:[CommonModule,RouterModule,MessageBadgeComponent],template:`<ng-container *ngIf="notifications.uid || access.isAuthenticated || contactOwner"><a *ngIf="(!simple11y4 || contactOwner) && !inMessages && !(contactOwner && inContact)" [class.inList11y3]="inList11y3" class="messages-launcher" [routerLink]="contactOwner ? '/contact' : '/messages'" [queryParams]="contactOwner ? null : destination()" [attr.aria-label]="label()"><span aria-hidden="true">✉</span> {{messageLabel()}} <app-message-badge></app-message-badge></a><section class="message-toast" *ngIf="notifications.notice|async as notice" role="status" aria-live="polite"><a routerLink="/messages" [queryParams]="{threadId:notice.id}" (click)="notifications.dismiss()"><b>{{t(0)}}</b><span>{{notice.assetName}}</span></a><button type="button" (click)="notifications.dismiss()" [attr.aria-label]="t(2)">×</button></section></ng-container>`,styles:[`:host{position:relative;z-index:1050}.messages-launcher{position:fixed;overflow:visible;z-index:1050;bottom:calc(18px + var(--gd-mobile-nav-height, 0px) + env(safe-area-inset-bottom, 0px));right:18px;display:flex;align-items:center;gap:8px;background:#164f62;color:#fff;padding:12px 16px;border-radius:28px;box-shadow:0 4px 18px #0003;text-decoration:none;font:600 15px/1.4 sans-serif}.messages-launcher strong{min-width:24px;padding:2px 6px;text-align:center;border-radius:20px;background:#f88b20;color:#102f3d}.message-toast{position:fixed;right:18px;bottom:calc(82px + var(--gd-mobile-nav-height, 0px) + env(safe-area-inset-bottom, 0px));max-width:min(340px,calc(100vw - 36px));display:flex;background:white;color:#143d4d;border:1px solid #ccdce1;border-radius:14px;box-shadow:0 5px 24px #0003}.message-toast a{display:flex;flex-direction:column;gap:5px;padding:16px;color:inherit;text-decoration:none;overflow-wrap:anywhere}.message-toast button{align-self:flex-start;border:0;background:none;padding:10px 14px;color:inherit;font-size:24px;cursor:pointer}a:focus-visible,button:focus-visible{outline:3px solid #f88b20;outline-offset:3px}@media(max-width:600px){.messages-launcher{font-size:13px;padding:8px 12px;min-height:44px;right:12px}}@media(max-width:700px){.messages-launcher.inList11y3{display:none!important}}@media print{:host{display:none}}`]})
export class MessageNotificationsComponent implements OnInit,OnDestroy {
 constructor(public notifications:MessageNotificationsService,public language:LanguageService,private router:Router,public access:AssetAccessService,private cd:ChangeDetectorRef){}
 get contactOwner(){
  return this.access.onOwnerSite && !this.access.isAuthenticated && !this.notifications.uid;
 }
 get simple11y4(){return minimal11y4(this.access);}
 get inList11y3(){return /^\/owner\/listings\/?(?:[?#]|$)/.test(this.router.url);}
 get inContact(){return /^\/contact(?:[/?#]|$)/.test(this.router.url);}
 private readonly updates=new Subscription();
 get inMessages(){
  const url=this.router.url;
  if(!/^\/messages(?:[/?#]|$)/.test(url))return false;
  const query=new URLSearchParams(url.split('#')[0].split('?')[1]||'');
  return !(query.get('availability')==='1'&&query.get('contactType')&&query.get('contactAsset'));
 }
 ngOnInit(){
  // Subscribe outside the conditional badge so a restored session can mount it.
  this.updates.add(this.notifications.summary.subscribe(()=>this.cd.markForCheck()));
  this.updates.add(this.router.events.subscribe(event=>{
   if(event instanceof NavigationEnd)this.cd.markForCheck();
  }));
  this.notifications.start();
 }
 ngOnDestroy(){this.updates.unsubscribe();this.notifications.stop();}
 t(i:number){return (COPY[this.language.currentLanguage]||COPY.en)[i];}destination(){const notice=unreadConversation(this.notifications.summary.value);return notice?{threadId:notice.id}:{};}messageLabel(){return this.contactOwner?assetContactText(this.language.currentLanguage,0):messagingText(this.language.currentLanguage,0);}
 label(){const count=this.notifications.summary.value.unreadMessages;return this.messageLabel()+(count?' — '+count+' '+this.t(1):'');}
}
