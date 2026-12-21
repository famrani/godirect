import {domainAssetId as gdSignupLabel} from './asset-domain.js';
import type {Request,Response} from 'express';
import type {FirebaseService} from './firebase.service.js';
import {godirectHostnameMode} from './deployment-config.js';

const sender='alegria.boat01@gmail.com';
const esc=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));

export function signupEmail(to:string,name:string,link:string,origin:string,fr:boolean){
 const subject=fr?'Bienvenue sur GoDirect — confirmez votre adresse e-mail':'Welcome to GoDirect — confirm your email address';
 const greeting=fr?(name?'Bonjour '+name+',':'Bonjour,'):(name?'Hello '+name+',':'Hello,');
 const intro=fr?'Votre compte GoDirect est créé. Confirmez votre adresse e-mail pour terminer votre inscription.':'Your GoDirect account is ready. Confirm your email address to finish signing up.';
 const button=fr?'Confirmer mon adresse e-mail':'Confirm my email address';
 const ignore=fr?'Si vous n’êtes pas à l’origine de cette inscription, vous pouvez ignorer ce message.':'If you did not sign up, you can ignore this message.';
 return {
  from:{name:'GoDirect',address:sender},to,subject,
  text:[greeting,intro,button+': '+link,ignore,'GoDirect'].join('\n\n'),
  html:`<!doctype html><html lang="${fr?'fr':'en'}"><body style="margin:0;background:#f7f5ef;color:#173b36;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #d5e0dc;border-radius:16px"><tr><td style="padding:28px 28px 12px"><img src="${esc(origin)}/assets/pwa/icon-192.png" width="42" height="42" alt="" style="vertical-align:middle;border-radius:9px"> <strong style="font-size:24px;vertical-align:middle">GoDirect</strong></td></tr><tr><td style="padding:12px 28px 28px;font-size:16px;line-height:1.55"><h1 style="font-size:24px;margin:0 0 16px">${fr?'Confirmez votre adresse e-mail':'Confirm your email address'}</h1><p>${esc(greeting)}</p><p>${intro}</p><p style="margin:24px 0"><a href="${esc(link)}" style="display:inline-block;background:#17463d;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:bold">${button}</a></p><p style="font-size:13px;color:#51655f">${ignore}</p><p style="margin-bottom:0">${fr?'L’équipe GoDirect':'The GoDirect team'}</p></td></tr></table></td></tr></table></body></html>`,
  disableFileAccess:true,disableUrlAccess:true
 };
}

