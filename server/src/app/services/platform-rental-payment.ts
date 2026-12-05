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
const isPilot = (b: any) => b?.platformRental?.mode === 'test' && b.platformRental.namespace === stripeTestNamespace();
const reportWindow = 24 * hour;
const fail = (status: number, message: string) => Object.assign(new Error(message), {status});
const closed = (b: any) => ['cancelled', 'rejected'].includes(b.status) || cancellationBlocksPayment(b);
const minor = (b: any) => Math.round(Number(b.rentalAmount) * 100);
const deadline = (b: any) => Date.parse(b.endAt) + reportWindow;

export function platformRentalPilot(startAt: string, endAt: string): boolean {
  const duration = Date.parse(endAt) - Date.parse(startAt);
  return process.env.STRIPE_PLATFORM_RENTAL_PILOT === 'true' &&
    ownerStripeTestMode() && duration > 0 && duration <= 48 * hour;
}

export function eligibleForPlatformCapture(b: any, now: number): boolean {
  return b.status === 'confirmed' && !closed(b) && b.platformRental?.state === 'authorized' &&
    (b.platformRental.resolution?.action === 'capture' ||
      (!!b.platformRental.completedByCustomerAt && !b.platformRental.incident)) &&
    now >= deadline(b) && now < b.platformRental.captureBefore;
}

export class PlatformRentalPayment {
  constructor(private store: FirebaseService, private stripe: Stripe) {}

  private async booking(req: Request) {
    if (!ownerStripeTestMode()) throw fail(404, 'platform_payment_not_available');
    const uid = await requireUser(req, this.store);
    const ref = this.bookingRef(req);
    const booking = (await ref.once('value')).val();
    if (booking?.customerId !== uid || !isPilot(booking)) throw fail(404, 'booking_not_found');
    return {ref, booking, uid};
  }

  private bookingRef(req: Request) {
    const {assetId, bookingId} = req.params;
    if (![assetId, bookingId].every(value => typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value))) {
      throw fail(400, 'invalid_booking_scope');
    }
    return this.store.db.ref(`bookings/car/${assetId}/${bookingId}`);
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
    const asset = await findAsset(this.store, b.assetId, 'car');
    const owner = (await this.store.db.ref(`owners/${b.ownerId}`).once('value')).val();
    if (asset?.ownerId !== b.ownerId || owner?.uid !== b.ownerId) throw fail(409, 'booking_owner_changed_review_required');
    const accountId = ownerStripeAccountId(owner);
    if (!accountId) throw fail(409, 'owner_stripe_test_not_connected');
    const account = await this.stripe.accounts.retrieve(accountId);
    assertOwnerTestAccount(account, b.ownerId);
    if (account.capabilities?.transfers !== 'active') throw fail(409, 'owner_stripe_transfers_not_enabled');

    const origin = new URL(process.env.FRONTEND_URL || '');
    const returnUrl = new URL(`/car/${b.assetId}/my-bookings`, origin);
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
    const metadata = {platformRentalAttempt:c.attempt, bookingId:String(b.id), ownerId:String(b.ownerId)};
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
    const result = await updateExisting(this.bookingRef(req), b => {
      const flow = b.platformRental;
      if (!isPilot(b) || flow.state !== 'authorized' || closed(b) ||
          now < Date.parse(action === 'capture' ? b.endAt : b.startAt) || now >= flow.captureBefore || flow.resolution) return;
      return {...b,platformRental:{...flow,resolution:{action,note,at:now,by:uid},
        ...(action === 'release' ? {state:'releasing'} : {})}};
    });
    if (!result.committed) throw fail(409, 'rental_resolution_not_available');
    return res.json({ok:true});
  };

  start() {
    if (!ownerStripeTestMode()) return;
    let running = false;
    const tick = async () => {
      if (running) return;
      running = true;
      try {
        const cars = (await this.store.db.ref('bookings/car').once('value')).val() || {};
        for (const [assetId, bookings] of Object.entries<any>(cars)) {
          for (const [bookingId, b] of Object.entries<any>(bookings || {})) {
            if (!isPilot(b) || !['checkout','authorized','releasing','capturing','captured'].includes(b.platformRental.state)) continue;
            try {
              await this.advance(this.store.db.ref(`bookings/car/${assetId}/${bookingId}`), b);
            } catch {
              console.warn('[Stripe] Platform rental needs reconciliation', bookingId);
            }
          }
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
    if (!['capturing','captured'].includes(b.platformRental.state) || intent.status !== 'succeeded' || !charge ||
        charge.disputed || charge.amount_refunded || intent.amount_received !== minor(b)) return;
    if (b.platformRental.state === 'capturing') {
      const saved = await this.transition(ref,b,'captured');
      if (!saved.committed) return;
      b = saved.snapshot.val();
    }
    if (closed(b)) return;
    const asset = await findAsset(this.store,b.assetId,'car');
    if (asset?.ownerId !== b.ownerId) throw fail(409,'booking_owner_changed_review_required');
    const owner = (await this.store.db.ref(`owners/${b.ownerId}`).once('value')).val();
    if (owner?.uid !== b.ownerId || ownerStripeAccountId(owner) !== checkout.accountId) throw fail(409,'booking_owner_changed_review_required');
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
      if (['transferred','expired','released'].includes(state)) delete operations.platformRentalCapture;
      return advanceReservation({...current, checkoutOperations:operations,
        ...(state === 'transferred' ? {status:'completed'} : {}),
        platformRental:{...previous,...updates,state}});

    });
  }
}
