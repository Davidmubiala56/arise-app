const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../captcha.js'),'utf8');
const withKey=key=>source.replace(/const ARISE_TURNSTILE_SITE_KEY = '[^']*';/,`const ARISE_TURNSTILE_SITE_KEY = '${key}';`);

test('unconfigured CAPTCHA leaves existing authentication available',()=>{
  const ctx={}; vm.runInNewContext(withKey(''),ctx);
  assert.equal(ctx.authCaptchaReady(),true);
  assert.equal(ctx.authCaptchaOptions().captchaToken,undefined);
});

test('configured CAPTCHA requires a fresh token for each request',()=>{
  let callbacks,removed=0,resets=0;
  const box={classList:{toggle(){}}},status={textContent:''};
  const button={parentNode:{insertBefore(){}}};
  const document={getElementById(id){return id==='authCaptcha'?box:id==='authCaptchaStatus'?status:button;}};
  const window={turnstile:{render(selector,options){callbacks=options;return 1;},remove(){removed++;},reset(){resets++;}}};
  const ctx={document,window};
  vm.runInNewContext(withKey('public-test-site-key'),ctx);
  assert.equal(ctx.authCaptchaReady(),false);
  callbacks.callback('test-token');
  assert.equal(ctx.authCaptchaOptions().captchaToken,'test-token');
  ctx.resetAuthCaptcha();
  assert.equal(resets,1);
  assert.equal(ctx.authCaptchaReady(),false);
  callbacks.callback('another-token');
  callbacks['expired-callback']();
  assert.equal(ctx.authCaptchaReady(),false);
  ctx.prepareAuthCaptcha('login');
  assert.equal(removed,1);
});
