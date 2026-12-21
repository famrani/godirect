import {inject} from '@angular/core';
import {CanActivateFn,Router} from '@angular/router';
import {ReservationAuthService} from './reservation-auth.service';

export const bookingLogin:CanActivateFn=async (_route,state)=>{
 const router=inject(Router),auth=inject(ReservationAuthService);
 try{
  const user=await auth.user();
  if(!user.isAnonymous&&user.uid&&await user.getIdToken())return true;
 }catch{/* No usable session. */}
 return router.createUrlTree(['/account/login'],{queryParams:{returnUrl:state.url}});
};
