import {installed11y4} from './services/pwa11y4';
import {HostListener as Resize11y3} from '@angular/core';
import {gdPublicPrefix11o,gdSameEnvironment11o} from './services/portal-policy';
import {uploadPhoto} from './services/direct-photo-upload';
import {gd8TestStripeText,STRIPE_TEST_FIXTURE_TEXT} from './services/stripe-test-fixture-text';
import {GdAddressComponent} from './shared/gd-address.component';
import {ViewChild as GdAddressChild} from '@angular/core';
import {pending11} from './services/preview11';
import {gdActiveTypes} from './services/runtime-firebase';
import {gdListingHref} from './services/asset-prefix';
import {OwnerIdentityComponent} from './workspace/owner-identity.component';
import {accountHeaderText} from './services/account-header';
import {dedicatedAsset} from './services/asset-domain';
import { carOfferLabel, carOfferLabels } from './services/car-offer';
import {ManagementEntryService,portfolioCover} from './services/management-entry.service';
import {MessageLinkComponent} from './messaging/message-link.component';
import {AssetCalendarLinkComponent} from './calendar/asset-calendar-link.component';
import {ListingDescriptionEditorComponent} from './shared/listing-description-editor.component';
import {WIZARD_STRIPE_TEXT} from './services/wizard-stripe-text';
import {LISTING_IMPORT_TEXT} from './services/listing-import-text';
import {AssetDocumentsComponent} from './workspace/asset-documents.component';
import {prefixQuery,prefixQueryReady,prefixSelectionValid} from './services/asset-prefix';
import {LISTING_WIZARD_TEXT} from './services/listing-wizard-text';
import {LISTING_WIZARD_STEPS,listingStepValid,listingPhotoFileValid,sanitizedListingForm} from './services/listing-wizard';
import {assetPhotoPaths} from './services/asset-photos';
import {mediaObjectPath,mediaObjectUrl} from './services/media-routes';
import {OWNER_ONBOARDING_TEXT} from './services/owner-onboarding-text';
import {LISTING_MODERATION_TEXT} from './services/listing-moderation-text';
import {LISTING_ACTIONS_TEXT} from './services/listing-actions-text';
import {SiteContentService} from './home/site-content-service/site-content.service';
import {LanguageService} from './services/language.service';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {ActivatedRoute,Router,RouterModule} from '@angular/router';
import {SiteTextPipe} from './home/site-text.pipe';
import {signal,Component,Input,Output,EventEmitter,OnInit,OnDestroy} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';
import {ReservationAuthService} from './services/reservation-auth.service';
@Component({selector:'app-owner-listings',standalone:true,imports:[GdAddressComponent,OwnerIdentityComponent,MessageLinkComponent,AssetCalendarLinkComponent,ListingDescriptionEditorComponent,AssetDocumentsComponent,CommonModule,FormsModule,RouterModule,SiteTextPipe],templateUrl:'./owner-listings.component.html',styleUrls:['./owner-listings.component.scss']})
export class OwnerListingsComponent implements OnInit,OnDestroy{
 readonly pwa11y4=installed11y4;

 compact11y3=typeof window!=='undefined'&&window.matchMedia('(max-width: 700px)').matches;
 @Resize11y3('window:resize')
 resize11y3(){this.compact11y3=window.matchMedia('(max-width: 700px)').matches;}
 ready11y3(a:any){return a.public&&this.reservationDocuments(a)&&a.moderation?.status==='approved'&&this.reservationStripe==='ready';}

 readonly gd8BoatFr=[
  "Bateau à moteur",
  "Voilier monocoque",
  "Catamaran à voile",
  "Catamaran à moteur",
  "Trimaran",
  "Semi-rigide",
  "Bateau pneumatique",
  "Vedette",
  "Yacht à moteur",
  "Yacht à voile",
  "Day-cruiser",
  "Péniche",
  "Bateau fluvial",
  "Bateau sans permis",
  "Bateau électrique",
  "Jet-ski",
  "Ponton flottant motorisé",
  "Goélette",
  "Barque",
  "Pointu"
];
 readonly gd8BoatEn=[
  "Motorboat",
  "Monohull sailboat",
  "Sailing catamaran",
  "Power catamaran",
  "Trimaran",
  "Rigid inflatable boat",
  "Inflatable boat",
  "Motor cruiser",
  "Motor yacht",
  "Sailing yacht",
  "Day cruiser",
  "Houseboat",
  "River boat",
  "Licence-free boat",
  "Electric boat",
  "Jet ski",
  "Pontoon boat",
  "Schooner",
  "Rowboat",
  "Traditional Mediterranean fishing boat"
];
 readonly gd8Ports=[
  "Agde – Port du Cap d’Agde",
  "Aix-les-Bains – Grand Port",
  "Ajaccio – Port Charles Ornano",
  "Ajaccio – Port Tino Rossi",
  "Anglet – Port de plaisance du Brise-Lames",
  "Annecy – Port des Marquisats",
  "Antibes – Port de la Salis",
  "Antibes – Port Gallice",
  "Antibes – Port Vauban",
  "Arcachon – Port de plaisance",
  "Argelès-sur-Mer – Port Argelès",
  "Arzal – Port d’Arzal-Camoël",
  "Arzon – Port du Crouesty",
  "Bandol – Port de Bandol",
  "Banyuls-sur-Mer – Port de plaisance",
  "Bastia – Port Toga",
  "Bastia – Vieux Port",
  "Beaulieu-sur-Mer – Port de plaisance",
  "Bénodet – Port de Penfoul",
  "Bonifacio – Port de plaisance",
  "Bormes-les-Mimosas – Port de Bormes",
  "Boulogne-sur-Mer – Port de plaisance",
  "Brest – Marina du Château",
  "Brest – Port du Moulin Blanc",
  "Calais – Port de plaisance",
  "Calvi – Port Xavier Colonna",
  "Camaret-sur-Mer – Port Vauban",
  "Canet-en-Roussillon – Port de plaisance",
  "Cannes – Port du Mouré Rouge",
  "Cannes – Port Pierre Canto",
  "Cannes – Vieux Port",
  "Cap-d’Ail – Port de plaisance",
  "Capbreton – Port de plaisance",
  "Cargèse – Port de plaisance",
  "Carry-le-Rouet – Port de plaisance",
  "Cassis – Port de Cassis",
  "Cavalaire-sur-Mer – Port de plaisance",
  "Cherbourg-en-Cotentin – Port Chantereyne",
  "Cogolin – Marines de Cogolin",
  "Concarneau – Port de plaisance",
  "Deauville – Port-Deauville",
  "Dieppe – Port de plaisance",
  "Dives-sur-Mer – Port Guillaume",
  "Douarnenez – Port de Tréboul",
  "Dunkerque – Port du Bassin de la Marine",
  "Dunkerque – Port du Grand Large",
  "Dzaoudzi – Port de plaisance",
  "Évian-les-Bains – Port de plaisance",
  "Fécamp – Port de plaisance",
  "Fort-de-France – Marina de l’Étang Z’Abricots",
  "Fréjus – Port Fréjus",
  "Frontignan – Port de plaisance",
  "Golfe-Juan – Port Camille Rayon",
  "Golfe-Juan – Vieux Port",
  "Granville – Port de Hérel",
  "Gravelines – Port de plaisance",
  "Grimaud – Port Grimaud",
  "Gruissan – Port de plaisance",
  "Hendaye – Port de plaisance",
  "Honfleur – Vieux Bassin",
  "Hyères – Port de Porquerolles",
  "Hyères – Port Saint-Pierre",
  "La Ciotat – Port des Capucins",
  "La Forêt-Fouesnant – Port-la-Forêt",
  "La Grande-Motte – Port de plaisance",
  "La Rochelle – Port des Minimes",
  "La Rochelle – Vieux Port",
  "La Trinité-sur-Mer – Port de plaisance",
  "Larmor-Plage – Port de Kernével",
  "Le Barcarès – Port Saint-Ange",
  "Le Grau-du-Roi – Port Camargue",
  "Le Havre – Port de plaisance",
  "Le Lavandou – Port de plaisance",
  "Le Marin – Marina du Marin",
  "Le Port – Port de plaisance de la Pointe des Galets",
  "Le Pouliguen – Port de La Baule-Le Pouliguen",
  "Lège-Cap-Ferret – Port de La Vigne",
  "Les Sables-d’Olonne – Port Olona",
  "Les Trois-Îlets – Marina de la Pointe du Bout",
  "Leucate – Port Leucate",
  "L’Île-d’Yeu – Port-Joinville",
  "L’Île-Rousse – Port de plaisance",
  "Loctudy – Port de plaisance",
  "Lorient – Port de plaisance du centre",
  "Lyon – Halte fluviale de la Confluence",
  "Mandelieu-la-Napoule – Port La Napoule",
  "Marseillan – Port de Marseillan-Plage",
  "Marseille – Port de la Pointe Rouge",
  "Marseille – Port de l’Estaque",
  "Marseille – Port du Frioul",
  "Marseille – Vieux-Port",
  "Martigues – Port de Ferrières",
  "Mauguio – Port de Carnon",
  "Menton – Port de Garavan",
  "Menton – Vieux Port",
  "Nice – Port Lympia",
  "Nouméa – Port Moselle",
  "Ouistreham – Port de plaisance",
  "Paimpol – Port de plaisance",
  "Palavas-les-Flots – Port de plaisance",
  "Papeete – Marina de Papeete",
  "Paris – Port de l’Arsenal",
  "Perros-Guirec – Port de plaisance",
  "Piriac-sur-Mer – Port de plaisance",
  "Pointe-à-Pitre – Marina Bas-du-Fort",
  "Pornic – Port de la Noëveillard",
  "Pornichet – Port de plaisance",
  "Port-Saint-Louis-du-Rhône – Port Napoléon",
  "Porto-Vecchio – Port de plaisance",
  "Propriano – Port de plaisance",
  "Quiberon – Port Haliguen",
  "Rivière-Sens – Marina de Gourbeyre",
  "Rochefort – Port de plaisance",
  "Roscoff – Port du Bloscon",
  "Royan – Port de plaisance",
  "Saint-Barthélemy – Port de Gustavia",
  "Saint-Brieuc – Port du Légué",
  "Saint-Cyprien – Port de plaisance",
  "Saint-Florent – Port de plaisance",
  "Saint-François – Marina de Saint-François",
  "Saint-Gilles-Croix-de-Vie – Port La Vie",
  "Saint-Gilles-les-Bains – Port de plaisance",
  "Saint-Jean-Cap-Ferrat – Port de plaisance",
  "Saint-Laurent-du-Var – Port de plaisance",
  "Saint-Malo – Port des Sablons",
  "Saint-Malo – Port Vauban",
  "Saint-Mandrier-sur-Mer – Port de plaisance",
  "Saint-Martin – Marina Fort Louis",
  "Saint-Martin-de-Ré – Port de plaisance",
  "Saint-Pierre – Port de plaisance",
  "Saint-Quay-Portrieux – Port d’Armor",
  "Saint-Raphaël – Port Santa Lucia",
  "Saint-Raphaël – Vieux Port",
  "Saint-Tropez – Port de Saint-Tropez",
  "Saint-Vaast-la-Hougue – Port de plaisance",
  "Saint-Valery-sur-Somme – Port de plaisance",
  "Sainte-Maxime – Port de plaisance",
  "Saintes-Maries-de-la-Mer – Port Gardian",
  "Sanary-sur-Mer – Port de Sanary",
  "Sète – Port de plaisance",
  "Six-Fours-les-Plages – Port du Brusc",
  "Solenzara – Port de plaisance",
  "Théoule-sur-Mer – Port de Théoule",
  "Thonon-les-Bains – Port de Rives",
  "Toulon – Darse Vieille",
  "Toulon – Port Saint-Louis",
  "Vannes – Port de plaisance",
  "Villefranche-sur-Mer – Port de la Darse",
  "Villeneuve-Loubet – Marina Baie des Anges"
];

