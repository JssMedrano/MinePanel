// MinePanel - App de moderador para el celular
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let status = {}, ws, myPlayer = '', ITEMS = [], BLOCKS = new Set(), ENTITIES = [], MODNAMES = {}, known = [], NAMES = {};
const normTxt = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const DEFAULT_HEAD = 'data:image/svg+xml,' + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8' shape-rendering='crispEdges'><rect width='8' height='8' fill='#777'/><rect width='8' height='2' fill='#444'/><rect x='1' y='4' width='2' height='1' fill='#fff'/><rect x='5' y='4' width='2' height='1' fill='#fff'/><rect x='3' y='6' width='2' height='1' fill='#533'/></svg>");
const head = (n, s = 44) => n === '@a' ? `<img src="${DEFAULT_HEAD}" alt="">` : `<img src="https://mc-heads.net/avatar/${encodeURIComponent(n)}/${s}" alt="" onerror="this.onerror=null;this.src=DEFAULT_HEAD">`;

async function api(url, opts = {}) {
  const o = { method: opts.method || 'GET', headers: {} };
  if (opts.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
  const r = await fetch(url, o);
  if (r.status === 401 && !url.includes('login')) { showLogin(); throw new Error('Inicia sesión'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.ok === false) throw new Error(d.error || 'Error');
  return d;
}
function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(t._t); t._t = setTimeout(() => t.className = 'toast', 3200);
  if (navigator.vibrate) navigator.vibrate(bad ? [40, 60, 40] : 25);
}

// ---------- login ----------
function showLogin() { $('#login').classList.remove('hidden'); $('#app').classList.add('hidden'); }
$('#loginForm').onsubmit = async e => {
  e.preventDefault();
  try { await api('/api/login', { method: 'POST', body: { password: $('#loginPass').value } }); boot(); }
  catch (err) { $('#loginErr').textContent = err.message; }
};
$('#logout').onclick = async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); location.reload(); };

async function boot() {
  try { status = await api('/api/status'); } catch { return; }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  lastRev = status.dataRev || null; loadedPanel = status.panelVersion || null;
  render(); connect();
  api('/api/chat').then(list => { CHAT = list; updateBadge(); if ($('#t-chat').classList.contains('on')) openKey ? openConv(openKey) : renderChatList(); }).catch(() => {});
  api('/api/settings').then(s => { myPlayer = s.myPlayer || ''; $('#meName').value = myPlayer; render(true); }).catch(() => {});
  doSync();
}
// Sincronización con el panel del PC
let lastRev = null, loadedPanel = null, pendingSync = false, syncing = false;
function setSyncBar(state, text) {
  const bar = $('#syncBar'); if (!bar) return;
  bar.className = 'syncbar' + (state === 'pending' ? ' pending' : state === 'bad' ? ' bad' : '');
  $('#syncTxt').textContent = text;
  $('#syncBtn').classList.toggle('hidden', state === 'ok' || state === 'busy');
  requestAnimationFrame(() => typeof sizeConv === 'function' && sizeConv());
}
async function doSync(reason) {
  if (syncing) return; syncing = true; pendingSync = false;
  setSyncBar('busy', '🔄 Sincronizando con el panel…');
  try {
    await loadData();
    render(true);
    if ($('#t-chat').classList.contains('on')) { openKey ? convSub() : renderChatList(); }
    setSyncBar('ok', '🟢 Sincronizado · ' + (status.software || '') + ' · ' + new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }));
    if (reason) toast('🔄 ' + reason);
  } catch (e) {
    pendingSync = true;
    setSyncBar('bad', '⚠ No se pudo sincronizar');
  }
  syncing = false;
}
const sheetOpen = () => !$('#sheet').classList.contains('hidden');
function syncCheck(stBefore) {
  // el panel se actualizó con funciones nuevas: recargar la app entera (si no estás en medio de algo)
  if (status.panelVersion && loadedPanel && status.panelVersion !== loadedPanel) {
    if (sheetOpen()) { pendingSync = 'reload'; setSyncBar('pending', '🆕 El panel se actualizó'); return; }
    location.reload(); return;
  }
  if (status.panelVersion) loadedPanel = loadedPanel || status.panelVersion;
  // cambió la versión, los mods, el mundo, las opciones o los favoritos
  if (status.dataRev && lastRev && status.dataRev !== lastRev) {
    lastRev = status.dataRev;
    if (sheetOpen()) { pendingSync = true; setSyncBar('pending', '⚠ Hay cambios en el servidor'); if (navigator.vibrate) navigator.vibrate(20); }
    else doSync('Sincronizado con el panel (' + (status.software || '') + ')');
    return;
  }
  if (status.dataRev) lastRev = status.dataRev;
  if (stBefore && stBefore !== 'online' && status.state === 'online') doSync();
}
$('#syncBtn').onclick = () => { if (pendingSync === 'reload') return location.reload(); closeSheet(); doSync('Sincronizado'); };
// Datos de ítems y mods: se recargan solos cuando cambian en el servidor
function loadData() {
  renderFavs();
  return Promise.all([
    api('/api/complete').then(d => { ITEMS = d.items || []; BLOCKS = new Set(d.blocks || []); ENTITIES = d.entities || []; known = d.known || []; }),
    api('/api/itemnames').then(d => { NAMES = (d && d.names) || {}; }).catch(() => {}),
    api('/api/mods/check').then(r => { MODNAMES = {}; (r.mods || []).forEach(m => (m.ids || []).forEach(id => { if (id) MODNAMES[id] = m.name; })); }).catch(() => {}),
    api('/api/settings').then(st => { myPlayer = st.myPlayer || ''; const el = $('#meName'); if (el && document.activeElement !== el) el.value = myPlayer; })
  ]);
}

// ---------- tiempo real ----------
const pending = []; // comandos esperando respuesta del servidor
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.type === 'history') { $('#console').textContent = ''; m.lines.slice(-200).forEach(addLine); }
    if (m.type === 'log') { addLine(m.line); onReply(m.line); }
    if (m.type === 'status') {
      const before = (status.players || []).join(), stBefore = status.state;
      status = m.status; render(before !== status.players.join());
      syncCheck(stBefore);
      if ($('#t-chat').classList.contains('on')) { if (openKey) convSub(); else if (before !== status.players.join()) renderChatList(); }
    }
    if (m.type === 'chat') addChat(m.msg, true);
    if (m.type === 'mods-changed' || m.type === 'complete-changed' || m.type === 'status-refresh') { loadData(); if (m.type === 'mods-changed') toast('🧩 Mods actualizados'); }
  };
  ws.onclose = e => { if (e.code !== 4001) setTimeout(connect, 2000); };
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (!ws || ws.readyState > 1) connect();
  api('/api/status').then(st => { const b = status.state; status = st; render(true); syncCheck(b); }).catch(() => {});
  api('/api/chat').then(list => { CHAT = list; if (openKey && $('#t-chat').classList.contains('on')) openConv(openKey); else if ($('#t-chat').classList.contains('on')) renderChatList(); updateBadge(); }).catch(() => {});
});
function addLine(l) {
  const c = $('#console'), bottom = c.scrollHeight - c.scrollTop - c.clientHeight < 40;
  c.textContent += l.replace(/§./g, '') + '\n';
  if (c.textContent.length > 60000) c.textContent = c.textContent.slice(-40000);
  if (bottom) c.scrollTop = c.scrollHeight;
  if (!l.startsWith('> ') && !l.startsWith('[MinePanel]')) {
    const ml = $('#miniLog'); const d = document.createElement('div'); d.textContent = l.replace(/^\[[^\]]*\]\s*(\[[^\]]*\]:?\s*)?/, '').replace(/§./g, '');
    ml.appendChild(d); while (ml.children.length > 5) ml.removeChild(ml.firstChild);
  }
}
// Muestra la respuesta del servidor al último comando y reintenta gamerules con el nombre nuevo
function onReply(line) {
  if (line.startsWith('> ') || !pending.length) return;
  const p = pending.shift(); clearTimeout(p.t);
  const txt = line.replace(/^\[[^\]]*\]\s*(\[[^\]]*\]:?\s*)?/, '').replace(/§./g, '');
  const bad = /unknown|incorrect|error|no player|not found|expected|invalid|desconocid/i.test(txt);
  if (bad && p.retry) { send(p.retry, p.label, true); return; }
  if (p.quiet) return;
  toast((bad ? '⚠ ' : '✔ ') + (bad ? txt : (p.label || txt)), bad);
}
function send(cmd, label, isRetry, quiet) {
  if (status.state !== 'online') return toast('El servidor no está en línea', true);
  ws.send(JSON.stringify({ type: 'command', command: cmd }));
  let retry = null;
  const g = !isRetry && cmd.match(/^gamerule (\w+)(.*)$/);
  if (g && /[A-Z]/.test(g[1])) retry = 'gamerule ' + g[1].replace(/[A-Z]/g, c => '_' + c.toLowerCase()) + g[2];
  const p = { label, retry, quiet, t: setTimeout(() => { const i = pending.indexOf(p); if (i >= 0) pending.splice(i, 1); if (label) toast('✔ ' + label); }, 2500) };
  pending.push(p);
}

// ---------- estado y jugadores ----------
const LBL = { offline: 'Apagado', starting: 'Iniciando…', online: 'En línea', stopping: 'Deteniendo…' };
function render(force) {
  const s = status.state || 'offline';
  $('#pill').textContent = LBL[s]; $('#pill').className = 'pill ' + s;
  $('#addr').textContent = status.address || '';
  const pl = status.players || [];
  $('#powerBox').innerHTML = s === 'online' ? '' : `<div class="gui" style="text-align:center">
      <div style="font-size:18px;font-weight:700;margin-bottom:8px">${s === 'offline' ? 'El servidor está apagado' : LBL[s]}</div>
      ${s === 'offline' ? '<button class="btn green huge" style="width:100%;padding:14px 0;font-size:22px" id="bigStart">▶ Iniciar servidor</button>' : ''}</div>`;
  if ($('#bigStart')) $('#bigStart').onclick = startSrv;
  const key = s + pl.join(',') + myPlayer;
  if (!force && render.k === key) return; render.k = key;
  if (s !== 'online') { $('#plist').innerHTML = ''; return; }
  $('#plist').innerHTML = (pl.length ? [...pl].sort((a, b) => (b === myPlayer) - (a === myPlayer)).map(n => `<div class="pcard slot" data-p="${esc(n)}">${head(n)}<div class="n">${esc(n)}<small>${n === myPlayer ? 'Tú' : 'Toca para moderar'}</small></div><span class="arrow">›</span></div>`).join('')
    : '<div class="empty">No hay nadie conectado</div>')
    + (pl.length > 1 ? `<div class="pcard slot" data-p="@a"><span style="font-size:34px">👥</span><div class="n">Todos los jugadores<small>Acciones para todos a la vez</small></div><span class="arrow">›</span></div>` : '');
  $$('#plist .pcard').forEach(c => c.onclick = () => playerSheet(c.dataset.p));
}

