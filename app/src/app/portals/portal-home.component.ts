import {Component,OnInit} from '@angular/core';import {Router} from '@angular/router';
import {ReservationAuthService} from '../services/reservation-auth.service';
import {portalFor} from '../services/portal-policy';import {AssetAccessService} from '../services/asset-access.service';import {LanguageService} from '../services/language.service';
@Component({standalone:false,selector:'app-portal-home',templateUrl:'./portal-home.component.html',styleUrls:['./portal-home.component.scss']})
export class PortalHomeComponent implements OnInit {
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
  const labels:Record<string,string>={clickandboat:'Click&Boat',airbnb:'Airbnb',booking:'Booking.com',lacentrale:'La Centrale',leboncoin:'Leboncoin',seloger:'SeLoger'};
  return labels[provider]||provider;
 }
 formatPrice(price:{amount:number;currency:string}):string {
  return new Intl.NumberFormat(this.fr?'fr-FR':'en',{style:'currency',currency:price.currency,minimumFractionDigits:0,maximumFractionDigits:2}).format(price.amount);
 }
 priceUnit(unit:string):string {
  const labels:Record<string,[string,string]>={hour:['par heure','per hour'],day:['par jour','per day'],night:['par nuit','per night']};
  return (labels[unit]||labels.day)[this.fr?0:1];
 }
 private async restoreSiteSession(){
  try{await this.auth.user();await this.access.refresh();}
  catch{/* A visitor without a session can still use the public storefront. */}
  finally{this.restoringSession=false;}
 }
async ngOnInit(){if(this.portal==='asset'){void this.restoreSiteSession();try{const r=await fetch('/api/site-home',{cache:'no-store'});if(!r.ok)throw Error();this.site=await r.json();document.title=this.site.title;}catch{this.failed=true;}return;}if(typeof document!=='undefined')document.title=this.concierge?'GoDirect | Espace concierge':'GoDirect | Votre site de location en direct';if(this.portal==='concierge'){try{await this.auth.user();await this.access.refresh();if(this.access.isAuthenticated)void this.router.navigateByUrl('/concierge');}catch{}}}
 get fr(){return this.language.currentLanguage==='fr';}
 get concierge(){return this.portal==='concierge';}
}
