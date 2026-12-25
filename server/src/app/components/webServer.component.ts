import {socialPreview11h} from '../services/social-preview11h.js';
import {gdTowns} from '../services/gd-postcodes.js';
import {gdActiveTypes} from '../services/asset-paths.service.js';
import {guestPreview11} from '../services/listing-import.js';
import {gdContactResponse} from '../services/gd-contacts.js';
import {offerEnabled as gdScheduleAvailable} from '../services/booking-offer.js';
import {gdChangeEmail} from '../services/gd-change-email.js';
import {gdReviewAccess} from '../services/review-access.js';
import {createPasswordResetHandler,passwordResetReturn} from '../services/password-reset.js';
import {gdAuthRead} from '../services/gd-p2.js';
import {gdRemember,registrationPhoneGuard} from '../services/registration-phone.js';
import {OwnerIdentityService} from '../services/owner-identity.service.js';
import {PlatformRentalPayment} from '../services/platform-rental-payment.js';
import {createSignupEmailHandler} from '../services/signup-email.js';
import { browserFirebaseConfig, godirectHostnameMode, hostnameRoutingInverted } from '../services/deployment-config.js';
import {installOwnerStorefront,ownerContactRecipient} from '../services/owner-storefront.js';
import {installManagementEntry} from '../services/management-entry.js';
import {installPush} from '../services/portal-push.js';
import {MobileAlerts} from '../services/mobile-alerts.js';
import {installPortalPages} from '../services/portal-sites.js';
import {AuthSessionService} from '../services/auth-session.service.js';
import {listingPublic} from '../services/listing-billing.service.js';
import {MessagingService} from '../services/messaging.service.js';
import {MessagingWebSocket} from '../services/messaging-websocket.js';
import {EmailNotifications} from '../services/email-notifications.js';
import {createContactHandler} from '../services/contact.service.js';
import {LegalAdminService} from '../services/legal-admin.service.js';
import {AssetDocumentsService} from '../services/asset-documents.service.js';
import {LegalAcceptanceService} from '../services/legal-acceptance.service.js';
import {ConciergeService} from '../services/concierge.service.js';
import {SiteContentManagementService} from '../services/site-content-management.service.js';
import {AccountAccessService} from '../services/account-access.service.js';
import { ListingBillingService } from '../services/listing-billing.service.js';
import fs from 'fs';
import path from 'path';
import http from 'http';
import https from 'https';
import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { AssetsService } from '../services/assets.service.js';
import { BookingsService } from '../services/bookings.service.js';
import { OwnersService } from '../services/owners.service.js';
import { PaymentsService } from '../services/payments.service.js';
import { ReviewsService } from '../services/reviews.service.js';
import {GdIcal} from '../services/gd-ical.js';
import { StripeService } from '../services/stripe.service.js';
import { MediaService } from '../services/media.service.js';

export class WebServerComponent {
  private readonly app = express();
  private messaging!:MessagingService;
  private messagingSocket!:MessagingWebSocket;

  constructor(
    private assets: AssetsService,
    private bookings: BookingsService,
    private owners: OwnersService,
    private payments: PaymentsService,
    private reviews: ReviewsService,
    private stripe: StripeService,
    private media: MediaService,
    private billing: ListingBillingService,
    private accounts:AccountAccessService,
    private notifications?:EmailNotifications,
  ) {}

