import {Component} from '@angular/core';
import {ReleaseFooterComponent} from '../layout/release-footer/release-footer.component';
import {LanguageService} from '../services/language.service';

@Component({
 standalone:true,
 imports:[ReleaseFooterComponent],
 template:`<main class="about"><h1>{{language.currentLanguage==='fr'?'À propos':'About'}}</h1>
 <app-release-footer></app-release-footer></main>`,
 styles:[`:host{display:block;background:#f8f6f1;color:#173b36}.about{max-width:44rem;margin:auto;padding:18px 14px 30px}.about h1{font-size:1.35rem;margin:0 0 14px}.about app-release-footer{border:1px solid #d2dcd4;border-radius:12px;overflow:hidden}`]
})
export class AboutComponent{
 constructor(public language:LanguageService){}
}
