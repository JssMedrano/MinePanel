// MinePanel - frontend
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let status = {};
let ws;
let DATA = { serverCommands: {}, players: [], known: [], items: [], blocks: [], entities: [], effects: [], enchantments: [], biomes: [], particles: [], mods: [] };

// ---------- utilidades ----------
async function api(url, opts = {}) {
  const o = { method: opts.method || 'GET', headers: {} };
  if (opts.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
  const r = await fetch(url, o);
  if (r.status === 401 && !url.includes('login')) { showLogin(); throw new Error('No autorizado'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.ok === false) throw new Error(data.error || 'Error');
  return data;
}
function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(t._t); t._t = setTimeout(() => t.className = 'toast' + (bad ? ' bad' : ''), 3000);
}
const tryApi = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message, true); } };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSize = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : b < 1073741824 ? (b / 1048576).toFixed(1) + ' MB' : (b / 1073741824).toFixed(2) + ' GB';
const fmtTime = ms => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return h ? `${h} h ${m} min` : `${m} min ${s % 60} s`; };
const joinPath = (a, b) => a ? a + '/' + b : b;
const headImg = (n, size = 32) => `<img src="https://mc-heads.net/avatar/${encodeURIComponent(n)}/${size}" alt="" loading="lazy" onerror="this.onerror=null;this.src=DEFAULT_HEAD">`;
const DEFAULT_HEAD = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8' shape-rendering='crispEdges'><rect width='8' height='8' fill='%23777'/><rect y='0' width='8' height='2' fill='%23444'/><rect x='1' y='4' width='2' height='1' fill='%23fff'/><rect x='5' y='4' width='2' height='1' fill='%23fff'/><rect x='2' y='4' width='1' height='1' fill='%23224'/><rect x='5' y='4' width='1' height='1' fill='%23224'/><rect x='3' y='6' width='2' height='1' fill='%23533'/></svg>`.replace(/%23/g, '#'));
const SPLASHES = ['¡Ahora con autocompletado!', '¡Sin colas de espera!', '¡Hecho en casa!', '¡100% tuyo!', '¡Con mods!', '¡Creeper, oh no!', '¡Pixelado!'];

// ---------- login ----------
function showLogin() { $('#splash').textContent = SPLASHES[Math.random() * SPLASHES.length | 0]; $('#login').classList.remove('hidden'); $('#app').classList.add('hidden'); }
$('#loginForm').onsubmit = async e => {
  e.preventDefault();
  try { await api('/api/login', { method: 'POST', body: { password: $('#loginPass').value } }); boot(); }
  catch (err) { $('#loginErr').textContent = err.message; }
};
$('#logout').onclick = async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); location.reload(); };

async function boot() {
  try { status = await api('/api/status'); } catch { return showLogin(); }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  renderStatus(); connectWS(); route(); loadComplete();
  api('/api/task').then(t => t && t.state === 'running' && renderTask(t)).catch(() => {});
  api('/api/settings').then(s => { myPlayer = s.myPlayer || ''; renderStatus.k = null; $('#srvHeads').dataset.k = ''; renderStatus(); }).catch(() => {});
  refreshModAlert();
}

// ---------- websocket ----------
function connectWS() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.type === 'history') { $('#console').innerHTML = ''; $('#miniConsole').innerHTML = ''; m.lines.forEach(addLine); }
    if (m.type === 'log') addLine(m.line);
    if (m.type === 'status') {
      const before = (status.players || []).join(',');
      const revBefore = status.dataRev, pvBefore = status.panelVersion;
      status = m.status; renderStatus();
      if (pvBefore && status.panelVersion && pvBefore !== status.panelVersion) return location.reload();
      if (revBefore && status.dataRev && revBefore !== status.dataRev) { loadComplete(); refreshModAlert(); const pg = location.hash.slice(1); if (pg === 'mods') loadMods(); if (pg === 'versions') loadVersions(); if (pg === 'bedrock') loadBedrock(); }
      if (before !== status.players.join(',')) onPlayersChanged();
    }
    if (m.type === 'players-changed') onPlayersChanged();
    if (m.type === 'complete-changed') loadComplete();
    if (m.type === 'task') renderTask(m.task);
    if (m.type === 'mods-changed') { refreshModAlert(); loadComplete(); const pg = location.hash.slice(1); if (pg === 'mods') (modDir === 'browse' ? mrMarkInstalled() : loadMods()); if (pg === 'bedrock') loadBedrock(); }
    if (m.type === 'mods-warning') { toast(`⚠ ${m.count} mod(s) no son compatibles. Revisa la pestaña Mods.`, true); refreshModAlert(); }
    if (m.type === 'status-refresh') api('/api/status').then(st => { status = st; renderStatus(); }).catch(() => {});
  };
  ws.onclose = e => { if (e.code !== 4001) setTimeout(connectWS, 2000); };
}
function onPlayersChanged() {
  DATA.players = status.players || [];
  if (location.hash === '#players') loadPlayers();
  clearTimeout(onPlayersChanged._t); onPlayersChanged._t = setTimeout(loadComplete, 800);
}

// ---------- colores de consola (códigos § de Minecraft) ----------
const MC_COLORS = { 0: '#000', 1: '#00a', 2: '#0a0', 3: '#0aa', 4: '#a00', 5: '#a0a', 6: '#fa0', 7: '#aaa', 8: '#555', 9: '#55f', a: '#5f5', b: '#5ff', c: '#f55', d: '#f5f', e: '#ff5', f: '#fff' };
function mcFormat(line) {
  if (!line.includes('§')) return esc(line);
  let out = '', open = 0;
  const parts = line.split(/§([0-9a-fk-or])/i);
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) { out += esc(parts[i]); continue; }
    const c = parts[i].toLowerCase();
    if (MC_COLORS[c]) { out += '</span>'.repeat(open); open = 1; out += `<span style="color:${MC_COLORS[c]}">`; }
    else if (c === 'l') { out += '<span style="font-weight:bold">'; open++; }
    else if (c === 'o') { out += '<span style="font-style:italic">'; open++; }
    else if (c === 'n') { out += '<span style="text-decoration:underline">'; open++; }
    else if (c === 'r') { out += '</span>'.repeat(open); open = 0; }
  }
  return out + '</span>'.repeat(open);
}
function lineClass(l) {
  if (l.startsWith('[MinePanel]')) return 'panel';
  if (l.startsWith('> ')) return 'me';
  if (/ERROR|Exception|FATAL/.test(l)) return 'error';
  if (/WARN/.test(l)) return 'warn';
  if (/joined the game|left the game/.test(l)) return 'join';
  return '';
}
function addLine(line) {
  for (const el of [$('#console'), $('#miniConsole')]) {
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    const d = document.createElement('div'); d.className = lineClass(line); d.innerHTML = mcFormat(line);
    el.appendChild(d);
    const max = el.id === 'miniConsole' ? 80 : 1500;
    while (el.childNodes.length > max) el.removeChild(el.firstChild);
    if (atBottom) el.scrollTop = el.scrollHeight;
  }
}

// ---------- estado ----------
const LABELS = { offline: 'Desconectado', starting: 'Iniciando…', online: 'En línea', stopping: 'Deteniendo…' };
function renderStatus() {
  const s = status.state || 'offline';
  $('#restartAlert').classList.toggle('hidden', status.panelVersion >= 16);
  if (s === 'offline' && status.panelVersion >= 5 && Date.now() - (renderStatus.lastOrphan || 0) > 8000) {
    renderStatus.lastOrphan = Date.now();
    api('/api/orphan').then(o => $('#orphanAlert').classList.toggle('hidden', !o.orphan)).catch(() => {});
  } else if (s !== 'offline') $('#orphanAlert').classList.add('hidden');
  const lbl = $('#statusLabel'); lbl.textContent = LABELS[s]; lbl.className = 'status-label ' + s;
  $('#addr').textContent = status.address || '';
  $('#motd').innerHTML = mcFormat(status.motd || '');
  $('#statusSub').textContent = !status.serverDirExists ? '⚠ No encuentro la carpeta del servidor. Configúrala en "Ajustes del panel".'
    : s === 'starting' ? 'Generando el mundo… puede tardar un poco'
    : s === 'online' ? `Conéctate con: ${status.address}` : '';
  $('#eulaBox').classList.toggle('hidden', !status.needsEula);
  const on = s !== 'offline';
  $('#startBtn').classList.toggle('hidden', on);
  $('#stopBtn').classList.toggle('hidden', !on);
  $('#stopBtn').disabled = s === 'stopping';
  $('#restartBtn').classList.toggle('hidden', s !== 'online');
  $('#killBtn').classList.toggle('hidden', !(s === 'stopping' || s === 'starting'));
  const pl = status.players || [];
  $('#tSoft').textContent = status.software || '-';
  $('#tPlayers').textContent = `${pl.length}/${status.maxPlayers || 20}`;
  $('#navPlayers').textContent = pl.length;
  $('#tRam').textContent = status.ram ? `${status.ram.min} – ${status.ram.max}` : '-';
  $('#tUptime').textContent = status.uptime ? fmtTime(status.uptime) : '-';
  if (status.sysMem) {
    const used = status.sysMem.total - status.sysMem.free;
    $('#memBar').style.width = (used / status.sysMem.total * 100).toFixed(1) + '%';
    $('#memTxt').textContent = `${fmtSize(used)} de ${fmtSize(status.sysMem.total)}`;
  }
  const heads = $('#srvHeads'), key = pl.join(',');
  if (heads.dataset.k !== key) {
    heads.dataset.k = key;
    heads.innerHTML = pl.length ? pl.map(n => `<div class="head" data-p="${esc(n)}">${headImg(n, 40)}${esc(n)}${n !== myPlayer ? `<span class="hq"><button class="iconbtn" data-give="${esc(n)}" title="Dar ítem a ${esc(n)}">🎁</button><button class="iconbtn" data-go="${esc(n)}" title="Ir hacia ${esc(n)}">⇢</button><button class="iconbtn" data-bring="${esc(n)}" title="Traer a ${esc(n)}">⇠</button></span>` : ''}</div>`).join('')
      : `<span style="color:#333;padding:6px">${s === 'online' ? 'No hay nadie conectado' : 'El servidor está apagado'}</span>`;
    $$('#srvHeads .head').forEach(h => h.onclick = e => { if (e.target.closest('button')) return; playerMenu(h.dataset.p, e); });
    $$('#srvHeads [data-go]').forEach(b => b.onclick = () => tpTo(b.dataset.go));
    $$('#srvHeads [data-give]').forEach(b => b.onclick = e => { e.stopPropagation(); giveDesk(b.dataset.give); });
    $$('#srvHeads [data-bring]').forEach(b => b.onclick = () => tpHere(b.dataset.bring));
  }
  $('#lanBox').innerHTML = `<b>Cómo conectarse:</b> en tu red usa ${(status.lan || []).map(esc).join(' o ') || 'localhost'} · desde este PC <code>localhost</code>. ` +
    `Para amigos fuera de casa abre el puerto en tu router o usa Tailscale/Radmin/playit.gg y pon esa dirección en Ajustes.`;
}
$('#addr').onclick = () => { navigator.clipboard?.writeText(status.address); toast('Dirección copiada'); };
$('#startBtn').onclick = async () => { await tryApi(() => api('/api/start', { method: 'POST' })); renderStatus.lastOrphan = 0; renderStatus(); };
$('#orphanKill').onclick = async () => {
  if (!confirm('¿Cerrar el servidor de Minecraft que quedó encendido fuera del panel?\n\nSe cierra a la fuerza: se pueden perder los últimos minutos de juego no guardados.')) return;
  if (await tryApi(() => api('/api/orphan/kill', { method: 'POST' }), 'Servidor huérfano cerrado. Ya puedes iniciar el servidor.')) { $('#orphanAlert').classList.add('hidden'); renderStatus.lastOrphan = 0; }
};
$('#stopBtn').onclick = () => tryApi(() => api('/api/stop', { method: 'POST' }));
$('#restartBtn').onclick = () => tryApi(() => api('/api/restart', { method: 'POST' }), 'Reiniciando…');
$('#killBtn').onclick = () => confirm('¿Forzar el cierre? Se pueden perder cambios no guardados.') && tryApi(() => api('/api/kill', { method: 'POST' }));
$('#eulaBtn').onclick = () => tryApi(() => api('/api/eula', { method: 'POST' }), 'EULA aceptado. Ya puedes iniciar.');

