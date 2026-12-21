import {gdPhoneRead} from './gd-profile-flight';
import {HttpClient,HttpHeaders} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';

interface PhonePolicy {
  required:boolean;
  verified?:boolean;
  phone:string;
  phoneVerificationOptional?:boolean;
  canRestoreCustomer?:boolean;
}
export async function gdPhonePolicy(http:HttpClient,headers:HttpHeaders){
  const read=():Promise<PhonePolicy>=>gdPhoneRead(http,headers);
  let policy=await read();
  if(policy.canRestoreCustomer===true){
    // Use the existing authenticated transaction. Never accept a role from the URL.
    await firstValueFrom(http.post('/api/me/session',{}, {headers}));
    policy=await read();
    if(policy.canRestoreCustomer)throw Error('profile_not_ready');
  }
  return policy;
}
