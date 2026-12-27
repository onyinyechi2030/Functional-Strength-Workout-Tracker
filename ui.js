/* Strength Companion — interface layer (v6.0.0)
   Presentation-only behavior: toasts, settings panes, day stepping, set notes,
   sync indicator, and dashboard bars. No workout data or sync logic lives here. */
(function () {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const ui = (window.SCUI = window.SCUI || {});

  /* ---------- Toast ---------- */
  let toastTimer;
  ui.toast = function (message, quiet) {
    const t = $('#toast');
    if (!t) return;
    t.textContent = message;
    t.classList.toggle('quiet', !!quiet);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), quiet ? 1200 : 2400);
  };

  /* ---------- Overview: time-by-activity bars ---------- */
  ui.paintMinutes = function () {
    const items = $$('#dashMinutes li');
    if (!items.length) return;
    const values = items.map(li => parseFloat($('b', li).textContent) || 0);
    const max = Math.max(...values, 1);
    items.forEach((li, i) => {
      const bar = $('u', li);
      if (bar) bar.style.width = (values[i] / max) * 100 + '%';
      li.classList.toggle('zero', values[i] === 0);
    });
  };

  /* ---------- Settings panes ---------- */
  ui.showPane = function (name) {
    $$('.seg-btn').forEach(b => {
      const on = b.dataset.pane === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $$('.pane').forEach(p => p.classList.toggle('active', p.id === name));
  };
  $$('.seg-btn').forEach(b => b.addEventListener('click', () => ui.showPane(b.dataset.pane)));
  ui.showPane('goals');

  /* Links like data-goto="settings:goals" */
  document.addEventListener('click', e => {
    const link = e.target.closest('[data-goto]');
    if (!link) return;
    const [view, pane] = link.dataset.goto.split(':');
    if (typeof showView === 'function') showView(view);
    if (pane) ui.showPane(pane);
  });

  /* ---------- Today: step through days ---------- */
  const dateInput = $('#workoutDate');
  function stepDay(delta) {
    if (!dateInput || !dateInput.value || typeof addDays !== 'function') return;
    dateInput.value = addDays(dateInput.value, delta);
    dateInput.dispatchEvent(new Event('change'));
  }
  const prev = $('#prevDay'), next = $('#nextDay');
  if (prev) prev.addEventListener('click', () => stepDay(-1));
  if (next) next.addEventListener('click', () => stepDay(1));

  /* ---------- Today: per-set notes ---------- */
  document.addEventListener('click', e => {
    const btn = e.target.closest('.note-toggle');
    if (!btn) return;
    const row = btn.closest('.setrow');
    if (!row) return;
    const open = row.classList.toggle('show-note');
    if (open) {
      const input = $('.notes', row);
      if (input) input.focus();
    }
  });

  /* ---------- Today: overflow menu ---------- */
  const menu = $('#dayMenu');
  document.addEventListener('click', e => {
    if (!menu || !menu.open) return;
    if (!menu.contains(e.target) || e.target.closest('.menu-item')) menu.open = false;
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu && menu.open) {
      menu.open = false;
      const s = $('summary', menu);
      if (s) s.focus();
    }
  });

  /* ---------- Today: keep the active day visible in the strip ---------- */
  const daybar = $('#daybar');
  if (daybar) {
    new MutationObserver(() => {
      const a = $('.daybtn.active', daybar);
      if (a && daybar.scrollWidth > daybar.clientWidth) {
        a.scrollIntoView({ inline: 'center', block: 'nearest' });
      }
    }).observe(daybar, { childList: true });
  }

  /* ---------- Header: cloud sync indicator ---------- */
  const chip = $('#syncChip');
  const cloudStatus = $('#cloudStatus');
  let wasReady = false;
  const labels = { ready: 'Synced', syncing: 'Syncing…', error: 'Sync problem', local: 'Local only' };
  function updateChip() {
    if (!chip || !cloudStatus) return;
    const state = ['ready', 'syncing', 'error', 'local'].find(c => cloudStatus.classList.contains(c)) || 'local';
    chip.dataset.state = state;
    $('span', chip).textContent = labels[state];
    if (state === 'ready' && !wasReady) {
      /* Once connected, tuck the setup steps away. */
      ['cfgStep', 'signinStep'].forEach(id => { const d = document.getElementById(id); if (d) d.open = false; });
    }
    wasReady = state === 'ready';
  }
  if (chip) {
    chip.addEventListener('click', () => {
      if (typeof showView === 'function') showView('settings');
      ui.showPane('cloud');
    });
  }
  if (cloudStatus) {
    new MutationObserver(updateChip).observe(cloudStatus, { attributes: true, attributeFilter: ['class'] });
    updateChip();
  }

  ui.paintMinutes();
})();

