async function renderBilling() {
  const box=$('billingControls'); if(!box)return;
  if(currentRole!=='owner') {box.textContent='Only the workspace owner can manage billing.';return;}
  const org=organization.id;
  const call=async body=>{
    const {data,error}=await supabaseClient.functions.invoke('arise-billing',{body:{...body,org}});
    if(error || !data) throw new Error('Billing unavailable');
    return data;
  };
  box.textContent='Loading billing status…';
  try {
    const data=await call({action:'status'});
    if(!$('billingControls') || organization?.id!==org)return;
    const label={free:'Free',pro:'Pro',team:'Team',legacy:'Beta access'}[data.plan] || 'Free';
    box.innerHTML=`<p>Current plan: <strong>${esc(label)}</strong> · ${esc(data.status)}</p>
      <p class="muted">Pro includes calendar subscriptions and email reminders. Team also includes team invitations. Existing beta workspaces keep their access.</p>
      ${!data.configured?'<p class="muted">Checkout is not enabled yet.</p>':''}
      ${data.configured && data.plan==='free' && ['free','canceled','incomplete_expired'].includes(data.status)?
        '<button class="btn secondary" data-billing-plan="pro">Pro · $9/month</button> <button class="btn secondary" data-billing-plan="team">Team · $29/month</button>':''}
      ${data.portal_enabled && data.has_customer?'<button class="btn secondary" id="billingPortal">Manage billing</button>':''}
      <p id="billingMessage" role="status" class="muted"></p>`;
    const redirect=async body=>{
      $('billingMessage').textContent='Opening Stripe…';
      try {
        const result=await call(body), url=new URL(result.url);
        if(url.protocol!=='https:' || !['checkout.stripe.com','billing.stripe.com'].includes(url.hostname)) throw new Error();
        location.assign(url.href);
      } catch { if($('billingMessage')) $('billingMessage').textContent='Could not open Stripe. Please try again or contact support.'; }
    };
    box.querySelectorAll('[data-billing-plan]').forEach(button=>button.onclick=()=>redirect({action:'checkout',plan:button.dataset.billingPlan}));
    if($('billingPortal')) $('billingPortal').onclick=()=>redirect({action:'portal'});
    const result=new URLSearchParams(location.search).get('billing');
    if(result && $('billingMessage')) $('billingMessage').textContent=result==='success'?'Payment submitted. Subscription status may take a moment to update.':result==='cancel'?'Checkout canceled.':'Returned from Stripe.';
  } catch { if($('billingControls')) $('billingControls').textContent='Could not load billing status.'; }
}
