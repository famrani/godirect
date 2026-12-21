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
  "id": "reserver-sur-godirect",
  "title": [
    "Pourquoi réserver sur GoDirect ?",
    "Why book on GoDirect?"
  ],
  "items": [
  {
    "question": [
      "Que risque-t-on en contournant GoDirect ?",
      "What happens if I bypass GoDirect?"
    ],
    "answer": [
      "Il est interdit de conclure ou de proposer hors de GoDirect une location initiée sur la plateforme pour éviter les frais de réservation. Après examen individuel par un administrateur, tout participant ayant délibérément tenté ce contournement sera exclu définitivement. Un signalement seul ne suffit pas. Le paiement en espèces prévu dans l’offre reste autorisé. Vous pouvez demander un réexamen en contactant GoDirect.",
      "Arranging or proposing an off-platform rental initiated on GoDirect to avoid booking fees is prohibited. After individual review by an administrator, any participant found to have deliberately attempted this will be permanently banned. A flag alone is insufficient. Cash payments specified in the offer remain allowed. Contact GoDirect to request a review."
    ]
  },
  {
    "question": [
      "Pourquoi réserver ici si je suis déjà en contact avec le propriétaire ?",
      "Why book here if I am already in touch with the owner?"
    ],
    "answer": [
      "Imaginez qu’à votre arrivée, le propriétaire vous réclame un acompte que vous avez déjà payé. Dans GoDirect, vous pouvez lui montrer le règlement et le solde restant. En cas de désaccord, indiquez votre numéro de réservation à notre équipe. Si vous avez tout convenu par téléphone, WhatsApp ou sur les réseaux sociaux et payé en dehors de GoDirect, nous ne pouvons ni vérifier ce paiement ni le rembourser. Les conditions d’annulation de votre offre déterminent les possibilités de remboursement.",
      "Imagine being asked to pay the deposit again when you arrive. With GoDirect, you can show the payment and remaining balance. If you disagree, give our team your booking reference. If you arranged the rental by phone, WhatsApp or social media and paid outside GoDirect, we cannot verify or refund that payment. Refund eligibility depends on your cancellation terms."
    ]
  },
  {
    "question": [
      "Que couvrent les 5 % de frais ?",
      "What does the 5% fee cover?"
    ],
    "answer": [
      "Pour une location à 200 €, les frais standard sont de 10 €. Vous retrouvez dans GoDirect le prix convenu, les dates, les échanges et le suivi des paiements. En cas de désaccord, indiquez votre numéro de réservation à l’équipe pour qu’elle puisse consulter le dossier.",
      "For a €200 rental, the standard fee is €10. GoDirect keeps the agreed price, dates, messages and payment status together. If a disagreement arises, give the team your booking reference so they can review the record."
    ]
  },
  {
    "question": [
      "Quand dois-je payer ?",
      "When do I pay?"
    ],
    "answer": [
      "Pour une demande soumise au propriétaire, attendez son accord. Vérifiez ensuite le montant à régler dans la réservation. Par exemple, avec 30 % d’acompte sur 200 €, vous payez 60 € plus 10 € de frais, puis 140 € sur place. L’acompte fait partie du prix. Vérifiez aussi les conditions d’annulation avant de payer.",
      "For requests requiring owner approval, wait for acceptance. Then check the amount due in your booking. For example, with a 30% deposit on €200, you pay €60 plus €10 in fees, then €140 on site. The deposit counts towards the price. Check the cancellation terms before paying."
    ]
  },
  {
    "question": [
      "Comment limiter le risque qu’un locataire ne se présente pas ?",
      "How can I reduce the risk of a no-show?"
    ],
    "answer": [
      "Prévoyez un acompte dans vos tarifs. Avant de préparer le bateau ou le logement, vérifiez dans GoDirect que la réservation est confirmée et que le paiement prévu est enregistré. Une capture d’écran envoyée par le locataire ne suffit pas. En cas d’annulation, consultez les conditions de la réservation.",
      "Set an upfront payment in your rates. Before preparing the boat or home, check that GoDirect shows a confirmed booking and the expected payment. A screenshot from the renter is insufficient. If the booking is cancelled, check its cancellation terms."
    ]
  },
  {
    "question": [
      "Quels contrôles sont effectués sur les annonces et les profils ?",
      "What checks are made on listings and profiles?"
    ],
    "answer": [
      "GoDirect modère les annonces avant publication. Selon le dossier, des justificatifs du bien et une vérification de l’identité du propriétaire peuvent être demandés. La vérification du téléphone dépend du profil. Ces contrôles ne garantissent ni la solvabilité du locataire ni l’état du bien. Vérifiez celui-ci avant de communiquer votre code de remise.",
      "GoDirect reviews listings before publication. Supporting documents and owner identity checks may be required. Phone verification depends on the profile. These checks do not guarantee the renter’s ability to pay or the condition of the rental. Inspect it before sharing your handover code."
    ]
  },
  {
    "question": [
      "On me propose un prix plus bas sur WhatsApp. Que faire ?",
      "What if someone offers a lower price on WhatsApp?"
    ],
    "answer": [
      "Demandez au propriétaire de vous envoyer son offre dans GoDirect. Ouvrez la réservation depuis votre compte et vérifiez les dates, les options et le total avant de payer. GoDirect ne peut ni vérifier ni rembourser un virement fait en dehors de la plateforme.",
      "Ask the owner to send the offer through GoDirect. Open the booking from your account and check the dates, extras and total before paying. GoDirect cannot verify or refund a bank transfer made outside the platform."
    ]
  },
  {
    "question": [
      "Puis-je régler une partie en espèces ?",
      "Can I pay part of the price in cash?"
    ],
    "answer": [
      "Oui, si l’offre prévoit un règlement en espèces sur place. Réglez uniquement le montant indiqué pour ce mode de paiement et demandez un reçu. Le propriétaire peut confirmer la réception dans GoDirect. Cette confirmation ne permet pas à GoDirect de rembourser les espèces.",
      "Yes, if the offer specifies a cash payment on site. Pay only the amount listed for cash and ask for a receipt. The owner can acknowledge receipt in GoDirect. This does not enable GoDirect to refund the cash."
    ]
  }
]
},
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
        answer: ["GoDirect fonctionne sans abonnement. Au tarif standard, le locataire paie 5 % en plus du prix de location. Les frais de traitement Stripe des paiements en ligne sont déduits du versement au propriétaire.", "GoDirect has no subscription. The standard renter fee is 5% on top of the rental price. Stripe processing fees for online payments are deducted from the owner’s transfer."],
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
        question: ['Comment suis-je indemnisé en cas de dommages ?', 'How do I receive compensation for damage?'],
        answer: [
          'Pour une caution par carte, ouvrez la réservation, puis « Dommages et caution ». Indiquez le montant et le motif et transmettez vos justificatifs à GoDirect. Après examen du dossier et de l’autorisation du locataire, GoDirect peut demander le débit dans la limite de la caution. Une carte enregistrée ne garantit pas le paiement. Si vous gérez la caution vous-même, vous gérez aussi son règlement.',
          'For a card guarantee, open the booking and select Damage and deposit. Enter the amount and reason and send supporting evidence to GoDirect. After checking the claim and renter authorization, GoDirect can request a charge up to the agreed limit. A saved card does not guarantee payment. If you manage the deposit yourself, you also handle settlement.',
        ],
      },
      {
        question: ['Comment suivre le versement des dommages en mode test ?', 'How do I track a damage transfer in test mode?'],
        answer: [
          'En mode test, les opérations sont simulées. Après confirmation du débit par Stripe, un administrateur vérifie les éventuels litiges et valide séparément le transfert sur votre compte Stripe Connect. Seuls les frais réels de traitement Stripe sont déduits, sans commission GoDirect. Retrouvez le montant débité, les frais, le net et le statut dans « Paiements ». GoDirect vous informe par messagerie et par e-mail après le transfert. Ce versement est distinct du loyer et aucun argent réel ne rejoint votre banque en mode test.',
          'Test transactions are simulated. After Stripe confirms the charge, an administrator checks for disputes and separately approves the transfer to your Stripe Connect account. Only Stripe processing fees are deducted. GoDirect takes no commission. Open Payments to see the charge, fees, net amount and status. GoDirect sends a message and email after the transfer. This is separate from rent and no real money reaches your bank in test mode.',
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
        <div *ngIf="topic.id==='reserver-sur-godirect'"><div data-gd-protection style="width:100%;min-width:0;color:#153e36;line-height:1.5;text-align:left"><h3 style="margin:0 0 .6rem;font-size:clamp(1.25rem,2.4vw,1.8rem);line-height:1.22">{{pick(['fr','en'])==='fr'?'Votre réservation, de l’acompte à la remise des clés':'Your booking, from deposit to handover'}}</h3><p style="margin:0 0 1rem">{{pick(['fr','en'])==='fr'?'Vous avez trouvé votre location par téléphone, sur WhatsApp ou sur les réseaux sociaux ? Demandez le lien GoDirect au propriétaire. Réservez et payez ici pour garder une preuve du prix, des dates et des sommes versées en ligne.':'Found a rental by phone, on WhatsApp or on social media? Ask the owner for the GoDirect link. Book and pay here to keep a record of the price, dates and online payments.'}}</p><table data-gd-benefits style="width:100%;table-layout:fixed;border-collapse:collapse;color:#153e36;text-align:left;overflow-wrap:anywhere;font-size:clamp(.875rem,2vw,1rem)"><caption style="caption-side:top;text-align:left;color:#153e36;font-weight:700;padding:0 0 .6rem">{{pick(['fr','en'])==='fr'?'Les protections et services GoDirect':'GoDirect safeguards and services'}}</caption><thead><tr><th scope="col" style="background:#114b40;color:white;padding:.7rem;text-align:left">{{pick(['fr','en'])==='fr'?'Locataire':'Renter'}}</th><th scope="col" style="background:#114b40;color:white;padding:.7rem;text-align:left">{{pick(['fr','en'])==='fr'?'Propriétaire':'Owner'}}</th></tr></thead><tbody><tr style="background:#fff"><td style="padding:clamp(.45rem,1.4vw,.9rem);vertical-align:top"><strong style="display:block">{{pick(['fr','en'])==='fr'?'Avant de réserver':'Before booking'}}</strong>{{pick(['fr','en'])==='fr'?'GoDirect examine l’annonce avant publication. Selon le dossier, GoDirect vérifie aussi l’identité du propriétaire et les justificatifs du bien.':'GoDirect reviews the listing before publication. Owner identity and supporting documents are also checked when required.'}}</td><td style="padding:clamp(.45rem,1.4vw,.9rem);vertical-align:top">{{pick(['fr','en'])==='fr'?'Choisissez un acompte pour limiter le risque de désistement.':'Set an upfront payment to reduce the risk of no-shows.'}}</td></tr><tr style="background:#edf7f2"><td style="padding:clamp(.45rem,1.4vw,.9rem);vertical-align:top"><strong style="display:block">{{pick(['fr','en'])==='fr'?'Vos dates et votre prix par écrit':'Your dates and price in writing'}}</strong>{{pick(['fr','en'])==='fr'?'Votre confirmation précise les dates, les prestations et le montant convenus. Vous gardez une trace de ce que vous avez réservé.':'Your confirmation records the agreed dates, services and price so you can check what you booked.'}}</td><td style="padding:clamp(.45rem,1.4vw,.9rem);vertical-align:top">{{pick(['fr','en'])==='fr'?'Gardez une trace de l’offre acceptée et des échanges.':'Keep the agreed offer and messages together.'}}</td></tr><tr style="background:#fff"><td style="padding:clamp(.45rem,1.4vw,.9rem);vertical-align:top"><strong style="display:block">{{pick(['fr','en'])==='fr'?'Paiement sécurisé en ligne':'Secure online payment'}}</strong>{{pick(['fr','en'])==='fr'?'Vous payez via Stripe depuis votre réservation. Vous voyez ce qui a été réglé et le solde restant.':'Pay with Stripe from your booking. You can see what you have paid and the balance due.'}}</td><td style="padding:clamp(.45rem,1.4vw,.9rem);vertical-align:top">{{pick(['fr','en'])==='fr'?'Suivez l’acompte, le solde et la caution si elle est prévue.':'Track upfront payments, balances and any security deposit.'}}</td></tr><tr style="background:#edf7f2"><td style="padding:clamp(.45rem,1.4vw,.9rem);vertical-align:top"><strong style="display:block">{{pick(['fr','en'])==='fr'?'À la remise des clés':'At handover'}}</strong>{{pick(['fr','en'])==='fr'?'Vérifiez le logement ou le bateau avant de donner votre code au propriétaire. Ce code confirme la remise du bien.':'Check the home or boat before sharing your code with the owner. The code confirms handover.'}}</td><td style="padding:clamp(.45rem,1.4vw,.9rem);vertical-align:top">{{pick(['fr','en'])==='fr'?'Le code du locataire confirme la remise du logement ou du bateau.':'The renter’s code confirms handover of the home or boat.'}}</td></tr><tr style="background:#fff"><td style="padding:clamp(.45rem,1.4vw,.9rem);vertical-align:top"><strong style="display:block">{{pick(['fr','en'])==='fr'?'En cas de désaccord':'If something goes wrong'}}</strong>{{pick(['fr','en'])==='fr'?'Avec votre numéro de réservation, GoDirect peut retrouver l’offre, les échanges sur la plateforme et les paiements en ligne pour examiner votre demande.':'GoDirect can use your booking reference to review the offer, messages on the platform and online payments when looking into your issue.'}}</td><td style="padding:clamp(.45rem,1.4vw,.9rem);vertical-align:top">{{pick(['fr','en'])==='fr'?'Sans abonnement ni commission GoDirect. Des frais Stripe s’appliquent en ligne.':'No subscription or GoDirect commission. Stripe processing fees apply online.'}}</td></tr></tbody></table><p style="padding:1rem;background:#fff6e3;border-left:4px solid #b98429;color:#503914;margin:.8rem 0 0"><strong>{{pick(['fr','en'])==='fr'?'Si vous réservez hors de GoDirect':'If you book outside GoDirect'}}</strong><br>{{pick(['fr','en'])==='fr'?'GoDirect ne peut pas confirmer vos dates, vérifier un virement direct au propriétaire ni vous le rembourser. Le solde en espèces prévu dans une offre GoDirect reste autorisé.':'GoDirect cannot confirm your dates or verify or refund a direct bank transfer to the owner. A cash balance specified in a GoDirect offer is allowed.'}}</p></div></div>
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
