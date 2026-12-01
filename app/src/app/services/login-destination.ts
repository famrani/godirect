export const ADMIN_LOGIN_HOME='/platform/admin?tab=assets';

export function isLegacySpacesUrl(url:string):boolean {
 return /^\/espaces\/?(?:[?#]|$)/.test(url);
}

export function adminLoginDestination(target:string):string {
 return /^\/platform\/admin(?:\/[^?#]*)?(?:[?#]|$)/.test(target)
   && !/^\/platform\/admin\/?(?:#.*)?$/.test(target)
   ? target : ADMIN_LOGIN_HOME;
}
