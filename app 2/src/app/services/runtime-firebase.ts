import { isTestSite } from './portal-policy';

let databaseUrl: string | undefined;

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
}

export function runtimeFirebaseDatabaseUrl(): string {
  if (!databaseUrl) throw new Error('deployment_config_missing');
  return databaseUrl;
}
