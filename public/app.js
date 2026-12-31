/* Mathnasium Operations Console - front end.
   Hand-rolled SVG charts: thin marks, hairline grids, direct labels, tabular
   figures. Every person's name is inserted with textContent, never innerHTML. */

(() => {
  const $ = (sel) => document.querySelector(sel);
  const tooltip = $('#tooltip');

  const state = {
    overview: null,
    trends: [],
    rosters: new Map(),
    detail: null,
    cohorts: null,
    center: '',
    days: 30,
    search: '',
    queueTab: 'runningOut',
    pinned: null,
    map: null,
    layers: null,
  };

  // ---------- DOM helper ----------
  const SVG_TAGS = ['svg', 'g', 'rect', 'path', 'line', 'circle', 'text', 'polyline', 'polygon'];
  function h(tag, attrs = {}, children = []) {
    const ns = SVG_TAGS.includes(tag) ? 'http://www.w3.org/2000/svg' : null;
    const el = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null) continue;
      if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
    for (const c of [].concat(children)) if (c) el.appendChild(c);
    return el;
  }

  // ---------- formatting ----------
  const nf = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
  const money = (n) => (n == null ? '—' : '$' + Math.round(n).toLocaleString('en-US'));
  const moneyShort = (n) => {
    if (n == null) return '—';
    const v = Math.round(n);
    return v >= 10000 ? '$' + Math.round(v / 1000) + 'k' : '$' + v.toLocaleString('en-US');
  };
  const signed = (n) => (n == null ? '—' : (n > 0 ? '+' : '') + nf(n));
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
  const timeOnly = (s) => { const m = /(\d{1,2}:\d{2})(?::\d{2})?\s*(AM|PM)/i.exec(s || ''); return m ? `${m[1]} ${m[2].toUpperCase()}` : '—'; };

  function niceTicks(max) {
    if (max <= 0) return [0, 1];
    const step = Math.pow(10, Math.floor(Math.log10(max)));
    let unit = step;
    if (max / step >= 5) unit = step * 2;
    if (max / step >= 10) unit = step * 5;
    const top = Math.ceil(max / unit) * unit;
    const out = [];
    for (let v = 0; v <= top; v += unit) out.push(v);
    return out;
  }

  // ---------- tooltip ----------
  function showTip(evt, rows) {
    tooltip.replaceChildren(...rows);
    tooltip.hidden = false;
    const pad = 14;
    let x = evt.clientX + pad;
    let y = evt.clientY + pad;
    const r = tooltip.getBoundingClientRect();
    if (x + r.width > window.innerWidth - 8) x = evt.clientX - r.width - pad;
    if (y + r.height > window.innerHeight - 8) y = evt.clientY - r.height - pad;
    tooltip.style.left = x + 'px';
    tooltip.style.top = y + 'px';
  }
  const tipRows = (value, label) => [
    h('span', { class: 'tip-value', text: String(value) }),
    h('span', { text: label }),
  ];
  const hideTip = () => { tooltip.hidden = true; };

  // ---------- data ----------
  async function apiFetch(path) {
    const res = await fetch(path);
    if (res.status === 401) throw { auth: true };
    if (!res.ok) {
      let msg = 'Request failed (' + res.status + ')';
      try { msg = (await res.json()).error || msg; } catch (e) { /* non-JSON */ }
      throw { msg, status: res.status };
    }
    return res.json();
  }
  const loadOverview = async () => { state.overview = await apiFetch('/api/overview'); };
  async function loadTrends() {
    const q = new URLSearchParams({ days: state.days });
    if (state.center) q.set('center', state.center);
    state.trends = (await apiFetch('/api/trends?' + q)).days;
  }
  async function loadDetail() {
    try { state.detail = await apiFetch(state.center ? '/api/center/' + state.center : '/api/center/all'); }
    catch (e) { if (e && e.auth) throw e; state.detail = null; }
  }
  async function loadCohorts() {
    try { state.cohorts = await apiFetch('/api/cohorts' + (state.center ? '?center=' + state.center : '')); }
    catch (e) { if (e && e.auth) throw e; state.cohorts = null; }
  }
  async function loadRosters() {
    if (!state.overview) return;
    const wanted = state.center
      ? state.overview.centers.filter((c) => String(c.id) === state.center)
      : state.overview.centers;
    await Promise.all(wanted.map(async (c) => {
      state.rosters.set(c.id, (await apiFetch('/api/roster/' + c.id)).students || []);
    }));
  }

  const visibleCenters = () => (!state.overview ? []
    : state.center ? state.overview.centers.filter((c) => String(c.id) === state.center) : state.overview.centers);

  // ================= TIER 1: headline =================
  function dollarsAtRisk(d) {
    return (d && d.expiring || []).reduce((a, e) => a + (Number(e.monthly) || 0), 0);
  }

  function renderHeadline() {
    const d = state.detail;
    const o = state.overview;
    const co = state.cohorts;
    const centers = visibleCenters();
    const sum = (f) => centers.reduce((a, c) => a + (f(c) || 0), 0);
    const anyLive = centers.some((c) => c.checkedIn != null);
    const visitsToday = anyLive ? sum((c) => c.visitsToday) : null;
    const typical = centers.some((c) => c.typicalVisits != null) ? sum((c) => c.typicalVisits) : null;
    const months = (co && co.months) || [];
    const thisMonth = months[months.length - 1] || null;
    const atRisk = dollarsAtRisk(d);

    // One plain sentence stating direction. Facts only, no alarm language.
    const lead = $('#headlineLead');
    if (d && co && thisMonth) {
      const t = co.totals || {};
      const net12 = (t.joined12 || 0) - (t.left12 || 0);
      const dirClass = thisMonth.net < 0 ? 'dir-down' : thisMonth.net > 0 ? 'dir-up' : '';
      lead.replaceChildren(
        document.createTextNode(`${co.scope}: `),
        h('b', { text: nf(d.active) }),
        document.createTextNode(' active students. This month '),
        h('b', { class: dirClass, text: signed(thisMonth.net) }),
        document.createTextNode(` (${thisMonth.joined} joined, ${thisMonth.left} left). Over 12 months `),
        h('b', { class: net12 < 0 ? 'dir-down' : 'dir-up', text: signed(net12) }),
        document.createTextNode(thisMonth.medianStay != null
          ? `. Students who left this month had stayed a median of ${thisMonth.medianStay} months.`
          : '.'),
      );
    } else if (d) {
      lead.replaceChildren(document.createTextNode(`${d.scope || 'All centers'}: ${nf(d.active)} active students.`));
    } else {
      lead.replaceChildren(document.createTextNode('Loading…'));
    }

    const delta = (n, label, invert) => {
      if (n == null) return h('div', { class: 'stat-delta flat', text: label || '' });
      const good = invert ? n < 0 : n > 0;
      const cls = n === 0 ? 'flat' : good ? 'up' : 'down';
      return h('div', { class: 'stat-delta ' + cls, text: `${signed(n)} ${label}` });
    };

    const cells = [];
    cells.push({
      label: 'Active students',
      value: nf(d && d.active),
      delta: thisMonth ? delta(thisMonth.net, 'this month') : null,
      note: d ? `${nf(d.enrolled)} enrolled · ${nf(d.holds)} on hold` : '',
    });
    cells.push({
      label: 'Joined / left this month',
      value: thisMonth ? `${thisMonth.joined} / ${thisMonth.left}` : '—',
      small: true,
      delta: thisMonth ? delta(thisMonth.net, 'net') : null,
      note: co && co.totals ? `12 mo: ${co.totals.joined12} in, ${co.totals.left12} out` : '',
    });
    cells.push({
      label: 'Visits today',
      value: nf(visitsToday),
      delta: typical != null && visitsToday != null ? delta(visitsToday - typical, `vs typical ${(centers[0] && centers[0].weekday || '').slice(0, 3)}`) : null,
      note: anyLive ? `${nf(sum((c) => c.checkedIn))} in the centers now` : '',
    });
    cells.push({
      label: 'Monthly recurring',
      value: d ? moneyShort(d.expectedMonthly) : '—',
      small: true,
      note: d && d.expectedMonthly && d.enrollmentCount
        ? `${money(d.expectedMonthly / Math.max(1, d.enrollmentCount - (d.packageStudents || 0)))} per member` : '',
    });
    cells.push({
      label: 'Expiring in 30 days',
      value: atRisk ? moneyShort(atRisk) : '—',
      small: true,
      note: d ? `${(d.expiring || []).length} memberships` : '',
      warn: atRisk > 0,
    });

    $('#statStrip').replaceChildren(...cells.map((c) => h('div', { class: 'stat' }, [
      h('div', { class: 'stat-label', text: c.label }),
      h('div', { class: 'stat-value' + (c.small ? ' sm' : ''), text: String(c.value) }),
      c.delta || null,
      c.note ? h('div', { class: 'stat-note', text: c.note }) : null,
    ])));
  }

  // ================= center scoreboard =================
  function renderScoreboard() {
    const o = state.overview;
    if (!o) return;
    const byCenter = new Map(((state.detail && state.detail.byCenter) || []).map((c) => [c.id, c]));
    const flow = (state.cohorts && state.cohorts.byCenter) || {};
    const rows = o.centers.map((c) => {
      const d = byCenter.get(c.id) || {};
      const f = flow[c.id] || {};
      const expiringCount = d.expiring || 0;
      const vsTypical = c.typicalVisits != null && c.visitsToday != null ? c.visitsToday - c.typicalVisits : null;
      const vsLastWeek = c.lastWeekVisits ? c.weekVisits - c.lastWeekVisits : null;
      return { c, d, f, vsTypical, vsLastWeek, expiringCount };
    });
    // worst week-over-week first: the centre in trouble floats to the top
    rows.sort((a, b) => (a.vsLastWeek ?? 0) - (b.vsLastWeek ?? 0));

    const numCell = (v, { signed: sgn = false, flagNeg = false, text = null } = {}) => {
      const cls = 'num' + (flagNeg && v != null && v < 0 ? ' flag' : (flagNeg && v != null && v > 0 ? ' good' : ''));
      return h('td', { class: cls, text: text != null ? text : (v == null ? '—' : (sgn ? signed(v) : nf(v))) });
    };

    $('#scoreTable tbody').replaceChildren(...rows.map(({ c, d, f, vsTypical, vsLastWeek, expiringCount }) => {
      const staffing = c.understaffedToday > 0
        ? h('span', { class: 'chip critical', text: `${c.understaffedToday} min short` })
        : c.ratioLevel === 'warn' ? h('span', { class: 'chip warning', text: 'tight' })
          : c.checkedIn ? h('span', { class: 'chip good', text: 'covered' })
            : h('span', { class: 'chip neutral', text: 'quiet' });
      const tr = h('tr', {
        class: 'clickable' + (String(c.id) === state.center ? ' selected' : ''),
        onclick: () => setCenter(String(c.id) === state.center ? '' : String(c.id)),
      }, [
        h('td', { class: 'name', text: c.name }),
        numCell(c.checkedIn),
        numCell(c.visitsToday),
        numCell(vsTypical, { signed: true, flagNeg: true }),
        numCell(c.weekVisits),
        numCell(vsLastWeek, { signed: true, flagNeg: true }),
        numCell(d.active),
        numCell(f.net, { signed: true, flagNeg: true }),
        numCell(expiringCount),
        numCell(null, { text: d.expectedMonthly != null ? moneyShort(d.expectedMonthly) : '—' }),
        h('td', {}, staffing),
      ]);
      return tr;
    }));
  }

  // ================= needs attention =================
  const QUEUE_TABS = [
    { key: 'runningOut', label: 'Running out', empty: 'Nobody is close to running out of sessions.' },
    { key: 'expiring', label: 'Expiring', empty: 'No memberships end in the next 30 days.' },
    { key: 'belowAverage', label: 'Attendance dropped', empty: 'Attendance is on track.' },
    { key: 'holdsList', label: 'On hold', empty: 'No students are on hold.' },
  ];

  function renderQueue() {
    const d = state.detail;
    if (!d) return;
    const all = !state.center;
    const lists = {
      runningOut: d.runningOut || [], expiring: d.expiring || [],
      belowAverage: d.belowAverage || [], holdsList: d.holdsList || [],
    };
    if (!lists[state.queueTab]) state.queueTab = 'runningOut';

    $('#queueTabs').replaceChildren(...QUEUE_TABS.map((t) => h('button', {
      type: 'button', role: 'tab', class: 'tab' + (state.queueTab === t.key ? ' active' : ''),
      'aria-selected': String(state.queueTab === t.key), 'data-tab': t.key,
    }, [
      h('span', { text: t.label }),
      h('span', { class: 'count', text: String(lists[t.key].length) }),
    ])));

    const rows = lists[state.queueTab];
    const tab = QUEUE_TABS.find((t) => t.key === state.queueTab);
    let cols; let cell;
    if (state.queueTab === 'runningOut') {
      cols = ['Student', all ? 'Center' : null, 'Plan', 'Left', 'Last seen'];
      cell = (r) => [
        h('td', { text: r.plan || '—' }),
        h('td', { class: 'num' + (r.sessionsLeft <= 1 ? ' flag' : ''), text: String(r.sessionsLeft) }),
        h('td', { class: 'num', text: r.daysSinceVisit == null ? '—' : `${r.daysSinceVisit}d` }),
      ];
    } else if (state.queueTab === 'expiring') {
      cols = ['Student', all ? 'Center' : null, 'Plan', 'Ends in', 'Monthly'];
      cell = (r) => [
        h('td', {}, [
          h('span', { text: r.plan || '—' }),
          r.recurring ? h('span', { class: 'chip neutral', style: 'margin-left:6px', text: 'auto' }) : null,
        ]),
        h('td', { class: 'num' + (r.daysLeft <= 7 ? ' flag' : ''), text: r.daysLeft === 0 ? 'today' : `${r.daysLeft}d`, title: r.endDate }),
        h('td', { class: 'num', text: money(r.monthly) }),
      ];
    } else if (state.queueTab === 'belowAverage') {
      cols = ['Student', all ? 'Center' : null, 'School', 'Last seen'];
      cell = (r) => [
        h('td', { text: r.school || '—' }),
        h('td', { class: 'num', text: r.daysSinceVisit == null ? '—' : `${r.daysSinceVisit}d` }),
      ];
    } else {
      cols = ['Student', all ? 'Center' : null, 'School', 'On hold'];
      cell = (r) => [
        h('td', { text: r.school || '—' }),
        h('td', { class: 'num' + (r.daysOnHold >= 30 ? ' flag' : ''), text: r.daysOnHold == null ? '—' : `${r.daysOnHold}d${r.exact ? '' : '*'}` }),
      ];
    }

    const LIMIT = 12;
    const shown = rows.slice(0, LIMIT);
    const wrap = $('#queueWrap');
    wrap.hidden = rows.length === 0;
    wrap.replaceChildren(h('table', { class: 'data-table' }, [
      h('thead', {}, h('tr', {}, cols.filter(Boolean).map((c) => h('th', { class: ['Left', 'Last seen', 'Ends in', 'Monthly', 'On hold'].includes(c) ? 'num' : '', text: c })))),
      h('tbody', {}, shown.map((r) => h('tr', {}, [
        h('td', { class: 'name', text: r.name || '—' }),
        all ? h('td', { text: r.center || '—' }) : null,
        ...cell(r),
      ].filter(Boolean)))),
    ]));
    const note = $('#queueNote');
    const inexact = state.queueTab === 'holdsList' && rows.some((r) => !r.exact);
    note.textContent = rows.length > LIMIT
      ? `showing ${LIMIT} of ${rows.length}, most urgent first`
      : inexact ? '* estimated from last visit' : '';
    const empty = $('#queueEmpty');
    empty.hidden = rows.length > 0;
    empty.textContent = tab.empty;
  }

  // ================= understaffed coverage (only when it happened) =================
  const RATIO_BAD = 6;
  const isBad = (p) => p.s > 0 && (p.e === 0 || p.s / p.e > RATIO_BAD);
  const hourLabel = (hh) => (hh === 12 ? '12p' : hh > 12 ? (hh - 12) + 'p' : hh + 'a');
  const fmtClock = (m) => { const hh = Math.floor(m / 60); return `${hh % 12 || 12}:${String(m % 60).padStart(2, '0')} ${hh >= 12 ? 'PM' : 'AM'}`; };

  function coverageSvg(c) {
    const pts = c.coverage || [];
    const W = 620; const H = 120; const left = 26; const right = 8; const top = 8; const bottom = 18;
    const iw = W - left - right; const ih = H - top - bottom;
    const T0 = 9 * 60; const T1 = 21 * 60;
    const x = (t) => left + ((t - T0) / (T1 - T0)) * iw;
    const max = Math.max(4, ...pts.map((p) => Math.max(p.s, p.e)));
    const y = (v) => top + ih - (v / max) * ih;
    const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Students and instructors through the day at ${c.name}` });
    for (const hh of [10, 12, 14, 16, 18, 20]) {
      svg.appendChild(h('line', { x1: x(hh * 60), y1: top, x2: x(hh * 60), y2: top + ih, stroke: 'var(--hairline)', 'stroke-width': 1 }));
      svg.appendChild(h('text', { x: x(hh * 60), y: H - 5, 'text-anchor': 'middle', text: hourLabel(hh) }));
    }
    svg.appendChild(h('text', { x: left - 4, y: top + 8, 'text-anchor': 'end', text: String(max) }));
    if (!pts.length) return svg;
    let start = null; const bands = [];
    pts.forEach((p, i) => {
      if (isBad(p) && start == null) start = p.t;
      if ((!isBad(p) || i === pts.length - 1) && start != null) { bands.push([start, isBad(p) ? p.t + 15 : p.t]); start = null; }
    });
    for (const [a, b] of bands) svg.appendChild(h('rect', { x: x(a), y: top, width: Math.max(2, x(b) - x(a)), height: ih, fill: 'var(--crit-bg)' }));
    const sPts = pts.map((p) => `${x(p.t)},${y(p.s)}`).join(' ');
    svg.appendChild(h('path', { d: `M${x(pts[0].t)},${y(0)} L${sPts.split(' ').join(' L')} L${x(pts[pts.length - 1].t)},${y(0)} Z`, fill: 'var(--mark-wash)' }));
    svg.appendChild(h('polyline', { points: sPts, fill: 'none', stroke: 'var(--mark-1)', 'stroke-width': 1.75 }));
    svg.appendChild(h('polyline', { points: pts.map((p) => `${x(p.t)},${y(p.e)}`).join(' '), fill: 'none', stroke: 'var(--mark-2)', 'stroke-width': 1.75 }));
    svg.appendChild(h('rect', {
      x: left, y: top, width: iw, height: ih, fill: 'transparent',
      onpointermove: (e) => {
        const r = svg.getBoundingClientRect();
        const t = T0 + (((e.clientX - r.left) / r.width * W - left) / iw) * (T1 - T0);
        let best = pts[0];
        for (const p of pts) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
        const ratio = best.e ? `${Math.round((best.s / best.e) * 10) / 10}:1` : (best.s ? 'nobody on the floor' : '—');
        showTip(e, tipRows(`${best.s} students · ${best.e} instructors`, `${fmtClock(best.t)} · ${ratio}`));
      },
      onpointerleave: hideTip,
    }));
    return svg;
  }

  function renderCoverage() {
    const short = visibleCenters().filter((c) => c.understaffedToday > 0);
    const sec = $('#coverageSection');
    sec.hidden = short.length === 0;
    if (!short.length) return;
    $('#coverageChart').replaceChildren(...short.map((c) => h('div', { style: 'margin-bottom:14px' }, [
      h('div', { style: 'display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px' }, [
        h('span', { style: 'font-size:13px;font-weight:600', text: c.name }),
        h('span', { class: 'muted', text: `${c.understaffedToday} minutes over 6:1 today` }),
      ]),
      coverageSvg(c),
    ])));
  }

  // ================= growth charts =================
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];
  const shortMonth = (key) => MONTH_NAMES[Number(key.slice(5, 7)) - 1].slice(0, 3);
  const monthLabelOf = (k) => `${MONTH_NAMES[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
  const monthsOf = () => (state.cohorts && state.cohorts.months) || [];
  const pinnedRow = () => monthsOf().find((m) => m.month === state.pinned) || null;

  function resolveMonthQuery(raw) {
    const months = monthsOf();
    if (!months.length) return null;
    const q = String(raw || '').trim().toLowerCase();
    if (!q) return null;
    const best = (fn, filter = () => true) => {
      const pool = months.filter(filter);
      return pool.length ? pool.reduce(fn).month : null;
    };
    if (/^(this|current) month$/.test(q)) return months[months.length - 1].month;
    if (/^last month$/.test(q)) return (months[months.length - 2] || months[months.length - 1]).month;
    if (/best|biggest gain|grew/.test(q)) return best((a, b) => (b.net > a.net ? b : a));
    if (/worst|biggest drop|biggest loss|decline/.test(q)) return best((a, b) => (b.net < a.net ? b : a));
    if (/most joined|most new|busiest/.test(q)) return best((a, b) => (b.joined > a.joined ? b : a));
    if (/most left|churn/.test(q)) return best((a, b) => (b.left > a.left ? b : a));
    if (/longest stay/.test(q)) return best((a, b) => ((b.medianStay || 0) > (a.medianStay || 0) ? b : a), (m) => m.medianStay != null);
    if (/shortest stay/.test(q)) return best((a, b) => ((b.medianStay || 0) < (a.medianStay || 0) ? b : a), (m) => m.medianStay != null);
    const iso = /(\d{4})[-/](\d{1,2})/.exec(q);
    if (iso) return (months.find((m) => m.month === `${iso[1]}-${String(iso[2]).padStart(2, '0')}`) || {}).month || null;
    const us = /^(\d{1,2})[-/](\d{4})$/.exec(q);
    if (us) return (months.find((m) => m.month === `${us[2]}-${String(us[1]).padStart(2, '0')}`) || {}).month || null;
    const name = MONTH_NAMES.findIndex((n) => q.startsWith(n.slice(0, 3).toLowerCase()));
    if (name >= 0) {
      const yr = /(\d{4})/.exec(q);
      const mm = String(name + 1).padStart(2, '0');
      if (yr) return (months.find((m) => m.month === `${yr[1]}-${mm}`) || {}).month || null;
      for (let i = months.length - 1; i >= 0; i--) if (months[i].month.slice(5) === mm) return months[i].month;
    }
    return null;
  }

  function setPinned(key, fromInput) {
    state.pinned = key || null;
    if (!fromInput) $('#monthSearch').value = key ? monthLabelOf(key) : '';
    renderGrowth();
  }

  function renderFinder() {
    const months = monthsOf();
    const box = $('#finderChips');
    if (!months.length) { box.replaceChildren(); return; }
    const worst = months.reduce((a, b) => (b.net < a.net ? b : a));
    const best = months.reduce((a, b) => (b.net > a.net ? b : a));
    const shortcuts = [
      { label: 'This month', key: months[months.length - 1].month },
      { label: 'Worst', key: worst.month, val: signed(worst.net) },
      { label: 'Best', key: best.month, val: signed(best.net) },
    ];
    box.replaceChildren(...shortcuts.map((s) => h('button', {
      type: 'button', class: 'chip-btn' + (state.pinned === s.key ? ' active' : ''),
      onclick: () => setPinned(state.pinned === s.key ? null : s.key),
      text: s.val ? `${s.label} ${s.val}` : s.label,
    })));

    const strip = $('#pinStrip');
    const row = pinnedRow();
    if (!row) { strip.hidden = true; strip.replaceChildren(); return; }
    const i = months.indexOf(row);
    const prev = i > 0 ? months[i - 1] : null;
    const d = (cur, before, invert) => {
      if (before == null || cur == null) return h('div', { class: 'pd flat', text: '—' });
      const diff = Math.round((cur - before) * 10) / 10;
      const good = invert ? diff < 0 : diff > 0;
      return h('div', { class: 'pd ' + (diff === 0 ? 'flat' : good ? 'up' : 'down'), text: `${signed(diff)} vs ${shortMonth(prev.month)}` });
    };
    const cell = (pl, pv, pd) => h('div', { class: 'pin-cell' }, [
      h('div', { class: 'pl', text: pl }), h('div', { class: 'pv', text: pv }), pd,
    ]);
    strip.hidden = false;
    strip.replaceChildren(
      cell('Month', row.label, h('div', { class: 'pd flat', text: state.cohorts.scope })),
      cell('Joined', String(row.joined), d(row.joined, prev && prev.joined)),
      cell('Left', String(row.left), d(row.left, prev && prev.left, true)),
      cell('Net', signed(row.net), d(row.net, prev && prev.net)),
      cell('Active at end', nf(row.active), d(row.active, prev && prev.active)),
      cell('Kept', row.retention == null ? '—' : row.retention + '%', d(row.retention, prev && prev.retention)),
      cell('Median stay', row.medianStay == null ? '—' : row.medianStay + ' mo',
        h('div', { class: 'pd flat', text: row.leaverCount ? `${row.leaverCount} left` : 'nobody left' })),
    );
  }

  function growthGeom(W, H, left, right, top, bottom) {
    const months = monthsOf();
    const iw = W - left - right;
    const step = iw / Math.max(1, months.length);
    return { months, iw, ih: H - top - bottom, step, xMid: (i) => left + i * step + step / 2 };
  }
  function monthTicks(svg, g, H) {
    const n = g.months.length;
    const every = n > 30 ? 6 : n > 18 ? 3 : 2;
    g.months.forEach((m, i) => {
      if (i % every !== 0 && i !== n - 1) return;
      svg.appendChild(h('text', { x: g.xMid(i), y: H - 5, 'text-anchor': 'middle', text: shortMonth(m.month) + (m.month.slice(5, 7) === '01' || i === 0 ? ` ’${m.month.slice(2, 4)}` : '') }));
    });
  }
  function pinMark(svg, g, top, ih) {
    if (!state.pinned) return;
    const i = g.months.findIndex((m) => m.month === state.pinned);
    if (i < 0) return;
    svg.appendChild(h('rect', { x: g.xMid(i) - g.step / 2, y: top, width: g.step, height: ih, fill: 'var(--surface-sunk)' }));
    svg.appendChild(h('line', { x1: g.xMid(i), y1: top, x2: g.xMid(i), y2: top + ih, stroke: 'var(--brand)', 'stroke-width': 1.5 }));
  }
  function hitAreas(svg, g, top, ih, tipFor) {
    g.months.forEach((m, i) => svg.appendChild(h('rect', {
      x: g.xMid(i) - g.step / 2, y: top, width: g.step, height: ih, fill: 'transparent', style: 'cursor:pointer',
      onpointermove: (e) => showTip(e, tipFor(m)), onpointerleave: hideTip,
      onclick: () => setPinned(state.pinned === m.month ? null : m.month),
    })));
  }

  function renderFlowChart() {
    const box = $('#flowChart');
    const W = 1120; const H = 280; const left = 42; const right = 16; const top = 14; const bottom = 22;
    const g = growthGeom(W, H, left, right, top, bottom);
    if (!g.months.length) { box.replaceChildren(h('p', { class: 'empty', text: 'Loading enrollment history…' })); return; }
    const max = Math.max(1, ...g.months.map((m) => Math.max(m.joined, m.left)));
    const ticks = niceTicks(max);
    const topVal = ticks[ticks.length - 1];
    const midY = top + g.ih / 2;
    const y = (v) => midY - (v / topVal) * (g.ih / 2);
    const bw = Math.min(g.step - 7, 22);
    const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Students joined and left each month' });
    pinMark(svg, g, top, g.ih);
    for (const t of ticks) {
      if (t === 0) continue;
      for (const s of [1, -1]) svg.appendChild(h('line', { x1: left, y1: y(t * s), x2: W - right, y2: y(t * s), stroke: 'var(--hairline)', 'stroke-width': 1 }));
      svg.appendChild(h('text', { x: left - 6, y: y(t) + 3, 'text-anchor': 'end', text: String(t) }));
      svg.appendChild(h('text', { x: left - 6, y: y(-t) + 3, 'text-anchor': 'end', text: String(t) }));
    }
    svg.appendChild(h('line', { x1: left, y1: midY, x2: W - right, y2: midY, stroke: 'var(--border)', 'stroke-width': 1 }));
    g.months.forEach((m, i) => {
      const cx = g.xMid(i);
      if (m.joined > 0) svg.appendChild(h('rect', { x: cx - bw / 2, y: y(m.joined), width: bw, height: midY - y(m.joined), fill: 'var(--mark-1)' }));
      if (m.left > 0) svg.appendChild(h('rect', { x: cx - bw / 2, y: midY, width: bw, height: y(-m.left) - midY, fill: 'var(--mark-focal)' }));
    });
    svg.appendChild(h('polyline', {
      points: g.months.map((m, i) => `${g.xMid(i)},${y(m.net)}`).join(' '),
      fill: 'none', stroke: 'var(--text-2)', 'stroke-width': 1.75, 'stroke-dasharray': '4 3',
    }));
    monthTicks(svg, g, H);
    hitAreas(svg, g, top, g.ih, (m) => tipRows(`${m.joined} joined · ${m.left} left`,
      `${m.label} · net ${signed(m.net)} · ${nf(m.active)} active at month end`));
    box.replaceChildren(svg);
  }

  function renderStayChart() {
    const box = $('#stayChart');
    const W = 520; const H = 200; const left = 32; const right = 14; const top = 12; const bottom = 22;
    const g = growthGeom(W, H, left, right, top, bottom);
    const withStay = g.months.filter((m) => m.medianStay != null);
    if (!withStay.length) { box.replaceChildren(h('p', { class: 'empty', text: 'No departures in this window.' })); $('#stayNote').textContent = ''; return; }
    const max = Math.max(1, ...withStay.map((m) => m.medianStay));
    const ticks = niceTicks(max);
    const topVal = ticks[ticks.length - 1];
    const y = (v) => top + g.ih - (v / topVal) * g.ih;
    const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Median length of stay of students who left each month' });
    pinMark(svg, g, top, g.ih);
    for (const t of ticks) {
      svg.appendChild(h('line', { x1: left, y1: y(t), x2: W - right, y2: y(t), stroke: 'var(--hairline)', 'stroke-width': 1 }));
      svg.appendChild(h('text', { x: left - 5, y: y(t) + 3, 'text-anchor': 'end', text: String(t) }));
    }
    let seg = [];
    const flush = () => {
      if (seg.length >= 2) svg.appendChild(h('polyline', { points: seg.join(' '), fill: 'none', stroke: 'var(--mark-1)', 'stroke-width': 1.75 }));
      else if (seg.length === 1) { const [cx, cy] = seg[0].split(','); svg.appendChild(h('circle', { cx, cy, r: 2.5, fill: 'var(--mark-1)' })); }
      seg = [];
    };
    g.months.forEach((m, i) => { if (m.medianStay == null) flush(); else seg.push(`${g.xMid(i)},${y(m.medianStay)}`); });
    flush();
    const last = withStay[withStay.length - 1];
    const li = g.months.indexOf(last);
    svg.appendChild(h('text', { x: Math.min(g.xMid(li) + 6, W - right), y: Math.max(y(last.medianStay) - 5, 10), class: 'val-label series-label', 'text-anchor': 'end', text: `${last.medianStay} mo` }));
    monthTicks(svg, g, H);
    hitAreas(svg, g, top, g.ih, (m) => (m.medianStay == null ? tipRows('nobody left', m.label)
      : tipRows(`${m.medianStay} months`, `${m.label} · median of ${m.leaverCount} who left`)));
    box.replaceChildren(svg);
    const all = withStay.map((m) => m.medianStay);
    const firstAvg = all.slice(0, 3).reduce((a, b) => a + b, 0) / Math.min(3, all.length);
    const lastAvg = all.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, all.length);
    $('#stayNote').textContent = `${all[all.length - 1]} months most recently · trend ${lastAvg > firstAvg + 0.5 ? 'rising' : lastAvg < firstAvg - 0.5 ? 'falling' : 'steady'}`;
  }

  function renderTrend() {
    const data = state.trends;
    const box = $('#trendChart');
    const W = 520; const H = 200; const right = 14; const top = 12; const bottom = 22;
    if (!data.length) { box.replaceChildren(h('p', { class: 'empty', text: 'Daily history accumulates while the console runs.' })); return; }
    const max = Math.max(1, ...data.map((d) => d.visits));
    const ticks = niceTicks(max);
    const topVal = ticks[ticks.length - 1];
    const left = 16 + String(topVal).length * 7;
    const iw = W - left - right; const ih = H - top - bottom;
    const x = (i) => left + (data.length === 1 ? iw / 2 : (i / (data.length - 1)) * iw);
    const y = (v) => top + ih - (v / topVal) * ih;
    const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Daily student visits' });
    for (const t of ticks) {
      svg.appendChild(h('line', { x1: left, y1: y(t), x2: W - right, y2: y(t), stroke: 'var(--hairline)', 'stroke-width': 1 }));
      svg.appendChild(h('text', { x: left - 5, y: y(t) + 3, 'text-anchor': 'end', text: nf(t) }));
    }
    const step = Math.max(1, Math.ceil(data.length / 6));
    data.forEach((d, i) => {
      if (i % step === 0 || i === data.length - 1) svg.appendChild(h('text', { x: x(i), y: H - 5, 'text-anchor': 'middle', text: d.date.slice(5).replace('-', '/') }));
    });
    const pts = data.map((d, i) => `${x(i)},${y(d.visits)}`).join(' ');
    svg.appendChild(h('path', { d: `M${x(0)},${y(0)} L${pts.split(' ').join(' L')} L${x(data.length - 1)},${y(0)} Z`, fill: 'var(--mark-wash)' }));
    svg.appendChild(h('polyline', { points: pts, fill: 'none', stroke: 'var(--mark-1)', 'stroke-width': 1.75 }));
    const cross = h('line', { y1: top, y2: top + ih, stroke: 'var(--border)', 'stroke-width': 1, visibility: 'hidden' });
    svg.appendChild(cross);
    svg.appendChild(h('rect', {
      x: left, y: top, width: iw, height: ih, fill: 'transparent',
      onpointermove: (e) => {
        const r = svg.getBoundingClientRect();
        const i = Math.max(0, Math.min(data.length - 1, Math.round((((e.clientX - r.left) / r.width * W) - left) / iw * (data.length - 1))));
        cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
        showTip(e, tipRows(`${data[i].visits} visits`, data[i].date));
      },
      onpointerleave: () => { cross.setAttribute('visibility', 'hidden'); hideTip(); },
    }));
    box.replaceChildren(svg);
  }

  const HEAT_HOURS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
  const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  function renderHeatmap() {
    const box = $('#heatChart');
    const days = state.trends || [];
    const sum = Array.from({ length: 7 }, () => ({}));
    const n = new Array(7).fill(0);
    for (const d of days) {
      const dow = (new Date(d.date + 'T00:00:00').getDay() + 6) % 7;
      n[dow]++;
      for (const [hh, v] of Object.entries(d.byHour || {})) sum[dow][hh] = (sum[dow][hh] || 0) + v;
    }
    const rows = WEEKDAYS.map((_, i) => i).filter((i) => n[i] > 0);
    if (!rows.length) { box.replaceChildren(h('p', { class: 'empty', text: 'Builds up from daily history.' })); $('#heatNote').textContent = ''; return; }
    const avg = (i, hh) => (sum[i][hh] || 0) / n[i];
    const max = Math.max(1, ...rows.flatMap((i) => HEAT_HOURS.map((hh) => avg(i, hh))));
    const W = 1120; const left = 38; const top = 18; const cw = (W - left - 8) / HEAT_HOURS.length; const ch = 26; const gap = 2;
    const H = top + rows.length * ch + 4;
    const svg = h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Average arrivals by weekday and hour' });
    HEAT_HOURS.forEach((hh, j) => svg.appendChild(h('text', { x: left + j * cw + cw / 2, y: 11, 'text-anchor': 'middle', text: hourLabel(hh) })));
    rows.forEach((i, r) => {
      const y = top + r * ch;
      svg.appendChild(h('text', { x: left - 6, y: y + ch / 2 + 3, 'text-anchor': 'end', text: WEEKDAYS[i] }));
      HEAT_HOURS.forEach((hh, j) => {
        const v = avg(i, hh);
        const stepN = v <= 0 ? 0 : Math.min(5, Math.max(1, Math.ceil((v / max) * 5)));
        svg.appendChild(h('rect', {
          x: left + j * cw + gap / 2, y: y + gap / 2, width: cw - gap, height: ch - gap,
          fill: stepN === 0 ? 'var(--surface-sunk)' : `var(--heat-${stepN})`,
          onpointermove: (e) => showTip(e, tipRows(`${Math.round(v * 10) / 10} arrivals`, `${WEEKDAYS[i]} ${hourLabel(hh)} · average of ${n[i]} day${n[i] === 1 ? '' : 's'}`)),
          onpointerleave: hideTip,
        }));
        if (v >= 0.5) svg.appendChild(h('text', {
          x: left + j * cw + cw / 2, y: y + ch / 2 + 3, 'text-anchor': 'middle',
          style: 'fill:' + (stepN >= 4 ? '#fff' : 'var(--text-2)'), text: String(Math.round(v)),
        }));
      });
    });
    box.replaceChildren(svg);
    $('#heatNote').textContent = `average arrivals per hour · last ${days.length} days`;
  }

  function renderGrowth() {
    $('#growthScope').textContent = (state.cohorts && state.cohorts.scope) || '';
    if (state.pinned && !pinnedRow()) state.pinned = null;
    renderFinder();
    renderFlowChart();
    renderStayChart();
  }

  // ================= centers: map + pipeline =================
  function renderPipeline() {
    const d = state.detail;
    if (!d) return;
    const p = d.pipeline || {};
    const cells = [
      { label: 'Open leads', value: nf(p.openTotal), note: `${nf(p.newLeads)} opened in 30 days · ${nf(p.stale90)} older than 90 days` },
      { label: 'Enrolled this month', value: nf(p.enrolledThisMonth), note: `${nf(p.enrolledLastMonth)} last month · ${money(p.collectedThisMonth)} collected` },
    ];
    $('#pipelineStats').replaceChildren(...cells.map((c) => h('div', { class: 'stat' }, [
      h('div', { class: 'stat-label', text: c.label }),
      h('div', { class: 'stat-value sm', text: c.value }),
      h('div', { class: 'stat-note', text: c.note }),
    ])));
    const r = d.referrals || {};
    $('#pipelineNote').textContent = r.total ? `${r.referred} of ${r.total} from referrals` : '';

    const schools = (d.schools || []).slice(0, 10);
    $('#schoolsTable tbody').replaceChildren(...schools.map((s) => h('tr', {}, [
      h('td', { class: 'name', text: s.name }),
      h('td', { class: 'num', text: nf(s.count) }),
    ])));
    const total = (d.schools || []).length;
    $('#schoolsFoot').textContent = total > 10 ? `showing the 10 largest of ${total} schools` : '';
  }

  // Esri's grey canvas: keyless, and the muted cartography suits a console.
  // (CARTO's basemaps now return an "API key required" placeholder tile.)
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas';
  const TILES = {
    light: { base: `${ESRI}/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, ref: `${ESRI}/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}` },
    dark: { base: `${ESRI}/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, ref: `${ESRI}/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}` },
    attr: 'Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
  };
  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    return t === 'dark' || (!t && matchMedia('(prefers-color-scheme: dark)').matches);
  };
  function nodeIcon(cls, label, px) {
    const d = document.createElement('div');
    d.className = 'map-node';
    const s = document.createElement('span');
    s.className = cls;
    s.style.width = px + 'px'; s.style.height = px + 'px';
    s.textContent = String(label);
    d.appendChild(s);
    return L.divIcon({ className: '', html: d.outerHTML, iconSize: [px, px], iconAnchor: [px / 2, px / 2] });
  }
  const escapeHtml = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function renderMap(d) {
    if (typeof L === 'undefined') {
      state.mapRetries = (state.mapRetries || 0) + 1;
      if (state.mapRetries <= 20) { setTimeout(() => renderMap(d), 400); return; }
      return;
    }
    const dark = isDark();
    if (!state.map) {
      state.map = L.map('map', { scrollWheelZoom: false, center: [39.5, -98.35], zoom: 4, attributionControl: true });
      state.layers = { schools: L.layerGroup().addTo(state.map), centers: L.layerGroup().addTo(state.map) };
      L.control.scale({ imperial: true, metric: false, position: 'bottomleft' }).addTo(state.map);
    }
    const key = dark ? 'dark' : 'light';
    if (state.tileKey !== key) {
      for (const l of state.tiles || []) state.map.removeLayer(l);
      const set = TILES[key];
      state.tiles = [
        L.tileLayer(set.base, { maxZoom: 16, attribution: TILES.attr }).addTo(state.map),
        L.tileLayer(set.ref, { maxZoom: 16 }).addTo(state.map),
      ];
      state.tileKey = key;
    }
    state.map.invalidateSize();
    state.layers.schools.clearLayers();
    state.layers.centers.clearLayers();
    const pts = [];
    const schools = (d.schools || []).filter((s) => s.lat != null);
    const maxS = Math.max(1, ...schools.map((s) => s.count));
    for (const s of schools) {
      pts.push([s.lat, s.lng]);
      const px = 20 + Math.round(Math.sqrt(s.count / maxS) * 20);
      L.marker([s.lat, s.lng], { icon: nodeIcon('school', s.count, px) })
        .bindTooltip(`<b>${escapeHtml(s.name)}</b><br>${s.count} student${s.count === 1 ? '' : 's'}`, { direction: 'top' })
        .addTo(state.layers.schools);
    }
    for (const c of d.centerPins || []) {
      if (c.lat == null) continue;
      pts.push([c.lat, c.lng]);
      L.marker([c.lat, c.lng], { icon: nodeIcon('home', 'M', 28), zIndexOffset: 500 })
        .bindTooltip(`<b>Mathnasium ${escapeHtml(c.name)}</b>${c.approx ? '<br>approximate' : ''}`, { direction: 'top' })
        .addTo(state.layers.centers);
    }
    if (pts.length) state.map.fitBounds(pts, { padding: [30, 30], maxZoom: 12 });
    $('#mapPending').textContent = d.geocodePending > 0 ? `locating ${d.geocodePending} more` : '';
  }

  // ================= student search =================
  function renderStudentSearch() {
    const q = state.search.trim().toLowerCase();
    const sec = $('#studentResults');
    if (!q) { sec.hidden = true; return; }
    const rows = [];
    for (const c of visibleCenters()) {
      for (const s of state.rosters.get(c.id) || []) {
        if ((s.name || '').toLowerCase().includes(q)) rows.push({ ...s, center: c.name });
      }
    }
    rows.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    sec.hidden = false;
    $('#searchCount').textContent = rows.length ? `${rows.length} match${rows.length === 1 ? '' : 'es'}` : 'no matches';
    $('#studentTable tbody').replaceChildren(...rows.slice(0, 12).map((r) => h('tr', {}, [
      h('td', { class: 'name', text: r.name || '—' }),
      h('td', { text: r.center }),
      h('td', { text: r.enrollmentType || '—' }),
      h('td', { class: 'num', text: r.sessionsLeft == null ? '—' : String(r.sessionsLeft) }),
      h('td', { text: r.lastActivity || '—' }),
    ])));
  }

  // ================= chrome =================
  function renderChrome() {
    const o = state.overview;
    const badge = $('#modeBadge');
    badge.hidden = false;
    if (o.mode === 'live') { badge.textContent = 'LIVE'; badge.classList.add('live'); }
    else { badge.textContent = o.mode === 'mock' ? 'DEMO DATA' : o.mode.toUpperCase().slice(0, 20); badge.classList.remove('live'); }
    $('#lastSync').textContent = o.lastSync
      ? 'Updated ' + new Date(o.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : 'Waiting for first sync';
    $('#scopeTitle').textContent = state.center
      ? (o.centers.find((c) => String(c.id) === state.center) || {}).name || 'Center'
      : 'All centers';

    const note = $('#configNote');
    note.hidden = !o.note;
    if (o.note) {
      note.replaceChildren(document.createTextNode(o.note + ' '));
      if (o.canSetup) note.appendChild(h('button', { class: 'btn', type: 'button', text: 'Connect Radius', onclick: () => { $('#setup').hidden = false; $('#setupUser').focus(); } }));
    }
    if (o.canSetup && !state.setupOffered) {
      state.setupOffered = true;
      let skip = false;
      try { skip = sessionStorage.getItem('mn-setup-skip') === '1'; } catch (e) { /* private mode */ }
      if (!skip) { $('#setup').hidden = false; $('#setupUser').focus(); }
    }

    const sel = $('#centerFilter');
    if (sel.options.length <= 1 && o.centers.length) for (const c of o.centers) sel.appendChild(h('option', { value: c.id, text: c.name }));
    sel.value = state.center;
  }

  function renderAlerts() {
    const o = state.overview;
    const bar = $('#alertBar');
    const items = [];
    const sync = o.sync || {};
    if (sync.failures >= 2) {
      items.push({ level: 'critical', label: 'Sync failing', text: `${sync.failures} consecutive failures. Showing the last good data${sync.lastSuccessAt ? ' from ' + new Date(sync.lastSuccessAt).toLocaleString() : ''}.` });
    } else if (o.mode === 'live' && o.lastSync && Date.now() - Date.parse(o.lastSync) > 10 * 60 * 1000) {
      items.push({ level: 'warning', label: 'Data may be stale', text: 'Last successful sync was ' + new Date(o.lastSync).toLocaleTimeString() + '.' });
    }
    if (o.defaultPassword) {
      items.push({ level: 'warning', label: 'Default password in use', text: 'This console lists student names. Set DASHBOARD_PASSWORD and SESSION_SECRET in Vercel, then redeploy.' });
    }
    bar.hidden = items.length === 0;
    bar.replaceChildren(...items.map((it) => h('div', { class: 'alert ' + it.level }, [
      h('b', { text: it.label }), h('span', { text: it.text }),
    ])));
  }

  function renderAll() {
    if (!state.overview) return;
    renderChrome();
    renderAlerts();
    renderHeadline();
    renderScoreboard();
    renderCoverage();
    renderTrend();
    renderHeatmap();
    renderStudentSearch();
  }
  function renderDetailParts() {
    if (!state.detail) return;
    renderHeadline();
    renderScoreboard();
    renderQueue();
    renderPipeline();
    renderMap(state.detail);
  }

  // ================= events =================
  function setCenter(v) {
    state.center = v;
    state.pinned = null;
    $('#centerFilter').value = v;
    refresh(true);
  }
  $('#centerFilter').addEventListener('change', (e) => setCenter(e.target.value));
  $('#rangeFilter').addEventListener('change', (e) => { state.days = Number(e.target.value); loadTrends().then(() => { renderTrend(); renderHeatmap(); }).catch(() => {}); });
  $('#studentSearch').addEventListener('input', (e) => { state.search = e.target.value; renderStudentSearch(); });
  $('#queueTabs').addEventListener('click', (e) => {
    const b = e.target.closest('.tab');
    if (!b) return;
    state.queueTab = b.dataset.tab;
    renderQueue();
  });
  $('#monthSearch').addEventListener('input', (e) => setPinned(resolveMonthQuery(e.target.value), true));
  $('#monthSearch').addEventListener('keydown', (e) => {
    const months = monthsOf();
    if (!months.length) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const i = months.findIndex((m) => m.month === state.pinned);
      if (i < 0) return;
      const next = months[i + (e.key === 'ArrowRight' ? 1 : -1)];
      if (next) { e.preventDefault(); setPinned(next.month); }
    } else if (e.key === 'Escape') { e.target.value = ''; setPinned(null); }
  });

  $('#queueExport').addEventListener('click', () => {
    const table = $('#queueWrap table');
    if (!table) return;
    const rows = [...table.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => td.textContent.trim()));
    const csv = rows.map((r) => r.map((v) => `"${v.replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const scope = state.center ? (state.detail && state.detail.name) || 'center' : 'all-centers';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `${state.queueTab}-${scope}-${new Date().toISOString().slice(0, 10)}.csv`.replace(/\s+/g, '-').toLowerCase();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  $('#themeToggle').addEventListener('click', () => {
    const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('mn-theme', next); } catch (e) { /* private mode */ }
    if (state.detail) renderMap(state.detail);
  });
  try { const saved = localStorage.getItem('mn-theme'); if (saved) document.documentElement.dataset.theme = saved; } catch (e) { /* private mode */ }

  // nav highlighting
  const navItems = [...document.querySelectorAll('.nav-item[data-nav]')];
  const navSections = navItems.map((a) => document.getElementById(a.dataset.nav)).filter(Boolean);
  let tick = false;
  function updateNav() {
    tick = false;
    const line = window.scrollY + window.innerHeight * 0.3;
    let cur = navSections[0];
    for (const s of navSections) if (s.offsetTop <= line) cur = s;
    if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) cur = navSections[navSections.length - 1];
    navItems.forEach((a) => a.classList.toggle('active', cur && a.dataset.nav === cur.id));
  }
  window.addEventListener('scroll', () => { if (!tick) { tick = true; requestAnimationFrame(updateNav); } }, { passive: true });

  // ---------- auth ----------
  function showLock(message) {
    $('#lock').hidden = false;
    if (message) $('#lockMsg').textContent = message;
    $('#lockPass').focus();
  }
  $('#lockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#lockPass').value }) });
    if (res.ok) {
      $('#lock').hidden = true; $('#lockPass').value = '';
      $('#lockMsg').textContent = 'Enter the console password to continue.';
      refresh(true);
    } else {
      let msg = 'Incorrect password.';
      try { msg = (await res.json()).error || msg; } catch (e2) { /* non-JSON */ }
      $('#lockMsg').textContent = msg;
    }
  });
  $('#setupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#setupErr'); err.hidden = true;
    const btn = $('#setupGo'); btn.disabled = true; btn.textContent = 'Checking…';
    try {
      const res = await fetch('/api/radius-setup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: $('#setupUser').value, password: $('#setupPass').value }) });
      const body = await res.json().catch(() => ({}));
      if (res.ok) { $('#setup').hidden = true; $('#setupPass').value = ''; state.rosters.clear(); refresh(true); }
      else { err.textContent = body.error || 'That login was not accepted.'; err.hidden = false; }
    } finally { btn.disabled = false; btn.textContent = 'Connect'; }
  });
  $('#setupSkip').addEventListener('click', () => {
    $('#setup').hidden = true;
    try { sessionStorage.setItem('mn-setup-skip', '1'); } catch (e) { /* private mode */ }
  });

  // ---------- refresh ----------
  let refreshing = false;
  async function refresh(full) {
    if (refreshing) return;
    refreshing = true;
    $('#main').classList.add('refreshing');
    try {
      await loadOverview();
      await Promise.all([loadTrends(), full || state.rosters.size === 0 ? loadRosters() : Promise.resolve()]);
      renderAll();
      if (full) refreshDetail();
    } catch (e) {
      if (e && e.auth) showLock();
      else if (e && e.status === 503) showLock(e.msg);
      else $('#lastSync').textContent = (e && e.msg) ? e.msg : 'Connection lost — retrying';
    } finally {
      $('#main').classList.remove('refreshing');
      refreshing = false;
      updateNav();
    }
  }
  let detailBusy = false;
  function refreshDetail() {
    if (detailBusy) return;
    detailBusy = true;
    // the enrollment history behind the growth charts is slow on a cold cache,
    // so it paints on arrival rather than holding up the rest of the console
    loadCohorts().then(() => { renderGrowth(); renderHeadline(); renderScoreboard(); }).catch((e) => { if (e && e.auth) showLock(); });
    loadDetail()
      .then(() => { renderDetailParts(); if (state.detail && state.detail.geocodePending > 0) setTimeout(() => loadDetail().then(renderDetailParts), 15000); })
      .catch((e) => { if (e && e.auth) showLock(); })
      .finally(() => { detailBusy = false; });
  }

  refresh(true);
  setInterval(() => refresh(false), 20000);
  setInterval(refreshDetail, 5 * 60000);
})();
