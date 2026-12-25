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
import {ChangeDetectorRef as GdFinanceRef,inject as gdFinanceInject} from '@angular/core';
import {ActivatedRoute} from '@angular/router';import {Subscription} from 'rxjs';import {PrivateMediaService} from '../services/private-media.service';
import {Component,OnInit,OnDestroy} from '@angular/core';import {CommonModule} from '@angular/common';import {FormsModule} from '@angular/forms';import {RouterModule} from '@angular/router';import {HttpClient} from '@angular/common/http';import {firstValueFrom,timeout} from 'rxjs';import {ReservationAuthService} from '../services/reservation-auth.service';import {SiteContentService} from '../home/site-content-service/site-content.service';import {LanguageService} from '../services/language.service';import {PlatformLayoutComponent} from '../layout/platform-layout/platform-layout.component';import {PLATFORM_ADMIN_TEXT} from './platform-admin.text';
@Component({selector:'app-platform-admin',standalone:true,imports:[SiteSummaryComponent,AdminSuccessComponent,MessageLinkComponent,AssetListFiltersComponent,AssetCalendarLinkComponent,ListingDescriptionComponent,SiteTextPipe,CommonModule,FormsModule,RouterModule,PlatformLayoutComponent],templateUrl:'./platform-admin.component.html',styleUrls:['./platform-admin.component.scss']})
export class PlatformAdminComponent implements OnInit,OnDestroy{
 item11t:any=null;
 items11t:any=null;
 text11t='';accept11t=false;status11t='';search11t='';
 get threads11t(){
  const q=this.search11t.trim().toLowerCase();
  return (this.items11t?.threads||[]).filter((x:any)=>(x.title+' '+x.id).toLowerCase().includes(q));
 }
 async manage11t(dialog:HTMLDialogElement,kind:string,x:any=null){
  if(this.working)return;
  this.working=true;this.status11t='';
  const a=this.item11t;
  const post=async(body:any)=>firstValueFrom(this.http.post<any>('/api/platform/admin/operations',body,{headers:await this.auth.headers()}).pipe(timeout(120000)));
  try{
   if(kind==='list'){this.items11t=await post({action:'itemList'});return}
   if(kind==='confirm'||kind==='retry'){
    const result=await post(kind==='retry'?{action:'itemRetry',job:x}:{...a.q,action:'itemConfirm',token:a.token,phrase:this.text11t,accept:this.accept11t});
    dialog.close();this.item11t=null;
    this.status11t=result.pending?'Données supprimées. Ouvrez Conversations et fichiers pour terminer le nettoyage.':'Suppression terminée.';
    this.items11t=null;
    await this.refresh();
    return;
   }
   const q={kind,id:kind==='site'?x.uid:x.id,type:kind==='asset'?x.assetType:kind==='trip'?x.type:'',key:kind==='trip'?x.key:''};
   const title=kind==='site'?'Site · '+(x.prefix||x.name):kind==='asset'?'Bien · '+x.name:kind==='trip'?'Réservation · '+x.asset+' · '+x.customer:'Conversation · '+x.title;
   const r=await post({...q,action:'itemPreview'});
   if(this.destroyed)return;
   this.item11t={...r,q,title};this.text11t='';this.accept11t=false;
   this.gdFinanceChange.detectChanges();dialog.showModal();dialog.scrollTop=0;
  }catch(e:any){
   if(dialog.open)dialog.close();
   this.item11t=null;
   const errors:Record<string,string>={
    item_preview_expired:'Aperçu expiré ou déjà utilisé. Rouvrez la suppression.',
    item_preview_changed:'Les données ont changé depuis l’aperçu. Vérifiez le nouveau bilan.',
    item_confirmation_invalid:'Confirmation incorrecte. Recopiez le texte et cochez la case.',
    item_concurrent_change:'Modification simultanée. Actualisez la réservation avant de réessayer.',
    item_cache_empty:'Lecture Firebase incomplète. Aucune suppression effectuée.',
    item_admin_changed:'Les droits administrateur ont changé.',
    trip_not_found:'Réservation introuvable. Actualisez la liste.',
    trip_duplicate:'Identifiant partagé par plusieurs réservations. Suppression bloquée.',
    trip_legacy_conflict:'Identifiant également présent dans les anciennes réservations. Suppression bloquée.',
    item_scope_conflict:'Impossible d’isoler les données à supprimer.'
   };
   const code=String(e.error?.error||'');
   this.status11t=e.status===409&&Object.prototype.hasOwnProperty.call(errors,code)?errors[code]+' ('+code+')':e.status===409?'Données absentes, modifiées ou ambiguës, stockage indisponible ou aperçu expiré. Actualisez avant de réessayer.':'Opération non confirmée. Actualisez la liste pour vérifier le résultat.';
  }finally{this.working=false;if(!this.destroyed)this.gdFinanceChange.markForCheck()}
 }
 toggle11t(d:HTMLDialogElement){if(this.items11t)this.items11t=null;else void this.manage11t(d,'list')}
 purgeAcknowledged11s=false;
 purge11q:any=null;
 purgeTrip11r(issue:any){
  if(!issue.key||issue.legacy)return null;
  const matches=(this.data?.trips||[]).filter((x:any)=>x.key===issue.key&&(!issue.id||issue.id===x.id)&&(!issue.type||issue.type===x.type));
  return matches.length===1?matches[0]:null;
 }
 async openTrip11r(trip:any,dialog:HTMLDialogElement){
  dialog.close();this.purge11q=null;this.purgeText11q='';
  await this.gdRouter.navigate(['/platform/admin'],{queryParams:{tab:'trips',purgeBooking:trip.key}});
  this.select('trips');this.gdArchive=this.gdPast(trip);this.gdFilter=trip.key;this.gdBrowse();
  this.gdFinanceChange.markForCheck();
 }
 purgeText11q='';
 purgeStatus11q='';
 async runPurge11q(action:'purgePreview'|'purgeConfirm'|'purgeRetry',uid:string,dialog:HTMLDialogElement,name='',force=false){
  if(this.working)return;
  const preview=this.purge11q;
  if(action==='purgeConfirm'&&(!preview||preview.uid!==uid||preview.blocks.length||(preview.force&&!this.purgeAcknowledged11s)||this.purgeText11q!==preview.phrase))return;
  this.working=true;this.purgeStatus11q='';this.error='';
  try{
   const body:any={action,uid,force};
   if(action==='purgeConfirm'){body.force=preview.force===true;body.testData=this.purgeAcknowledged11s;body.token=preview.token;body.phrase=this.purgeText11q;}
   const r=await firstValueFrom(this.http.post<any>('/api/platform/admin/operations',body,{headers:await this.auth.headers()}).pipe(timeout(120000)));
   if(this.destroyed)return;
   if(action==='purgePreview'){
    this.purgeAcknowledged11s=false;this.purge11q={...r,name};this.purgeText11q='';
    this.gdFinanceChange.detectChanges();if(!dialog.open)dialog.showModal();dialog.scrollTop=0;
   }else{
    if(dialog.open)dialog.close();
    this.purge11q=null;this.gdPerson='';this.gdFilter='';
    this.purgeStatus11q=r.pending?'Données GoDirect retirées. La suppression de la connexion ou des fichiers reste à terminer.':'Suppression terminée dans GoDirect.';
    await this.refresh();
   }
  }catch(e:any){
   if(dialog.open)dialog.close();this.purge11q=null;
   this.purgeStatus11q=e.status===403?'Suppression interdite. Vérifiez le compte et vos droits.':
    e.status===409?'Les données ont changé ou la confirmation a expiré. Vérifiez la liste avant de recommencer.':
    'Résultat non confirmé. Actualisez la liste et vérifiez les suppressions à terminer.';
   if(action!=='purgePreview')await this.refresh();
  }finally{this.working=false;if(!this.destroyed)this.gdFinanceChange.markForCheck();}
 }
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
 if(this.tab==='trips'&&p.get('review')==='damage'){
  this.gdClaims=true;this.gdFilter=p.get('bookingId')||'';
 }
 if(this.tab==='trips'&&p.get('purgeBooking'))this.gdFilter=p.get('purgeBooking')||'';
 if(p.get('review')==='pending'){
  if(this.tab==='assets')this.gdAssetState='pending';
  if(this.tab==='sites')this.gdSiteFilter='pending';
 }
 if(this.tab==='users'&&p.get('user')){this.gdPerson=p.get('user')||'';this.gdFilter=this.gdPerson;}
 this.gdBrowse();});void this.texts.getContent().then(c=>{if(!this.destroyed)this.content=c;}).catch(()=>{});void this.refresh();}
 ngOnDestroy(){this.querySub?.unsubscribe();this.destroyed=true;this.request++;this.data=null;}
 async refresh(){if(this.loading)return;this.loading=true;this.data=null;this.error='';const request=++this.request;try{const uid=(await this.auth.user()).uid;const value=await firstValueFrom(this.http.get<any>('/api/platform/admin/overview',{headers:await this.auth.headers()}).pipe(timeout(20000)));if(!this.destroyed&&request===this.request&&(await this.auth.user()).uid===uid){this.data=value;this.page=0;this.gdPhotos={};this.gdBrowse(Math.min(this.gdPage,Math.max(0,Math.ceil(this.gdList.length/20)-1)));}}catch(e:any){if(!this.destroyed&&request===this.request)this.error=this.t(e.status===403?'forbidden':'error');}finally{if(!this.destroyed&&request===this.request)this.loading=false;}}
 select(tab:string){this.gdClaims=false;this.gdSiteFilter='';this.gdPerson='';this.gdAssetState='';this.gdPlace=this.gdUnit=this.gdKind='';this.gdArchive=false;this.filters=emptyAssetFilters();this.showArchived=false;this.gdFilter='';this.gdPage=0;this.gdRole='';this.selected=null;this.tab=tab;this.page=0;}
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
  const a=this.selected;try{const gd8Result=await firstValueFrom(this.http.post<{gd8IdentityHold?:boolean}>(`/api/platform/admin/listings/${encodeURIComponent(a.assetType)}/${encodeURIComponent(a.id)}/moderation`,{decision,revision:a.moderation.revision,reason:this.reason.trim()},{headers:await this.auth.headers()}).pipe(timeout(20000)));if(!this.destroyed){this.selected=null;if(decision==='approved'){this.select('assets');this.success=gd8Result?.gd8IdentityHold?'Contenu validé. Annonce hors ligne. Le propriétaire doit terminer les vérifications de son compte puis demander la publication.':'Annonce validée.';}await this.refresh();}}catch(e:any){if(e?.error?.error==='owner_identity_required'){this.error='Publication impossible. Vérifiez le compte du propriétaire (identité, e-mail et téléphone).';return;}if(!this.destroyed){this.error=this.t(e.status===409?'changed':e.status===403?'forbidden':'error');if(e.status===409)this.selected=null;}}finally{if(!this.destroyed)this.working=false;}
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
   const code=e?.error?.error;
   this.error=code==='site_review_uncertain'||e?.name==='TimeoutError'||e?.status===0?'Décision non confirmée. Actualisez la liste et vérifiez le statut avant de réessayer.':
    code==='site_review_interrupted'?'Connexion interrompue avant la publication. Actualisez les demandes puis réessayez.':
    code==='site_prefix_busy'?'Une mise à jour est en cours. Actualisez la liste dans quelques instants.':
    code==='asset_prefix_unavailable'?'Cette adresse est indisponible. Demandez au propriétaire un autre préfixe.':
    e.status===409?'Demande modifiée ou adresse indisponible. Vérifiez la dernière version.':'Décision non confirmée. Actualisez les demandes.';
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
 get gdReviewTime(){return Date.now();}
 gdSignals:any[]=[];gdReviewBusy=false;gdReviewMore=false;gdReviewError='';gdReviewLoaded=false;
 gdActor(uid:string){return this.data?.directory?.find((x:any)=>x.uid===uid);}
 async gdReviews(older=false,decision='',item?:any){
  if(this.gdReviewBusy||this.working||this.loading)return;
  const person=item&&this.gdActor(item.uid);
  const ban=decision==='ban';
  let note='';
  if(decision){
   if(ban&&(!person||person.managed||person.disabled!==false))return;
   note=window.prompt((ban?'Bannir sans limite de durée':'Classer sans suite')+' — '+(person?.name||item.uid)+' ('+item.uid+'). Motif obligatoire, 500 caractères maximum. Ne recopiez pas de coordonnées.')?.trim()||'';
   if(!note||note.length>500)return;
   if(ban&&!window.confirm('Confirmer le bannissement de '+person.name+' ('+person.uid+') ? Son accès sera coupé et ses sessions révoquées.'))return;
  }
  this.gdReviewBusy=true;this.gdReviewError='';
  const call=async(body:any)=>firstValueFrom(this.http.post<any>('/api/platform/admin/operations',body,{headers:await this.auth.headers()}).pipe(timeout(25000)));
  try{
   const uid=(await this.auth.user()).uid;
   if(decision){
    await call({action:'gdResolve',id:item.id,uid:item.uid,version:person?.version||'',note,decision,confirmed:ban});
    if(ban)await this.refresh();
   }
   const result=await call({action:'gdSignals',before:older?this.gdSignals[this.gdSignals.length-1]?.id:null});
   if(this.destroyed||uid!==(await this.auth.user()).uid){this.gdSignals=[];return;}
   this.gdSignals=older?[...this.gdSignals,...result.rows]:result.rows;
   this.gdReviewMore=result.more;this.gdReviewLoaded=true;
  }catch{
   this.gdSignals=[];this.gdReviewLoaded=false;this.gdReviewMore=false;
   this.gdReviewError='Action ou lecture non confirmée. Actualisez les utilisateurs et vérifiez le statut du compte avant de réessayer.';
  }finally{this.gdReviewBusy=false;}
 }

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
 gdClaims=false;
 gdPendingClaim(x:any){return !!x.damage&&x.damage.state!=='reviewed'&&x.review?.state!=='done';}
 get gdClaimCount(){return (this.data?.trips||[]).filter((x:any)=>this.gdPendingClaim(x)||this.gdNeedsPayout(x)).length;}
 gdPeriod(period:string){
  if(this.gdClaims||period==='damage')this.gdClear();
  this.gdArchive=period==='past';this.gdClaims=period==='damage';
  this.gdBrowse();
 }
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
   if(units&&(!units.has(x.type+'/'+x.id)||this.gdUnit&&this.gdUnit!==x.type+'/'+x.id||(this.gdClaims?!this.gdPendingClaim(x)&&!this.gdNeedsPayout(x):this.gdArchive!==this.gdPast(x))))return false;
   return !q||this.gdNorm([x.uid,x.name,x.email,x.prefix,x.siteHost,x.ownerEmail,x.customerEmail,x.ownerPhone,x.customerPhone,x.price?.reference,x.price?.source,x.home?.title,x.asset,x.owner,x.customer,x.status,x.key,x.key?'GD-'+x.key.slice(-8):'',x.start].join(' ')).includes(q);
  });
  if(units&&this.gdClaims)return rows.sort((a:any,b:any)=>b.damage.at-a.damage.at);
  return units&&!this.gdArchive?rows.reverse():rows;
 }
 gdSiteFilter='';
 readonly gdParts:Record<string,string>={home:'Accueil et couverture',contact:'Coordonnées',prefix:'Adresse du site'};
 readonly gdLabels:Record<string,string>={pending:'En attente',approved:'Approuvée',rejected:'Refusée',none:'Aucune demande'};
 get gdPendingSites(){return (this.data?.sites||[]).filter((x:any)=>x.moderation?.pending>0).length;}
 gdPendingFor(uid:string):any[]{return (this.data?.siteReviews||[]).filter((r:any)=>r.ownerId===uid);}
 gdCurrent(uid:string){return this.data?.sites?.find((s:any)=>s.uid===uid);}
 private readonly gdFinanceChange=gdFinanceInject(GdFinanceRef);
 async gdLoadFinance(x:any,open=true){
   if(!open||x.financeBusy||this.destroyed)return;
   const request=this.request;
   x.financeBusy=true;x.financeError=false;x.finance=null;
   try{
     const path=[x.type,x.id,x.key].map(v=>encodeURIComponent(v)).join('/');
     const uid=(await this.auth.user()).uid;
     const result=await firstValueFrom(this.http.get<any>('/api/platform/admin/trips/'+path+'/finance',
       {headers:await this.auth.headers()}).pipe(timeout(12000)));
     if(!this.destroyed&&this.request===request&&(await this.auth.user()).uid===uid)x.finance=result;
   }catch{if(!this.destroyed&&this.request===request)x.financeError=true;}
   finally{x.financeBusy=false;if(!this.destroyed)this.gdFinanceChange.markForCheck();}
 }
 readonly gdFinanceStates:Record<string,string>={
   sent:'Versé sur le compte Stripe du propriétaire',direct:'Payé directement au propriétaire via Stripe',
   pending:'Encaissé par GoDirect · versement en attente',hold:'Versement suspendu',
   unpaid:'En attente du paiement',fee:'Paiement reçu · frais en attente',check:'À vérifier'
 };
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
 gdNeedsPayout(x:any){return x.mode==='test'&&x.damage?.chargeStatus==='succeeded'&&x.damagePayout?.state!=='paid';}
 async gdTransfer(x:any,dialog?:HTMLDialogElement){
  if(this.working||!this.gdNeedsPayout(x)||(dialog&&!x.damagePayout?.token))return;
  this.working=true;this.error='';this.gdChargeNotice='';
  const path=[x.type,x.id,x.key].map(encodeURIComponent).join('/');
  const ref='GD-'+x.key.slice(-8)+' · ';
  try{
   const r=await firstValueFrom(this.http.post<any>('/api/platform/admin/claims/'+path+'/test-transfer',
    {claim:x.damage.chargeId,...(dialog?{confirmation:x.damagePayout.token}:{})},
    {headers:await this.auth.headers()}).pipe(timeout(30000)));
   this.gdChargeNotice=ref+(r.state==='paid'?'Transfert Stripe test confirmé.':'Calcul terminé. Vérifiez le net avant de confirmer.');
   if(!dialog&&r.state==='ready')this.gdPeriod('damage');
  }catch(e:any){
   this.gdChargeNotice=ref+(e.status===403?'Accès réservé à un administrateur en mode test.':
    dialog?'Transfert non confirmé. Vérifiez Stripe et actualisez le suivi avant de reprendre.':
    'Calcul indisponible. Vérifiez les frais Stripe, le compte Connect et les éventuels litiges.');
  }finally{dialog?.close();this.working=false;}
  if(!this.destroyed){await this.refresh();window.scrollTo(0,0);}
 }
 gdChargeNotice='';
 gdChargeLabel(status:string){
  return ({creating:'Confirmation Stripe en attente',processing:'Traitement en cours',
   succeeded:'Débit test confirmé',canceled:'Débit annulé ou refusé',
   requires_action:'Authentification du locataire requise',requires_confirmation:'Confirmation du locataire requise',
   requires_payment_method:'Carte refusée'} as Record<string,string>)[status]||'État à vérifier auprès de Stripe';
 }
 async gdCharge(x:any,dialog:HTMLDialogElement){
  if(this.working||!x.gdApproved||!this.gdPendingClaim(x)||x.mode!=='test')return;
  this.working=true;this.gdChargeNotice='';this.error='';
  const path=[x.type,x.id,x.key].map(encodeURIComponent).join('/');
  const ref='GD-'+x.key.slice(-8)+' · '+this.gdMoney(x.damage.amountMinor,x,true)+' · ';
  try{
   const r=await firstValueFrom(this.http.post<any>('/api/platform/admin/claims/'+path+'/test-charge',
    {at:x.damage.at,amountMinor:x.damage.amountMinor,version:x.review.at,acknowledged:true},
    {headers:await this.auth.headers()}).pipe(timeout(30000)));
   this.gdChargeNotice=ref+this.gdChargeLabel(r.status);
  }catch(e:any){
   this.gdChargeNotice=ref+(e.status===403?'Accès réservé à un administrateur en mode Stripe test.':
    e.status===409?'Demande indisponible. Vérifiez le suivi, la date, la carte, le consentement et le plafond.':
    'Résultat inconnu. Vérifiez le paiement dans Stripe test avant toute autre action.');
  }finally{
   dialog.close();this.working=false;
   if(!this.destroyed){await this.refresh();window.scrollTo(0,0);}
  }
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
