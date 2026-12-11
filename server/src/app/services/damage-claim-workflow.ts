const dayMs = 24 * 60 * 60 * 1000;

type ClaimStatus = 'awaiting_notification' | 'awaiting_response' | 'charge_approved' | 'closed';
type Closure = 'no_claim' | 'rejected' | 'charged' | 'charge_failed';
export interface DamageClaim {
  amountMinor: number;
  reason: string;
  evidenceIds: string[];
  status: ClaimStatus;
  reportedAt: number;
  notifiedAt?: number;
  respondBy?: number;
  response?: { text: string; at: number };
  decision?: { reason: string; at: number; by: string; amountMinor: number };
}

export interface DamageDeposit {
  returnedAt: number;
  reportBy: number;
  claim?: DamageClaim;
  closed?: { at: number; reason: Closure };
}

const fail = (code: string) => Object.assign(new Error(code), {status: 409});
const validateAmount = (value: number, cap: number) => {
  if (!Number.isSafeInteger(cap) || !Number.isSafeInteger(value) || value <= 0 || value > cap)
    throw fail('damage_amount_exceeds_limit');
};
const reviewReason = (reason: string) => {
  const clean = reason.trim();
  if (!clean || clean.length > 2000) throw fail('damage_reason_required');
  return clean;
};

export function recordDamageReturn(at: number): DamageDeposit {
  if (!Number.isSafeInteger(at) || at <= 0) throw fail('damage_return_time_invalid');
  return {returnedAt: at, reportBy: at + dayMs};
}

export function submitDamageClaim(deposit: DamageDeposit, amountMinor: number, cap: number,
  reason: string, evidenceIds: string[], now: number): DamageDeposit {
  if (deposit.closed || deposit.claim || now < deposit.returnedAt || now >= deposit.reportBy)
    throw fail('damage_report_window_closed');
  validateAmount(amountMinor, cap);
  if (!evidenceIds.length || evidenceIds.length > 10 || evidenceIds.some(id => !/^[-\w]{1,128}$/.test(id)))
    throw fail('damage_evidence_required');
  return {...deposit, claim: {amountMinor, reason: reviewReason(reason), evidenceIds: [...new Set(evidenceIds)],
    reportedAt: now, status: 'awaiting_notification'}};
}

export function recordDamageNotification(deposit: DamageDeposit, now: number): DamageDeposit {
  const claim = deposit.claim;
  if (deposit.closed || !claim || claim.status !== 'awaiting_notification' || now < claim.reportedAt)
    return deposit;
  return {...deposit, claim: {...claim, notifiedAt: now, respondBy: now + dayMs, status: 'awaiting_response'}};
}

export function respondToDamageClaim(deposit: DamageDeposit, text: string, now: number): DamageDeposit {
  const claim = deposit.claim;
  if (deposit.closed || claim?.status !== 'awaiting_response' || claim.respondBy === undefined || now >= claim.respondBy)
    throw fail('damage_response_window_closed');
  return {...deposit, claim: {...claim, response: {text: reviewReason(text), at: now}}};
}

/** Persist the decision atomically before attempting any Stripe charge. */
export function decideDamageClaim(deposit: DamageDeposit, amountMinor: number, remainingCap: number,
  reason: string, reviewerId: string, now: number): DamageDeposit {
  const claim = deposit.claim;
  if (deposit.closed || claim?.status !== 'awaiting_response' || claim.respondBy === undefined || now < claim.respondBy)
    throw fail('damage_review_unavailable');
  if (amountMinor !== 0) validateAmount(amountMinor, Math.min(remainingCap, claim.amountMinor));
  const decision = {amountMinor, reason: reviewReason(reason), by: reviewerId, at: now};
  return amountMinor === 0
    ? {...deposit, claim: {...claim, decision, status: 'closed'}, closed: {at: now, reason: 'rejected'}}
    : {...deposit, claim: {...claim, decision, status: 'charge_approved'}};
}

/** Call with a verified terminal Stripe outcome or an explicit GoDirect decision to abandon the charge. */
export function closeDamageCharge(deposit: DamageDeposit, outcome: 'charged' | 'charge_failed', now: number): DamageDeposit {
  const claim = deposit.claim;
  if (deposit.closed) return deposit;
  if (claim?.status !== 'charge_approved') throw fail('damage_charge_not_approved');
  return {...deposit, claim: {...claim, status: 'closed'}, closed: {at: now, reason: outcome}};
}

export function closeUnclaimedDamageDeposit(deposit: DamageDeposit, now: number): DamageDeposit {
  if (deposit.closed || deposit.claim || now < deposit.reportBy) return deposit;
  return {...deposit, closed: {at: now, reason: 'no_claim'}};
}
