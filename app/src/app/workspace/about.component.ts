import { Component } from '@angular/core';
import { RouterModule } from '@angular/router';
import { ReleaseFooterComponent } from '../layout/release-footer/release-footer.component';
import { LanguageService } from '../services/language.service';

@Component({
  standalone: true,
  imports: [ReleaseFooterComponent, RouterModule],
  template: `
    <main class="about">
      <header>
        <h1>{{copy('À propos de GoDirect', 'About GoDirect')}}</h1>
        <p>{{copy('GoDirect, édité par All Digital Network, aide les propriétaires à recevoir et gérer des réservations depuis leur propre vitrine.', 'GoDirect, by All Digital Network, helps owners receive and manage bookings through their own storefront.')}}</p>
      </header>
      <section>
        <h2>{{copy('Une adresse à partager', 'One address to share')}}</h2>
        <p>{{copy('Un ancien client vous recontacte ou quelqu’un recommande votre bien ? Partagez votre adresse GoDirect pour présenter vos biens, échanger et convenir d’une réservation.', 'A past customer gets back in touch or someone recommends your rental? Share your GoDirect address so they can browse your listings, contact you and arrange a booking.')}}</p>
      </section>
      <section>
        <h2>{{copy('Une relation directe avec le propriétaire', 'A direct relationship with the owner')}}</h2>
        <p>{{copy('Le propriétaire choisit ses tarifs et ses disponibilités et reste l’interlocuteur du locataire. GoDirect réunit la vitrine, la messagerie et le suivi de la réservation.', 'Owners set their prices and availability and remain the renter’s point of contact. GoDirect brings the storefront, messaging and booking details together.')}}</p>
        <nav><a routerLink="/faq">{{copy('Questions fréquentes', 'Frequently asked questions')}}</a><a routerLink="/contact">{{copy('Nous contacter', 'Contact us')}}</a></nav>
      </section>
      <app-release-footer></app-release-footer>
    </main>
  `,
  styles: [`
    :host{display:block;background:#f8f6f1;color:#173b36}
    .about{max-width:54rem;margin:auto;padding:clamp(18px,5vw,56px) 20px}
    header{background:#e7efe2;border-radius:20px;padding:clamp(16px,4vw,34px)}
    h1{font-size:clamp(2rem,5vw,3.25rem);margin:0}p{line-height:1.65;max-width:68ch}
    section{margin:2rem 0}nav{display:flex;flex-wrap:wrap;gap:12px 24px}
    a{color:#14546c;text-underline-offset:.2em}
    app-release-footer{border:1px solid #d2dcd4;border-radius:12px;overflow:hidden}
  `],
})
export class AboutComponent {
  constructor(public language: LanguageService) {}

  copy(fr: string, en: string): string {
    return this.language.currentLanguage === 'fr' ? fr : en;
  }
}
