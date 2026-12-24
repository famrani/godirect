import {gdContext} from './gd-profile-flight';
import {signal as gdSignal} from '@angular/core';
import {assetDomainSlug,dedicatedAsset} from './asset-domain';
import {portalFor,portalOrigin} from './portal-policy';
import {identityName,workspaceView,viewDestination,WorkspaceView} from './session-presentation';
import {explicitAsset} from './workspace-navigation';
import {Injectable,Optional} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {Router,NavigationEnd} from '@angular/router';
import {firstValueFrom,Subject,timeout} from 'rxjs';
import {StoreDbService,ServicesService} from 'godigital-lib';
import {ResourceContextService} from './resource-context.service';
@Injectable({providedIn:'root'})
export class AssetAccessService{
 private readonly gdHint=gdSignal<{uid:string;role:string}|null>(null);
 private readonly gdStatus=gdSignal({uid:'',failed:false});
 private gdContextFlight?:{key:string;task:Promise<void>};
 private gdSessionUid='';
 get gdContextFailed():boolean{
   const status=this.gdStatus();
   return status.failed && !!status.uid && status.uid===this.authenticatedUid;
 }
 get gdIdentityRole():string{
   const failed=this.gdContextFailed;
   const role=this.gdOriginalIdentity;
   if(!failed && role!=='loading')return role;
   const hint=this.gdHint();
   return hint && hint.uid===this.authenticatedUid?hint.role:failed?'gdUnavailable':'loading';
 }
 // Profile roles are for display only. They never grant access.
 gdProfileRole(uid:string,roles:string[]){
   if(!uid||uid!==this.authenticatedUid||!roles.length)return;
   const role=roles.includes('admin')?'admin':roles.includes('assetOwner')?'owner':roles.includes('concierge')?'concierge':'client';
   this.gdHint.set({uid,role});
 }
 async gd8RefreshAfterPhone(uid:string):Promise<void>{
   if(!uid||uid!==this.authenticatedUid)throw Error('session_changed');
   // Discard any context request started before the SMS was confirmed.
   this.gdContextFlight=undefined;
   this.request++;
   await this.refresh();
   if(uid!==this.authenticatedUid||this.state?.uid!==uid||this.gdContextFailed)throw Error('context_unavailable');
 }
 async refresh(...args:Parameters<AssetAccessService['gdOriginalRefresh']>):Promise<void>{
   const uid=this.authenticatedUid||'';
   if(uid!==this.gdSessionUid){this.gdHint.set(null);this.gdSessionUid=uid;}
   const key=JSON.stringify([uid,this.router?.url,args]);
   if(this.gdContextFlight?.key===key)return this.gdContextFlight.task;
   const flight={key,task:Promise.resolve()};
   this.gdContextFlight=flight;
   this.gdStatus.set({uid,failed:false});
   flight.task=this.gdCheckContext(flight,uid,args);
   return flight.task;
 }
 private async gdCheckContext(flight:{key:string;task:Promise<void>},uid:string,args:Parameters<AssetAccessService['gdOriginalRefresh']>){
   let timer:ReturnType<typeof setTimeout>|undefined;
   let failed=false;
   try{
     await Promise.race([this.gdOriginalRefresh(...args),new Promise<never>((_,reject)=>{
       timer=setTimeout(()=>reject(new Error('context_timeout')),18000);
     })]);
     failed=!!uid && this.gdOriginalIdentity==='loading';
   }catch(e:any){
     failed=!!uid;
     console.warn('[GoDirect] /api/me/context',e?.status??e?.name??'failed');
   }finally{
     if(timer!==undefined)clearTimeout(timer);
     if(this.gdContextFlight===flight){
       this.gdContextFlight=undefined;
       if(uid===(this.authenticatedUid||''))this.gdStatus.set({uid,failed});
     }
   }
 }
 
