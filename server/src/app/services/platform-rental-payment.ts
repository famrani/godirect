import {isLiveBookingOfferTest,offerFastTrackEnabled,offerSettlementAmounts} from './booking-offer.js';
import {PLATFORM_BOOKING_ACCOUNT} from './booking-fee-policy.js';
import {randomUUID} from 'node:crypto';
import type {Request, Response} from 'express';
import type Stripe from 'stripe';
import {findAsset} from './asset-paths.service.js';
import {cancellationBlocksPayment} from './cancellation.service.js';
import {updateExisting} from './existing-transaction.js';
import type {FirebaseService} from './firebase.service.js';
import {ownerStripeAccountId, ownerStripeTestMode, assertOwnerTestAccount, stripeTestNamespace} from './owner-stripe-mode.js';
import {advanceReservation} from './reservation-workflow.js';
import {platformAdministrator} from './account-access.service.js';
import {requireUser} from './stripe-auth.service.js';

const hour = 3600000;
const rentalTypes = ['car', 'property', 'boat', 'parking', 'pool'] as const;

export function platformRentalBookingPath(type: unknown, assetId: unknown, bookingId: unknown): string {
  const validId = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value);
  if (!rentalTypes.some(candidate => candidate === type) || !validId(assetId) || !validId(bookingId)) {
    throw fail(400, 'invalid_booking_scope');
  }
  return `bookings/${type}/${assetId}/${bookingId}`;
}

function matchesBookingPath(b: any, path: string): boolean {
  const [,type,assetId,bookingId] = path.split('/');
  return b?.assetType === type && b.assetId === assetId && b.id === bookingId;
}
const isPilot = (b: any) => b?.platformRental?.mode === 'test' && b.platformRental.namespace === stripeTestNamespace();
const reportWindow = 24 * hour;
const fail = (status: number, message: string) => Object.assign(new Error(message), {status});
const closed = (b: any) => ['cancelled', 'rejected'].includes(b.status) || cancellationBlocksPayment(b);
const minor = (b: any) => Math.round(Number(b.rentalAmount) * 100);
const deadline = (b: any) => b.platformRental.handoverV1
  ? Date.parse(b.startAt) + 2 * hour
  : Date.parse(b.endAt) + reportWindow;

export function eligibleForHandoverTransfer(b: any, now: number): boolean {
  const flow = b.platformRental;
  return b.status === 'confirmed' && !closed(b) && flow?.state === 'captured' &&
    Number.isFinite(flow.handoverAt) && now >= flow.handoverAt + reportWindow &&
    (!flow.incident || flow.transferApproved === true);
}

export function platformRentalPilot(startAt: string, endAt: string, handover = false): boolean {
  const duration = Date.parse(endAt) - Date.parse(startAt);
  return process.env.STRIPE_PLATFORM_RENTAL_PILOT === 'true' &&
    ownerStripeTestMode() && Number.isFinite(duration) && duration > 0 && (handover || duration <= 48 * hour);
}

export function eligibleForPlatformCapture(b: any, now: number): boolean {
  const flow = b.platformRental;
  if (flow?.handoverV1) {
    return b.status === 'confirmed' && !closed(b) && flow.state === 'authorized' &&
      Number.isFinite(flow.handoverAt) && !flow.incident && now < flow.captureBefore;
  }
  return b.status === 'confirmed' && !closed(b) && flow?.state === 'authorized' &&
    (b.platformRental.resolution?.action === 'capture' ||
      (!!b.platformRental.completedByCustomerAt && !b.platformRental.incident)) &&
    now >= deadline(b) && now < b.platformRental.captureBefore;
}

export class PlatformRentalPayment {
  constructor(private store: FirebaseService, private stripe: Stripe) {}

  private async booking(req: Request) {
    if (!ownerStripeTestMode()) throw fail(404, 'platform_payment_not_available');
    const uid = await requireUser(req, this.store);
    const path = this.bookingPath(req);
    const ref = this.store.db.ref(path);
    const booking = (await ref.once('value')).val();
    if (!matchesBookingPath(booking,path) || booking.customerId !== uid || !isPilot(booking)) throw fail(404, 'booking_not_found');
    return {ref, booking, uid};
  }