// ---------- router ----------
const loaders = { phone: loadPhone, bedrock: loadBedrock, versions: loadVersions, backups: loadBackups, options: loadOptions, players: loadPlayers, mods: loadMods, packs: loadPacks, files: loadFiles, settings: loadSettings };
function route() {
  const page = (location.hash || '#server').slice(1);
  $$('.page').forEach(p => p.classList.toggle('hidden', p.id !== 'page-' + page));
  $$('nav a').forEach(a => a.classList.toggle('active', a.dataset.page === page));
  if (loaders[page]) loaders[page]();
  if (page === 'console') { const c = $('#console'); c.scrollTop = c.scrollHeight; $('#cmdInput').focus(); updateComplete(); }
}
window.addEventListener('hashchange', route);

// =====================================================================
//  AUTOCOMPLETADO
// =====================================================================
const GAMERULES_INT = ['maxCommandChainLength', 'maxEntityCramming', 'playersSleepingPercentage', 'randomTickSpeed', 'spawnRadius', 'snowAccumulationHeight', 'spawnChunkRadius', 'commandModificationBlockLimit', 'maxCommandForkCount'];
const GAMERULES = ['announceAdvancements', 'blockExplosionDropDecay', 'commandBlockOutput', 'disableElytraMovementCheck', 'disableRaids', 'doDaylightCycle', 'doEntityDrops', 'doFireTick', 'doImmediateRespawn', 'doInsomnia', 'doLimitedCrafting', 'doMobLoot', 'doMobSpawning', 'doPatrolSpawning', 'doTileDrops', 'doTraderSpawning', 'doVinesSpread', 'doWardenSpawning', 'doWeatherCycle', 'drowningDamage', 'enderPearlsVanishOnDeath', 'fallDamage', 'fireDamage', 'forgiveDeadPlayers', 'freezeDamage', 'globalSoundEvents', 'keepInventory', 'lavaSourceConversion', 'logAdminCommands', 'mobExplosionDropDecay', 'mobGriefing', 'naturalRegeneration', 'projectilesCanBreakBlocks', 'reducedDebugInfo', 'sendCommandFeedback', 'showDeathMessages', 'spectatorsGenerateChunks', 'tntExplosionDropDecay', 'universalAnger', 'waterSourceConversion', ...GAMERULES_INT];

// Sintaxis: palabra = literal, (a|b) = opciones, <tipo> = argumento, [ ] = opcional
const SPECS = `
advancement (grant|revoke) <player> (everything|only|from|through|until)
attribute <target> <text> (get|base|modifier)
ban <known> [<text>]
ban-ip <player> [<text>]
banlist (players|ips)
clear [<player>] [<item>] [<int>]
damage <target> <int>
data (get|merge|modify|remove) (entity|block|storage)
datapack (enable|disable|list)
defaultgamemode (survival|creative|adventure|spectator)
deop <op>
difficulty (peaceful|easy|normal|hard)
effect give <target> <effect> [<int>] [<int>] [<bool>]
effect clear [<target>] [<effect>]
enchant <target> <enchantment> [<int>]
execute (as|at|positioned|in|if|unless|store|run|align|anchored|facing|rotated|on|summon)
experience (add|set) <player> <int> [(points|levels)]
experience query <player> (points|levels)
xp (add|set) <player> <int> [(points|levels)]
fill <x> <y> <z> <x> <y> <z> <block> [(replace|destroy|hollow|keep|outline)]
forceload (add|remove|query)
function <text>
gamemode (survival|creative|adventure|spectator) [<player>]
gamerule <gamerule> [<ruleval>]
give <player> <item> [<int>]
help [<command>]
item (replace|modify) (entity|block)
kick <player> [<text>]
kill [<target>]
list [uuids]
locate (structure|biome|poi)
locate biome <biome>
loot (give|insert|spawn|replace)
me <text>
msg <player> <text>
tell <player> <text>
w <player> <text>
op <known>
pardon <banned>
pardon-ip <text>
particle <particle> [<x>] [<y>] [<z>]
place (feature|jigsaw|structure|template)
playsound <text> (master|music|record|weather|block|hostile|neutral|player|ambient|voice) <player>
publish
recipe (give|take) <player> (*)
reload
ride <target> (mount|dismount)
say <text>
save-all [flush]
save-off
save-on
schedule (function|clear)
scoreboard (objectives|players)
seed
setblock <x> <y> <z> <block> [(replace|destroy|keep)]
setidletimeout <int>
setworldspawn [<x>] [<y>] [<z>]
spawnpoint [<player>] [<x>] [<y>] [<z>]
spectate [<target>] [<player>]
spreadplayers <x> <z> <int> <int> <bool> <target>
stop
stopsound <player>
summon <entity> [<x>] [<y>] [<z>]
tag <target> (add|remove|list)
team (add|remove|join|leave|list|modify|empty)
teleport <target> <target>
teleport <target> <x> <y> <z>
tp <target> <target>
tp <target> <x> <y> <z>
tellraw <player> <text>
tick (query|rate|freeze|unfreeze|step|sprint)
time set (day|night|noon|midnight|<int>)
time add <int>
time query (daytime|gametime|day)
title <player> (title|subtitle|actionbar) <text>
title <player> (clear|reset|times)
toggledownfall
trigger <text>
weather (clear|rain|thunder) [<int>]
whitelist (on|off|list|reload)
whitelist add <known>
whitelist remove <whitelisted>
worldborder (add|set) <int> [<int>]
worldborder (center|damage|get|warning)
`.trim().split('\n');

