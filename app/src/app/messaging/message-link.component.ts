import {HttpClient} from '@angular/common/http';
import {firstValueFrom,timeout} from 'rxjs';
import {ReservationAuthService} from '../services/reservation-auth.service';
import {presentationText} from './message-presentation';
import {CommonModule} from '@angular/common';
import {interlocutorText,recipientLabel} from './message-interlocutor';
import {Component,Input} from '@angular/core';import {RouterModule} from '@angular/router';import {LanguageService} from '../services/language.service';import {goDirectMessagingLabel,messagingText} from './messaging-text';
type BookingRecipient = {label:string; params:Record<string,string>};

@Component({selector:'app-message-link',standalone:true,imports:[CommonModule,RouterModule],template:`
 <details *ngIf="bookingMenu; else assetOrDirect" #bookingChooser (toggle)="loadBookingRecipients(bookingChooser.open)">
   <summary>{{messagingLabel}}</summary>
   <div class="message-options">
     <a *ngFor="let recipient of bookingRecipients" routerLink="/messages" [queryParams]="recipient.params"
       (click)="bookingChooser.open=false">{{recipient.label}}</a>
     <small *ngIf="bookingLoading" role="status">{{language.currentLanguage==='fr'?'Chargement des destinataires…':'Loading recipients…'}}</small>
     <small *ngIf="!bookingLoading && !bookingError && !bookingRecipients.length">{{language.currentLanguage==='fr'?'Aucun destinataire disponible':'No recipients available'}}</small>
     <button *ngIf="bookingError" type="button" (click)="loadBookingRecipients(true)">{{language.currentLanguage==='fr'?'Réessayer le chargement':'Retry loading recipients'}}</button>
   </div>
 </details>
 <ng-template #assetOrDirect>
 <details *ngIf="assetMenu; else directLink" #chooser (toggle)="loadRecipients(chooser.open)">
   <summary>{{messagingLabel}}</summary>
   <div class="message-options" (click)="chooser.open=false">
     <ng-container *ngIf="adminMenu">
       <a routerLink="/messages" [queryParams]="managementParams">{{copy(7)}}</a>
       <a *ngIf="hasConcierge" routerLink="/messages" [queryParams]="conciergeParams('concierge_admin','concierges')">{{copy(5)}}</a>
     </ng-container>
     <ng-container *ngIf="!adminMenu && !conciergeMenu">
       <a routerLink="/messages" [queryParams]="managementParams">{{copy(2)}}</a>
       <a routerLink="/messages" [queryParams]="{type,assetId,interlocutor:'customers'}">{{copy(3)}}</a>
       <a *ngIf="hasConcierge" routerLink="/messages" [queryParams]="conciergeParams('concierge','concierges')">{{copy(5)}}</a>
     </ng-container>
     <ng-container *ngIf="conciergeMenu">
       <a *ngIf="clientAccess" routerLink="/messages" [queryParams]="{type,assetId,interlocutor:'customers'}">{{copy(3)}}</a>
       <a routerLink="/messages" [queryParams]="conciergeParams('concierge_admin','godirect')">{{copy(2)}}</a>
       <a routerLink="/messages" [queryParams]="conciergeParams('concierge','owners')">{{copy(7)}}</a>
     </ng-container>
     <small *ngIf="loadingRecipients" role="status">{{language.currentLanguage==='fr'?'Chargement des destinataires…':'Loading recipients…'}}</small>
     <button *ngIf="recipientError" type="button" (click)="$event.stopPropagation();loadRecipients(true)">{{language.currentLanguage==='fr'?'Réessayer le chargement':'Retry loading recipients'}}</button>
   </div>
 </details>
 </ng-template>
 <ng-template #directLink><a routerLink="/messages" [queryParams]="threadId?{threadId}:{kind,type,assetId,bookingId,audience,open:kind==='subscription'?'1':null}">{{label}}</a></ng-template>`,styles:[`:host{display:inline-block}a,summary{display:inline-flex;align-items:center;min-height:40px;padding:8px 12px;margin:4px 8px 4px 0;border:1px solid #bbd0d8;border-radius:8px;text-decoration:none;color:#164f62;background:#f3f8f8;font-size:14px;font-weight:600;box-sizing:border-box}a:focus-visible,summary:focus-visible{outline:3px solid #438ba3;outline-offset:2px}
 details{position:relative}summary{align-items:center;gap:.45rem;list-style:none}summary::after{content:'▾'}
 summary::-webkit-details-marker{display:none}
 .message-options{display:grid;min-width:12rem;border:1px solid #bbd0d8;border-radius:8px;background:white;padding:.35rem;margin:0 8px 8px 0}
 .message-options a{margin:0;border:0;background:white;align-items:center}
 .message-options a:hover,.message-options a:focus-visible{background:#edf5f5}
 `]})
