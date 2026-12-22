let activityFilter = null, activityRequest = 0;
function openActivity(commitmentId) {
  activityFilter=commitmentId;
  navigate('activity');
}
function activityPerson(id) {
  if(!id) return 'System';
  return teamMembers.find(m=>m.user_id===id)?.email || 'Former teammate';
}
function activityEntry(item) {
  const actor=esc(activityPerson(item.actor_id));
  const labels={
    created:'created this commitment',
    updated:'updated this commitment',
    assigned:item.assignee_id ? 'assigned this commitment to '+esc(activityPerson(item.assignee_id)) : 'removed the assignment',
    completed:'completed this commitment',
    reopened:'reopened this commitment',
    deleted:'deleted this commitment'
  };
  const fields=(item.changed_fields||[]).map(f=>({customer_name:'customer',next_step:'next action'}[f]||f));
  const when=new Date(item.occurred_at);
  return `<article class="commitment"><div><h4>${esc(item.commitment_title)}</h4>
    <p>${actor} ${labels[item.action]||'changed this commitment'}.</p>
    ${fields.length?`<p>Changed fields: ${esc(fields.join(', '))}</p>`:''}
    ${item.action==='created'&&item.assignee_id?`<p>Assigned to: ${esc(activityPerson(item.assignee_id))}</p>`:''}
    <p><time datetime="${esc(item.occurred_at)}">${esc(when.toLocaleString())}</time></p></div></article>`;
}
function renderActivity(container) {
  container.innerHTML=`<section class="panel"><div class="panel-head"><h3>Activity history</h3>
    ${activityFilter?'<button class="btn secondary" id="allActivity">All workspace activity</button>':''}</div>
    <p class="muted">${activityFilter?'Changes to this commitment.':'Recent commitment changes across this workspace.'} History starts when activity tracking was enabled.</p>
    <div class="list" id="activityList"><p class="muted">Loading activity…</p></div>
    <button class="btn secondary hidden" id="moreActivity" style="margin-top:14px">Load more</button></section>`;
  if($('allActivity')) $('allActivity').onclick=()=>{activityFilter=null;renderActivity(container)};
  loadActivityPage(0);
}
async function loadActivityPage(offset) {
  const request=++activityRequest, org=organization?.id, filter=activityFilter;
  const more=$('moreActivity'); if(more) more.disabled=true;
  let query=supabaseClient.from('commitment_activity')
    .select('id,commitment_id,commitment_title,actor_id,action,changed_fields,assignee_id,occurred_at')
    .eq('organization_id',org).order('occurred_at',{ascending:false}).order('id',{ascending:false});
  if(filter) query=query.eq('commitment_id',filter);
  const {data,error}=await query.range(offset,offset+50);
  if(request!==activityRequest || page!=='activity' || organization?.id!==org || !$('activityList')) return;
  const list=$('activityList'), button=$('moreActivity');
  if(error) {
    if(offset===0) list.textContent='Could not load activity: '+error.message;
    else alert('Could not load more activity. Please try again.');
    button.disabled=false; return;
  }
  const entries=data||[], visible=entries.slice(0,50);
  if(offset===0) list.innerHTML=visible.map(activityEntry).join('')||'<div class="empty"><strong>No activity yet.</strong>New commitment changes will appear here.</div>';
  else list.insertAdjacentHTML('beforeend',visible.map(activityEntry).join(''));
  button.classList.toggle('hidden',entries.length<=50);
  button.disabled=false; button.onclick=()=>loadActivityPage(offset+50);
}
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-history]');
  if(button) openActivity(button.dataset.history);
});
