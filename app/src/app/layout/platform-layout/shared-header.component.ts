import {minimal11y4} from '../../services/pwa11y4';
import {HostListener as Resize11y3} from '@angular/core';
import {gdOwnerDestination} from '../../services/login-destination';
import { gdText } from '../../services/gd-text-size';
import {isTestSite} from '../../services/portal-policy';
import {PushButtonComponent} from '../../workspace/push-button.component';
import {explicitAsset} from '../../services/workspace-navigation';
import {MessageBadgeComponent} from '../../messaging/message-badge.component';
import {messagingText} from '../../messaging/messaging-text';
import {accountHeaderText} from '../../services/account-header';
import {SiteTextPipe} from '../../home/site-text.pipe';
import {PLATFORM_ADMIN_TEXT} from '../../platform-admin/platform-admin.text';
import {Component,OnInit} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {NavigationEnd,Router,RouterModule} from '@angular/router';
import {ServicesService} from 'godigital-lib';
import {AssetAccessService} from '../../services/asset-access.service';
import {LanguageService} from '../../services/language.service';
import {SiteContentService} from '../../home/site-content-service/site-content.service';
import {MARKETPLACE_TRANSLATIONS} from '../../services/marketplace-translations';
import {DISCOVERY_TEXT} from '../../services/discovery-text';
import {dedicatedAsset} from '../../services/asset-domain';
import {boatPath} from '../../services/boat-routing';

