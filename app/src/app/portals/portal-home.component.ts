import {gdActiveTypes} from '../services/runtime-firebase';
import {Component,OnDestroy,OnInit} from '@angular/core';import {Router} from '@angular/router';
import {Subscription} from 'rxjs';
import {ReservationAuthService} from '../services/reservation-auth.service';
import {portalFor} from '../services/portal-policy';import {AssetAccessService} from '../services/asset-access.service';import {LanguageService} from '../services/language.service';
@Component({standalone:false,selector:'app-portal-home',templateUrl:'./portal-home.component.html',styleUrls:['./portal-home.component.scss']})
export class PortalHomeComponent implements OnInit,OnDestroy {
 gdExpanded=false;
 get gdShortText(){return String(this.site?.intro||'').trim().replace(/\s+/g,' ');}
 get gdLongIntro(){return this.gdShortText.length>220;}
 get gdIntroPreview(){
  const text=this.gdShortText;
  if(text.length<=220)return text;
  const cut=text.slice(0,219).replace(/[\uD800-\uDBFF]$/,'');
  const end=cut.lastIndexOf(' ');
  return (end>145?cut.slice(0,end):cut).trimEnd()+'…';
 }

 readonly showPhoneInstall = typeof window !== 'undefined'
   && /iPhone|Android.*Mobile/i.test(window.navigator.userAgent)
   && !(window.navigator as Navigator & {standalone?: boolean}).standalone
   && !window.matchMedia('(display-mode: standalone)').matches;

 readonly portal=typeof window==='undefined'?'owner':portalFor(window.location.hostname);
 constructor(public language:LanguageService,public access:AssetAccessService,private router:Router,private auth:ReservationAuthService){}
 site:any;failed=false;restoringSession=true;
 selectedType='';
 get assetTypes():string[]{return [...new Set<string>((this.site?.cards||[]).map((card:any)=>String(card.type||'other')))];}
 get visibleCards(){return (this.site?.cards||[]).filter((card:any)=>!this.selectedType||String(card.type||'other')===this.selectedType);}
 categoryLabel(type:string):string{
  const labels:Record<string,[string,string]>={boat:['Bateaux','Boats'],car:['Voitures','Cars'],property:['Logements','Accommodation'],parking:['Parkings','Parking'],pool:['Piscines','Pools'],other:['Autres','Other']};
  return (labels[type]||labels['other'])[this.fr?0:1];
 }
 reviewProvider(provider:string):string {
  const labels:Record<string,string>={clickandboat:'Click&Boat',airbnb:'Airbnb',booking:'Booking.com',samboat:'SamBoat',abritel:'Abritel',vrbo:'Vrbo',lacentrale:'La Centrale',leboncoin:'Leboncoin',seloger:'SeLoger'};
  return labels[provider]||provider;
 }
 formatPrice(price:{amount:number;currency:string}):string {
  return new Intl.NumberFormat(this.fr?'fr-FR':'en',{style:'currency',currency:price.currency,minimumFractionDigits:0,maximumFractionDigits:2}).format(price.amount);
 }
 priceUnit(unit:string):string {
  const labels:Record<string,[string,string]>={hour:['par heure','per hour'],day:['par jour','per day'],night:['par nuit','per night']};
  return (labels[unit]||labels.day)[this.fr?0:1];
 }
 private contextSubscription?:Subscription;
 private destroyed=false;
 private openingOwnerHome=false;

 private async openOwnerHome(){
  if(this.destroyed||this.openingOwnerHome)return;
  const url=this.router.parseUrl(this.router.url);
  const primary=url.root.children['primary'];
  if(primary?.segments.length||url.queryParamMap.get('preview')==='renter'||this.access.sitePreview||
    !this.access.siteManagerMode||!this.access.isOwner)return;
  this.openingOwnerHome=true;
  try {
   await this.router.navigateByUrl('/owner/dashboard',{replaceUrl:true});
  } finally {
   this.openingOwnerHome=false;
  }
 }

 private async restoreSiteSession(){
  this.contextSubscription=this.access.contextUpdates.subscribe(()=>{
   void Promise.resolve().then(()=>this.openOwnerHome()).catch(()=>{});
  });
  try {
   await this.auth.user();
   await this.access.refresh();
   await this.openOwnerHome();
  } catch {
   // Leave the storefront available while the account context is unknown.
  } finally {
   this.restoringSession=false;
  }
 }

 ngOnDestroy(){
  this.destroyed=true;
  this.contextSubscription?.unsubscribe();
 }
async ngOnInit(){if(this.portal==='asset'){void this.restoreSiteSession();try{const r=await fetch('/api/site-home',{cache:'no-store'});if(!r.ok)throw Error();this.site=gdFilterStorefront6c(await r.json());document.title=(!this.site.title||this.site.title==='Sorties en catamaran Côte d’Azur | Alegria Boat')?'goDirect | locations sans commissions':this.site.title;}catch{this.failed=true;}return;}if(typeof document!=='undefined')document.title=this.concierge?'GoDirect | Espace concierge':(this.fr?'goDirect | locations sans commissions':'GoDirect | Rent out directly');if(this.portal==='concierge'){try{await this.auth.user();await this.access.refresh();if(this.access.isAuthenticated)void this.router.navigateByUrl('/concierge');}catch{}}}
 get fr(){return this.language.currentLanguage==='fr';}
 get concierge(){return this.portal==='concierge';}
}

function gdFilterStorefront6c(page:any):any{
 if(!page || !Array.isArray(page.cards))return page;
 const cards=page.cards.filter((card:any)=>card&&gdActiveTypes.includes(card.type));
 const featuredCard=cards.find((card:any)=>card.type===page.featuredCard?.type&&card.id===page.featuredCard?.id)
   || cards.find((card:any)=>card.image)||null;
 return {...page,cards,featuredCard};
}

// GoDirect Focus 6c active categories