export class MessageLinkComponent{
 @Input() bookingMenu=false;
 @Input() bookingManager=false;
 bookingRecipients:BookingRecipient[]=[];
 bookingLoading=false;
 bookingError=false;

 async loadBookingRecipients(open:boolean) {
  if (!open || this.bookingLoading) return;
  const {type, assetId, bookingId, bookingManager, conciergeMenu} = this;
  const lang = this.language.currentLanguage;
  const reservation = {kind:'reservation',type,assetId,bookingId,audience:'rental',open:'1'};
  this.bookingRecipients = [];
  this.bookingError = false;
  this.bookingLoading = true;
  try {
   const user = await this.auth.user();
   const headers = await this.auth.headers();
   const options = {headers,params:{type,assetId}};
   const contexts = await firstValueFrom(this.http.get<any[]>('/api/messaging/contexts',options).pipe(timeout(15000)));
   const recipients:BookingRecipient[] = [];
   const booking = contexts.find(c=>c.kind==='reservation' && c.bookingId===bookingId);
   if (booking) recipients.push({label:recipientLabel(booking,user.uid,lang),params:reservation});

   if (bookingManager) {
    const kinds = conciergeMenu ? ['concierge_admin','concierge'] : ['subscription','concierge'];
    for (const context of contexts.filter(c=>kinds.includes(c.kind))) {
     const params:Record<string,string> = {kind:context.kind,type,assetId,audience:'management',open:'1'};
     if (context.recipientId) params['recipientId'] = context.recipientId;
     recipients.push({label:recipientLabel(context,user.uid,lang),params});
    }
   } else if (booking && booking.ownerId !== user.uid) {
    this.bookingRecipients = recipients;
    const contacts = await firstValueFrom(this.http.get<{contacts:Array<{id:string;role:string;name:string}>}>('/api/messaging/contact',options).pipe(timeout(15000)));
    for (const contact of contacts.contacts.filter(c=>c.role==='concierge')) {
     recipients.push({
      label:[this.copy(8),contact.name===this.copy(8)?'':contact.name].filter(Boolean).join(' · '),
      params:{contactType:type,contactAsset:assetId,contactRecipient:contact.id}
     });
    }
   }
   this.bookingRecipients = recipients;
  } catch {
   this.bookingError = true;
  } finally {
   this.bookingLoading = false;
  }
 }
 @Input()assetMenu=false;
 @Input()adminMenu=false;
 @Input()conciergeMenu=false;
 @Input()clientAccess=false;
 hasConcierge=false;
 loadingRecipients=false;
 recipientError=false;
 private loadedScope='';
 async loadRecipients(isOpen:boolean){
  if(!isOpen||this.conciergeMenu||this.loadingRecipients)return;
  const type=this.type,assetId=this.assetId,scope=type+'/'+assetId+'/'+this.adminMenu;
  if(this.loadedScope===scope)return;
  this.loadingRecipients=true;this.recipientError=false;this.hasConcierge=false;
  try{
   const options=await firstValueFrom(this.http.get<Array<{kind:string}>>('/api/messaging/contexts',{
    headers:await this.auth.headers(),params:{type,assetId}
   }).pipe(timeout(15000)));
   if(type!==this.type||assetId!==this.assetId)return;
   this.hasConcierge=options.some(c=>c.kind===(this.adminMenu?'concierge_admin':'concierge'));
   this.loadedScope=scope;
  }catch{this.recipientError=true;}
  finally{this.loadingRecipients=false;}
 }
 conciergeParams(kind:string,interlocutor:string){return {kind,interlocutor,type:this.type,assetId:this.assetId,audience:'management',open:'1'};}
 get messagingLabel(){return messagingText(this.language.currentLanguage,0);}
 copy(index:number){return interlocutorText(this.language.currentLanguage,index);}
 get managementParams(){return {kind:'subscription',type:this.type,assetId:this.assetId,audience:'management',open:'1'};}
 @Input()threadId='';@Input()kind='reservation';@Input()type='';@Input()assetId='';@Input()bookingId='';@Input()audience='rental';
 constructor(public language:LanguageService,private http:HttpClient,private auth:ReservationAuthService){}get label(){const lang=this.language.currentLanguage;if(this.kind==='subscription')return goDirectMessagingLabel(lang);return messagingText(lang,0)+' · '+(this.audience==='rental'?presentationText(lang,0):messagingText(lang,6));}
}