 @GdAddressChild(GdAddressComponent) gdAddress7?:GdAddressComponent;

 gdOpenListing(a:any):string {return gdListingHref(a,a.id,a.prefix,false);}

 accountText(key: string): string { return accountHeaderText(this.language.currentLanguage, key); }
 get onDedicatedSite(){return !!dedicatedAsset();}
 showSiteLink(prefix?:string):boolean{return !!prefix&&gdSameEnvironment11o(prefix)&&(typeof location==='undefined'||location.hostname.toLowerCase().replace(/\.$/,'')!==prefix.trim().toLowerCase()+'.godirect.fr');}
 openManagedLink(e:Event,a:any){if(this.onDedicatedSite)return;e.preventDefault();void this.openManaged(a);}
 cover=portfolioCover;async openManaged(a:any){try{await this.entryService.open(a,'owner');}catch(e:any){this.error=e?.message==='popup_blocked'?'Autorisez l’ouverture d’un nouvel onglet pour ouvrir votre site.':'Ce site est indisponible ou votre accès a changé.';}}

 @Input() adminScope:{type:string,id:string}|null=null;@Output() editorClosed=new EventEmitter<void>();@Output() listingSaved=new EventEmitter<void>();
 async loadAdminEditor(){this.error='';try{const headers=await this.auth.headers();const scope=this.adminScope!;const data=await firstValueFrom(this.http.get<any>('/api/manage/assets/'+[scope.type,scope.id].map(encodeURIComponent).join('/')+'/content',{headers:headers.set('X-Skip-Media-Resolution','true')}));await this.prepare({...data.asset,id:scope.id,assetType:scope.type},'edit');}catch(e:any){this.error=this.err(e);}}
 gdIdGate=false;
 needsOwnerIdentity=false;
 creationChoice=false;importBusy=false;readonly enabledTypes=gdActiveTypes;importUrl='';importAssetType='';importText='';importRights=false;importResult:any=null;importError='';importPhotoChoices:boolean[]=[];importPreviews:Array<{url:string,file?:File,state:'loading'|'ready'|'error'}>=[];importPreviewsLoading=false;private importPreviewRequest=0;
 reviewImportAsset:any=null;
 reviewImportUrl='';
 reviews11v:any=null;
 publish11v=false;
 status11v='';
 reviewImportRights=false;
 reviewImportBusy=false;
 reviewImportStatus='';
 openReviewImport(asset:any){
  if(this.reviewImportBusy)return;
  this.reviewImportAsset=asset;
  this.reviewImportUrl='';
  this.reviewImportRights=false;
  this.reviewImportStatus='';
 }
 async importExternalReviews(asset:any){
  if(this.reviewImportBusy||!this.reviewImportRights||!this.reviewImportUrl.trim())return;
  this.reviewImportBusy=true;
  this.reviewImportStatus='';
  try{
   const path='/api/owner/listings/'+encodeURIComponent(asset.assetType)+'/'+encodeURIComponent(asset.id)+'/external-reviews';
   const result=await firstValueFrom(this.http.post<any>(path,{url:this.reviewImportUrl.trim(),rightsConfirmed:true,includeComments:true},{headers:await this.auth.headers()}));
   this.reviewImportStatus=this.prefixText('Source enregistrée. Commentaires importés → ','Source saved. Imported comments → ')+(result.comments?.length||0);
  }catch{
   this.reviewImportStatus=this.prefixText('Impossible de récupérer une note publique. Vérifiez le lien direct de l’annonce.','Unable to retrieve a public rating. Check the direct listing link.');
  }finally{this.reviewImportBusy=false;}
 }
 get readyImportPhotos(){return this.importPreviews.filter(p=>p.state==='ready').length;}
 get selectedImportPhotos(){return this.importPreviews.filter((p,i)=>p.state==='ready'&&this.importPhotoChoices[i]).length;}
 selectAllImportPhotos(){
  if(this.importBusy||this.importPreviewsLoading||!this.readyImportPhotos)return;
  const select=this.selectedImportPhotos<this.readyImportPhotos;
  this.importPhotoChoices=this.importPreviews.map(p=>select&&p.state==='ready');
 }
 ix(key:string){const lang=this.language.currentLanguage;return this.text('ui.listingImport.'+key,LISTING_IMPORT_TEXT[lang]?.[key]||LISTING_IMPORT_TEXT.en[key]||key);}
 
