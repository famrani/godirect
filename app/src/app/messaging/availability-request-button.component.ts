import {Component,Input} from '@angular/core';
import {Router} from '@angular/router';
import {ReservationAuthService} from '../services/reservation-auth.service';
import {LanguageService} from '../services/language.service';

@Component({
 selector:'app-availability-request-button',
 standalone:true,
 template:`<button type="button" (click)="requestAvailability()">{{language.currentLanguage==='fr'?'Demande de disponibilité':'Request availability'}}</button>`,
 styles:[`:host{display:block;margin-top:.65rem}button{width:100%;padding:.65rem;border:1px solid #14556a;border-radius:8px;color:#14556a;background:white;font:inherit;cursor:pointer}`]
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
