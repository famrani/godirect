import {Component,Input,OnInit} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';
import {ReservationAuthService} from '../services/reservation-auth.service';
@Component({standalone:true,imports:[CommonModule,FormsModule,RouterLink],template:`
<div class="site-settings" [class.embedded]="prefixOnly"><h1 *ngIf="!prefixOnly">Paramètres de mon site</h1>
<p *ngIf="loading" role="status">Chargement des réglages…</p>
<p *ngIf="loadError" role="alert">Impossible de charger les réglages. <button type="button" (click)="ngOnInit()">Réessayer</button></p>
<ng-container *ngIf="!loading && !loadError"><p>GoDirect vérifie vos modifications avant publication. La version actuelle reste en ligne pendant la vérification.</p>
<section *ngIf="!prefixOnly" style="background:#eff6f2;padding:1rem;border-radius:.75rem" aria-live="polite">
 <h2>Modération du site</h2>
 <p *ngFor="let item of gdSiteChecks"><strong>{{item.name}}</strong> · {{gdStatus(item.key)||'Aucune demande enregistrée'}}</p>
 <a class="preview-button" routerLink="/owner/listings">Consulter la modération des biens</a>
</section>
<p *ngIf="!canEditPrefix && !siteUrl">Créez votre première annonce pour obtenir l’adresse de votre vitrine.</p>
<nav *ngIf="!prefixOnly && siteUrl" aria-label="Pages publiques">
  <a class="preview-button" [href]="siteUrl+'/?preview=renter'" target="_blank" rel="noopener">Voir mon accueil public <span aria-hidden="true">↗</span></a>
  <a class="preview-button" [href]="siteUrl+'/contact'" target="_blank" rel="noopener">Voir ma page Contact <span aria-hidden="true">↗</span></a>
</nav>
<form *ngIf="canEditPrefix || siteUrl" #prefixForm="ngForm" (ngSubmit)="savePrefix()">
  <h2>Adresse de mon site</h2><p role="status">{{gdStatus('prefix')}}</p>
  <p *ngIf="siteUrl" class="current-address">{{savedPrefix}}.godirect.fr</p>
  <label for="site-prefix">Préfixe</label>
  <div class="address-input">
    <input id="site-prefix" name="prefix" [(ngModel)]="prefix" required maxlength="63"
      autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="prefix-help">
    <span>.godirect.fr</span>
  </div>
  <p id="prefix-help">Utilisez au moins six lettres. Les chiffres et les tirets sont autorisés. En test, le préfixe doit contenir « test- » ou « -test ».</p>
  <button type="submit" [disabled]="!canEditPrefix || !!saving || prefixForm.invalid || cleanedPrefix===savedPrefix">Soumettre l’adresse</button>
  <p *ngIf="success.prefix" role="status">{{success.prefix}}</p>
  <p *ngIf="error.prefix" role="alert">{{error.prefix}}</p>
</form>
<form *ngIf="!prefixOnly" (ngSubmit)="save('home')"><h2>Page d’accueil</h2><p role="status">{{gdStatus('home')}}</p><label>Titre<input name="title" maxlength="100" [(ngModel)]="home.title"></label><label>Présentation<textarea name="intro" rows="5" maxlength="2500" [(ngModel)]="home.intro"></textarea></label>
<label>Photo de couverture du site
<input type="file" accept="image/jpeg,image/png,image/webp" [disabled]="!!saving || preparingCover" (change)="chooseCover($event)"></label>
<small>Choisissez une photo horizontale pour l’ensemble du site. Sans couverture, la photo du bien apparaît uniquement si une seule annonce est publiée.</small>
<p role="status" *ngIf="preparingCover">Préparation de la photo…</p>
<div *ngIf="home.coverImage">
<img [src]="home.coverImage" alt="Aperçu de la couverture" style="display:block;width:100%;max-height:18rem;object-fit:cover;border-radius:12px">
</div>
<div class="home-actions" aria-label="Actions de la page d’accueil" role="group">
  <button type="submit" [disabled]="!!saving || preparingCover">Soumettre l’accueil</button>
  <button *ngIf="home.coverImage" class="remove-cover" type="button" [disabled]="!!saving || preparingCover" (click)="home.coverImage=''; success.home=''; error.home=''">Retirer la couverture</button>
</div>
<p role="status">{{success.home}}</p><p *ngIf="error.home" role="alert">{{error.home}}</p></form>
<form *ngIf="!prefixOnly" (ngSubmit)="save('contact')"><h2>Coordonnées publiques</h2><p role="status">{{gdStatus('contact')}}</p><p>Ces informations seront visibles sur la page Contact de votre vitrine.</p><label>Email<input name="email" type="email" email maxlength="254" [(ngModel)]="contact.email"></label><label>Téléphone<input name="phone" type="tel" maxlength="40" [(ngModel)]="contact.phone"></label><label>Adresse<input name="address" maxlength="300" [(ngModel)]="contact.address"></label><button [disabled]="!!saving">Soumettre les coordonnées</button><p role="status">{{success.contact}}</p><p *ngIf="error.contact" role="alert">{{error.contact}}</p></form>
<footer *ngIf="!prefixOnly && !saving && !preparingCover">
  <a *ngIf="siteUrl; else noSite" class="preview-button" [href]="siteUrl+'/?preview=renter'">Terminer et revenir à mon site</a>
  <ng-template #noSite><a class="preview-button" routerLink="/owner/listings">Retour à mes biens</a></ng-template>
</footer>
</ng-container></div>`,styles:[`.site-settings{max-width:48rem;margin:auto;padding:1.2rem;color:#173d37}nav{display:flex;gap:1rem;flex-wrap:wrap}form{padding:1rem;margin:1rem 0;background:white;border:1px solid #d0dfd8;border-radius:12px}label{display:grid;gap:.35rem;margin:.7rem 0}input,textarea{padding:.6rem;border:1px solid #acbdb6;border-radius:6px;min-width:0}button{background:#175348;color:white;border:0;border-radius:8px;padding:.65rem}p[role=alert]{color:#9c2519}
.site-settings.embedded{max-width:none;padding:0}
.home-actions{display:flex;flex-wrap:wrap;align-items:center;gap:.75rem;margin-top:1rem}
.home-actions .remove-cover{background:white;color:#175348;border:1px solid #a9c5b9}
.home-actions .remove-cover:hover:not(:disabled){background:#eff6f2}
.preview-button{display:inline-flex;align-items:center;gap:.45rem;padding:.65rem .85rem;border:1px solid #a9c5b9;border-radius:8px;background:#eff6f2;color:#173d37;font-weight:600;text-decoration:none}
.preview-button:hover{background:#e2f0e9}
.preview-button:focus-visible,button:focus-visible{outline:2px solid #175348;outline-offset:3px}
.address-input{display:flex;align-items:center;gap:.5rem}.address-input input{flex:1}
.current-address{font-weight:600;overflow-wrap:anywhere}button:disabled{opacity:.55}
`]})
export class OwnerSiteSettingsComponent implements OnInit{
 gdModeration:any={};
 readonly gdSiteChecks=[{key:'home',name:'Accueil et couverture'},{key:'contact',name:'Coordonnées'},{key:'prefix',name:'Adresse du site'}];
 gdStatus(part:string){
  const r=this.gdModeration[part];
  return r?.status==='pending'?'En attente de validation par GoDirect.':r?.status==='rejected'?'Modification refusée · '+r.reason:r?.status==='approved'?'Dernière demande approuvée.':'';
 }
 @Input() prefixOnly=false;
 private readonly url='/api/owner/site-settings';
 prefix='';savedPrefix='';canEditPrefix=false;
 get cleanedPrefix(){return this.prefix.trim().toLowerCase();}
 get siteUrl(){return this.savedPrefix?'https://'+this.savedPrefix+'.godirect.fr':'';}
 home={title:'',intro:'',coverImage:''};
 preparingCover=false;
 async chooseCover(event:Event){
   const input=event.target as HTMLInputElement;
   const file=input.files?.[0];
   input.value='';
   if(!file || this.preparingCover || this.saving)return;
   this.success.home='';this.error.home='';
   if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024){
     this.error.home='Choisissez un fichier JPEG, PNG ou WebP de 12 Mo maximum.';return;
   }
   this.preparingCover=true;
   const url=URL.createObjectURL(file);
   try{
     const image=new Image();image.src=url;await image.decode();
     const canvas=document.createElement('canvas');
     for(const edge of [1600,1280,960,640]){
       const scale=Math.min(1,edge/Math.max(image.naturalWidth,image.naturalHeight));
       canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
       canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
       const ctx=canvas.getContext('2d');if(!ctx)throw Error();
       ctx.drawImage(image,0,0,canvas.width,canvas.height);
       const data=canvas.toDataURL('image/jpeg',0.8);
       if(data.startsWith('data:image/jpeg;base64,') && data.length<=450000){this.home.coverImage=data;return;}
     }
     throw Error();
   }catch{this.error.home='Impossible de préparer cette photo. Essayez une autre image.';}
   finally{URL.revokeObjectURL(url);this.preparingCover=false;}
 }
 contact={email:'',phone:'',address:''};loading=true;loadError=false;saving='';success={home:'',contact:'',prefix:''};error={home:'',contact:'',prefix:''};
 constructor(private http:HttpClient,private auth:ReservationAuthService){}
 async ngOnInit(){this.loading=true;this.loadError=false;try{const s=await firstValueFrom(this.http.get<any>(this.url,{headers:await this.auth.headers()}));this.savedPrefix=/^[a-z0-9-]+$/.test(s.prefix||'')?s.prefix:'';this.gdModeration=s.moderation||{};this.prefix=this.gdModeration.prefix?.proposed||this.savedPrefix;this.canEditPrefix=s.canEditPrefix===true;this.home={...this.home,...s.home};this.contact={...this.contact,...s.contact};}catch{this.loadError=true;}finally{this.loading=false;}}
 async savePrefix(){
  if(this.saving||!this.canEditPrefix||!this.cleanedPrefix||this.cleanedPrefix===this.savedPrefix)return;
  this.saving='prefix'; this.success.prefix=''; this.error.prefix='';
  try{
   const result=await firstValueFrom(this.http.put<{prefix:string}>(this.url,{prefix:this.cleanedPrefix},{headers:await this.auth.headers()}));
   this.savedPrefix=result.prefix;this.gdModeration.prefix={status:'pending'};
  }catch(e:any){
   const code=e?.error?.error;
   this.error.prefix=code==='asset_prefix_unavailable'?'Cette adresse est déjà réservée. Choisissez un autre préfixe.':
    code==='site_prefix_environment_mismatch'?'Choisissez un préfixe correspondant à cet environnement. Les adresses de test contiennent « test- » ou « -test ».':
    code==='invalid_asset_prefix'?'Choisissez un préfixe valide avec au moins six lettres.':
    code==='site_prefix_requires_asset'?'Créez un bien avant de modifier votre adresse.':'Impossible d’enregistrer l’adresse. Réessayez.';
  }finally{this.saving='';}
 }
 async save(section:'home'|'contact'){if(this.saving || (section==='home' && this.preparingCover))return;this.saving=section;this.success[section]='';this.error[section]='';try{const body=section==='home'?{home:{...this.home}}:{...this.contact};await firstValueFrom(this.http.put(this.url,body,{headers:await this.auth.headers()}));this.gdModeration[section]={status:'pending'};}catch{this.error[section]='Enregistrement impossible. Vérifiez les champs puis réessayez.';}finally{this.saving='';}}
}