export function createSignupEmailHandler(store:FirebaseService){
 return async(req:Request,res:Response)=>{
  res.set('Cache-Control','no-store');
  const token=/^Bearer (\S+)$/i.exec(req.get('authorization')||'')?.[1];
  if(!token)return res.status(401).json({error:'authentication_required'});
  let uid:string;
  try{uid=(await store.auth.verifyIdToken(token,true)).uid;}catch{return res.status(401).json({error:'authentication_required'});}
  const account=await store.auth.getUser(uid);
  if(account.emailVerified)return res.json({status:'already_verified'});
  if(!account.email||account.disabled)return res.status(400).json({error:'email_unavailable'});
  const env=process.env;
  const mode=env.STRIPE_OWNER_MODE;
  const base=godirectHostnameMode('godirect.fr')===mode?'https://godirect.fr':'https://test-platform.godirect.fr';
  let origin=String(env.GODIRECT_SIGNUP_EMAIL_ORIGIN||base).trim().replace(/\/$/,'');
  // Recover only from a stale canonical platform URL after a routing swap.
  if((mode==='live'||mode==='test') && origin!==base &&
     (origin==='https://godirect.fr'||origin==='https://test-platform.godirect.fr')){
    console.warn('[GoDirect signup email] canonical_origin_corrected',mode,base);
    origin=base;
  }
  let configured:URL;
  try{configured=new URL(origin);}catch{console.warn('[GoDirect signup email] invalid_origin');return res.status(503).json({error:'signup_email_origin_invalid'});}
  if(configured.protocol!=='https:'||configured.origin!==origin||!mode||godirectHostnameMode(configured.hostname)!==mode){
    console.warn('[GoDirect signup email] origin_mode_mismatch');
    return res.status(503).json({error:'signup_email_origin_invalid'});
  }
  const dedicated=!!env.GODIRECT_SIGNUP_SMTP_PASS;
  const host=dedicated?'smtp.gmail.com':env.SMTP_HOST;
  const user=dedicated?sender:env.SMTP_USER;
  const password=dedicated?env.GODIRECT_SIGNUP_SMTP_PASS:env.SMTP_PASS;
  const from=dedicated?sender:(env.NOTIFICATIONS_FROM_ADDRESS||env.CONTACT_FROM_ADDRESS||user);
  const port=dedicated?465:Number(env.SMTP_PORT||587);
  const secure=dedicated||env.SMTP_SECURE==='true'||(env.SMTP_SECURE===undefined&&port===465);
  if(!host||!user||!password||!from||!/^\S+@[^\s<>]+\.[^\s<>]+$/.test(from)||!Number.isInteger(port)||port<1||port>65535){
    console.warn('[GoDirect signup email] invalid_smtp_config');
    return res.status(503).json({error:'signup_email_smtp_missing'});
  }
  // Firebase Auth may have just created the user before the application profile exists.
  const profile=(await store.db.ref('backendusers/'+uid).once('value')).val()||{};
  if(['disabled','blocked','deleted','suspended'].includes(String(profile.state||'').toLowerCase()))return res.sendStatus(403);
  const lock=store.db.ref('signupEmailCooldown/'+uid);
  const now=Date.now();
  await lock.once('value');
  const claim=await lock.transaction(current=>Number(current?.nextAt||0)>now?undefined:{nextAt:now+120000},undefined,false);
  if(!claim.committed)return res.status(429).json({error:'verification_email_cooldown'});
  try{
   const requestHost=(req.get('host')||'').toLowerCase().replace(/:443$/,'');
   const site=gdSignupLabel(requestHost)?requestHost:req.app.locals.gdSignupSiteForEntry?.(req.body?.customerEntry,requestHost)||requestHost;
   const label=gdSignupLabel(site);
   // Routing only. Never assign a role or consume a client-provided URL.
   const gd8OwnerSignup=req.body?.gd8OwnerSignup===true&&
     (profile.role==='assetOwner'||profile.roles?.assetOwner===true);
   const destination=gd8OwnerSignup
     ? '/account/login?returnUrl=%2Fowner%2Flistings&gd8OwnerReturn=1'
     : label && label.length<=63 && godirectHostnameMode(site)===mode
     ? '/api/customer-entry/email-return/'+label : '/account/login';
   const link=await store.auth.generateEmailVerificationLink(account.email,{url:origin+destination});
   const moduleName='nodemailer';
   const loaded=await import(moduleName), nodemailer=loaded.default||loaded;
   const gdSignupTransport=nodemailer.createTransport({host,port,secure,requireTLS:!secure,auth:{user,pass:password},connectionTimeout:8000,greetingTimeout:8000,socketTimeout:12000});
   const name=typeof profile.firstname==='string'?profile.firstname.trim().slice(0,120):'';
   const mail=signupEmail(account.email,name,link,origin,req.body?.language!=='en');
   const result=await gdSignupTransport.sendMail({...mail,from:{name:'GoDirect',address:from}});
   if(!result.accepted?.some((address:unknown)=>String(address).toLowerCase()===account.email!.toLowerCase()))throw new Error('recipient_not_accepted');
   console.info('[GoDirect signup email] smtp_accepted');
   return res.json({status:'sent'});
  }catch(e:any){
   const code=typeof e?.code==='string'&&/^[a-zA-Z0-9/_-]{1,60}$/.test(e.code)?e.code:'send_failed';
   console.error('[GoDirect signup email]',code);
   return res.status(502).json({error:'verification_email_unavailable'});
  }
 };
}