 // Focus 8a. Local drafts are opt-in and separate from published listings.
 gd8Draft:any=null;
 gd8Working=false;
 gd8Warning='';
 gd8Resumed=false;
 private gd8Owner='';
 private gd8Version=0;
 get gd8Types(){return this.types.filter(t=>['boat','property'].includes(t.id)&&this.enabledTypes.includes(t.id));}
 gd8Start(type:string){
  if(this.adminScope||!this.gdIdGate||this.busy||this.importBusy||this.creating||this.deleting||!this.gd8Types.some(t=>t.id===type))return;
  this.startManual();this.form.assetType=type;this.changeType();
 }
 get gd8Hint(){
  const f=this.form;
  if(this.step===0){
   if(!f.name?.trim())return this.prefixText('Donnez un titre à votre annonce.','Give your listing a title.');
   if(this.locationRequired&&(!f.location?.city?.trim()||!f.location?.country?.trim()))
    return this.prefixText('Renseignez la ville et le pays.','Enter the town and country.');
   if(this.gdAddress7?.invalid)return this.prefixText('Vérifiez la rue, la ville et le code postal.','Check the street, town and postal code.');
   if(!this.prefixValid())return this.prefixLoading?this.prefixText('Vérification du lien…','Checking your link…'):this.prefixText('Choisissez une adresse de réservation disponible.','Choose an available booking address.');
  }
  if(this.step===2&&!(f.pricing?.basePrice>0))return this.prefixText('Indiquez un tarif supérieur à zéro.','Enter a rate above zero.');
  if(this.step===2&&f.terms?.enabled&&this.splitReady()===false&&!this.accept11y)
   return this.prefixText('Confirmez l’enregistrement de la répartition en attente ou choisissez le règlement standard.','Confirm saving the proposed payment plan or select standard payment.');
  return this.stepValid(this.step)?'':this.prefixText('Vérifiez les valeurs de cette étape avant de continuer.','Check the values in this step to continue.');
 }
 private async gd8Store(key:string,op:'read'|'write'|'remove',value?:any):Promise<any>{
  if(!key||this.adminScope)throw Error('draft_scope');
  return new Promise((resolve,reject)=>{
   const open=indexedDB.open('gd-listing-draft-v1',1);
   open.onupgradeneeded=()=>open.result.createObjectStore('drafts');
   open.onerror=()=>reject(open.error);
   let blocked=false;
   open.onblocked=()=>{blocked=true;reject(Error('blocked'));};
   open.onsuccess=()=>{
    const db=open.result;
    if(blocked){db.close();return;}
    try{
     const tx=db.transaction('drafts',op==='read'?'readonly':'readwrite');
     const store=tx.objectStore('drafts');
     let result:any=null;
     tx.oncomplete=()=>resolve(result);
     tx.onabort=()=>reject(tx.error||Error('aborted'));
     const q=store.get(key);
     q.onsuccess=()=>{
      const previous=q.result;
      if(op==='read'){result=previous;return;}
      if((previous?.saved||0)!==this.gd8Version){tx.abort();return;}
      if(op==='remove')store.delete(key);else store.put(value,key);
     };
    }catch(error){reject(error);}finally{db.close();}
   };
  });
 }
 private gd8Unavailable(){
  this.gd8Warning=this.prefixText('Brouillon local indisponible ou modifié dans un autre onglet. Gardez cette page ouverte et vérifiez le stockage du navigateur.','Local draft unavailable or changed in another tab. Keep this page open and check browser storage.');
 }
 async gd8Read(){
  if(this.adminScope||this.gd8Working)return;
  this.gd8Working=true;
  try{
   const uid=(await this.auth.user()).uid;
   const data=await this.gd8Store(uid,'read');
   this.gd8Owner=uid;this.gd8Version=data?.saved||0;
   this.gd8Draft=data||null;this.gd8Warning='';
  }catch{this.gd8Unavailable();}finally{this.gd8Working=false;}
 }
 async gd8Pause(){
  if(this.adminScope||!this.creating||this.editing||this.busy||this.gd8Working||this.step>2)return;
  if(this.gd8Draft&&!this.gd8Resumed&&!window.confirm(this.prefixText('Remplacer le brouillon enregistré sur cet appareil ?','Replace the draft on this device?')))return;
  this.busy=true;this.gd8Working=true;this.gd8Warning='';
  try{
   const uid=(await this.auth.user()).uid;
   if(uid!==this.gd8Owner)throw Error('scope');
   const data={saved:Date.now(),gd8tAuto:this.gd8tAuto,form:structuredClone(this.form),prefix:this.prefixInput,step:this.step,files:this.photos.map(p=>p.file)};
   if(data.files.some(f=>!f))throw Error('missing_file');
   await this.gd8Store(uid,'write',data);
   this.gd8Draft=data;this.gd8Version=data.saved;this.error='';
   this.closeEditor(true);this.creationChoice=false;
   this.message=this.prefixText('Brouillon enregistré sur ce navigateur. Aucune publication.','Draft saved in this browser. Nothing has been published.');
  }catch{this.gd8Unavailable();}finally{this.busy=false;this.gd8Working=false;}
 }
 async gd8Resume(){
  const data=this.gd8Draft;
  if(!data||this.adminScope||this.busy||this.gd8Working||!this.gdIdGate||this.creating||this.deleting||this.importBusy)return;
  this.gd8Working=true;
  try{
   if((await this.auth.user()).uid!==this.gd8Owner||!this.gd8Types.some(t=>t.id===data.form.assetType)||
      !Array.isArray(data.files)||data.files.length>50||data.files.some((f:any)=>!(f instanceof File)||!listingPhotoFileValid(f)))throw Error('draft');
   const latest=await this.gd8Store(this.gd8Owner,'read');
   if(latest?.saved!==data.saved){
    this.gd8Draft=latest||null;this.gd8Version=latest?.saved||0;
    this.message=this.prefixText('Brouillon modifié dans un autre onglet. Vérifiez la dernière version.','Draft changed in another tab. Check the latest version.');return;
   }
   const form=structuredClone(data.form);
   const prefix=data.prefix||form.prefix;
   if(this.creating||this.deleting||!this.gdIdGate||this.importBusy||this.busy)return;
   this.clearImportPreviews();this.closeEditor(true);this.creationChoice=false;
   this.gd8Resumed=true;this.gd8tAuto=data.gd8tAuto===true;this.creating=true;this.form=form;this.form.prefix=this.sitePrefix||'';
   this.photos=data.files.map((file:File)=>({file,preview:URL.createObjectURL(file)}));
   this.photosDirty=!!this.photos.length;this.wizardDirty=true;this.message='';this.error='';
   this.gdCustomAddress=false;
   if(!this.sitePrefix&&prefix){this.gdCustomAddress=true;this.prefixChanged(prefix);}
   else this.gdSuggestAddress();
   this.step=0;
   if(data.step===1||data.step===2){
    if(this.sitePrefix)this.step=data.step;
    else if(prefix&&prefixQueryReady(prefix)){
     clearTimeout(this.prefixTimer);
     const request=this.prefixRequest;
     await this.loadPrefixes(request,prefix);
     if(this.gd8Resumed&&request===this.prefixRequest&&this.step===0&&this.stepValid(0))this.step=data.step;
    }
   }
   this.focusWizard();
  }catch{this.gd8Unavailable();}finally{this.gd8Working=false;}
 }
 async gd8Remove(auto=false){
  if(!this.gd8Draft||this.adminScope||this.gd8Working)return;
  if(!auto&&!window.confirm(this.prefixText('Supprimer ce brouillon et ses photos de ce navigateur ?','Delete this draft and its photos from this browser?')))return;
  this.gd8Working=true;
  try{
   if((await this.auth.user()).uid!==this.gd8Owner)throw Error('scope');
   await this.gd8Store(this.gd8Owner,'remove');
   this.gd8Draft=null;this.gd8Version=0;this.gd8Warning='';this.message='';
  }catch{this.gd8Unavailable();}finally{this.gd8Working=false;}
 }
 startManual(){this.clearImportPreviews();this.creationChoice=false;this.closeEditor(true);this.message="";this.error="";this.creating=true;this.gdSuggestAddress();this.focusWizard();}
 private clearImportPreviews(){this.importPreviewRequest++;for(const photo of this.importPreviews)if(photo.url)URL.revokeObjectURL(photo.url);this.importPreviews=[];this.importPhotoChoices=[];this.importPreviewsLoading=false;}
 async previewImport(){if(this.importBusy||!this.importRights||!this.importUrl.trim())return;this.clearImportPreviews();const request=this.importPreviewRequest;this.importBusy=true;this.importError='';this.importResult=null;try{const result=await firstValueFrom(this.http.post<any>('/api/owner/listing-import/preview',{url:this.importUrl,text:this.importText,assetType:this.importAssetType,rightsConfirmed:true},{headers:await this.auth.headers()}));if(request!==this.importPreviewRequest)return;if(!gdActiveTypes.includes(result?.draft?.assetType)){this.importError=this.prefixText('Ce type de bien est indisponible.','This listing type is unavailable.');return;}this.importResult=result;this.importPhotoChoices=(result.draft.photos||[]).map(()=>false);this.importPreviews=(result.draft.photos||[]).map(()=>({url:'',state:'loading' as const}));}catch{if(request===this.importPreviewRequest)this.importError=this.ix('failed');}finally{this.importBusy=false;}if(request===this.importPreviewRequest&&this.importResult)void this.loadImportPreviews();}
 async loadImportPreviews(){if(this.importPreviewsLoading||this.importBusy||!this.importResult||!this.importRights)return;const request=this.importPreviewRequest;const sources=this.importResult.draft.photos||[];this.importPreviewsLoading=true;try{const headers=await this.auth.headers();for(let i=0;i<sources.length;i++){if(request!==this.importPreviewRequest)return;const photo=this.importPreviews[i];if(photo.file)continue;photo.state='loading';try{const blob=await firstValueFrom(this.http.post('/api/owner/listing-import/photo',{url:sources[i],rightsConfirmed:true},{headers,responseType:'blob'}));if(request!==this.importPreviewRequest)return;const extension=blob.type==='image/png'?'png':blob.type==='image/webp'?'webp':'jpg';const file=new File([blob],'import-'+(i+1)+'.'+extension,{type:blob.type});if(!listingPhotoFileValid(file))throw Error('invalid_photo');photo.file=file;photo.url=URL.createObjectURL(file);photo.state='ready';this.importPhotoChoices[i]=true;}catch{if(request===this.importPreviewRequest){photo.state='error';this.importPhotoChoices[i]=false;}}}}catch{if(request===this.importPreviewRequest)for(const photo of this.importPreviews)if(photo.state==='loading')photo.state='error';}finally{if(request===this.importPreviewRequest)this.importPreviewsLoading=false;}}
 importPreviewFailed(index:number){const photo=this.importPreviews[index];if(!photo)return;if(photo.url)URL.revokeObjectURL(photo.url);photo.url='';photo.file=undefined;photo.state='error';this.importPhotoChoices[index]=false;}
 async applyImport(){if(this.importBusy||!this.importResult||!this.importRights)return;this.importBusy=true;const source11v=this.importResult.sourceUrl;const draft=this.importResult.draft;const files:File[]=[];let failed=0;try{for(let i=0;i<(draft.photos||[]).length;i++){if(!this.importPhotoChoices[i])continue;const preview=this.importPreviews[i];if(preview?.state==='ready'&&preview.file)files.push(preview.file);else failed++;}
 this.startManual();
 if(['samboat','booking','vrbo','abritel'].includes(draft.provider)&&source11v&&(draft.reviewScore||draft.comments?.length)){
  this.reviews11v={url:source11v,type:draft.assetType,rating:draft.reviewScore,comments:draft.comments||[]};
 }
 this.form.assetType=draft.assetType;this.changeType();this.form.name=draft.name||'';this.form.description=[draft.description,...(draft.amenities||[])].filter(Boolean).join('\n\n').slice(0,10000);this.form.location={city:draft.location?.city||'',postcode:draft.location?.postcode||'',area:draft.location?.area||'',country:draft.location?.country||'France'};this.form.properties={...(draft.properties||{})};this.form.pricing.basePrice=null;for(const file of files)this.photos.push({file,preview:URL.createObjectURL(file)});this.photosDirty=files.length>0;this.wizardDirty=true;this.message=this.ix(failed?'partialPhotos':'reviewNotice');this.importResult=null;
 }finally{this.importBusy=false;}}
 sitePrefix='';
 prefixInput='';prefixChoices:string[]=[];prefixLoading=false;prefixError='';prefixTaken=false;prefixChecked='';prefixTouched=false;private prefixTimer:any;private prefixRequest=0;
 get prefixReady(){return prefixQueryReady(this.prefixInput);}
 get prefixInvalid(){return this.prefixTouched&&(!this.prefixReady||this.prefixTaken||!!this.prefixError);}
 get prefixValidation(){if(this.prefixTouched&&!this.prefixReady)return this.prefixText('Au moins six lettres sont nécessaires.','Enter at least six letters.');if(this.prefixTaken)return this.prefixText('Ce préfixe est déjà utilisé. Choisissez une proposition disponible.','This prefix is already taken. Select an available suggestion.');return this.prefixError;}
 carChoice(value: string): string { return carOfferLabel(value, this.language.currentLanguage); }
 carOffer(a: any): string { return a.assetType === 'car' ? carOfferLabels(a.properties, this.language.currentLanguage).join(' · ') : ''; }
 prefixText(fr:string,en:string){return this.language.currentLanguage==='fr'?fr:en;}
 gdCustomAddress=false;
 gdShareId='';
 gdShareText='';
 gdSuggestAddress(){
  this.gdCustomAddress=false;
  if(this.adminScope||this.editing||this.sitePrefix||this.prefixInput||this.form.prefix)return;
  // Do not put an owner's name, address or contact details in a public URL.
  const digits=Math.floor(100000+Math.random()*900000);
  this.prefixChanged('location-'+digits);
 }
 gdPublicLink(a:any):string{
  if(this.adminScope||!a?.public||a.deletedAt||a.suspended||a.siteSuspended||!a.id||!a.assetType)return '';
  const slug=a.prefix||this.sitePrefix;
  const href=gdListingHref(a,a.id,slug,false);
  if(!slug||!href.startsWith('https://'+slug+'.godirect.fr/'))return '';
  const url=new URL(href);
  url.searchParams.delete('preview');
  return url.href;
 }
 async gdCopyLink(a:any){
  const href=this.gdPublicLink(a);
  if(!href)return;
  this.gdShareId=a.id;this.gdShareText='';
  try{
   await navigator.clipboard.writeText(href);
   if(this.gdShareId===a.id)this.gdShareText=this.prefixText('Lien copié.','Link copied.');
  }catch{
   if(this.gdShareId===a.id)this.gdShareText=this.prefixText('Lien à copier','Copy this link')+' · '+href;
  }
 }
 prefixChanged(value:string){this.prefixTouched=true;this.prefixInput=value;this.form.prefix='';this.prefixChoices=[];this.prefixError='';this.prefixTaken=false;this.prefixChecked='';this.prefixLoading=false;const request=++this.prefixRequest;clearTimeout(this.prefixTimer);if(!prefixQueryReady(value))return;this.prefixLoading=true;this.prefixTimer=setTimeout(()=>this.loadPrefixes(request,value),350);}
 choosePrefix(value:string){if(!prefixSelectionValid(value,this.prefixChoices))return;clearTimeout(this.prefixTimer);this.prefixRequest++;this.prefixInput=value;this.form.prefix=value;this.prefixTaken=false;this.prefixError='';this.prefixChecked=value;this.prefixLoading=false;this.wizardDirty=true;}
 async loadPrefixes(request:number,value:string){try{const headers=await this.auth.headers();if(request!==this.prefixRequest)return;const query=gdPublicPrefix11o(prefixQuery(value));const result=await firstValueFrom(this.http.get<{suggestions:string[],available?:boolean,reason?:string}>((this.adminScope?this.url(this.editing)+'/prefixes':'/api/owner/prefixes'),{headers,params:{q:query,...(this.editing?{type:this.editing.assetType,id:this.editing.id}:{})}}));if(request!==this.prefixRequest)return;this.prefixChoices=result.suggestions||[];this.prefixChecked=prefixQuery(value);const available=result.available??this.prefixChoices.includes(query);this.prefixTaken=result.reason==='taken'||(!available&&result.reason!=='invalid');if(result.reason==='invalid')this.prefixError=this.prefixText('Utilisez au moins six lettres, avec des chiffres ou tirets si nécessaire.','Use at least six letters, with optional digits or hyphens.');if(available&&this.prefixChoices.includes(query))this.form.prefix=query;
 else if(!this.gdCustomAddress&&!this.editing&&!this.adminScope&&!this.sitePrefix&&this.prefixChoices.length&&result.reason!=='invalid'){
  this.choosePrefix(this.prefixChoices[0]);
 }}catch{if(request===this.prefixRequest)this.prefixError=this.prefixText('Impossible de vérifier la disponibilité. Réessayez.','Could not check availability. Please retry.');}finally{if(request===this.prefixRequest)this.prefixLoading=false;}}
 prefixValid(){if(!this.editing&&this.sitePrefix)return true;if(this.editing?.prefix&&this.form.prefix===this.editing.prefix&&prefixQuery(this.prefixInput)===this.editing.prefix&&!this.prefixLoading)return true;if(this.editing&&!this.editing.prefix&&!this.prefixInput&&!this.form.prefix&&!this.prefixTouched)return true;return !this.prefixLoading&&!this.prefixInvalid&&this.prefixChecked===prefixQuery(this.prefixInput)&&prefixSelectionValid(this.form.prefix,this.prefixChoices);}
 stripeKnown=false;stripeLoading=false;stripeConnecting=false;stripeStatus:any=null;stripeError='';private stripeOwnerId='';private stripeRequest=0;private submittedDocumentFingerprint='';
 reservationStripe:'checking'|'unknown'|'missing'|'incomplete'|'ready'='checking';
 private async refreshReservationStripe(){
  this.reservationStripe='checking';
  try{
   const user=await this.auth.user();
   const status=await firstValueFrom(this.http.get<any>('/api/owners/'+encodeURIComponent(user.uid)+'/stripe/status',{headers:await this.auth.headers()}));
   this.reservationStripe=status?.connected===true?(status.chargesEnabled===true?'ready':'incomplete'):status?.connected===false?'missing':'unknown';
  }catch{this.reservationStripe='unknown';}
 }
 reservationDocuments(a:any){
  return ['exempted','validated'].includes(a.documents?.status);
 }
 reservationDocumentLabel(a:any){
  const status=a.documents?.status;
  const labels:Record<string,[string,string]>={
   validated:['Dossier validé','Documents approved'],exempted:['Dispense accordée','Exemption granted'],
   pendingReview:['En cours de validation GoDirect','Under review by GoDirect'],
   refused:['Dossier refusé · à corriger','Documents rejected · changes needed'],
   expiredDossier:['Dossier expiré · à renouveler','Documents expired · renewal needed']
  };
  return this.prefixText(...(labels[status]||['Dossier à compléter','Documents to complete']));
 }
 reservationStripeLabel(){
  const labels:Record<typeof this.reservationStripe,[string,string]>={
   checking:['Vérification en cours…','Checking…'],unknown:['État non vérifié','Status could not be verified'],
   missing:['Compte à connecter','Account not connected'],incomplete:['Configuration à terminer','Setup incomplete'],
   ready:['Compte opérationnel','Account ready']
  };
  return this.prefixText(...labels[this.reservationStripe]);
 }
 sx(key:string){const lang=this.language.currentLanguage;return this.text('ui.wizardStripe.'+key,WIZARD_STRIPE_TEXT[lang]?.[key]||WIZARD_STRIPE_TEXT.en[key]||key);}
 async loadWizardStripe(){const request=++this.stripeRequest;this.stripeLoading=true;this.stripeKnown=false;this.stripeError='';try{const user=await this.auth.user();const result=await firstValueFrom(this.http.get<any>('/api/owners/'+encodeURIComponent(user.uid)+'/stripe/status',{headers:await this.auth.headers()}));if(request!==this.stripeRequest)return;if(typeof result?.connected!=='boolean')throw Error('invalid_stripe_status');this.stripeOwnerId=user.uid;this.stripeStatus=result;this.stripeKnown=true;
 const callback=this.route.snapshot.queryParamMap;
 if(!this.adminScope&&!this.gd10cLeft&&callback.get('wizard')==='stripe'&&
    (callback.get('connected')==='1'||callback.get('stripeOAuth')==='connected')&&result.connected===true){
  void this.router.navigate(['/owner/dashboard'],{queryParams:{gdAfter:'stripe'},replaceUrl:true});
 }}catch(e:any){if(request===this.stripeRequest)this.stripeError=this.sx(e?.error?.error==='legal_documents_not_published'?'legalUnavailable':'statusError');}finally{if(request===this.stripeRequest)this.stripeLoading=false;}}
 get gd8TestStripe(){return this.stripeStatus?.mode==='test'&&this.stripeStatus?.testProvisioningEnabled===true;}
 gd8TestLabel(){return (STRIPE_TEST_FIXTURE_TEXT[this.language.currentLanguage]||STRIPE_TEST_FIXTURE_TEXT['en'])['create'];}
 async connectWizardStripe(){if(this.adminScope||!this.editing||this.stripeLoading||this.stripeConnecting||!this.stripeKnown)return;const expectedUid=this.stripeOwnerId,wasTest=this.gd8TestStripe;
 this.stripeConnecting=true;const asset=this.editing;try{await this.loadWizardStripe();if(!this.stripeKnown||this.stripeStatus.connected)return;const uid=(await this.auth.user()).uid;if(uid!==this.stripeOwnerId||uid!==expectedUid||wasTest!==this.gd8TestStripe||this.editing!==asset)throw Error('account_changed');
 if(this.gd8TestStripe){
   const lang=this.language.currentLanguage;
   if(!window.confirm(gd8TestStripeText(lang)+'\n\n'+gd8TestStripeText(lang,true)))return;
   const headers=await this.auth.headers();
   if((await this.auth.user()).uid!==uid||this.editing!==asset)throw Error('account_changed');
   const reply=await firstValueFrom(this.http.post<any>('/api/owners/'+encodeURIComponent(uid)+'/stripe/test/provision',
     {acceptSyntheticTestData:true,replaceExisting:false},{headers}));
   if(reply?.mode!=='test'||reply.connected!==true)throw Error('stripe_test_failed');
   if((await this.auth.user()).uid===uid&&this.editing===asset&&!this.gd10cLeft){
    await this.router.navigate(['/owner/dashboard'],{queryParams:{gdAfter:'stripe'},replaceUrl:true});
   }
   return;
 }
 const result=await firstValueFrom(this.http.post<any>('/api/owners/'+encodeURIComponent(uid)+'/stripe/connect',{assetType:asset.assetType,assetId:asset.id,resumeWizard:true,returnOrigin:window.location.origin},{headers:await this.auth.headers()}));if(!result?.url)throw Error('stripe_url_missing');const url=new URL(result.url);if(url.protocol!=='https:'||!(url.hostname==='stripe.com'||url.hostname.endsWith('.stripe.com')))throw Error('invalid_stripe_url');window.location.assign(url.href);}catch{this.stripeError=this.sx('connectError');}finally{this.stripeConnecting=false;}}
 async completeWizard(){if(this.busy||this.documentBusy||this.stripeConnecting)return;
 if(!this.adminScope&&!this.gd10cLeft&&!this.wizardDirty&&!this.photosDirty){
  if(await this.router.navigate(['/owner/dashboard'],{replaceUrl:true}).catch(()=>false))return;
 }
 this.closeEditor(true);this.message=this.sx('savedForLater');await this.refresh();}
 documentsSummary:any=null;documentBusy=false;
 private documentScopeValue:{type:string,id:string}|null=null;
 get documentScope(){if(!this.editing)return null;const a=this.editing;if(this.documentScopeValue?.type!==a.assetType||this.documentScopeValue?.id!==a.id)this.documentScopeValue={type:a.assetType,id:a.id};return this.documentScopeValue;}
 get documentsReady(){return !!this.documentsSummary&&(this.documentsSummary.provided===true||this.documentsSummary.approved===true);}
 documentsUpdated(summary:any){this.documentsSummary=summary;}
 step=0;get steps(){return this.adminScope?LISTING_WIZARD_STEPS:[...LISTING_WIZARD_STEPS,'stripe'];}photos:Array<{path?:string,file?:File,preview:string}>=[];photosLoaded=true;photosDirty=false;wizardDirty=false;uploadProgress='';
 wx(key:string){const lang=this.language.currentLanguage;return this.text('ui.listingWizard.'+key,LISTING_WIZARD_TEXT[lang]?.[key]||LISTING_WIZARD_TEXT.en[key]||key);}
 accept11y=false;
 get draft11y(){return !!this.form.terms.enabled&&this.splitReady()===false;}
 standard11x(){
  if(this.editing||this.busy||this.splitReady()!==false)return;
  const f=this.form;
  if(!f.terms.enabled)return;
  const n=f.terms.percent;
  if(!Number.isInteger(n)||n<0||n>100)return;
  f.depositType='percentage';
  f.depositPercent=n;
  f.terms.enabled=false;
  this.wizardDirty=true;
 }
 stepValid(n:number){
  if(n===2&&!this.gd8wValid())return false;
  if(n===2&&!this.editing&&!this.form.terms.enabled&&this.splitReady()===false&&!Number.isInteger(this.form.depositPercent))return false;
  if(n===0&&this.gdAddress7?.invalid)return false;
  const t=this.form.terms;
  if(n===2&&t?.enabled&&(this.splitReady()===null||(this.draft11y&&!this.accept11y)||!this.splitExample.valid||!Number.isInteger(t.percent)||t.percent<0||t.percent>100||
   (Object.values(t).includes('other')&&!t.other.trim())))return false;
  if(n===4)return true;if(n===3)return this.documentsReady;return listingStepValid(this.form,n)&&(n!==0||this.prefixValid());}
 nextStep(){if(this.stepValid(this.step)){this.step=Math.min(2,this.step+1);this.focusWizard();}}
 async goToStep(index:number){
  if(index>0&&this.step===0&&this.gdAddress7?.invalid)return;
  if(this.busy||this.documentBusy||this.stripeConnecting||index<0||index>=this.steps.length)return;
  if(index<3){this.step=index;if(this.editing&&!this.impact)await this.reloadImpact();this.focusWizard();return;}
  if(!this.editing||this.wizardDirty||this.photosDirty){
   if(this.editing&&!this.impact)await this.reloadImpact();
   await this.saveWizard(true);
   if(!this.editing||this.wizardDirty||this.photosDirty||this.step!==3)return;
  }
  this.step=index;this.focusWizard();if(index===4&&!this.adminScope)await this.loadWizardStripe();
 }
 async skipDocuments(){if(this.adminScope)return;await this.goToStep(4);}
 previousStep(){this.goToStep(Math.max(0,this.step-1));}
 focusWizard(){setTimeout(()=>{const el=document.getElementById('listing-editor');el?.scrollIntoView({block:'start',behavior:'smooth'});el?.focus({preventScroll:true});});}
 private clearPhotoPreviews(){for(const photo of this.photos)if(photo.preview.startsWith('blob:'))URL.revokeObjectURL(photo.preview);this.photos=[];}
 private createQuery?:{unsubscribe():void};
 private gd10cLeft=false;
 ngOnDestroy(){this.gd10cLeft=true;this.createQuery?.unsubscribe();this.clearImportPreviews();this.stripeRequest++;clearTimeout(this.prefixTimer);this.prefixRequest++;this.clearPhotoPreviews();}
 addPhotos(event:Event){const input=event.target as HTMLInputElement;const files=Array.from(input.files||[]);this.error='';if(files.some(f=>!listingPhotoFileValid(f))||files.length+this.photos.length>50){this.error=this.wx('photoError');input.value='';return;}for(const file of files)this.photos.push({file,preview:URL.createObjectURL(file)});this.photosDirty=true;this.wizardDirty=true;input.value='';}
 removePhoto(index:number){const p=this.photos[index];if(p?.preview.startsWith('blob:'))URL.revokeObjectURL(p.preview);this.photos.splice(index,1);this.photosDirty=true;this.wizardDirty=true;}
 movePhoto(index:number,offset:number){const target=index+offset;if(target<0||target>=this.photos.length)return;[this.photos[index],this.photos[target]]=[this.photos[target],this.photos[index]];this.photosDirty=true;this.wizardDirty=true;}
 uiContent:any=null;
 onb(key:string){const lang=this.language.currentLanguage;return this.siteContent?.tFromContent(this.uiContent,'ui.ownerOnboarding.'+key,lang,OWNER_ONBOARDING_TEXT[lang]?.[key]||OWNER_ONBOARDING_TEXT.en[key])||OWNER_ONBOARDING_TEXT.en[key];}

