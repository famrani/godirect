import {SiteSummaryComponent} from './site-summary.component';
import {gdListingHref} from '../services/asset-prefix';
import {inject as gdInject} from '@angular/core';
import {Router as GdRouter} from '@angular/router';
import {assetPhotoPaths} from '../services/asset-photos';
import {AdminSuccessComponent} from '../shared/admin-success.component';
import {MessageLinkComponent} from '../messaging/message-link.component';
import {AssetListFiltersComponent} from '../shared/asset-list-filters.component';
import {emptyAssetFilters,matchesAssetFilters,sortAssetRows} from '../shared/asset-list-filters';
import {AssetCalendarLinkComponent} from '../calendar/asset-calendar-link.component';
import {ListingDescriptionComponent} from '../shared/listing-description.component';
import {SiteTextPipe} from '../home/site-text.pipe';
import {ActivatedRoute} from '@angular/router';import {Subscription} from 'rxjs';import {PrivateMediaService} from '../services/private-media.service';
import {Component,OnInit,OnDestroy} from '@angular/core';import {CommonModule} from '@angular/common';import {FormsModule} from '@angular/forms';import {RouterModule} from '@angular/router';import {HttpClient} from '@angular/common/http';import {firstValueFrom,timeout} from 'rxjs';import {ReservationAuthService} from '../services/reservation-auth.service';import {SiteContentService} from '../home/site-content-service/site-content.service';import {LanguageService} from '../services/language.service';import {PlatformLayoutComponent} from '../layout/platform-layout/platform-layout.component';import {PLATFORM_ADMIN_TEXT} from './platform-admin.text';
@Component({selector:'app-platform-admin',standalone:true,imports:[SiteSummaryComponent,AdminSuccessComponent,MessageLinkComponent,AssetListFiltersComponent,AssetCalendarLinkComponent,ListingDescriptionComponent,SiteTextPipe,CommonModule,FormsModule,RouterModule,PlatformLayoutComponent],templateUrl:'./platform-admin.component.html',styleUrls:['./platform-admin.component.scss']})
export class PlatformAdminComponent implements OnInit,OnDestroy{
 gdOpenListing(a:any,id:string):string {
  const site=this.data?.sites?.find((x:any)=>x.uid===a.ownerId);
  return gdListingHref(a,id,site?.prefix||a.prefix,true);
 }