  private bookingPath(req: Request): string {
    return platformRentalBookingPath(req.query.type ?? 'car', req.params.assetId, req.params.bookingId);
  }

  checkout = async (req: Request, res: Response) => {
    const {ref, booking: b, uid} = await this.booking(req);
    const now = Date.now(), start = Date.parse(b.startAt);
    const existing = b.platformRental;
    if (closed(b) || !b.workflow?.adminApproved || now < start - 24 * hour ||
        now >= start - 30 * 60000 || existing.incident ||
        !['awaiting_authorization', 'checkout'].includes(existing.state)) {
      throw fail(409, 'rental_authorization_not_available');
    }
    if (!Number.isSafeInteger(minor(b)) || minor(b) <= 0) throw fail(409, 'invalid_amount');
    const asset = await findAsset(this.store, b.assetId, b.assetType);
    const owner = (await this.store.db.ref(`owners/${b.ownerId}`).once('value')).val();
    if (asset?.ownerId !== b.ownerId || owner?.uid !== b.ownerId) throw fail(409, 'booking_owner_changed_review_required');
    const accountId = ownerStripeAccountId(owner);
    if (!accountId) throw fail(409, 'owner_stripe_test_not_connected');
    const account = await this.stripe.accounts.retrieve(accountId);
    assertOwnerTestAccount(account, b.ownerId);
    if (account.capabilities?.transfers !== 'active') throw fail(409, 'owner_stripe_transfers_not_enabled');

    const origin = new URL(process.env.FRONTEND_URL || '');
    const returnUrl = new URL(`/${b.assetType}/${b.assetId}/my-bookings`, origin);
    returnUrl.searchParams.set('bookingId', b.id);
    // Persist all parameters before creating a session so a retry uses the same Stripe idempotency key.
    const proposed = {attempt: randomUUID(), expiresAt: Math.floor(now / 1000) + 3600, accountId, returnUrl: returnUrl.href};
    const locked = await updateExisting(ref, current => {
      const flow = current.platformRental;
      if (current.customerId !== uid || current.ownerId !== b.ownerId || closed(current) ||
          current.startAt !== b.startAt || current.endAt !== b.endAt || minor(current) !== minor(b) ||
          !current.workflow?.adminApproved || flow?.incident || !['awaiting_authorization', 'checkout'].includes(flow?.state)) return;
      if (flow.checkout?.accountId && flow.checkout.accountId !== accountId) return;
      return {...current, paymentCheckoutStartedAt: current.paymentCheckoutStartedAt || new Date(now).toISOString(),
        platformRental:{...flow, state:'checkout', checkout: flow.checkout || proposed}};
    });
    if (!locked.committed) throw fail(409, 'booking_changed_reload_required');
    const flow = locked.snapshot.val().platformRental;
    const c = flow.checkout;
    if (c.expiresAt <= Math.floor(now / 1000)) throw fail(409, 'rental_authorization_expired');
    const metadata = {
      platformRentalAttempt:c.attempt, bookingId:String(b.id), ownerId:String(b.ownerId),
      ...(b.assetType !== 'car' ? {assetType:b.assetType, assetId:b.assetId} : {}),
    };
    const session = c.sessionId ? await this.stripe.checkout.sessions.retrieve(c.sessionId) :
      await this.stripe.checkout.sessions.create({
        mode:'payment', payment_method_types:['card'], expires_at:c.expiresAt,
        success_url:c.returnUrl, cancel_url:c.returnUrl, metadata,
        line_items:[{quantity:1, price_data:{currency:String(b.currency).toLowerCase(),unit_amount:minor(b),
          product_data:{name:'GoDirect — Autorisation de la location'}}}],
        payment_intent_data:{capture_method:'manual', transfer_group:`gd_rental_${c.attempt}`,metadata},
      }, {idempotencyKey:`gd-rental-checkout-${c.attempt}`});
    await updateExisting(ref, current => {
      if (current.platformRental?.checkout?.attempt !== c.attempt) return;
      return {...current,platformRental:{...current.platformRental,checkout:{...c,sessionId:session.id}}};
    });
    if (session.status !== 'open' || !session.url) throw fail(409, 'rental_authorization_processing');
    res.setHeader('Cache-Control', 'no-store');
    return res.json({url:session.url});
  };

