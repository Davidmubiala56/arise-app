import { createClient } from 'npm:@supabase/supabase-js@2.49.8';

const cors = { 'Access-Control-Allow-Origin':'https://ariseflow.org',
  'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods':'POST, OPTIONS', 'Content-Type':'application/json' };
const reply = (status:number, body:unknown) => new Response(JSON.stringify(body), {status,headers:cors});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const env = (name:string) => Deno.env.get(name) || '';
const maxWebhookBytes = 1_000_000;

async function readWebhookBody(req:Request):Promise<string|null> {
  const length=req.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length)>maxWebhookBytes) return null;
  if (!req.body) return '';
  const reader=req.body.getReader(), decoder=new TextDecoder();
  let bytes=0, raw='';
  try {
    while (true) {
      const {done,value}=await reader.read();
      if (done) break;
      bytes+=value.byteLength;
      if (bytes>maxWebhookBytes) { await reader.cancel(); return null; }
      raw+=decoder.decode(value,{stream:true});
    }
    return raw+decoder.decode();
  } finally { reader.releaseLock(); }
}

function config() {
  const mode = env('STRIPE_MODE'), key = env('STRIPE_SECRET_KEY'), secret = env('STRIPE_WEBHOOK_SECRET');
  const prices:Record<string,string> = {
    pro:env('STRIPE_PRICE_PRO') || (mode==='live'?'price_1UpILsFNGs3YgiQf5XjtvaJm':''),
    team:env('STRIPE_PRICE_TEAM') || (mode==='live'?'price_1UpIM6FNGs3YgiQfsuInDtXT':'')
  };
  if (!['test','live'].includes(mode) ||
      !(key.startsWith(`sk_${mode}_`) || key.startsWith(`rk_${mode}_`)) || !secret.startsWith('whsec_') ||
      !Object.values(prices).every(p=>/^price_[A-Za-z0-9]+$/.test(p)) || prices.pro===prices.team) return null;
  return {mode,key,secret,prices};
}

async function stripe(path:string, key:string, params?:URLSearchParams, idempotency?:string):Promise<any> {
  const headers:Record<string,string> = {Authorization:`Bearer ${key}`,'Stripe-Version':'2024-06-20'};
  if (idempotency) headers['Idempotency-Key']=idempotency;
  const res=await fetch(`https://api.stripe.com/v1/${path}`, {method:params?'POST':'GET',headers,
    body:params, signal:AbortSignal.timeout(15000)});
  if (!res.ok) throw new Error('Stripe request failed');
  return await res.json();
}

async function validSignature(raw:string, header:string, secret:string) {
  const parts=header.split(',').map(s=>s.trim().split('='));
  const timestamp=parts.find(([k])=>k==='t')?.[1];
  if (!/^\d+$/.test(timestamp||'') || Math.abs(Date.now()/1000-Number(timestamp))>300) return false;
  const encoder=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  for (const [kind,value] of parts) {
    if (kind!=='v1' || !/^[a-f0-9]{64}$/i.test(value||'')) continue;
    const bytes=Uint8Array.from(value.match(/../g)!,x=>parseInt(x,16));
    if (await crypto.subtle.verify('HMAC',key,bytes,encoder.encode(`${timestamp}.${raw}`))) return true;
  }
  return false;
}

