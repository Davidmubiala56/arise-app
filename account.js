async function exportMyData() {
  const status=$('accountStatus');
  status.textContent='Preparing your export…';
  try {
    const spaces=await supabaseClient.rpc('arise_my_workspaces');
    if(spaces.error) throw spaces.error;
    const all=async make=>{
      const result=[];
      for(let offset=0;;offset+=500) {
        const {data,error}=await make().range(offset,offset+499);
        if(error) throw error;
        result.push(...(data||[]));
        if(!data || data.length<500) return result;
      }
    };
    const commitments=await all(()=>supabaseClient.from('commitments').select('*')
      .or(`user_id.eq.${user.id},assigned_to.eq.${user.id}`).order('id'));
    const activity=await all(()=>supabaseClient.from('commitment_activity').select('*')
      .eq('actor_id',user.id).order('id'));
    const preferences=await all(()=>supabaseClient.from('reminder_preferences').select('*')
      .eq('user_id',user.id).order('organization_id'));
    const data={exported_at:new Date().toISOString(),account:{id:user.id,email:user.email,created_at:user.created_at},
      workspaces:spaces.data,commitments,activity,reminder_preferences:preferences};
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const link=document.createElement('a'); link.href=url; link.download='arise-my-data.json'; link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    status.textContent='Your export is ready.';
  } catch(error) { status.textContent='Export failed. Please try again.'; }
}
async function renderAccount(container) {
  container.innerHTML=`<section class="panel"><h3>Account</h3><p class="muted">Signed in as ${esc(user.email)}</p>
    <h3>Workspace billing</h3><div id="billingControls" role="status"></div>
    <h3>Data export</h3>
    <button class="btn secondary" id="exportAccount">Export my data</button>
    <p class="muted">Downloads your profile, workspace memberships, accessible commitments you created or are assigned to, and your recorded activity.</p>
    <h3>Account deletion</h3><p class="muted">Submit a request for review. Workspace ownership and shared records may need to be transferred or retained before deletion.</p>
    <div id="deletionControls"></div><p id="accountStatus" class="muted" role="status"></p>
    <p><a href="./privacy.html" target="_blank" rel="noopener">Privacy information</a></p></section>`;
  $('exportAccount').onclick=exportMyData;
  renderBilling();
  await updateDeletionControls();
}
async function updateDeletionControls() {
  const box=$('deletionControls'); if(!box)return;
  const {data,error}=await supabaseClient.rpc('arise_account_deletion_request',{operation:'status'});
  if(!$('deletionControls'))return;
  if(error){box.textContent='Could not load deletion request status.';return;}
  box.innerHTML=data?`<p>Request status: ${esc(data.status)}</p>${data.status==='pending'?'<button class="btn secondary" id="cancelDeletion">Cancel request</button>':''}`
    :'<button class="btn danger" id="requestDeletion">Request account deletion</button>';
  const change=async operation=>{
    const result=await supabaseClient.rpc('arise_account_deletion_request',{operation});
    if(result.error){$('accountStatus').textContent='Could not update the request.';return;}
    $('accountStatus').textContent=operation==='request'?'Deletion request submitted for review.':'Request cancelled.';
    await updateDeletionControls();
  };
  if($('requestDeletion')) $('requestDeletion').onclick=()=>{
    if(confirm('Submit an account deletion request for review?')) change('request');
  };
  if($('cancelDeletion')) $('cancelDeletion').onclick=()=>change('cancel');
}
