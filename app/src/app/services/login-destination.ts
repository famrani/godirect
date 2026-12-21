export const ADMIN_LOGIN_HOME='/platform/admin?tab=assets';

export function isLegacySpacesUrl(url:string):boolean {
 return /^\/espaces\/?(?:[?#]|$)/.test(url);
}

export function adminLoginDestination(target:string):string {
 return /^\/platform\/admin(?:\/[^?#]*)?(?:[?#]|$)/.test(target)
   && !/^\/platform\/admin\/?(?:#.*)?$/.test(target)
   ? target : ADMIN_LOGIN_HOME;
}

// Used only for routing. The destination guard still checks the exact server scope.
export function gdOwnerDestination(url:string):boolean{
 const path=url.split(/[?#]/)[0];
 return /^\/(?:owner|site-management)(?:\/|$)/.test(path) ||
  /^\/(?:(?:boat|car|property|parking|pool)\/[^/]+\/)?admin(?:\/|$)/.test(path);
}
export function gdLoginLoop(url:string):boolean{
 return /^\/(?:account\/)?login(?:[;/?#]|$)/i.test(url);
}