// ---------- hoja de acciones del jugador ----------
function openSheet(html) { $('#sheetBody').innerHTML = html; $('#sheet').classList.remove('hidden'); }
function closeSheet() { $('#sheet').classList.add('hidden'); if (pendingSync === 'reload') location.reload(); else if (pendingSync) doSync('Sincronizado con el panel'); }
$('#sheet').onclick = e => { if (e.target.id === 'sheet') closeSheet(); };
async function needMe() {
  if (myPlayer) return myPlayer;
  const n = prompt('¿Cuál es tu nombre en Minecraft?'); if (!n || !n.trim()) return null;
  myPlayer = n.trim(); $('#meName').value = myPlayer;
  api('/api/settings', { method: 'PUT', body: { myPlayer } }).catch(() => {});
  return myPlayer;
}
function playerSheet(n) {
  const all = n === '@a', me = n === myPlayer, nm = all ? 'todos' : n;
  openSheet(`<div class="sheet-head">${all ? '<span style="font-size:34px">👥</span>' : head(n, 40)}<b>${all ? 'Todos los jugadores' : esc(n)}</b><button class="btn small" data-x>✕</button></div>
    <div class="sec">Objetos</div>
    <div class="grid">${all ? '' : '<button class="btn green" data-a="inv">🎒 Ver inventario</button><button class="btn" data-a="sortinv">🧹 Ordenar inventario</button><button class="btn" data-a="stash">📦 Guardar en cofres</button>'}<button class="btn green" data-a="give">🎁 Dar ítem</button><button class="btn" data-a="xp">⭐ +10 niveles</button>
      <button class="btn" data-a="repairhand">🔧 Reparar lo de la mano</button><button class="btn" data-a="repairall">🔧 Reparar todo</button></div>
    <div class="sec">Teletransporte</div>
    <div class="grid">
      ${all || me ? '' : `<button class="btn" data-a="goto">⇢ Ir hacia ${esc(n)}</button><button class="btn" data-a="bring">⇠ Traerlo hacia mí</button>`}
      ${all ? '' : '<button class="btn" data-a="toplayer">👤 Llevar a otro jugador</button>'}<button class="btn green" data-a="tocoords">📍 Llevar a coordenadas</button>
    </div>
    <div class="sec">Salud</div>
    <div class="grid"><button class="btn" data-a="heal">❤ Curar</button><button class="btn" data-a="feed">🍗 Alimentar</button>
      <button class="btn" data-a="clearfx">🧪 Quitar efectos</button><button class="btn" data-a="fire">🔥 Apagar fuego / curar todo</button></div>
    <div class="sec">Invencible</div>
    <div class="grid3"><button class="btn" data-inv="10">🛡 10 s</button><button class="btn" data-inv="30">🛡 30 s</button><button class="btn" data-inv="60">🛡 1 min</button>
      <button class="btn" data-inv="300">🛡 5 min</button><button class="btn" data-inv="custom">🛡 ¿Cuánto?</button><button class="btn" data-inv="off">✖ Quitar</button></div>
    <div class="sec">Modo de juego</div>
    <div class="grid"><button class="btn" data-gm="survival">⚔ Supervivencia</button><button class="btn" data-gm="creative">🧱 Creativo</button>
      <button class="btn" data-gm="spectator">👻 Espectador</button><button class="btn" data-gm="adventure">🗺 Aventura</button></div>
    <div class="sec">Efectos (5 min)</div>
    <div class="grid3"><button class="btn" data-fx="speed">💨 Velocidad</button><button class="btn" data-fx="night_vision">👁 Visión nocturna</button><button class="btn" data-fx="resistance">🛡 Resistencia</button>
      <button class="btn" data-fx="strength">💪 Fuerza</button><button class="btn" data-fx="jump_boost">🐇 Salto</button><button class="btn" data-fx="invisibility">🫥 Invisible</button></div>
    ${all ? '' : `<div class="sec">Moderación</div>
    <div class="grid"><button class="btn green" data-a="msg">💬 Chat privado</button><button class="btn" data-a="op">👑 Dar OP</button>
      <button class="btn" data-a="deop">Quitar OP</button><button class="btn" data-a="kick">👢 Expulsar</button>
      <button class="btn red" data-a="ban">⛔ Banear</button><button class="btn red" data-a="clear">🗑 Vaciar inventario</button></div>`}`);
  const tgt = all ? '@a' : n;
  $('#sheetBody [data-x]').onclick = closeSheet;
  $$('#sheetBody [data-gm]').forEach(b => b.onclick = () => send(`gamemode ${b.dataset.gm} ${tgt}`, `${b.textContent.trim()} para ${nm}`));
  $$('#sheetBody [data-inv]').forEach(b => b.onclick = () => invincible(tgt, nm, b.dataset.inv));
  $$('#sheetBody [data-fx]').forEach(b => b.onclick = () => send(`effect give ${tgt} minecraft:${b.dataset.fx} 300 1`, `${b.textContent.trim()} para ${nm}`));
  $$('#sheetBody [data-a]').forEach(b => b.onclick = async () => {
    switch (b.dataset.a) {
      case 'give': return itemSheet(tgt, nm);
      case 'inv': return invSheet(n);
      case 'sortinv': return sortInv(n);
      case 'stash': return stashSheet(n);
      case 'summonnear': return summonSheet({ type: 'player', player: n });
      case 'spawnhere': return setSpawn('player', n, { type: 'player', player: n }, `🛏 ${n} reaparecerá donde está ahora`);
      case 'spawnset': return spawnSheet('player', tgt);
      case 'xp': return send(`xp add ${tgt} 10 levels`, `+10 niveles para ${nm}`);
      case 'repairhand': return repair(tgt, nm, 'hand', b);
      case 'repairall': return repair(tgt, nm, 'all', b);
      case 'goto': { const me2 = await needMe(); if (me2) send(`tp ${me2} ${n}`, `Teletransportado hacia ${n}`); return closeSheet(); }
      case 'bring': { const me2 = await needMe(); if (me2) send(`tp ${n} ${me2}`, `${n} traído hacia ti`); return closeSheet(); }
      case 'toplayer': return pickPlayer(n);
      case 'tocoords': return coordsSheet(tgt, nm);
      case 'heal': return send(`effect give ${tgt} minecraft:instant_health 1 10`, `${nm} curado`);
      case 'feed': return send(`effect give ${tgt} minecraft:saturation 1 20`, `${nm} alimentado`);
      case 'clearfx': return send(`effect clear ${tgt}`, `Efectos quitados a ${nm}`);
      case 'fire': send(`effect clear ${tgt}`); send(`effect give ${tgt} minecraft:fire_resistance 10 0`); send(`effect give ${tgt} minecraft:saturation 1 20`); return send(`effect give ${tgt} minecraft:instant_health 1 10`, `${nm}: curado, alimentado y sin fuego`);
      case 'msg': { closeSheet(); return openConv('p:' + n); }
      case 'op': return send(`op ${n}`, `${n} ahora es OP`);
      case 'deop': return send(`deop ${n}`, `${n} ya no es OP`);
      case 'kick': { if (confirm('¿Expulsar a ' + n + '?')) { send(`kick ${n}`, `${n} expulsado`); closeSheet(); } return; }
      case 'ban': { if (confirm('¿Banear a ' + n + '? No podrá volver a entrar.')) { send(`ban ${n}`, `${n} baneado`); closeSheet(); } return; }
      case 'clear': { if (confirm('¿Vaciar TODO el inventario de ' + n + '? No se puede deshacer.')) send(`clear ${n}`, `Inventario de ${n} vaciado`); return; }
    }
  });
}
// Invencible: Resistencia V (sin daño) + sin fuego + respirar bajo el agua
function invincible(tgt, nm, v) {
  if (v === 'off') {
    ['resistance', 'fire_resistance', 'water_breathing'].forEach((fx, i, a) => send(`effect clear ${tgt} minecraft:${fx}`, i === a.length - 1 ? `${nm} ya no es invencible` : undefined));
    return;
  }
  let secs = Number(v);
  if (v === 'custom') {
    const r = prompt('¿Cuántos segundos invencible? (1 a 86400)', '20');
    if (r === null) return;
    secs = Math.round(Number(String(r).replace(',', '.')));
  }
  if (!secs || secs < 1 || secs > 86400) return toast('Pon un número de segundos entre 1 y 86400', true);
  send(`effect give ${tgt} minecraft:fire_resistance ${secs} 0 true`);
  send(`effect give ${tgt} minecraft:water_breathing ${secs} 0 true`);
  send(`effect give ${tgt} minecraft:resistance ${secs} 4 true`, `🛡 ${nm} invencible durante ${secs >= 60 && secs % 60 === 0 ? secs / 60 + ' min' : secs + ' s'}`);
}
// ---------- reparar objetos (durabilidad al máximo) ----------
async function repair(tgt, nm, scope, btn) {
  if (status.state !== 'online') return toast('El servidor no está en línea', true);
  if (btn) btn.disabled = true;
  if (scope === 'hand') pending.push({ label: `🔧 Objeto de la mano reparado (${nm})`, t: setTimeout(() => {}, 1) });
  try {
    const r = await api('/api/repair', { method: 'POST', body: { target: tgt, scope } });
    if (scope === 'all') toast(`🔧 Todo reparado: inventario, armadura y la otra mano (${nm})${r.firstTime ? ' · primera vez: instalé el reparador' : ''}`);
    else if (r.firstTime) toast('Primera vez: instalé el reparador en el mundo');
  } catch (e) { if (scope === 'hand') pending.pop(); toast(e.message, true); }
  if (btn) btn.disabled = false;
}

