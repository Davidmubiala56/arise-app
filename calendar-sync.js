let calendarFeed = null;
async function openCalendarSync() {
  const root=$('modalRoot');
  root.innerHTML=`<div id="syncBackdrop" style="position:fixed;inset:0;background:#122b2780;z-index:20;display:grid;place-items:center;padding:18px">
    <section class="panel" role="dialog" aria-modal="true" aria-labelledby="syncTitle" style="width:min(100%,590px);max-height:92vh;overflow:auto">
    <div class="panel-head"><h3 id="syncTitle">Calendar subscriptions</h3><button class="btn ghost" id="syncClose" aria-label="Close">✕</button></div>
    <p class="muted">Subscribe in Google Calendar or Outlook to see open A.R.I.S.E. deadlines. Updates are read-only and may take time to appear.</p>
    <div id="syncContent"><p class="muted">Loading subscription settings…</p></div></section></div>`;
  const close=()=>{root.innerHTML='';};
  $('syncClose').onclick=close;
  $('syncBackdrop').onclick=e=>{if(e.target.id==='syncBackdrop')close();};
  const {data,error}=await supabaseClient.rpc('arise_calendar_link',{org:organization.id,operation:'get'});
  if(!$('syncContent')) return;
  if(error){$('syncContent').textContent='Could not load subscription settings.';return;}
  calendarFeed=data; renderCalendarSyncSettings();
}
function calendarFeedUrl() {
  return calendarFeed ? `${supabaseClient.supabaseUrl}/functions/v1/arise-calendar-feed?token=${encodeURIComponent(calendarFeed.token)}` : '';
}
function renderCalendarSyncSettings() {
  const box=$('syncContent'); if(!box)return;
  box.innerHTML=`<p class="muted">Anyone with the private link can read the selected deadlines. Only share it with your calendar provider.</p>
    <div class="field"><label for="syncScope">Included commitments</label><select id="syncScope">
      <option value="mine" ${calendarFeed?.scope!=='workspace'?'selected':''}>Assigned to me</option>
      <option value="workspace" ${calendarFeed?.scope==='workspace'?'selected':''}>Entire workspace</option></select></div>
    <p class="muted">Changing the scope replaces the link. Subscribe again with the new link.</p>
    <button class="btn" id="syncCreate">${calendarFeed?'Update subscription':'Create private link'}</button>
    ${calendarFeed?`<div class="field"><label for="syncUrl">Private subscription URL</label>
      <input id="syncUrl" readonly></div><div class="commitment-actions">
      <button class="btn secondary" id="syncCopy">Copy link</button>
      <button class="btn secondary" id="syncRotate">Replace link</button>
      <button class="btn danger" id="syncRevoke">Revoke link</button></div>`:''}
    <p id="syncStatus" class="muted" role="status"></p>
    <h3>Google Calendar</h3><p class="muted">On a computer, open Other calendars → Add → From URL. Paste the private link and add the calendar.</p>
    <h3>Outlook</h3><p class="muted">Open Calendar → Add calendar → Subscribe from web. Paste the private link and choose Import.</p>`;
  if(calendarFeed) $('syncUrl').value=calendarFeedUrl();
  const change=async operation=>{
    const scope=$('syncScope').value;
    const {data,error}=await supabaseClient.rpc('arise_calendar_link',{org:organization.id,operation,requested_scope:scope});
    if(!$('syncContent'))return;
    if(error){$('syncStatus').textContent=error.message;return;}
    calendarFeed=data;renderCalendarSyncSettings();
    $('syncStatus').textContent=operation==='revoke'?'Link revoked.':'Subscription link ready.';
  };
  $('syncCreate').onclick=()=>change('create');
  if(calendarFeed) {
    $('syncCopy').onclick=async()=>{
      try { await navigator.clipboard.writeText(calendarFeedUrl());$('syncStatus').textContent='Link copied.'; }
      catch { $('syncUrl').select();$('syncStatus').textContent='Copy the selected link.'; }
    };
    $('syncRotate').onclick=()=>{if(confirm('Replace this link? Existing subscriptions will stop updating.'))change('rotate');};
    $('syncRevoke').onclick=()=>{if(confirm('Revoke this private link?'))change('revoke');};
  }
}
