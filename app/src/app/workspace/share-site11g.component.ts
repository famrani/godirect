import {Component,Input,OnChanges,ViewChild,ElementRef,inject,signal} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {LanguageService} from '../services/language.service';

export function publicLink11g(value:string){
 const host=String(value||'').trim().toLowerCase();
 const found=/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.godirect\.fr$/.exec(host);
 if(!found||['admin','owner','www','client','api','test-platform','concierge'].includes(found[1]))return '';
 return 'https://'+host+'/';
}
export function channels11g(url:string,note:string,subject:string){
 if(!url||url!==publicLink11g(url.slice(8,-1)))return null;
 const text=note.trim(),body=[text,url].filter(Boolean).join('\n\n');
 const enc=encodeURIComponent;
 return {whatsapp:'https://wa.me/?text='+enc(body),
 facebook:'https://www.facebook.com/sharer/sharer.php?u='+enc(url),
 email:'mailto:?subject='+enc(subject)+'&body='+enc(body),
 native:{title:subject,text,url}};
}

@Component({selector:'gd-share-site',standalone:true,imports:[CommonModule,FormsModule],
 template:`
 <button *ngIf="url" type="button" class="launch" (click)="open()">
  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/><path d="M9 10.5 15 7M9 13.5 15 17"/></svg>
  {{t('Partager mon site','Share my site')}}
 </button>
 <dialog #box [attr.aria-label]="t('Partager mon site','Share my site')" (close)="reset()">
  <ng-container *ngIf="links as l">
   <header><h2>{{t('Partager mon site','Share my site')}}</h2>
   <button type="button" class="close" (click)="box.close()" [attr.aria-label]="t('Fermer','Close')">×</button></header>
   <a class="address" [href]="url" target="_blank" rel="noopener noreferrer">{{url}} ↗</a>
   <button type="button" (click)="copy(url)">{{t('Copier le lien','Copy link')}}</button>
   <label>{{t('Votre message','Your message')}}
   <textarea rows="4" maxlength="400" [(ngModel)]="note" [ngModelOptions]="{standalone:true}" (ngModelChange)="status.set('');fallback.set('')"></textarea></label>
   <small>{{t('Le lien sera ajouté automatiquement.','Your link will be added automatically.')}}</small>
   <div class="grid">
    <a class="wa" [href]="l.whatsapp" target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>
    <a [href]="l.email">{{t('E-mail','Email')}}</a>
    <a class="fb" [href]="l.facebook" target="_blank" rel="noopener noreferrer">Facebook ↗</a>
    <button type="button" [disabled]="!note.trim()" (click)="copy(note.trim())">{{t('Copier le texte','Copy text')}}</button>
   </div>
   <small>{{t('Sur Facebook, collez votre texte dans la publication.','On Facebook, paste your text into the post.')}}</small>
   <button type="button" class="launch wide" *ngIf="nativeAvailable" (click)="share()" [disabled]="sharing()">{{t('Autres applications…','Other apps…')}}</button>
   <p role="status" aria-live="polite">{{status()}}</p>
   <textarea *ngIf="fallback()" readonly [value]="fallback()" (focus)="select($event)" (click)="select($event)" [attr.aria-label]="t('À copier','Copy manually')"></textarea>
  </ng-container>
 </dialog>`,
 styles:[`
 :host{display:block;min-width:0;text-align:left}
 button,.grid a{display:inline-flex;align-items:center;justify-content:center;gap:.45rem;min-height:44px;padding:.65rem .9rem;font:inherit;font-weight:600;cursor:pointer;background:white;color:#13453c;border:1px solid #aac2b9;border-radius:12px;text-decoration:none;box-sizing:border-box}
 .launch,.grid .wa,.grid .fb{background:#064c3d;color:white;border:0}
 .grid .fb{background:#2154aa}.grid .wa{background:#087149}
 dialog{width:min(28rem,94vw);max-height:88vh;overflow:auto;box-sizing:border-box;padding:clamp(16px,4vw,26px);border:0;border-radius:20px;color:#143d34;background:#fff;margin:auto;box-shadow:0 12px 64px #03241b33}
 dialog::backdrop{background:#09272088}
 header{display:flex;align-items:center;justify-content:space-between;gap:8px}h2{font-size:1.32rem;margin:0}
 .close{font-size:1.6rem;border:none;min-width:44px;padding:0}
 .address{display:block;margin:.8rem 0;color:#065646;overflow-wrap:anywhere}
 label,small{display:block}label{margin-top:1rem;font-weight:600}small{line-height:1.45;color:#49615b}
 textarea{display:block;width:100%;margin:.45rem 0;box-sizing:border-box;resize:vertical;font-family:inherit;font-size:1rem;line-height:1.45;font-weight:400;border:1px solid #99b4ac;border-radius:10px;padding:.65rem}
 .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:8px;margin:1rem 0 .6rem}
 .wide{width:100%;margin-top:.9rem}button:disabled{opacity:.55}p{margin:.5rem 0 0}p:empty{margin:0}
 a:focus-visible,button:focus-visible{outline:3px solid #de9925;outline-offset:2px}
 `]})
export class ShareSite11gComponent implements OnChanges{
 @Input() address='';
 @ViewChild('box') box?:ElementRef<HTMLDialogElement>;
 private lang=inject(LanguageService);
 t(fr:string,en:string){return this.lang.currentLanguage==='fr'?fr:en;}
 note='';status=signal('');fallback=signal('');sharing=signal(false);
 private seq=0;
 get url(){return publicLink11g(this.address);}
 get links(){return channels11g(this.url,this.note,this.t('Découvrez mes locations','Discover my rentals'));}
 get nativeAvailable(){return typeof navigator!=='undefined'&&typeof navigator.share==='function';}
 ngOnChanges(){this.box?.nativeElement.close();this.reset();}
 reset(){this.seq++;this.status.set('');this.fallback.set('');this.sharing.set(false);this.note='';}
 open(){
  if(!this.url)return;
  this.reset();
  this.note=this.t('Bonjour ! Découvrez mes locations, consultez les disponibilités et contactez-moi directement sur mon site.','Hello! Explore my rentals and availability on my website. Get in touch with me directly.');
  this.box?.nativeElement.showModal();
 }
 select(e:Event){(e.target as HTMLTextAreaElement).select();}
 async copy(value:string){
  const n=++this.seq;this.fallback.set('');this.status.set('');
  try{await navigator.clipboard.writeText(value);if(n===this.seq)this.status.set(this.t('Copié !','Copied!'));}
  catch{if(n===this.seq){this.status.set(this.t('Sélectionnez le contenu ci-dessous et copiez-le.','Select and copy the content below.'));this.fallback.set(value);}}
 }
 async share(){
  const item=this.links;if(!item||this.sharing())return;
  const n=this.seq;this.sharing.set(true);this.status.set('');this.fallback.set('');
  try{await navigator.share(item.native);}
  catch(e:any){if(n===this.seq&&e?.name!=='AbortError')this.status.set(this.t('Partage indisponible. Copiez le lien.','Sharing unavailable. Copy the link.'));}
  finally{this.sharing.set(false);}
 }
}
