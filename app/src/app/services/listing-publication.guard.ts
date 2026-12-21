import { dedicatedAsset, internalAssetUrl } from './asset-domain';
import {AssetAccessService} from './asset-access.service';
import {Injectable} from '@angular/core';
import {CanActivateChild,ActivatedRouteSnapshot,RouterStateSnapshot,Router,UrlTree} from '@angular/router';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';
import {ReservationAuthService} from './reservation-auth.service';
@Injectable({providedIn:'root'})
export class ListingPublicationGuard implements CanActivateChild{
 constructor(private http:HttpClient,private auth:ReservationAuthService,private router:Router,private access:AssetAccessService){}
 async canActivateChild(_route:ActivatedRouteSnapshot,state:RouterStateSnapshot):Promise<boolean|UrlTree>{
  const parts=internalAssetUrl(state.url).split(/[?#]/)[0].split('/').filter(Boolean);const [type,id,section]=parts;
  if(!['boat','car','property','parking','pool'].includes(type)||!id)return true;
  const site=dedicatedAsset(),differentAsset=!!site&&(site.assetType!==type||site.assetId!==id);
  // Authorize the requested booking scope directly. Header refreshes may change the shared UI scope while this guard runs.
  if(section==='admin'&&parts[3]==='reservations'){
   try{
    const headers=await this.auth.headers();
    const context=await firstValueFrom(this.http.get<any>('/api/me/context',{headers,params:{type,id}}));
    if(context?.scope===type+'/'+id&&(context.ownsAsset===true&&(!differentAsset||context.ownsSite===true)||!differentAsset&&parts.length===4&&context.managementPermissions?.bookings===true))return true;
   }catch(err:any){
    // A denied scope is never a reason to retry login.
    const expired=err?.status===401||['auth/user-token-expired','auth/invalid-user-token'].includes(err?.code);
    if(expired||err?.message==='Connectez-vous pour continuer.'){
     return this.router.createUrlTree(['/account/login'],{queryParams:{
      role:'assetOwner',returnUrl:state.url,...(expired?{chooseAccount:'1',expired:'1'}:{})
     }});
    }
   }
   return this.router.createUrlTree(['/__asset_unavailable'],{queryParams:{reason:'management'}});
  }
  // The public landing page needs no Firebase login, including on a fresh dedicated hostname.
  const landing=!section||section==='home';
  const visibility='/api/listings/'+encodeURIComponent(type)+'/'+encodeURIComponent(id)+'/visibility';
  let publicLookupFailed=false;
  if(landing||differentAsset){
   try{
    const v=await firstValueFrom(this.http.get<any>(visibility));
    if(differentAsset&&v?.siteMatches!==true)return this.router.parseUrl('/__asset_unavailable');
    if(landing&&v?.public===true)return true;
   }catch{
    publicLookupFailed=true;
    if(differentAsset)return this.router.createUrlTree(['/__asset_unavailable'],{queryParams:{reason:'lookup'}});
   }
  }
  let headers;try{headers=await this.auth.headers();}catch{}
  await this.access.refresh(type,id);
  const manager=this.access.canManageFor(type,id);
  if(section==='admin'&&['site-content','content','pricing-model'].includes(parts[3]||'')&&this.access.canManageFor(type,id,'content')){if(this.access.isPlatformAdmin)return this.router.parseUrl('/platform/admin/assets/'+type+'/'+id+'?action=edit');if(this.access.isOwnerOf(type,id))return this.router.parseUrl('/owner/listings?editType='+type+'&editId='+id);}
  if(section==='admin'){const tail=parts[3]||'';const delegatedRoute=parts.length===4&&(['site-content','content'].includes(tail)?this.access.canManageFor(type,id,'content'):tail==='reservations'?this.access.canManageFor(type,id,'bookings'):false);const allowed=this.access.isOwnerOf(type,id)||delegatedRoute;return allowed?true:this.router.createUrlTree(['/__asset_unavailable'],{queryParams:{reason:'management'}});}
  // Authorized private preview never changes public listing eligibility.
  if(manager)return true;
  // Existing customer and owner reservations, payments and account pages remain available.
  if(section&&(/^(my-|login|signup|forgotpwd|bookings|booking-detail|payment|deposit|offer|proposal|owner)/.test(section)))return true;
  if(landing)return this.router.createUrlTree(['/__asset_unavailable'],{queryParams:publicLookupFailed?{reason:'lookup',type,id}:{type,id}});
  try{const v=await firstValueFrom(this.http.get<any>(`/api/listings/${encodeURIComponent(type)}/${encodeURIComponent(id)}/visibility`,{headers}));return v.public||v.owner?true:this.router.parseUrl(dedicatedAsset()?'/__asset_unavailable':v.owner?'/owner/listings':'/?listing=offline');}catch{return this.router.parseUrl(dedicatedAsset()?'/__asset_unavailable':'/?listing=unavailable');}
 }
}
