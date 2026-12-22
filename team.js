let teamMembers = [], workspaces = [], currentRole = null;
const inviteToken = () => new URLSearchParams(location.search).get('invite');
document.addEventListener('DOMContentLoaded', () => {
  if (!inviteToken()) return;
  const originalShowAuth=showAuth;
  showAuth=(mode,...args)=>{
    originalShowAuth(mode,...args);
    if(mode==='signup') {
      $('authTitle').textContent='Create your account';
      $('authSub').textContent='Use the email address that received the invitation.';
    }
  };
  $('businessName').parentElement.classList.add('hidden');
  $('signupBtn').textContent='Create account';
  $('signupBtn').addEventListener('click',()=>{
    $('businessName').value=$('signupEmail').value.trim().split('@')[0] || 'Teammate';
  },true);
});
async function resolveWorkspace(u) {
  const token=inviteToken();
  if(token) {
    const accepted=await supabaseClient.rpc('arise_accept_invite',{invite_token:token});
    if(accepted.error) { alert(accepted.error.message); }
    else localStorage.setItem('arise-workspace-'+u.id,accepted.data);
    clearInviteFromUrl();
  }
  const spaces=await supabaseClient.rpc('arise_my_workspaces');
  if(spaces.error) throw spaces.error;
  if(spaces.data?.length) {
    const preferred=localStorage.getItem('arise-workspace-'+u.id);
    return spaces.data.find(w=>w.id===preferred) || spaces.data[0];
  }
  const name=u.user_metadata?.business_name || u.email?.split('@')[0] || 'My business';
  const found=await supabaseClient.from('organizations').select('id,name').eq('created_by',u.id).limit(1).maybeSingle();
  if(found.error) throw found.error;
  let org=found.data;
  if(!org) {
    const made=await supabaseClient.from('organizations').insert({name,created_by:u.id}).select('id,name').single();
    if(made.error) throw made.error;
    org=made.data;
  }
  const member=await supabaseClient.from('organization_members').insert({organization_id:org.id,user_id:u.id,role:'owner'});
  if(member.error) throw member.error;
  return org;
}
function clearInviteFromUrl() {
  const url = new URL(location.href);
  url.searchParams.delete('invite');
  url.searchParams.delete('auth');
  history.replaceState({}, '', url);
}
async function loadTeamContext() {
  teamMembers = [];
  const [members, spaces] = await Promise.all([
    supabaseClient.rpc('arise_team_members', {org: organization.id}),
    supabaseClient.rpc('arise_my_workspaces')
  ]);
  if (!members.error) teamMembers = members.data || [];
  if (!spaces.error) workspaces = spaces.data || [];
  currentRole = workspaces.find(w => w.id === organization.id)?.role || null;
}
function memberLabel(id) {
  return teamMembers.find(m => m.user_id === id)?.email || 'Unassigned';
}
function assigneeOptions(item) {
  return '<option value="">Unassigned</option>' + teamMembers.map(m =>
    `<option value="${esc(m.user_id)}" ${item?.assigned_to===m.user_id?'selected':''}>${esc(m.email)}</option>`
  ).join('');
}
function renderTeam(container) {
  const canInvite = ['owner','admin'].includes(currentRole);
  container.innerHTML = `<section class="panel"><div class="panel-head"><h3>Workspace</h3></div>
    <label for="workspaceSelect">Current workspace</label>
    <select id="workspaceSelect">${workspaces.map(w => `<option value="${esc(w.id)}" ${w.id===organization.id?'selected':''}>${esc(w.name)} · ${esc(w.role)}</option>`).join('')}</select></section>
    <section class="panel" style="margin-top:20px"><div class="panel-head"><h3>Team members</h3></div>
    <div class="list">${teamMembers.map(m => `<article class="commitment"><div><h4>${esc(m.email)}</h4><p>${esc(m.role)}${m.user_id===user.id?' · You':''}</p></div>
    ${currentRole==='owner' && m.role!=='owner' && m.user_id!==user.id ? `<div class="commitment-actions"><select data-role="${esc(m.user_id)}"><option value="member" ${m.role==='member'?'selected':''}>Member</option><option value="admin" ${m.role==='admin'?'selected':''}>Admin</option></select><button class="btn danger" data-remove-member="${esc(m.user_id)}">Remove</button></div>` : ''}</article>`).join('') || '<p class="muted">No team members available.</p>'}</div></section>
    ${canInvite ? `<section class="panel" style="margin-top:20px"><h3>Invite a teammate</h3>
      <form id="inviteForm"><div class="toolbar"><input id="inviteEmail" type="email" placeholder="Work email" required maxlength="254">
      <select id="inviteRole"><option value="member">Member</option>${currentRole==='owner'?'<option value="admin">Admin</option>':''}</select>
      <button class="btn" id="inviteSubmit">Send invitation</button></div></form>
      <p id="teamStatus" role="status" class="muted"></p><div id="inviteLinkBox"></div>
      <div class="panel-head"><h3>Pending invitations</h3></div><div id="pendingInvites"></div></section>` : ''}`;
  $('workspaceSelect').onchange = async e => {
    const next = workspaces.find(w => w.id === e.target.value);
    if (!next) return;
    localStorage.setItem('arise-workspace-'+user.id, next.id);
    await startWorkspace(user);
  };
  const status = message => { const el=$('teamStatus'); if(el) el.textContent=message; else alert(message); };
  container.querySelectorAll('[data-role]').forEach(el => el.onchange = async () => {
    const {error} = await supabaseClient.rpc('arise_manage_member', {org:organization.id, member_id:el.dataset.role, new_role:el.value});
    if(error) alert(error.message);
    await loadTeamContext(); renderTeam(container);
  });
  container.querySelectorAll('[data-remove-member]').forEach(el => el.onclick = async () => {
    if(!confirm('Remove this teammate from the workspace? Their assignments will be cleared.')) return;
    const {error} = await supabaseClient.rpc('arise_manage_member', {org:organization.id, member_id:el.dataset.removeMember, new_role:null});
    if(error) alert(error.message);
    await loadTeamContext(); await loadRows(); if(page==='team') renderTeam(container);
  });
  if (!canInvite) return;
  $('inviteForm').onsubmit = async e => {
    e.preventDefault(); $('inviteSubmit').disabled=true; status('Creating invitation…');
    try {
      const {data:token,error} = await supabaseClient.rpc('arise_create_invite', {
        org:organization.id,address:$('inviteEmail').value.trim(),invite_role:$('inviteRole').value
      });
      if(error) throw error;
      const url=new URL(location.origin+location.pathname); url.searchParams.set('invite',token);
      $('inviteLinkBox').innerHTML='<label>Invitation link <input id="inviteLink" readonly></label>';
      $('inviteLink').value=url.toString();
      const sent=await supabaseClient.functions.invoke('arise-send-invitation',{body:{token}});
      status(sent.error || !sent.data?.sent ? 'Invitation created. Email could not be sent. Share the link securely.' : 'Invitation email sent. You can also share the link securely.');
      await loadPendingInvites(container);
    } catch(error) { status(error.message || 'Could not create invitation.'); }
    finally { if($('inviteSubmit')) $('inviteSubmit').disabled=false; }
  };
  loadPendingInvites(container);
}
async function loadPendingInvites(container) {
  const box=$('pendingInvites'); if(!box) return;
  const {data,error}=await supabaseClient.rpc('arise_pending_invites',{org:organization.id});
  if(error){box.textContent='Could not load invitations.';return;}
  box.innerHTML=(data||[]).map(i=>`<div class="commitment"><div>${esc(i.email)} · ${esc(i.role)}<p>Expires ${esc(new Date(i.expires_at).toLocaleDateString())}</p></div><button class="btn danger" data-revoke="${esc(i.id)}">Revoke</button></div>`).join('') || '<p class="muted">No pending invitations.</p>';
  box.querySelectorAll('[data-revoke]').forEach(b=>b.onclick=async()=>{
    const {error}=await supabaseClient.rpc('arise_revoke_invite',{org:organization.id,invite_id:b.dataset.revoke});
    if(error) alert(error.message); else await loadPendingInvites(container);
  });
}
