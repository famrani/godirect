export type GdTowns=Record<string,string[]>;
export function gdNorm(v:any):string{
 return String(v??'').trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/Œ/g,'OE').replace(/Æ/g,'AE').replace(/[^A-Z0-9]+/g,' ').replace(/\bSTE\b/g,'SAINTE').replace(/\bST\b/g,'SAINT').trim();
}
export function gdFrance(v:any){return !String(v??'').trim()||['FR','FRA','FRANCE','FRANCE METROPOLITAINE','REPUBLIQUE FRANCAISE'].includes(gdNorm(v));}
export function gdFits(towns:GdTowns,city:any){
 const v=gdNorm(city);
 return !!v&&Object.values(towns).some(row=>row.some(n=>gdNorm(n)===v));
}
import {Component,ChangeDetectorRef,Input,Output,EventEmitter,OnChanges,OnDestroy} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {LanguageService} from '../services/language.service';

@Component({selector:'gd-address',standalone:true,imports:[CommonModule,FormsModule],
 styles:[`
 :host input.bad11,:host textarea.bad11,:host input[type=checkbox].bad11{border-color:#b42318!important;outline:1px solid #b42318;background:#fff6f5}
 :host{display:block;grid-column:1/-1;width:100%;min-width:0}
 .row7{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:.8rem;margin:.5rem 0}
 label{display:block;text-align:left;font:inherit}input,textarea,select{box-sizing:border-box;display:block;width:100%;padding:.72rem;border:1px solid #99b4b0;background:white;color:#163833;border-radius:.55rem;font:inherit;margin-top:.25rem}
 button{background:#eff7f3;color:#144a3d;border:1px solid #aecdc0;padding:.6rem;border-radius:.5rem;margin:.3rem .4rem .1rem 0;cursor:pointer;text-align:left;font:inherit}
 small{display:block;font-size:.88rem;margin:.35rem 0;line-height:1.4} .error7{color:#982a16}.ok7{color:#146242}input[type=checkbox]{display:inline;width:auto}
 `],
 template:`
 <label *ngIf="kind!=='signup' && kind!=='public'">{{t('Pays','Country')}}<input autocomplete="country-name" maxlength="120" [ngModelOptions]="solo" [ngModel]="place.country" (ngModelChange)="place.country=$event;reset()"></label>
 <small *ngIf="kind==='signup'">{{t('Adresse facultative','Optional address')}}</small>
 <div class="row7">
 <label>{{t('Code postal','Postcode')}}<input [ngModelOptions]="solo" [class.bad11]="kind==='signup' && !!problem && (!cp || (france && !choices.length))" autocomplete="postal-code"  [attr.inputmode]="france?'numeric':'text'" maxlength="12" [ngModel]="place.postcode" (ngModelChange)="postal($event)"></label>
 <label>{{t('Ville','Town')}}<input [ngModelOptions]="solo" [class.bad11]="kind==='signup' && !!problem && (!city || (france && !!choices.length && !fits))" autocomplete="address-level2"  maxlength="120" [ngModel]="place.city" (ngModelChange)="place.city=$event;restart()"></label>
 </div>
 <label *ngIf="choices.length>1">{{t('Communes desservies','Towns served')}}<select [ngModelOptions]="solo" [ngModel]="choices.includes(place.city)?place.city:''" (ngModelChange)="chooseCity($event)"><option value="">{{t('Choisir la commune','Select town')}}</option><option *ngFor="let n of choices" [value]="n">{{n}}</option></select></label>
 <div aria-live="polite">
 <small *ngIf="busy">{{t('Vérification du code postal…','Checking postcode…')}}</small>
 <small class="error7" *ngIf="problem">{{problem}}</small>
 <button type="button" *ngIf="failed" (click)="lookup(false)">{{t('Réessayer','Retry')}}</button>
 <button type="button" *ngIf="choices.length===1 && !fits" (click)="chooseCity(choices[0])">{{t('Utiliser','Use')}} {{choices[0]}}</button>
 <small *ngIf="paris11 && fits">{{t('Paris · Sélectionnez une adresse pour préciser le code de l’arrondissement.','Paris · Select an address for the district postcode.')}}</small>
 <small class="ok7" *ngIf="fits && !paris11">{{t('Code postal et commune compatibles','Postcode and town match')}} · La Poste</small>
 </div>
 <ng-container *ngIf="!listing||france">
 <label>{{listing?(kind==='boat'?t('Rue ou accès au port (facultatif)','Street or port access (optional)'):t('Rechercher une rue (facultatif)','Find a street (optional)')):t('Adresse','Address')}}
 <textarea [class.bad11]="kind==='signup' && !!problem && (!france || fits)" rows="2"  [ngModelOptions]="solo" [attr.autocomplete]="listing?'off':'street-address'" maxlength="1000" [ngModel]="street" (ngModelChange)="writeStreet($event)"></textarea></label>
 <small *ngIf="listing">{{t('Recherche uniquement. La rue et le numéro ne sont pas enregistrés dans l’annonce.','Search only. The street and number are not saved in the listing.')}}</small>
 <small *ngIf="france">{{t('Suggestions IGN après sélection de la commune. La première ligne est envoyée à l’IGN pour la recherche.','IGN suggestions after selecting a town. The first line is sent to IGN for lookup.')}}</small>
 <div aria-live="polite">
 <small *ngIf="searching">{{t('Recherche IGN…','Searching IGN…')}}</small>
 <button type="button" *ngFor="let hit of hits" (click)="select(hit)">{{hit.label}}</button>
 <small class="ok7" *ngIf="selected">{{selected}}</small>
 <small *ngIf="notice">{{notice}}</small>
 </div>
 <label *ngIf="manual"><input type="checkbox" [ngModelOptions]="solo" [class.bad11]="kind==='signup' && !confirmed" [(ngModel)]="confirmed" > {{t('Je confirme ma saisie sans suggestion IGN.','I confirm my entry without an IGN suggestion.')}}</label>
 </ng-container>
 `})