// ---------- teletransportar a coordenadas ----------
const DIMS = [['minecraft:overworld', '🌳 Mundo normal'], ['minecraft:the_nether', '🔥 Nether'], ['minecraft:the_end', '🌌 End']];
async function coordsSheet(tgt, nm) {
  const locs = await api('/api/locations').catch(() => []);
  const others = (status.players || []).filter(p => p !== tgt);
  openSheet(`<div class="sheet-head"><span style="font-size:30px">📍</span><b>Llevar a ${esc(nm)} a…</b><button class="btn small" data-x>✕</button></div>
    <div class="grid3" style="margin-bottom:6px">
      <label style="font-weight:700">X<input id="cx" inputmode="decimal" placeholder="0"></label>
      <label style="font-weight:700">Y<input id="cy" inputmode="decimal" placeholder="64"></label>
      <label style="font-weight:700">Z<input id="cz" inputmode="decimal" placeholder="0"></label>
    </div>
    <select id="cdim">${DIMS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
    <div class="sec">Rellenar con la posición de…</div>
    <div class="grid">${[myPlayer, ...others.filter(p => p !== myPlayer)].filter(Boolean).slice(0, 6).map(p => `<button class="btn" data-from="${esc(p)}">${p === myPlayer ? '🙋 Mis coordenadas' : '👤 ' + esc(p)}</button>`).join('') || '<span style="color:#333">Pon tu nombre en "Más" para usar tus coordenadas</span>'}</div>
    <div class="sec">⭐ Lugares guardados</div>
    <div id="locList">${locs.length ? '' : '<div style="color:#333">Aún no guardaste ninguno. Escribe unas coordenadas y pulsa "Guardar este lugar".</div>'}</div>
    <div class="grid" style="margin-top:10px">
      <button class="btn" id="cSave">⭐ Guardar este lugar</button>
      <button class="btn green" id="cGo">📍 Teletransportar</button>
    </div>`);
  $('#sheetBody [data-x]').onclick = closeSheet;
  const dimName = v => (DIMS.find(d => d[0] === v) || [v, v.replace('minecraft:', '')])[1];
  const fill = (x, y, z, dim) => { $('#cx').value = x; $('#cy').value = y; $('#cz').value = z; if (dim) { if (![...$('#cdim').options].some(o => o.value === dim)) $('#cdim').insertAdjacentHTML('beforeend', `<option value="${esc(dim)}">${esc(dim)}</option>`); $('#cdim').value = dim; } };
  const drawLocs = list => {
    if (!list.length) return;
    $('#locList').innerHTML = list.map((l, i) => `<div class="pcard slot" style="padding:8px 10px" data-li="${i}"><span style="font-size:24px">⭐</span><div class="n" style="font-size:16px">${esc(l.name)}<small>${l.x} ${l.y} ${l.z} · ${esc(dimName(l.dim))}</small></div><button class="btn small green" data-lgo="${i}">Ir</button><button class="btn small" data-ldel="${i}">🗑</button></div>`).join('');
    $$('#locList [data-li]').forEach(c => c.onclick = e => { if (e.target.closest('button')) return; const l = list[c.dataset.li]; fill(l.x, l.y, l.z, l.dim); });
    $$('#locList [data-lgo]').forEach(b => b.onclick = () => { const l = list[b.dataset.lgo]; fill(l.x, l.y, l.z, l.dim); go(l.name); });
    $$('#locList [data-ldel]').forEach(b => b.onclick = async () => { const l = list[b.dataset.ldel]; if (!confirm('¿Borrar el lugar "' + l.name + '"?')) return; const nl = await api('/api/locations?name=' + encodeURIComponent(l.name), { method: 'DELETE' }).catch(e => { toast(e.message, true); return null; }); if (nl) { $('#locList').innerHTML = nl.length ? '' : '<div style="color:#333">Sin lugares guardados</div>'; drawLocs(nl); } });
  };
  drawLocs(locs);
  $$('#sheetBody [data-from]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { const p = await api('/api/player-pos?name=' + encodeURIComponent(b.dataset.from)); fill(p.x, p.y, p.z, p.dim); toast(`Posición de ${b.dataset.from}: ${p.x} ${p.y} ${p.z}`); }
    catch (e) { toast(e.message, true); }
    b.disabled = false;
  });
  const read = () => {
    const v = ['#cx', '#cy', '#cz'].map(id => $(id).value.trim().replace(',', '.'));
    if (!v.every(x => /^(~|~?-?\d+(\.\d+)?)$/.test(x))) { toast('Escribe X, Y y Z (números; también vale ~)', true); return null; }
    const y = Number(v[1]);
    if (!v[1].startsWith('~') && (y < -64 || y > 320)) { toast('La Y debe estar entre -64 y 320', true); return null; }
    return v;
  };
  function go(label) {
    const v = read(); if (!v) return;
    const dim = $('#cdim').value;
    send(`execute in ${dim} run tp ${tgt} ${v.join(' ')}`, `${nm} → ${label ? label + ' (' : ''}${v.join(' ')} · ${dimName(dim)}${label ? ')' : ''}`);
  }
  $('#cGo').onclick = () => go();
  $('#cSave').onclick = async () => {
    const v = read(); if (!v) return;
    if (v.some(x => x.startsWith('~'))) return toast('Para guardar usa números exactos (sin ~)', true);
    const name = prompt('Nombre del lugar (ej: Casa, Mina, Aldea):'); if (!name || !name.trim()) return;
    const nl = await api('/api/locations', { method: 'POST', body: { name: name.trim(), x: v[0], y: v[1], z: v[2], dim: $('#cdim').value } }).catch(e => { toast(e.message, true); return null; });
    if (nl) { toast('⭐ Guardado: ' + name.trim()); drawLocs(nl); }
  };
}
function pickPlayer(n) {
  const others = (status.players || []).filter(p => p !== n);
  if (!others.length) return toast('No hay otro jugador conectado', true);
  openSheet(`<div class="sheet-head">${head(n, 40)}<b>Llevar a ${esc(n)} hacia…</b><button class="btn small" data-x>✕</button></div>
    ${others.map(p => `<div class="pcard slot" data-to="${esc(p)}">${head(p)}<div class="n">${esc(p)}</div></div>`).join('')}`);
  $('#sheetBody [data-x]').onclick = closeSheet;
  $$('#sheetBody [data-to]').forEach(c => c.onclick = () => { send(`tp ${n} ${c.dataset.to}`, `${n} llevado hacia ${c.dataset.to}`); closeSheet(); });
}

