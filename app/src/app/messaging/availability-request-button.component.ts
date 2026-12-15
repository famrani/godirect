import {Component,Input} from '@angular/core';
import {Router} from '@angular/router';
import {ReservationAuthService} from '../services/reservation-auth.service';
import {LanguageService} from '../services/language.service';

@Component({
 selector:'app-availability-request-button',
 standalone:true,
 template:`<button type="button" (click)="requestAvailability()">{{language.currentLanguage==='fr'?'Demande de disponibilité':'Request availability'}}</button>`,
 styles:[`
 :host(.gd-property-cta){margin:0;display:grid;min-width:0}
 :host(.gd-property-cta) button{box-sizing:border-box;width:100%;height:100%;min-height:48px;display:flex;align-items:center;justify-content:center;margin:0;padding:12px 14px;border:1px solid #96b5aa;border-radius:11px;background:#f1f7f4;color:#16493d;font:inherit;text-align:center;white-space:normal;overflow-wrap:anywhere}
 :host(.gd-property-cta) button:hover{background:#e2efe9}
 :host(.gd-property-cta) button:focus-visible{outline:3px solid #598e79;outline-offset:3px}
 :host{display:block;margin-top:.65rem}button{width:100%;padding:.65rem;border:1px solid #14556a;border-radius:8px;color:#14556a;background:white;font:inherit;cursor:pointer}`]
})
export class AvailabilityRequestButtonComponent {
 @Input() assetType='';
 @Input() assetId='';
 constructor(private auth:ReservationAuthService,private router:Router,public language:LanguageService){}
 async requestAvailability(){
  const target=this.router.createUrlTree(['/messages'],{queryParams:{contactType:this.assetType,contactAsset:this.assetId,availability:'1'}});
  try{await this.auth.user();}catch{
   await this.router.navigate(['/account/login'],{queryParams:{role:'customer',returnUrl:this.router.serializeUrl(target)}});return;
  }
  await this.router.navigateByUrl(target);
 }
}
