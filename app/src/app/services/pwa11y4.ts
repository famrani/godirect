export const installed11y4=typeof window!=='undefined'&&(
 window.matchMedia?.('(display-mode: standalone)').matches===true||
 (window.navigator as Navigator & {standalone?:boolean}).standalone===true
);
export function minimal11y4(a:{isAuthenticated:boolean;isPlatformAdmin:boolean;isConcierge:boolean;isOwner:boolean;sitePreview:boolean}){
 return installed11y4&&!!a.isAuthenticated&&!a.isPlatformAdmin&&!a.isConcierge&&!a.sitePreview;
}

export function openBookings11y5(plan:{ready:boolean;partial:boolean;proof:{state:string};review:{state:string}}){
 return plan.ready&&!plan.partial&&plan.proof.state==='done'&&plan.review.state==='done';
}