  report = async (req: Request, res: Response) => {
    const {ref, uid} = await this.booking(req);
    const action = req.body?.action;
    if (action !== 'completed' && action !== 'incident') throw fail(400, 'invalid_rental_report');
    const now = Date.now();
    const result = await updateExisting(ref, b => {
      const flow = b.platformRental;
      if (flow?.handoverV1) {
        if (b.customerId !== uid || closed(b) || now < Date.parse(b.startAt)) return;
        if (action === 'incident' && ['authorized','capturing','captured'].includes(flow.state) && !flow.incident) {
          return {...b,platformRental:{...flow,incident:{reportedBy:uid,at:now}}};
        }
        if (action === 'completed' && b.status === 'confirmed' && flow.state === 'authorized' &&
            !flow.incident && !flow.handoverAt && now < flow.captureBefore) {
          return {...b,platformRental:{...flow,handoverAt:now}};
        }
        return;
      }
      if (b.customerId !== uid || closed(b) || flow?.state !== 'authorized' ||
          flow.incident || flow.resolution || now < Date.parse(action === 'completed' ? b.endAt : b.startAt)) return;
      return {...b,platformRental:{...flow,...(action === 'incident' ?
        {incident:{reportedBy:uid,at:now}} : {completedByCustomerAt:now})}};
    });
    if (!result.committed) throw fail(409, 'rental_report_not_available');
    return res.json({ok:true});
  };

  resolve = async (req: Request, res: Response) => {
    if (!ownerStripeTestMode()) throw fail(404, 'platform_payment_not_available');
    const uid = await requireUser(req, this.store);
    const profile = (await this.store.db.ref(`backendusers/${uid}`).once('value')).val();
    if (!platformAdministrator({uid},profile)) throw fail(403, 'platform_admin_required');
    const action = req.body?.action;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    if (!['capture','release'].includes(action) || !note || note.length > 1000) throw fail(400, 'invalid_rental_resolution');
    const now = Date.now();
    const path = this.bookingPath(req);
    const result = await updateExisting(this.store.db.ref(path), b => {
      if (!matchesBookingPath(b,path)) return;
      const flow = b.platformRental;
      if (isPilot(b) && flow.handoverV1) {
        if (closed(b) || now < Date.parse(b.startAt)) return;
        const review = {action,note,at:now,by:uid};
        if (flow.state === 'captured' && flow.incident && action === 'capture') {
          return {...b,platformRental:{...flow,transferApproved:true,transferReview:review}};
        }
        if (flow.state === 'captured' && flow.incident && action === 'release') {
          return {...b,platformRental:{...flow,state:'refunding',transferReview:review}};
        }
        if (flow.state !== 'authorized' || now >= flow.captureBefore) return;
        if (action === 'release') return {...b,platformRental:{...flow,state:'releasing',handoverReview:review}};
        if (!flow.handoverAt && !flow.incident) {
          return {...b,platformRental:{...flow,handoverAt:now,handoverReview:review}};
        }
        return;
      }
      if (!isPilot(b) || flow.state !== 'authorized' || closed(b) ||
          now < Date.parse(action === 'capture' ? b.endAt : b.startAt) || now >= flow.captureBefore || flow.resolution) return;
      return {...b,platformRental:{...flow,resolution:{action,note,at:now,by:uid},
        ...(action === 'release' ? {state:'releasing'} : {})}};
    });
    if (!result.committed) throw fail(409, 'rental_resolution_not_available');
    return res.json({ok:true});
  };

