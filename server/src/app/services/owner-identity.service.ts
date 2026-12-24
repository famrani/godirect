import {updateExisting} from './existing-transaction.js';
import {randomUUID} from 'node:crypto';
import type {Request, Response} from 'express';
import Stripe from 'stripe';
import type {FirebaseService} from './firebase.service.js';
import {stripeReturnOrigin} from './stripe-return-origin.js';

const purpose = 'godirect-owner-identity';
const fail = (status: number, message: string) => Object.assign(new Error(message), {status});
const secretKey = () => process.env.STRIPE_IDENTITY_SECRET_KEY || process.env.STRIPE_SECRET_KEY || '';
const mode = () => /^(sk|rk)_live_/.test(secretKey()) ? 'live' : 'test';
export const ownerIdentityPath = (uid: string) => `ownerIdentityVerifications/${mode()}/${uid}`;
export const gdIdGatePath=()=> 'gdIdentityWaivers/'+mode();
export function gdIdGate(root:any,uid:string):boolean{
  return root?.gdIdentityWaivers?.[mode()]?.[uid]?.active===true;
}
export async function gdWaived(store:FirebaseService,uid:string):Promise<boolean>{
  return (await store.db.ref(gdIdGatePath()+'/'+uid+'/active').once('value')).val()===true;
}
export function ownerIdentityRecord(root: any, uid: string) {
  return root?.ownerIdentityVerifications?.[mode()]?.[uid];
}
export function identityVerified(record: any): boolean {
  return record?.status === 'verified' && typeof record.sessionId === 'string';
}

const normalizeName = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().trim().replace(/\s+/g, ' ');
const normalizePhone = (value: string) => value.replace(/[\s().-]/g, '');

export interface OwnerPublicationEvidence {
  gd8SimulatedName?:boolean;
  documentFirst?:string;
  documentLast?:string;
  disabled?:boolean;
  sessionId?: string;
  firstName?: string;
  lastName?: string;
  emailVerified: boolean;
  phoneNumber?: string;
}

export function ownerPublicationChecks(evidence: OwnerPublicationEvidence, profile: any, identity: any) {
  const firstName=normalizeName(String(profile?.firstname||profile?.firstName||''));
  const lastName=normalizeName(String(profile?.lastname||profile?.lastName||''));
  const phone=normalizePhone(String(profile?.phone||''));
  return {
    nameVerified: identityVerified(identity) && !!evidence.sessionId && evidence.sessionId===identity.sessionId &&
      !!firstName && !!lastName && ((firstName===evidence.firstName && lastName===evidence.lastName) ||
        (evidence.gd8SimulatedName===true && !evidence.disabled)),
    emailVerified: evidence.emailVerified,
    phoneVerified: /^\+[1-9]\d{7,14}$/.test(phone) && phone===evidence.phoneNumber,
  };
}

export function gdPublishChecks(evidence:OwnerPublicationEvidence,profile:any,identity:any,waived:boolean){
 const checks=ownerPublicationChecks(evidence,profile,identity);
 return {...checks,nameVerified:!evidence.disabled&&(checks.nameVerified||waived)};
}
export function gdCanCreate(root:any,uid:string,evidence:OwnerPublicationEvidence){
 return !evidence.disabled && (gdIdGate(root,uid)||ownerPublicationChecks(evidence,root.backendusers?.[uid],ownerIdentityRecord(root,uid)).nameVerified);
}
export class OwnerIdentityService {
  constructor(private store: FirebaseService) {}