/** Platform navigation for owner pages, independent of any asset's branding. */
@Component({selector:'app-shared-header',standalone:true,imports: [PushButtonComponent,MessageBadgeComponent,SiteTextPipe,CommonModule,FormsModule,RouterModule],templateUrl:'./shared-header.component.html',styleUrls:['./platform-layout.component.scss']})
export class SharedHeaderComponent implements OnInit {
 small11y3=typeof window!=='undefined'&&window.matchMedia('(max-width: 700px)').matches;
 @Resize11y3('window:resize')
 resize11y3(){this.small11y3=window.matchMedia('(max-width: 700px)').matches;}
 get compact11y3(){return this.small11y3&&/^\/owner\/listings\/?(?:[?#]|$)/.test(this.router.url);}
 @Resize11y3('document:click',['$event'])
 outside11y3(event:Event){
   if(this.simple11y4&&event.target instanceof Element&&!event.target.closest('.minimal11y4 details')){
    document.querySelector('.minimal11y4 details[open]')?.removeAttribute('open');
    this.settings11y4=false;
   }
   if(this.compact11y3&&event.target instanceof Element&&!event.target.closest('.mode11y3')){
    document.querySelector('.slim11y3 .mode11y3[open]')?.removeAttribute('open');
   }
 }
 settings11y4=false;
 get simple11y4(){return minimal11y4(this.access);}
 get home11y4(){const path=this.router.url.split(/[?#;]/)[0];return path===(this.managementMenu?'/owner/dashboard':this.access.onOwnerSite?'/':'/locations');}
 readonly textSettings = gdText;
 showTextSettings = false;
 closeAfterLink(event:MouseEvent){
  const el=event.target as HTMLElement;
  const nav=el.closest('.mobile-bottom-nav');
  const opening=nav?el.closest('summary')?.parentElement:null;
  if(opening)nav?.querySelectorAll('details[open]').forEach(d=>{if(d!==opening)d.removeAttribute('open');});
  if(el.closest('a'))el.closest('header')?.querySelectorAll('details[open]').forEach(d=>d.removeAttribute('open'));
 }
 get footerSection(): 'home'|'assets'|'bookings'|'account'|null {
  const path=this.router.url.split(/[?#;]/,1)[0].replace(/\/$/,'')||'/';
  if(path==='/')return 'home';
  if(this.simple11y4 && ['/owner/customers','/owner/site-settings','/owner/activity/ratings','/owner/activity/payments','/account/payments','/account/ratings'].includes(path))return 'account';
  if(/^\/(owner\/activity\/(reservations|ratings|payments)|account\/(bookings|ratings|payments)|messages)(\/|$)/.test(path)||
    /\/(admin\/(reservations|calendar)|my-bookings)(\/|$)/.test(path))return 'bookings';
  if(/^\/(account|owner\/payments)(\/|$)/.test(path))return 'account';
  if(/^\/(owner|concierge|platform\/admin)(\/|$)/.test(path))return 'assets';
  return null;
 }
 get site(){return explicitAsset(this.router.url)||dedicatedAsset();}
 get compactWelcome(): boolean {
   return !this.authenticated && !this.site && !this.access.onOwnerSite &&
     this.router.url.split(/[?#]/)[0] === '/';
 }
 get showMarketplaceSearch(): boolean {
  return !this.site && !this.access.onOwnerSite && !this.access.isPlatformAdmin &&
    (!this.access.isManager || this.access.viewMode === 'client') && !this.access.firstListingView;
 }
 get modeSwitchLabel(): string {
  return this.accountText(this.access.viewMode === 'owner' ? 'enterRenterMode' :
    this.access.accountMode === 'concierge' ? 'conciergeView' : 'returnToOwner');
 }
 readonly gdTest11o=typeof location!=='undefined'&&isTestSite(location.hostname);
 get marketplaceHref(): string {
  return typeof location !== 'undefined' && isTestSite(location.hostname)
    ? 'https://test-platform.godirect.fr/locations' : 'https://godirect.fr/locations';
 }
 get managementMenu(): boolean { return this.authenticated && this.access.isManager && this.access.viewMode==='owner'; }
 get assetActionPath(){const s=this.site;return s?boatPath(this.managementMenu?'/admin/reservations':'/reserver',s.assetId,s.assetType):'/';}
 get calendarPath(){const s=this.site;return s?boatPath('/admin/calendar',s.assetId,s.assetType):'/';}
 get bookingPath(){const s=this.site;if(!this.managementMenu)return '/account/bookings';if(this.access.isOwner)return '/owner/activity/reservations';return s?boatPath('/admin/reservations',s.assetId,s.assetType):'/concierge/activity/reservations';}
 messageLabel(){return messagingText(this.language.currentLanguage,0);}
  get adminLabel(){return this.text.tFromContent(this.content,'ui.platformAdmin.title',this.language.currentLanguage,this.language.currentLanguage==='fr'?'Administration GoDirect':'GoDirect administration');}
  adminNav(key:string){const lang=this.language.currentLanguage;return this.text.tFromContent(this.content,'ui.platformAdmin.'+key,lang,PLATFORM_ADMIN_TEXT[lang]?.[key]||PLATFORM_ADMIN_TEXT.en[key]||key);}
  readonly languages=['fr','en','es','it','de','nl','ru'];
  readonly year=new Date().getFullYear();
  content:any;leaving=false;error='';
  constructor(public access:AssetAccessService,public language:LanguageService,private text:SiteContentService,private router:Router,private main:ServicesService){}
  private pages:string[]=[];
  private pageIndex=-1;
  private replaying=false;
  get canGoBack(){return !this.replaying&&this.pageIndex>0;}
  get canGoForward(){return !this.replaying&&this.pageIndex+1<this.pages.length;}
  async moveHistory(offset:number){
   const index=this.pageIndex+offset;
   if(this.replaying||index<0||index>=this.pages.length)return;
   this.replaying=true;
   try{if(await this.router.navigateByUrl(this.pages[index],{replaceUrl:true})){this.pageIndex=index;this.pages[index]=this.router.url;}}
   finally{this.replaying=false;}
  }
  async ngOnInit(){
   this.pages=[this.router.url];this.pageIndex=0;
   this.router.events.subscribe(event=>{
    if(!(event instanceof NavigationEnd)||this.replaying||this.pages[this.pageIndex]===event.urlAfterRedirects)return;
    if(this.simple11y4){this.settings11y4=false;document.querySelector('.minimal11y4 details[open]')?.removeAttribute('open');}
   this.pages=this.pages.slice(0,this.pageIndex+1);
    this.pages.push(event.urlAfterRedirects);
    if(this.pages.length>50)this.pages.shift();
    this.pageIndex=this.pages.length-1;
   });
   try{this.content=await this.text.getContent();}catch{}}
  accountText(key:string){return accountHeaderText(this.language.currentLanguage,key);}
  get authenticated(){return this.access.isAuthenticated;}
  setLanguage(value:string){if(this.language.isSupportedLanguage(value))this.language.setLanguage(value);}
  t(key:string):string {
    const lang=this.language.currentLanguage;
    if(key==='skip'){const copy:Record<string,string>={fr:'Aller au contenu',en:'Skip to content',es:'Ir al contenido',it:'Vai al contenuto',de:'Zum Inhalt springen',nl:'Naar inhoud',ru:'Перейти к содержимому'};return this.text.tFromContent(this.content,'common.skipToContent',lang,copy[lang]||copy.en);}
    const discovery:Record<string,string>={home:'back',find:'find',listings:'manage'};
    const field=discovery[key]||key;
    const fallback=discovery[key]?(DISCOVERY_TEXT[lang]?.[field]||DISCOVERY_TEXT.en[field]):(MARKETPLACE_TRANSLATIONS[lang]?.[field]||MARKETPLACE_TRANSLATIONS.en[field]);
    return this.text.tFromContent(this.content,`ui.${discovery[key]?'discovery':'marketplace'}.${field}`,lang,fallback||key);
  }
  authenticate(mode:'login'|'signup'){
    const customer=typeof window!=='undefined' && window.location.hostname==='client.godirect.fr';
    const current=this.router.url||'/';
    const ownerSignup=mode==='signup'&&!customer&&current.startsWith('/owner');
    const returnUrl=this.access.onOwnerSite?current:ownerSignup?'/owner/listings':
      current==='/'?(mode==='signup'?'/locations':undefined):current.startsWith('/')&&!current.startsWith('//')?current:'/locations';
    void this.router.navigate(['/account/'+mode],{queryParams:{role:gdOwnerDestination(current)?'assetOwner':'customer',returnUrl}});
  }
  profile(){void this.router.navigateByUrl('/account/profile');}
  bookings(){void this.router.navigateByUrl(this.access.isOwner?'/owner/activity/reservations':'/account/bookings');}
  async logout(){
    if(this.leaving)return;this.leaving=true;this.error='';
    try{
      await this.access.signOut();
      const svc:any=this.main;
      try{if(typeof svc.setLoggedUser==='function')await svc.setLoggedUser(undefined);else svc.bnUserO?.next(null);}catch{}
      try{localStorage.removeItem('loggedUser');sessionStorage.removeItem('loggedUser');}catch{}
      if(window.location.hostname==='admin.godirect.fr'){
        window.location.replace('https://godirect.fr/');
        return;
      }
      await this.router.navigateByUrl('/',{replaceUrl:true});
    }catch{this.error=this.text.tFromContent(this.content,'common.error',this.language.currentLanguage,this.language.currentLanguage==='fr'?'Impossible de vous déconnecter. Réessayez.':'Unable to log out. Please try again.');}
    finally{this.leaving=false;}
  }
}
