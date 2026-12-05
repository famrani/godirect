import 'dotenv/config';
import Stripe from 'stripe';

const key = process.env.STRIPE_BILLING_SECRET_KEY || process.env.STRIPE_SECRET_KEY || '';
if (!/^sk_(live|test)_/.test(key)) throw new Error('Configure the Stripe billing secret key.');
const mode = key.startsWith('sk_live_') ? 'live' : 'test';
const [flag] = process.argv.slice(2);
if (flag && flag !== `--apply-${mode}`) throw new Error(`Expected --apply-${mode} for this Stripe key.`);
const apply = Boolean(flag);
const stripe = new Stripe(key);
const isListing = (metadata) => metadata?.platform === 'godirect-listing';
let expired = 0;
let retired = 0;

console.log(`${mode} · ${apply ? 'apply' : 'dry run'}`);
for await (const session of stripe.checkout.sessions.list({status: 'open', limit: 100})) {
  if (session.mode !== 'subscription' || !isListing(session.metadata)) continue;
  if (apply) await stripe.checkout.sessions.expire(session.id);
  console.log(`Open listing checkout: ${session.id}`);
  expired++;
}

for await (const subscription of stripe.subscriptions.list({status: 'all', limit: 100})) {
  if (!isListing(subscription.metadata) || subscription.cancel_at_period_end ||
      ['canceled', 'incomplete_expired'].includes(subscription.status)) continue;
  if (apply) await stripe.subscriptions.update(subscription.id, {cancel_at_period_end: true});
  console.log(`Listing subscription: ${subscription.id}`);
  retired++;
}
console.log(`${expired} open checkouts and ${retired} listing subscriptions`);