 private previewingSite = false;
 private accessState:any=null;
 private readonly contextUpdated=new Subject<void>();
 readonly contextUpdates=this.contextUpdated.asObservable();
 private get state(){return this.accessState;}
 private set state(value:any){
  this.accessState=value;
  this.contextUpdated.next();
 }
 private request=0;private readonly profile11=gdSignal<{uid:string;firstname:string;lastname:string}|null>(null);
 setAccountProfile11(uid:string,p:any){
  if(!uid||uid!==this.authenticatedUid||!p||[p.accountUid11,p.uid,p.userId].some(id=>id&&id!==uid))return;
  this.profile11.set({uid,firstname:String(p.firstname||p.firstName||''),lastname:String(p.lastname||p.lastName||'')});
 }
 private resetAccount11(){
  this.request++;this.avatarRequest++;this.avatarUid='';this.photo='';this.state=null;
  this.profile11.set(null);this.gdContextFlight=undefined;this.gdHint.set(null);
 }
 private preferredView:WorkspaceView='owner';switchingView=false;
 constructor(private http:HttpClient,private store:StoreDbService,private ctx:ResourceContextService,private router:Router,@Optional() private main?:ServicesService){router.events.subscribe(event=>{if(event instanceof NavigationEnd){this.updateSitePreview(event.urlAfterRedirects);this.rememberOwnerNavigation11L(event.urlAfterRedirects);void this.refresh();}});const a:any=this.store;const auth=a.firebaseauth||a.firebaseAuth||a.auth;if(auth?.onAuthStateChanged)auth.onAuthStateChanged(()=>{this.resetAccount11();window.dispatchEvent(new Event('gd-session-check'));void this.refresh();});const service:any=this.main;const stream=typeof service?.getLoggedUser==='function'?service.getLoggedUser():service?.bnUserO;stream?.subscribe?.(()=>{void this.refresh();});void this.refresh();}
 async signOut():Promise<void>{
   this.gdContextFlight=undefined;this.gdSessionUid='';this.gdHint.set(null);this.gdStatus.set({uid:'',failed:false});
 const current=this.user();try{if(current?.uid&&localStorage.getItem('gd.push.uid')===current.uid){const sdk=await import('firebase/messaging');const a:any=this.store;const auth=a.firebaseauth||a.firebaseAuth||a.auth;const m=sdk.getMessaging(auth.app?._delegate||auth.app);await sdk.deleteToken(m);localStorage.removeItem('gd.push.uid');}}catch{}this.request++;this.avatarRequest++;this.avatarUid='';this.photo='';this.state=null;this.profile11.set(null);this.preferredView='owner';this.previewingSite=false;const a:any=this.store;const auth=a.firebaseauth||a.firebaseAuth||a.auth;if(auth?.signOut)await auth.signOut();}
 private user():any{const a:any=this.store;return a.firebaseauth?.currentUser||a.firebaseAuth?.currentUser||a.auth?.currentUser;}
 private get scope(){return `${this.ctx.resourceType}/${this.ctx.resourceId}`;}
 async gdOriginalRefresh(type?:string,id?:string):Promise<void>{const request=++this.request;const u=this.user();if(!u?.getIdToken){this.state=null;return;}const target=type&&id?{assetType:type,assetId:id}:explicitAsset(typeof window==='undefined'?'/':window.location.pathname)||dedicatedAsset();try{const value=await gdContext(this.http,await u.getIdToken(),target);if(request===this.request&&this.user()?.uid===u.uid){this.state=value?.uid===u.uid?value:null;if(this.avatarUid!==u.uid)void this.refreshAvatar();}}catch{if(request===this.request)this.state=null;}}
 adminAccessFailure: string = "";
 async checkPlatformAdmin():Promise<boolean>{
  this.adminAccessFailure="";
  try {
  // Bootstrap may create the Firebase Auth instance after the router starts.
  // Wait for the usable session, including late Auth instance initialization.
  const deadline=Date.now()+15000;
  while(!this.user()?.getIdToken&&Date.now()<deadline){await new Promise<void>(resolve=>setTimeout(resolve,100));}
  const user=this.user();if(!user?.getIdToken){this.adminAccessFailure="session_unavailable";return false;}
  const token=await user.getIdToken();
  const value=await gdContext(this.http,token);
  if(this.user()?.uid!==user.uid||value?.uid!==user.uid){this.adminAccessFailure='session_mismatch';return false;}
  if(value.platformAdmin!==true){this.adminAccessFailure='admin_required';return false;}
  return true;
  }catch(error:any){
   this.adminAccessFailure=error?.status===401?'authentication_required':error?.status===403?'admin_required':error?.name==='TimeoutError'?'request_timeout':error?.status===0?'network_unavailable':error?.status?'http_'+error.status:'session_check_failed';
   return false;
  }
 }
 canManageFor(type:string,id:string,permission?:string):boolean{return this.state?.uid===this.user()?.uid&&this.state?.scope===`${type}/${id}`&&((this.state?.platformAdmin===true&&(!permission||permission==='content'))||this.state?.ownsAsset===true||(permission?this.state?.managementPermissions?.[permission]===true:Object.values(this.state?.managementPermissions||{}).some(v=>v===true)));}
 canManage(user?:any):boolean{const uid=this.user()?.uid;const passed=user?.uid||user?.userId||user?.id;return !!uid&&(!passed||passed===uid)&&this.state?.uid===uid&&this.state.scope===this.scope&&this.canManageFor(this.ctx.resourceType,this.ctx.resourceId);}
 get displayName():string{return identityName(this.user(),this.state,this.profile11());}
 get firstListingView():boolean{return this.router.url.split(/[?#]/)[0]==='/owner/start';}
 get siteHomeHref(){
  if(typeof window==='undefined')return '/';
  if(this.onOwnerSite)return window.location.origin+'/';
  const {hostname,origin}=window.location;
  if(hostname==='godirect.fr'||hostname==='www.godirect.fr')return origin+'/';
  if(hostname==='owner.godirect.fr'||(this.isOwner&&!this.isPlatformAdmin&&this.viewMode==='owner'&&!this.sitePreview)){
   const ownerOrigin=hostname==='localhost'||hostname==='127.0.0.1'?origin:portalOrigin('owner',hostname);
   return ownerOrigin+'/owner/listings';
  }
  return origin+'/';
 }
 get onOwnerSite(){return typeof location!=='undefined'&&!!assetDomainSlug(location.hostname);}
 // A completed owner navigation sets the mode for shared pages in this tab.
 private rememberOwnerNavigation11L(url:string):void {
  const path=url.split(/[?#;]/,1)[0].replace(/\/$/,'');
  if(!/^\/owner\/(dashboard|listings|payments|customers|site-settings)(\/|$)/.test(path))return;
  if(typeof window==='undefined'||portalFor(window.location.hostname)!=='owner'||
     !this.authenticatedUid||!this.isOwner||this.isPlatformAdmin||this.sitePreview||this.switchingView)return;
  const query=new URLSearchParams(url.split('#')[0].split('?')[1]||'');
  if(query.get('preview')==='renter'||['client','rentals'].includes(query.get('view')||''))return;
  this.rememberSiteMode('owner');
 }
 rememberSiteMode(mode?:WorkspaceView){
  if(!mode){if(!this.onOwnerSite||this.accountMode==='loading')return;mode=this.viewMode;}
  const uid=this.authenticatedUid;if(!uid)return;
  this.preferredView=mode;
  const key='godirect.view.'+uid;
  try{sessionStorage.setItem(key,mode);}catch{}
  if(this.onOwnerSite){try{localStorage.setItem(key,mode);}catch{}}
 }
 private savedView(uid:string|undefined):WorkspaceView{
  if(!uid)return this.preferredView;
  const key='godirect.view.'+uid;
  try{const saved=sessionStorage.getItem(key)||(this.onOwnerSite?localStorage.getItem(key):null);if(saved==='client'||saved==='owner')return saved;}catch{}
  return this.preferredView;
 }
 private updateSitePreview(url: string): void {
  if (!this.onOwnerSite) return;
  const path = url.split(/[?#]/)[0];
  const preview = this.router.parseUrl(url).queryParamMap.get('preview');
  if (preview === 'off' || /^\/(?:owner|platform|site-management)(?:\/|$)/.test(path) ||
      /\/admin(?:\/|$)/.test(path)) {
   this.previewingSite = false;
  } else if (preview === 'renter') {
   this.previewingSite = true;
  }
 }
 get sitePreview(): boolean {
  return this.siteManagerMode && this.previewingSite;
 }
 get siteManagerMode():boolean{return this.onOwnerSite&&!!this.authenticatedUid&&this.state?.uid===this.authenticatedUid&&this.state?.ownsSite===true;}
 get canSwitchView():boolean{return !this.onOwnerSite&&this.isManager&&(typeof window==='undefined'||portalFor(window.location.hostname)!=='client');}
 get displayedRole():string{
  if(this.gdContextFailed)return 'gdUnavailable';
 
  if(this.onOwnerSite)return this.viewMode==='owner'?'owner':'client';
  if(this.firstListingView)return 'owner';
  if(this.viewMode==='client'&&this.isManager&&!this.isPlatformAdmin)return 'client';
  return this.accountMode;
 }
 get viewMode():WorkspaceView{
  if(this.sitePreview)return 'client';
  if(this.onOwnerSite)return this.siteManagerMode?'owner':'client';
  if(typeof window!=='undefined'&&portalFor(window.location.hostname)==='client')return 'client';
  if(this.firstListingView)return 'owner';
  if(!this.isManager)return 'client';
  return workspaceView(this.router.url,this.savedView(this.authenticatedUid));
 }
 private avatarUid='';private photo='';private avatarRequest=0;
 get avatarUrl(){return this.avatarUid===this.authenticatedUid?this.photo:'';}
 async refreshAvatar(){
  const user=this.user(),uid=user?.uid;if(!uid)return;
  if(this.avatarUid!==uid){this.avatarUid=uid;this.photo='';}
  const request=++this.avatarRequest;
  try{
   const result=await firstValueFrom(this.http.get<{photo:string}>('/api/me/avatar?size=thumb',{headers:{Authorization:`Bearer ${await user.getIdToken()}`}}).pipe(timeout(5000)));
   if(request===this.avatarRequest&&this.authenticatedUid===uid)this.photo=typeof result?.photo==='string'?result.photo:'';
  }catch{if(request===this.avatarRequest)this.avatarUid='';}
 }
 async switchView():Promise<void>{if(this.switchingView||!this.canSwitchView)return;this.switchingView=true;try{await this.refresh();if(!this.canSwitchView)return;const next:WorkspaceView=this.viewMode==='owner'?'client':'owner';const url=this.router.url||'/';const scope=explicitAsset(url);const target=viewDestination(url,next,!!scope&&this.canManageFor(scope.assetType,scope.assetId),this.isPlatformAdmin,this.isConcierge&&(!scope||!this.isOwnerOf(scope.assetType,scope.assetId)));const previous=this.viewMode;this.rememberSiteMode(next);try{const changed=await this.router.navigate([target.path],{queryParams:target.query||{}});if(changed===false){this.rememberSiteMode(previous);}}catch(error){this.rememberSiteMode(previous);throw error;}}finally{this.switchingView=false;}}
 // Account identity only. Navigation and permissions use their own context.
 get gdOriginalIdentity():string {
   const uid=this.authenticatedUid;
   if(!uid)return 'guest';
   if(this.state?.uid!==uid)return 'loading';
   if(this.isPlatformAdmin)return 'admin';
   if(this.state.role==='assetOwner')return 'owner';
   if(this.state.role==='concierge')return 'concierge';
   return this.isOwner?'owner':this.isConcierge?'concierge':'client';
 }
 get accountMode():string{if(!this.isAuthenticated)return 'guest';if(this.state?.uid!==this.user()?.uid)return 'loading';const path=this.router?.url||'',scope=explicitAsset(path);return this.isPlatformAdmin?'admin':this.isConcierge&&(!this.isOwner||path.startsWith('/concierge')||!!scope&&!this.isOwnerOf(scope.assetType,scope.assetId))?'concierge':this.isOwner?'owner':'client';}
 get authenticatedUid():string{return this.user()?.uid||'';}
 get isAuthenticated():boolean{return !!this.user()?.uid;}
 get isOwner():boolean{return this.state?.uid===this.user()?.uid&&this.state?.isAssetOwner===true;}
 get isConcierge():boolean{return this.state?.uid===this.user()?.uid&&this.state?.isConcierge===true;}
 canConcierge(permission:string):boolean{return this.isConcierge&&this.state?.conciergePermissions?.[permission]===true;}
 get isManager():boolean{return this.isPlatformAdmin||this.isOwner||this.isConcierge;}
 isOwnerOf(type:string,id:string):boolean{return this.state?.uid===this.user()?.uid&&this.state?.scope===`${type}/${id}`&&this.state?.ownsAsset===true;}
 get ownsCurrentAsset():boolean{return this.isOwnerOf(this.ctx.resourceType,this.ctx.resourceId);}
 canUse(permission:string):boolean{return this.canManageFor(this.ctx.resourceType,this.ctx.resourceId,permission);}
 get isPlatformAdmin():boolean{return this.state?.uid===this.user()?.uid&&this.state?.platformAdmin===true;}
}
