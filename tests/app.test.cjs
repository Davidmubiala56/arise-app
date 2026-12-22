const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');

test('application scripts parse and local assets exist',()=>{
  const html=read('index.html');
  assert.ok(!html.includes('<script>'), 'Inline scripts are blocked by CSP');
  assert.ok(html.includes("script-src 'self'"));
  for(const file of ['app.js','captcha.js','account.js','billing.js','activity.js','calendar.js','calendar-sync.js','team.js','reminders.js','diagnostics.js','sw.js']) {
    new vm.Script(read(file));
  }
  for(const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const url=match[1].split('?')[0];
    if(/^(?:https?:|#|\$|\.\/)/.test(url)) continue;
    assert.ok(fs.existsSync(path.join(root,url)), 'Missing asset '+url);
  }
});

test('pinned Supabase browser bundle exposes the expected client',()=>{
  const context={URL,URLSearchParams,Headers,Request,Response,fetch,WebSocket,crypto,TextEncoder,TextDecoder,
    setTimeout,clearTimeout,setInterval,clearInterval,console,atob,btoa};
  context.globalThis=context;
  vm.runInNewContext(read('vendor/supabase-2.121.0.js'),context);
  const client=context.supabase.createClient('https://example.supabase.co','sb_publishable_test',{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
  });
  assert.equal(typeof client.rpc,'function');
  assert.equal(client.supabaseUrl,'https://example.supabase.co');
});

test('calendar dates round-trip across month and year boundaries',()=>{
  const context={Date};
  vm.runInNewContext(read('calendar.js'),context);
  for(const day of ['2026-12-31','2027-01-01','2028-02-29']) {
    assert.equal(context.calendarKey(context.calendarDate(day)),day);
  }
});

test('classic browser scripts initialize together without global collisions',()=>{
  const element=()=>({classList:{add(){},remove(){},toggle(){}},addEventListener(){}});
  const nodes=new Map();
  const document={getElementById(id){if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);},
    querySelectorAll(){return [];},addEventListener(){}};
  const client={auth:{onAuthStateChange(){},getSession(){return new Promise(()=>{});}}};
  const context={document,location:{search:'',protocol:'https:',origin:'https://ariseflow.org',pathname:'/'},
    navigator:{onLine:true},URL,URLSearchParams,console,supabase:{createClient(){return client;}},
    addEventListener(){}};
  context.window=context;
  vm.createContext(context);
  for(const file of ['supabase.js','captcha.js','reminders.js','team.js','activity.js','calendar.js',
    'calendar-sync.js','account.js','app.js','diagnostics.js']) {
    const code=file==='captcha.js'?read(file).replace(/const ARISE_TURNSTILE_SITE_KEY = '[^']*';/,"const ARISE_TURNSTILE_SITE_KEY = '';"):read(file);
    vm.runInContext(code,context,{filename:file});
  }
});

test('private launch controls and pinned assets remain present',()=>{
  assert.ok(read('index.html').includes('vendor/supabase-2.121.0.js'));
  assert.ok(!read('index.html').includes('cdn.jsdelivr.net'));
  assert.ok(read('launch-safeguards.sql').includes('revoke all on arise_private.account_deletion_requests'));
  assert.ok(read('account.js').includes('arise_account_deletion_request'));
});
