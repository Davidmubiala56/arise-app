const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const {createHmac}=require('node:crypto');
const source=fs.readFileSync(require('node:path').join(__dirname,'../supabase/functions/arise-billing/index.ts'),'utf8')
  .replace(/^import .*;\s*/,'');
function load(env={}, overrides={}) {
  let handler;
  const ctx={Deno:{env:{get:k=>env[k]},serve:f=>handler=f},createClient:()=>({}),
    crypto,TextEncoder,TextDecoder,URLSearchParams,Response,Request,AbortSignal,fetch,Date,...overrides};
  vm.createContext(ctx);
  vm.runInContext(stripTypeScriptTypes(source),ctx);
  return {ctx,handler};
}
test('edge configuration stays off without complete matching credentials',()=>{
  const env={STRIPE_MODE:'live',STRIPE_SECRET_KEY:'sk_live_example',STRIPE_WEBHOOK_SECRET:'whsec_example',
    STRIPE_PRICE_PRO:'price_pro',STRIPE_PRICE_TEAM:'price_team'};
  assert.ok(load(env).ctx.config());
  assert.ok(load({...env,STRIPE_SECRET_KEY:'rk_live_example'}).ctx.config());
  assert.equal(load({...env,STRIPE_SECRET_KEY:'pk_live_example'}).ctx.config(),null);
  assert.equal(load({...env,STRIPE_SECRET_KEY:'sk_test_example'}).ctx.config(),null);
  assert.equal(load({...env,STRIPE_PRICE_TEAM:'price_pro'}).ctx.config(),null);
});

test('checkout is blocked while billing is disabled',async()=>{
  const org='11111111-1111-1111-1111-111111111111';
  const db={auth:{getUser:async()=>({data:{user:{id:'owner'}}})},rpc:async()=>({data:{}})};
  const {handler}=load({STRIPE_MODE:'live',STRIPE_SECRET_KEY:'rk_live_example',STRIPE_WEBHOOK_SECRET:'whsec_example',
    STRIPE_PRICE_PRO:'price_pro',STRIPE_PRICE_TEAM:'price_team',STRIPE_BILLING_ENABLED:'false'},
    {createClient:()=>db,fetch:async()=>{throw Error('Unexpected Stripe call')}});
  const res=await handler(new Request('https://example.test',{method:'POST',headers:{Authorization:'Bearer example'},
    body:JSON.stringify({action:'checkout',org,plan:'pro'})}));
  assert.equal(res.status,503);
});
test('deployed webhook verifier rejects tampering and stale signatures',async()=>{
  const {ctx}=load(), raw='{"id":"evt_test"}', t=Math.floor(Date.now()/1000), secret='whsec_example';
  const sig=createHmac('sha256',secret).update(`${t}.${raw}`).digest('hex');
  assert.equal(await ctx.validSignature(raw,`t=${t},v1=${sig}`,secret),true);
  assert.equal(await ctx.validSignature(raw+' ',`t=${t},v1=${sig}`,secret),false);
  assert.equal(await ctx.validSignature(raw,`t=${t-600},v1=${sig}`,secret),false);
});

test('webhook rejects oversized bodies before signature verification',async()=>{
  const {handler}=load({STRIPE_MODE:'test',STRIPE_SECRET_KEY:'sk_test_example',STRIPE_WEBHOOK_SECRET:'whsec_example',
    STRIPE_PRICE_PRO:'price_pro',STRIPE_PRICE_TEAM:'price_team'});
  const res=await handler(new Request('https://example.test',{method:'POST',headers:{'Stripe-Signature':'t=1,v1=bad'},
    body:'é'.repeat(500001)}));
  assert.equal(res.status,413);
});

test('webhook body reader preserves multibyte content',async()=>{
  const {ctx}=load();
  assert.equal(await ctx.readWebhookBody(new Request('https://example.test',{method:'POST',body:'Hello café'})),'Hello café');
});

test('checkout builds a subscription session with a restricted key',async()=>{
  const org='11111111-1111-1111-1111-111111111111', calls=[];
  const db={auth:{getUser:async()=>({data:{user:{id:'owner'}}})},rpc:async(name)=>{
    if(name==='arise_billing_reserve') return {data:{customer:'cus_example',nonce:'nonce',expires:1900000000}};
    return {data:{}};
  }};
  const {handler}=load({STRIPE_MODE:'live',STRIPE_SECRET_KEY:'rk_live_example',STRIPE_WEBHOOK_SECRET:'whsec_example',
    STRIPE_PRICE_PRO:'price_pro',STRIPE_PRICE_TEAM:'price_team',STRIPE_BILLING_ENABLED:'true'},
    {createClient:()=>db,fetch:async(url,options)=>{
      calls.push({url,options});
      return {ok:true,json:async()=>url.includes('/prices/')?{livemode:true,active:true,currency:'usd',unit_amount:900,
        recurring:{interval:'month',interval_count:1}}:{url:'https://checkout.example/session'}};
    }});
  const res=await handler(new Request('https://example.test',{method:'POST',headers:{Authorization:'Bearer example'},
    body:JSON.stringify({action:'checkout',org,plan:'pro'})}));
  assert.equal(res.status,200);
  assert.equal(calls.length,2);
  assert.equal(calls[1].options.body.get('mode'),'subscription');
  assert.equal(calls[1].options.body.get('subscription_data[metadata][organization_id]'),org);
});

test('signed subscription webhook reconciles current Stripe state',async()=>{
  const org='11111111-1111-1111-1111-111111111111', secret='whsec_example', t=Math.floor(Date.now()/1000);
  const raw=JSON.stringify({id:'evt_example',type:'customer.subscription.updated',livemode:true,data:{object:{id:'sub_example'}}});
  const sig=createHmac('sha256',secret).update(`${t}.${raw}`).digest('hex');
  let saved;
  const {handler}=load({STRIPE_MODE:'live',STRIPE_SECRET_KEY:'rk_live_example',STRIPE_WEBHOOK_SECRET:secret,
    STRIPE_PRICE_PRO:'price_pro',STRIPE_PRICE_TEAM:'price_team'},
    {createClient:()=>({rpc:async(name,args)=>{saved={name,args};return {};}}),fetch:async()=>({ok:true,json:async()=>({
      metadata:{organization_id:org},customer:'cus_example',livemode:true,status:'active',items:{data:[{price:{id:'price_pro'}}]}
    })})});
  const res=await handler(new Request('https://example.test',{method:'POST',headers:{'Stripe-Signature':`t=${t},v1=${sig}`},body:raw}));
  assert.equal(res.status,200);
  assert.equal(saved.name,'arise_billing_event');
  assert.equal(saved.args.subscription_plan,'pro');
});
