import {PhoneAuthProvider, RecaptchaVerifier, type Auth} from 'firebase/auth';

// One widget per Firebase Auth instance. Google may still access its DOM after
// verifyPhoneNumber settles or Angular has destroyed the initiating view.
const widgets=new WeakMap<Auth,RecaptchaVerifier>();
let sending=false;
export async function requestPhone11w(auth:Auth,phone:string):Promise<string>{
 if(sending)throw Object.assign(new Error('sms_in_progress'),{code:'auth/sms-in-progress'});
 sending=true;
 try{
  let widget=widgets.get(auth);
  if(!widget){
   const host=document.createElement('div');
   host.setAttribute('data-gd-phone-captcha','11w');
   document.body.appendChild(host);
   try{
    widget=new RecaptchaVerifier(auth,host,{size:'invisible'});
    widgets.set(auth,widget);
   }catch(e){host.remove();throw e}
  }
  return await new PhoneAuthProvider(auth).verifyPhoneNumber(phone,widget);
 }finally{
  sending=false;
 }
}