 text(key:string,fallback:string){return this.siteContent?.tFromContent(this.uiContent,key,this.language?.currentLanguage||'fr',fallback)||fallback;}
 moderationLabel(a:any){const status=a.moderation?.status;const lang=this.language?.currentLanguage||'fr';return this.text('ui.listingModeration.'+status,LISTING_MODERATION_TEXT[lang]?.[status]||LISTING_MODERATION_TEXT.en[status]||status);}
 editing:any=null;deleting:any=null;impact:any=null;acknowledged=false;
 lx(key:string){const lang=this.language?.currentLanguage||'fr';return this.text('ui.listingActions.'+key,LISTING_ACTIONS_TEXT[lang]?.[key]||LISTING_ACTIONS_TEXT.en[key]||key);}
 get visibleRows(){return this.rows.filter(a=>!a.deletedAt&&(this.adminScope||gdActiveTypes.includes(a.assetType)));}
 rows:any[]=[];busy=false;error='';message='';creating=false;
 private readonly allListingTypes=[{id:'boat',label:'ui.labels.tc94e451ae5dc'},{id:'car',label:'ui.labels.tc9d1737a7efb'},{id:'property',label:'ui.labels.t89104fc18cf2'},{id:'parking',label:'ui.labels.taef05c2870c0'},{id:'pool',label:'ui.labels.t42f9f15e9931'}];
 get types(){return this.adminScope?this.allListingTypes:this.allListingTypes.filter(t=>gdActiveTypes.includes(t.id));}
 form:any=this.empty();
 readonly fields:Record<string,Array<{key:string,label:string,type:string}>>={boat:[{key:'boatType',label:'ui.labels.t7b2c95799dfc',type:'text'},{key:'capacity',label:'ui.labels.t288adcf14920',type:'number'},{key:'departurePort',label:'ui.labels.t8141355a2512',type:'text'}],car:[{key:'brand',label:'ui.labels.tb539addf71ad',type:'text'},{key:'model',label:'ui.labels.t9853170f16b4',type:'text'},{key:'seats',label:'ui.labels.t0cd3597453ab',type:'number'},{key:'rangeKm',label:'ui.labels.t43a4bb274dfb',type:'number'}],property:[{key:'bedrooms',label:'ui.labels.ted5b95f74495',type:'number'},{key:'beds',label:'ui.labels.tbe0e99e68559',type:'number'},{key:'bathrooms',label:'ui.labels.tb5331e439cba',type:'number'},{key:'guests',label:'ui.labels.t67d605234783',type:'number'},{key:'surfaceM2',label:'ui.labels.t1ef3f545a51c',type:'number'},{key:'checkIn',label:'ui.labels.tb26bc6807453',type:'time'},{key:'checkOut',label:'ui.labels.t2fb998a9c5c0',type:'time'}],parking:[{key:'widthM',label:'ui.labels.t8b5026d7037d',type:'number'},{key:'lengthM',label:'ui.labels.t1b1b59a7f3e2',type:'number'},{key:'heightLimitM',label:'ui.labels.t30eca4619772',type:'number'},{key:'secured',label:'ui.labels.t85014ef6373a',type:'checkbox'},{key:'cctv',label:'ui.labels.t03a0f44e2ab3',type:'checkbox'},{key:'evCharging',label:'ui.labels.t0c375c73fbd0',type:'checkbox'}],pool:[{key:'lengthM',label:'ui.labels.t1b1b59a7f3e2',type:'number'},{key:'widthM',label:'ui.labels.t8b5026d7037d',type:'number'},{key:'capacity',label:'ui.labels.t25bc0fbf3cbb',type:'number'},{key:'heated',label:'ui.labels.t853940be427f',type:'checkbox'},{key:'indoor',label:'ui.labels.td0e418a36cce',type:'checkbox'}]};
 constructor(private route:ActivatedRoute,private router:Router,private entryService:ManagementEntryService,private http:HttpClient,private auth:ReservationAuthService,private siteContent:SiteContentService,public language:LanguageService){}
 empty(){return{terms:{enabled:true,card:true,percent:30,rental:'online',cleaning:'now',extras:'now',fuel:'cash',skipper:'online',hostess:'online',other:''},prefix:'',assetType:gdActiveTypes[0]!,name:'',headline:'',description:'',location:{city:'',area:'',country:'France'},pricing:{basePrice:null,currency:'EUR',pricingUnit:'day',fees:{cleaning:0,extras:0,skipper:0,hostess:0,fuel:0}},properties:{},depositType:'percentage',depositPercent:10,securityDeposit:0,fullRefundNoticeHours:0};}
 get locationRequired():boolean{return ['parking','pool','property'].includes(this.form.assetType);}
 label(type:string){return this.types.find(t=>t.id===type)?.label||type;}
 url(a:any){return `/api/${this.adminScope?'platform/admin':'owner'}/listings/${encodeURIComponent(a.assetType)}/${encodeURIComponent(a.id)}`;}
 path(a:any,tail:string){return `/${a.assetType}/${a.id}/${tail}`;}
 splitReady=signal<boolean|null>(null);
 get splitExample(){
  const {pricing:p,terms:t,assetType:a}=this.form;
  const base=Math.round(Number(p.basePrice)*100);
  let total=base,now=Math.round(base*t.percent/100),online=t.rental==='online'?base-now:0;
  for(const key of a==='pool'?[]:a==='boat'?['cleaning','extras','fuel','hostess','skipper']:['cleaning','extras']){
   const n=Math.round(Number(p.fees?.[key]||0)*100);
   total+=n;
   if(t[key]==='now')now+=n;
   if(t[key]==='online')online+=n;
  }
  const fee=Math.round(total*.05);
  return {fee:fee/100,now:(now+fee)/100,due:(total-now)/100,
    valid:Number.isInteger(t.percent)&&t.percent>=0&&t.percent<=100&&now>0&&total>now&&now+fee>=50&&(!online||online>=50)};
 }
 private async resumePreview11(){
  if(this.adminScope||this.gd10cLeft||this.error||!this.creationChoice||this.importBusy||this.importResult||this.creating||this.editing||this.gd8Draft||this.visibleRows.length)return;
  const r=pending11(this.gd8Owner);
  if(!r||!gdActiveTypes.includes(r.draft.assetType))return;
  this.clearImportPreviews();
  const uid11f=this.gd8Owner,seq11f=this.importPreviewRequest;
  const allowed11f=r.confirmed11f===true;
  this.importUrl=r.sourceUrl;this.importRights=allowed11f;this.importAssetType=r.draft.assetType;
  this.importResult={draft:r.draft,sourceUrl:r.sourceUrl,requiresPriceConfirmation:true,requiresPhotoRights:true};
  this.importPhotoChoices=r.draft.photos.map(()=>false);
  this.importPreviews=r.draft.photos.map(()=>({url:'',state:'loading' as const}));
  if(!allowed11f){
   this.importError=this.prefixText('Confirmez vos droits pour reprendre cet ancien aperçu.','Confirm your rights to resume this earlier preview.');
   return;
  }
  const active11f=()=>!this.gd10cLeft&&seq11f===this.importPreviewRequest&&this.creationChoice&&
   !this.creating&&!this.editing&&!this.deleting&&!this.gd8Draft&&!this.importBusy&&this.importRights&&
   this.importResult?.draft===r.draft&&this.importUrl===r.sourceUrl&&this.importAssetType===r.draft.assetType;
  const same11f=async()=>{
   try{return (await this.auth.user()).uid===uid11f&&pending11(uid11f)?.ticket===r.ticket;}
   catch{return false;}
  };
  if(!await same11f()||!active11f())return;
  await this.loadImportPreviews();
  if(!active11f()||!await same11f()||!active11f())return;
  const n11f=r.draft.photos.length;
  if(this.readyImportPhotos!==n11f){
   this.importError=this.prefixText(
    this.readyImportPhotos+' / '+n11f+' photos disponibles. Réessayez ou continuez avec les photos sélectionnées.',
    this.readyImportPhotos+' / '+n11f+' photos available. Retry or continue with selected photos.');
   return;
  }
  if(this.selectedImportPhotos!==n11f||this.importPreviewsLoading||this.visibleRows.length||this.error)return;
  await this.applyImport();
  if(this.creating)this.message=this.prefixText('Annonce préremplie. Vérifiez les informations avant de continuer.','Listing prefilled. Check the details before continuing.');
 }
 async ngOnInit(){
  const resume11=!this.adminScope&&this.route.snapshot.queryParamMap.get('resume11')==='1'&&this.route.snapshot.queryParamMap.get('create')==='1';
  const read11=this.adminScope?null:this.gd8Read();
  this.http.get<{available:boolean}>('/api/booking-schedule/status').subscribe({
   next:v=>this.splitReady.set(v.available),error:()=>this.splitReady.set(false)
  });
if(this.route.snapshot.data['firstListing']&&!this.adminScope)this.creationChoice=true;if(!this.adminScope)this.createQuery=this.route.queryParamMap.subscribe(q=>{if(q.get('identity')==='return')this.needsOwnerIdentity=true;if(q.get('refreshListings')==='1'){
   void this.refresh();
   void this.router.navigate([],{relativeTo:this.route,queryParams:{refreshListings:null},queryParamsHandling:'merge',replaceUrl:true});
  }
  if(q.get("create")!=="1")return;if(!this.creating&&!this.editing&&!this.deleting)this.creationChoice=true;void this.router.navigate([],{relativeTo:this.route,queryParams:{create:null},queryParamsHandling:"merge",replaceUrl:true});});this.uiContent=await this.siteContent?.getContent();if(this.adminScope)await this.loadAdminEditor();else {await this.refresh();if(resume11){await read11;await this.resumePreview11();}const params=new URLSearchParams(window.location.search);const a=this.visibleRows.find(x=>x.assetType===params.get('editType')&&x.id===params.get('editId'));if(a){await this.prepare(a,'edit');if(params.get('wizard')==='stripe'){this.step=4;await this.loadWizardStripe();}}}}
 private deepLinkHandled=false;
 async refresh(){if(this.adminScope)return;if(this.busy)return;this.busy=true;this.error='';try{
   const headers=await this.auth.headers();
   const [list,site]=await Promise.allSettled([
     firstValueFrom(this.http.get<any[]>('/api/owner/listings',{headers,params:{includeRatings:'1'}})).then(rows=>this.rows=rows),
     firstValueFrom(this.http.get<any>('/api/owner/site-settings',{headers}))
   ]);
   if(list.status==='rejected')throw list.reason;
   if(site.status==='rejected')throw site.reason;
   this.sitePrefix=site.value.prefix||'';
 }catch(e:any){this.error=this.err(e);}finally{this.busy=false;}void this.refreshReservationStripe();await this.applyDeepLink();}
 private async applyDeepLink(){if(this.deepLinkHandled||this.error||!this.rows.length)return;const params=new URLSearchParams(window.location.search),id=params.get('asset'),action=params.get('action');if(!id||!action)return;const asset=this.visibleRows.find(a=>a.id===id);if(!asset)return;this.deepLinkHandled=true;if(action==='edit')await this.prepare(asset,'edit');}
 changeType(){this.form.properties={};this.form.pricing.pricingUnit=this.form.assetType==='property'?'night':'day';}
 closeEditor(force=false):boolean{if(!force&&this.stripeConnecting)return false;const hadEditor=this.creating||!!this.editing;if(!force&&this.wizardDirty&&typeof window!=='undefined'&&!window.confirm(this.wx('discard')))return false;this.accept11y=false;this.reviews11v=null;this.publish11v=false;this.stripeRequest++;this.stripeKnown=false;this.stripeLoading=false;this.stripeStatus=null;this.stripeError='';this.submittedDocumentFingerprint='';clearTimeout(this.prefixTimer);this.prefixRequest++;this.prefixInput='';this.prefixChoices=[];this.prefixLoading=false;this.prefixError='';this.prefixTaken=false;this.prefixChecked='';this.prefixTouched=false;this.clearPhotoPreviews();this.gd8wDays=false;this.gd8wKey="";this.gd8tAuto=true;this.gd8Resumed=false;this.creating=false;this.editing=null;this.deleting=null;this.impact=null;this.acknowledged=false;this.step=0;this.documentsSummary=null;this.documentBusy=false;this.photosLoaded=true;this.photosDirty=false;this.wizardDirty=false;this.form=this.empty();if(this.adminScope&&!force&&hadEditor)this.editorClosed.emit();return true;}
 toggleCreate(){if(this.importBusy)return;if(this.creating||this.editing||this.deleting){this.closeEditor();return;}this.clearImportPreviews();this.creationChoice=!this.creationChoice;this.importResult=null;this.importError='';}
 async prepare(a:any,mode:'edit'|'delete'){
  if(this.busy||a.deletedAt)return;if(!this.closeEditor())return;this.error='';this.message='';
  if(mode==='edit'){this.editing=a;this.form={...this.empty(),terms:{...this.empty().terms,enabled:false,
   percent:a.paymentPolicy?.bookingDeposit?.type==='percentage'?Number(a.paymentPolicy.bookingDeposit.value):30,
   rental:a.properties?.acceptCash?'cash':'online',...(a.paymentPolicy?.pendingTerms11y||a.paymentPolicy?.terms||{})},prefix:a.prefix||'',assetType:a.assetType,name:a.name||'',headline:a.headline||'',description:a.description||'',location:{city:'',area:'',country:'France',...(a.location||{})},pricing:{...this.empty().pricing,...(a.pricing||{}),fees:{...this.empty().pricing.fees,...(a.pricing?.fees||{})}},properties:{...(a.properties||{})},depositType:a.paymentPolicy?.bookingDeposit?.type||'fixed',depositPercent:Number(a.paymentPolicy?.bookingDeposit?.value||0),securityDeposit:Number(a.paymentPolicy?.securityDeposit?.value||0),fullRefundNoticeHours:a.paymentPolicy?.fullRefundNoticeHours??0};this.prefixInput=a.prefix||'';this.prefixChoices=a.prefix?[a.prefix]:[];this.prefixChecked=a.prefix||'';this.creating=true;this.photos=assetPhotoPaths(a,a.assetType,a.id).map(raw=>{const path=mediaObjectPath(raw)||raw;return {path,preview:mediaObjectUrl(path)};});}
  else this.deleting=a;
  await this.reloadImpact();if(mode==='edit')await this.loadWizardPhotos(a);if(typeof document!=='undefined'){const el=document.getElementById(mode==='delete'?'listing-delete':'listing-editor');el?.scrollIntoView({block:'start',behavior:'smooth'});el?.focus({preventScroll:true});}
 }
 async loadWizardPhotos(a:any){
  this.busy=true;this.photosLoaded=false;
  try{
   const data=await firstValueFrom(this.http.get<any>(`/api/manage/assets/${encodeURIComponent(a.assetType)}/${encodeURIComponent(a.id)}/content`,{headers:(await this.auth.headers()).set('X-Skip-Media-Resolution','true')}));
   const asset=data.asset||a;const paths=assetPhotoPaths(asset,a.assetType,a.id);
   if(a.assetType==='boat'&&asset.media?.configured!==true){const content=data.siteContent?.fr||data.siteContent?.en||{};paths.push(...[content.boatHeroImage,...(Array.isArray(content.galleryImages)?content.galleryImages:[])].filter((v):v is string=>typeof v==='string'&&!!v));}
   this.clearPhotoPreviews();this.photos=[...new Set(paths)].map(raw=>{const path=mediaObjectPath(raw)||raw;return {path,preview:mediaObjectUrl(path)};});this.photosLoaded=true;
  }catch(e:any){this.error=this.wx('saveError')+' '+this.err(e);}finally{this.busy=false;}
 }
 async reloadImpact(){const a=this.editing||this.deleting;if(!a||this.busy)return;this.busy=true;this.impact=null;this.acknowledged=false;this.error='';try{this.impact=await firstValueFrom(this.http.get<any>(this.url(a)+'/impact',{headers:await this.auth.headers()}));}catch(e:any){this.error=this.err(e)||this.lx('loadFailed');}finally{this.busy=false;}}
 async commitListing(){
  if(this.editing){await this.saveWizard();return;}
  const a=this.deleting;if(!a||this.busy||!this.impact||((this.deleting||this.impact.active>0)&&!this.acknowledged))return;
  const removing=!!this.deleting;this.busy=true;this.error='';
  try{const body={revision:this.impact.revision,acknowledgeReservations:this.acknowledged,...(!removing?{listing:this.form}:{})};const options={headers:await this.auth.headers()};if(removing)await firstValueFrom(this.http.delete(this.url(a),{...options,body}));else await firstValueFrom(this.http.patch(this.url(a),body,options));this.closeEditor(true);this.message=this.lx(removing?'deleted':'saved');}
  catch(e:any){
   const code=e?.error?.error;
   if(removing&&(e?.status===503||e?.status===0||code==='disconnect')){
    this.impact=null;this.acknowledged=false;
    this.error=code==='listing_archived_fleet_pending'
     ?this.prefixText('Annonce archivée. La mise à jour du catalogue bateau reste à vérifier avec le support.','Listing archived. Contact support to verify the boat catalogue.')
     :this.prefixText('Suppression non confirmée. Actualisez Mes biens avant de réessayer.','Deletion not confirmed. Refresh your listings before trying again.');
    return;
   }
   this.error=this.err(e);if(e?.status===409||code==='listing_changed_reload_required'){this.impact=null;this.acknowledged=false;}return;
  }
  finally{this.busy=false;}
  await this.refresh();
 }
 async create(){if(this.step<2){this.nextStep();return;}if(this.step===2){await this.saveWizard(true);return;}await this.finishWizard();}
 async finishWizard(){if(this.busy||this.documentBusy||!this.editing||(!this.adminScope&&!this.documentsReady))return;this.busy=true;this.error='';try{const fingerprint=this.documentsSummary?.fingerprint||'';if(!this.adminScope&&!this.documentsSummary?.approved&&(!fingerprint||fingerprint!==this.submittedDocumentFingerprint)){const scope=this.documentScope!;await firstValueFrom(this.http.post('/api/manage/assets/'+[scope.type,scope.id].map(encodeURIComponent).join('/')+'/documents/submit',{}, {headers:await this.auth.headers()}));this.submittedDocumentFingerprint=fingerprint;}if(!this.adminScope){this.wizardDirty=false;
 const guide=this.route.snapshot.queryParamMap.get('gdGuide');
 if(guide==='listing'||guide==='review'){
  await this.router.navigate(['/owner/dashboard'],{queryParams:{gdAfter:guide},replaceUrl:true});
  return;
 }
 this.step=4;}else{this.closeEditor(true);this.message=this.wx('finishedWithDocuments');this.listingSaved.emit();}}catch(e:any){this.error=this.err(e);}finally{this.busy=false;}if(this.creating&&this.step===4)await this.loadWizardStripe();else if(!this.creating)await this.refresh();}
 async saveWizard(keepOpen=false){
  if(this.gd8Working&&!this.editing)return;
  if(!this.editing&&!this.gdIdGate){this.needsOwnerIdentity=true;this.error=this.prefixText('Vérifiez votre identité avant d’enregistrer ce bien.','Verify your identity before saving this listing.');return;}

  if(this.busy)return;
  if(!this.photosLoaded){this.step=1;return;}
  if(!this.stepValid(0)){this.step=0;this.focusWizard();return;}
  if(this.form.terms.enabled&&!this.draft11y){
   this.form.depositType='percentage';
   this.form.depositPercent=this.form.terms.percent;
   this.form.properties.acceptCash=false;
  }
  if(!this.stepValid(2)){this.step=2;this.focusWizard();return;}
  if(this.editing&&!this.impact&&this.gd8wKey){
   this.busy=true;
   try{const headers=await this.auth.headers();this.impact=await firstValueFrom(this.http.get<any>(this.url(this.editing)+'/impact',{headers}));}
   catch(e:any){this.error=this.err(e);return;}finally{this.busy=false;}
  }
  if(this.editing&&(!this.impact||(this.impact.active>0&&!this.acknowledged))){this.step=2;return;}
  this.busy=true;this.error='';this.uploadProgress='';
  try{
   const headers=await this.auth.headers();
   if(!this.editing){
    const a=await firstValueFrom(this.http.post<any>('/api/owner/listings',{...sanitizedListingForm({...this.form,prefix:this.sitePrefix||this.form.prefix}),draft11y:this.draft11y,gd8tIntent:this.draft11y?false:this.gd8tAuto,gd8wRequest:(this.gd8wKey ||= crypto.randomUUID())},{headers}));
    this.sitePrefix=a.prefix;this.form.prefix=a.prefix;this.prefixInput=a.prefix;this.prefixChecked=a.prefix;this.prefixChoices=[a.prefix];this.editing=a;this.rows.unshift(a);
    
    this.impact=await firstValueFrom(this.http.get<any>(this.url(a)+'/impact',{headers}));
   }
   const a=this.editing;
   for(let i=0;i<this.photos.length;i++){
    const photo=this.photos[i];if(!photo.file||photo.path)continue;
    this.uploadProgress=this.wx('uploading')+' '+(i+1)+' / '+this.photos.length;
    const data=new FormData();data.append('file',photo.file,photo.file.name);data.append('category',a.assetType==='boat'?'boat':'gallery');data.append('subject',a.id);data.append('resourceType',a.assetType);data.append('resourceId',a.id);
    const uploaded=await uploadPhoto(this.http,data,headers);
    if(!uploaded?.path)throw Error(this.wx('photoError'));photo.path=uploaded.path;
   }
   const listing={...sanitizedListingForm(this.form),draft11y:this.draft11y,...(this.photosDirty?{photos:this.photos.map(p=>p.path)}:{})};
   const saved=await firstValueFrom(this.http.patch<any>(this.url(a),{revision:this.impact.revision,acknowledgeReservations:this.acknowledged,listing},{headers}));
   if(this.form.prefix&&saved?.prefix!==this.form.prefix)throw Error(this.prefixText('Le serveur n’a pas confirmé l’enregistrement du préfixe. Mettez aussi le backend à jour puis réessayez.','The server did not confirm saving the prefix. Update the backend too, then retry.'));
   if(saved?.prefix)a.prefix=saved.prefix;
   let reviewFailed11v=false;
   if(this.reviews11v&&this.publish11v&&this.reviews11v.type===a.assetType&&!this.adminScope){
    try{
     const path='/api/owner/listings/'+encodeURIComponent(a.assetType)+'/'+encodeURIComponent(a.id)+'/external-reviews';
     await firstValueFrom(this.http.post(path,{url:this.reviews11v.url,rightsConfirmed:true,includeComments:true},{headers}));
     this.status11v=this.prefixText('Avis externes enregistrés.','External reviews saved.');
    }catch{
     reviewFailed11v=true;
     this.status11v=this.prefixText('Bien enregistré. Réessayez l’import des avis depuis Mes biens.','Listing saved. Retry importing reviews from My listings.');
    }
    this.publish11v=false;this.reviews11v=null;
   }
   if(this.gd8Resumed){this.gd8Resumed=false;await this.gd8Remove(true);}
   // Return only after photo uploads and the final PATCH both succeeded.
   const guide10=this.route.snapshot.queryParamMap.get('gdGuide');
   const first10=!!this.gd8wKey&&!this.visibleRows.some(row=>row.id!==a.id&&!row.archived&&row.status!=='deleted');
   if(!reviewFailed11v&&!this.adminScope&&!this.gd10cLeft&&(first10||guide10==='listing'||guide10==='review')){
    this.wizardDirty=false;this.photosDirty=false;
    const returned=await this.router.navigate(['/owner/dashboard'],{
     queryParams:{gdAfter:guide10==='review'?'review':'listing'},replaceUrl:true
    }).catch(()=>false);
    if(returned||this.gd10cLeft)return;
   }
   if(keepOpen){this.photosDirty=false;this.wizardDirty=false;this.impact=null;this.documentsSummary=null;this.step=3;this.message=this.wx('draftBeforeDocuments');this.focusWizard();}else{this.closeEditor(true);this.message=this.wx('saved');if(this.adminScope)this.listingSaved.emit();}
  }catch(e:any){this.error=this.wx('saveError')+' '+this.err(e);if(e?.status===409){this.impact=null;this.acknowledged=false;}}
  finally{this.busy=false;this.uploadProgress='';}
  if(!this.creating)await this.refresh();
 }
 gd8wKey='';
 gd8wDays=false;
 get gd8wNotice():number|null{
  const h=this.form.fullRefundNoticeHours;
  return h==null?null:this.gd8wDays?h/24:h;
 }
 gd8wSet(value:number|null){
  this.form.fullRefundNoticeHours=value==null?null:value*(this.gd8wDays?24:1);
 }
 gd8wValid(){
  const n=this.gd8wNotice;
  return n!=null&&Number.isInteger(n)&&n>=0&&n<=(this.gd8wDays?30:720);
 }
 gd8tAuto=true;
 gd8tHide(a:any):boolean{
  return a.gd8tIntent!==false && (a.published===true || (a.gd8tIntent===true&&!a.gd8tHold&&a.moderation?.status==='pending'));
 }
 gd8tReason(a:any):string{
  const tr=(fr:string,en:string)=>this.prefixText(fr,en);
  if(a.gd8tIntent===false)return tr('Vous avez choisi de masquer cette annonce.','You chose to hide this listing.');
  if(a.publicationIssue==='listing_suspended')return tr('GoDirect a suspendu cette annonce ou ce site. Contactez le support.','GoDirect suspended this listing or site. Contact support.');
  if(a.enabled===false||a.status!=='active'||a.deletedAt)return tr('Bien désactivé ou archivé. Contactez GoDirect.','Listing disabled or archived. Contact GoDirect.');
  if(a.moderation?.status==='rejected')return tr('Annonce refusée. Corrigez les points indiqués puis enregistrez.','Listing declined. Make the requested changes and save.');
  if(a.publicationIssue==='owner_identity_required'&&a.published)return tr('Vérifiez votre identité dans Mon profil.','Verify your identity in My profile.');
  if(a.gd8tHold||a.publicationIssue==='owner_identity_required')return tr('Vérifiez votre identité, votre e-mail et votre téléphone, puis cliquez sur « Mettre en ligne ».','Verify your identity, email and phone, then select Publish.');
  if(a.moderation?.status==='pending')return this.gd8tHide(a)?tr('Publication programmée après validation du contenu et des justificatifs.','Publication scheduled after content and document checks.'):tr('Contenu en cours de validation. Activez la publication avec « Mettre en ligne ».','Review pending. Select Publish to enable publication.');
  if(!a.published&&a.publicationIssue==='listing_documents_required')return tr('Justificatifs à valider. Cliquez sur « Mettre en ligne » pour activer la publication dès validation.','Documents pending. Select Publish for automatic publication after approval.');
  if(!a.published)return tr('Publication non activée. Cliquez sur « Mettre en ligne ».','Publication is off. Select Publish.');
  if(a.publicationIssue==='listing_documents_required'||!a.documents?.approved)return tr('Justificatifs à valider. La mise en ligne suivra leur validation.','Waiting for document approval before publication.');
  if(a.moderation?.status!=='approved')return tr('Contenu à valider par GoDirect.','Waiting for content approval.');
  return tr('Visibilité à vérifier. Actualisez le statut ou contactez GoDirect.','Refresh the status or contact GoDirect.');
 }
 async action(a:any,kind:'publication'|'resubmit'){
  if(this.busy)return;
  this.busy=true;this.error='';
  try{
   await firstValueFrom(this.http.patch(this.url(a)+'/publication',
    {published:kind==='resubmit'||!this.gd8tHide(a)},{headers:await this.auth.headers()}));
  }catch(e:any){this.error=this.err(e);return;}
  finally{this.busy=false;}
  await this.refresh();
  if(!this.adminScope&&!this.error&&this.route.snapshot.queryParamMap.get('gdGuide')==='review')
   void this.router.navigate(['/owner/dashboard'],{queryParams:{gdAfter:'review'},replaceUrl:true});
 }
 err(e:any){const code=e?.error?.error;
 if(code==='listing_create_busy')return this.prefixText('Enregistrement en cours. Gardez cette fenêtre ouverte et réessayez dans quelques instants.','Save in progress. Keep this window open and retry shortly.');
 if(!this.editing&&(code==='listing_save_uncertain'||code==='disconnect'||e?.status===0))return this.prefixText('Gardez cet assistant ouvert. Réessayez ici pour retrouver le même brouillon.','Keep this wizard open. Retry here to recover the same draft.');
 if(code==='listing_save_uncertain')return this.prefixText('Connexion interrompue. Actualisez avant de réessayer.','Connection lost. Refresh before retrying.');
 if(code==='listing_changed_reload_required')return this.prefixText('Annonce modifiée. Actualisez avant de réessayer.','Listing changed. Refresh before retrying.');if(code==='owner_creation_identity_required'){this.gdIdGate=false;this.needsOwnerIdentity=true;return this.prefixText('Vérifiez votre identité avant d’enregistrer ce bien. Actualisez les vérifications.','Verify your identity before saving this listing. Refresh the verification status.');}if(code==='owner_identity_required'){this.needsOwnerIdentity=true;return this.prefixText('Vérifiez votre nom, votre e-mail et votre téléphone avant de demander la publication.','Verify your name, email and phone before requesting publication.');}if(code==='asset_prefix_unavailable'){if(!this.editing?.prefix){this.form.prefix='';this.step=0;this.prefixChanged(this.prefixInput);}return this.prefixText('Ce préfixe vient d’être pris. Choisissez une autre proposition.','This prefix is no longer available. Choose another suggestion.');}if(code==='asset_prefix_immutable')return this.prefixText('L’adresse de cette annonce est déjà définie. Actualisez la page.','This listing address is already set. Refresh the page.');if(code==='invalid_asset_prefix')return this.prefixText('Choisissez un préfixe disponible contenant au moins six lettres.','Choose an available prefix containing at least six letters.');if(code==='test_onboarding_requires_test_billing')return this.onb('billingError');if(code==='listing_changed_reload_required')return this.lx('changed');if(code==='listing_archived')return this.lx('notEditable');if(code==='asset_type_immutable')return this.lx('typeImmutable');if(code==='reservations_acknowledgement_required')return this.lx('acknowledge');return ({authentication_required:'Connectez-vous pour gérer vos annonces.',subscription_exists_use_manage:'Un abonnement existe déjà. Utilisez « Factures et paiement ».',subscription_confirmation_pending:'Paiement en cours de confirmation : actualisez dans quelques instants.',checkout_in_progress:'Une ouverture Stripe est déjà en cours. Réessayez dans quelques instants.',billing_return_url_required:'Le serveur doit configurer BILLING_RETURN_URL.',billing_mode_mismatch:'Le mode Stripe facturation a changé. Contactez l’administrateur.'} as Record<string,string>)[code]||(e?.error?.issues?.some((i:any)=>i.path?.[0]==='location')?'Indiquez la ville et le pays pour ce bien.':null)||e?.error?.message||code||e?.message||'Opération impossible.';}
}

// GoDirect Focus 6c active categories
