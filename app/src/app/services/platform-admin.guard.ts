import {ReservationAuthService} from './reservation-auth.service';
import {ADMIN_LOGIN_HOME} from './login-destination';
import {Injectable} from '@angular/core';import {CanActivate,Router,UrlTree} from '@angular/router';import {AssetAccessService} from './asset-access.service';
@Injectable({providedIn:'root'})export class PlatformAdminGuard implements CanActivate{constructor(private access:AssetAccessService,private router:Router){}async canActivate(_route:any,state:any):Promise<boolean|UrlTree>{if(await this.access.checkPlatformAdmin())return true;return this.router.createUrlTree(['/admin-access'],{queryParams:{reason:this.access.adminAccessFailure||'session_check_failed',returnUrl:state.url}});}}

@Injectable({providedIn:'root'})export class OwnerWorkspaceGuard implements CanActivate {
 constructor(private access:AssetAccessService,private router:Router,private gdOwnerSession:ReservationAuthService){}
 async canActivate(_route:any,state:any):Promise<boolean|UrlTree>{
  const login=()=>this.router.createUrlTree(['/account/login'],{queryParams:{returnUrl:state.url}});
  let uid:string;
  try{uid=(await this.gdOwnerSession.user()).uid;}catch{return login();}
  // Auth and the header can start a newer context request during initial navigation.
  for(let attempt=0;attempt<2;attempt++){
   await this.access.refresh();
   const deadline=Date.now()+10500;
   while(this.access.authenticatedUid===uid && this.access.accountMode==='loading' && Date.now()<deadline){
    await new Promise<void>(resolve=>setTimeout(resolve,100));
   }
   if(this.access.authenticatedUid!==uid)return login();
   if(this.access.accountMode==='loading')continue;
   if(this.access.isPlatformAdmin)return this.router.parseUrl('/platform/admin');
   if(/^\/owner\/customers\/?(?:[?#]|$)/.test(state.url) && this.access.onOwnerSite)
    return this.access.siteManagerMode || this.router.parseUrl('/account/bookings');
   return this.access.isOwner || this.router.parseUrl('/account/bookings');
  }
  return this.router.createUrlTree(['/account/login'],{queryParams:{chooseAccount:'1',returnUrl:state.url}});
 }
}

@Injectable({providedIn:'root'}) export class ManagementWorkspaceGuard implements CanActivate {
 constructor(private access:AssetAccessService,private router:Router){}
 async canActivate():Promise<boolean|UrlTree>{await this.access.refresh();return this.access.isAuthenticated||this.router.parseUrl('/account/login');}
}

@Injectable({providedIn:'root'}) export class LegacySpacesGuard implements CanActivate {
 constructor(private access:AssetAccessService,private router:Router,private session:ReservationAuthService){}
 async canActivate():Promise<UrlTree>{
  try{await this.session.user();}catch{return this.router.createUrlTree(['/account/login']);}
  if(await this.access.checkPlatformAdmin())return this.router.parseUrl(ADMIN_LOGIN_HOME);
  await this.access.refresh();
  return this.router.parseUrl(this.access.isOwner?'/owner/listings':'/locations');
 }
}