export class GdAddressComponent implements OnChanges,OnDestroy{
 @Input() place:any={};
 @Input() country='';
 @Input() kind='profile';
 @Output() edited=new EventEmitter<void>();
 readonly solo={standalone:true};
 constructor(private lang:LanguageService,private cd:ChangeDetectorRef){}
 t(a:string,b:string){return this.lang.currentLanguage==='fr'?a:b;}
 towns:GdTowns={};choices:string[]=[];hits:any[]=[];
 busy=false;failed=false;searching=false;confirmed=false;notice='';selected='';
 private temp='';private typed=false;private timer:any;private seq=0;private lookupId=0;private abort?:AbortController;
 get listing(){return !['profile','signup','public'].includes(this.kind);}
 get france(){return gdFrance(this.kind==='signup'?this.country:this.place?.country);}
 get cp(){return String(this.place?.postcode||'').trim();}
 get paris11(){return this.france&&this.cp==='75000'&&['signup','profile'].includes(this.kind);}
 get city(){return String(this.place?.city||'').trim();}
 get street(){return String(this.listing?this.temp:this.place?.address||'');}
 get fits(){return this.france&&gdFits(this.towns,this.city);}
 get manual(){return this.kind!=='public'&&this.france&&this.fits&&this.typed&&!!this.street.trim()&&!this.selected;}
 get invalid(){return !!this.problem||this.busy||(this.manual&&!this.confirmed);}
 get problem(){
  if(!this.cp&&!this.city&&!this.street.trim()&&this.kind!=='property')return '';
  if(!this.france&&this.listing)return this.cp&&!this.city?this.t('Indiquez la ville.','Enter a town.'):'';
  if(this.france){
   if(!/^\d{5}$/.test(this.cp))return this.t('Indiquez les 5 chiffres du code postal.','Enter the five-digit postcode.');
   if(this.busy)return '';
   if(this.failed)return this.t('Base postale indisponible. Réessayez.','Postcode lookup unavailable. Retry.');
   if(!this.choices.length)return this.t('Code postal inconnu.','Unknown postcode.');
   if(!this.fits)return this.city?this.t('Cette ville ne correspond pas au code postal ','This town does not match postcode ')+this.cp+'.':this.t('Choisissez votre commune.','Select your town.');
  }
  if(!this.listing){
   if(!/^[A-Za-z0-9 -]{3,12}$/.test(this.cp)||!/[0-9]/.test(this.cp)||!/[\p{L}]/u.test(this.city)||!/^[-\p{L}\p{M}\p{Zs}.'’ʼ‐‑–·()]+$/u.test(this.city))return this.t('Vérifiez la ville et le code postal.','Check town and postcode.');
   if(!/\p{L}/u.test(this.street)||/[<>\x00-\x08\x0b\x0c\x0e-\x1f]/.test(this.street))return this.t('Indiquez la voie ou le lieu-dit.','Enter a street or locality.');
  }
  return '';
 }
 ngOnChanges(){this.typed=false;this.temp='';void this.lookup(false);}
 ngOnDestroy(){this.lookupId++;this.cancel();}
 reset(){this.typed=true;this.edited.emit();void this.lookup(false);}
 postal(v:string){this.place.postcode=v;this.typed=true;this.edited.emit();void this.lookup(true);}
 chooseCity(v:string){this.place.city=v;this.restart();}
 async lookup(auto:boolean){
  const n=++this.lookupId,cp=this.cp;
  this.cancel();this.choices=[];this.towns={};this.failed=false;this.busy=false;
  if(!this.france||!/^\d{5}$/.test(cp))return;
  if(this.paris11){
   this.towns={'75056':['Paris']};this.choices=['Paris'];
   if(auto&&!this.city)this.place.city='Paris';
   this.search();return;
  }
  this.busy=true;
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),6000);
  try{
   const r=await fetch('/api/gd-postcodes/'+cp,{signal:controller.signal});
   if(!r.ok)throw Error();
   const data=await r.json();
   if(n!==this.lookupId)return;
   this.towns=data;this.choices=Array.from(new Set(Object.values(this.towns).map(v=>v[0]))).sort();
   if(auto&&this.choices.length===1&&!this.city)this.place.city=this.choices[0];
   this.search();
  }catch{if(n===this.lookupId)this.failed=true;}
  finally{clearTimeout(timeout);if(n===this.lookupId){this.busy=false;this.cd.markForCheck();}}
 }
 private cancel(){
  this.seq++;this.abort?.abort();clearTimeout(this.timer);
  this.hits=[];this.selected='';this.notice='';this.confirmed=false;this.searching=false;
 }
 writeStreet(v:string){if(this.listing)this.temp=v;else this.place.address=v;this.restart();}
 restart(){this.typed=true;this.edited.emit();this.cancel();this.search();}
 select(h:any){
  if(this.paris11&&this.parisHit11(h)){
   this.place.postcode=h.postcode;this.place.city='Paris';
   void this.lookup(false);
  }
  const extra=this.street.split('\n').slice(1);
  this.cancel();
  const street=[h.name,...extra].join('\n').slice(0,1000);
  if(this.listing)this.temp=street;else this.place.address=street;
  this.selected=h.type==='housenumber'?this.t('Numéro et voie reconnus par l’IGN','Number and street matched by IGN'):this.t('Voie reconnue par l’IGN, numéro non vérifié','Street matched by IGN, number unverified');
  this.edited.emit();
 }
 private parisHit11(h:any){
  return /^(750(0[1-9]|1\d|20)|75116)$/.test(h?.postcode||'')&&/^(75056|751(0[1-9]|1\d|20))$/.test(h?.citycode||'');
 }
 private search(){
  const q=this.street.split('\n')[0].trim();
  if(!this.typed||!this.fits||q.length<3||q.length>180||this.confirmed)return;
  const n=this.seq,cp=this.cp;
  this.timer=setTimeout(async()=>{
   if(this.confirmed)return;
   this.searching=true;this.cd.markForCheck();
   const c=this.abort=new AbortController(),timeout=setTimeout(()=>c.abort(),4500);
   try{
    const url=new URL('https://data.geopf.fr/geocodage/search');
    url.search=new URLSearchParams({...(this.paris11?{q:q+' Paris'}:{q,postcode:cp}),limit:'6',autocomplete:'1',index:'address'}).toString();
    const res=await fetch(url,{signal:c.signal,credentials:'omit',referrerPolicy:'no-referrer'});
    if(!res.ok)throw Error();
    const data=await res.json();
    if(n!==this.seq)return;
    const ids=Object.keys(this.towns).filter(k=>gdFits({[k]:this.towns[k]},this.city));
    this.hits=data.features.map((f:any)=>f.properties).filter((h:any)=>(this.paris11?this.parisHit11(h):h?.postcode===cp&&ids.includes(h.citycode))&&typeof h.name==='string'&&
     (h.type==='housenumber'||(h.type==='street'&&!/^\d/.test(q)))).slice(0,5);
    if(!this.hits.length)this.notice=this.kind==='public'?this.t('Vérifiez la voie et le numéro avant de soumettre.','Check the street and number before submitting.'):this.t('Aucune suggestion précise. Vérifiez ou confirmez votre saisie.','No precise match. Check or confirm your entry.');
   }catch{if(n===this.seq)this.notice=this.kind==='public'?this.t('Suggestions indisponibles. L’adresse sera vérifiée à l’envoi.','Suggestions unavailable. The address will be checked when submitted.'):this.t('IGN indisponible. La saisie manuelle reste possible.','IGN unavailable. Manual entry is available.');}
   finally{clearTimeout(timeout);if(n===this.seq){this.searching=false;this.cd.markForCheck();}}
  },400);
 }
}