function parseUsage(str) {
  const toks = str.match(/\[[^\]]*\]|\([^)]*\)|<[^>]*>|\S+/g) || [];
  return toks.map(t => {
    let opt = false;
    if (t.startsWith('[') && t.endsWith(']')) { opt = true; t = t.slice(1, -1); }
    let alts;
    if (t.startsWith('(') && t.endsWith(')')) alts = t.slice(1, -1).split('|');
    else alts = [t];
    alts = alts.map(a => a.startsWith('<') ? { arg: normType(a.slice(1, -1)) } : { lit: a });
    return { alts, opt, label: (opt ? `[${t}]` : t) };
  });
}
function normType(t) {
  t = t.toLowerCase().replace(/s$/, '');
  if (/^(target|player|name|destination|victim|source|entitie|targets)$/.test(t)) return t === 'player' || t === 'name' ? 'player' : 'target';
  if (/^(pos|location|position|x|y|z|from|to|begin|end|center)$/.test(t)) return 'x';
  if (/^(count|amount|duration|second|amplifier|level|time|distance|size|value|number|int|max|damage)$/.test(t)) return 'int';
  if (t === 'rule') return 'gamerule';
  if (t === 'message' || t === 'reason' || t === 'text') return 'text';
  return t; // item, block, entity, effect, enchantment, biome, particle, gamemode, difficulty...
}
// Árbol de comandos: nombre -> [variantes de uso]
let CMDS = {};
function buildCommands() {
  CMDS = {};
  for (const line of SPECS) {
    const [name, ...rest] = line.split(' ');
    (CMDS[name] = CMDS[name] || { usages: [], src: 'vanilla' }).usages.push(parseUsage(rest.join(' ')));
  }
  for (const [name, usage] of Object.entries(DATA.serverCommands || {})) {
    const u = usage.trim();
    if (!CMDS[name]) CMDS[name] = { usages: [], src: 'servidor' };
    CMDS[name].help = u;
    const alias = u.match(/^->\s*(\S+)/);
    if (alias) { CMDS[name].alias = alias[1]; continue; }
    if (CMDS[name].src === 'servidor' && u) CMDS[name].usages.push(parseUsage(u));
  }
}
function getCmd(name) {
  let c = CMDS[name] || CMDS[name.replace(/^minecraft:/, '')];
  if (c && c.alias && CMDS[c.alias]) c = CMDS[c.alias];
  return c;
}
const uniq = a => [...new Set(a)];
function candidates(type, prev) {
  const sel = ['@a', '@p', '@r', '@s'];
  switch (type) {
    case 'player': return uniq([...DATA.players, ...sel, ...DATA.known]).map(v => ({ v, d: DATA.players.includes(v) ? 'en línea' : v[0] === '@' ? 'selector' : 'jugador' }));
    case 'target': return uniq([...DATA.players, ...sel, '@e', ...DATA.known]).map(v => ({ v, d: DATA.players.includes(v) ? 'en línea' : v[0] === '@' ? 'selector' : 'jugador' }));
    case 'known': return uniq([...DATA.known, ...DATA.players]).map(v => ({ v, d: 'jugador' }));
    case 'op': return (DATA.ops || DATA.known).map(v => ({ v, d: 'operador' }));
    case 'banned': return (DATA.banned || []).map(v => ({ v, d: 'baneado' }));
    case 'whitelisted': return (DATA.whitelist || DATA.known).map(v => ({ v, d: 'whitelist' }));
    case 'item': return DATA.items.map(v => ({ v, icon: true, d: v.includes(':') ? 'mod ' + v.split(':')[0] : 'ítem' }));
    case 'block': return DATA.blocks.map(v => ({ v, icon: true, d: v.includes(':') ? 'mod ' + v.split(':')[0] : 'bloque' }));
    case 'entity': return DATA.entities.map(v => ({ v, d: v.includes(':') ? 'mod ' + v.split(':')[0] : 'entidad' }));
    case 'effect': return DATA.effects.map(v => ({ v, d: 'efecto' }));
    case 'enchantment': return DATA.enchantments.map(v => ({ v, d: 'encantamiento' }));
    case 'biome': return DATA.biomes.map(v => ({ v, d: 'bioma' }));
    case 'particle': return DATA.particles.map(v => ({ v, d: 'partícula' }));
    case 'gamerule': return GAMERULES.map(v => ({ v, d: GAMERULES_INT.includes(v) ? 'número' : 'true/false' }));
    case 'ruleval': return GAMERULES_INT.includes(prev) ? [] : ['true', 'false'].map(v => ({ v, d: '' }));
    case 'bool': case 'value': return ['true', 'false'].map(v => ({ v, d: '' }));
    case 'x': case 'y': case 'z': return [{ v: '~', d: 'posición actual' }, { v: '~ ~ ~', d: 'aquí mismo' }];
    case 'gamemode': return ['survival', 'creative', 'adventure', 'spectator'].map(v => ({ v, d: '' }));
    case 'difficulty': return ['peaceful', 'easy', 'normal', 'hard'].map(v => ({ v, d: '' }));
    case 'command': return Object.keys(CMDS).map(v => ({ v, d: '' }));
    default: return [];
  }
}
function filterCands(list, cur) {
  cur = cur.toLowerCase();
  if (!cur) return list;
  const strip = v => v.toLowerCase().replace(/^minecraft:/, '');
  const starts = [], parts = [], contains = [];
  for (const c of list) {
    const v = c.v.toLowerCase(), s = strip(c.v);
    if (v === cur) continue;
    if (v.startsWith(cur) || s.startsWith(cur.replace(/^minecraft:/, ''))) starts.push(c);
    else if (s.split(/[:_]/).some(p => p.startsWith(cur))) parts.push(c);
    else if (s.includes(cur)) contains.push(c);
  }
  return [...starts, ...parts, ...contains];
}
// Devuelve {list, usage, pos} para el texto actual
function analyze(text) {
  const toks = text.replace(/^\//, '').split(' ');
  const cur = toks[toks.length - 1], prior = toks.slice(0, -1);
  if (!prior.length) {
    const list = filterCands(Object.entries(CMDS).map(([v, c]) => ({ v, d: c.alias ? '→ ' + c.alias : c.src })), cur);
    return { list, usage: null };
  }
  const cmd = getCmd(prior[0]);
  if (!cmd) return { list: [], usage: null, unknown: prior[0] };
  const args = prior.slice(1), pos = args.length;
  let list = [], usage = null;
  for (const u of cmd.usages) {
    let ok = true, greedy = false;
    for (let i = 0; i < args.length; i++) {
      const t = u[i];
      if (!t) { ok = false; break; }
      if (t.alts.some(a => a.arg === 'text')) { greedy = true; break; }
      const lits = t.alts.filter(a => a.lit), hasArg = t.alts.some(a => a.arg);
      if (!hasArg && !lits.some(a => a.lit === args[i] || a.lit === '*')) { ok = false; break; }
    }
    if (!ok) continue;
    if (!usage) usage = { u, pos: greedy ? -1 : pos };
    if (greedy || !u[pos]) continue;
    for (const a of u[pos].alts) list.push(...(a.lit ? [{ v: a.lit, d: '' }] : candidates(a.arg, args[pos - 1])));
  }
  if (!usage && cmd.help) usage = { raw: cmd.help };
  const seen = new Set();
  list = filterCands(list.filter(c => !seen.has(c.v) && seen.add(c.v)), cur);
  return { list, usage, cmdName: prior[0] };
}

let sugg = [], selIdx = -1, sugOpen = false;
const input = $('#cmdInput');
function updateComplete() {
  const text = input.value;
  const r = analyze(text);
  sugg = r.list.slice(0, 80);
  selIdx = sugg.length ? 0 : -1;
  sugOpen = !!(text.length && sugg.length);
  renderSuggest();
  // Ayuda de sintaxis
  const us = $('#usage');
  if (!text) us.innerHTML = '<span style="color:#888">Escribe un comando. Ej: give, tp, gamemode, time…</span>';
  else if (r.unknown) us.innerHTML = `<span class="err">Comando desconocido: ${esc(r.unknown)}</span>`;
  else if (r.usage && r.usage.u) {
    const parts = r.usage.u.map((t, i) => i === r.usage.pos ? `<span class="cur">${esc(t.label)}</span>` : esc(t.label));
    us.innerHTML = '/' + esc(r.cmdName) + ' ' + parts.join(' ');
  } else if (r.usage && r.usage.raw) us.innerHTML = '/' + esc(r.cmdName) + ' ' + esc(r.usage.raw);
  else us.textContent = '';
}
function renderSuggest() {
  const box = $('#suggest');
  box.classList.toggle('hidden', !sugOpen);
  // texto fantasma
  const cur = input.value.split(' ').pop();
  const best = sugg[selIdx];
  const ghost = best && best.v.toLowerCase().startsWith(cur.toLowerCase()) && cur.length ? best.v.slice(cur.length) : '';
  $('#ghost').innerHTML = `<span class="typed">${esc(input.value.replace(/^\//, ''))}</span>${esc(ghost)}`;
  if (!sugOpen) return;
  box.innerHTML = sugg.map((c, i) => `<div class="${i === selIdx ? 'sel' : ''}" data-i="${i}"><span>${c.icon ? `<img class="sico" src="/api/itemicon?id=${encodeURIComponent(c.v)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : ''}${esc(c.v)}</span><small>${esc(c.d || '')}</small></div>`).join('');
  const sel = box.querySelector('.sel'); if (sel) sel.scrollIntoView({ block: 'nearest' });
  box.querySelectorAll('div').forEach(d => d.onmousedown = e => { e.preventDefault(); accept(+d.dataset.i); });
}
function accept(i) {
  const c = sugg[i]; if (!c) return;
  const toks = input.value.split(' ');
  toks[toks.length - 1] = c.v;
  input.value = toks.join(' ') + ' ';
  input.focus(); updateComplete();
}
input.addEventListener('input', updateComplete);
input.addEventListener('blur', () => setTimeout(() => { sugOpen = false; renderSuggest(); }, 150));
input.addEventListener('focus', updateComplete);

// ---------- consola ----------
const cmdHistory = []; let hIdx = 0;
function sendCmd(c) { if (!c) return; if (status.state === 'offline') return toast('El servidor está apagado', true); ws.send(JSON.stringify({ type: 'command', command: c })); }
$('#cmdForm').onsubmit = e => {
  e.preventDefault();
  const c = input.value.trim().replace(/^\//, ''); if (!c) return;
  sendCmd(c); cmdHistory.push(c); hIdx = cmdHistory.length; input.value = ''; updateComplete();
};
input.onkeydown = e => {
  if (e.key === 'Tab') { e.preventDefault(); if (sugg.length) accept(selIdx < 0 ? 0 : selIdx); return; }
  if (e.key === 'Escape') { sugOpen = false; renderSuggest(); return; }
  if (sugOpen && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    selIdx = (selIdx + (e.key === 'ArrowDown' ? 1 : -1) + sugg.length) % sugg.length; renderSuggest(); return;
  }
  if (e.key === 'ArrowUp' && hIdx > 0) { e.preventDefault(); input.value = cmdHistory[--hIdx]; updateComplete(); }
  if (e.key === 'ArrowDown') { e.preventDefault(); hIdx = Math.min(cmdHistory.length, hIdx + 1); input.value = cmdHistory[hIdx] || ''; updateComplete(); }
};
$$('.quick button').forEach(b => b.onclick = () => sendCmd(b.dataset.cmd));

async function loadComplete() {
  const d = await api('/api/complete').catch(() => null); if (!d) return;
  const p = await api('/api/players').catch(() => null);
  DATA = { ...DATA, ...d };
  if (p) { DATA.ops = p.ops.map(x => x.name); DATA.banned = p.banned.map(x => x.name); DATA.whitelist = p.whitelist.map(x => x.name); }
  buildCommands();
  const modItems = d.items.filter(i => i.includes(':')).length;
  $('#dataInfo').textContent = `${Object.keys(CMDS).length} comandos · ${d.items.length} ítems${modItems ? ` (${modItems} de ${d.mods.length} mods)` : ''} · ${DATA.known.length} jugadores conocidos`;
  $('#knownPlayers').innerHTML = uniq([...DATA.players, ...DATA.known]).map(n => `<option value="${esc(n)}">`).join('');
  if (document.activeElement === input) updateComplete();
}

// ---------- jugadores ----------
let myPlayer = '';
async function needMe() {
  if (myPlayer) return myPlayer;
  const n = prompt('¿Cuál es tu nombre en Minecraft? (se guarda en Ajustes del panel)');
  if (!n || !n.trim()) return null;
  myPlayer = n.trim();
  await api('/api/settings', { method: 'PUT', body: { myPlayer } }).catch(() => {});
  return myPlayer;
}
async function tpCoordsDesk(name) {
  const locs = await api('/api/locations').catch(() => []);
  const r = prompt(`¿A dónde llevar a ${name}?\n\nEscribe X Y Z (ej: 100 70 -200)${locs.length ? '\no el nombre de un lugar guardado: ' + locs.map(l => l.name).join(', ') : ''}\nPara el Nether o el End añade "nether" o "end" al final (ej: 10 70 10 nether).`);
  if (!r || !r.trim()) return;
  const loc = locs.find(l => l.name.toLowerCase() === r.trim().toLowerCase());
  let x, y, z, dim = 'minecraft:overworld';
  if (loc) ({ x, y, z, dim } = loc);
  else {
    const m = r.trim().replace(/,/g, ' ').match(/^(~|~?-?\d+(?:\.\d+)?)\s+(~|~?-?\d+(?:\.\d+)?)\s+(~|~?-?\d+(?:\.\d+)?)(?:\s+(nether|end|overworld|normal))?$/i);
    if (!m) return toast('Escribe 3 números: X Y Z (o el nombre de un lugar guardado)', true);
    [x, y, z] = [m[1], m[2], m[3]];
    if (m[4]) dim = /nether/i.test(m[4]) ? 'minecraft:the_nether' : /end/i.test(m[4]) ? 'minecraft:the_end' : 'minecraft:overworld';
  }
  sendCmd(`execute in ${dim} run tp ${name} ${x} ${y} ${z}`);
  toast(`📍 ${name} → ${loc ? loc.name + ' ' : ''}${x} ${y} ${z}`);
}
async function repairDesk(n, scope) {
  if (status.state !== 'online') return toast('El servidor no está en línea', true);
  const r = await tryApi(() => api('/api/repair', { method: 'POST', body: { target: n, scope } }));
  if (r) toast(`🔧 ${scope === 'all' ? 'Todo reparado' : 'Objeto de la mano reparado'} (${n})${r.firstTime ? ' · primera vez: instalé el reparador' : ''}`);
}
function invincibleDesk(name) {
  const r = prompt(`¿Cuántos segundos invencible ${name}? (ej: 10, 30, 60, 300)`, '30');
  if (r === null) return;
  const secs = Math.round(Number(String(r).replace(',', '.')));
  if (!secs || secs < 1 || secs > 86400) return toast('Pon un número de segundos entre 1 y 86400', true);
  sendCmd(`effect give ${name} minecraft:fire_resistance ${secs} 0 true`);
  sendCmd(`effect give ${name} minecraft:water_breathing ${secs} 0 true`);
  sendCmd(`effect give ${name} minecraft:resistance ${secs} 4 true`);
  toast(`🛡 ${name} invencible durante ${secs} s`);
}
async function tpTo(name) { const me = await needMe(); if (!me) return; if (me === name) return toast('Ese eres tú 🙂'); sendCmd(`tp ${me} ${name}`); toast(`Teletransportándote hacia ${name}`); }
async function tpHere(name) { const me = await needMe(); if (!me) return; if (me === name) return toast('Ese eres tú 🙂'); sendCmd(`tp ${name} ${me}`); toast(`Trayendo a ${name} hacia ti`); }
// ---------- DAR ÍTEM (mismo menú que la app del celular) ----------
let GV_BLOCKS = new Set(), GV_MODNAMES = {}, gvLoaded = false, GV_NAMES = {};
const gvNorm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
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
  return GV_BLOCKS.has(id) ? 'build' : 'other';
}
async function gvPrepare() {
  if (!DATA.items.length) await loadComplete();
  GV_BLOCKS = new Set(DATA.blocks || []);
  if (!gvLoaded) {
    gvLoaded = true;
    const r = await api('/api/mods/check').catch(() => null);
    GV_MODNAMES = {}; ((r && r.mods) || []).forEach(m => (m.ids || []).forEach(id => { if (id) GV_MODNAMES[id] = m.name; }));
  }
  // nombres en español (del propio juego y de los mods); se vuelven a pedir por si cambiaron los mods
  const nm = await api('/api/itemnames').catch(() => null);
  if (nm && nm.names) GV_NAMES = nm.names;
}
let gvState = { chosen: null, qty: 1, cat: 'pop', groups: {}, tabs: [] };
async function giveDesk(target) {
  if (status.state !== 'online') return toast('El servidor no está en línea', true);
  await gvPrepare();
  const online = status.players || [];
  const who = $('#gvWho');
  who.innerHTML = online.map(n => `<option value="${esc(n)}">${esc(n)}${n === myPlayer ? ' (tú)' : ''}</option>`).join('') + (online.length > 1 ? '<option value="@a">👥 Todos los conectados</option>' : '');
  if (!online.length) who.innerHTML = '<option value="">Nadie conectado</option>';
  who.value = target && online.includes(target) ? target : (online.includes(myPlayer) ? myPlayer : online[0] || '');
  // agrupar todos los ítems por categoría, igual que el inventario creativo
  const groups = {};
  for (const id of DATA.items) { const c = categoryOf(id); if (c !== 'hidden') (groups[c] = groups[c] || []).push(id); }
  const modTabs = Object.keys(groups).filter(k => k.startsWith('mod:')).sort().map(k => { const ns = k.slice(4); return [k, '🧩', GV_MODNAMES[ns] || ns.replace(/_/g, ' ')]; });
  const tabs = [...CATS.filter(([k]) => k === 'pop' || (groups[k] && groups[k].length)), ...modTabs];
  gvState = { ...gvState, groups, tabs, cat: tabs.some(t => t[0] === gvState.cat) ? gvState.cat : 'pop' };
  $('#gvCats').innerHTML = tabs.map(([k, ic, l]) => `<button class="${k === gvState.cat ? 'on' : ''}" data-cat="${esc(k)}">${k.startsWith('mod:') ? `<img src="/api/modicon?ns=${encodeURIComponent(k.slice(4))}" alt="" onerror="this.replaceWith(document.createTextNode('🧩'))">` : ic} ${esc(l)}${k !== 'pop' ? ` <small>${groups[k].length}</small>` : ''}</button>`).join('');
  $$('#gvCats button').forEach(b => b.onclick = () => { gvState.cat = b.dataset.cat; $$('#gvCats button').forEach(x => x.classList.toggle('on', x === b)); gvRefresh(); });
  $('#giveModal').classList.remove('hidden');
  gvRefresh(); gvUpd();
  setTimeout(() => $('#gvQ').focus(), 50);
}
const gvLabel = id => GV_NAMES[id] || (id.includes(':') ? id.split(':')[1] : id).replace(/_/g, ' ');
function gvShow(arr) {
  const list = $('#gvList');
  list.innerHTML = arr.length ? arr.map(([id, label]) => `<button class="gv-slot${id === gvState.chosen ? ' sel' : ''}" data-id="${esc(id)}" title="${esc(id)}"><img src="/api/itemicon?id=${encodeURIComponent(id)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">${esc(label.replace(/^[^\p{L}\p{N}]+\s*/u, ''))}<small>${esc(id)}</small></button>`).join('') : '<div style="grid-column:1/-1;color:#222;text-shadow:none">No encontré ese ítem</div>';
  $$('#gvList .gv-slot').forEach(b => {
    b.onclick = () => { gvState.chosen = b.dataset.id; $$('#gvList .gv-slot').forEach(x => x.classList.toggle('sel', x === b)); gvUpd(); };
    b.ondblclick = () => { gvState.chosen = b.dataset.id; gvUpd(); gvGive(); };
  });
}
function gvRefresh() {
  const q = $('#gvQ').value.trim().toLowerCase().replace(/\s+/g, '_');
  const { cat, groups, tabs } = gvState;
  const t = tabs.find(x => x[0] === cat) || tabs[0];
  const qn = gvNorm($('#gvQ').value.trim());
  const hit = id => !q || id.toLowerCase().includes(q) || (GV_NAMES[id] && gvNorm(GV_NAMES[id]).includes(qn));
  const starts = id => id.replace(/^.*:/, '').startsWith(q) || (GV_NAMES[id] && gvNorm(GV_NAMES[id]).startsWith(qn)) ? 0 : 1;
  const POP = POPULAR.map(([id, l]) => [id, GV_NAMES[id] || l]);
  if (cat === 'pop' && !q) { $('#gvTitle').textContent = 'Populares'; return gvShow(POP); }
  const base = cat === 'pop' ? DATA.items : groups[cat] || [];
  $('#gvTitle').textContent = (q ? 'Resultados' : t[2]) + (cat !== 'pop' && q ? ' · ' + t[2] : '');
  const pop = cat === 'pop' ? POP.filter(([id, l]) => gvNorm(l).includes(qn) || id.includes(q)) : [];
  const rest = base.filter(id => hit(id) && !pop.some(p => p[0] === id))
    .sort((a, b) => q ? starts(a) - starts(b) : gvLabel(a).localeCompare(gvLabel(b), 'es'))
    .slice(0, 600).map(id => [id, gvLabel(id)]);
  gvShow([...pop, ...rest]);
  $('#gvList').scrollTop = 0;
}
function gvUpd() {
  const g = $('#gvGive'), who = $('#gvWho').value;
  g.disabled = !gvState.chosen || !who;
  g.textContent = !gvState.chosen ? 'Elige un ítem' : `🎁 Dar ${gvState.qty} × ${gvLabel(gvState.chosen)}${who ? ' a ' + (who === '@a' ? 'todos' : who) : ''}`;
}
function gvGive() {
  const who = $('#gvWho').value, id = gvState.chosen;
  if (!id || !who) return;
  if (status.state !== 'online') return toast('El servidor no está en línea', true);
  sendCmd(`give ${who} ${id.includes(':') ? id : 'minecraft:' + id} ${gvState.qty}`);
  toast(`🎁 ${gvState.qty} × ${gvLabel(id)} para ${who === '@a' ? 'todos' : who}`);
}
$('#gvQ').oninput = gvRefresh;
$('#plGive').onclick = () => giveDesk();
$('#gvWho').onchange = gvUpd;
$('#gvGive').onclick = gvGive;
$('#gvClose').onclick = () => $('#giveModal').classList.add('hidden');
$('#giveModal').onclick = e => { if (e.target.id === 'giveModal') $('#giveModal').classList.add('hidden'); };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#giveModal').classList.contains('hidden')) $('#giveModal').classList.add('hidden'); });
$$('#gvQty [data-q]').forEach(b => b.onclick = () => { gvState.qty = Number(b.dataset.q); $('#gvNum').value = gvState.qty; $$('#gvQty [data-q]').forEach(x => x.classList.toggle('green', x === b)); gvUpd(); });
$('#gvNum').oninput = () => { const n = Math.max(1, Math.min(6400, Math.round(Number($('#gvNum').value) || 1))); gvState.qty = n; $$('#gvQty [data-q]').forEach(x => x.classList.toggle('green', Number(x.dataset.q) === n)); gvUpd(); };
$('#gvQ').onkeydown = e => { if (e.key === 'Enter') { const first = $('#gvList .gv-slot'); if (first) { first.click(); gvGive(); } } };

// ---------- ORDENAR INVENTARIO / GUARDAR EN COFRES (igual que en la app) ----------
async function sortDesk(n) {
  if (status.state !== 'online') return toast('El servidor no está en línea', true);
  toast(`🧹 Ordenando el inventario de ${n}…`);
  const r = await tryApi(() => api('/api/inventory/sort', { method: 'POST', body: { name: n } }));
  if (r) toast(r.msg || `🧹 Inventario de ${n} ordenado: ${r.before} → ${r.stacks} montones (la barra rápida no se tocó)`);
}
async function stashDesk(n) {
  if (status.state !== 'online') return toast('El servidor no está en línea', true);
  const v = prompt(`📦 Guardar lo del inventario de ${n} en los cofres y barriles cercanos, ordenado por tipo.\nLa barra rápida, la armadura y la otra mano NO se tocan.\n\n¿A cuántos bloques buscar cofres? (4 a 10)`, '6');
  if (v === null) return;
  const radius = Math.max(3, Math.min(10, Math.round(Number(String(v).replace(',', '.')) || 6)));
  toast(`🔎 Buscando cofres a ${radius} bloques de ${n}…`);
  const r = await tryApi(() => api('/api/inventory/stash', { method: 'POST', body: { name: n, radius } }));
  if (r) toast(r.msg || `📦 Guardé ${r.moved} de ${r.total} montones en ${r.chests} cofre${r.chests === 1 ? '' : 's'}` + (r.left && r.left.length ? `. No cupieron: ${[...new Set(r.left)].join(', ')}` : ''), !!(r.left && r.left.length) && !r.moved);
}
const ACTIONS = [
  ['🎁 Dar ítem…', n => { giveDesk(n); return null; }],
  ['🧹 Ordenar inventario', n => { sortDesk(n); return null; }], ['📦 Guardar en cofres cercanos…', n => { stashDesk(n); return null; }],
  ['⇢ Ir hacia él/ella', n => { tpTo(n); return null; }], ['⇠ Traerlo hacia mí', n => { tpHere(n); return null; }],
  ['Dar OP', n => `op ${n}`], ['Quitar OP', n => `deop ${n}`],
  ['Modo creativo', n => `gamemode creative ${n}`], ['Modo supervivencia', n => `gamemode survival ${n}`], ['Modo espectador', n => `gamemode spectator ${n}`],
  ['🔧 Reparar objeto de la mano', n => { repairDesk(n, 'hand'); return null; }],
  ['🔧 Reparar todo (inventario y armadura)', n => { repairDesk(n, 'all'); return null; }],
  ['🛡 Invencible unos segundos…', n => { invincibleDesk(n); return null; }], ['✖ Quitar invencibilidad', n => { ['resistance', 'fire_resistance', 'water_breathing'].forEach(fx => sendCmd(`effect clear ${n} minecraft:${fx}`)); toast(`${n} ya no es invencible`); return null; }],
  ['Curar', n => `effect give ${n} instant_health 1 10`], ['📍 Llevar a coordenadas / lugar guardado…', n => { tpCoordsDesk(n); return null; }],
  ['Enviar mensaje…', n => { const m = prompt('Mensaje para ' + n + ':'); return m ? `tell ${n} ${m}` : null; }],
  ['Expulsar', n => `kick ${n}`], ['Banear', n => confirm('¿Banear a ' + n + '?') ? `ban ${n}` : null]
];
function playerMenu(name, ev) {
  const m = $('#pmenu');
  m.innerHTML = `<b>${esc(name)}</b>` + ACTIONS.map((a, i) => `<button data-i="${i}">${a[0]}</button>`).join('');
  m.classList.remove('hidden');
  m.style.left = Math.min(ev.clientX, innerWidth - 220) + 'px'; m.style.top = Math.min(ev.clientY, innerHeight - m.offsetHeight - 10) + 'px';
  m.querySelectorAll('button').forEach(b => b.onclick = () => { const c = ACTIONS[b.dataset.i][1](name); if (c) sendCmd(c); m.classList.add('hidden'); setTimeout(loadPlayers, 1200); });
  ev.stopPropagation();
}
document.addEventListener('click', e => { if (!e.target.closest('#pmenu')) $('#pmenu').classList.add('hidden'); });

const plItems = (arr, withMenu) => arr.length ? arr.map(n => `<li class="slot">${headImg(n, 28)}<span class="pn">${esc(n)}${n === myPlayer ? ' <small>(tú)</small>' : ''}</span>${withMenu ? `<span class="acts">${n !== myPlayer ? `<button class="iconbtn" data-go="${esc(n)}" title="Teletransportarte hacia ${esc(n)}">⇢ Ir</button><button class="iconbtn" data-bring="${esc(n)}" title="Traer a ${esc(n)} hacia ti">⇠ Traer</button>` : ''}<button class="iconbtn" data-give="${esc(n)}" title="Dar ítem a ${esc(n)}">🎁 Dar ítem</button><button class="iconbtn" data-sort="${esc(n)}" title="Ordenar el inventario (sin tocar la barra rápida)">🧹 Ordenar</button><button class="iconbtn" data-stash="${esc(n)}" title="Guardar en los cofres cercanos, ordenado por tipo">📦 Cofres</button><button class="iconbtn" data-inv="${esc(n)}" title="Invencible unos segundos">🛡</button><button class="iconbtn" data-m="${esc(n)}">Acciones ▾</button></span>` : ''}</li>`).join('') : '<li class="none">Nadie</li>';
let loadingPlayers = false;
async function loadPlayers() {
  if (loadingPlayers) return; loadingPlayers = true;
  const online = status.players || [];
  $('#plCount').textContent = online.length;
  $('#plOnline').innerHTML = plItems(online, true);
  $$('#plOnline [data-m]').forEach(b => b.onclick = e => playerMenu(b.dataset.m, e));
  $$('#plOnline [data-go]').forEach(b => b.onclick = () => tpTo(b.dataset.go));
  $$('#plOnline [data-inv]').forEach(b => b.onclick = () => invincibleDesk(b.dataset.inv));
  $$('#plOnline [data-give]').forEach(b => b.onclick = () => giveDesk(b.dataset.give));
  $$('#plOnline [data-sort]').forEach(b => b.onclick = () => sortDesk(b.dataset.sort));
  $$('#plOnline [data-stash]').forEach(b => b.onclick = () => stashDesk(b.dataset.stash));
  $$('#plOnline [data-bring]').forEach(b => b.onclick = () => tpHere(b.dataset.bring));
  const p = await api('/api/players').catch(() => null);
  loadingPlayers = false; if (!p) return;
  $('#plWhite').innerHTML = plItems(p.whitelist.map(x => x.name));
  $('#plOps').innerHTML = plItems(p.ops.map(x => x.name));
  $('#plBan').innerHTML = plItems(p.banned.map(x => x.name));
}
setInterval(() => { if (location.hash === '#players' && !document.hidden) loadPlayers(); }, 10000);
$('#playerForm').onsubmit = e => {
  e.preventDefault();
  const n = $('#playerName').value.trim(); if (!n) return;
  sendCmd(`${$('#playerAction').value} ${n}`);
  setTimeout(loadPlayers, 1200);
};

// ---------- opciones ----------
const OPTS = [
  ['motd', 'Mensaje del servidor', 'text'], ['max-players', 'Jugadores máximos', 'number'],
  ['gamemode', 'Modo de juego', ['survival', 'creative', 'adventure', 'spectator']],
  ['difficulty', 'Dificultad', ['peaceful', 'easy', 'normal', 'hard']],
  ['hardcore', 'Hardcore', 'bool'], ['pvp', 'PvP', 'bool'],
  ['online-mode', 'Solo cuentas premium', 'bool'], ['white-list', 'Whitelist', 'bool'], ['enforce-whitelist', 'Forzar whitelist', 'bool'],
  ['allow-flight', 'Permitir vuelo', 'bool'], ['spawn-monsters', 'Monstruos', 'bool'], ['spawn-animals', 'Animales', 'bool'],
  ['spawn-npcs', 'Aldeanos', 'bool'], ['allow-nether', 'Nether', 'bool'], ['enable-command-block', 'Bloques de comandos', 'bool'],
  ['force-gamemode', 'Forzar modo de juego', 'bool'], ['view-distance', 'Distancia de renderizado', 'number'],
  ['simulation-distance', 'Distancia de simulación', 'number'], ['spawn-protection', 'Protección del spawn', 'number'],
  ['level-name', 'Nombre del mundo', 'text'], ['level-seed', 'Semilla', 'text'],
  ['level-type', 'Tipo de mundo', ['minecraft:normal', 'minecraft:flat', 'minecraft:large_biomes', 'minecraft:amplified']],
  ['server-port', 'Puerto', 'number']
];
function optRow(k, label, type, val) {
  let inputHtml;
  if (type === 'bool') inputHtml = `<label class="switch"><input type="checkbox" ${val === 'true' ? 'checked' : ''}><span></span></label>`;
  else if (Array.isArray(type)) {
    const list = type.includes(val) || !val ? type : [val, ...type];
    inputHtml = `<select>${list.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  } else inputHtml = `<input type="${type}" value="${esc(val ?? '')}">`;
  return `<div class="opt slot" data-k="${esc(k)}"><div><div class="k">${esc(label)}</div><div class="d">${esc(k)}</div></div>${inputHtml}</div>`;
}
async function loadOptions() {
  const props = await tryApi(() => api('/api/properties')) || {};
  if (!Object.keys(props).length) {
    $('#optGrid').innerHTML = '<p class="muted">Aún no existe <code>server.properties</code>. Inicia el servidor una vez para que se genere.</p>';
    $('#optAll').innerHTML = ''; return;
  }
  const known = new Set(OPTS.map(o => o[0]));
  $('#optGrid').innerHTML = OPTS.map(([k, l, t]) => optRow(k, l, t, props[k])).join('');
  $('#optAll').innerHTML = Object.keys(props).filter(k => !known.has(k)).sort()
    .map(k => optRow(k, k, props[k] === 'true' || props[k] === 'false' ? 'bool' : 'text', props[k])).join('');
  $$('#page-options .opt input, #page-options .opt select').forEach(el => {
    el.onchange = async () => {
      const k = el.closest('.opt').dataset.k;
      const v = el.type === 'checkbox' ? String(el.checked) : el.value;
      await tryApi(() => api('/api/properties', { method: 'PUT', body: { [k]: v } }), `Guardado: ${k} = ${v}`);
    };
  });
}

// ---------- subidas ----------
function uploadFiles(files, query) {
  if (!files.length) return;
  const fd = new FormData(); [...files].forEach(f => fd.append('files', f));
  toast(`Subiendo ${files.length} archivo(s)…`);
  return fetch('/api/upload?' + new URLSearchParams(query), { method: 'POST', body: fd })
    .then(r => r.json()).then(r => { if (r.error) throw new Error(r.error); toast(`${r.count} archivo(s) subido(s)`); })
    .catch(e => toast(e.message, true));
}
function setupDrop(zone, inp, fn) {
  zone.ondragover = e => { e.preventDefault(); zone.classList.add('over'); };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = e => { e.preventDefault(); zone.classList.remove('over'); fn(e.dataTransfer.files); };
  inp.onchange = () => { fn(inp.files); inp.value = ''; };
}

// ---------- mods ----------
let modDir = 'mods';
$$('#modTabs button').forEach(b => b.onclick = () => { $$('#modTabs button').forEach(x => x.classList.remove('green')); b.classList.add('green'); modDir = b.dataset.dir; loadMods(); });
setupDrop($('#modDrop'), $('#modInput'), async f => { const names = [...f].map(x => x.name); await uploadFiles(f, { path: modDir }); await loadMods(); loadComplete(); afterModUpload(names); });
let modCheck = null;
// Etiqueta: ¿quién tiene que instalar el mod?
function sideBadge(client, server, local) {
  if (server === 'unsupported') return `<span class="side unk" title="Este mod no funciona en el servidor">✖ Solo cliente</span>`;
  if (client === 'unsupported' || (!client && local === 'server')) return `<span class="side srv" title="Tus amigos NO tienen que descargarlo">🖥 Solo servidor</span>`;
  if (client === 'optional') return `<span class="side opt" title="Funciona sin él; si tus amigos lo instalan tienen extras">◐ Opcional para jugadores</span>`;
  if (client === 'required') return `<span class="side all" title="Tus amigos también tienen que instalarlo para poder entrar">👥 Jugadores también</span>`;
  if (!client && local === 'both') return `<span class="side unk" title="El mod no lo indica claramente: mira su página para saber si tus amigos lo necesitan">❔ Revisar si los jugadores lo necesitan</span>`;
  if (!client && local === 'both-maybe') return `<span class="side all" title="Mod de Forge: normalmente los jugadores también lo necesitan">👥 Jugadores también (probable)</span>`;
  return '';
}
async function loadMods(suggest) {
  const browse = modDir === 'browse';
  $('#mrPanel').classList.toggle('hidden', !browse);
  $('#modInstalled').classList.toggle('hidden', browse);
  if (browse) { if (!$('#mrResults').children.length) mrSearch(); return; }
  const list = await tryApi(() => api('/api/files?path=' + encodeURIComponent(modDir))); if (!list) return;
  const items = list.filter(f => !f.dir && /\.(jar|zip)(\.disabled)?$/i.test(f.name));
  if (suggest) $('#modCheckBtn').disabled = true, $('#modCheckBtn').textContent = '⏳ Consultando Modrinth…';
  modCheck = await api('/api/mods/check' + (suggest ? '?suggest=1' : '')).catch(() => modCheck);
  $('#modCheckBtn').disabled = false; $('#modCheckBtn').textContent = '🔍 Revisar compatibilidad y buscar versiones correctas';
  const byFile = {}; (modCheck ? modCheck.mods : []).filter(m => m.folder === modDir).forEach(m => byFile[m.file] = m);
  const sides = await api('/api/mr/sides').catch(() => ({}));
  api('/api/folder-path?path=' + encodeURIComponent(modDir)).then(r => $('#modDirPath').textContent = r.path).catch(() => {});
  const srv = modCheck && modCheck.server;
  $('#modSrvInfo').textContent = srv ? `Tu servidor: ${srv.loader} · Minecraft ${srv.mc || 'desconocido (inicia el servidor una vez)'}` : '';
  const STAT = { ok: '✔ Compatible', bad: '✖ Incompatible', warn: '⚠ Revisar', unknown: '? Desconocido' };
  $('#modList').innerHTML = items.length ? items.map(f => {
    const off = f.name.endsWith('.disabled'), m = byFile[f.name];
    let extra = '';
    if (m && !off && m.problems && m.problems.length) extra += `<div class="mprob">${m.problems.map(p => `<div>${esc(p.text)}</div>`).join('')}</div>`;
    if (m && !off && m.suggestion) extra += `<div class="msug">✅ Versión compatible: <b>${esc(m.suggestion.title)} ${esc(m.suggestion.version)}</b>
      <button class="iconbtn" data-sug="${esc(f.name)}">Descargar y reemplazar</button>${m.page ? `<a class="iconbtn" href="${esc(m.page)}" target="_blank">Ver en Modrinth</a>` : ''}</div>`;
    else if (m && !off && m.status === 'bad' && suggest) extra += `<div class="msug">${m.noCompatible ? 'Este mod no tiene versión para tu Minecraft en Modrinth.' : 'No lo encontré en Modrinth.'}
      ${m.page ? `<a class="iconbtn" href="${esc(m.page)}" target="_blank">Ver en Modrinth</a>` : ''}
      <a class="iconbtn" target="_blank" href="https://www.curseforge.com/minecraft/search?search=${encodeURIComponent(m.name)}">Buscar en CurseForge</a></div>`;
    const mrIcon = sides[f.name] && sides[f.name].icon;
    return `<li class="mod"><span class="ico"><img class="micon${off ? ' off' : ''}" src="/api/modicon?folder=${encodeURIComponent(modDir)}&file=${encodeURIComponent(f.name)}" data-alt="${esc(mrIcon || '')}" alt="" loading="lazy" onerror="if(this.dataset.alt&&this.src!==this.dataset.alt){this.src=this.dataset.alt}else{this.replaceWith(document.createTextNode('${off ? '⏸' : '🧩'}'))}"></span><span class="name ${off ? 'off' : ''}">${esc(m && m.name && !off ? m.name : f.name.replace(/\.disabled$/, ''))}
        ${m && !off && m.name !== f.name.replace(/\.jar$/i, '') ? `<small style="color:#333;text-shadow:none;font:15px var(--mono)"> ${esc(f.name)}</small>` : ''}
        ${!off ? `<div class="badges">${m ? `<span class="mstat ${m.status}">${STAT[m.status]}</span>` : ''} ${sideBadge(sides[f.name] && sides[f.name].client, sides[f.name] && sides[f.name].server, m && m.env)}</div>` : ''}</span>
      <span class="size">${fmtSize(f.size)}</span>
      <button class="iconbtn" data-open="${esc(f.name)}" title="Ver en la carpeta">📂</button>
      <button class="iconbtn" data-t="${esc(f.name)}">${off ? 'Activar' : 'Desactivar'}</button>
      <button class="iconbtn del" data-d="${esc(f.name)}">Eliminar</button>${extra}</li>`;
  }).join('') : `<li class="empty">No hay nada en /${modDir}</li>`;
  const miss = modCheck ? modCheck.missing : [];
  $('#modMissing').innerHTML = miss.length ? `<div class="missing"><b>Faltan mods que otros necesitan:</b>${miss.map((d, i) => `<div class="row">
      <code>${esc(d.id)}</code> lo necesita ${esc(d.requiredBy.join(', '))}
      ${d.suggestion ? `<button class="btn small green" data-dep="${i}">Instalar ${esc(d.suggestion.title)} ${esc(d.suggestion.version)}</button>` : suggest ? `<a class="iconbtn" target="_blank" href="${d.page || 'https://modrinth.com/mods?q=' + encodeURIComponent(d.id)}">Buscar</a>` : ''}
    </div>`).join('')}${!suggest ? '<div class="row">Pulsa "Revisar compatibilidad" para buscarlos.</div>' : ''}</div>` : '';
  const need = items.filter(f => !f.name.endsWith('.disabled')).map(f => ({ f, sd: sides[f.name], m: byFile[f.name] }))
    .filter(x => (x.sd && x.sd.client === 'required') || (!x.sd && x.m && x.m.env === 'both-maybe'))
    .filter((x, i, a) => a.findIndex(y => (y.sd ? y.sd.title : y.m.name) === (x.sd ? x.sd.title : x.m.name)) === i);
  const opt = items.filter(f => !f.name.endsWith('.disabled') && sides[f.name] && sides[f.name].client === 'optional');
  $('#modFriends').innerHTML = modDir !== 'plugins' && (need.length || opt.length) ? `<div class="friends">👥 <b>Tus amigos tienen que instalar en su juego:</b> ${need.length ? need.map(x => x.sd ? `<a href="${esc(x.sd.page)}" target="_blank">${esc(x.sd.title)}</a>` : esc(x.m.name) + ' (probable)').join(', ') : 'nada obligatorio'}
    ${need.length ? `<br><span style="font-size:14px">Deben usar Fabric/Forge de la misma versión (${esc(srv ? srv.mc || '' : '')}) y las mismas versiones de estos mods.</span>` : ''}
    ${opt.length ? `<br>◐ Opcionales: ${opt.map(f => `<a href="${esc(sides[f.name].page)}" target="_blank">${esc(sides[f.name].title)}</a>`).join(', ')}` : ''}</div>`
    : modDir === 'plugins' && items.length ? '<div class="friends">🖥 Los plugins son <b>solo del servidor</b>: tus amigos no tienen que descargar nada.</div>' : '';
  if (modCheck && modCheck.suggestError) toast(modCheck.suggestError, true);
  $$('#modList [data-t]').forEach(b => b.onclick = async () => {
    const n = b.dataset.t, to = n.endsWith('.disabled') ? n.replace(/\.disabled$/, '') : n + '.disabled';
    await tryApi(() => api('/api/rename', { method: 'POST', body: { from: joinPath(modDir, n), to: joinPath(modDir, to) } })); loadMods(); refreshModAlert();
  });
  $$('#modList [data-d]').forEach(b => b.onclick = async () => {
    if (!confirm('¿Eliminar ' + b.dataset.d + '?')) return;
    await tryApi(() => api('/api/file?path=' + encodeURIComponent(joinPath(modDir, b.dataset.d)), { method: 'DELETE' }), 'Eliminado'); loadMods(); refreshModAlert();
  });
  $$('#modList [data-open]').forEach(b => b.onclick = () => openFolder(joinPath(modDir, b.dataset.open)));
  $$('#modList [data-sug]').forEach(b => b.onclick = () => {
    const m = byFile[b.dataset.sug];
    tryApi(() => api('/api/mods/install-suggested', { method: 'POST', body: { url: m.suggestion.url, filename: m.suggestion.filename, replace: m.file, folder: modDir } }));
  });
  $$('#modMissing [data-dep]').forEach(b => b.onclick = () => {
    const d = miss[b.dataset.dep];
    tryApi(() => api('/api/mods/install-suggested', { method: 'POST', body: { url: d.suggestion.url, filename: d.suggestion.filename, folder: modDir } }));
  });
}
$('#modCheckBtn').onclick = () => loadMods(true);
async function refreshModAlert() {
  const r = await api('/api/mods/check').catch(() => null); if (!r) return;
  const bad = r.mods.filter(m => m.status === 'bad');
  $('#navModsBad').classList.toggle('hidden', !bad.length);
  $('#navModsBad').textContent = bad.length;
  const a = $('#modAlert');
  a.classList.toggle('hidden', !bad.length);
  a.innerHTML = bad.length ? `⚠ <b>${bad.length} mod(s) no son compatibles</b> con tu servidor (${esc(r.server.loader)} ${esc(r.server.mc || '')}): ${bad.slice(0, 4).map(m => esc(m.name)).join(', ')}${bad.length > 4 ? '…' : ''}. <a href="#mods" onclick="setTimeout(()=>loadMods(true),50)">Ver y arreglar</a>` : '';
  return r;
}
async function afterModUpload(names) {
  const r = await refreshModAlert(); if (!r) return;
  const bad = r.mods.filter(m => names.includes(m.file) && m.status === 'bad');
  if (bad.length) { toast(`⚠ ${bad[0].name}: ${bad[0].problems[0].text}${bad.length > 1 ? ` (y ${bad.length - 1} más)` : ''}`, true); loadMods(true); }
  else if (names.length) toast('Mods subidos y compatibles ✔');
}

// ---------- texturas ----------
setupDrop($('#packDrop'), $('#packInput'), async f => { await uploadFiles(f, { target: 'packs' }); loadPacks(); });
async function loadPacks() {
  $('#panelPort').textContent = location.port || '80';
  const d = await tryApi(() => api('/api/packs')); if (!d) return;
  const active = d.active.replace(/\\:/g, ':');
  $('#packRequired').checked = d.required;
  $('#packActive').innerHTML = active
    ? `<b>Textura activa:</b> <code>${esc(decodeURIComponent(active.split('/').pop()))}</code> <button class="btn small" id="packOff">Quitar</button>`
    : '<span class="muted">El servidor no tiene textura configurada.</span>';
  $('#packOff') && ($('#packOff').onclick = async () => { await tryApi(() => api('/api/packs/deactivate', { method: 'POST' }), 'Textura quitada. Reinicia el servidor.'); loadPacks(); });
  $('#packList').innerHTML = d.packs.length ? d.packs.map(p => `<li><span class="ico">🎨</span><span class="name">${esc(p.name)}</span><span class="size">${fmtSize(p.size)}</span>
    <button class="iconbtn" data-a="${esc(p.name)}">Usar en el servidor</button><button class="iconbtn del" data-d="${esc(p.name)}">Eliminar</button></li>`).join('')
    : '<li class="empty">No has subido ningún pack</li>';
  $$('#packList [data-a]').forEach(b => b.onclick = async () => {
    const r = await tryApi(() => api('/api/packs/activate', { method: 'POST', body: { name: b.dataset.a, required: $('#packRequired').checked } }));
    if (r) toast('Textura activada. Reinicia el servidor.'); loadPacks();
  });
  $$('#packList [data-d]').forEach(b => b.onclick = async () => {
    if (!confirm('¿Eliminar ' + b.dataset.d + '?')) return;
    await tryApi(() => api('/api/packs?name=' + encodeURIComponent(b.dataset.d), { method: 'DELETE' })); loadPacks();
  });
}

// ---------- archivos ----------
let cwd = '';
const TEXT_EXT = /\.(txt|properties|json|json5|yml|yaml|toml|cfg|conf|ini|log|md|bat|sh|mcmeta|js|snbt|csv|xml|lang)$/i;
async function loadFiles() {
  const list = await tryApi(() => api('/api/files?path=' + encodeURIComponent(cwd))); if (!list) return;
  const parts = cwd ? cwd.split('/') : [];
  $('#crumbs').innerHTML = `<a data-p="">servidor</a>` + parts.map((p, i) => ` / <a data-p="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</a>`).join('');
  $$('#crumbs a').forEach(a => a.onclick = () => { cwd = a.dataset.p; loadFiles(); });
  const up = cwd ? `<li><span class="ico">↩</span><span class="name" data-up>..</span></li>` : '';
  $('#fileList').innerHTML = up + (list.length ? list.map(f => `<li><span class="ico">${f.dir ? '📁' : TEXT_EXT.test(f.name) ? '📝' : '📄'}</span>
    <span class="name" data-n="${esc(f.name)}" data-dir="${f.dir}">${esc(f.name)}</span>
    <span class="size">${f.dir ? '' : fmtSize(f.size)}</span>
    ${f.dir ? '' : `<a class="iconbtn" href="/api/download?path=${encodeURIComponent(joinPath(cwd, f.name))}">Descargar</a>`}
    <button class="iconbtn" data-r="${esc(f.name)}">Renombrar</button>
    <button class="iconbtn del" data-d="${esc(f.name)}">Eliminar</button></li>`).join('') : '<li class="empty">Carpeta vacía</li>');
  $('[data-up]') && ($('[data-up]').onclick = () => { cwd = parts.slice(0, -1).join('/'); loadFiles(); });
  $$('#fileList [data-n]').forEach(el => el.onclick = () => {
    const p = joinPath(cwd, el.dataset.n);
    if (el.dataset.dir === 'true') { cwd = p; loadFiles(); }
    else if (TEXT_EXT.test(el.dataset.n) || confirm('Puede que no sea un archivo de texto. ¿Abrirlo igualmente?')) openEditor(p);
  });
  $$('#fileList [data-r]').forEach(b => b.onclick = async () => {
    const n = prompt('Nuevo nombre:', b.dataset.r); if (!n || n === b.dataset.r) return;
    await tryApi(() => api('/api/rename', { method: 'POST', body: { from: joinPath(cwd, b.dataset.r), to: joinPath(cwd, n) } })); loadFiles();
  });
  $$('#fileList [data-d]').forEach(b => b.onclick = async () => {
    if (!confirm('¿Eliminar "' + b.dataset.d + '"? Si es una carpeta se borra todo su contenido.')) return;
    await tryApi(() => api('/api/file?path=' + encodeURIComponent(joinPath(cwd, b.dataset.d)), { method: 'DELETE' }), 'Eliminado'); loadFiles();
  });
}
$('#fileInput').onchange = async e => { await uploadFiles(e.target.files, { path: cwd }); e.target.value = ''; loadFiles(); };
$('#newFolder').onclick = async () => { const n = prompt('Nombre de la carpeta:'); if (!n) return; await tryApi(() => api('/api/mkdir', { method: 'POST', body: { path: joinPath(cwd, n) } })); loadFiles(); };
$('#newFile').onclick = async () => { const n = prompt('Nombre del archivo:'); if (!n) return; await tryApi(() => api('/api/file', { method: 'PUT', body: { path: joinPath(cwd, n), content: '' } })); loadFiles(); openEditor(joinPath(cwd, n)); };

// ---------- editor ----------
let edPath = '';
async function openEditor(p) {
  const r = await tryApi(() => api('/api/file?path=' + encodeURIComponent(p))); if (!r) return;
  edPath = p; $('#edName').textContent = p; $('#edText').value = r.content; $('#editor').classList.remove('hidden'); $('#edText').focus();
}
$('#edSave').onclick = () => tryApi(() => api('/api/file', { method: 'PUT', body: { path: edPath, content: $('#edText').value } }), 'Guardado');
$('#edClose').onclick = () => $('#editor').classList.add('hidden');
$('#edText').onkeydown = e => {
  if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('#edSave').click(); }
  if (e.key === 'Tab') { e.preventDefault(); const t = e.target, s = t.selectionStart; t.setRangeText('  ', s, t.selectionEnd, 'end'); }
};

// ---------- ajustes ----------
async function loadSettings() {
  const s = await tryApi(() => api('/api/settings')); if (!s) return;
  for (const el of $('#setForm').elements) if (el.name) el.type === 'checkbox' ? el.checked = !!s[el.name] : el.value = el.name === 'password' ? '' : (s[el.name] ?? '');
}
$('#setForm').onsubmit = async e => {
  e.preventDefault();
  const body = {};
  for (const el of e.target.elements) if (el.name) body[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  await tryApi(() => api('/api/settings', { method: 'PUT', body }), 'Ajustes guardados');
  myPlayer = body.myPlayer || '';
  status = await api('/api/status'); renderStatus(); loadComplete();
};

// ---------- tareas en segundo plano ----------
function renderTask(t) {
  if (!t) return;
  const tb = $('#taskbar');
  tb.classList.remove('hidden', 'done', 'error');
  if (t.state !== 'running') tb.classList.add(t.state);
  $('#tbTitle').textContent = (t.state === 'running' ? '⏳ ' : t.state === 'done' ? '✔ ' : '✖ ') + t.title;
  $('#tbBar').style.width = (t.pct || 0) + '%';
  $('#tbText').textContent = t.text || '';
  if (t.state !== 'running' && renderTask.last !== t.id + t.state) {
    renderTask.last = t.id + t.state;
    toast(t.text, t.state === 'error');
    const page = location.hash.slice(1);
    if (page === 'backups') loadBackups();
    if (page === 'options') loadOptions();
    if (page === 'versions') loadVersions();
    if (pendingActivate && t.state === 'done' && /^Instalando/.test(t.title)) {
      const pa = pendingActivate; pendingActivate = null;
      api('/api/instances').then(inst => {
        const target = inst.list.find(i => i.name === pa.folder.replace(/[<>:"/\\|?*]/g, '').trim());
        if (target) tryApi(() => api('/api/instances/use', { method: 'POST', body: { dir: target.dir, copyWorld: pa.copyWorld } }));
      });
    } else if (t.state === 'error') pendingActivate = null;
    if (page === 'mods') loadMods(); 
    refreshModAlert();
    api('/api/status').then(st => { status = st; renderStatus(); }).catch(() => {});
  }
}
$('#tbClose').onclick = () => $('#taskbar').classList.add('hidden');

// ---------- versiones ----------
let verType = null, verChosen = null, verAllList = [];
const SOFT_NAMES = { vanilla: 'Vanilla', paper: 'Paper', purpur: 'Purpur', fabric: 'Fabric', forge: 'Forge' };
async function loadVersions() {
  const inst = await api('/api/instances').catch(() => null);
  const java = await api('/api/java').catch(() => ({ installed: {} }));
  if (inst) {
    const m = inst.current.meta;
    $('#verCurrent').innerHTML = `<b style="color:#fff;text-shadow:2px 2px #3f3f3f">${m ? esc(SOFT_NAMES[m.type] + ' ' + m.version) : 'Instalado a mano (' + esc(status.software || '?') + ')'}</b>
      <div style="font:18px var(--mono);color:#222">${esc(inst.current.dir)}</div>
      <div style="font-size:14px;color:#222">Java en este PC: ${java.installed.found ? 'Java ' + java.installed.major : '<span class="bad-t">no encontrado</span> — instálalo desde adoptium.net'}</div>`;
    $('#instList').innerHTML = inst.list.map(i => `<li style="flex-wrap:wrap"><span class="ico">${i.current ? '⭐' : '🗄'}</span>
      <span class="name" style="cursor:default">${i.meta ? esc(SOFT_NAMES[i.meta.type] + ' ' + i.meta.version) : esc(i.name)}
        <small style="font:16px var(--mono);color:#222;text-shadow:none">${esc(i.name)}${i.hasWorld ? ' · con mundo' : ' · sin mundo todavía'}</small></span>
      ${i.current ? '<span class="mstat ok">✔ Activa</span>' : `<button class="iconbtn" data-act="${esc(i.dir)}">▶ Activar</button>`}
      ${!i.current && i.managed ? `<button class="iconbtn del" data-del="${esc(i.dir)}">Eliminar</button>` : ''}
      <div class="act-box hidden" data-box="${esc(i.dir)}">
        <label class="check"><input type="checkbox" checked> Llevar mi mundo actual a esta versión${i.hasWorld ? ' (reemplaza el mundo que tiene)' : ''}</label>
        <button class="btn small green" data-go2="${esc(i.dir)}">Confirmar activación</button> <button class="btn small" data-cancel="1">Cancelar</button>
      </div></li>`).join('');
    $$('#instList [data-act]').forEach(b => b.onclick = () => {
      if (status.state !== 'offline') return toast('Detén el servidor antes de activar otra versión', true);
      $$('#instList .act-box').forEach(x => x.classList.add('hidden'));
      $(`#instList [data-box="${CSS.escape(b.dataset.act)}"]`).classList.remove('hidden');
    });
    $$('#instList [data-cancel]').forEach(b => b.onclick = () => b.closest('.act-box').classList.add('hidden'));
    $$('#instList [data-go2]').forEach(b => b.onclick = () => {
      const copyWorld = b.closest('.act-box').querySelector('input').checked;
      tryApi(() => api('/api/instances/use', { method: 'POST', body: { dir: b.dataset.go2, copyWorld } }));
    });
    $$('#instList [data-del]').forEach(b => b.onclick = async () => {
      if (!confirm('¿Eliminar esta versión descargada y todo lo que tiene dentro (incluido su mundo)?\n\n' + b.dataset.del)) return;
      await tryApi(() => api('/api/instances?dir=' + encodeURIComponent(b.dataset.del), { method: 'DELETE' }), 'Versión eliminada'); loadVersions();
    });
  }
}
$$('#softGrid .soft').forEach(b => b.onclick = async () => {
  $$('#softGrid .soft').forEach(x => x.classList.remove('sel')); b.classList.add('sel');
  verType = b.dataset.t; verChosen = null; $('#verInstall').style.display = 'none';
  $('#verPick').style.display = ''; await fetchVersions();
});
$('#verAll').onchange = fetchVersions;
$('#verSearch').oninput = renderVersions;
async function fetchVersions() {
  $('#verList').innerHTML = '<span style="color:#333;grid-column:1/-1">Cargando versiones…</span>';
  verAllList = await tryApi(() => api(`/api/versions?type=${verType}&all=${$('#verAll').checked ? 1 : 0}`)) || [];
  renderVersions();
}
function renderVersions() {
  const q = $('#verSearch').value.trim();
  const cur = status.serverMeta && status.serverMeta.type === verType ? status.serverMeta.version : null;
  const list = verAllList.filter(v => !q || v.startsWith(q) || v.includes(q));
  $('#verList').innerHTML = list.length ? list.map(v => `<button class="slot ${v === verChosen ? 'sel' : ''} ${v === cur ? 'cur' : ''}" data-v="${esc(v)}" title="${v === cur ? 'Versión actual' : ''}">${esc(v)}</button>`).join('') : '<span style="color:#333;grid-column:1/-1">No hay versiones con ese filtro</span>';
  $$('#verList button').forEach(b => b.onclick = () => chooseVersion(b.dataset.v));
}
async function chooseVersion(v) {
  verChosen = v; renderVersions();
  $('#verInstall').style.display = '';
  $('#verChosen').textContent = `${SOFT_NAMES[verType]} ${v}`;
  $('#verFolder').value = `${verType}-${v}`;
  $('#javaInfo').innerHTML = 'Comprobando Java…';
  const j = await api('/api/java?version=' + encodeURIComponent(v)).catch(() => null);
  if (!j) return $('#javaInfo').textContent = '';
  const have = j.installed.found ? j.installed.major : null, need = j.required;
  $('#javaInfo').innerHTML = need ? (have && have >= need ? `<span class="ok-t">✔ Esta versión necesita Java ${need} y tienes Java ${have}.</span>`
    : `<span class="bad-t">⚠ Esta versión necesita Java ${need}${have ? ' y tienes Java ' + have : ' y no encontré Java'}. Instala Java ${need} desde <a href="https://adoptium.net" target="_blank" style="color:#1d4d13">adoptium.net</a> y pon su ruta en Ajustes.</span>`)
    : (have ? `Java instalado: ${have}` : '<span class="bad-t">No encontré Java en este PC.</span>');
}
async function doInstall(activate) {
  if (activate && status.state !== 'offline') return toast('Detén el servidor para poder activar otra versión (o usa "Solo descargar")', true);
  const r = await tryApi(() => api('/api/install', { method: 'POST', body: { type: verType, version: verChosen, mode: 'new', folder: $('#verFolder').value, activate: false } }));
  if (r && activate) pendingActivate = { folder: $('#verFolder').value, copyWorld: $('#verCopyWorld').checked };
}
let pendingActivate = null;
$('#verDl').onclick = () => doInstall(false);
$('#verDlAct').onclick = () => doInstall(true);
// ---------- respaldos ----------
async function loadBackups() {
  const d = await api('/api/backups').catch(e => { toast(/Cannot|404|Error/.test(e.message) && !(status.panelVersion >= 5) ? 'Reinicia MinePanel (INICIAR.bat) para activar los respaldos' : e.message, true); return null; });
  if (!d) return;
  $('#bkAuto').value = String(d.autoBackupHours || 0);
  $('#bkKeep').value = d.keepBackups || 10;
  $('#bkDir').textContent = 'Carpeta de respaldos: ' + d.dir;
  const KIND = { world: '🌍 Mundo', full: '📦 Completo', subido: '⬆ Subido' };
  $('#bkList').innerHTML = d.list.length ? d.list.map(b => `<li><span class="ico">${b.auto ? '⏱' : '💾'}</span>
    <span class="name" style="cursor:default">${new Date(b.date).toLocaleString('es')} <small style="font:16px var(--mono);color:#222;text-shadow:none">${esc(b.name)}</small></span>
    <span class="mstat ${b.kind === 'full' ? 'warn' : 'ok'}">${KIND[b.kind]}${b.auto ? ' auto' : ''}</span>
    <span class="size">${fmtSize(b.size)}</span>
    <a class="iconbtn" href="/api/backups/download?name=${encodeURIComponent(b.name)}">Descargar</a>
    <button class="iconbtn" data-rs="${esc(b.name)}">Restaurar</button>
    <button class="iconbtn del" data-d="${esc(b.name)}">Eliminar</button></li>`).join('') : '<li class="empty">Todavía no hay respaldos</li>';
  $$('#bkList [data-rs]').forEach(b => b.onclick = () => {
    if (status.state !== 'offline') return toast('Detén el servidor antes de restaurar', true);
    if (!confirm('¿Restaurar este respaldo?\n\n' + b.dataset.rs + '\n\nSe reemplazará el mundo actual (antes se hace un respaldo de seguridad automático).')) return;
    tryApi(() => api('/api/backups/restore', { method: 'POST', body: { name: b.dataset.rs } }));
  });
  $$('#bkList [data-d]').forEach(b => b.onclick = async () => {
    if (!confirm('¿Eliminar el respaldo ' + b.dataset.d + '? No se puede deshacer.')) return;
    await tryApi(() => api('/api/backups?name=' + encodeURIComponent(b.dataset.d), { method: 'DELETE' }), 'Respaldo eliminado'); loadBackups();
  });
}
$('#bkWorld').onclick = () => tryApi(() => api('/api/backups', { method: 'POST', body: { kind: 'world' } }));
$('#bkFull').onclick = () => tryApi(() => api('/api/backups', { method: 'POST', body: { kind: 'full' } }));
$('#bkSave').onclick = () => tryApi(() => api('/api/backups/settings', { method: 'PUT', body: { autoBackupHours: $('#bkAuto').value, keepBackups: $('#bkKeep').value } }), 'Respaldo automático guardado');
setupDrop($('#bkDrop'), $('#bkInput'), async f => { await uploadFiles(f, { target: 'backups' }); loadBackups(); });

// ---------- app del celular ----------
function loadPhone() {
  const lan = (status.lan || [])[0];
  const host = lan ? lan.split(':')[0] : location.hostname;
  const port = location.port || '80';
  const url = `http://${host}:${port}/movil.html`;
  $('#phoneUrl').textContent = url; $('#phonePort').textContent = port;
  $('#qrImg').src = '/api/qr?text=' + encodeURIComponent(url);
  api('/api/apk-info').then(a => {
    const apkUrl = `http://${host}:${port}/app.apk`;
    $('#apkBox').innerHTML = a.exists
      ? `<div class="slot" style="padding:10px;background:#fff"><img src="/api/qr?text=${encodeURIComponent(apkUrl)}" style="width:180px;height:180px;image-rendering:pixelated;display:block" alt="QR APK"></div>
         <div style="flex:1;min-width:260px"><b>APK listo</b> (${fmtSize(a.size)}, compilado el ${new Date(a.date).toLocaleString('es')}).<br>
         Escanea el código con el celular para descargarlo, ábrelo y pulsa <b>Instalar</b> (Android te pedirá permitir "instalar apps de origen desconocido" la primera vez).<br>
         <a class="btn small" href="/app.apk" style="margin-top:8px">⬇ Descargar APK</a></div>`
      : `<div style="flex:1">Todavía no hay APK. El proyecto está en <code style="color:#fff">${esc(a.project)}</code>.<br>
         1. Instala <b>Android Studio</b> (developer.android.com/studio).<br>
         2. Ábrelo → <b>Open</b> → elige la carpeta <b>android-app</b> y espera a que termine de preparar (abajo a la derecha).<br>
         3. Menú <b>Build → Build App Bundle(s) / APK(s) → Build APK(s)</b>.<br>
         4. Vuelve aquí: aparecerá el QR para descargarlo en el celular.</div>`;
  }).catch(() => {});
}

// ---------- resetear mundo ----------
$('#rsGo').onclick = async () => {
  if (status.state !== 'offline') return toast('Detén el servidor antes de resetear el mundo', true);
  const backup = $('#rsBackup').checked;
  const word = prompt(`⚠ Vas a BORRAR el mundo actual y empezar uno nuevo desde cero.\n${backup ? 'Antes se guardará un respaldo.' : 'NO se hará respaldo: no se podrá recuperar.'}\n\nEscribe RESETEAR para confirmar:`);
  if (word === null) return;
  if (word.trim().toUpperCase() !== 'RESETEAR') return toast('No se reseteó: no escribiste RESETEAR', true);
  await tryApi(() => api('/api/world/reset', { method: 'POST', body: { confirm: 'RESETEAR', seed: $('#rsSeed').value, levelType: $('#rsType').value, backup } }));
};

// ---------- abrir carpeta en el PC ----------
async function openFolder(rel) {
  const r = await tryApi(() => api('/api/open-folder', { method: 'POST', body: { path: rel } }));
  if (r) toast(location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? 'Abierto en el Explorador: ' + r.path : 'Se abrió en el PC del servidor: ' + r.path);
}
$('#modOpenDir').onclick = () => openFolder(modDir === 'browse' ? 'mods' : modDir);

// ---------- buscador de Modrinth ----------
let mrOffset = 0, mrInstalled = {}, mrFolder = 'mods';
const fmtNum = n => n >= 1e6 ? (n / 1e6).toFixed(1) + ' M' : n >= 1e3 ? (n / 1e3).toFixed(0) + ' mil' : n;
function mrCard(h) {
  return `<div class="mr-card slot" data-id="${esc(h.id)}">
    ${h.icon ? `<img src="${esc(h.icon)}" alt="" loading="lazy">` : '<img alt="">'}
    <div style="flex:1;min-width:0"><div class="t">${esc(h.title)}</div>
      <div class="d">${esc(h.description || '')}</div>
      <div class="m">⬇ ${fmtNum(h.downloads)} · ${esc(h.author || '')}</div>
      <div style="margin-top:4px">${mrFolder === 'plugins' ? sideBadge('unsupported', 'required') : sideBadge(h.clientSide, h.serverSide)}</div>
      <div class="b" data-b="${esc(h.id)}"></div></div></div>`;
}
function mrButtons(id, title, slug) {
  const box = $(`.mr-card [data-b="${CSS.escape(id)}"]`); if (!box) return;
  const inst = mrInstalled[id];
  box.innerHTML = (inst ? `<span class="mstat ok">✔ Instalado</span><button class="iconbtn" data-of="${esc(inst)}" title="Ver dónde se guardó">📂 Ver carpeta</button><button class="iconbtn del" data-rm="${esc(id)}">Quitar</button>`
    : `<button class="btn small green" data-in="${esc(id)}">Instalar</button>`) + ` <a class="iconbtn" target="_blank" href="https://modrinth.com/project/${esc(slug)}">Ver</a>`;
  box.querySelectorAll('[data-of]').forEach(b => b.onclick = () => openFolder(joinPath(mrFolder, b.dataset.of)));
  box.querySelectorAll('[data-in]').forEach(b => b.onclick = () => { b.disabled = true; b.textContent = 'Instalando…'; tryApi(() => api('/api/mr/install', { method: 'POST', body: { project: id, title } })); });
  box.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => {
    if (!confirm('¿Quitar ' + title + ' del servidor?')) return;
    if (await tryApi(() => api('/api/mr/remove', { method: 'POST', body: { project: id } }), title + ' quitado. Reinicia el servidor para aplicarlo.')) { delete mrInstalled[id]; mrButtons(id, title, slug); }
  });
}
let mrHits = [];
async function mrSearch(more) {
  if (!more) { mrOffset = 0; mrHits = []; $('#mrResults').innerHTML = '<span style="color:#333">Buscando…</span>'; }
  const r = await api(`/api/mr/search?q=${encodeURIComponent($('#mrQ').value)}&sort=${$('#mrSort').value}&offset=${mrOffset}`).catch(e => { $('#mrResults').innerHTML = `<span class="bad-t">${esc(e.message)}</span>`; return null; });
  if (!r) return;
  mrFolder = r.server.kind === 'plugin' ? 'plugins' : 'mods';
  $('#mrInfo').textContent = `Mostrando solo ${r.server.kind === 'plugin' ? 'plugins' : 'mods'} compatibles con tu servidor: ${r.server.loader} · Minecraft ${r.server.mc}. ${r.total} resultados.`;
  r.hits.forEach(h => { if (h.installed) mrInstalled[h.id] = h.installed; });
  mrHits.push(...r.hits);
  const html = r.hits.map(mrCard).join('');
  if (more) $('#mrResults').insertAdjacentHTML('beforeend', html); else $('#mrResults').innerHTML = html || '<span style="color:#333">Sin resultados</span>';
  r.hits.forEach(h => mrButtons(h.id, h.title, h.slug));
  mrOffset += r.hits.length;
  $('#mrMore').classList.toggle('hidden', mrOffset >= r.total);
}
async function mrMarkInstalled() {
  mrInstalled = await api('/api/mr/installed').then(m => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v.file]))).catch(() => mrInstalled);
  mrHits.forEach(h => mrButtons(h.id, h.title, h.slug));
  if ($('#mrUrl').value.trim() && $('#mrResolved').innerHTML) mrResolve();
}
$('#mrGo').onclick = () => mrSearch();
$('#mrQ').onkeydown = e => { if (e.key === 'Enter') mrSearch(); };
$('#mrSort').onchange = () => mrSearch();
$('#mrMore').onclick = () => mrSearch(true);
async function mrResolve() {
  const url = $('#mrUrl').value.trim(); if (!url) return;
  $('#mrResolved').innerHTML = '<span style="color:#333">Revisando…</span>';
  const r = await api('/api/mr/resolve?url=' + encodeURIComponent(url)).catch(e => { $('#mrResolved').innerHTML = `<span class="bad-t">${esc(e.message)}</span>`; return null; });
  if (!r) return;
  const p = r.project;
  let btns = '';
  if (r.installed) btns += `<span class="mstat ok">✔ Instalado (${esc(r.installed)})</span><button class="iconbtn" data-ofr="${esc(r.installed)}">📂 Ver carpeta</button><button class="iconbtn del" data-rmp>Quitar</button>`;
  if (r.requested && !r.problem) btns += `<button class="btn small green" data-inv="${esc(r.requested.number)}">Instalar versión ${esc(r.requested.number)}</button>`;
  if (r.compatible && (!r.requested || r.problem || r.compatible.number !== r.requested.number)) btns += `<button class="btn small ${r.requested && !r.problem ? '' : 'green'}" data-inv="${esc(r.compatible.id)}" data-label="${esc(r.compatible.number)}">Instalar ${r.requested ? 'la versión compatible ' : ''}${esc(r.compatible.number)}</button>`;
  $('#mrResolved').innerHTML = `<div class="resolved slot">${p.icon ? `<img src="${esc(p.icon)}" alt="">` : ''}
    <div style="flex:1"><b>${esc(p.title)}</b> ${sideBadge(p.clientSide, p.serverSide)}${r.requested ? ` · versión pedida ${esc(r.requested.number)} (${esc(r.requested.loaders.join('/'))} ${esc(r.requested.mc.join(', '))})` : ''}<div style="font-size:14px;color:#222;text-shadow:none">${esc(p.description || '')}</div></div>
    <div class="b" style="display:flex;gap:6px;flex-wrap:wrap">${btns}</div>
    ${r.problem ? `<div class="prob">⚠ ${esc(r.problem)}${r.compatible ? ` → Te sugiero la versión <b>${esc(r.compatible.number)}</b>, que sí es para ${esc(r.server.loader)} ${esc(r.server.mc)}.` : ` No hay ninguna versión de este mod para ${esc(r.server.loader)} ${esc(r.server.mc)}.`}</div>` : ''}
    ${!r.compatible && !r.problem ? `<div class="prob">⚠ No hay versión de este mod para ${esc(r.server.loader)} ${esc(r.server.mc)}.</div>` : ''}</div>`;
  $$('#mrResolved [data-inv]').forEach(b => b.onclick = () => { b.disabled = true; tryApi(() => api('/api/mr/install', { method: 'POST', body: { project: p.id, version: b.dataset.inv, title: p.title } })); });
  $$('#mrResolved [data-ofr]').forEach(b => b.onclick = () => openFolder(joinPath(mrFolder, b.dataset.ofr)));
  $$('#mrResolved [data-rmp]').forEach(b => b.onclick = async () => { if (confirm('¿Quitar ' + p.title + '?') && await tryApi(() => api('/api/mr/remove', { method: 'POST', body: { project: p.id } }), 'Quitado')) mrResolve(); });
}
$('#mrUrlGo').onclick = mrResolve;
$('#mrUrl').onkeydown = e => { if (e.key === 'Enter') mrResolve(); };

// ---------- móvil (Bedrock) ----------
async function loadBedrock() {
  const b = await api('/api/bedrock').catch(e => { toast(e.message, true); return null; }); if (!b) return;
  const chk = (ok, txt, bad) => `<li class="slot"><span class="mstat ${ok ? 'ok' : bad ? 'bad' : 'warn'}">${ok ? '✔' : bad ? '✖' : '…'}</span><span class="pn">${txt}</span></li>`;
  $('#brChecks').innerHTML =
    chk(b.supported, `Servidor compatible: ${esc(b.server.loader)} ${esc(b.server.mc || '')}${b.supported ? '' : ' — Geyser necesita <b>Paper</b> (recomendado), Fabric o NeoForge'}`, !b.supported) +
    chk(b.geyser, 'Geyser instalado (traduce la conexión del móvil)') +
    chk(b.floodgate, 'Floodgate instalado (entran sin cuenta Java)') +
    (b.server.family === 'bukkit' ? chk(b.viaversion, 'ViaVersion (solo hace falta si tu versión de Minecraft no es la más nueva)') : '') +
    chk(b.configured, b.configured ? `Configurado · puerto para móvil <b>${b.port}</b>` : 'Se configura solo la primera vez que inicies el servidor con Geyser');
  $('#brEnable').classList.toggle('hidden', b.geyser && b.floodgate);
  $('#brEnable').disabled = !b.supported;
  $('#brDisable').classList.toggle('hidden', !(b.geyser || b.floodgate));
  $('#brNote').innerHTML = !b.supported ? 'Ve a <a href="#versions">Versiones</a>, descarga Paper de tu misma versión de Minecraft y actívalo marcando "Llevar mi mundo actual".'
    : b.geyser && b.floodgate ? (b.state === 'offline' ? 'Inicia el servidor para que Geyser se configure.' : 'Si acabas de activarlo, reinicia el servidor.') : 'Instala y configura todo con un clic.';
  $('#brPort').textContent = b.port;
  $('#brAddr').value = b.address;
  const [host, port] = b.address ? b.address.split(':') : [null, null];
  $('#brHow').innerHTML = b.address
    ? `En Minecraft del móvil: <b>Jugar → Servidores → Agregar servidor</b><br>Dirección del servidor: <code>${esc(host)}</code><br>Puerto: <code>${esc(port || '19132')}</code>`
    : `Primero crea el túnel Bedrock en playit.gg y guarda aquí su dirección. <br>En tu misma Wi-Fi ya pueden entrar con: dirección <code>${esc((status.lan && status.lan[0] || '').split(':')[0] || 'IP de tu PC')}</code> y puerto <code>${b.port}</code>.`;
}
$('#brEnable').onclick = () => tryApi(() => api('/api/bedrock/enable', { method: 'POST' }));
$('#brDisable').onclick = async () => { if (confirm('¿Desactivar el juego desde móvil? (se desactivan Geyser y Floodgate, no se borran)')) { await tryApi(() => api('/api/bedrock/disable', { method: 'POST' }), 'Desactivado. Reinicia el servidor.'); loadBedrock(); } };
$('#brAddrSave').onclick = async () => { await tryApi(() => api('/api/bedrock/address', { method: 'PUT', body: { address: $('#brAddr').value } }), 'Guardado'); loadBedrock(); };

buildCommands();
boot();
