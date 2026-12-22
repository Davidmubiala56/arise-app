let reminderPreference = null;

async function loadReminderPreference() {
  reminderPreference = null;
  const { data, error } = await supabaseClient.from('reminder_preferences')
    .select('email_enabled').eq('user_id', user.id).eq('organization_id', organization.id).maybeSingle();
  if (!error) reminderPreference = data?.email_enabled ?? false;
}

function renderReminders(container) {
  const due = activeRows().filter(r => isLate(r) || isSoon(r))
    .sort((a, b) => a.deadline.localeCompare(b.deadline));
  container.innerHTML = `<section class="panel"><div class="panel-head"><h3>Deadline reminders</h3></div>
    <p class="muted">Open commitments that are overdue or due within three days.</p>
    <div class="list">${due.length ? due.map(commitmentCard).join('') : '<div class="empty"><strong>You’re caught up.</strong>No deadlines need attention right now.</div>'}</div></section>
    <section class="panel" style="margin-top:20px"><h3>Email reminders</h3>
    <p class="muted">Receive one daily email for this workspace when commitments are overdue or due within three days. You can turn this off anytime.</p>
    <label><input id="emailReminderToggle" type="checkbox" ${reminderPreference ? 'checked' : ''} ${reminderPreference === null ? 'disabled' : ''}> Send me daily email reminders</label>
    <p id="reminderStatus" class="muted" role="status">${reminderPreference === null ? 'Could not load email preferences. Refresh to try again.' : ''}</p></section>`;
  wireCards();
  const toggle = $('emailReminderToggle');
  toggle.onchange = async () => {
    const enabled = toggle.checked, previous = reminderPreference;
    toggle.disabled = true;
    $('reminderStatus').textContent = 'Saving…';
    try {
      const { error } = await supabaseClient.from('reminder_preferences').upsert({
        user_id: user.id, organization_id: organization.id, email_enabled: enabled
      }, { onConflict: 'user_id,organization_id' });
      if (error) throw error;
      reminderPreference = enabled;
      $('reminderStatus').textContent = enabled ? 'Daily email reminders enabled.' : 'Email reminders disabled.';
    } catch (error) {
      toggle.checked = previous;
      $('reminderStatus').textContent = 'Could not save your preference. Please try again.';
    } finally { toggle.disabled = false; }
  };
}
