import { Component, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { Subscription } from 'rxjs';
import { LegalService } from '../services/legal.service';
import { LanguageService } from '../services/language.service';
import { SiteTextPipe } from '../home/site-text.pipe';
import { PlatformLayoutComponent } from '../layout/platform-layout/platform-layout.component';

const topics = [
  {
    id: 'owners',
    title: ['Votre site et vos annonces', 'Your site and listings'],
    items: [
      {
        question: ['Comment mes clients trouvent-ils mon site ?', 'How do customers find my site?'],
        answer: ['Partagez votre adresse GoDirect avec vos anciens clients, vos contacts et vos partenaires. Vous pouvez aussi l’ajouter à vos réseaux sociaux, à votre signature ou à votre site existant.', 'Share your GoDirect address with past customers, your contacts and local partners. You can also add it to your social profiles, email signature or existing website.'],
      },
      {
        question: ['Comment mettre mon premier bien en ligne ?', 'How do I publish my first rental?'],
        answer: ['Créez un compte propriétaire, vérifiez votre identité, choisissez votre adresse GoDirect, puis ajoutez vos photos, vos tarifs et vos disponibilités. Connectez Stripe pour recevoir vos versements et soumettez les justificatifs demandés pour la publication.', 'Create an owner account, verify your identity, choose your GoDirect address, and add your photos, rates and availability. Connect Stripe to receive transfers and submit the documents required for publication.'],
      },
    ],
  },
  {
    id: 'booking',
    title: ['Demandes et réservations', 'Enquiries and bookings'],
    items: [
      {
        question: ['Quand une demande devient-elle une réservation ?', 'When does an enquiry become a booking?'],
        answer: ['Une demande de disponibilité ouvre un échange avec le propriétaire. Il peut envoyer une offre avec les dates, le prix et la caution éventuelle. La réservation est confirmée une fois les étapes requises terminées, dont le paiement et, le cas échéant, l’enregistrement de la carte pour la caution.', 'An availability enquiry starts a conversation with the owner. They can send an offer with dates, a price and any security deposit. The booking is confirmed once the required steps are complete, including payment and card registration where applicable.'],
      },
      {
        question: ['Où retrouver ma réservation ?', 'Where can I find my booking?'],
        answer: ['Retrouvez votre offre dans Messages et votre réservation dans Réservations après avoir accepté l’offre. Le détail indique les dates, le paiement et les éventuelles étapes restantes.', 'Find your offer in Messages, and your booking in Reservations after accepting the offer. The booking details show dates, payment status and any remaining steps.'],
      },
    ],
  },
  {
    id: 'cancellations',
    title: ['Annulation et remboursement', 'Cancellation and refunds'],
    items: [
      {
        question: ['Locataire, combien me sera remboursé si j’annule ?', 'Renter: how much will I get back if I cancel?'],
        answer: [
          'Si votre offre indique le barème sur 10 jours, le remboursement est de 100 % à partir de 10 jours, puis de 90 % à J−9, 80 % à J−8 et ainsi de suite jusqu’à 10 % à J−1. À moins de 24 heures, le barème ne prévoit aucun remboursement. Les jours sont des tranches complètes de 24 heures calculées entre la demande et l’heure de début. Le pourcentage s’applique au total encaissé pour la réservation, frais GoDirect inclus. La caution est traitée séparément. Consultez les conditions de votre offre pour connaître le barème applicable à votre réservation.',
          'If your offer specifies the 10-day schedule, the refund is 100% at least 10 days before the start, then 90% at 9 days, 80% at 8 days and so on down to 10% at 1 day. Less than 24 hours before the start, the schedule provides no refund. Days are complete 24-hour periods between your request and the scheduled start time. The percentage applies to the booking amount paid, including the GoDirect fee. The security deposit is handled separately. Check your offer for the terms applicable to your booking.'
        ],
      },
      {
        question: ['Locataire, comment demander l’annulation ?', 'Renter: how do I request cancellation?'],
        answer: ['Ouvrez le détail dans Réservations et choisissez Demander l’annulation et le remboursement. Vérifiez le pourcentage affiché avant d’envoyer la demande. Le délai est enregistré au moment de votre demande. Après validation, retrouvez la confirmation dans le fil de la réservation.', 'Open the booking details and choose Request cancellation and refund. Check the displayed percentage before submitting. The notice period is recorded when you submit your request. After approval, see the confirmation in the booking conversation.'],
      },
      {
        question: ['Propriétaire, que se passe-t-il si j’annule ?', 'Owner: what happens if I cancel?'],
        answer: ['Annulez depuis le détail de la réservation avant la remise du bien. Le locataire récupère exactement le montant encaissé pour sa réservation, frais GoDirect inclus. Pour une offre soumise au barème sur 10 jours, dès lors que le paiement a été encaissé, vous devez à GoDirect les frais Stripe réels du paiement initial et la totalité des frais de réservation GoDirect, quel que soit le délai. Le règlement de ces frais est traité séparément du remboursement du locataire.', 'Cancel from the booking details before handover. The renter receives exactly what was collected for the booking, including the GoDirect fee. For a paid offer governed by the 10-day schedule, you owe GoDirect the actual Stripe processing fees on the original payment and the full GoDirect booking fee, regardless of notice. Settlement of these fees is handled separately from the renter’s refund.'],
      },
    ],
  },
  {
    id: 'payment',
    title: ['Frais, caution et versements', 'Fees, security deposits and transfers'],
    items: [
      {
        question: ['Quels frais sont facturés ?', 'What fees are charged?'],
        answer: ['GoDirect fonctionne sans abonnement. Pour une offre payée en ligne, les frais de réservation de 5 % sont ajoutés au prix de la location. Le versement net au propriétaire est calculé sur 95 % du total encaissé, après déduction des frais de traitement Stripe réels.', 'GoDirect has no subscription. For an offer paid online, the 5% booking fee is added to the rental price. The net owner transfer is 95% of the total collected, less the actual Stripe processing fee.'],
      },
      {
        question: ['Qui reçoit mon paiement avant la remise du bien ?', 'Who receives my payment before handover?'],
        answer: ['Pour une offre payée en ligne, votre paiement est encaissé sur le compte Stripe de GoDirect (All Digital Network). Communiquez votre code au propriétaire quand vous prenez possession du bien. Si la remise ne se fait pas comme prévu, gardez votre code et signalez le problème depuis la réservation ou contactez GoDirect.', 'For an offer paid online, your payment is collected on the Stripe account of GoDirect (All Digital Network). Give the owner your code when you take possession. If handover does not go ahead as agreed, keep your code and report the issue from your booking or contact GoDirect.'],
      },
      {
        question: ['Comment fonctionne la caution ?', 'How does the security deposit work?'],
        answer: ['L’offre indique le montant de la caution éventuelle. Si une carte est requise, son enregistrement ne débite ni ne bloque ce montant. Consultez les conditions applicables pour la suite.', 'The offer shows any required security deposit. If a card is required, registering it neither charges nor places a hold for that amount. See the applicable terms for what happens next.'],
      },
      {
        question: ['Que se passe-t-il si le propriétaire constate des dommages ?', 'What happens if the owner finds damage?'],
        answer: [
          'Pour une réservation dont la caution est gérée par GoDirect, le propriétaire peut échanger avec le locataire dans la messagerie et doit transmettre à GoDirect sa demande, le montant et les justificatifs dans les 24 heures suivant la restitution enregistrée du bien. Le locataire a ensuite 24 heures pour répondre à compter de la publication de la demande dans la conversation et de sa notification. GoDirect examine les éléments, même sans réponse du locataire, puis décide si un débit est justifié, dans la limite de la caution restante.',
          'For bookings with a security deposit managed by GoDirect, the owner can discuss the damage with the renter in the booking conversation and must submit the claim, amount and supporting evidence to GoDirect within 24 hours of the recorded return. The renter then has 24 hours to respond from the time GoDirect posts the claim in the conversation and notifies them. GoDirect reviews the evidence even if the renter does not respond, then decides whether a charge is justified, up to the remaining deposit limit.',
        ],
      },
      {
        question: ['Quand la caution est-elle clôturée ?', 'When is the security deposit closed?'],
        answer: [
          'Si aucune demande n’est déposée, la caution est clôturée à la fin du délai de 24 heures après la restitution. Si une demande est déposée, GoDirect clôture la caution lorsque le dossier est résolu, avec ou sans débit. La décision et la clôture sont indiquées dans la conversation de réservation. Une fois la caution clôturée, GoDirect ne peut plus débiter la carte au titre de cette caution.',
          'If no claim is submitted, the security deposit closes at the end of the 24-hour window after return. If a claim is submitted, GoDirect closes the deposit once the case is resolved, with or without a charge. The decision and closure appear in the booking conversation. Once the deposit closes, GoDirect can no longer charge the card under that deposit.',
        ],
      },
      {
        question: ['Quand le propriétaire reçoit-il son versement ?', 'When does the owner receive their transfer?'],
        answer: ['Pour une offre payée en ligne, le locataire communique son code au moment de la remise du bien. Une fois la remise confirmée, le transfert vers le compte Stripe Connect peut partir à partir de 24 heures, sous réserve qu’aucun incident ne bloque le versement. Le virement bancaire suit ensuite le calendrier Stripe du propriétaire.', 'For an offer paid online, the renter shares their code at handover. Once handover is confirmed, the transfer to the owner’s Stripe Connect account can be initiated after 24 hours, provided no issue blocks it. The bank payout then follows the owner’s Stripe schedule.'],
      },
    ],
  },
];

@Component({
  standalone: true,
  imports: [CommonModule, RouterModule, PlatformLayoutComponent, SiteTextPipe],
  template: `
    <app-platform-layout><main class="faq" [attr.lang]="language.currentLanguage">
      <header>
        <h1>{{pick(['Questions fréquentes', 'Frequently asked questions'])}}</h1>
        <p>{{pick(['Créer votre vitrine, réserver un bien et comprendre les paiements.', 'Set up your storefront, book a rental and understand payments.'])}}</p>
      </header>
      <nav [attr.aria-label]="pick(['Thèmes', 'Topics'])">
        <a *ngFor="let topic of topics" [attr.href]="'/faq#'+topic.id">{{pick(topic.title)}}</a>
      </nav>
      <section *ngFor="let topic of topics" [id]="topic.id">
        <h2>{{pick(topic.title)}}</h2>
        <details *ngFor="let item of topic.items">
          <summary>{{pick(item.question)}}</summary>
          <p>{{pick(item.answer)}}</p>
        </details>
      </section>
      <details class="additional" *ngIf="content?.faq.groups?.length">
        <summary>{{pick(['Autres questions', 'More questions'])}}</summary>
        <section *ngFor="let group of content.faq.groups">
          <h2>{{group.title}}</h2>
          <details *ngFor="let item of group.items"><summary>{{item.question}}</summary><p>{{item.answer}}</p></details>
        </section>
      </details>
      <p *ngIf="content?.faq.disclaimer">{{content.faq.disclaimer}}</p>
      <footer>
        <a routerLink="/legal">{{'ui.legal.conditions' | siteText}}</a>
        <a routerLink="/contact">{{pick(['Contacter GoDirect', 'Contact GoDirect'])}}</a>
      </footer>
    </main></app-platform-layout>
  `,
  styles: [`
    .faq{max-width:920px;margin:auto;padding:clamp(24px,6vw,72px) 20px;color:#173b36}
    header{background:#e7efe2;border-radius:20px;padding:clamp(18px,4vw,36px)}
    h1{font-size:clamp(2rem,6vw,3.8rem);line-height:1.04;margin:0}
    p{line-height:1.65}section{margin:2rem 0;scroll-margin-top:9rem}
    details{padding:1rem 0;border-bottom:1px solid #d4e1d8}
    summary{font-weight:650;cursor:pointer}details p{max-width:72ch;margin:.7rem 0 0}
    nav,footer{display:flex;flex-wrap:wrap;gap:.75rem 1.15rem;margin:1.25rem 0}
    a{color:#14546c;text-underline-offset:.2em}
    a:focus-visible,summary:focus-visible{outline:2px solid #14546c;outline-offset:3px}
  `],
})
export class FaqComponent implements OnInit, OnDestroy {
  readonly topics = topics;
  content: any;
  private sub?: Subscription;
  private request = 0;

  constructor(private api: LegalService, public language: LanguageService) {}

  pick(copy: readonly string[]): string {
    return copy[this.language.currentLanguage === 'fr' ? 0 : 1];
  }

  ngOnInit() {
    this.sub = this.language.language$.subscribe(() => void this.load());
  }

  private async load() {
    const n = ++this.request;
    this.content = null;
    try {
      const content = await this.api.content();
      if (n === this.request) this.content = content;
    } catch {
      // The core FAQ remains available if supplemental content cannot load.
    }
  }

  ngOnDestroy() {
    this.request++;
    this.sub?.unsubscribe();
  }
}
