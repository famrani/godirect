import { isTestSite } from './portal-policy';

let databaseUrl: string | undefined;
export let gdActiveTypes:readonly string[]=Object.freeze(['boat','property']);
function gdSetActiveTypes(raw:unknown){
 const keys=raw===undefined?['boat','property']:raw;
 if(!Array.isArray(keys)||!keys.length||keys.some(k=>!['boat','property','car','parking','pool'].includes(k)))
  throw new Error('invalid_active_asset_types');
 gdActiveTypes=Object.freeze([...new Set<string>(keys)]);
}


export function configureRuntimeFirebase(config: any, hostname: string): void {
  const mode = config?.application?.deploymentMode;
  if (mode !== 'test' && mode !== 'live') throw new Error('deployment_config_missing');
  const platform = mode === 'live' ? 'prod' : 'test';
  if (config.application.platform !== platform) throw new Error('deployment_environment_mismatch');
  const expectedMode = isTestSite(hostname) !== (config.application.hostnameRoutingInverted === true) ? 'test' : 'live';
  if (/(?:^|\.)godirect\.fr$/i.test(hostname) && mode !== expectedMode) {
    throw new Error('deployment_environment_mismatch');
  }
  const url = config[platform]?.firebaseMasterConfig?.databaseURL;
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new Error('invalid_firebase_web_config');
  databaseUrl = url.replace(/\/+$/, '');
  gdSetActiveTypes(config.application.activeAssetTypes);
}

export function runtimeFirebaseDatabaseUrl(): string {
  if (!databaseUrl) throw new Error('deployment_config_missing');
  return databaseUrl;
}

// GoDirect Focus 6c active categories