// ---------- dar ítems ----------
const POPULAR = [
  ['diamond', '💎 Diamante'], ['netherite_ingot', '⬛ Lingote de netherita'], ['iron_ingot', '⚪ Hierro'], ['gold_ingot', '🟡 Oro'], ['emerald', '💚 Esmeralda'],
  ['golden_apple', '🍎 Manzana dorada'], ['enchanted_golden_apple', '✨ Manzana encantada'], ['cooked_beef', '🥩 Filete'], ['bread', '🍞 Pan'],
  ['totem_of_undying', '🗿 Tótem'], ['elytra', '🪽 Élitros'], ['firework_rocket', '🎆 Cohetes'], ['ender_pearl', '🟢 Perla de ender'],
  ['diamond_sword', '🗡 Espada de diamante'], ['diamond_pickaxe', '⛏ Pico de diamante'], ['netherite_sword', '🗡 Espada de netherita'],
  ['bow', '🏹 Arco'], ['arrow', '➶ Flechas'], ['shield', '🛡 Escudo'], ['diamond_chestplate', '🦺 Peto de diamante'],
  ['experience_bottle', '🧪 Botella de XP'], ['torch', '🔥 Antorchas'], ['oak_log', '🪵 Troncos'], ['cobblestone', '🪨 Piedra'],
  ['white_bed', '🛏 Cama'], ['crafting_table', '🧰 Mesa de crafteo'], ['chest', '📦 Cofre'], ['water_bucket', '🪣 Cubo de agua'], ['saddle', '🐴 Montura'], ['name_tag', '🏷 Etiqueta']
];
// ---------- categorías como en el inventario creativo ----------
const CATS = [
  ['pop', '⭐', 'Populares'], ['build', '🧱', 'Construcción'], ['color', '🎨', 'Colores'], ['nature', '🌿', 'Naturales'],
  ['func', '🪑', 'Funcionales'], ['red', '🔴', 'Redstone'], ['tools', '⛏', 'Herramientas'], ['combat', '⚔', 'Combate'],
  ['food', '🍗', 'Comida y pociones'], ['ingr', '🧪', 'Ingredientes'], ['eggs', '🥚', 'Huevos'], ['other', '📦', 'Otros']
];
const COLORS = 'white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black';
const RX = {
  eggs: /_spawn_egg$/,
  food: /^(apple|golden_apple|enchanted_golden_apple|melon_slice|sweet_berries|glow_berries|chorus_fruit|carrot|golden_carrot|potato|baked_potato|poisonous_potato|beetroot|beetroot_soup|dried_kelp|beef|porkchop|mutton|chicken|rabbit|rabbit_stew|cod|salmon|tropical_fish|pufferfish|bread|cookie|cake|pumpkin_pie|rotten_flesh|spider_eye|mushroom_stew|suspicious_stew|honey_bottle|milk_bucket|potion|splash_potion|lingering_potion|ominous_bottle)$|^cooked_/,
  combat: /_(sword|helmet|chestplate|leggings|boots|horse_armor|nautilus_armor|spear)$|^(bow|crossbow|arrow|spectral_arrow|tipped_arrow|shield|trident|mace|totem_of_undying|turtle_helmet|wolf_armor|wind_charge|snowball|egg|elytra|end_crystal|firework_rocket)$/,
  tools: /_(pickaxe|axe|shovel|hoe|bucket|boat|raft|chest_boat|chest_raft)$|^music_disc_|^(shears|flint_and_steel|fishing_rod|carrot_on_a_stick|warped_fungus_on_a_stick|compass|recovery_compass|clock|spyglass|lead|name_tag|bucket|brush|bundle|map|filled_map|writable_book|written_book|ender_pearl|ender_eye|saddle|goat_horn|experience_bottle|knowledge_book|debug_stick)$|_bundle$/,
  red: /redstone|_button$|_pressure_plate$|rail$|minecart$|^(repeater|comparator|piston|sticky_piston|observer|hopper|dropper|dispenser|lever|tripwire_hook|daylight_detector|target|tnt|note_block|crafter|sculk_sensor|calibrated_sculk_sensor|trapped_chest|lightning_rod|slime_block|honey_block|lectern|copper_bulb)$|_copper_bulb$/,
  ingr: /_ingot$|_nugget$|^raw_(iron|gold|copper)$|_dye$|_shard$|_scrap$|_smithing_template$|_sherd$|_powder$|_rod$|_tear$|_ball$|_dust$|_crystals$|_membrane$|_scute$|_star$|_fragment$|_key$|^(diamond|emerald|coal|charcoal|quartz|lapis_lazuli|stick|string|feather|leather|rabbit_hide|flint|bone|bone_meal|gunpowder|paper|book|brick|nether_brick|nautilus_shell|heart_of_the_sea|sugar|wheat|glass_bottle|nether_star|fermented_spider_eye|magma_cream|glistering_melon_slice|honeycomb|ink_sac|glow_ink_sac|rabbit_foot|shulker_shell|turtle_scute|blaze_rod|breeze_rod|resin_clump|wheat_seeds|enchanted_book|dragon_breath|popped_chorus_fruit|cocoa_beans|bowl|fire_charge|resin_brick)$|_banner_pattern$/,
  color: new RegExp(`^(${COLORS})_(wool|carpet|terracotta|glazed_terracotta|concrete|concrete_powder|stained_glass|stained_glass_pane|bed|candle|banner|shulker_box|harness|bundle)$|^(terracotta|glass|glass_pane|tinted_glass|candle|shulker_box|white_banner)$`),
  func: /_sign$|_hanging_sign$|_head$|_skull$|_shelf$|^(crafting_table|furnace|blast_furnace|smoker|anvil|chipped_anvil|damaged_anvil|enchanting_table|brewing_stand|cauldron|chest|barrel|ender_chest|beacon|conduit|torch|soul_torch|redstone_torch|lantern|soul_lantern|campfire|soul_campfire|painting|item_frame|glow_item_frame|flower_pot|armor_stand|bookshelf|chiseled_bookshelf|loom|cartography_table|fletching_table|smithing_table|stonecutter|grindstone|composter|bell|ladder|scaffolding|respawn_anchor|lodestone|jukebox|beehive|bee_nest|decorated_pot|chain|iron_chain|spawner|vault|trial_spawner|end_portal_frame|dragon_egg|structure_block|jigsaw|command_block|barrier|light)$/,
  nature: /_ore$|_log$|_stem$|leaves$|sapling$|_seeds$|_propagule$|flower|tulip|orchid|allium|bluet|daisy|poppy|dandelion|rose|lilac|peony|sunflower|fern$|grass|dirt$|^sand$|^red_sand$|gravel|^clay$|^mud$|ice$|snow|coral|kelp|seagrass|vine|lily|mushroom|cactus|sugar_cane|^bamboo$|moss|azalea|dripleaf|roots$|fungus|nylium|^netherrack$|soul_sand|soul_soil|^basalt$|^blackstone$|^end_stone$|obsidian|bedrock|sculk|amethyst|dripstone|^calcite$|^tuff$|^deepslate$|^stone$|^granite$|^diorite$|^andesite$|^cobblestone$|magma_block|glowstone|pumpkin|^melon$|hay_block|frogspawn|egg$|wart|^shroomlight$|eyeblossom|leaf_litter|bush$|cactus_flower|petals$|pitcher|torchflower|spore_blossom|hanging_moss|pale_|^podzol$|^mycelium$|^coarse_dirt$|^rooted_dirt$|^farmland$|^dirt_path$|raw_.*_block$|^suspicious_/
};
function categoryOf(id) {
  if (id === 'air' || /_air$/.test(id)) return 'hidden';
  if (id.includes(':')) return 'mod:' + id.split(':')[0];
  for (const c of ['eggs', 'food', 'combat', 'tools', 'red', 'color', 'ingr', 'func', 'nature']) if (RX[c].test(id)) return c;
  return BLOCKS.has(id) ? 'build' : 'other';
}
function itemSheet(tgt, nm) {
  let chosen = null, qty = 1;
  openSheet(`<div class="sheet-head"><span style="font-size:30px">🎁</span><b>Dar ítem a ${esc(nm)}</b><button class="btn small" data-x>✕</button></div>
    <input id="itQ" placeholder="Buscar ítem… (también de tus mods)" autocomplete="off" autocapitalize="off">
    <div class="chips" id="itCats"></div>
    <div class="sec" id="itTitle">Populares</div>
    <div class="items" id="itList"></div>
    <div class="sec">Cantidad</div>
    <div class="qty">${[1, 8, 16, 32, 64].map(q => `<button class="btn${q === 1 ? ' green' : ''}" data-q="${q}">${q}</button>`).join('')}</div>
    <button class="btn green" id="itGive" style="width:100%;padding:12px;font-size:18px" disabled>Elige un ítem</button>`);
  $('#sheetBody [data-x]').onclick = closeSheet;
  const list = $('#itList');
  const show = arr => {
    list.innerHTML = arr.length ? arr.map(([id, label]) => `<button class="slot${id === chosen ? ' sel' : ''}" data-id="${esc(id)}"><img src="/api/itemicon?id=${encodeURIComponent(id)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">${esc(label.replace(/^[^\p{L}\p{N}]+\s*/u, ''))}<small>${esc(id)}</small></button>`).join('') : '<div style="grid-column:1/-1;color:#333">No encontré ese ítem</div>';
    $$('#itList button').forEach(b => b.onclick = () => { chosen = b.dataset.id; $$('#itList button').forEach(x => x.classList.toggle('sel', x === b)); upd(); });
  };
  const upd = () => { const g = $('#itGive'); g.disabled = !chosen; g.textContent = chosen ? `Dar ${qty} × ${label(chosen)}` : 'Elige un ítem'; };
  // agrupar todos los ítems por categoría
  const groups = {};
  for (const id of ITEMS) { const c = categoryOf(id); if (c !== 'hidden') (groups[c] = groups[c] || []).push(id); }
  const modTabs = Object.keys(groups).filter(k => k.startsWith('mod:')).sort().map(k => { const ns = k.slice(4); return [k, '🧩', MODNAMES[ns] || ns.replace(/_/g, ' ')]; });
  const tabs = [...CATS.filter(([k]) => k === 'pop' || (groups[k] && groups[k].length)), ...modTabs];
  let cat = 'pop';
  $('#itCats').innerHTML = tabs.map(([k, ic, l]) => `<button class="chip${k === cat ? ' on' : ''}" data-cat="${esc(k)}">${k.startsWith('mod:') ? `<img class="chipimg" src="/api/modicon?ns=${encodeURIComponent(k.slice(4))}" alt="" onerror="this.replaceWith(document.createTextNode('🧩'))">` : ic} ${esc(l)}${k !== 'pop' ? ` <small>${groups[k].length}</small>` : ''}</button>`).join('');
  const label = id => NAMES[id] || (id.includes(':') ? id.split(':')[1].replace(/_/g, ' ') : id.replace(/_/g, ' '));
  const POP = POPULAR.map(([id, l]) => [id, NAMES[id] || l]);
  const refresh = () => {
    const q = $('#itQ').value.trim().toLowerCase().replace(/\s+/g, '_');
    const t = tabs.find(x => x[0] === cat);
    const qn = normTxt($('#itQ').value.trim());
    const hit = id => !q || id.toLowerCase().includes(q) || (NAMES[id] && normTxt(NAMES[id]).includes(qn));
    const starts = id => id.replace(/^.*:/, '').startsWith(q) || (NAMES[id] && normTxt(NAMES[id]).startsWith(qn)) ? 0 : 1;
    if (cat === 'pop' && !q) { $('#itTitle').textContent = 'Populares'; return show(POP); }
    let base = cat === 'pop' ? ITEMS : groups[cat] || [];
    $('#itTitle').textContent = (q ? 'Resultados' : t[2]) + (cat !== 'pop' && q ? ' · ' + t[2] : '');
    const pop = cat === 'pop' ? POP.filter(([id, l]) => normTxt(l).includes(qn) || id.includes(q)) : [];
    const rest = base.filter(id => hit(id) && !pop.some(p => p[0] === id))
      .sort((a, b) => q ? starts(a) - starts(b) : label(a).localeCompare(label(b), 'es'))
      .slice(0, 400).map(id => [id, label(id)]);
    show([...pop, ...rest]);
    list.scrollTop = 0;
  };
  $$('#itCats .chip').forEach(b => b.onclick = () => { cat = b.dataset.cat; $$('#itCats .chip').forEach(x => x.classList.toggle('on', x === b)); b.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); refresh(); });
  $('#itQ').oninput = refresh;
  show(POP);
  $$('#sheetBody [data-q]').forEach(b => b.onclick = () => { qty = Number(b.dataset.q); $$('#sheetBody [data-q]').forEach(x => x.classList.toggle('green', x === b)); upd(); });
  $('#itGive').onclick = () => { if (chosen) send(`give ${tgt} ${chosen.includes(':') ? chosen : 'minecraft:' + chosen} ${qty}`, `${qty} × ${label(chosen)} para ${nm}`); };
}