/* Strength Companion — link with the Daily Rhythm planner (v6.3.0)
   Adds walk and yoga minutes that were checked off in the planner on this device,
   and a link back to it. Exercises, goals, history and sync code are untouched.
   The planner reads this app's saved records itself; nothing here sends them anywhere. */
(function () {
  'use strict';
  const BOX = 'daily-rhythm:strength-outbox';
  const TYPES = { walking: 'Other Walking', yogaMobility: 'Other Yoga' };
  let lastEdit = 0, timer = null;

  const side = document.querySelector('.today-side');
  if (side && !document.querySelector('.planner-link')) {
    const link = document.createElement('a');
    link.className = 'planner-link'; link.href = '../Daily-Rhythm/'; link.textContent = 'Back to Daily Rhythm';
    link.style.cssText = 'display:inline-flex;align-items:center;min-height:44px;color:var(--accent-strong);font-weight:600;text-underline-offset:3px';
    side.prepend(link);
  }
  const badge = document.querySelector('.version-badge');
  if (badge) badge.textContent = 'v6.3.0';

  const read = () => { try { const a = JSON.parse(localStorage.getItem(BOX) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };

  /* With cloud sync set up, wait until this device has the latest records, so a newer day is never replaced. */
  function safeNow() {
    if (Date.now() - lastEdit < 2000) return false;
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return false;
    if (!localStorage.getItem('strengthCompanionFirebaseConfigV1')) return true;
    const t = document.querySelector('#cloudStatus b');
    return !!(navigator.onLine && t && t.textContent === 'Automatic sync active');
  }

  /* The same empty day the app itself would save if only an activity were logged. */
  function emptyRecord(date) {
    const keepProgram = PROGRAM, keepDay = activeDay;
    try {
      setProgramForDate(date); activeDay = dayIndexFromDate(date);
      const d = PROGRAM[activeDay];
      return { id: recordId(d.day, date), date, day: d.day, kind: d.kind, programSlot: d.slot || '', programVersion: 'three-required-v1',
        completionModel: d.completionModel || 'all', focus: d.focus, plannedCount: d.ex.length, totalMinutes: '',
        activities: { yogaMobility: [], walking: [], breathing: [], meditation: [] }, rpe: '', energyBefore: '', energyAfter: '', notes: '',
        exercises: clone(baseExercises()) };
    } finally { PROGRAM = keepProgram; activeDay = keepDay; }
  }

  function receive() {
    clearTimeout(timer);
    const box = read();
    if (!box.length) return;
    if (!safeNow()) { timer = setTimeout(receive, 1500); return; }
    const all = records(); let added = 0, openDay = false;
    const now = PROGRAM[activeDay] && recordId(PROGRAM[activeDay].day, workoutDateEl().value);
    for (const m of box) {
      const min = Math.round(Number(m && m.minutes));
      if (!m || !TYPES[m.kind] || !/^\d{4}-\d{2}-\d{2}$/.test(m.date || '') || m.date < THREE_REQUIRED_EFFECTIVE_DATE || m.date > isoToday() || !(min > 0 && min <= 600)) continue;
      const same = all.filter(r => r.date === m.date);
      const logged = same.some(r => (m.kind === 'walking' ? recordWalkingMinutes(r) : recordYogaMinutes(r)) > 0);
      if (logged) continue; // already logged here: leave it exactly as it is
      let rec = same[0];
      if (!rec) { rec = emptyRecord(m.date); all.push(rec); }
      const a = normalizeActivities(rec), item = { type: TYPES[m.kind], minutes: min, notes: 'From Daily Rhythm' };
      if (m.kind === 'walking') item.setting = '';
      rec.activities = { ...a, [m.kind]: [...a[m.kind], item] };
      rec.updatedAt = new Date().toISOString();
      if (rec.id === now) openDay = true;
      added++;
    }
    if (added) {
      setRecords(all);
      if (openDay) loadSaved(false);
      try { renderDaybar(); renderHistory(); } catch (e) {}
      notify('Added from Daily Rhythm');
    }
    const done = new Set(box.map(m => JSON.stringify(m)));
    localStorage.setItem(BOX, JSON.stringify(read().filter(m => !done.has(JSON.stringify(m)))));
  }

  for (const n of ['input', 'change']) document.addEventListener(n, e => { if (e.target.closest && e.target.closest('#workout')) lastEdit = Date.now(); }, true);
  /* Save a just-typed entry before leaving for the planner. */
  document.addEventListener('click', e => { if (e.target.closest('.planner-link') && Date.now() - lastEdit < 1000) saveSilently(); });
  window.addEventListener('storage', e => { if (e.key === BOX) receive(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) receive(); });
  window.addEventListener('online', receive);
  receive();
})();
