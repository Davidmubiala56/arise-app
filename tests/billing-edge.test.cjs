const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {stripTypeScriptTypes}=require('node:module');
const {createHmac}=require('node:crypto');
const source=fs.readFileSync(require('node:path').join(__dirname,'../supabase/functions/arise-billing/index.ts'),'utf8')
  .replace(/^import .*;\s*/,'');
function load(env={}) {
  let handler;
  const ctx={Deno:{env:{get:k=>env[k]},serve:f=>handler=f},createClient:()=>({}),
    crypto,TextEncoder,URLSearchParams,Response,Request,AbortSignal,fetch,Date};
  vm.createContext(ctx);
  vm.runInContext(stripTypeScriptTypes(source),ctx);
  return {ctx,handler};
}
test('edge configuration stays off without complete matching credentials',()=>{
  const env={STRIPE_MODE:'live',STRIPE_SECRET_KEY:'sk_live_example',STRIPE_WEBHOOK_SECRET:'whsec_example',
    STRIPE_PRICE_PRO:'price_pro',STRIPE_PRICE_TEAM:'price_team'};
  assert.ok(load(env).ctx.config());
  assert.equal(load({...env,STRIPE_SECRET_KEY:'sk_test_example'}).ctx.config(),null);
  assert.equal(load({...env,STRIPE_PRICE_TEAM:'price_pro'}).ctx.config(),null);
});
test('deployed webhook verifier rejects tampering and stale signatures',async()=>{
  const {ctx}=load(), raw='{"id":"evt_test"}', t=Math.floor(Date.now()/1000), secret='whsec_example';
  const sig=createHmac('sha256',secret).update(`${t}.${raw}`).digest('hex');
  assert.equal(await ctx.validSignature(raw,`t=${t},v1=${sig}`,secret),true);
  assert.equal(await ctx.validSignature(raw+' ',`t=${t},v1=${sig}`,secret),false);
  assert.equal(await ctx.validSignature(raw,`t=${t-600},v1=${sig}`,secret),false);
});
