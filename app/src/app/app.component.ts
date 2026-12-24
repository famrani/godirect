import {GdSidebar} from './services/gd-sidebar.service';
import {GdLoading} from './services/gd-loading';
import {LanguageService as GdMenuLanguage} from './services/language.service';
import {toSignal as gdToSignal} from '@angular/core/rxjs-interop';
import {map as gdMap} from 'rxjs/operators';
import {portalOrigin as gdOrigin,portalFor as gdPortal} from './services/portal-policy';
import {inject as gdInject} from '@angular/core';
import {AssetAccessService as GdAccess} from './services/asset-access.service';
import {LegalService} from './services/legal.service';
/* eslint-disable @typescript-eslint/naming-convention */
import { AfterViewInit, Component, ElementRef, OnInit, Inject, ViewChild } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Platform } from '@ionic/angular';
import { SplashScreen } from '@awesome-cordova-plugins/splash-screen/ngx';
import { StatusBar } from '@awesome-cordova-plugins/status-bar/ngx';
import { Router, NavigationEnd } from '@angular/router';
import * as AOS from 'aos';
import { FormGroup, FormBuilder, Validators } from '@angular/forms';
import { Subscription } from 'rxjs';
import { NgxSpinnerService } from 'ngx-spinner';

import { UtilsService, } from 'godigital-lib';
import { ServicesService, UsersService, OBJECTNAME } from 'godigital-lib';
import { LocalUtilsService } from './services/services.service';
import { Geolocation } from '@awesome-cordova-plugins/geolocation/ngx';
import { PendingOfferLoginModalService } from './services/pending-offer-login-modal.service';
import { SeoService } from './services/seo.service';
import { filter } from 'rxjs/operators';

declare let what3words: any;

