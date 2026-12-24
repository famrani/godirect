// Same-origin tab communication only. Never transfer credentials.
const channel='gd-signup-handoff-v1';
export function notifySignupTab(user:any){
 if(!user?.uid||user.emailVerified!==true)return;
 try{
  const c=new BroadcastChannel(channel);
  c.postMessage({uid:user.uid});
  c.close();
 }catch{}
}
export function watchSignupTab(uid:string,current:()=>any,waiting:()=>boolean,fallback:()=>void){
 let closed=false,busy=false,c:BroadcastChannel;
 try{c=new BroadcastChannel(channel);}catch{return ()=>{};}
 const stop=()=>{closed=true;c.close();};
 const valid=()=>!closed&&!!uid&&waiting()&&current()?.uid===uid;
 c.onmessage=async e=>{
  if(e.data?.uid!==uid||busy||!valid())return;
  busy=true;
  try{
   await current().reload();
   if(!valid()||current()?.emailVerified!==true)return;
   stop();
   fallback();
   window.close();
  }catch{}finally{busy=false;}
 };
 return stop;
}
