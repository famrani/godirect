import {Component,Input,OnInit} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';
import {ReservationAuthService} from '../services/reservation-auth.service';
@Component({standalone:true,imports:[CommonModule,FormsModule],template:`
<div class="site-settings" [class.embedded]="prefixOnly"><h1 *ngIf="!prefixOnly">Paramètres de mon site</h1>
<p *ngIf="loading" role="status">Chargement des réglages…</p>
<p *ngIf="loadError" role="alert">Impossible de charger les réglages. <button type="button" (click)="ngOnInit()">Réessayer</button></p>
<ng-container *ngIf="!loading && !loadError">
<p *ngIf="!canEditPrefix && !siteUrl">Créez votre première annonce pour obtenir l’adresse de votre vitrine.</p>
<nav *ngIf="!prefixOnly && siteUrl" aria-label="Pages publiques">
  <a class="preview-button" [href]="siteUrl+'/?preview=renter'" target="_blank" rel="noopener">Voir mon accueil public <span aria-hidden="true">↗</span></a>
  <a class="preview-button" [href]="siteUrl+'/contact'" target="_blank" rel="noopener">Voir ma page Contact <span aria-hidden="true">↗</span></a>
</nav>
<form *ngIf="canEditPrefix || siteUrl" #prefixForm="ngForm" (ngSubmit)="savePrefix()">
  <h2>Adresse de mon site</h2>
  <p *ngIf="siteUrl" class="current-address">{{savedPrefix}}.godirect.fr</p>
  <label for="site-prefix">Préfixe</label>
  <div class="address-input">
    <input id="site-prefix" name="prefix" [(ngModel)]="prefix" required maxlength="63"
      autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="prefix-help">
    <span>.godirect.fr</span>
  </div>
  <p id="prefix-help">Utilisez au moins six lettres. Les chiffres et les tirets sont autorisés. En test, le préfixe doit contenir « test- » ou « -test ».</p>
  <button type="submit" [disabled]="!canEditPrefix || !!saving || prefixForm.invalid || cleanedPrefix===savedPrefix">Enregistrer l’adresse</button>
  <p *ngIf="success.prefix" role="status">{{success.prefix}}</p>
  <p *ngIf="error.prefix" role="alert">{{error.prefix}}</p>
</form>
<form *ngIf="!prefixOnly" (ngSubmit)="save('home')"><h2>Page d’accueil</h2><label>Titre<input name="title" maxlength="100" [(ngModel)]="home.title"></label><label>Présentation<textarea name="intro" rows="5" maxlength="2500" [(ngModel)]="home.intro"></textarea></label><button [disabled]="!!saving">Enregistrer l’accueil</button><p role="status">{{success.home}}</p><p *ngIf="error.home" role="alert">{{error.home}}</p></form>
<form *ngIf="!prefixOnly" (ngSubmit)="save('contact')"><h2>Coordonnées publiques</h2><p>Ces informations seront visibles sur la page Contact de votre vitrine.</p><label>Email<input name="email" type="email" email maxlength="254" [(ngModel)]="contact.email"></label><label>Téléphone<input name="phone" type="tel" maxlength="40" [(ngModel)]="contact.phone"></label><label>Adresse<input name="address" maxlength="300" [(ngModel)]="contact.address"></label><button [disabled]="!!saving">Enregistrer les coordonnées</button><p role="status">{{success.contact}}</p><p *ngIf="error.contact" role="alert">{{error.contact}}</p></form>
</ng-container></div>`,styles:[`.site-settings{max-width:48rem;margin:auto;padding:1.2rem;color:#173d37}nav{display:flex;gap:1rem;flex-wrap:wrap}form{padding:1rem;margin:1rem 0;background:white;border:1px solid #d0dfd8;border-radius:12px}label{display:grid;gap:.35rem;margin:.7rem 0}input,textarea{padding:.6rem;border:1px solid #acbdb6;border-radius:6px;min-width:0}button{background:#175348;color:white;border:0;border-radius:8px;padding:.65rem}p[role=alert]{color:#9c2519}
.site-settings.embedded{max-width:none;padding:0}
.preview-button{display:inline-flex;align-items:center;gap:.45rem;padding:.65rem .85rem;border:1px solid #a9c5b9;border-radius:8px;background:#eff6f2;color:#173d37;font-weight:600;text-decoration:none}
.preview-button:hover{background:#e2f0e9}
.preview-button:focus-visible,button:focus-visible{outline:2px solid #175348;outline-offset:3px}
.address-input{display:flex;align-items:center;gap:.5rem}.address-input input{flex:1}
.current-address{font-weight:600;overflow-wrap:anywhere}button:disabled{opacity:.55}
`]})
export class OwnerSiteSettingsComponent implements OnInit{
 @Input() prefixOnly=false;
 private readonly url='/api/owner/site-settings';
 prefix='';savedPrefix='';canEditPrefix=false;
 get cleanedPrefix(){return this.prefix.trim().toLowerCase();}
 get siteUrl(){return this.savedPrefix?'https://'+this.savedPrefix+'.godirect.fr':'';}
 home={title:'',intro:''};contact={email:'',phone:'',address:''};loading=true;loadError=false;saving='';success={home:'',contact:'',prefix:''};error={home:'',contact:'',prefix:''};
 constructor(private http:HttpClient,private auth:ReservationAuthService){}
 async ngOnInit(){this.loading=true;this.loadError=false;try{const s=await firstValueFrom(this.http.get<any>(this.url,{headers:await this.auth.headers()}));this.savedPrefix=/^[a-z0-9-]+$/.test(s.prefix||'')?s.prefix:'';this.prefix=this.savedPrefix;this.canEditPrefix=s.canEditPrefix===true;this.home={...this.home,...s.home};this.contact={...this.contact,...s.contact};}catch{this.loadError=true;}finally{this.loading=false;}}
 async savePrefix(){
  if(this.saving||!this.canEditPrefix||!this.cleanedPrefix||this.cleanedPrefix===this.savedPrefix)return;
  this.saving='prefix'; this.success.prefix=''; this.error.prefix='';
  try{
   const result=await firstValueFrom(this.http.put<{prefix:string}>(this.url,{prefix:this.cleanedPrefix},{headers:await this.auth.headers()}));
   this.prefix=this.savedPrefix=result.prefix;
   this.success.prefix='Adresse du site enregistrée.';
  }catch(e:any){
   const code=e?.error?.error;
   this.error.prefix=code==='asset_prefix_unavailable'?'Cette adresse est déjà réservée. Choisissez un autre préfixe.':
    code==='site_prefix_environment_mismatch'?'Choisissez un préfixe correspondant à cet environnement. Les adresses de test contiennent « test- » ou « -test ».':
    code==='invalid_asset_prefix'?'Choisissez un préfixe valide avec au moins six lettres.':
    code==='site_prefix_requires_asset'?'Créez un bien avant de modifier votre adresse.':'Impossible d’enregistrer l’adresse. Réessayez.';
  }finally{this.saving='';}
 }
 async save(section:'home'|'contact'){if(this.saving)return;this.saving=section;this.success[section]='';this.error[section]='';try{const body=section==='home'?{home:{...this.home}}:{...this.contact};await firstValueFrom(this.http.put(this.url,body,{headers:await this.auth.headers()}));this.success[section]=section==='home'?'Page d’accueil enregistrée.':'Coordonnées publiques enregistrées.';}catch{this.error[section]='Enregistrement impossible. Vérifiez les champs puis réessayez.';}finally{this.saving='';}}
}