  private async user(req: Request) {
    const token = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''))?.[1];
    if (!token) throw fail(401, 'authentication_required');
    try {
      return await this.store.auth.verifyIdToken(token, true);
    } catch {
      throw fail(401, 'authentication_required');
    }
  }

  async publicationEvidence(uid: string, record?: any): Promise<OwnerPublicationEvidence> {
    const [account, identity] = await Promise.all([
      this.store.auth.getUser(uid),
      record === undefined ? this.store.db.ref(ownerIdentityPath(uid)).once('value').then(s=>s.val()) : record,
    ]);
    const evidence: OwnerPublicationEvidence = {
      disabled:account.disabled===true,
      emailVerified: !account.disabled && !!account.email && account.emailVerified,
      phoneNumber: account.disabled ? undefined : account.phoneNumber,
    };
    if (account.disabled || !identityVerified(identity) || !secretKey()) return evidence;
    try {
      const stripe = new Stripe(secretKey());
      const session = await this.stripeRequest('retrieve', stripe.identity.verificationSessions.retrieve(
        identity.sessionId, {expand: ['verified_outputs']},
      ));
      this.assertSession(session, uid, identity.requestId);
      const output=session.verified_outputs;
      if(session.status==='verified' && output?.first_name && output?.last_name){
        evidence.sessionId=session.id;
        // QA only. Keep the actual Stripe outputs separate from the profile.
        evidence.gd8SimulatedName=process.env.GD_IDENTITY_TEST_PROFILE==='true' &&
          process.env.STRIPE_OWNER_MODE==='test' &&
          process.env.FIREBASE_DATABASE_URL==='https://ailla-poc-europe.europe-west1.firebasedatabase.app' &&
          /^(sk|rk)_test_/.test(secretKey()) && session.livemode===false &&
          !!identity.requestId && session.id===identity.sessionId &&
          normalizeName(output.first_name)==='jenny' && normalizeName(output.last_name)==='rosen';
        evidence.documentFirst=output.first_name;
        evidence.documentLast=output.last_name;
        evidence.firstName=normalizeName(output.first_name);
        evidence.lastName=normalizeName(output.last_name);
      }
    } catch {
      // A revoked, redacted, or inaccessible result cannot authorize publication.
    }
    return evidence;
  }

  status = async (req: Request, res: Response) => {
    const user = await this.user(req);
    const ref = this.store.db.ref(ownerIdentityPath(user.uid));
    let record = (await ref.once('value')).val();
    const key = secretKey();
    if (key && record?.sessionId && record.requestId &&
        !identityVerified(record) && record.status !== 'canceled') {
      try {
        const stripe = new Stripe(key, {timeout: 5000, maxNetworkRetries: 0});
        const session = await this.stripeRequest('retrieve',
          stripe.identity.verificationSessions.retrieve(record.sessionId));
        this.assertSession(session, user.uid, record.requestId);
        if (session.status !== record.status) {
          await this.recordStatus(session, user.uid, record.requestId);
        }
        // Read the committed state, including any webhook that ran concurrently.
        record = (await ref.once('value')).val();
      } catch {
        // Keep the stored state if Stripe is unavailable or the session cannot be authenticated.
      }
    }
    const [evidence, profile] = await Promise.all([
      this.publicationEvidence(user.uid, record),
      this.store.db.ref(`backendusers/${user.uid}`).once('value'),
    ]);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      waived: await gdWaived(this.store,user.uid),
      gd8SimulatedName:evidence.gd8SimulatedName===true,
      documentFirst:evidence.gd8SimulatedName?'':evidence.documentFirst||'',
      documentLast:evidence.gd8SimulatedName?'':evidence.documentLast||'',
      checks: ownerPublicationChecks(evidence, profile.val(), record),
      status: identityVerified(record) ? 'verified' : record?.status || 'not_started',
      available: !!(secretKey() && process.env.FRONTEND_URL && process.env.STRIPE_IDENTITY_WEBHOOK_SECRET),
    });
  };

  start = async (req: Request, res: Response) => {
    const user = await this.user(req);
    const key = secretKey();
    const configured = process.env.FRONTEND_URL;
    if (!key || !configured || !process.env.STRIPE_IDENTITY_WEBHOOK_SECRET) {
      throw fail(503, 'owner_identity_unavailable');
    }

    const stripe = new Stripe(key);
    const origin = await stripeReturnOrigin(this.store, user.uid, req.get('origin') || configured, configured);
    const context = req.body?.context;
    const returnPath = context === 'profile' ? (req.body?.gdGuide===true?'/account/profile?gdGuide=identity':'/account/profile') :
      context === 'new_listing' ? '/owner/listings?create=1' : '/owner/listings?identity=return';
    const returnUrl = new URL(returnPath, origin).href;
    const ref = this.store.db.ref(ownerIdentityPath(user.uid));
    const previous = (await ref.once('value')).val();
    if (identityVerified(previous)) return res.json({status: 'verified'});

    if (previous?.sessionId) {
      const session = await this.stripeRequest('retrieve', stripe.identity.verificationSessions.retrieve(previous.sessionId));
      this.assertSession(session, user.uid, previous.requestId);
      if (session.status !== 'canceled') {
        await this.recordStatus(session, user.uid, previous.requestId);
        return this.sendSession(res, session);
      }
    }

    const requestId = randomUUID();
    const result = await ref.transaction(current => {
      if (identityVerified(current)) return;
      if (current?.sessionId && current.sessionId !== previous?.sessionId) return;
      if (!current?.sessionId && current?.requestId && current.createdAt > Date.now() - 23 * 3600000) {
        return current;
      }
      return {requestId, returnUrl, createdAt: Date.now(), status: 'not_started'};
    });
    if (!result.committed) throw fail(409, 'owner_identity_refresh_required');
    let attempt = result.snapshot.val();
    let session: Stripe.Identity.VerificationSession;
    try {
      session = await this.createSession(stripe, user.uid, attempt);
    } catch (error) {
      // Stripe can replay an explicit activation refusal for a reused key.
      // Keep the key for ambiguous failures, where a session might already exist.
      if (!(error instanceof Error) || error.name !== 'StripeIdentityApplicationRefused' ||
          attempt.requestId !== previous?.requestId) throw error;

      const retryId = randomUUID();
      const retry = await updateExisting(ref, current => {
        if (current.requestId !== attempt.requestId || current.sessionId ||
            identityVerified(current)) return;
        return {requestId: retryId, returnUrl, createdAt: Date.now(), status: 'not_started'};
      });
      if (!retry.committed) throw fail(409, 'owner_identity_refresh_required');
      attempt = retry.snapshot.val();
      session = await this.createSession(stripe, user.uid, attempt);
    }
    this.assertSession(session, user.uid, attempt.requestId);
    await this.recordStatus(session, user.uid, attempt.requestId);
    return this.sendSession(res, session);
  };

  private createSession(stripe: Stripe, uid: string, attempt: {requestId: string; returnUrl: string}) {
    return this.stripeRequest('create', stripe.identity.verificationSessions.create({
      type: 'document',
      options: {document: {require_matching_selfie: true}},
      metadata: {purpose, ownerUid: uid, requestId: attempt.requestId},
      return_url: attempt.returnUrl,
    }, {idempotencyKey: `owner-identity-${attempt.requestId}`}));
  }

  private async stripeRequest<T>(operation: 'create' | 'retrieve', request: Promise<T>): Promise<T> {
    try {
      return await request;
    } catch (error) {
      // Keep vendor messages, request bodies and credentials out of application logs.
      const stripeError = error instanceof Stripe.errors.StripeError ? error : undefined;
      const safe = (value: string | undefined) =>
        value && /^[a-zA-Z0-9_]{1,100}$/.test(value) ? value : undefined;
      console.warn('[Stripe Identity] request failed', {
        operation,
        mode: mode(),
        type: safe(stripeError?.type),
        code: safe(stripeError?.code),
        status: stripeError?.statusCode,
        requestId: stripeError?.requestId?.startsWith('req_') ? safe(stripeError.requestId) : undefined,
      });
      const failure = fail(502, 'owner_identity_provider_unavailable');
      if (operation === 'create' && stripeError?.code === 'identity_api_invalid_application') {
        failure.name = 'StripeIdentityApplicationRefused';
      }
      throw failure;
    }
  }

  private sendSession(res: Response, session: Stripe.Identity.VerificationSession) {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      status: session.status,
      url: session.status === 'requires_input' ? session.url : null,
    });
  }

  private assertSession(session: Stripe.Identity.VerificationSession, uid: string, requestId: string) {
    if (session.livemode !== (mode() === 'live') || session.metadata?.purpose !== purpose ||
        session.metadata.ownerUid !== uid || session.metadata.requestId !== requestId ||
        session.type !== 'document' || session.options?.document?.require_matching_selfie !== true) {
      throw fail(409, 'owner_identity_session_mismatch');
    }
  }

  private async recordStatus(session: Stripe.Identity.VerificationSession, uid: string, requestId: string) {
    await this.store.db.ref(ownerIdentityPath(uid)).transaction(current => {
      if (current === null) return null;
      if (current.requestId !== requestId ||
          (current.sessionId && current.sessionId !== session.id) || identityVerified(current)) return;
      return {...current, sessionId: session.id, status: session.status, updatedAt: Date.now(),
        ...(session.status === 'verified' ? {verifiedAt: Date.now()} : {})};
    });
  }

  webhook = async (req: Request, res: Response) => {
    const key = secretKey();
    const secret = process.env.STRIPE_IDENTITY_WEBHOOK_SECRET;
    if (!key || !secret) throw fail(503, 'owner_identity_unavailable');
    const stripe = new Stripe(key);
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(req.body, req.get('stripe-signature') || '', secret);
    } catch {
      throw fail(400, 'invalid_stripe_signature');
    }
    const statuses = ['verified', 'processing', 'requires_input', 'canceled'];
    if (statuses.some(status => event.type === `identity.verification_session.${status}`)) {
      const payload = event.data.object as Stripe.Identity.VerificationSession;
      const {purpose: source, ownerUid, requestId} = payload.metadata || {};
      if (source === purpose && ownerUid && requestId && event.livemode === (mode() === 'live')) {
        const session = await this.stripeRequest('retrieve', stripe.identity.verificationSessions.retrieve(payload.id));
        this.assertSession(session, ownerUid, requestId);
        await this.recordStatus(session, ownerUid, requestId);
      }
    }
    return res.json({received: true});
  };
}