// ---------- CHAT estilo WhatsApp ----------
let CHAT = [], openKey = null, lastRead = {};
try { lastRead = JSON.parse(localStorage.getItem('mp_chat_read') || '{}'); } catch {}
const saveRead = () => { try { localStorage.setItem('mp_chat_read', JSON.stringify(lastRead)); } catch {} };
const hhmm = t => new Date(t).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
const dayLabel = t => { const d = new Date(t), n = new Date(); const y = new Date(n - 864e5); return d.toDateString() === n.toDateString() ? 'Hoy' : d.toDateString() === y.toDateString() ? 'Ayer' : d.toLocaleDateString('es', { day: 'numeric', month: 'long' }); };
const keyOf = m => m.kind === 'private' ? 'p:' + m.to : m.kind === 'dm-in' ? 'p:' + m.who : 'general';
const incoming = m => m.kind === 'player' || m.kind === 'dm-in';
const nameColor = n => { let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h},60%,38%)`; };
const inConv = (m, k) => k === 'general' || keyOf(m) === k; // el General muestra TODO lo que pasa en el servidor
function unreadOf(k) { const r = lastRead[k] || 0; return CHAT.filter(m => m.t > r && (k === 'general' ? m.kind === 'player' : keyOf(m) === k && incoming(m))).length; }
function updateBadge() {
  const keys = new Set(CHAT.map(keyOf));
  let total = 0; keys.forEach(k => { if (k !== openKey || !$('#t-chat').classList.contains('on')) total += unreadOf(k); });
  $('#chatDot').textContent = total > 9 ? '9+' : total; $('#chatDot').classList.toggle('hidden', !total);
}
function addChat(m, live) {
  CHAT.push(m); if (CHAT.length > 1000) CHAT.shift();
  const k = keyOf(m);
  const onChat = $('#t-chat').classList.contains('on') && document.visibilityState === 'visible';
  const viewing = onChat && openKey === k;
  if (onChat && openKey && inConv(m, openKey)) { appendMsg(m, CHAT[CHAT.length - 2]); lastRead[openKey] = m.t; saveRead(); }
  else if (live && incoming(m) && navigator.vibrate) navigator.vibrate(k === 'general' ? 15 : [30, 40, 30]);
  if (live && !viewing && m.kind === 'dm-in') toast(`💬 ${m.who}: ${m.text}`);
  if (!openKey && $('#t-chat').classList.contains('on')) renderChatList();
  updateBadge();
}
function convPeople() {
  const set = new Map();
  (status.players || []).forEach(p => set.set(p, 0));
  CHAT.forEach(m => { const k = keyOf(m); if (k !== 'general') set.set(k.slice(2), Math.max(set.get(k.slice(2)) || 0, m.t)); else if (m.kind === 'player' && !set.has(m.who)) set.set(m.who, 0); });
  const q = ($('#waSearch').value || '').trim().toLowerCase();
  if (q) known.forEach(p => { if (!set.has(p)) set.set(p, 0); });
  return [...set.keys()].filter(p => !q || p.toLowerCase().includes(q));
}
function lastOf(k) { for (let i = CHAT.length - 1; i >= 0; i--) if (inConv(CHAT[i], k)) return CHAT[i]; return null; }
function preview(m) {
  if (!m) return '';
  if (m.kind === 'system') return m.text;
  if (m.kind === 'cmd') return `[${m.who}: ${m.text}]`;
  if (m.kind === 'dm-in') return m.who + ' → @admin: ' + m.text;
  if (m.kind === 'private') return '🔒 → ' + m.to + ': ' + m.text;
  const mine = m.kind === 'panel' || m.kind === 'private';
  return (mine ? '✓✓ ' : m.kind === 'player' ? m.who + ': ' : '') + m.text;
}
function renderChatList() {
  const pl = status.players || [];
  const rows = [{ k: 'general', name: 'General', sub: `${pl.length} conectado${pl.length === 1 ? '' : 's'}` },
    ...convPeople().map(p => ({ k: 'p:' + p, name: p, online: pl.includes(p) }))]
    .map(r => ({ ...r, last: lastOf(r.k), un: unreadOf(r.k) }))
    .sort((a, b) => a.k === 'general' ? -1 : b.k === 'general' ? 1 : ((b.last ? b.last.t : 0) - (a.last ? a.last.t : 0)) || (b.online - a.online));
  $('#waItems').innerHTML = rows.map(r => `<div class="wa-item" data-k="${esc(r.k)}">
      <div class="wa-av-wrap"><div class="wa-av${r.k === 'general' ? ' mcg' : ''}">${r.k === 'general' ? '⛏' : head(r.name, 48)}</div>${r.online ? '<span class="wa-on"></span>' : ''}</div>
      <div class="wa-mid"><b>${esc(r.name)}</b><span>${esc(r.last ? preview(r.last) : (r.k === 'general' ? 'Chat de todo el servidor' : r.online ? 'En línea · toca para escribirle' : 'Sin mensajes'))}</span></div>
      <div class="wa-right${r.un ? ' unread' : ''}">${r.last ? hhmm(r.last.t) : ''}${r.un ? `<span class="wa-badge">${r.un}</span>` : ''}</div></div>`).join('');
  $$('#waItems .wa-item').forEach(el => el.onclick = () => openConv(el.dataset.k));
}
$('#waSearch').oninput = renderChatList;
// Una línea del chat tal y como se ve dentro de Minecraft (colores y sombras del juego)
const mcs = (c, t, it) => `<span class="c-${c}">${it ? '<i>' : ''}${esc(t)}${it ? '</i>' : ''}</span>`;
function mcLine(m) {
  const me = myPlayer || 'Admin';
  switch (m.kind) {
    case 'player':
      if (m.emote) return mcs('f', `* ${m.who} ${m.text}`);
      if (m.say) return mcs('f', `[${m.who}] ${m.text}`);
      return mcs('f', `<${m.who}> ${m.text}`);
    case 'dm-in': return mcs('f', `<${m.who}> `) + mcs('b', '@admin ') + mcs('f', m.text);
    case 'panel':
      if (m.say || m.who === 'Servidor') return mcs('f', `[Server] ${m.text}`);
      return mcs('6', '[Panel] ') + mcs('e', `<${m.who || me}> `) + mcs('f', m.text);
    case 'private': return mcs('d', `[Privado → ${m.to}] `) + mcs('e', `<${m.who || me}> `) + mcs('7', m.text, true);
    case 'cmd': return mcs('7', `[${m.who}: ${m.text}]`, true);
    case 'system':
      if (m.ev === 'join') return mcs('e', `${m.who} se ha unido a la partida`);
      if (m.ev === 'leave') return mcs('e', `${m.who} ha abandonado la partida`);
      if (m.ev === 'adv') {
        const [verb, c] = m.adv === 'challenge' ? ['ha completado el desafío', '5'] : m.adv === 'goal' ? ['ha alcanzado la meta', 'a'] : ['ha conseguido el logro', 'a'];
        return mcs('f', `${m.who} ${verb} `) + mcs(c, `[${m.name}]`);
      }
      if (m.ev === 'death') return mcs('f', m.text.replace(/^💀 /, ''));
      return mcs('f', m.text);
  }
  return mcs('f', m.text || '');
}
function appendMsg(m, prev) {
  const box = $('#waMsgs');
  if (openKey === 'general') {
    if (box.dataset.lastDay !== dayLabel(m.t)) {
      const d = document.createElement('div'); d.className = 'mc-day'; d.textContent = '— ' + dayLabel(m.t) + ' —'; box.appendChild(d);
      box.dataset.lastDay = dayLabel(m.t);
    }
    const d = document.createElement('div'); d.className = 'mc-l';
    d.innerHTML = `<span class="ts">${hhmm(m.t)}</span>` + mcLine(m);
    const bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.appendChild(d);
    if (bottom) box.scrollTop = box.scrollHeight;
    return;
  }
  if (box.dataset.lastDay !== dayLabel(m.t)) {
    const d = document.createElement('div'); d.className = 'wa-day'; d.textContent = dayLabel(m.t); box.appendChild(d);
    box.dataset.lastDay = dayLabel(m.t);
  }
  const d = document.createElement('div');
  if (m.kind === 'system') { d.className = 'wa-sys'; d.textContent = m.text; }
  else {
    const mine = m.kind === 'panel' || m.kind === 'private';
    const prevSame = box.lastElementChild && box.lastElementChild.dataset.sender === (mine ? '__me' : m.who);
    d.className = 'wa-b' + (mine ? ' me' : '') + (prevSame ? '' : ' first');
    d.dataset.sender = mine ? '__me' : m.who;
    const showName = openKey === 'general' && !mine && !prevSame;
    d.innerHTML = `${showName ? `<span class="who" style="color:${nameColor(m.who)}">${esc(m.who)}</span>` : ''}${esc(m.text)}<span class="tm">${hhmm(m.t)}${mine ? ' <span class="ok">✓✓</span>' : ''}</span>`;
  }
  const bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  box.appendChild(d);
  if (bottom) box.scrollTop = box.scrollHeight;
}
function convSub() {
  if (!openKey) return;
  const pl = status.players || [];
  if (openKey === 'general') $('#waSub').textContent = pl.length ? pl.join(', ') : 'nadie conectado';
  else $('#waSub').textContent = pl.includes(openKey.slice(2)) ? 'en línea' : 'desconectado';
}
function openConv(k) {
  openKey = k;
  if (!$('#t-chat').classList.contains('on')) $('.nav button[data-t=chat]').click();
  $('#waList').classList.add('hidden'); $('#waConv').classList.remove('hidden');
  const name = k === 'general' ? 'General' : k.slice(2);
  $('#waName').textContent = name;
  $('#waConv').classList.toggle('mc', k === 'general');
  $('#waAvatar').innerHTML = `<div class="wa-av">${k === 'general' ? '⛏' : head(name, 40)}</div>`;
  convSub();
  const box = $('#waMsgs'); box.innerHTML = ''; box.dataset.lastDay = '';
  if (k === 'general') box.insertAdjacentHTML('beforeend', '<div class="mc-hint">Todo lo que se escribe y pasa en el servidor. Lo que envíes aquí lo ven todos.</div>');
  if (k !== 'general') box.insertAdjacentHTML('beforeend', `<div class="wa-hint">🔒 Lo que escribas aquí le llega <b>solo a ${esc(name)}</b> en el juego. Para responderte, escribe <b>@admin</b> y su mensaje en el chat del juego.</div>`);
  let prev = null; CHAT.filter(m => inConv(m, k)).forEach(m => { appendMsg(m, prev); prev = m; });
  box.scrollTop = box.scrollHeight;
  lastRead[k] = Date.now(); saveRead(); updateBadge();
  requestAnimationFrame(sizeConv);
  $('#waInput').placeholder = k === 'general' ? 'Escribe en el chat del servidor…' : 'Mensaje privado para ' + name;
  $('.wa-send').textContent = k === 'general' ? 'Enviar' : '➤';
}
// Ajusta la conversación al espacio libre entre la barra de arriba y el menú de abajo
function sizeConv() {
  const c = $('#waConv'); if (!c || c.classList.contains('hidden')) return;
  if (window.scrollY) window.scrollTo(0, 0);
  const nav = $('.nav'); const h = window.innerHeight - c.getBoundingClientRect().top - (nav ? nav.offsetHeight : 76);
  if (h > 200) c.style.height = h + 'px';
}
window.addEventListener('resize', () => requestAnimationFrame(sizeConv));
function closeConv() { openKey = null; $('#waConv').classList.add('hidden'); $('#waList').classList.remove('hidden'); renderChatList(); updateBadge(); }
$('#waBack').onclick = closeConv;
$('#waForm').onsubmit = async e => {
  e.preventDefault();
  const text = $('#waInput').value.trim(); if (!text || !openKey) return;
  $('#waInput').value = '';
  try { await api('/api/chat', { method: 'POST', body: { text, to: openKey === 'general' ? '' : openKey.slice(2) } }); }
  catch (err) { toast(err.message, true); $('#waInput').value = text; }
  $('#waInput').focus();
};

// ---------- INVOCAR CRIATURAS ----------
const HOSTILE = /^(zombie|husk|drowned|skeleton|stray|bogged|wither_skeleton|creeper|spider|cave_spider|enderman|endermite|silverfish|witch|slime|magma_cube|blaze|ghast|phantom|pillager|vindicator|evoker|ravager|vex|guardian|shulker|hoglin|zoglin|piglin_brute|piglin|zombified_piglin|zombie_villager|illusioner|giant|breeze|creaking|bogged|parched|zombie_horse|skeleton_horse|camel_husk|zombie_nautilus)$/;
const BOSS = /^(ender_dragon|wither|warden|elder_guardian)$/;
const PASSIVE = /^(cow|pig|sheep|chicken|horse|donkey|mule|llama|trader_llama|cat|wolf|fox|rabbit|parrot|turtle|panda|bee|goat|frog|tadpole|axolotl|allay|sniffer|camel|armadillo|villager|wandering_trader|iron_golem|snow_golem|ocelot|polar_bear|dolphin|squid|glow_squid|cod|salmon|tropical_fish|pufferfish|mooshroom|strider|bat|happy_ghast|nautilus|copper_golem|mule)$/;
const ESN = { zombie: 'Zombi', skeleton: 'Esqueleto', creeper: 'Creeper', spider: 'Araña', enderman: 'Enderman', witch: 'Bruja', slime: 'Slime', blaze: 'Blaze', ghast: 'Ghast', phantom: 'Phantom', pillager: 'Saqueador', ravager: 'Devastador', warden: 'Warden', wither: 'Wither', ender_dragon: 'Dragón del End', cow: 'Vaca', pig: 'Cerdo', sheep: 'Oveja', chicken: 'Gallina', horse: 'Caballo', wolf: 'Lobo', cat: 'Gato', villager: 'Aldeano', iron_golem: 'Gólem de hierro', fox: 'Zorro', bee: 'Abeja', axolotl: 'Ajolote', lightning_bolt: 'Rayo', tnt: 'TNT', husk: 'Zombi momificado', drowned: 'Ahogado', rabbit: 'Conejo', panda: 'Panda', parrot: 'Loro', llama: 'Llama', donkey: 'Burro', goat: 'Cabra', frog: 'Rana', dolphin: 'Delfín', turtle: 'Tortuga' };
const entLabel = id => id.includes(':') ? id.split(':')[1].replace(/_/g, ' ') : (ESN[id] || id.replace(/_/g, ' '));
function entCat(id) {
  if (id.includes(':')) return 'mod:' + id.split(':')[0];
  if (BOSS.test(id)) return 'boss'; if (HOSTILE.test(id)) return 'hostile'; if (PASSIVE.test(id)) return 'passive';
  return 'other';
}
async function summonSheet(preset) {
  let chosen = null, count = 1, where = preset || (myPlayer && (status.players || []).includes(myPlayer) ? { type: 'player', player: myPlayer } : null);
  const locs = await api('/api/locations').catch(() => []);
  const groups = {};
  for (const id of ENTITIES) { const c = entCat(id); (groups[c] = groups[c] || []).push(id); }
  const tabs = [['hostile', '🧟', 'Monstruos'], ['boss', '🐉', 'Jefes'], ['passive', '🐄', 'Animales'], ['other', '⚡', 'Otros'],
    ...Object.keys(groups).filter(k => k.startsWith('mod:')).sort().map(k => [k, '🧩', MODNAMES[k.slice(4)] || k.slice(4)])].filter(([k]) => groups[k] && groups[k].length);
  let cat = tabs.length ? tabs[0][0] : 'hostile';
  openSheet(`<div class="sheet-head"><span style="font-size:30px">👾</span><b>Invocar criaturas</b><button class="btn small" data-x>✕</button></div>
    <input id="enQ" placeholder="Buscar criatura… (zombie, vaca, dragón…)" autocomplete="off">
    <div class="chips" id="enCats">${tabs.map(([k, ic, l]) => `<button class="chip${k === cat ? ' on' : ''}" data-cat="${esc(k)}">${k.startsWith('mod:') ? `<img class="chipimg" src="/api/modicon?ns=${encodeURIComponent(k.slice(4))}" alt="" onerror="this.replaceWith(document.createTextNode('🧩'))">` : ic} ${esc(l)} <small>${groups[k].length}</small></button>`).join('')}</div>
    <div class="ent-grid" id="enList"></div>
    <div class="sec">Cantidad</div>
    <div class="qty">${[1, 3, 5, 10, 20].map(q => `<button class="btn${q === 1 ? ' green' : ''}" data-q="${q}">${q}</button>`).join('')}</div>
    <div class="sec">¿Dónde?</div>
    <div class="chips" id="enWhere"></div>
    <div id="enCoords" class="hidden">
      <div class="grid3"><label style="font-weight:700">X<input id="ex" inputmode="decimal"></label><label style="font-weight:700">Y<input id="ey" inputmode="decimal"></label><label style="font-weight:700">Z<input id="ez" inputmode="decimal"></label></div>
      <select id="edim" style="margin-top:6px">${DIMS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
      ${locs.length ? `<div class="chips">${locs.map((l, i) => `<button class="chip" data-loc="${i}">⭐ ${esc(l.name)}</button>`).join('')}</div>` : ''}
    </div>
    <div class="sec">Opciones</div>
    <input id="enName" placeholder="Nombre (opcional)" maxlength="40">
    <label class="check"><input type="checkbox" id="enNoAI"> Quieto (no se mueve ni ataca)</label>
    <label class="check"><input type="checkbox" id="enGlow"> Brillante (se ve a través de las paredes)</label>
    <button class="btn green" id="enGo" style="width:100%;padding:12px;font-size:18px;margin-top:6px" disabled>Elige una criatura</button>`);
  $('#sheetBody [data-x]').onclick = closeSheet;
  const upd = () => {
    const g = $('#enGo');
    g.disabled = !chosen || !where;
    g.textContent = !chosen ? 'Elige una criatura' : !where ? 'Elige dónde' : `👾 Invocar ${count} × ${entLabel(chosen)}`;
  };
  const drawList = () => {
    const q = $('#enQ').value.trim().toLowerCase();
    const base = q ? ENTITIES : (groups[cat] || []);
    const arr = base.filter(id => !q || id.includes(q.replace(/\s+/g, '_')) || entLabel(id).toLowerCase().includes(q)).slice(0, 200);
    $('#enList').innerHTML = arr.length ? arr.map(id => `<button class="slot${id === chosen ? ' sel' : ''}" data-e="${esc(id)}">${esc(entLabel(id))}<small>${esc(id)}</small></button>`).join('') : '<div style="color:#333;grid-column:1/-1">No encontré esa criatura</div>';
    $$('#enList [data-e]').forEach(b => b.onclick = () => { chosen = b.dataset.e; $$('#enList [data-e]').forEach(x => x.classList.toggle('sel', x === b)); upd(); });
  };
  const drawWhere = () => {
    const pl = status.players || [];
    const opts = [...pl.map(p => ({ k: 'p:' + p, l: (p === myPlayer ? '🙋 Junto a mí' : '👤 Junto a ' + p), v: { type: 'player', player: p } })), { k: 'coords', l: '📍 Coordenadas / lugar', v: { type: 'coords' } }];
    const curK = where ? (where.type === 'player' ? 'p:' + where.player : 'coords') : '';
    $('#enWhere').innerHTML = opts.map(o => `<button class="chip${o.k === curK ? ' on' : ''}" data-w="${esc(o.k)}">${esc(o.l)}</button>`).join('');
    $('#enCoords').classList.toggle('hidden', curK !== 'coords');
    $$('#enWhere [data-w]').forEach(b => b.onclick = () => { const o = opts.find(x => x.k === b.dataset.w); where = { ...o.v }; drawWhere(); upd(); });
  };
  $$('#enCats .chip').forEach(b => b.onclick = () => { cat = b.dataset.cat; $('#enQ').value = ''; $$('#enCats .chip').forEach(x => x.classList.toggle('on', x === b)); drawList(); });
  $('#enQ').oninput = drawList;
  $$('#sheetBody [data-q]').forEach(b => b.onclick = () => { count = Number(b.dataset.q); $$('#sheetBody [data-q]').forEach(x => x.classList.toggle('green', x === b)); upd(); });
  $$('#sheetBody [data-loc]').forEach(b => b.onclick = () => { const l = locs[b.dataset.loc]; $('#ex').value = l.x; $('#ey').value = l.y; $('#ez').value = l.z; $('#edim').value = l.dim; });
  $('#enGo').onclick = async () => {
    const w = { ...where };
    if (w.type === 'coords') { w.x = $('#ex').value || '~'; w.y = $('#ey').value || '~'; w.z = $('#ez').value || '~'; w.dim = $('#edim').value; if ([w.x, w.y, w.z].some(v => v === '~')) return toast('Escribe X, Y y Z', true); }
    if (count >= 10 && BOSS.test(chosen) && !confirm(`¿Seguro? ${count} × ${entLabel(chosen)} puede destrozar el mundo y trabar el servidor.`)) return;
    try {
      const r = await api('/api/summon', { method: 'POST', body: { entity: chosen, count, where: w, name: $('#enName').value, noAI: $('#enNoAI').checked, glowing: $('#enGlow').checked } });
      toast(`👾 ${r.count} × ${entLabel(chosen)} invocado${r.count > 1 ? 's' : ''}`);
    } catch (e) { toast(e.message, true); }
  };
  drawList(); drawWhere(); upd();
}
$('#summonBtn').onclick = () => summonSheet();

// ---------- INVENTARIO ----------
const MAXDUR = { wooden: 59, stone: 131, iron: 250, golden: 32, diamond: 1561, netherite: 2031, copper: 190 };
const ARMOR = { leather: [55, 80, 75, 65], chainmail: [165, 240, 225, 195], iron: [165, 240, 225, 195], golden: [77, 112, 105, 91], diamond: [363, 528, 495, 429], netherite: [407, 592, 555, 481], copper: [121, 176, 165, 143], turtle: [275] };
function maxDur(it) {
  if (it.maxDamage) return it.maxDamage;
  const id = it.id.replace(/^minecraft:/, ''); let m;
  if ((m = id.match(/^(wooden|stone|iron|golden|diamond|netherite|copper)_(sword|pickaxe|axe|shovel|hoe|spear)$/))) return MAXDUR[m[1]];
  if ((m = id.match(/^(leather|chainmail|iron|golden|diamond|netherite|copper|turtle)_(helmet|chestplate|leggings|boots)$/))) return ARMOR[m[1]][['helmet', 'chestplate', 'leggings', 'boots'].indexOf(m[2])] || ARMOR[m[1]][0];
  return { bow: 384, crossbow: 465, trident: 250, shield: 336, elytra: 432, fishing_rod: 64, shears: 238, flint_and_steel: 64, mace: 500, carrot_on_a_stick: 25, brush: 64 }[id] || null;
}
function slotHtml(it, key, extra = '') {
  if (!it) return `<button class="s" data-k="${esc(key)}" disabled>${extra}</button>`;
  const md = maxDur(it), pct = it.damage && md ? Math.max(0, 1 - it.damage / md) : null;
  const color = pct == null ? '' : pct > .6 ? '#55ff55' : pct > .3 ? '#ffff55' : '#ff5555';
  return `<button class="s${it.ench && it.ench.length ? ' ench' : ''}" data-k="${esc(key)}">
    <img src="/api/itemicon?id=${encodeURIComponent(it.id)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'nm',textContent:'${esc(it.id.split(':').pop().slice(0, 14))}'}))">
    ${it.count > 1 ? `<span class="c">${it.count}</span>` : ''}${pct != null || (it.damage && !md) ? `<span class="dur"><i style="width:${pct != null ? Math.round(pct * 100) : 50}%;background:${color || '#ffff55'}"></i></span>` : ''}</button>`;
}
// ---------- ORDENAR INVENTARIO / GUARDAR EN COFRES ----------
async function sortInv(n, after) {
  try {
    toast('🧹 Ordenando el inventario de ' + n + '…');
    const r = await api('/api/inventory/sort', { method: 'POST', body: { name: n } });
    toast(r.msg || `🧹 Inventario ordenado: ${r.before} → ${r.stacks} montones`);
    if (after) setTimeout(after, 900);
  } catch (e) { toast(e.message, true); }
}
function stashSheet(n, after) {
  openSheet(`<div class="sheet-head"><span style="font-size:30px">📦</span><b>Guardar en cofres cercanos</b><button class="btn small" data-x>✕</button></div>
    <div style="color:#333;text-shadow:none;margin-bottom:8px">Pasa lo del inventario de <b>${esc(n)}</b> a los cofres y barriles que tenga cerca, ordenado por tipo: lo junta con lo mismo si ya hay, si no lo pone en el cofre de su categoría (bloques, comida, herramientas, minerales…) y si no en un cofre vacío. <b>La barra rápida, la armadura y la otra mano se quedan.</b></div>
    <div class="sec">¿A cuántos bloques buscar cofres?</div>
    <div class="chips" id="stR"><button class="chip" data-r="4">4</button><button class="chip on" data-r="6">6</button><button class="chip" data-r="8">8</button><button class="chip" data-r="10">10</button></div>
    <button class="btn green" id="stGo" style="width:100%;margin-top:12px;padding:12px">📦 Guardar ahora</button>
    <div id="stOut" style="color:#333;text-shadow:none;margin-top:10px"></div>`);
  let R = 6;
  $('#sheetBody [data-x]').onclick = after || closeSheet;
  $$('#stR [data-r]').forEach(b => b.onclick = () => { R = Number(b.dataset.r); $$('#stR [data-r]').forEach(x => x.classList.toggle('on', x === b)); });
  $('#stGo').onclick = async () => {
    $('#stGo').disabled = true; $('#stOut').textContent = '🔎 Buscando cofres y guardando…';
    try {
      const r = await api('/api/inventory/stash', { method: 'POST', body: { name: n, radius: R } });
      const msg = r.msg || `✅ Guardé ${r.moved} de ${r.total} montones en ${r.chests} cofre${r.chests === 1 ? '' : 's'}.` + (r.left && r.left.length ? ` No cupieron: ${[...new Set(r.left)].join(', ')}.` : '');
      $('#stOut').textContent = msg; toast(msg.replace(/^✅ /, '📦 '));
    } catch (e) { $('#stOut').textContent = e.message; toast(e.message, true); }
    $('#stGo').disabled = false;
  };
}
async function invSheet(n, showEnder) {
  openSheet(`<div class="sheet-head">${head(n, 40)}<b>Inventario de ${esc(n)}</b><button class="btn small" data-x>✕</button></div><div style="color:#333">Leyendo inventario…</div>`);
  $('#sheetBody [data-x]').onclick = closeSheet;
  let inv;
  try { inv = await api('/api/inventory?name=' + encodeURIComponent(n)); } catch (e) { $('#sheetBody div:last-child').textContent = e.message; return; }
  const bySlot = {}; inv.inventory.forEach(it => bySlot[it.slot] = it);
  const ender = {}; inv.ender.forEach(it => ender[it.slot] = it);
  const all = {};
  const eq = ['head', 'chest', 'legs', 'feet', 'offhand'];
  const eqIcon = { head: '⛑', chest: '🦺', legs: '👖', feet: '🥾', offhand: '🛡' };
  eq.forEach(k => { all['e:' + k] = inv.equipment[k]; });
  for (let i = 0; i < 36; i++) all['i:' + i] = bySlot[i];
  for (let i = 0; i < 27; i++) all['x:' + i] = ender[i];
  const total = inv.inventory.length + Object.values(inv.equipment).filter(Boolean).length;
  $('#sheetBody').innerHTML = `<div class="sheet-head">${head(n, 40)}<b>${esc(n)} <small style="font-size:13px;color:#333;text-shadow:none">${total} objetos</small></b><button class="btn small" data-r title="Actualizar">↻</button><button class="btn small" data-x>✕</button></div>
    <div class="chips"><button class="chip${showEnder ? '' : ' on'}" data-tab="inv">🎒 Inventario</button><button class="chip${showEnder ? ' on' : ''}" data-tab="ender">🟪 Cofre de ender <small>${inv.ender.length}</small></button></div>
    ${showEnder ? `<div class="sec">Cofre de ender</div><div class="inv">${Array.from({ length: 27 }, (_, i) => slotHtml(ender[i], 'x:' + i)).join('')}</div>`
      : `<div class="sec">Armadura y otra mano</div>
         <div class="eqrow">${eq.map(k => slotHtml(inv.equipment[k], 'e:' + k, `<span style="opacity:.35;font-size:20px">${eqIcon[k]}</span>`)).join('')}</div>
         <div class="sec">Inventario</div>
         <div class="inv">${Array.from({ length: 27 }, (_, i) => slotHtml(bySlot[i + 9], 'i:' + (i + 9))).join('')}</div>
         <div class="sec">Barra rápida</div>
         <div class="inv">${Array.from({ length: 9 }, (_, i) => slotHtml(bySlot[i], 'i:' + i)).join('').replace(`data-k="i:${inv.selected}"`, `data-k="i:${inv.selected}" style="box-shadow:inset 0 0 0 3px #fff"`)}</div>`}
    <div id="slotInfo" class="slot" style="margin-top:10px;padding:10px;display:none"></div>
    <div class="sec">Organizar <small style="text-transform:none;color:#333">· la barra rápida, la armadura y la otra mano no se tocan</small></div>
    <div class="grid"><button class="btn green" id="invSort">🧹 Ordenar inventario</button><button class="btn green" id="invStash">📦 Guardar en cofres cercanos</button></div>
    <div class="grid" style="margin-top:10px"><button class="btn" id="invRepair">🔧 Reparar todo</button><button class="btn red" id="invClear">🗑 Vaciar inventario</button></div>`;
  $('#sheetBody [data-x]').onclick = closeSheet;
  $('#sheetBody [data-r]').onclick = () => invSheet(n, showEnder);
  $$('#sheetBody [data-tab]').forEach(b => b.onclick = () => invSheet(n, b.dataset.tab === 'ender'));
  $('#invSort').onclick = () => sortInv(n, () => invSheet(n, showEnder));
  $('#invStash').onclick = () => stashSheet(n, () => invSheet(n, showEnder));
  $('#invRepair').onclick = async () => { try { await api('/api/repair', { method: 'POST', body: { target: n, scope: 'all' } }); toast('🔧 Todo reparado'); setTimeout(() => invSheet(n, showEnder), 900); } catch (e) { toast(e.message, true); } };
  $('#invClear').onclick = () => { if (confirm('¿Vaciar TODO el inventario de ' + n + '? No se puede deshacer.')) { send(`clear ${n}`, `Inventario de ${n} vaciado`); setTimeout(() => invSheet(n, showEnder), 900); } };
  $$('#sheetBody .s[data-k]').forEach(b => b.onclick = () => {
    const it = all[b.dataset.k]; if (!it) return;
    $$('#sheetBody .s').forEach(x => x.classList.toggle('sel', x === b));
    const md = maxDur(it);
    const [kind, slot] = b.dataset.k.split(':');
    const box = $('#slotInfo'); box.style.display = 'block';
    box.innerHTML = `<div class="row" style="align-items:flex-start"><img src="/api/itemicon?id=${encodeURIComponent(it.id)}" alt="" style="width:40px;height:40px;image-rendering:pixelated;object-fit:cover;object-position:top" onerror="this.style.display='none'">
      <div style="flex:1;color:#fff;text-shadow:1px 1px #3f3f3f"><b>${esc(it.name || it.id.split(':').pop().replace(/_/g, ' '))}</b> ×${it.count}
      <div style="font:14px var(--mono);color:#222;text-shadow:none">${esc(it.id)}${it.damage ? ` · durabilidad ${md ? (md - it.damage) + '/' + md : '-' + it.damage}` : ''}</div>
      ${it.ench.length ? `<div style="color:#d6b0ff;font-size:14px">✨ ${esc(it.ench.join(', '))}</div>` : ''}</div></div>
      <div class="grid3" style="margin-top:8px"><button class="btn small" data-give>🎁 Dar otro</button>${it.damage ? '<button class="btn small" data-fix>🔧 Reparar</button>' : ''}<button class="btn small red" data-del>🗑 Quitar</button></div>`;
    box.querySelector('[data-give]').onclick = () => send(`give ${n} ${it.id} ${it.count}`, `Dado ${it.count} × ${it.id.split(':').pop()} a ${n}`);
    const fix = box.querySelector('[data-fix]');
    if (fix) fix.onclick = async () => { try { await api('/api/repair', { method: 'POST', body: { target: n, scope: 'all' } }); toast('🔧 Reparado'); setTimeout(() => invSheet(n, showEnder), 900); } catch (e) { toast(e.message, true); } };
    box.querySelector('[data-del]').onclick = async () => {
      if (!confirm(`¿Quitar ${it.count} × ${it.id.split(':').pop()} a ${n}?`)) return;
      try { await api('/api/inventory/remove', { method: 'POST', body: { name: n, slot, ender: kind === 'x' } }); toast('🗑 Quitado'); setTimeout(() => invSheet(n, showEnder), 700); } catch (e) { toast(e.message, true); }
    };
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
}

// ---------- FAVORITOS (por servidor y mundo) ----------
let FAVS = [];
async function renderFavs() {
  try {
    const r = await fetch('/api/locations'); if (!r.ok) return;
    FAVS = await r.json(); $('#favWorld').textContent = '· mundo "' + (r.headers.get('X-World') || 'world') + '"';
  } catch { return; }
  const dn = v => (DIMS.find(d => d[0] === v) || [v, v.replace('minecraft:', '')])[1];
  $('#favList').innerHTML = FAVS.length ? FAVS.map((l, i) => `<div class="pcard slot" style="padding:8px 10px;margin-bottom:6px"><span style="font-size:22px">⭐</span>
      <div class="n" style="font-size:16px">${esc(l.name)}<small>${l.x} ${l.y} ${l.z} · ${esc(dn(l.dim))}</small></div>
      <button class="btn small green" data-fgo="${i}">Llevar…</button><button class="btn small" data-fsp="${i}" title="Punto de reaparición">🛏</button><button class="btn small" data-fdel="${i}">🗑</button></div>`).join('')
    : '<div style="color:#333;margin-bottom:4px">Aún no hay favoritos en este servidor.</div>';
  $$('#favList [data-fgo]').forEach(b => b.onclick = () => favTeleport(FAVS[b.dataset.fgo]));
  $$('#favList [data-fsp]').forEach(b => b.onclick = () => spawnSheet(null, null, FAVS[b.dataset.fsp]));
  $$('#favList [data-fdel]').forEach(b => b.onclick = async () => {
    const l = FAVS[b.dataset.fdel]; if (!confirm('¿Borrar el favorito "' + l.name + '"?')) return;
    try { await api('/api/locations?name=' + encodeURIComponent(l.name), { method: 'DELETE' }); renderFavs(); } catch (e) { toast(e.message, true); }
  });
}
async function saveFav(x, y, z, dim, suggested) {
  const name = prompt(`Nombre para este lugar (${x} ${y} ${z}):`, suggested || ''); if (!name || !name.trim()) return;
  try { await api('/api/locations', { method: 'POST', body: { name: name.trim(), x, y, z, dim } }); toast('⭐ Guardado: ' + name.trim()); renderFavs(); } catch (e) { toast(e.message, true); }
}
async function favFromPlayer(p) {
  try { const pos = await api('/api/player-pos?name=' + encodeURIComponent(p)); await saveFav(pos.x, pos.y, pos.z, pos.dim, p === myPlayer ? '' : 'Donde estaba ' + p); }
  catch (e) { toast(e.message, true); }
}
$('#favMe').onclick = async () => { const me = await needMe(); if (me) favFromPlayer(me); };
$('#favPlayer').onclick = () => choosePlayer('¿La posición de quién?', p => favFromPlayer(p));
$('#favCoords').onclick = () => {
  const r = prompt('Escribe X Y Z (ej: 120 64 -300). Para Nether o End añade "nether" o "end" al final:'); if (!r) return;
  const m = r.trim().replace(/,/g, ' ').match(/^(-?\d+)\s+(-?\d+)\s+(-?\d+)(?:\s+(nether|end))?$/i);
  if (!m) return toast('Escribe 3 números: X Y Z', true);
  saveFav(m[1], m[2], m[3], m[4] ? (/nether/i.test(m[4]) ? 'minecraft:the_nether' : 'minecraft:the_end') : 'minecraft:overworld');
};
function choosePlayer(title, cb, withAll) {
  const pl = status.players || [];
  if (!pl.length) return toast('No hay jugadores conectados', true);
  openSheet(`<div class="sheet-head"><span style="font-size:28px">👤</span><b>${esc(title)}</b><button class="btn small" data-x>✕</button></div>
    ${withAll && pl.length > 1 ? '<div class="pcard slot" data-cp="@a"><span style="font-size:30px">👥</span><div class="n">Todos los jugadores</div></div>' : ''}
    ${pl.map(p => `<div class="pcard slot" data-cp="${esc(p)}">${head(p)}<div class="n">${esc(p)}${p === myPlayer ? '<small>Tú</small>' : ''}</div></div>`).join('')}`);
  $('#sheetBody [data-x]').onclick = closeSheet;
  $$('#sheetBody [data-cp]').forEach(c => c.onclick = () => { closeSheet(); cb(c.dataset.cp); });
}
function favTeleport(l) {
  choosePlayer(`¿A quién llevar a "${l.name}"?`, p => send(`execute in ${l.dim} run tp ${p} ${l.x} ${l.y} ${l.z}`, `${p === '@a' ? 'Todos' : p} → ${l.name}`), true);
}

// ---------- PUNTOS DE REAPARICIÓN ----------
async function setSpawn(kind, target, where, okMsg) {
  try { await api('/api/spawn', { method: 'POST', body: { kind, target, where } }); toast(okMsg); return true; }
  catch (e) { toast(e.message, true); return false; }
}
// kind: 'world' | 'player' | null (preguntar); presetTarget: jugador o '@a'; presetFav: favorito
function spawnSheet(kind, presetTarget, presetFav) {
  let k = kind || 'player', target = presetTarget || null, where = presetFav ? { type: 'coords', x: presetFav.x, y: presetFav.y, z: presetFav.z, dim: presetFav.dim, label: presetFav.name } : null;
  const pl = status.players || [];
  const draw = () => {
    const whereOpts = [...pl.map(p => ({ id: 'p:' + p, l: p === myPlayer ? '🙋 Donde estoy yo' : '👤 Donde está ' + p, v: { type: 'player', player: p, label: p === myPlayer ? 'tu posición' : 'la posición de ' + p } })),
      ...FAVS.map((f, i) => ({ id: 'f:' + i, l: '⭐ ' + f.name, v: { type: 'coords', x: f.x, y: f.y, z: f.z, dim: f.dim, label: f.name } })),
      { id: 'c', l: '✏ Coordenadas…', v: null }];
    const curW = where ? (where.type === 'player' ? 'p:' + where.player : (FAVS.findIndex(f => f.name === where.label) >= 0 ? 'f:' + FAVS.findIndex(f => f.name === where.label) : 'c')) : '';
    openSheet(`<div class="sheet-head"><span style="font-size:28px">🛏</span><b>Punto de reaparición</b><button class="btn small" data-x>✕</button></div>
      <div class="chips"><button class="chip${k === 'world' ? ' on' : ''}" data-k="world">🌍 Spawn del mundo</button><button class="chip${k === 'player' ? ' on' : ''}" data-k="player">🛏 Reaparición de jugadores</button></div>
      <p style="margin:4px 0 8px;color:#333;font-size:14px">${k === 'world' ? 'Donde aparecen los jugadores nuevos y quienes no tienen cama.' : 'Donde reaparece el jugador al morir (como si durmiera en una cama ahí).'}</p>
      ${k === 'player' ? `<div class="sec">¿Para quién?</div><div class="chips">${pl.length > 1 ? `<button class="chip${target === '@a' ? ' on' : ''}" data-t="@a">👥 Todos</button>` : ''}${pl.map(p => `<button class="chip${target === p ? ' on' : ''}" data-t="${esc(p)}">${esc(p === myPlayer ? 'Yo (' + p + ')' : p)}</button>`).join('')}</div>` : ''}
      <div class="sec">¿Dónde?</div>
      <div class="chips" style="flex-wrap:wrap">${whereOpts.map(o => `<button class="chip${o.id === curW ? ' on' : ''}" data-w="${esc(o.id)}">${esc(o.l)}</button>`).join('')}</div>
      ${where && where.type === 'coords' ? `<p style="margin:6px 0;color:#222">📍 ${where.x} ${where.y} ${where.z}${where.dim && where.dim !== 'minecraft:overworld' ? ' · ' + esc(where.dim.replace('minecraft:', '')) : ''}</p>` : ''}
      <button class="btn green" id="spGo" style="width:100%;padding:12px;font-size:17px;margin-top:8px" ${!where || (k === 'player' && !target) ? 'disabled' : ''}>🛏 Guardar punto de reaparición</button>`);
    $('#sheetBody [data-x]').onclick = closeSheet;
    $$('#sheetBody [data-k]').forEach(b => b.onclick = () => { k = b.dataset.k; draw(); });
    $$('#sheetBody [data-t]').forEach(b => b.onclick = () => { target = b.dataset.t; draw(); });
    $$('#sheetBody [data-w]').forEach(b => b.onclick = () => {
      const o = whereOpts.find(x => x.id === b.dataset.w);
      if (o.v) { where = o.v; return draw(); }
      const r = prompt('Escribe X Y Z (ej: 120 64 -300). Para Nether o End añade "nether" o "end":'); if (!r) return;
      const m = r.trim().replace(/,/g, ' ').match(/^(-?\d+)\s+(-?\d+)\s+(-?\d+)(?:\s+(nether|end))?$/i);
      if (!m) return toast('Escribe 3 números: X Y Z', true);
      where = { type: 'coords', x: m[1], y: m[2], z: m[3], dim: m[4] ? (/nether/i.test(m[4]) ? 'minecraft:the_nether' : 'minecraft:the_end') : 'minecraft:overworld', label: `${m[1]} ${m[2]} ${m[3]}` };
      draw();
    });
    $('#spGo').onclick = async () => {
      const who = target === '@a' ? 'todos' : target === myPlayer ? 'ti' : target;
      const msg = k === 'world' ? `🌍 Spawn del mundo fijado en ${where.label}` : `🛏 Reaparición de ${who} fijada en ${where.label}`;
      if (await setSpawn(k, target, where, msg)) closeSheet();
    };
  };
  draw();
}
$('#spWorld').onclick = () => spawnSheet('world');
$('#spPlayer').onclick = () => spawnSheet('player');

// ---------- mundo, consola, más ----------
$$('[data-c]').forEach(b => b.onclick = () => send(b.dataset.c, b.textContent.trim()));
$('#tpAllHere').onclick = async () => { const me = await needMe(); if (me) send(`tp @a ${me}`, 'Todos traídos hacia ti'); };
$('#sayBtn').onclick = () => { const t = $('#sayText').value.trim(); if (t) { send(`say ${t}`, 'Anuncio enviado'); $('#sayText').value = ''; } };
$('#cmdForm').onsubmit = e => { e.preventDefault(); const c = $('#cmdInput').value.trim().replace(/^\//, ''); if (c) { send(c); $('#cmdInput').value = ''; } };
$$('.nav button').forEach(b => b.onclick = () => {
  $$('.nav button').forEach(x => x.classList.toggle('on', x === b));
  $$('.tab').forEach(t => t.classList.toggle('on', t.id === 't-' + b.dataset.t));
  if (b.dataset.t === 'console') { const c = $('#console'); c.scrollTop = c.scrollHeight; }
  if (b.dataset.t === 'chat') { if (openKey) openConv(openKey); else renderChatList(); }
  if (b.dataset.t === 'world') renderFavs();
  window.scrollTo(0, 0);
});
async function startSrv() { try { const r = await api('/api/start', { method: 'POST' }); toast(r.info || 'Iniciando servidor…'); } catch (e) { toast(e.message, true); } }
$('#mStart').onclick = startSrv;
$('#mStop').onclick = () => confirm('¿Detener el servidor?') && api('/api/stop', { method: 'POST' }).then(() => toast('Deteniendo…')).catch(e => toast(e.message, true));
$('#mRestart').onclick = () => confirm('¿Reiniciar el servidor?') && api('/api/restart', { method: 'POST' }).then(() => toast('Reiniciando…')).catch(e => toast(e.message, true));
$('#mBackup').onclick = () => api('/api/backups', { method: 'POST', body: { kind: 'world' } }).then(() => toast('Creando respaldo…')).catch(e => toast(e.message, true));
$('#meSave').onclick = () => { myPlayer = $('#meName').value.trim(); api('/api/settings', { method: 'PUT', body: { myPlayer } }).then(() => { toast('Guardado'); render(true); }).catch(e => toast(e.message, true)); };

// ---------- instalar como app ----------
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#installBtn').classList.remove('hidden'); });
$('#installBtn').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#installBtn').classList.add('hidden'); };
$('#installTip').innerHTML = /iphone|ipad/i.test(navigator.userAgent)
  ? 'En iPhone: botón <b>Compartir</b> → <b>Añadir a pantalla de inicio</b>.'
  : 'En Android (Chrome): menú <b>⋮</b> → <b>Añadir a pantalla de inicio</b> o <b>Instalar app</b>. Aparecerá el icono de MinePanel como una app más.';
// Dentro de la app Android (APK)
if (window.MinePanelApp) {
  $('#appOnly').classList.remove('hidden'); $('#webOnly').classList.add('hidden');
  try { $('#appServer').textContent = 'Conectado a ' + window.MinePanelApp.server(); } catch {}
  $('#changeSrv').onclick = () => window.MinePanelApp.changeServer();
} else {
  fetch('/app.apk', { method: 'HEAD' }).then(r => { if (!r.ok) $('#apkLink').classList.add('hidden'); }).catch(() => $('#apkLink').classList.add('hidden'));
}
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});

boot();
