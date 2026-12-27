import { mountField } from './field.js';
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const root = $('#root'),
  modal = $('#modal');
const h = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[s],
  );
const i = (name, size = 18) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${window.shapes[name] || window.shapes.Radio}</svg>`;
const brand = `<div class="brand"><img src="assets/logo.svg" width="35" height="35" alt="">AeroSync</div>`;
const pad = (n) => String(n).padStart(2, '0');
const time = (t) => pad(Math.floor(t / 60)) + ':' + pad(t % 60);
const money = (x) => '₹' + x.toLocaleString('en-IN');
const action = (a, label, cls = '', extra = '') =>
  `<button type="button" class="${cls}" data-act="${a}" ${extra}>${label}</button>`;
const icon = (a, name, title, cls = 'icon') =>
  action(a, i(name, 19), cls, `title="${title}" aria-label="${title}"`);
const badge = (text, color = 'gray') => `<span class="badge ${color}">${h(text)}</span>`;
const opts = (pairs, value) =>
  pairs
    .map((x) => {
      const [v, l] = Array.isArray(x) ? x : [x, x];
      return `<option value="${h(v)}" ${String(value) === String(v) ? 'selected' : ''}>${h(l)}</option>`;
    })
    .join('');
const sel = (label, name, pairs, value, extra = '') =>
  `<label>${label}<select name="${name}" ${extra}>${opts(pairs, value)}</select></label>`;
const input = (label, name, placeholder = '', extra = '', type = 'text') =>
  `<label>${label}<input type="${type}" name="${name}" placeholder="${placeholder}" required ${extra}></label>`;
const submit = (label) => `<button class="primary" type="submit">${label}</button>`;
let data,
  token = '',
  page = 'Overview',
  tab = 'All',
  search = '',
  filter = 'All statuses',
  ground = 'Check-in',
  clockAt = 0,
  tabFocused = true;
let destroyMap,
  charts = [],
  sending = false,
  polling = false,
  timer,
  feedRead = Number(localStorage.aeroRead || 0),
  socket;
const seconds = () =>
  Math.min(86399, data.sim.sim_second + Math.min(15, (performance.now() - clockAt) / 1000) * data.sim.speed);
const now = () => Math.floor(data.sim.sim_second / 60);
const flight = (id) => data.flights.find((f) => f.id === Number(id));
const admin = () => data.user.role === 'Admin';
const ops = () => admin() || data.user.role === 'Dispatcher';
const crew = () => admin() || data.user.role === 'Ground crew';
const running = (f) => !f.cancelled;
const occupied = (g) =>
  data.flights.find((f) => running(f) && f.gate === g && f.window[0] <= now() && now() < f.window[1]);
const done = (f) => running(f) && f.eta <= now();
const late = (f) => running(f) && f.eta > f.scheduled;
const active = () => data.flights.filter(running);
const wx = { Clear: 'Sun', Rain: 'CloudRain', Fog: 'CloudFog', Storm: 'CloudLightning' };
const navs = {
  Overview: 'LayoutDashboard',
  Flights: 'Plane',
  Airfield: 'TowerControl',
  'Ground ops': 'Luggage',
  Analytics: 'ChartNoAxesCombined',
};
const theme = () => (document.documentElement.dataset.theme = localStorage.aeroTheme || 'light');
theme();
function toast(message) {
  $('#toast').textContent = message;
  $('#toast').className = 'on';
  clearTimeout(timer);
  timer = setTimeout(() => ($('#toast').className = ''), 3700);
}
function show(title, content, cls = '') {
  modal.dataset.rev = data?.sim.revision ?? '';
  modal.className = cls;
  modal.innerHTML = `<div class="dialogTop"><h2>${h(title)}</h2>${icon('close', 'X', 'Close')}</div><div class="dialogBody">${content}<div class="error" role="alert"></div></div>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function loginScreen(mode) {
  const setup = mode === 'setup';
  root.innerHTML = `<div class="auth"><div class="signcard">${brand}
      <div class="mast"><span>CCU</span><div></div>${i('Plane', 31)}<div></div><span>IST</span></div>
      <h1>${setup ? 'Set up your control room' : 'Welcome back'}</h1>
      <p>${setup ? 'Create the first admin account to start your airport simulation.' : 'Sign in to the Kolkata operations simulator.'}</p>
      <form data-form="${mode}">
        ${setup ? input('Your name', 'name', 'Full name', 'maxlength="60" autocomplete="name"') : ''}
        ${input('Email address', 'email', 'name@example.com', 'autocomplete="username"', 'email')}
        ${input('Password', 'password', setup ? 'At least 10 characters' : 'Enter your password', `autocomplete="${setup ? 'new' : 'current'}-password" minlength="10"`, 'password')}
        <div class="error" role="alert"></div>
        ${submit((setup ? 'Create admin & start' : 'Sign in') + i('ArrowRight'))}
      </form><small>Local simulation · Use fictional passenger details</small></div></div>`;
}
async function request(action, body = {}) {
  const res = await fetch('api.php', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-CSRF': token },
    body: JSON.stringify({ action, ...body }),
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  });
  if (!res.headers.get('content-type')?.includes('application/json'))
    throw Error('The PHP server did not return JSON. Check your PHP version and error log.');
  const r = await res.json();
  token = r.token;
  if (r.error) throw Error(r.error);
  return r;
}
function connect(url) {
  if (!url || socket || !data) return;
  try {
    const ws = (socket = new WebSocket(url));
    ws.onmessage = (e) => {
      if (e.data === 'refresh') sync();
    };
    ws.onclose = () => {
      if (socket === ws) socket = null;
    };
  } catch (e) {
    console.warn('Using polling', e);
  }
}
function receive(r) {
  if (r.auth || r.logout) {
    modal.close();
    modal.innerHTML = '';
    destroyMap?.();
    charts.forEach((c) => c.destroy());
    socket?.close();
    data = null;
    page = 'Overview';
    tab = 'All';
    filter = 'All statuses';
    ground = 'Check-in';
    search = '';
    loginScreen(r.auth || 'login');
    return;
  }
  clockAt = performance.now();
  if (r.flights) {
    const old = data,
      ev = r.feed[0];
    if (old && !sending && ev && ev.id > old.feed[0]?.id && !modal.open)
      toast(ev.title + ' · ' + time(ev.moment));
    data = r;
    connect(r.socket);
    render();
  } else data.sim = r.sim;
  tick();
}
async function sync() {
  if (polling || sending || !tabFocused) return;
  polling = true;
  try {
    const r = await request('state', data ? { version: data.sim.revision + '-' + now() } : {});
    if (!sending) receive(r);
    $('#lost')?.remove();
  } catch (e) {
    if (!data)
      root.innerHTML = `<div class="loading">${brand}<strong>Couldn’t open AeroSync</strong><p>${h(e.message)}</p>${action('reload', 'Try again', 'primary')}</div>`;
    else if (!$('#lost'))
      root.insertAdjacentHTML('afterbegin', '<div id="lost">Offline · Retrying connection…</div>');
    console.error(e);
  } finally {
    polling = false;
  }
}
async function change(a, body = {}) {
  if (sending) return;
  if (
    modal.open &&
    data &&
    Number(modal.dataset.rev) !== data.sim.revision &&
    ['cancel', 'update', 'toggle', 'reset'].includes(a)
  ) {
    modal.querySelector('.error').textContent =
      'Another operator updated the simulation. Reopen this panel to review the changes.';
    return;
  }
  sending = true;
  document.body.classList.add('saving');
  const err = modal.open ? modal.querySelector('.error') : $('.error');
  if (err) err.textContent = '';
  try {
    const r = await request(a, { ...body, revision: data?.sim.revision });
    modal.close();
    if (a === 'reset') {
      page = 'Overview';
      search = '';
      tab = 'All';
      filter = 'All statuses';
    }
    receive(r);
    if (r.auth || r.logout) return;
    if (socket?.readyState === 1) socket.send('refresh');
    if (a === 'checkin') $('form[data-form=checkin]')?.reset();
    if (r.ref) pass(r.ref);
    if (r.flight) detail(r.flight);
    if (!['setup', 'login', 'speed'].includes(a))
      toast(
        r.message ||
          {
            create: 'Flight scheduled',
            reset: 'Demo day restored',
            update: 'Flight updated',
            checkin: 'Checked in',
            cancel: 'Flight cancelled',
            scan: 'Bag scan recorded',
            user: 'Operator added',
          }[a] ||
          'Changes saved',
      );
  } catch (e) {
    if (err) {
      err.textContent = e.message;
      err.scrollIntoView({ block: 'nearest' });
    } else toast(e.message);
    if (data) setTimeout(sync, 100);
  } finally {
    sending = false;
    document.body.classList.remove('saving');
  }
}
function tick() {
  if (!data || !$('#time')) return;
  const t = Math.floor(seconds());
  $('#time').textContent = time(Math.floor(t / 60)) + ':' + pad(t % 60);
}
function header() {
  const u = data.user,
    initials = u.display_name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase();
  return `<header><div class="wrap bar">
    ${brand}<nav>${Object.entries(navs)
      .filter(([n]) => n !== 'Ground ops' || crew())
      .map(([n, g]) => action('nav', i(g, 17) + n, n === page ? 'active' : '', `data-tab="${n}"`))
      .join('')}</nav>
    <div class="userTools">${icon('theme', localStorage.aeroTheme === 'dark' ? 'Sun' : 'Moon', 'Switch theme')}
    ${icon('feed', 'Bell', 'Activity log', 'icon ' + (data.feed[0]?.id > feedRead ? 'unread' : ''))}
    ${action('profile', `<b>${h(initials)}</b>${i('ChevronDown', 15)}`, 'profile', 'aria-label="Account and settings"')}</div>
    </div></header>`;
}
function title() {
  const s = data.sim,
    day = new Date(s.day_label + 'T12:00:00').toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  const name =
    {
      Overview: 'Operations overview',
      Airfield: 'Airfield control',
      Flights: 'Flight board',
      'Ground ops': 'Ground operations',
      Analytics: 'Airport analytics',
    }[page] || page;
  return `<div class="heading"><div><h1>${name}</h1><div class="meta">${i('MapPin', 15)}<strong>CCU</strong> Kolkata <em></em> ${day} <em></em><span id="time"></span> IST</div></div>
    <div class="commands">
    ${action('weather', i(wx[s.weather], 17) + s.weather + (ops() ? i('ChevronDown', 14) : ''), 'weather ' + s.weather)}
    <div class="speed">${ops() ? icon('play', s.speed ? 'Pause' : 'Play', s.speed ? 'Pause simulation' : 'Start simulation', 'play') : ''}
    ${action('clock', `<span>${s.speed ? 'Sim ' + s.speed + '×' : 'Paused'}</span>${i('ChevronDown', 14)}`, 'rate')}</div>
    ${ops() && ['Overview', 'Flights', 'Airfield'].includes(page) ? action('new', i('Plus', 18) + 'New flight', 'primary') : ''}
    ${page === 'Analytics' ? action('export', i('Download') + 'Export CSV', 'primary') : ''}
    </div></div>${s.sim_second === 86399 ? `<div class="end">Simulation ended. ${admin() ? action('reset', 'Reset demo day', 'link') : 'Ask an admin to reset the day.'}</div>` : ''}`;
}
function stats() {
  const all = active(),
    arr = all.filter((f) => f.direction === 'Arrival').length,
    delayed = all.filter(late),
    gates = data.gates.filter(occupied).length;
  const pct = all.length ? Math.round((100 * (all.length - delayed.length)) / all.length) : 0;
  const counts = Array.from(
    { length: 16 },
    (_, n) => all.filter((f) => Math.floor(f.eta / 60) === 6 + n).length,
  );
  const bars = `<div class="bars" title="Flights by hour, 06–21 IST">${counts.map((n, j) => `<span title="${j + 6}h · ${n}" style="height:${4 + Math.round((n / Math.max(...counts, 1)) * 32)}px" class="${j + 6 === Math.floor(now() / 60) ? 'hour' : ''}"></span>`).join('')}</div>`;
  const ring = `<div class="ring" style="--pct:${pct}%">${i('Check', 21)}</div>`;
  const blocks = `<div class="blocks">${data.gates.map((g) => `<span title="${g}" class="${occupied(g) ? 'used' : ''}"></span>`).join('')}</div>`;
  const mins = delayed.length
    ? Math.round(delayed.reduce((v, f) => v + f.eta - f.scheduled, 0) / delayed.length)
    : 0;
  const card = (name, g, value, caption, art, color, act) =>
    action(
      act,
      `<div><div class="metricTitle"><span class="tint ${color}">${i(g, 17)}</span>${name}</div><strong>${value}</strong><small>${caption}</small></div>${art}`,
      'card metric',
    );
  return `<section class="metrics">
      ${card('Total flights', 'Plane', all.length, arr + ' arrivals · ' + (all.length - arr) + ' departures', bars, 'blue', 'all')}
      ${card('On schedule', 'Clock3', pct + '<span>%</span>', all.length - delayed.length + ' flights on time', ring, 'green', 'ontime')}
      ${card('Occupied stands', 'TowerControl', gates + '<span> / ' + data.gates.length + '</span>', data.gates.length - gates + ' available', blocks, 'purple', 'stands')}
      ${card('Delayed flights', 'Timer', delayed.length, 'Avg. delay · ' + mins + ' min', `<div class="delayViz">${[10, 20, 30, 40].map((m, k) => `<b style="height:${9 + delayed.filter((f) => Math.ceil((f.eta - f.scheduled) / 10) === k + 1 || (k === 3 && f.eta - f.scheduled > 40)).length * 2}px" title="${k === 3 ? 'Over 30' : m - 9 + '–' + m} min"></b>`).join('')}</div>`, 'orange', 'delayed')}
    </section>`;
}
function field(big = false) {
  const control = (key, iconName, title) =>
    `<button data-map="${key}" aria-label="${title}" title="${title}">${i(iconName, 17)}</button>`;
  return `<section class="card map ${big ? 'big' : ''}"><div class="panelhead">
    <h2>Airfield map</h2><span class="live ${data.sim.speed ? '' : 'off'}"><b></b>${data.sim.speed ? 'Live' : 'Paused'}</span>
    <div class="spacer"></div><div class="seg"><button class="selected" data-mode data-map="2D">2D</button><button data-mode data-map="3D">3D</button></div>${big ? '' : icon('airfield', 'Maximize2', 'Expand airfield')}</div>
    <div class="viewport"><canvas aria-label="Interactive airport diagram. Select a plane for flight details."></canvas>
    <div class="mapControls">${control('in', 'Plus', 'Zoom in')}${control('out', 'Minus', 'Zoom out')}${control('reset', 'Crosshair', 'Recenter')}</div>
    </div>
    <div class="legend"><span><b></b>Moving</span><span><b></b>Parked</span><span><b></b>Taxiway</span><small>Drag to explore · Select an aircraft</small></div>
    </section>`;
}
function events(rows) {
  const icons = {
    Arrival: ['PlaneLanding', 'blue'],
    Departure: ['PlaneTakeoff', 'green'],
    Weather: ['CloudRain', 'orange'],
    Alert: ['TriangleAlert', 'orange'],
    Schedule: ['CalendarDays', 'blue'],
    Clock: ['Clock3', 'gray'],
    Passenger: ['UserRoundCheck', 'purple'],
    Baggage: ['Luggage', 'purple'],
    System: ['Settings', 'gray'],
  };
  return (
    rows
      .map((e) => {
        const [g, c] = icons[e.kind] || icons.System;
        return `<div class="event"><div class="tint ${c}">${i(g, 17)}</div><div><strong>${h(e.title)}</strong><small>${h(e.detail)}${e.actor === 'System' ? '' : ' · ' + h(e.actor)}</small></div><time>${time(e.moment)}</time></div>`;
      })
      .join('') || empty('No activity for this selection.')
  );
}
function feed() {
  return `<section class="card feed"><div class="panelhead"><h2>Recent activity</h2><div class="spacer"></div>${action('feed', 'View all ' + i('ArrowRight', 15), 'link')}</div>
    <div class="events">${events(data.feed.slice(0, 5))}</div></section>`;
}
function empty(s) {
  return `<p class="empty">${h(s)}</p>`;
}
const colors = {
  Scheduled: 'gray',
  'Check-in': 'blue',
  Boarding: 'purple',
  'Taxiing in': 'cyan',
  'Taxiing out': 'cyan',
  'Taking off': 'blue',
  Approaching: 'blue',
  Landed: 'green',
  'At gate': 'green',
  Completed: 'gray',
  Departed: 'green',
  Cancelled: 'red',
};
function airline(f) {
  const color =
    { '6E': '#3d50d5', AI: '#cc3046', QP: '#753dbc', IX: '#ed6639', SG: '#d83d33' }[f.code.slice(0, 2)] ||
    '#127783';
  return `<div class="airline"><b style="background:${color}">${h(f.code.slice(0, 2))}</b><div><strong>${h(f.code)}</strong><small>${h(f.carrier)}</small></div></div>`;
}
function table(head, rows) {
  return `<div class="tableWrap"><table><thead><tr>${head.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
}
const searched = (val, q) => String(val).toLowerCase().includes(q.trim().toLowerCase());
function flightTable(full) {
  let rows = data.flights.filter(
    (f) =>
      (tab === 'All' || tab === f.direction) &&
      (!full
        ? f.eta >= now() - 8
        : searched([f.city, f.carrier, f.code, f.airport, f.gate, f.runway].join(' '), search) &&
          (filter === 'All statuses' ||
            f.status === filter ||
            (filter === 'Delayed' && late(f)) ||
            (filter === 'On schedule' && running(f) && !late(f)))),
  );
  if (!full) rows = rows.slice(0, 6);
  if (!rows.length)
    return empty(
      full
        ? 'No matching flights. Try a different search or filter.'
        : 'No upcoming flights in this direction.',
    );
  return table(
    ['Flight', 'Route', 'Scheduled', 'Estimated', 'Stand', 'Runway', 'Status', ''],
    rows
      .map((f) => {
        const arr = f.direction === 'Arrival';
        return `<tr data-act="flight" data-id="${f.id}">
        <td>${airline(f)}</td><td><div class="route ${arr ? 'arr' : ''}">${i(arr ? 'PlaneLanding' : 'PlaneTakeoff', 17)} ${h(f.city)} <small>${h(f.airport)}</small></div></td>
        <td class="mono">${time(f.scheduled)}</td><td class="mono">${f.cancelled ? '—' : time(f.eta)} ${late(f) ? `<span class="delay">+${f.eta - f.scheduled}m</span>` : ''}</td>
        <td>${f.cancelled ? '—' : h(f.gate)}</td><td class="mono">${f.cancelled ? '—' : f.runway}</td><td>${badge(f.status, colors[f.status])}</td>
        <td>${action('flight', i('ChevronRight', 16), 'icon', `data-id="${f.id}" aria-label="View ${h(f.code)}"`)}</td></tr>`;
      })
      .join(''),
  );
}
function board(full = false) {
  const statuses = ['All statuses', 'On schedule', 'Delayed', ...Object.keys(colors)];
  return `<section class="card board"><div class="panelhead">
        ${full ? '' : '<h2>Flight board</h2>'}
        <div class="seg">${['All', 'Arrival', 'Departure'].map((s) => action('tab', s === 'All' ? s : s + 's', s === tab ? 'selected' : '', `data-tab="${s}"`)).join('')}</div>
        <div class="spacer"></div>
        ${
          full
            ? `<div class="filters"><div class="search">${i('Search', 16)}<input id="flightSearch" aria-label="Search flights" value="${h(search)}" placeholder="Flight, city or stand"></div>
        <select id="filter" aria-label="Flight status">${opts(statuses, filter)}</select>${icon('export', 'Download', 'Download all flights as CSV')}</div>`
            : action('all', 'View all ' + i('ArrowRight', 15), 'link')
        }
    </div><div id="flightRows">${flightTable(full)}</div></section>`;
}
function airfield() {
  const stands = data.gates.map((g) => {
    const f = occupied(g),
      next = active()
        .filter((f) => f.gate === g && f.window[0] > now())
        .sort((a, b) => a.window[0] - b.window[0])[0];
    return action(
      'stand',
      `<div><strong>${g}</strong>${badge(f ? 'Occupied' : 'Available', f ? 'blue' : 'green')}</div><b>${f ? h(f.code) : 'Open'}</b>
        <small>${f ? 'Until ' + time(f.window[1]) : next ? 'Next · ' + h(next.code) + ' at ' + time(next.window[0]) : 'No more flights'}</small>`,
      'card stand',
      `data-gate="${g}"`,
    );
  });
  return (
    field(true) +
    `<div class="rwlist">${data.runways
      .map((r) => {
        const f = active().find((f) => f.runway === r && f.eta >= now() - 1);
        return action(
          'runway',
          i('PlaneLanding') +
            'Runway ' +
            r +
            '<span class="spacer"></span>' +
            (f ? h(f.code) + ' · ' + time(f.eta) : 'Clear') +
            i('ChevronRight'),
          'card runway',
          `data-runway="${r}"`,
        );
      })
      .join('')}</div>
    <h2 id="stands">Gates & parking stands</h2><p>A and B serve the terminal. P1 and P2 are remote parking stands.</p>
    <div class="standGrid">${stands.join('')}</div>`
  );
}
function groundOps() {
  const available = active().filter((f) => f.status === 'Check-in' && f.pax < f.capacity);
  return `<div class="groundTabs seg">${['Check-in', 'Baggage'].map((t) => action('ground', t, t === ground ? 'selected' : '', `data-tab="${t}"`)).join('')}</div>
    <div class="groundGrid">
    ${
      ground === 'Check-in'
        ? `<div class="card padded"><h2>Check in a passenger</h2><p>Use a fictional name. Check-in runs from 90 to 23 minutes before takeoff.</p>
    ${
      available.length
        ? `<form data-form="checkin">${sel(
            'Departure',
            'id',
            available.map((f) => [f.id, f.code + ' · ' + f.city + ' · ' + time(f.eta)]),
          )}
    ${input('Passenger name', 'name', 'Full name', 'maxlength="60"')}${input('Checked bag weight (kg)', 'kg', '0', 'min="0" max="32" value="0"', 'number')}<small>Enter 0 for cabin baggage only. Seats are assigned automatically.</small>
    <div class="error" role="alert"></div>${submit(i('Ticket') + 'Issue boarding pass')}</form>`
        : empty('No flights open for check-in. Advance time or add a departure 45 minutes ahead.')
    }</div>`
        : ''
    }
    <div class="card records"><div class="panelhead"><h2>${ground === 'Check-in' ? 'Passenger records' : 'Bag tracking'}</h2><div class="spacer"></div>
    <div class="search">${i('Search', 16)}<input id="groundSearch" placeholder="Name, flight, tag or ref" aria-label="Search records"></div></div>
    <div id="records">${records()}</div><p class="note">${ground === 'Check-in' ? 'Individual check-ins only. Preloaded passenger totals are separate.' : 'Manual scans · Unloaded bags are flagged as missed after departure.'}</p></div></div>`;
}
const bagStages = ['Accepted', 'Screened', 'Sorted', 'Loaded'];
function records(q = '') {
  const bags = ground === 'Baggage';
  const rows = data.people.filter(
    (p) => (!bags || p.tag) && searched([p.full_name, p.tag, p.ref, flight(p.flight_id).code].join(' '), q),
  );
  if (!rows.length) return empty('No matching records.');
  return table(
    bags
      ? ['Bag tag', 'Passenger', 'Flight', 'Weight', 'Status', 'Next scan']
      : ['Passenger', 'Flight', 'Seat', 'Pass'],
    rows
      .map((p) => {
        const f = flight(p.flight_id),
          missed = done(f) && p.stage < 3;
        if (bags)
          return `<tr><td class="mono">${p.tag}</td><td>${h(p.full_name)}</td><td>${h(f.code)}</td><td>${p.kg} kg</td><td>${badge(f.cancelled ? 'Cancelled' : missed ? 'Missed' : bagStages[p.stage], missed || f.cancelled ? 'red' : p.stage === 3 ? 'green' : 'blue')}</td><td>${f.cancelled || done(f) || p.stage === 3 ? '—' : action('scan', i('ScanLine', 16) + bagStages[p.stage + 1], 'link', `data-id="${p.bag_id}"`)}</td></tr>`;
        return `<tr><td><strong>${h(p.full_name)}</strong><small>${p.ref}</small></td><td>${h(f.code)}</td><td>${p.seat}</td><td>${action('pass', i('Ticket', 16) + 'View', 'link', `data-ref="${p.ref}"`)}</td></tr>`;
      })
      .join(''),
  );
}
function pass(ref) {
  const p = data.people.find((p) => p.ref === ref);
  if (!p) return;
  const f = flight(p.flight_id);
  show(
    'Boarding pass',
    `<div class="ticket">${brand}<p>${h(data.sim.day_label)} · Simulation only</p>
    <div class="ticketRoute">CCU ${i('PlaneTakeoff', 27)} ${h(f.airport)}</div>
    <h3>${h(p.full_name)}</h3>${f.cancelled ? badge('Cancelled', 'red') : badge(f.status, 'blue')}
    ${pairs([
      ['Flight', f.code],
      ['Seat', p.seat],
      ['Stand', f.gate],
      ['Departure', time(f.eta) + ' IST'],
      ['Reference', p.ref],
      ['Bag tag', p.tag || 'None'],
    ])}
    <small>Training sample · Invalid for travel</small></div>${action('print', i('Printer') + 'Print pass', 'primary wide')}`,
  );
}
function analytics() {
  const actual = active().filter(done),
    pax = actual.reduce((a, f) => a + f.pax, 0),
    fees = actual.length * 8500 + pax * 120;
  return `<div class="analyticsNumbers">${[
    ['Movements to date', actual.length],
    ['Passengers handled', pax.toLocaleString('en-IN')],
    ['Estimated airport revenue', money(fees)],
  ]
    .map(([key, n]) => `<div class="card padded"><small>${key}</small><h1>${n}</h1></div>`)
    .join('')}</div>
    <p>Estimated fees use ₹8,500 per movement plus ₹120 per passenger at the scheduled airport. Only movements at or before the simulation clock count.</p>
    <div class="chartGrid">${[
      ['traffic', 'Flights by hour', 'Full day · estimated times'],
      ['revenues', 'Airport revenue', 'Through current simulation time · INR'],
      ['standsChart', 'Stand assignments', 'Full day · excludes cancellations'],
      ['split', 'Schedule performance', 'Full day · includes cancellations'],
    ]
      .map(
        ([id, name, subtitle]) =>
          `<div class="card padded"><h2>${name}</h2><small>${subtitle}</small><div class="chart"><canvas id="${id}"></canvas></div></div>`,
      )
      .join('')}</div>`;
}
function plot() {
  const hours = Array.from({ length: 18 }, (_, i) => i + 6),
    labels = hours.map((n) => pad(n) + 'h'),
    flights = active();
  const colors = ['#377cf5', '#12b995', '#f2a64b', '#eb647a'],
    text = getComputedStyle(document.documentElement).getPropertyValue('--muted');
  function draw(id, labels, series, type = 'bar') {
    const circle = type === 'doughnut';
    const datasets = series.map(([label, values], j) => ({
      label,
      data: values,
      backgroundColor: circle ? [colors[1], colors[2], colors[3]] : colors[j],
      borderColor: colors[j],
      borderRadius: 4,
      borderWidth: type === 'line' ? 2 : 0,
      tension: 0.32,
    }));
    charts.push(
      new Chart($('#' + id), {
        type,
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: {
              display: circle || series.length > 1,
              position: 'bottom',
              labels: { color: text, usePointStyle: true, boxHeight: 7 },
            },
          },
          scales: circle
            ? {}
            : {
                x: { grid: { display: false }, ticks: { color: text } },
                y: { beginAtZero: true, grid: { color: '#8594a325' }, ticks: { color: text, precision: 0 } },
              },
        },
      }),
    );
  }
  const inHour = (f, n) => Math.floor(f.eta / 60) === n;
  draw(
    'traffic',
    labels,
    ['Arrival', 'Departure'].map((d) => [
      d,
      hours.map((n) => flights.filter((f) => inHour(f, n) && f.direction === d).length),
    ]),
  );
  draw(
    'revenues',
    labels.filter((_, i) => hours[i] * 60 <= now()),
    [
      [
        'INR',
        hours
          .filter((n) => n * 60 <= now())
          .map((n) =>
            flights.filter((f) => done(f) && inHour(f, n)).reduce((s, f) => s + 8500 + 120 * f.pax, 0),
          ),
      ],
    ],
    'line',
  );
  draw('standsChart', data.gates, [
    ['Assignments', data.gates.map((g) => flights.filter((f) => f.gate === g).length)],
  ]);
  const delayed = flights.filter(late).length;
  draw(
    'split',
    ['On schedule', 'Delayed', 'Cancelled'],
    [['Flights', [flights.length - delayed, delayed, data.flights.length - flights.length]]],
    'doughnut',
  );
}
function render() {
  const target = document.activeElement,
    focus = target?.id,
    selection = target?.selectionStart;
  const previous = $('.map'),
    sameMap =
      previous &&
      ((page === 'Airfield' && previous.classList.contains('big')) ||
        (page === 'Overview' && !previous.classList.contains('big')));
  const form = $('form[data-form="checkin"]'),
    draft = form ? Object.fromEntries(new FormData(form)) : null;
  const lookup = $('#groundSearch')?.value;
  const scrollX = $('.tableWrap')?.scrollLeft;
  if (!sameMap) {
    destroyMap?.();
    destroyMap = null;
  }
  charts.forEach((c) => c.destroy());
  charts = [];
  const view = {
    Overview: () => stats() + '<div class="mainGrid">' + field() + feed() + '</div>' + board(),
    Airfield: airfield,
    Flights: () => board(true),
    'Ground ops': groundOps,
    Analytics: analytics,
  };
  root.innerHTML =
    header() +
    `<main class="wrap">${title()}${view[page]()}</main><footer class="wrap">AeroSync <span>·</span> CCU training simulator <span>·</span> Fictional operations</footer>`;
  if (sameMap) {
    previous.querySelector('.live').replaceWith($('.map .live'));
    $('.map').replaceWith(previous);
  } else if ($('.map'))
    destroyMap = mountField($('.map'), () => ({ flights: data.flights, seconds: seconds() }), detail, toast);
  if (page === 'Analytics') plot();
  if (scrollX && $('.tableWrap')) $('.tableWrap').scrollLeft = scrollX;
  const fresh = $('form[data-form="checkin"]');
  if (fresh && draft)
    for (const [key, value] of Object.entries(draft)) {
      if (key !== 'id' || [...fresh.elements.id.options].some((o) => o.value === value))
        fresh.elements[key].value = value;
    }
  if (lookup && $('#groundSearch')) {
    $('#groundSearch').value = lookup;
    $('#records').innerHTML = records(lookup);
  }
  if (focus && document.getElementById(focus) && !modal.open) {
    const el = document.getElementById(focus);
    el.focus({ preventScroll: true });
    if (selection != null) el.setSelectionRange(selection, selection);
  }
  tick();
}
function go(name) {
  modal.close();
  if (page !== name) {
    search = '';
    tab = 'All';
    filter = 'All statuses';
  }
  page = name;
  render();
  window.scrollTo(0, 0);
}
function pairs(rows) {
  return `<dl>${rows.map(([key, v]) => `<div><dt>${h(key)}</dt><dd>${h(v)}</dd></div>`).join('')}</dl>`;
}
const assets = (f) =>
  sel('Gate or stand', 'gate', [['', 'Auto'], ...data.gates], f?.gate) +
  sel('Runway', 'runway', [['', 'Auto'], ...data.runways], f?.runway);
function detail(id) {
  const f = flight(id);
  if (!f) return;
  const arrival = f.direction === 'Arrival',
    label = f.city + ' (' + f.airport + ')',
    route = arrival ? label + ' → Kolkata' : 'Kolkata → ' + label;
  show(
    'Flight details',
    `<div class="detailHead">${airline(f)}${badge(f.status, colors[f.status])}</div>
    <h3>${h(route)}</h3>
    ${pairs([
      ['Scheduled', time(f.scheduled)],
      ['Estimated', f.cancelled ? '—' : time(f.eta)],
      ['Stand', f.cancelled ? 'Released' : f.gate],
      ['Runway', f.cancelled ? '—' : f.runway],
      ['Aircraft', f.aircraft],
      ['Passengers', f.pax + ' / ' + f.capacity],
    ])}
    ${f.reason ? `<p class="alert">${late(f) ? '+' + (f.eta - f.scheduled) + ' min · ' : ''}${h(f.reason)}</p>` : ''}
    ${
      ops() && f.mutable
        ? `<form data-form="update"><input type="hidden" name="id" value="${id}">
    <div class="two">${assets(f)}</div>
    ${input('Additional delay (minutes)', 'delay', '0', 'min="0" max="180" value="0"', 'number')}
    <small>Auto finds a free slot at the estimated time. Manual assignments must be conflict-free.</small>
    <div class="buttons">${action('confirmCancel', 'Cancel flight', 'danger', `data-id="${id}"`)}${submit('Save changes')}</div></form>`
        : !f.mutable
          ? '<p>Movement locked. Arrivals lock 12 minutes before landing and departures lock 8 minutes before takeoff.</p>'
          : ''
    }
    ${crew() && f.status === 'Check-in' ? action('desk', 'Go to check-in ' + i('ArrowRight', 15), 'link wide', `data-id="${id}"`) : ''}`,
  );
}
// Suggest a time with free resources. The server still rechecks under a database lock.
function suggestedDeparture() {
  const all = active();
  for (let t = now() + 45; t < 1440; t++) {
    const runway = data.runways.some((r) => !all.some((f) => f.runway === r && Math.abs(t - f.eta) < 5));
    const gate = data.gates.some(
      (g) => !all.some((f) => f.gate === g && f.window[0] < t - 8 && f.window[1] > t - 58),
    );
    if (runway && gate) return t;
  }
  return Math.min(1439, now() + 45);
}
function newFlight() {
  if (now() + 13 > 1439) {
    toast('No scheduled time left today. Reset the demo day.');
    return;
  }
  show(
    'New flight',
    `<form data-form="create"><div class="two">
    ${sel('Direction', 'direction', ['Departure', 'Arrival'])}${input('Flight number', 'code', 'AI204', 'maxlength="6" pattern="[A-Za-z0-9]{2}[0-9]{1,4}"')}
    ${input('Airline', 'carrier', 'Air India', 'maxlength="42"')}${input('Other city', 'city', 'Delhi', 'maxlength="50"')}
    ${input('Other airport', 'airport', 'DEL', 'maxlength="3" pattern="[A-Za-z]{3}"')}
    ${input('Runway time · IST', 'time', '', `min="${time(now() + 13)}" value="${time(suggestedDeparture())}"`, 'time')}
    ${sel('Aircraft', 'aircraft', Object.keys(data.capacity))}
    ${input('Passengers already on list', 'pax', '0', 'min="0" max="180" value="0"', 'number')}
    ${assets()}
    </div><small>Schedule at least 13 minutes ahead. Auto selects a free stand and runway with the fewest assignments.</small>
    ${submit(i('Plus') + 'Schedule flight')}</form>`,
  );
}
function account() {
  show(
    'Account & settings',
    `<h3>${h(data.user.display_name)}</h3><p>${h(data.user.email)} · ${h(data.user.role)}</p>
      <div class="menu">${admin() ? action('team', i('Users') + 'Manage operators') + action('reset', i('RotateCcw') + 'Reset demo day') : ''}
      ${action('help', i('Info') + 'Simulation guide')}${action('logout', i('LogOut') + 'Sign out')}</div>`,
  );
}
function team() {
  show(
    'Manage operators',
    `<div class="members">${data.team
      .map(
        (
          u,
        ) => `<div class="event"><div><strong>${h(u.display_name)} · ${h(u.role)}</strong><small>${h(u.email)}</small></div>
        ${u.id === data.user.id ? badge('You', 'blue') : action('toggle', u.enabled ? 'Disable' : 'Enable', 'link', `data-id="${u.id}"`)}</div>`,
      )
      .join('')}</div>
        <h3>New operator</h3><form data-form="user">${input('Name', 'name', 'Full name', 'maxlength="60"')}${input('Email', 'email', 'name@example.com', '', 'email')}
        ${input('Password', 'password', 'At least 10 characters', 'minlength="10"', 'password')}
        ${sel('Role', 'role', data.roles, 'Viewer')}${submit('Add operator')}</form>`,
  );
}
function activity() {
  feedRead = data.feed[0]?.id || 0;
  localStorage.aeroRead = feedRead;
  $('.unread')?.classList.remove('unread');
  show(
    'Activity log',
    `<div class="search">${i('Search')}<input type="search" placeholder="Search recent events" id="eventSearch"></div><p>Latest 500 recorded events · simulated IST</p><div id="eventList">${events(data.feed)}</div>`,
    'log',
  );
}
function weather() {
  const current = data.sim.weather;
  show(
    'Simulate weather',
    `<p>A new scenario delays eligible flights in the next 60 simulated minutes. Locked flights keep their slots. Clearing the weather keeps existing delays.</p>
    <div class="menu">${Object.entries(data.weather)
      .map(([s, m]) =>
        action(
          'setWeather',
          i(wx[s]) +
            s +
            `<span class="spacer"></span>${m ? '+' + m + ' min' : 'No delay'} ${s === current ? i('Check') : ''}`,
          '',
          `data-tab="${s}" ${!ops() || s === current ? 'disabled' : ''}`,
        ),
      )
      .join('')}</div><p>Conflicts can add more time. Each change applies once.</p>`,
  );
}
function clock() {
  const s = data.sim.speed;
  show(
    'Simulation clock',
    `<p>All signed-in operators share the same day and time. At 60×, a minute passes every second.</p>
    ${
      ops()
        ? `<div class="choices">${[0, 1, 10, 30, 60].map((n) => action('speed', n ? n + '×' : 'Pause', s === n ? 'primary' : '', `data-num="${n}"`)).join('')}</div><h3>Advance time</h3>
    <div class="choices">${[5, 15, 30, 60].map((n) => action('skip', '+' + n + ' min', '', `data-num="${n}"`)).join('')}</div>`
        : '<p>Only dispatchers and admins can change the clock.</p>'
    }
    ${admin() ? action('reset', 'Reset demo day', 'link wide') : ''}`,
  );
}
function csv() {
  const rows = [
    [
      'Flight',
      'Carrier',
      'Direction',
      'City',
      'Airport',
      'Aircraft',
      'Scheduled IST',
      'Estimated IST',
      'Stand',
      'Runway',
      'Passengers',
      'Status',
      'Reason',
    ],
    ...data.flights.map((f) => [
      f.code,
      f.carrier,
      f.direction,
      f.city,
      f.airport,
      f.aircraft,
      time(f.scheduled),
      time(f.eta),
      f.gate,
      f.runway,
      f.pax,
      f.status,
      f.reason,
    ]),
  ];
  const safeCell = (v) =>
    '"' +
    String(v)
      .replace(/^[\s]*[=+@-]/, "'$&")
      .replaceAll('"', '""') +
    '"';
  const file = new Blob(['\ufeff' + rows.map((r) => r.map(safeCell).join(',')).join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = 'CCU-' + data.sim.day_label + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
document.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target,
    body = Object.fromEntries(new FormData(form)),
    a = form.dataset.form;
  if (a === 'create') {
    const [hour, minute] = body.time.split(':').map(Number);
    body.minute = hour * 60 + minute;
  }
  change(a, body);
});
document.addEventListener('input', (e) => {
  const v = e.target.value;
  if (e.target.id === 'flightSearch') {
    search = v;
    $('#flightRows').innerHTML = flightTable(true);
  }
  if (e.target.id === 'groundSearch') $('#records').innerHTML = records(v);
  if (e.target.id === 'eventSearch')
    $('#eventList').innerHTML = events(
      data.feed.filter((e) => searched([e.title, e.detail, e.actor].join(' '), v)),
    );
  if (e.target.name === 'aircraft') e.target.form.elements.pax.max = data.capacity[v];
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'filter') {
    filter = e.target.value;
    $('#flightRows').innerHTML = flightTable(true);
  }
});
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-act]');
  if (!target || sending) return;
  const { act, tab: t, id, num, gate, ref, runway } = target.dataset;
  switch (act) {
    case 'close':
      modal.close();
      break;
    case 'reload':
      location.reload();
      break;
    case 'theme':
      localStorage.aeroTheme = localStorage.aeroTheme === 'dark' ? 'light' : 'dark';
      theme();
      render();
      break;
    case 'nav':
      go(t);
      break;
    case 'airfield':
      go('Airfield');
      break;
    case 'stands':
      go('Airfield');
      $('#stands').scrollIntoView();
      break;
    case 'runway':
    case 'stand': {
      const byGate = act === 'stand';
      const rows = active().filter((f) =>
        byGate ? f.gate === gate && f.window[1] > now() : f.runway === runway && f.eta >= now() - 1,
      );
      if (byGate) rows.sort((a, b) => a.window[0] - b.window[0]);
      show(
        byGate ? 'Stand ' + gate : 'Runway ' + runway,
        `<p>Current and upcoming assignments · IST</p><div class="menu">${rows.map((f) => action('flight', h(f.code) + ' · ' + h(f.city) + '<span class="spacer"></span>' + (byGate ? f.window.map((n) => time(n % 1440)).join(' – ') : time(f.eta)) + i('ChevronRight', 16), '', `data-id="${f.id}"`)).join('') || empty('No more assignments today.')}</div>`,
      );
      break;
    }
    case 'tab':
      tab = t;
      render();
      break;
    case 'ground':
      ground = t;
      render();
      break;
    case 'desk':
      ground = 'Check-in';
      go('Ground ops');
      if ($('select[name=id]')) $('select[name=id]').value = id;
      break;
    case 'pass':
      pass(ref);
      break;
    case 'print':
      window.print();
      break;
    case 'scan':
    case 'toggle':
      change(act, { id });
      break;
    case 'delayed':
    case 'ontime':
    case 'all': {
      const keep = target.closest('.board') ? tab : 'All';
      go('Flights');
      tab = keep;
      search = '';
      filter = act === 'delayed' ? 'Delayed' : act === 'ontime' ? 'On schedule' : 'All statuses';
      render();
      break;
    }
    case 'flight':
      detail(id);
      break;
    case 'new':
      newFlight();
      break;
    case 'profile':
      account();
      break;
    case 'feed':
      activity();
      break;
    case 'export':
      csv();
      break;
    case 'logout':
      change('logout');
      break;
    case 'weather':
      weather();
      break;
    case 'setWeather':
      change('weather', { weather: t });
      break;
    case 'clock':
      clock();
      break;
    case 'play':
      change('speed', { speed: data.sim.speed ? 0 : 1 });
      break;
    case 'speed':
      change('speed', { speed: num });
      break;
    case 'skip':
      change('skip', { minutes: num });
      break;
    case 'team':
      team();
      break;
    case 'help':
      show(
        'Simulation guide',
        '<h3>Try a disruption</h3><p>Pause the clock and set Rain. Review delayed flights, then open the airfield and switch to 3D. Drag to orbit. Use the clock to skip five minutes.</p><h3>Stand reservations</h3><p>Departures occupy a stand from 58 to 8 minutes before takeoff. Arrivals reserve it from 7 to 52 minutes after landing. Each runway needs 5 minutes between movements.</p><h3>Ground operations</h3><p>Check in a fictional passenger on a departure. Add a bag and record each scan until it is loaded.</p><p>All airport geometry, routes, financial figures and timings are illustrative. For training only.</p>',
      );
      break;
    case 'confirmCancel':
      show(
        'Cancel ' + flight(id).code + '?',
        `<p>Release the stand and runway. Existing passenger records will stay linked to this cancelled flight.</p><form data-form="cancel"><input type="hidden" name="id" value="${id}">${submit('Confirm cancellation')}</form>`,
      );
      break;
    case 'reset':
      show(
        'Reset demo day?',
        `<p>This replaces flights, activity, passenger and bag records with the sample day at 10:24 IST. Operator accounts stay in place.</p><form data-form="reset">${input('Type RESET to continue', 'confirm', 'RESET', 'pattern="RESET"')}${submit('Reset simulation')}</form>`,
      );
      break;
  }
});
modal.addEventListener('click', (e) => {
  if (e.target === modal) {
    const b = modal.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) modal.close();
  }
});
document.addEventListener('visibilitychange', () => {
  tabFocused = !document.hidden;
  if (tabFocused && data) sync();
});
sync();
setInterval(() => {
  if (data) sync();
}, 3000);
setInterval(tick, 250);
modal.addEventListener('close', () => {
  if (!modal.open) modal.replaceChildren();
});