  start() {
    const test=ownerStripeTestMode();
    const liveAsset=process.env.STRIPE_BOOKING_OFFER_LIVE_ASSET_ID;
    if (!test && !isLiveBookingOfferTest(liveAsset)) return;
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        for (const type of rentalTypes) {
          await this.reconcileType(type,test?undefined:liveAsset);
        }
      } catch {
        console.warn('[Stripe] Platform rental reconciliation unavailable');
      } finally {
        running = false;
      }
    };
    void tick();
    setInterval(() => void tick(), 60000).unref();
  }

  private async reconcileType(type: typeof rentalTypes[number], scopedAsset?:string) {
    const snapshot=await this.store.db.ref(scopedAsset?`bookings/${type}/${scopedAsset}`:`bookings/${type}`).once('value');
    const assets=scopedAsset?{[scopedAsset]:snapshot.val()}:snapshot.val()||{};
    for (const [assetId, bookings] of Object.entries<any>(assets)) {
      for (const [bookingId, b] of Object.entries<any>(bookings || {})) {
        if (b?.acceptedOffer) {
          try {
            const path=platformRentalBookingPath(type,assetId,bookingId);
            if(matchesBookingPath(b,path)){
              const ref=this.store.db.ref(path);
              await this.reconcileOffer(ref,b);
              if(b.gdBalancePlatform===true)await this.releasePrepaidBalance(ref,b);
            }
          } catch { console.warn('[Stripe] Offer transfer needs reconciliation',type,bookingId); }
          continue;
        }
        if (scopedAsset || !isPilot(b) || !['checkout','authorized','releasing','capturing','captured','transferring','refunding'].includes(b.platformRental.state)) continue;
        try {
          const path = platformRentalBookingPath(type,assetId,bookingId);
          if (!matchesBookingPath(b,path)) continue;
          await this.advance(this.store.db.ref(path), b);
        } catch {
          console.warn('[Stripe] Platform rental needs reconciliation', type, bookingId);
        }
      }
    }
  }

  // Only release a prepaid balance once the original booking transfer has cleared its own checks.
  private async releasePrepaidBalance(ref: ReturnType<FirebaseService['db']['ref']>, b:any) {
    const id=b.workflow?.balancePaidProof?.intentId, destination=b.acceptedOffer?.payoutAccount;
    const path=platformRentalBookingPath(b.assetType,b.assetId,b.id);
    const eligible=(v:any)=>v&&matchesBookingPath(v,path)&&v.ownerId===b.ownerId&&v.customerId===b.customerId&&
      ownerStripeTestMode()&&v.stripeMode==='test'&&v.gdBalancePlatform===true&&v.platformBookingFee===true&&
      ['confirmed','completed'].includes(v.status)&&!closed(v)&&!v.gdPayoutHold&&!v.financialReviewRequired&&
      v.acceptedOffer?.state==='transferred'&&Number.isFinite(v.acceptedOffer.handoverAt)&&!v.acceptedOffer.incident&&
      !!destination&&v.acceptedOffer.payoutAccount===destination&&v.workflow?.adminApproved===true&&v.workflow.depositPaid&&
      v.workflow.balancePaid===true&&v.workflow.balancePaidProof?.accountId===PLATFORM_BOOKING_ACCOUNT&&
      !!id&&v.workflow.balancePaidProof.intentId===id&&v.workflow.balancePaidProof.kind==='balance'&&
      v.plan?.online>0&&v.plan.online===b.plan.online&&v.plan.online===Math.round(v.balanceAmount*100)&&
      v.currency===b.currency&&(!v.gdBalanceTransfer||v.gdBalanceTransfer.state==='transferring'&&v.gdBalanceTransfer.intentId===id);
    if(!eligible(b))return;
    const owner=(await this.store.db.ref('owners/'+b.ownerId).once('value')).val();
    const asset=await findAsset(this.store,b.assetId,b.assetType);
    if(asset?.ownerId!==b.ownerId||owner?.uid!==b.ownerId||ownerStripeAccountId(owner)!==destination)return;
    const account=await this.stripe.accounts.retrieve(destination);
    assertOwnerTestAccount(account,b.ownerId);
    if(account.capabilities?.transfers!=='active')return;
    const pi=await this.stripe.paymentIntents.retrieve(id,{expand:['latest_charge.balance_transaction']});
    const m=pi.metadata,charge=pi.latest_charge;
    if(pi.id!==id||pi.livemode||pi.status!=='succeeded'||pi.amount_received!==b.plan.online||
       pi.currency!==String(b.currency).toLowerCase()||m?.kind!=='balance'||m.gdBalancePlatform!=='1'||
       m.platform!=='godirect'||m.paymentScope!=='platform_booking'||m.bookingPath!==path||
       m.bookingId!==b.id||m.ownerId!==b.ownerId||m.assetId!==b.assetId||
       !charge||typeof charge==='string'||!charge.captured||charge.disputed||charge.amount_refunded)return;
    const net=offerSettlementAmounts(pi,{upfront:b.plan.online});
    if(!net||net.ownerTransferMinor<=0)return;
    const group='gd-balance-'+id, amount=net.ownerTransferMinor;
    const claimed=await updateExisting(ref,v=>{
      if(!eligible(v))return;
      return {...v,gdBalanceTransfer:{state:'transferring',intentId:id,...net},
        checkoutOperations:{...v.checkoutOperations,gdBalanceTransfer:true}};
    });
    if(!claimed.committed)return;
    const found=await this.stripe.transfers.list({transfer_group:group,limit:2});
    const existing=found.data[0];
    if(found.data.length>1||existing&&(existing.destination!==destination||existing.amount!==amount||
       existing.currency!==pi.currency||existing.source_transaction!==charge.id||existing.reversed||existing.amount_reversed))
      throw fail(409,'rental_transfer_scope_mismatch');
    const sent=existing||await this.stripe.transfers.create({amount,currency:pi.currency,destination,
      source_transaction:charge.id,transfer_group:group},{idempotencyKey:group});
    await updateExisting(ref,v=>{
      if(v.gdBalanceTransfer?.state!=='transferring'||v.gdBalanceTransfer.intentId!==id)return;
      const checkoutOperations={...v.checkoutOperations};
      delete checkoutOperations.gdBalanceTransfer;
      return {...v,checkoutOperations,gdBalanceTransfer:{...v.gdBalanceTransfer,state:'transferred',transferId:sent.id}};
    });
  }

  private async reconcileOffer(ref: ReturnType<FirebaseService['db']['ref']>, b:any) {
    const eligible=(current:any)=>{
      if(current.gdPayoutHold===true&&current.acceptedOffer?.state==='paid')return false;
      const offer=current.acceptedOffer;
      const live=isLiveBookingOfferTest(current.assetId);
      return (current.stripeMode==='test'?ownerStripeTestMode():current.stripeMode==='live'&&live)&&current.status==='confirmed'&&!closed(current)&&
        !offer?.incident&&Number.isFinite(offer?.handoverAt)&&(offerFastTrackEnabled(current)||Date.now()>=offer.handoverAt+24*hour)&&
        Number(current.rentalAmount)>0&&offer?.paidIntentId===current.workflow?.depositPaidProof?.intentId&&
        ['paid','transferring'].includes(offer?.state);
    };
    if(!eligible(b))return;
    const flow=b.acceptedOffer;
    const owner=(await this.store.db.ref(`owners/${b.ownerId}`).once('value')).val();
    const asset=await findAsset(this.store,b.assetId,b.assetType);
    if(asset?.ownerId!==b.ownerId||owner?.uid!==b.ownerId||ownerStripeAccountId(owner)!==flow.payoutAccount)return;
    const account=await this.stripe.accounts.retrieve(flow.payoutAccount);
    if(b.stripeMode==='test')assertOwnerTestAccount(account,b.ownerId);
    if(account.capabilities?.transfers!=='active')return;
    const intent=await this.stripe.paymentIntents.retrieve(flow.paidIntentId,{expand:['latest_charge.balance_transaction']});
    const charge=intent.latest_charge as Stripe.Charge|null;
    if(intent.livemode!==(b.stripeMode==='live')||intent.status!=='succeeded'||intent.metadata?.bookingId!==b.id||
      intent.metadata?.assetId!==b.assetId||intent.metadata?.ownerId!==b.ownerId||intent.metadata?.combinedBookingOffer!=='1'||
      intent.amount_received!==(b.plan?.atBooking??Math.round((Number(b.rentalAmount)+Number(b.bookingDeposit))*100))||
      intent.currency!==String(b.currency).toLowerCase()||!charge||charge.disputed||charge.amount_refunded)return;
    const group=`gd-offer-${intent.id}`;
    const transfers=await this.stripe.transfers.list({transfer_group:group,limit:2});
    const existing=transfers.data[0];
    const amounts=offerSettlementAmounts(intent,b.plan);
    if(!amounts)return;
    const calculatedMinor=amounts.ownerTransferMinor;
    // Finish recording legacy transfers if Stripe accepted them before this rule was deployed.
    const expectedMinor=flow.ownerTransferMinor??(existing&&flow.state==='transferring'&&existing.amount===minor(b)?existing.amount:calculatedMinor);
    if(transfers.data.length>1||(existing&&(existing.destination!==flow.payoutAccount||existing.amount!==expectedMinor||
      existing.currency!==intent.currency||existing.source_transaction!==charge.id||existing.reversed||existing.amount_reversed>0)))
      throw fail(409,'rental_transfer_scope_mismatch');
    const claimed=await updateExisting(ref,current=>{
      const offer=current.acceptedOffer;
      if(!eligible(current)||offer.paidIntentId!==intent.id||offer.payoutAccount!==flow.payoutAccount||
          (offer.ownerTransferMinor!==undefined&&offer.ownerTransferMinor!==expectedMinor))return;
      return {...current,acceptedOffer:{...offer,state:'transferring',ownerTransferMinor:expectedMinor,stripeFeeMinor:amounts.stripeFeeMinor},
        checkoutOperations:{...current.checkoutOperations,offerTransfer:true}};
    });
    if(!claimed.committed)return;
    const transfer=existing||(expectedMinor>0?await this.stripe.transfers.create({amount:expectedMinor,currency:intent.currency,
      destination:flow.payoutAccount,source_transaction:charge.id,transfer_group:group},
      {idempotencyKey:group}):null);
    await updateExisting(ref,current=>{
      if(current.acceptedOffer?.state!=='transferring'||current.acceptedOffer.paidIntentId!==intent.id)return;
      const checkoutOperations={...current.checkoutOperations};
      delete checkoutOperations.offerTransfer;
      return {...current,checkoutOperations,acceptedOffer:{...current.acceptedOffer,state:'transferred',...(transfer?{transferId:transfer.id}:{})}};
    });
  }

  private async advance(ref: ReturnType<FirebaseService['db']['ref']>, b: any) {
    const flow = b.platformRental;
    const checkout = flow.checkout;
    if (!checkout?.sessionId) return;
    const session = await this.stripe.checkout.sessions.retrieve(checkout.sessionId, {expand:['payment_intent.latest_charge']});
    const intent = session.payment_intent as Stripe.PaymentIntent | null;
    const charge = intent?.latest_charge as Stripe.Charge | null;
    const now = Date.now();
    if (session.status === 'expired' && (!intent || ['requires_payment_method','requires_confirmation'].includes(intent.status))) {
      await this.transition(ref,b,'expired');
      return;
    }
    if (!intent) return;
    if (intent.livemode || intent.metadata.platformRentalAttempt !== checkout.attempt ||
        intent.metadata.bookingId !== b.id || intent.metadata.ownerId !== b.ownerId ||
        (b.assetType !== 'car' && (intent.metadata.assetType !== b.assetType || intent.metadata.assetId !== b.assetId)) ||
        intent.amount !== minor(b) || intent.currency !== String(b.currency).toLowerCase() ||
        intent.capture_method !== 'manual') throw fail(409,'rental_payment_scope_mismatch');
    const captureBefore = Number(charge?.payment_method_details?.card?.capture_before || 0) * 1000;
    if (intent.status === 'canceled') {
      await this.transition(ref,b,flow.state === 'releasing' ? 'released' : 'expired');
      return;
    }
    if (flow.state === 'releasing' && intent.status === 'requires_capture') {
      await this.release(ref,b,intent.id);
      return;
    }
    if (intent.status === 'requires_capture' &&
        (closed(b) || captureBefore <= deadline(b) || Number(charge?.created || 0) * 1000 >= Date.parse(b.startAt))) {
      // Claim cancellation on the same booking before releasing the Stripe authorization.
      if (flow.state === 'capturing') return;
      if (!(await this.transition(ref,b,'releasing')).committed) return;
      await this.release(ref,b,intent.id);
      return;
    }
    if (flow.state === 'checkout' && intent.status === 'requires_capture') {
      await this.transition(ref,b,'authorized',{captureBefore});
      return;
    }
    if (eligibleForPlatformCapture(b,now)) {
      const locked = await this.transition(ref,b,'capturing',{},current => eligibleForPlatformCapture(current,Date.now()));
      if (!locked.committed) return;
      b = locked.snapshot.val();
    }
    if (b.platformRental.state === 'capturing' && !closed(b) && intent.status === 'requires_capture' && now < captureBefore) {
      await this.stripe.paymentIntents.capture(intent.id,{amount_to_capture:minor(b)},
        {idempotencyKey:`gd-rental-capture-${checkout.attempt}`});
      return;
    }
    if (!['capturing','captured','transferring','refunding'].includes(b.platformRental.state) || intent.status !== 'succeeded' || !charge ||
        charge.disputed || charge.amount_refunded || intent.amount_received !== minor(b)) return;
    if (b.platformRental.state === 'capturing') {
      const saved = await this.transition(ref,b,'captured');
      if (!saved.committed) return;
      b = saved.snapshot.val();
    }
    if (closed(b)) return;
    const asset = await findAsset(this.store,b.assetId,b.assetType);
    if (asset?.ownerId !== b.ownerId) throw fail(409,'booking_owner_changed_review_required');
    const owner = (await this.store.db.ref(`owners/${b.ownerId}`).once('value')).val();
    if (owner?.uid !== b.ownerId || ownerStripeAccountId(owner) !== checkout.accountId) throw fail(409,'booking_owner_changed_review_required');
    const account = await this.stripe.accounts.retrieve(checkout.accountId);
    assertOwnerTestAccount(account,b.ownerId);
    if (account.capabilities?.transfers !== 'active') throw fail(409,'owner_stripe_transfers_not_enabled');
    if (b.platformRental.handoverV1 && b.platformRental.state !== 'transferring') {
      const locked = await this.transition(ref,b,'transferring',{},current => eligibleForHandoverTransfer(current,Date.now()));
      if (!locked.committed) return;
      b = locked.snapshot.val();
    }
    const group = `gd_rental_${checkout.attempt}`;
    const transfers = await this.stripe.transfers.list({transfer_group:group,limit:2});
    const existing = transfers.data[0];
    if (transfers.data.length > 1 || (existing && (existing.destination !== checkout.accountId ||
        existing.amount !== minor(b) || existing.currency !== intent.currency || existing.source_transaction !== charge.id || existing.reversed))) {
      throw fail(409,'rental_transfer_scope_mismatch');
    }
    const transfer = existing || await this.stripe.transfers.create({
      amount:minor(b), currency:intent.currency, destination:checkout.accountId,
      source_transaction:charge.id, transfer_group:group, metadata:{bookingId:String(b.id)},
    },{idempotencyKey:`gd-rental-transfer-${checkout.attempt}`});
    await this.transition(ref,b,'transferred',{transferId:transfer.id});
  }

  private async release(ref: ReturnType<FirebaseService['db']['ref']>, b: any, intentId: string) {
    await this.stripe.paymentIntents.cancel(intentId, {}, {idempotencyKey:`gd-rental-release-${b.platformRental.checkout.attempt}`});
    await this.transition(ref,{...b,platformRental:{...b.platformRental,state:'releasing'}},'released');
  }

  private transition(ref: ReturnType<FirebaseService['db']['ref']>, b: any, state: string,
    updates: Record<string, unknown> = {}, guard: (b: any) => boolean = () => true) {
    return updateExisting(ref, current => {
      const previous = current.platformRental;
      if (previous?.checkout?.attempt !== b.platformRental.checkout.attempt ||
          previous.state !== b.platformRental.state || !guard(current)) return;
      const operations = {...current.checkoutOperations};
      if (state === 'capturing') operations.platformRentalCapture = true;
      if (['transferred','expired','released','refunded'].includes(state)) delete operations.platformRentalCapture;
      return advanceReservation({...current, checkoutOperations:operations,
        ...(state === 'transferred' && !previous.handoverV1 ? {status:'completed'} : {}),
        ...(state === 'refunded' ? {status:'cancelled'} : {}),
        ...(previous.handoverV1 && state === 'transferred' ? {workflow:{...current.workflow,balancePaid:true}} : {}),
        platformRental:{...previous,...updates,state}});

    });
  }
}
