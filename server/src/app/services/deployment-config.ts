import fs from 'node:fs';

export function hostnameRoutingInverted(): boolean {
  return process.env.GODIRECT_INVERT_HOST_ROUTING === 'true';
}

export function godirectHostnameMode(host: string): 'test' | 'live' | null {
  const normalized = host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (normalized === 'godirect.fr') return hostnameRoutingInverted() ? 'test' : 'live';
  const prefix = /^([a-z0-9-]+)\.godirect\.fr$/.exec(normalized)?.[1];
  if (!prefix) return null;
  const tagged = prefix.includes('test-') || prefix.includes('-test');
  return tagged !== hostnameRoutingInverted() ? 'test' : 'live';
}

export function browserFirebaseConfig() {
  const file = process.env.FIREBASE_WEB_CONFIG_FILE;
  if (!file) return null; // Allow API-only deployments without browser configuration.
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
  const fields = ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'storageBucket', 'messagingSenderId', 'appId', 'measurementId'];
  const config: Record<string, string> = {};
  for (const field of fields) {
    const value = raw[field];
    if (typeof value === 'string' && value.trim()) config[field] = value.trim();
  }
  for (const field of ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'appId']) {
    if (!config[field]) throw new Error('Firebase web config missing ' + field);
  }
  const canonical = (v: string) => new URL(v).href.replace(/\/$/, '');
  if (canonical(config.databaseURL) !== canonical(process.env.FIREBASE_DATABASE_URL || '')) {
    throw new Error('Firebase browser and backend database URLs differ');
  }
  if (!(process.env.GCS_BUCKET || process.env.GCS_MEDIA_BUCKET)?.trim()) {
    throw new Error('Set a storage bucket for this deployment with GCS_BUCKET');
  }
  const mode = process.env.STRIPE_OWNER_MODE;
  if (mode !== 'test' && mode !== 'live') throw new Error('Set STRIPE_OWNER_MODE=test or live');
  const dbHost11o=new URL(String(config.databaseURL)).hostname;
  const expected11o=mode==='test'?'ailla-poc-europe.europe-west1.firebasedatabase.app':'adn-dev-4d05d-europe.europe-west1.firebasedatabase.app';
  if(dbHost11o!==expected11o||hostnameRoutingInverted())throw new Error('GoDirect environment mismatch: check routing and Firebase');
  const stripeKeys = [
    [process.env.STRIPE_IDENTITY_SECRET_KEY || process.env.STRIPE_SECRET_KEY, 'sk_'],
    [process.env.STRIPE_SECRET_KEY, 'sk_'],
    [process.env.STRIPE_PUBLISHABLE_KEY, 'pk_'],
    [process.env.STRIPE_BILLING_SECRET_KEY || process.env.STRIPE_SECRET_KEY, 'sk_'],
  ];
  if (stripeKeys.some(([key, prefix]) => !key?.startsWith(prefix + mode + '_'))) {
    throw new Error('Stripe key mode does not match STRIPE_OWNER_MODE');
  }
  return { config, mode };
}