  async initWebServer(): Promise<void> {

    const browser = browserFirebaseConfig();
    this.app.set('trust proxy', 1);
    if (browser) {
      this.app.use((req: Request, res: Response, next: NextFunction) => {
        const requested = godirectHostnameMode(req.get('host') || '');
        if (requested && requested !== browser.mode) {
          return res.set('Cache-Control', 'no-store').status(421).json({ error: 'godirect_environment_mismatch' });
        }
        return next();
      });
    }
    this.app.use((req:Request,res:Response,next:NextFunction)=>{
      const route=req.path;
      if(/^\/api\//i.test(route)){
        const json=res.json.bind(res);
        res.json=(value?:any)=>json(gdContactResponse(route,value));
      }
      next();
    });
    const gdDatabase11y1 = (process.env.FIREBASE_DATABASE_URL || '').trim().replace(/\/+$/, '');
    const gdFirebaseLp11y1 = ['https://ailla-poc-europe.europe-west1.firebasedatabase.app', 'https://adn-dev-4d05d-europe.europe-west1.firebasedatabase.app']
      .filter(origin => origin === gdDatabase11y1).map(origin => origin + '/.lp');
    if (gdDatabase11y1 === 'https://adn-dev-4d05d-europe.europe-west1.firebasedatabase.app') gdFirebaseLp11y1.push('https://s-gke-euw1-nssi2-2.europe-west1.firebasedatabase.app/.lp');
    this.app.use(helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-eval'", 'https://cdn.jsdelivr.net', 'https://apis.google.com', 'https://www.gstatic.com', 'https://www.google.com/recaptcha/', 'https://www.recaptcha.net/recaptcha/', 'https://ailla-poc-default-rtdb.firebaseio.com', 'https://*.firebaseio.com/.lp', ...gdFirebaseLp11y1, 'https://js.stripe.com'],
          scriptSrcElem: ["'self'", 'https://cdn.jsdelivr.net', 'https://apis.google.com', 'https://www.gstatic.com', 'https://www.google.com/recaptcha/', 'https://www.recaptcha.net/recaptcha/', 'https://ailla-poc-default-rtdb.firebaseio.com', 'https://*.firebaseio.com/.lp', ...gdFirebaseLp11y1, 'https://js.stripe.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net', 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com', 'https://cdn.jsdelivr.net'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          connectSrc: ["'self'", 'https:', 'wss:'],
          frameSrc: ["'self'", 'https:'],
          formAction: ["'self'", 'https://*.godirect.fr'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'self'"],
        },
      },
      // Firebase/Google OAuth uses a popup. `same-origin` (Helmet's default
      // COOP policy) severs the opener relationship before Firebase can receive
      // the OAuth result, which surfaces as auth/popup-closed-by-user.
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      crossOriginEmbedderPolicy: false,
    }));

    const origins = (process.env.CORS_ORIGINS || process.env.FRONTEND_URL || '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);

    this.app.use(cors({ origin: origins.length ? origins : true, credentials: true }));
    // Opt-in timings. No query strings, tokens, identifiers or request bodies.
    if(process.env.GD_API_TIMINGS==='true')this.app.use('/api',(req:Request,res:Response,next:NextFunction)=>{
      const start=Date.now();
      res.locals.gdApiStart=start;
      res.once('finish',()=>{
        const route=typeof req.route?.path==='string'?req.route.path:'unmatched';
        const elapsed=Date.now()-start;
        console.info('[GoDirect timing]',req.method,route,res.statusCode,elapsed,'ms');
        if(res.locals.gdP2&&process.env.GD_MESSAGING_INDEX==='true'){
          const stages=res.locals.gdP2;
          const tracked=['beforeAuth','auth','identity','block','phone','site','alias','contexts','inbox','renderMs','rowsMs','messages','workspace','avatarThumb','avatarUser']
            .reduce((n,k)=>n+(Number(stages[k])||0),0);
          console.info('[GoDirect P3]',req.method,route,JSON.stringify({...stages,indexReady:!!this.accounts.store.gdP3,total:elapsed,otherMs:Math.max(0,elapsed-tracked)}));
        }else if(res.locals.gdP2)console.info('[GoDirect P2]',req.method,route,JSON.stringify({...res.locals.gdP2,total:elapsed}));
      });
      next();
    });
    this.app.get('/api/asset-domain', this.asyncRoute(this.assets.resolveDomain));

    // Stripe requires the unparsed request body. Keep this BEFORE express.json().
    this.app.post(
      '/api/stripe/webhook',
      express.raw({ type: 'application/json' }),
      this.asyncRoute(this.stripe.webhook),
    );

    this.app.post('/api/stripe/platform-booking/webhook', express.raw({type:'application/json'}), this.asyncRoute(this.stripe.platformBookingWebhook));

    const ownerIdentity = new OwnerIdentityService(this.accounts.store);
    this.app.post('/api/stripe/identity/webhook', express.raw({type:'application/json'}), this.asyncRoute(ownerIdentity.webhook));

    this.app.post('/api/billing/webhook',express.raw({type:'application/json'}),this.asyncRoute(this.billing.webhook));

    this.app.get('/api/gd-postcodes/:cp',(req:Request,res:Response)=>{
      res.setHeader('Cache-Control','public, max-age=86400');
      res.json(gdTowns(String(req.params.cp)));
    });
    this.app.post('/api/contact',express.json({limit:'32kb'}),this.asyncRoute(createContactHandler(undefined,slug=>ownerContactRecipient(this.accounts.store,slug))));
    this.app.use(express.json({ limit: '2mb' }));
    this.app.use(express.urlencoded({ extended: true }));
    this.app.get('/api/payments/qr-return',(req,res)=>{
      res.setHeader('Cache-Control','private, no-store');
      res.setHeader('Referrer-Policy','no-referrer');
      const message=req.query.cancel==='1'?'Vous avez quitté le paiement. Vous pouvez reprendre avec le QR code tant qu’il reste actif.':
        'Vérifiez la confirmation du règlement avec le propriétaire avant tout nouvel essai.';
      res.type('html').send('<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>GoDirect · Solde</title><body style="font:18px/1.5 system-ui;color:#153e37;background:#f8f7f2;margin:10vh auto;padding:24px;max-width:480px"><h1>GoDirect</h1><p>'+message+'</p><p>Vous pouvez fermer cette page.</p></body></html>');
    });
    this.app.get('/api/account/password-reset/return/:site',passwordResetReturn);
    this.app.post('/api/public/listing-preview',express.json({limit:'8kb'}),this.asyncRoute(guestPreview11));
    this.app.post('/api/account/password-reset',this.asyncRoute(createPasswordResetHandler(this.accounts.store)));
    this.app.use('/api',async (req:Request,res:Response,next:NextFunction)=>{
      const token=/^Bearer\s+(.+)$/i.exec(String(req.headers.authorization||''))?.[1];
      if(!token)return next();
      try{
        const store=this.accounts.store;
        const authStart=Date.now();
        const identity=await gdAuthRead(req,store,token);
        const blockStart=Date.now();
        res.locals.gdVerifiedUid=identity.uid;
        const block=(await store.db.ref('gdAccessBlocks/'+identity.uid+'/blocked').once('value')).val();
        if(block===true){res.status(403).json({error:'account_suspended'});return;}
        gdRemember(req,store,token,identity);
        if(process.env.GD_API_TIMINGS==='true'&&/^\/(messaging|me)\//.test(req.path))
          res.locals.gdP2={beforeAuth:authStart-(res.locals.gdApiStart||authStart),auth:blockStart-authStart,block:Date.now()-blockStart};
        if(process.env.GD_API_TIMINGS==='true'&&req.path.startsWith('/messaging/'))
          console.info('[GoDirect P1] auth',blockStart-authStart,'ms block',Date.now()-blockStart,'ms');
      }catch(err:any){
        if(err?.code==='auth/id-token-revoked'){res.status(401).json({error:'session_revoked'});return;}
        if(err?.code==='auth/user-disabled'){res.status(403).json({error:'account_suspended'});return;}
        res.status(String(err?.code||'').startsWith('auth/')?401:503).json({error:'account_access_unavailable'});return;
      }
      next();
    });
    this.app.get('/api/review-access',this.asyncRoute(gdReviewAccess(this.accounts.store)));
    const gdIcal=new GdIcal(this.accounts.store);
    gdIcal.start();
    this.app.get('/api/ical/:type/:id/:secret',this.asyncRoute(gdIcal.feed));
    this.app.use('/api',registrationPhoneGuard(this.accounts.store));
    installManagementEntry(this.app,this.accounts.store,express.urlencoded({extended:false,limit:'1kb'}));
    installPush(this.app,this.accounts.store,()=>!!this.messaging?.ready);
    installOwnerStorefront(this.app,this.accounts.store);
    installPortalPages(this.app,this.accounts.store);
    this.notifications?.routes(this.app);
    const mobileAlerts=new MobileAlerts(this.accounts.store);mobileAlerts.routes(this.app);

    const authSession=new AuthSessionService(this.accounts.store);
    this.app.post('/api/me/session',this.asyncRoute(authSession.sync));
    this.app.get('/api/me/phone-verification',this.asyncRoute(authSession.phoneStatus));
    this.app.post('/api/me/phone-verification',this.asyncRoute(authSession.phoneStatus));
    const legal=new LegalAcceptanceService(this.accounts.store);
    const legalAdmin=new LegalAdminService(this.accounts.store);
    await legalAdmin.init();
    legalAdmin.setRoutes(this.app);
    this.app.get('/api/public-content',this.asyncRoute(legal.content));
    this.app.get('/api/legal/catalog',this.asyncRoute(legal.catalog));
    this.app.get('/api/me/legal',this.asyncRoute(legal.status));
    this.app.post('/api/me/legal/accept',this.asyncRoute(legal.accept));
    this.app.get('/api/me/legal/receipts/:hash',this.asyncRoute(legal.receipt));
    const assetDocuments=new AssetDocumentsService(this.accounts.store);
    await assetDocuments.init();
    assetDocuments.setRoutes(this.app);
    this.messaging=new MessagingService(this.accounts.store,(type,id,asset)=>listingPublic(this.accounts.store,type,id,asset));await this.messaging.init();this.messaging.routes(this.app);this.messagingSocket=new MessagingWebSocket(this.messaging);
    this.app.use('/api',legal.guard);

    // Backward-compatible private GCS media routes used by the existing Angular frontend/CMS.
    this.media.setRoutes(this.app);
    

    // Subscription billing runs on the GoDirect platform, separate from Connect rentals.
    this.app.get('/api/listing-plans',this.asyncRoute(this.billing.plans));
    const concierge=new ConciergeService(this.accounts.store);
    this.app.get('/api/owner/delegations',this.asyncRoute(concierge.options));
    this.app.put('/api/owner/delegations/:type/:id',this.asyncRoute(concierge.grant));
    this.app.delete('/api/owner/delegations/:type/:id/:conciergeId',this.asyncRoute(concierge.revoke));
    this.app.get('/api/concierge/assets',this.asyncRoute(concierge.assets));
    this.app.get('/api/manage/bookings',this.asyncRoute(concierge.bookings));
    this.app.get('/api/concierge/payments',this.asyncRoute(concierge.payments));
    this.app.get('/api/concierge/customers',this.asyncRoute(concierge.customers));
    this.app.get('/api/owner/customers',this.asyncRoute(this.stripe.customers.list));
    this.app.post('/api/owner/customers/photos',this.asyncRoute((req,res)=>this.stripe.customers.gdPhotos(req,res,(uid,avatar)=>this.accounts.gdDirectoryPhoto(uid,avatar))));
    this.app.post('/api/owner/customers/:customerKey/contact',this.asyncRoute(this.stripe.customers.gdDirectoryContact));
    this.app.get('/api/owner/customers/:customerKey',this.asyncRoute(this.stripe.customers.detail));
    this.app.get('/api/booking-schedule/status',(_req,res)=>{res.set('Cache-Control','no-store').json({available:gdScheduleAvailable('',100)});});
    this.app.post('/api/owner/bookings/:type/:id/:bookingId/settlement-request',this.asyncRoute(this.stripe.warranty.settlementRequest));
    this.app.post('/api/owner/bookings/:type/:id/:bookingId/warranty-charges',this.asyncRoute(this.stripe.warranty.charge));
    this.app.post('/api/owner/bookings/:type/:id/:bookingId/warranty-charges/:requestId/reconcile',this.asyncRoute(this.stripe.warranty.reconcile));
    this.app.post('/api/me/bookings/:type/:id/:bookingId/warranty-consent',this.asyncRoute(this.stripe.warranty.consent));
    this.app.get('/api/me/bookings/:type/:id/:bookingId/warranty-charges/:requestId/payment',this.asyncRoute(this.stripe.warranty.authenticate));
    this.app.get('/api/owner/identity', this.asyncRoute(ownerIdentity.status));
    this.app.post('/api/owner/identity', this.asyncRoute(ownerIdentity.start));
    this.app.get('/api/owner/listings',this.asyncRoute(this.billing.list));
    this.app.get('/api/owner/site-settings',this.asyncRoute(this.billing.siteSettings));
    this.app.put('/api/owner/site-settings',this.asyncRoute(this.billing.siteSettings));
    this.app.get('/api/owner/prefixes',this.asyncRoute(this.billing.prefixes));
    this.app.post('/api/owner/listings/:type/:id/external-reviews',this.asyncRoute(this.owners.importReviews));
    this.app.post('/api/owner/listing-import/preview',this.asyncRoute(this.owners.importListing));
    this.app.post('/api/owner/listing-import/photo',this.asyncRoute(this.owners.importPhoto));
    this.app.post('/api/owner/listings',this.asyncRoute(this.billing.create));
    this.app.get('/api/owner/listings/:type/:id/subscription',this.asyncRoute(this.billing.subscription));
    this.app.get('/api/platform/admin/listings/:type/:id/impact',this.asyncRoute(this.billing.adminImpact));
    this.app.get('/api/platform/admin/listings/:type/:id/prefixes',this.asyncRoute(this.billing.adminPrefixes));
    this.app.patch('/api/platform/admin/listings/:type/:id',this.asyncRoute(this.billing.adminEdit));
    this.app.get('/api/owner/listings/:type/:id/impact',this.asyncRoute(this.billing.impact));
    this.app.patch('/api/owner/listings/:type/:id/prefix',this.asyncRoute(this.billing.assignPrefix));
    this.app.patch('/api/owner/listings/:type/:id',this.asyncRoute(this.billing.edit));
    this.app.delete('/api/owner/listings/:type/:id',this.asyncRoute(this.billing.remove));
    this.app.patch('/api/owner/listings/:type/:id/publication',this.asyncRoute(this.billing.publication));
    this.app.post('/api/owner/listings/:type/:id/checkout',this.asyncRoute(this.billing.checkout));
    this.app.post('/api/owner/listings/:type/:id/renewal',this.asyncRoute(this.billing.manage));
    this.app.post('/api/owner/listings/:type/:id/reconcile',this.asyncRoute(this.billing.reconcile));
    this.app.post('/api/owner/listings/:type/:id/portal',this.asyncRoute(this.billing.portal));
    this.app.get('/api/listings/:type/:id/visibility',this.asyncRoute(this.billing.visibility));
    this.app.post('/api/platform/admin/listings/:type/:id/moderation',this.asyncRoute(this.accounts.moderateListing));
    this.app.get('/api/platform/admin/assets/:type/:id',this.asyncRoute(this.accounts.platformAsset));
    this.app.post('/api/platform/admin/site-moderation',this.asyncRoute(this.accounts.gdDecideSite));
    this.app.post('/api/platform/admin/portraits',this.asyncRoute(this.accounts.gdPortraits));
    this.app.post('/api/platform/admin/claims/:type/:id/:bookingId/test-transfer',this.asyncRoute(async(req,res)=>{
      const admin=await this.accounts.verifiedChargeAdmin(req);
      return this.stripe.warranty.testTransfer(req,res,admin);
    }));
    this.app.post('/api/platform/admin/claims/:type/:id/:bookingId/test-charge',this.asyncRoute(async(req,res)=>{
      const admin=await this.accounts.verifiedChargeAdmin(req);
      return this.stripe.warranty.testCharge(req,res,admin);
    }));
    this.app.post('/api/platform/admin/operations',this.asyncRoute(this.accounts.gdOperations));
    this.app.get('/api/platform/admin/trips/:type/:id/:bookingId/finance',this.asyncRoute(async(req,res)=>{
      await this.accounts.verifiedChargeAdmin(req);
      return this.bookings.platformTripFinance(req,res);
    }));
    this.app.get('/api/platform/admin/overview',this.asyncRoute(this.accounts.platformOverview));
    this.app.get('/api/me/context',this.asyncRoute(this.accounts.context));
    this.app.get('/api/me/roles',this.asyncRoute(this.accounts.accountRoles));
    this.app.get('/api/me/avatar',this.asyncRoute(this.accounts.getAvatar));
    this.app.put('/api/me/avatar',this.asyncRoute(this.accounts.saveAvatar));
    this.app.post('/api/me/change-email',this.asyncRoute(gdChangeEmail(this.accounts.store)));
    this.app.get('/api/me/profile',this.asyncRoute(this.accounts.getProfile));
    this.app.put('/api/stay-reviews/:type/:id/:bookingId',this.asyncRoute(this.accounts.writeStayReview));
    this.app.get('/api/me/feedbacks',this.asyncRoute(this.accounts.myFeedbacks));
    this.app.get('/api/manage/assets/:type/:id/feedbacks',this.asyncRoute(this.accounts.assetFeedbacks));
    this.app.post('/api/me/verification-email',this.asyncRoute(createSignupEmailHandler(this.accounts.store)));
    this.app.put('/api/me/profile',this.asyncRoute(this.accounts.saveProfile));
    this.app.get('/api/account-roles',this.asyncRoute(this.accounts.registrationRoles));
    const cms=new SiteContentManagementService(this.accounts.store);
    this.app.get('/api/manage/assets/:type/:id/content',this.asyncRoute(cms.get));
    this.app.patch('/api/manage/assets/:type/:id/content',this.asyncRoute(cms.save));
    this.app.get('/api/ui-content',this.asyncRoute(this.accounts.uiContent));
    // API routes.
    this.app.get('/api/health', (_req, res) =>
      res.json({
        name: 'GoDirect API',
        version: '22.16.27',
        ok: true,
        timestamp: new Date().toISOString(),
      }),
    );

    this.app.get('/api/asset-types', this.asyncRoute(this.assets.assetTypes));
    this.app.get('/api/listing-content/:type/:id',this.asyncRoute(this.assets.listingContent));
    this.app.get('/api/assets', this.asyncRoute(this.assets.list));
    this.app.get('/api/resources/:type', this.asyncRoute(this.assets.listByType));
    this.app.get('/api/resources/:type/:id', this.asyncRoute(this.assets.getByScope));
    this.app.get('/api/resources/:type/:id/outings', (_req,res)=>res.status(410).json({error:'listing_outings_removed'}));
    this.app.get('/api/assets/:id', this.asyncRoute(this.assets.get));
    this.app.get('/api/assets/:assetId/faqs', this.asyncRoute(this.assets.faqs));

    this.app.post('/api/assets/:type/:id/ical',this.asyncRoute(gdIcal.manage));
    this.app.patch('/api/assets/:type/:id/calendar',this.asyncRoute(this.assets.calendar.edit));
    this.app.get('/api/assets/:type/:id/calendar',this.asyncRoute(this.assets.calendar.get));
    this.app.post('/api/bookings', this.asyncRoute(this.bookings.create));
    this.app.post('/api/car-bookings/quote', this.asyncRoute(this.bookings.carQuote));
    this.app.post('/api/car-bookings', this.asyncRoute(this.bookings.createCar));
    this.app.post('/api/parking-bookings/quote', this.asyncRoute(this.bookings.resourceQuote('parking')));
    this.app.post('/api/parking-bookings', this.asyncRoute(this.bookings.createResource('parking')));
    this.app.post('/api/property-bookings/quote', this.asyncRoute(this.bookings.resourceQuote('property')));
    this.app.post('/api/property-bookings', this.asyncRoute(this.bookings.createResource('property')));
    this.app.post('/api/pool-bookings/quote', this.asyncRoute(this.bookings.resourceQuote('pool')));
    this.app.post('/api/pool-bookings', this.asyncRoute(this.bookings.createResource('pool')));
    this.app.post('/api/boat-bookings/quote', this.asyncRoute(this.bookings.resourceQuote('boat')));
    this.app.post('/api/boat-bookings', this.asyncRoute(this.bookings.createResource('boat')));
    this.app.get('/api/me/rented-assets',this.asyncRoute(this.bookings.rentedAssets));
    this.app.get('/api/me/bookings', this.asyncRoute(this.bookings.customerMyBookings));
    this.app.get('/api/me/bookings/:type/:assetId/:bookingId', this.asyncRoute(this.bookings.customerMyBooking));
    this.app.patch('/api/me/bookings/:type/:assetId/:bookingId', this.asyncRoute(this.bookings.customerBookingPatch));
    this.app.post('/api/me/bookings/:type/:assetId/:bookingId/cancellation-request', this.asyncRoute(this.bookings.customerCancelRequest));
    this.app.delete('/api/me/bookings/:type/:assetId/:bookingId/cancellation-request', this.asyncRoute(this.bookings.customerWithdrawCancellation));
    this.app.post('/api/admin/bookings/:type/:assetId/:bookingId/cash-return',this.asyncRoute(this.bookings.gdCashBack));
    this.app.post('/api/me/bookings/:type/:assetId/:bookingId/cash-return',this.asyncRoute(this.bookings.gdCashBack));
    this.app.post('/api/admin/bookings/:type/:assetId/:bookingId/cash-handover',this.asyncRoute(this.bookings.adminCashHandover));
    this.app.get('/api/admin/bookings/:type/:assetId/:bookingId', this.asyncRoute(this.bookings.adminBookingGet));
    this.app.patch('/api/admin/bookings/:type/:assetId/:bookingId', this.asyncRoute(this.bookings.adminBookingPatch));
    this.app.post('/api/admin/bookings/:type/:assetId/:bookingId/cancellation/reconcile', this.asyncRoute(this.bookings.adminCancellationReconcile));
    this.app.delete('/api/admin/bookings/:type/:assetId/:bookingId', this.asyncRoute(this.bookings.adminBookingDelete));
    this.app.post('/api/me/bookings/:type/:assetId/:bookingId/date-change', this.asyncRoute(this.bookings.bookingDateChange));
    this.app.get('/api/customers/:customerId/bookings', this.asyncRoute(this.bookings.customerBookings));
    this.app.get('/api/owners/:ownerId/booking-revenue', this.asyncRoute(this.bookings.ownerBookingRevenue));
    this.app.post('/api/owners/:ownerId/airbnb-bookings', this.asyncRoute(this.bookings.createAirbnbBooking));
    this.app.post('/api/owners/:ownerId/click-and-boat-bookings', this.asyncRoute(this.bookings.createClickAndBoatBooking));
    this.app.get('/api/owners/:ownerId/bookings', this.asyncRoute(this.bookings.ownerBookings));

    this.app.get('/api/stripe/connect/test/callback', this.asyncRoute(this.owners.oauthCallback));
    this.app.post('/api/owners/:ownerId/stripe/connect', this.asyncRoute(this.owners.connect));
    this.app.post('/api/owners/:ownerId/stripe/test/provision', this.asyncRoute(this.owners.provisionTest));
    this.app.get('/api/owners/:ownerId/stripe/status', this.asyncRoute(this.owners.status));

    this.app.get('/api/payments/config', this.asyncRoute(this.payments.config));
    const platformRental = new PlatformRentalPayment(this.accounts.store,this.stripe.stripe);
    this.app.post('/api/me/platform-rentals/:assetId/:bookingId/checkout',this.asyncRoute(platformRental.checkout));
    this.app.post('/api/me/platform-rentals/:assetId/:bookingId/report',this.asyncRoute(platformRental.report));
    this.app.post('/api/platform/admin/platform-rentals/:assetId/:bookingId/resolve',this.asyncRoute(platformRental.resolve));
    this.app.post('/api/payments/reconcile-deposit',this.asyncRoute(this.payments.reconcileDeposit));
    this.app.post('/api/payments/checkout', this.asyncRoute(this.payments.checkout));
    this.app.get('/api/assets/:assetId/reviews', this.asyncRoute(this.reviews.byAsset));

    // Unknown API routes must remain API 404s and must never fall through to Angular.
    this.app.use('/api', (_req, res) => res.status(404).json({ error: 'api_route_not_found' }));

    // Serve the Angular SPA on the same HTTPS port as the API.
    // The HarborNest/Ionic frontend builds to ./www by default, but we also
    // support common Angular/server deployment layouts and FRONTEND_DIST.
    const configuredFrontend = process.env.FRONTEND_DIST?.trim();
    const frontendCandidates = [
      configuredFrontend,
      './www',
      './public',
      './dist/browser',
      './dist',
    ]
      .filter((candidate): candidate is string => Boolean(candidate))
      .map((candidate) => path.resolve(process.cwd(), candidate));

    const frontendPath = frontendCandidates.find((candidate) =>
      fs.existsSync(path.join(candidate, 'index.html')),
    );

    if (frontendPath) {
      const frontendIndex = path.join(frontendPath, 'index.html');
      console.log(`[WebServer] serving Angular frontend from ${frontendPath}`);
      this.app.get('/godirect-sw.js', (_req: Request, res: Response) => {
        res.set('Cache-Control', 'no-cache').sendFile(path.join(frontendPath, 'assets/pwa/worker.js'));
      });
      this.app.get('/assets/config/adf.json', (req: Request, res: Response) => {
        if (!browser) return res.set('Cache-Control', 'no-store').status(503).json({ error: 'firebase_web_config_missing' });
        const origin = godirectHostnameMode(req.hostname) ? 'https://' + req.hostname : '';
        const entry = {
          firebaseMasterConfig: browser.config,
          firebaseStorageConfig: browser.config,
          backendURL: origin,
          refreshUrl: '/stripe-account-failed',
          returnUrl: '/stripe-account-confirm',
        };
        return res.set('Cache-Control', 'no-store').json({
          application: { name: 'godirect front-end', platform: browser.mode === 'live' ? 'prod' : 'test', release: '1.01', activeAssetTypes: gdActiveTypes, deploymentMode: browser.mode, hostnameRoutingInverted: hostnameRoutingInverted() },
          dev: entry, test: entry, prod: entry,
        });
      });
      this.app.use(socialPreview11h(this.accounts.store,frontendIndex));
      this.app.use(express.static(frontendPath, { index: 'index.html' }));

      // SPA fallback: / and every non-API GET route return Angular index.html.
      // This is required for deep links such as /boat/alegria/home and the
      // sample car/property/parking/pool applications.
      this.app.use((req: Request, res: Response, next: NextFunction) => {
        if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
        return res.sendFile(frontendIndex);
      });
    } else {
      const searched = frontendCandidates.join(', ');
      console.warn(`[WebServer] Angular frontend index.html not found. Searched: ${searched}`);

      // Never return Express' misleading "Cannot GET /" for the application root.
      // Give an actionable deployment error while leaving API routes operational.
      this.app.get('/', (_req, res) =>
        res.status(503).json({
          error: 'frontend_not_built',
          message: 'Angular frontend index.html was not found. Run npm run build in the frontend and copy its www directory into the server, or set FRONTEND_DIST to that directory.',
          searched: frontendCandidates,
        }),
      );
    }

    // Error handler must be last.
    this.app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if ([(err as any)?.message,(err as any)?.code].some(v=>/^disconnect(ed)?$/i.test(String(v)))) {
        if(res.headersSent)return _next(err);
        const reading=['GET','HEAD'].includes(_req.method);
        console.warn('[GoDirect 9] disconnect',_req.method,_req.route?.path||'unknown');
        return res.status(503).json({error:reading?'connection_interrupted':'operation_uncertain'});
      }
      console.error('[HTTP]', err);
      if (err instanceof ZodError) {
        return res.status(400).json({ error: 'validation_error', issues: err.issues });
      }
      return res.status(Number((err as any)?.status)||500).json({
        error: err instanceof Error ? err.message : 'server_error',
        ...((err as any)?.status===428?{requiredRole:(err as any)?.requiredRole}:{}),
      });
    });

    await this.listen();
    void mobileAlerts.start();
    platformRental.start();
  }

  private async listen(): Promise<void> {
    const port = Number(process.env.PORT || 2000);
    const httpsEnabled = String(process.env.HTTPS_ENABLED ?? 'true').toLowerCase() !== 'false';

    if (!httpsEnabled) {
      await new Promise<void>((resolve) =>
        (()=>{const server=http.createServer(this.app);this.messagingSocket.attach(server);return server;})().listen(port, '0.0.0.0', () => {
          console.log(`[HTTP] GoDirect listening on http://localhost:${port}`);
          resolve();
        }),
      );
      return;
    }

    // Same default SSL layout as the previous Boatify server.
    const keyPath = process.env.SSL_KEY || './sslKeys/kamli.net/alldigitalnetwork.com.key';
    const certPath = process.env.SSL_CERT || './sslKeys/kamli.net/alldigitalnetwork.com.crt';
    const caPath = process.env.SSL_CA || './sslKeys/kamli.net/GandiCert.pem';

    if (!fs.existsSync(keyPath)) throw new Error(`SSL key not found: ${keyPath}`);
    if (!fs.existsSync(certPath)) throw new Error(`SSL certificate not found: ${certPath}`);

    const options: https.ServerOptions = {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath),
    };
    if (caPath && fs.existsSync(caPath)) options.ca = fs.readFileSync(caPath);

    await new Promise<void>((resolve) =>
      (()=>{const server=https.createServer(options,this.app);this.messagingSocket.attach(server);return server;})().listen(port, '0.0.0.0', () => {
        console.log(`[HTTPS] GoDirect listening on https://localhost:${port}`);
        resolve();
      }),
    );

    const httpPort = Number(process.env.HTTP_PORT || port + 1);
    const redirect = express();
    redirect.use((req, res) => {
      const host = (req.headers.host || `localhost:${httpPort}`).replace(/:\d+$/, `:${port}`);
      res.redirect(301, `https://${host}${req.originalUrl}`);
    });
    http.createServer(redirect).listen(httpPort, '0.0.0.0', () =>
      console.log(`[HTTP] redirect http://localhost:${httpPort} -> HTTPS ${port}`),
    );
  }

  private asyncRoute(handler: (req: Request, res: Response) => unknown) {
    return (req: Request, res: Response, next: NextFunction) =>
      Promise.resolve(handler(req, res)).catch(next);
  }
}

// GoDirect Focus 6c active categories
