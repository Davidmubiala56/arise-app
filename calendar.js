let calendarMonth = null, calendarDay = null, calendarScope = 'all', calendarStatus = 'open', calendarMode = 'month';
function calendarKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
function calendarDate(key) {
  const [y,m,d]=key.split('-').map(Number);
  return new Date(y,m-1,d,12);
}
function calendarMove(amount) {
  calendarMonth=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth()+amount,1,12);
  calendarDay=calendarKey(calendarMonth);
  renderCalendar($('pageContent'));
}
function renderCalendar(container) {
  const today=dateLocal();
  if(!calendarMonth) {
    const now=calendarDate(today);
    calendarMonth=new Date(now.getFullYear(),now.getMonth(),1,12);
    calendarDay=today;
  }
  const filtered=rows.filter(r=>
    (calendarScope!=='mine'||r.assigned_to===user.id) &&
    (calendarStatus==='all'||(calendarStatus==='open'?!r.fulfilled:r.fulfilled))
  );
  const overdue=filtered.filter(r=>!r.fulfilled && r.deadline<today)
    .sort((a,b)=>a.deadline.localeCompare(b.deadline));
  const first=new Date(calendarMonth.getFullYear(),calendarMonth.getMonth(),1,12);
  const daysInMonth=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();
  const cellCount=Math.ceil((first.getDay()+daysInMonth)/7)*7;
  const byDate=new Map();
  for(const row of filtered) {
    if(!byDate.has(row.deadline)) byDate.set(row.deadline,[]);
    byDate.get(row.deadline).push(row);
  }
  let cells='';
  for(let i=0;i<cellCount;i++) {
    const date=new Date(first.getFullYear(),first.getMonth(),i-first.getDay()+1,12);
    const key=calendarKey(date), entries=byDate.get(key)||[], outside=date.getMonth()!==first.getMonth();
    const previews=entries.slice(0,2).map(r=>`<span class="cal-event ${r.fulfilled?'cal-done':r.deadline<today?'cal-late':''}">${esc(r.title)}</span>`).join('');
    cells+=`<button type="button" class="cal-cell ${outside?'cal-outside':''} ${key===calendarDay?'cal-selected':''}"
      data-cal-day="${key}" aria-pressed="${key===calendarDay}" aria-label="${esc(prettyDate(key))}, ${entries.length} commitments">
      <span class="cal-number ${key===today?'cal-today':''}">${date.getDate()}</span>
      ${previews}${entries.length>2?`<span class="cal-extra">+${entries.length-2} more</span>`:''}</button>`;
  }
  const agenda=calendarMode==='overdue'?overdue:(byDate.get(calendarDay)||[]);
  container.innerHTML=`<div class="welcome"><div><h2>Deadline calendar</h2><p>Plan commitments and see what needs attention.</p></div>
    <button class="btn" id="calendarNew">＋ New commitment</button></div>
    <section class="panel"><div class="toolbar">
      <label>Assignment <select id="calScope"><option value="all" ${calendarScope==='all'?'selected':''}>Everyone</option><option value="mine" ${calendarScope==='mine'?'selected':''}>Assigned to me</option></select></label>
      <label>Status <select id="calStatus"><option value="open" ${calendarStatus==='open'?'selected':''}>Open</option><option value="all" ${calendarStatus==='all'?'selected':''}>All</option><option value="done" ${calendarStatus==='done'?'selected':''}>Fulfilled</option></select></label>
      <button class="btn ${calendarMode==='month'?'':'secondary'}" id="calMonthMode">Calendar</button>
      <button class="btn ${calendarMode==='overdue'?'':'secondary'}" id="calLateMode">Overdue (${overdue.length})</button>
      <button class="btn secondary" id="calSync">Google / Outlook</button>
    </div>
    ${calendarMode==='month'?`<div class="cal-header"><h3>${esc(first.toLocaleDateString(undefined,{month:'long',year:'numeric'}))}</h3>
      <div class="commitment-actions"><button class="btn secondary" id="calPrev" aria-label="Previous month">‹</button>
      <button class="btn secondary" id="calToday">Today</button><button class="btn secondary" id="calNext" aria-label="Next month">›</button></div></div>
      <div class="cal-grid">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=>`<div class="cal-weekday">${d}</div>`).join('')}${cells}</div>`:''}
    </section><section class="panel" style="margin-top:20px"><div class="panel-head"><h3>${calendarMode==='overdue'?'Overdue commitments':esc(prettyDate(calendarDay))}</h3></div>
    <div class="list">${agenda.map(commitmentCard).join('')||'<div class="empty">No matching commitments.</div>'}</div></section>`;
  $('calendarNew').onclick=()=>{openForm();if(calendarMode==='month')$('fDeadline').value=calendarDay;};
  $('calScope').onchange=e=>{calendarScope=e.target.value;renderCalendar(container);};
  $('calStatus').onchange=e=>{calendarStatus=e.target.value;renderCalendar(container);};
  $('calMonthMode').onclick=()=>{calendarMode='month';renderCalendar(container);};
  $('calLateMode').onclick=()=>{calendarMode='overdue';if(calendarStatus==='done')calendarStatus='open';renderCalendar(container);};
  $('calSync').onclick=openCalendarSync;
  if(calendarMode==='month') {
    $('calPrev').onclick=()=>calendarMove(-1); $('calNext').onclick=()=>calendarMove(1);
    $('calToday').onclick=()=>{const now=calendarDate(today);calendarMonth=new Date(now.getFullYear(),now.getMonth(),1,12);calendarDay=today;renderCalendar(container);};
    container.querySelectorAll('[data-cal-day]').forEach(b=>b.onclick=()=>{
      calendarDay=b.dataset.calDay;const date=calendarDate(calendarDay);
      calendarMonth=new Date(date.getFullYear(),date.getMonth(),1,12);renderCalendar(container);
    });
  }
  wireCards();
}