Deno.serve(async req=>{
  if (req.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
  if (req.method!=='POST') return reply(405,{error:'Method not allowed'});
  const cfg=config();
  const admin=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
  const signature=req.headers.get('stripe-signature');
  try {
    if (signature) {
      if (!cfg) return reply(503,{error:'Billing not configured'});
      const raw=await readWebhookBody(req);
      if (raw===null) return reply(413,{error:'Webhook too large'});
      if (!await validSignature(raw,signature,cfg.secret)) return reply(400,{error:'Invalid signature'});
      const event=JSON.parse(raw);
      if (event.livemode !== (cfg.mode==='live')) return reply(400,{error:'Wrong mode'});
      if (!['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted'].includes(event.type)) return reply(200,{received:true});
      const id=event.data?.object?.id;
      if (!/^sub_[A-Za-z0-9]+$/.test(id||'') || !/^evt_[A-Za-z0-9]+$/.test(event.id||'')) return reply(400,{error:'Invalid event'});
      // Fetch current state to handle delayed or out-of-order delivery.
      const sub=await stripe(`subscriptions/${id}`,cfg.key);
      const org=sub.metadata?.organization_id, customer=sub.customer, price=sub.items?.data?.[0]?.price?.id;
      // The temporary $1 live price is restricted to the owner's canary workspace.
      // Webhooks must recognize it too, or Stripe's valid test subscription events
      // are rejected before they can update that workspace's billing state.
      const plan=price==='price_1UqDNpFNGs3YgiQfzomtppmB' && org==='dd731b28-ee43-4d21-bb35-3fc213a17fd5'
        ? 'pro' : Object.keys(cfg.prices).find(p=>cfg.prices[p]===price);
      if (!uuid.test(org||'') || !/^cus_[A-Za-z0-9]+$/.test(customer||'') || !plan || sub.livemode!==(cfg.mode==='live')) return reply(400,{error:'Unknown subscription'});
      const {error}=await admin.rpc('arise_billing_event',{event_id:event.id,org,customer_id:customer,
        subscription_id:id,subscription_status:sub.status,subscription_plan:plan});
      if (error) throw new Error('Subscription update failed');
      return reply(200,{received:true});
    }

    const authorization=req.headers.get('authorization');
    if (!authorization?.startsWith('Bearer ')) return reply(401,{error:'Sign in first'});
    const db=createClient(env('SUPABASE_URL'),env('SUPABASE_ANON_KEY'),{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
    const {data:auth,error:authError}=await db.auth.getUser(authorization.slice(7));
    if (authError || !auth.user) return reply(401,{error:'Sign in first'});
    const body=await req.json().catch(()=>null), org=body?.org;
    if (!uuid.test(org||'')) return reply(400,{error:'Invalid workspace'});
    const {data:status,error:statusError}=await db.rpc('arise_billing_status',{org});
    if (statusError) return reply(403,{error:'Workspace owner required'});
    if (body.action==='status') return reply(200,{...status,configured:!!cfg && env('STRIPE_BILLING_ENABLED')==='true',portal_enabled:!!cfg});
    if (!cfg) return reply(503,{error:'Billing is not configured yet'});
    if (body.action==='portal') {
      const {data:customer,error}=await admin.rpc('arise_billing_customer',{org});
      if (error || !customer) return reply(400,{error:'No billing customer'});
      const session=await stripe('billing_portal/sessions',cfg.key,new URLSearchParams({customer,return_url:'https://ariseflow.org/?billing=portal'}));
      return reply(200,{url:session.url});
    }
    if (env('STRIPE_BILLING_ENABLED')!=='true') return reply(503,{error:'Checkout is disabled'});
    if (body.action!=='checkout' || !['pro','team'].includes(body.plan)) return reply(400,{error:'Invalid request'});
    const plan=body.plan;
    const priceId=cfg.prices[plan];
    const expectedAmount=plan==='pro'?900:2900;
    const price=await stripe(`prices/${priceId}`,cfg.key);
    if (price.livemode!==(cfg.mode==='live') || !price.active || price.currency!=='usd' ||
        price.unit_amount!==expectedAmount || price.recurring?.interval!=='month' || price.recurring?.interval_count!==1)
      return reply(503,{error:'Price configuration mismatch'});
    const {data:reservation,error:reserveError}=await admin.rpc('arise_billing_reserve',{org,requested_plan:plan});
    if (reserveError) return reply(409,{error:'Existing subscription or checkout pending'});
    let customer=reservation.customer;
    if (!customer) {
      const created=await stripe('customers',cfg.key,new URLSearchParams({'metadata[organization_id]':org}),`arise-customer-${cfg.mode}-${org}`);
      const {data:saved,error}=await admin.rpc('arise_billing_customer',{org,customer_id:created.id});
      if (error || !saved) throw new Error('Customer save failed');
      customer=saved;
    }
    const params=new URLSearchParams({mode:'subscription',customer,'line_items[0][price]':priceId,
      'line_items[0][quantity]':'1',client_reference_id:org,'subscription_data[metadata][organization_id]':org,
      'subscription_data[metadata][plan]':plan,expires_at:String(reservation.expires),
      success_url:'https://ariseflow.org/?billing=success',cancel_url:'https://ariseflow.org/?billing=cancel'});
    const session=await stripe('checkout/sessions',cfg.key,params,`arise-checkout-${reservation.nonce}`);
    return reply(200,{url:session.url});
  } catch { return reply(502,{error:'Billing request failed. Please try again.'}); }
});