 success='';
 filters=emptyAssetFilters();
 showArchived=false;data:any=null;loading=false;error='';query='';ownerId='';tab='requests';page=0;readonly pageSize=20;content:any;selected:any=null;reason='';working=false;private querySub?:Subscription;private destroyed=false;private request=0;
 constructor(private http:HttpClient,private auth:ReservationAuthService,public language:LanguageService,private texts:SiteContentService,private route:ActivatedRoute,private media:PrivateMediaService){}
 t(k:string){const lang=this.language.currentLanguage;return this.texts.tFromContent(this.content,'ui.platformAdmin.'+k,lang,PLATFORM_ADMIN_TEXT[lang]?.[k]||PLATFORM_ADMIN_TEXT.en[k]||k);}
 ngOnInit(){this.querySub=this.route?.queryParamMap.subscribe(p=>{const tab=p.get('tab');this.ownerId=p.get('owner')||'';this.query='';this.select(tab==='owners'?'users':tab==='subscriptions'?'assets':tab&&['assets','requests','users','trips','sites'].includes(tab)?tab:'assets');
 if(p.get('review')==='pending'){
  if(this.tab==='assets')this.gdAssetState='pending';
  if(this.tab==='sites')this.gdSiteFilter='pending';
 }
 if(this.tab==='users'&&p.get('user')){this.gdPerson=p.get('user')||'';this.gdFilter=this.gdPerson;}
 this.gdBrowse();});void this.texts.getContent().then(c=>{if(!this.destroyed)this.content=c;}).catch(()=>{});void this.refresh();}
 ngOnDestroy(){this.querySub?.unsubscribe();this.destroyed=true;this.request++;this.data=null;}
 async refresh(){if(this.loading)return;this.loading=true;this.data=null;this.error='';const request=++this.request;try{const uid=(await this.auth.user()).uid;const value=await firstValueFrom(this.http.get<any>('/api/platform/admin/overview',{headers:await this.auth.headers()}).pipe(timeout(20000)));if(!this.destroyed&&request===this.request&&(await this.auth.user()).uid===uid){this.data=value;this.page=0;this.gdPhotos={};this.gdBrowse(Math.min(this.gdPage,Math.max(0,Math.ceil(this.gdList.length/20)-1)));}}catch(e:any){if(!this.destroyed&&request===this.request)this.error=this.t(e.status===403?'forbidden':'error');}finally{if(!this.destroyed&&request===this.request)this.loading=false;}}
 select(tab:string){this.gdSiteFilter='';this.gdPerson='';this.gdAssetState='';this.gdPlace=this.gdUnit=this.gdKind='';this.gdArchive=false;this.filters=emptyAssetFilters();this.showArchived=false;this.gdFilter='';this.gdPage=0;this.gdRole='';this.selected=null;this.tab=tab;this.page=0;}
 inspect(uid:string){this.ownerId=uid;this.query='';void this.gdRouter.navigate(['/platform/admin'],{queryParams:{tab:'assets',owner:uid}});}
 reset(){this.gdAssetState='';this.showArchived=false;this.filters=emptyAssetFilters();this.ownerId='';this.query='';this.page=0;}
 get rows():any[]{const q=this.query.trim().toLocaleLowerCase();const includeArchived=this.showArchived||this.filters.state==='archived';const rows=(this.tab==='requests'?(this.data?.assets||[]).filter((a:any)=>!a.archived&&a.moderation?.status==='pending'):(this.data?.[this.tab]||[])).filter((r:any)=>(this.tab!=='assets'||includeArchived||!r.archived)&&(!this.ownerId||(this.tab==='owners'?r.uid:r.ownerId)===this.ownerId)&&(!q||[r.name,r.email,r.uid,r.id,r.assetId,r.assetName,r.assetType,r.ownerId,this.ownerName(r.ownerId),this.ownerEmail(r.ownerId),r.status,r.subscriptionStatus].some(v=>String(v||'').toLocaleLowerCase().includes(q))));
 const matching=rows.filter((r:any)=>!this.gdAssetState||this.gdState(r,this.gdAssetState)).filter((r:any)=>this.tab==='owners'?(this.data?.assets||[]).some((a:any)=>a.ownerId===r.uid&&(!a.archived||includeArchived)&&matchesAssetFilters(a,this.filters)):matchesAssetFilters(this.assetForRow(r),this.filters));return sortAssetRows(matching,(r:any)=>this.assetForRow(r));}
 assetForRow(r:any){return this.tab==='subscriptions'?(this.data?.assets||[]).find((a:any)=>a.assetType===r.assetType&&a.id===r.assetId):r;}
 review(a:any){window.scrollTo(0,0);this.selected=a;this.reason='';this.error='';}
 image(value:string){return this.media.objectUrl(value);}
 assetThumbnail(asset:any):string {
  const [photo]=assetPhotoPaths(asset,asset.assetType,asset.id);
  return photo ? this.image(photo) : '';
 }
 get photos():string[]{const m=this.selected?.media||{};return [...new Set<string>([m.hero,m.cover,...(Array.isArray(m.gallery)?m.gallery:[])].filter(v=>typeof v==='string'&&!!v))];}
 async decide(decision:'approved'|'rejected'){
  if(this.working||!this.selected||(decision==='rejected'&&!this.reason.trim()))return;this.working=true;this.error='';
  const a=this.selected;try{await firstValueFrom(this.http.post(`/api/platform/admin/listings/${encodeURIComponent(a.assetType)}/${encodeURIComponent(a.id)}/moderation`,{decision,revision:a.moderation.revision,reason:this.reason.trim()},{headers:await this.auth.headers()}).pipe(timeout(20000)));if(!this.destroyed){this.selected=null;if(decision==='approved'){this.select('assets');this.success='Annonce validée.';}await this.refresh();}}catch(e:any){if(!this.destroyed){this.error=this.t(e.status===409?'changed':e.status===403?'forbidden':'error');if(e.status===409)this.selected=null;}}finally{if(!this.destroyed)this.working=false;}
 }
 async gdDecideSite(r:any,decision:string){
  const reason=String(r.reason||'').trim();
  if(this.working||this.loading||(decision==='rejected'&&!reason))return;
  this.working=true;this.error='';
  try{
   await firstValueFrom(this.http.post('/api/platform/admin/site-moderation',{ownerId:r.ownerId,revision:r.revision,part:r.part,decision,reason},{headers:await this.auth.headers()}).pipe(timeout(20000)));
   if(!this.destroyed)await this.refresh();
  }catch(e:any){
   if(e.status===409&&!this.destroyed)await this.refresh();
   this.error=e.status===409?'Demande modifiée ou adresse indisponible. Vérifiez la dernière version.':'Décision non confirmée. Actualisez les demandes.';
  }finally{this.working=false;}
 }
  private gdRouter=gdInject(GdRouter);
  gdFilter='';gdRole='';gdPage=0;gdPerson='';gdArchive=false;gdUnit='';gdPlace='';gdKind='';gdAssetState='';
 gdPhotos:Record<string,string>={};
 readonly gdTypes:Record<string,string>={boat:'Bateau',property:'Logement',car:'Voiture',parking:'Parking',pool:'Piscine'};
 readonly gdRoles:Record<string,string>={customers:'Locataire',owners:'Propriétaire',concierges:'Concierge'};
 readonly gdStripe:Record<string,string>={ready:'Stripe configuré',linked:'Stripe lié · activation à confirmer',incomplete:'Stripe incomplet',absent:'Stripe non configuré',unknown:'Stripe indisponible'};
 get gdCustom(){return ['users','sites','trips'].includes(this.tab);}
 gdCount(role:string){return (this.data?.directory||[]).filter((x:any)=>x.roles.includes(role)).length;}
 gdState(a:any,key:string){
  if(a.archived)return false;
  if(key==='online')return !!a.public;
  if(key==='docs')return !a.documents?.approved;
  if(key==='pending')return a.moderation?.status==='pending';
  if(key==='waiting')return !a.public&&!a.hidden&&!a.siteHidden&&a.moderation?.status!=='rejected'&&(a.requested||a.moderation?.status==='pending');
  return true;
 }
 gdTotal(key:string){return (this.data?.assets||[]).filter((a:any)=>this.gdState(a,key)).length;}
 gdNames(x:any){return x.roles.map((r:string)=>this.gdRoles[r]).join(' · ');}
 gdToggle(x:any){this.gdPerson=this.gdPerson===x.uid?'':x.uid;}
 gdAccessChange(x:any,retry=false){
  const blocked=retry||!x.managed;
  const note=window.prompt((blocked?'Suspendre l’accès à GoDirect pour ':'Rétablir l’accès à GoDirect pour ')+x.name+' ? Motif obligatoire.')?.trim();
  if(note)void this.gdPost({action:'access',uid:x.uid,blocked,version:x.version,note});
 }
 async gdLoadPhotos(){
  if(!this.data||this.tab!=='users')return;
  const data=this.data;
  const ids=this.gdList.slice(this.gdPage*20,this.gdPage*20+20).map(x=>x.uid).filter(uid=>!(uid in this.gdPhotos));
  if(!ids.length)return;
  for(const id of ids)this.gdPhotos[id]='';
  try{
   const pics=await firstValueFrom(this.http.post<Record<string,string>>('/api/platform/admin/portraits',{ids},{headers:await this.auth.headers()}).pipe(timeout(20000)));
   if(!this.destroyed&&this.data===data)this.gdPhotos={...this.gdPhotos,...pics};
  }catch{if(this.data===data)for(const id of ids)delete this.gdPhotos[id];}
 }
 gdBrowse(page=0){this.gdPage=page;queueMicrotask(()=>void this.gdLoadPhotos());}
 gdNorm(s:string){return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();}
 gdPast(x:any){return ['cancelled','canceled','rejected','declined','expired','refused'].includes(x.status)||Date.parse(x.end)<=Date.now();}
 gdGeo(x:any){return [x.location?.city,x.location?.area,x.location?.country].filter(Boolean).join(' · ');}
 get gdUnits():any[]{return (this.data?.assets||[]).filter((a:any)=>(!this.ownerId||a.ownerId===this.ownerId)&&(!this.gdKind||a.assetType===this.gdKind)&&this.gdNorm(this.gdGeo(a)).includes(this.gdNorm(this.gdPlace)));}
 gdClear(){this.gdFilter=this.gdPlace=this.gdKind=this.gdUnit=this.ownerId='';this.gdPage=0;}
 get gdList():any[]{
  const q=this.gdNorm(this.gdFilter);
  const list=this.tab==='users'?this.data?.directory:this.tab==='sites'?this.data?.sites:this.data?.trips;
  const units=this.tab==='trips'?new Set(this.gdUnits.map(a=>a.assetType+'/'+a.id)):null;
  const rows=(list||[]).filter((x:any)=>{
   if(this.tab==='sites'&&this.gdSiteFilter&&x.moderation?.status!==this.gdSiteFilter)return false;
   if(this.tab==='users'&&this.gdRole&&!x.roles.includes(this.gdRole))return false;
   if(units&&(!units.has(x.type+'/'+x.id)||this.gdUnit&&this.gdUnit!==x.type+'/'+x.id||this.gdArchive!==this.gdPast(x)))return false;
   return !q||this.gdNorm([x.uid,x.name,x.email,x.prefix,x.siteHost,x.ownerEmail,x.customerEmail,x.ownerPhone,x.customerPhone,x.price?.reference,x.price?.source,x.home?.title,x.asset,x.owner,x.customer,x.status,x.key,x.key?'GD-'+x.key.slice(-8):'',x.start].join(' ')).includes(q);
  });
  return units&&!this.gdArchive?rows.reverse():rows;
 }
 gdSiteFilter='';
 readonly gdParts:Record<string,string>={home:'Accueil et couverture',contact:'Coordonnées',prefix:'Adresse du site'};
 readonly gdLabels:Record<string,string>={pending:'En attente',approved:'Approuvée',rejected:'Refusée',none:'Aucune demande'};
 get gdPendingSites(){return (this.data?.sites||[]).filter((x:any)=>x.moderation?.pending>0).length;}
 gdPendingFor(uid:string):any[]{return (this.data?.siteReviews||[]).filter((r:any)=>r.ownerId===uid);}
 gdCurrent(uid:string){return this.data?.sites?.find((s:any)=>s.uid===uid);}
 gdTripPhoto(x:any){const a=this.data?.assets?.find((r:any)=>r.assetType===x.type&&r.id===x.id);return a?this.assetThumbnail(a):'';}
 gdTripStatus(x:any){return ({cancelled:'Annulée',canceled:'Annulée',rejected:'Refusée',declined:'Refusée',pending:'En attente',expired:'Expirée'} as Record<string,string>)[x.status]||(this.gdPast(x)?'Terminée':x.status==='confirmed'||x.status==='completed'?'Confirmée':x.status);}
  gdMoney(value:any,b:any,minor=false){return value==null?'—':(Number(value)/(minor?100:1)).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2})+' '+b.currency;}
 gdIdGate(x:any){
  const active=!x.gdWaived;
  const note=window.prompt((active?'Autoriser l’enregistrement de biens sans vérification d’identité pour ':'Retirer la dérogation pour ')+x.name+' ? Motif obligatoire (500 caractères maximum)')?.trim();
  if(!note)return;
  if(note.length>500){window.alert('Limitez le motif à 500 caractères.');return;}
  void this.gdPost({action:'gdIdGate',uid:x.uid,active,version:x.gdVersion||'',note});
 }
 async gdPost(body:any,url='/api/platform/admin/operations'){
  if(this.working)return;
  this.working=true;this.error='';
  try{
   const r=await firstValueFrom(this.http.post<any>(url,body,{headers:await this.auth.headers()}).pipe(timeout(25000)));
   if(r.threadId)await this.gdRouter.navigate(['/messages'],{queryParams:{threadId:r.threadId}});
   else await this.refresh();
  }catch(e:any){if(body.action==='access')await this.refresh();this.error=e.status===409?'Données modifiées ou opération indisponible. Actualisez la page.':'Opération non confirmée. Actualisez avant de réessayer.';window.scrollTo(0,0);}
  finally{this.working=false;}
 }
 gdHide(action:string,x:any){
  const note=window.prompt((x.hidden?'Rétablir ':'Suspendre ')+(action==='site'?x.prefix+'.godirect.fr et ses biens':x.name)+' ? Indiquez le motif.')?.trim();
  if(!note)return;
  const steps=x.hidden?'':window.prompt('Que doit faire le propriétaire pour lever la suspension ?','Corrigez les éléments signalés puis répondez à ce message pour demander un réexamen à GoDirect.')?.trim();
  if(!x.hidden&&!steps)return;
  if(note.length>1000||(steps||'').length>1000){window.alert('Limitez chaque champ à 1 000 caractères.');return;}
  void this.gdPost({action,uid:x.uid,type:x.assetType,id:x.id,hidden:!x.hidden,note,steps});
 }
 gdReview(x:any,state:string){
  const note=window.prompt('Note interne sur les frais, le versement ou la caution')?.trim();
  if(note)void this.gdPost({action:'review',type:x.type,id:x.id,key:x.key,state,version:x.review?.at||0,note});
 }
 gdPause(x:any,action:string){
  const pause=!(action==='payout'?x.hold:x.block);
  const target=action==='payout'?'le versement automatique au propriétaire':'les nouvelles demandes de débit de caution';
  const note=window.prompt((pause?'Suspendre ':'Réautoriser ')+target+' pour GD-'+x.key.slice(-8)+' ? Les opérations déjà lancées restent inchangées. Motif obligatoire.')?.trim();
  if(note)void this.gdPost({action,pause,ownerId:x.ownerId,type:x.type,id:x.id,key:x.key,updatedAt:x.updatedAt,note});
 }
 gdResolve(x:any,action:string){
  const note=window.prompt('Stripe TEST · '+(action==='capture'?'Confirmer la location ou le versement':'Libérer ou rembourser la location')+' · GD-'+x.key.slice(-8)+' ? Motif obligatoire.')?.trim();
  if(note)void this.gdPost({action,note},'/api/platform/admin/platform-rentals/'+encodeURIComponent(x.id)+'/'+encodeURIComponent(x.key)+'/resolve?type='+encodeURIComponent(x.type));
 }
get requestCount(){return (this.data?.siteReviews?.length||0)+(this.data?.assets||[]).filter((a:any)=>!a.archived&&a.moderation?.status==='pending').length;}
 get visible(){return this.rows.slice(this.page*this.pageSize,(this.page+1)*this.pageSize);}
 get pages(){return Math.max(1,Math.ceil(this.rows.length/this.pageSize));}
 get assetCount(){return (this.data?.assets||[]).filter((a:any)=>!a.archived).length;}
 get online(){return (this.data?.assets||[]).filter((a:any)=>a.public).length;}
 get activeSubscriptions(){return (this.data?.subscriptions||[]).filter((b:any)=>b.entitled).length;}
 ownerEmail(uid:string):string{return this.data?.owners?.find((o:any)=>o.uid===uid)?.email||'';}
 ownerName(uid:string){return this.data?.owners?.find((o:any)=>o.uid===uid)?.name||uid||'—';}
}