@Component({
  standalone: false,
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['./app.component.css'],
})
export class AppComponent implements OnInit, AfterViewInit {
 readonly gdLoading=gdInject(GdLoading);
 readonly gdSidebar=gdInject(GdSidebar);
 gdSidebarLabel(role:string,key:string,label:string){
  const n=this.gdSidebar.count(role,this.gdAccess.authenticatedUid,key);
  const fr=this.gdMenuLanguage.currentLanguage==='fr';
  return n?label+' · '+n+' '+(key==='messages'?(fr?'non lu(s)':'unread'):(fr?'à traiter':'pending')):label;
 }
 readonly gdAccess=gdInject(GdAccess);
 readonly gdLinks=[
 ['users','Utilisateurs','M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M17 4q6 3 0 7 M18 15q4 1 4 6'],
 ['assets','Biens','M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
 ['trips','Réservations','M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18'],
 ['sites','Sites','M2 5h20v14H2z M2 9h20 M6 7h1'],
 ['messages','Messagerie','M3 4h18v13H9l-6 4z M7 9h10 M7 12h6'],
 ['profile','Mon profil','M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21q0-7 8-7t8 7']
 ];
 readonly gdMenuLanguage=gdInject(GdMenuLanguage);
 private readonly gdRouteTick=gdToSignal(gdInject(Router).events.pipe(filter(event=>event instanceof NavigationEnd)));
 private readonly gdContextTick=gdToSignal(this.gdAccess.contextUpdates.pipe(gdMap(()=>({}))));
 private readonly gdAppMode=typeof window!=='undefined'&&
   (window.matchMedia?.('(display-mode: standalone)').matches||(window.navigator as Navigator & {standalone?:boolean}).standalone===true);
 private readonly gdHost=typeof window==='undefined'?'':window.location.hostname;
 get gdGuideReturn():boolean {
   if(!this.gdAppMode)return false;
   this.gdContextTick();
   const a=this.gdAccess,p=this.router.url.split(/[?#;]/,1)[0];
   return a.isAuthenticated&&a.isOwner&&!a.isPlatformAdmin&&!a.sitePreview&&a.viewMode==='owner'&&
     (p==='/account/profile'||p==='/owner/payments'||p==='/owner/site-settings'||p==='/owner/listings'||p.startsWith('/owner/listings/'));
 }
 get gdManagementRole():string {
   this.gdRouteTick();
   this.gdContextTick();
   const a=this.gdAccess;
   if(this.gdAppMode||!a.isAuthenticated||a.sitePreview)return '';
   const url=this.router.url,path=url.split(/[?#;]/,1)[0].replace(/\/$/,'')||'/';
   const q=new URLSearchParams(url.split('?')[1]?.split('#')[0]||'');
   if(['client','rentals'].includes(q.get('view')||'')||q.get('preview')==='renter'||
      /^\/(?:site-client|owner\/client-view|locations|account\/(?:bookings|rental-history))(?:\/|$)/.test(path))return '';
   const asset=/^\/(boat|property|car|pool|parking)\/([^/]+)\/(?:admin(?:\/|$)|owner\/|calendar(?:\/|$))/.exec(path)||
     /^\/asset-calendar\/(boat|property|car|pool|parking)\/([^/]+)$/.exec(path);
   const concierge=/^\/(?:concierge|managed-portfolio)(?:\/|$)/.test(path);
   const owner=/^\/(?:owner|site-management)(?:\/|$)/.test(path);
   const admin=/^\/platform\/admin(?:\/|$)/.test(path);
   // Owner navigation can render while the aggregate manager flag is pending.
   if(!a.isManager){
     return a.isOwner && a.viewMode==='owner' && (owner || path==='/installer') ? 'owner' : '';
   }
   if(!asset&&!concierge&&!owner&&!admin&&a.viewMode!=='owner'&&
      !(gdPortal(this.gdHost)==='admin'&&a.isPlatformAdmin&&/^\/(messages|account\/profile)$/.test(path)))return '';
   if(admin)return a.isPlatformAdmin?'admin':'';
   if(concierge&&a.isConcierge)return 'concierge';
   if(a.isOwner&&(owner||a.siteManagerMode||asset&&a.isOwnerOf(asset[1],asset[2])))return 'owner';
   if(a.isPlatformAdmin)return 'admin';
   if(a.isConcierge&&(!a.isOwner||asset||gdPortal(this.gdHost)==='concierge'))return 'concierge';
   return a.isOwner?'owner':'';
 }
 get gdSection():string {
   const url=this.router.url,p=url.split(/[?#;]/,1)[0].replace(/\/$/,'');
   if(p==='/owner/dashboard'||p==='/owner')return 'dashboard';
   if(p==='/installer')return 'install11j';
   if(p==='/platform/admin'){
     const tab=new URLSearchParams(url.split('?')[1]?.split('#')[0]||'').get('tab')||'';
     return ['users','sites','trips','messages','profile'].includes(tab)?tab:'assets';
   }
   if(p==='/messages')return 'messages';
   if(/^\/account\//.test(p)||p.endsWith('/alerts'))return 'profile';
   if(p==='/owner/site-settings'||p==='/site-management')return 'sites';
   if(/\/(?:payments|warranty-charge)(?:\/|$)/.test(p)||url.endsWith('#payments'))return this.gdManagementRole==='admin'?'trips':'payments';
   if(/\/(?:reservations|bookings|booking-detail-v2|external-bookings|new-reservation|offers|proposals|calendar|asset-calendar)(?:\/|$)/.test(p))return 'trips';
   if(p.endsWith('/customers'))return 'customers';
   if(/\/(?:ratings|feedbacks)$/.test(p)&&this.gdManagementRole==='owner')return 'ratings';
   return 'assets';
 }
 get gdShowInstall11k():boolean {
   return typeof window!=='undefined' && !this.gdAppMode && !(window as any).gdInstall11j?.installed;
 }
 readonly gdWorkLinks=[
   ['dashboard','Tableau de bord','Dashboard','bi-speedometer2','/owner/dashboard','',''],
   ['assets','Mes biens','My listings','bi-grid','/owner/listings','/concierge',''],
   ['trips','Réservations','Bookings','bi-calendar-event','/owner/activity/reservations','/concierge/activity/reservations','bookings'],
   ['messages','Messagerie','Messages','bi-chat-dots','/messages','/messages',''],
   ['customers','Clients','Customers','bi-people','/owner/customers','/concierge/customers','customers'],
   ['ratings','Mes avis','Reviews','bi-star','/owner/activity/ratings','',''],
   ['payments','Paiements','Payments','bi-credit-card','/owner/activity/payments','/concierge','payments'],
   ['profile','Mon profil','My profile','bi-person','/account/profile','/account/profile',''],
   ['sites','Configuration du site','Site settings','bi-gear','/owner/site-settings','','']
 ];
 gdWorkLabel(link:string[],role:string){
   const en=this.gdMenuLanguage.currentLanguage!=='fr';
   if(role==='concierge'&&link[0]==='assets')return en?'Managed listings':'Biens délégués';
   return link[en?2:1];
 }
 gdWorkAllowed(link:string[],role:string){
   return role==='owner'||!!link[5]&&(!link[6]||this.gdAccess.canConcierge(link[6])||this.gdAccess.canUse(link[6]));
 }
 gdAdminHref(key:string){
   if(['profile','messages'].includes(key)||['admin','local'].includes(gdPortal(this.gdHost)))return '';
   return gdOrigin('admin',this.gdHost)+'/platform/admin?tab='+encodeURIComponent(key);
 }

  @ViewChild('unknownPrefixDialog') private unknownPrefixDialog?: ElementRef<HTMLDialogElement>;
  unknownPrefix = '';
  prefixAvailable = false;

  get prefixNoticeFrench(): boolean {
    return !this.localUtilsSvc.language?.startsWith('en');
  }

  ngAfterViewInit(): void {
    this.unknownPrefixDialog?.nativeElement.showModal();
  }

  dismissPrefixNotice(): void {
    this.unknownPrefixDialog?.nativeElement.close();
  }

  private loggedUserSub?: Subscription;
  private lastLoginIdentity = '';
  constructor(
    public router: Router,
    public platform: Platform,
    public splashScreen: SplashScreen,
    public statusBar: StatusBar,
    public mainSvc: ServicesService,
    public localUtilsSvc: LocalUtilsService,
    public usersSvc: UsersService,
    public utilSvc: UtilsService,
    public spinner: NgxSpinnerService,
    public geolocation: Geolocation,
    public fb: FormBuilder,
    private pendingOfferLoginModal: PendingOfferLoginModalService,
    private seo: SeoService,
    private legal: LegalService,
    @Inject(DOCUMENT) private document: Document,
  ) {
  }

  ngOnInit() {
    this.gdSidebar.start(()=>({role:this.gdManagementRole,uid:this.gdAccess.authenticatedUid}));
    this.gdAccess.contextUpdates.subscribe(()=>this.gdSidebar.changed());
    const browser = this.document.defaultView;
    if (browser && ['godirect.fr', 'test-platform.godirect.fr'].includes(browser.location.hostname)
      && browser.location.pathname === '/') {
      const url = new URL(browser.location.href);
      const prefix = url.searchParams.get('unknownPrefix') || '';
      if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(prefix)) {
        this.unknownPrefix = prefix;
        this.prefixAvailable = url.searchParams.get('prefixAvailable') === '1';
        url.searchParams.delete('unknownPrefix');
        url.searchParams.delete('prefixAvailable');
        browser.history.replaceState(browser.history.state, '', url.href);
      }
    }
    AOS.init();
    this.localUtilsSvc.language = this.utilSvc.getLanguage() ?? 'en';
    this.mainSvc.setLanguage(this.localUtilsSvc.language);

    this.router.events.pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd)).subscribe(event => {
      this.gdSidebar.changed();
      this.seo.update(event.urlAfterRedirects);
      this.document.documentElement.lang = this.localUtilsSvc.language || 'fr';
    });
    this.seo.update(this.router.url || '/');

    this.initializeApp();
  }

  private watchLoggedUser(): void {
    const svc: any = this.mainSvc as any;
    const userObservable = typeof svc.getLoggedUser === 'function'
      ? svc.getLoggedUser()
      : typeof svc.getUser === 'function'
        ? svc.getUser()
        : svc.bnUserO;

    if (userObservable && typeof userObservable.subscribe === 'function') {
      this.loggedUserSub?.unsubscribe();
      this.loggedUserSub = userObservable.subscribe((user: any) => this.handleLoggedUser(user || svc.bnUser || svc.currentUser));
    } else {
      this.handleLoggedUser(svc.bnUser || svc.currentUser);
    }
  }

  private handleLoggedUser(user: any): void {
    if (!user) {
      this.lastLoginIdentity = '';
      return;
    }
    const identity = String(user.userId || user.uid || user.id || user.email || '').trim();
    if (!identity || identity === this.lastLoginIdentity) return;
    this.lastLoginIdentity = identity;
    setTimeout(async () => {
      if(/^\/owner\/listings\/[^/]+\/[^/]+\/documents(?:[?#]|$)/.test(this.router.url)||this.router.url.startsWith('/platform/admin/documents')||this.router.url.startsWith('/platform/admin/legal')||this.router.url.startsWith('/account/signup')||this.router.url.startsWith('/account/accept-terms'))return;
      try{const status=await this.legal.ensure();if(identity!==this.lastLoginIdentity)return;if(status&&status.role!=='customer'&&status.accepting&&!status.accepted){await this.router.navigate(['/account/accept-terms'],{queryParams:{role:status.role,returnUrl:this.router.url}});return;}await this.pendingOfferLoginModal.checkAfterLogin(user);}catch{/* API guard still prevents unaccepted business operations. */}
    }, 250);
  }

  async initializeApp() {
    let value2;
    let error;
    this.utilSvc.appName = 'Alegria';

    let platform = await this.utilSvc.getPlatformEnv() as string;
    if (platform !== 'dev' && platform !== 'test' && platform !== 'prod') {
      platform = 'test';
    }

    this.platform.ready().then(async () => {
      const autoHide = true;
      if (this.platform.is('cordova')) {
        this.statusBar.hide();
      }

      this.mainSvc.bootstrap(platform).then(
        () => {
          console.log('version =', this.mainSvc.version);
          if (this.platform.is('cordova')) {
            this.splashScreen.hide();
          }
          this.watchLoggedUser();
          value2 = this.utilSvc.getUid();
          try {
            if (value2) {
              const autoLogin = this.localUtilsSvc.processLogin(undefined, undefined, value2);
              const timeout = new Promise(resolve => setTimeout(() => resolve(null), 8000));
              Promise.race([autoLogin, timeout]).catch(() => null);
            }
          } catch (e) { }
        });
    });
  }
}
