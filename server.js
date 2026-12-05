// MinePanel - Panel web estilo Aternos para un servidor local de Minecraft
// Ejecuta: node server.js   (o doble clic en INICIAR.bat)
// Instalar automáticamente las librerías que falten
(() => {
  const need = Object.keys(require('./package.json').dependencies);
  const missing = need.filter(m => { try { require.resolve(m); return false; } catch { return true; } });
  if (missing.length) {
    console.log('Instalando librerías que faltan: ' + missing.join(', ') + ' ...');
    require('child_process').execSync('npm install', { cwd: __dirname, stdio: 'inherit' });
  }
})();
const PANEL_VERSION = 22;
const express = require('express');
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, exec } = require('child_process');
const { WebSocketServer } = require('ws');
const multer = require('multer');
const AdmZip = require('adm-zip');
const javaMgr = require('./javamgr');

// ---------- Configuración ----------
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DEFAULT_CONFIG = {
  port: 8080,
  password: 'cambiar123',
  serverDir: 'C:\\MinecraftServer',
  jar: 'server.jar',
  javaPath: 'java',
  minRam: '1G',
  maxRam: '4G',
  extraArgs: '',
  startCommand: '',
  publicAddress: '',
  autoRestart: false,
  autoBackupHours: 0,
  keepBackups: 10,
  myPlayer: '',
  bedrockAddress: '',
  minecraftDir: ''
};
let config = { ...DEFAULT_CONFIG };
try { config = { ...DEFAULT_CONFIG, ...JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) }; }
catch { fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2)); }
const saveConfig = () => fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));

const PACKS_DIR = path.join(__dirname, 'packs');
const BACKUP_DIR = path.join(__dirname, 'backups');
const lineListeners = new Set();
let extras = null, modcheck = null, modrinth = null, detectedVersion = null;
fs.mkdirSync(PACKS_DIR, { recursive: true });

// ---------- Estado del servidor ----------
let proc = null;
let state = 'offline'; // offline | starting | online | stopping
let startedAt = null;
let players = new Set();
let logBuffer = [];
let needsEula = false;
let manualStop = false;
const MAX_LOG = 1500;

function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const c of wss.clients) if (c.readyState === 1 && c.authed) c.send(data);
}
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
let silent = []; // consultas silenciosas activas: {match, until, onLine}
function pushLog(line) {
  // Paper 26+ antepone "System chat:" a los mensajes del juego: se quita para leerlos igual que siempre
  line = line.replace(ANSI, '').replace(/\]: (?:System|Player|Disguised player|Game) chat: /i, ']: ');
  const now = Date.now();
  silent = silent.filter(q => q.until > now);
  const q = silent.find(q => q.match.test(line));
  if (q) { if (q.once) silent.splice(silent.indexOf(q), 1); q.onLine(line); parseLine(line); return; }
  for (const fn of lineListeners) { try { fn(line); } catch {} }
  logBuffer.push(line);
  if (logBuffer.length > MAX_LOG) logBuffer.splice(0, logBuffer.length - MAX_LOG);
  broadcast({ type: 'log', line });
  parseLine(line);
}
function setState(s) { state = s; broadcast({ type: 'status', status: getStatus() }); }

function parseLine(line) {
  let m;
  line = line.replace(/§./g, '');
  if ((m = line.match(/Starting minecraft server version (\S+)/i))) detectedVersion = m[1];
  if (/Done \([\d.,]+s\)!/.test(line)) {
    setState('online');
    setTimeout(refreshCommands, 3000);
    setTimeout(() => silentQuery('list', /There are \d+ (of a max|out of maximum)/, 3000), 1500);
  }
  if (/agree to the EULA/i.test(line)) { needsEula = true; broadcast({ type: 'status', status: getStatus() }); }
  if ((m = line.match(/\]: (\S+?) joined the game/))) { players.add(m[1]); broadcast({ type: 'status', status: getStatus() }); broadcast({ type: 'players-changed' }); }
  if ((m = line.match(/\]: (\S+?) left the game/))) { players.delete(m[1]); broadcast({ type: 'status', status: getStatus() }); broadcast({ type: 'players-changed' }); }
  if ((m = line.match(/There are \d+ (?:of a max(?: of)?|out of maximum) \d+ players online[.:]\s*(.*)$/))) {
    players = new Set(m[1].split(',').map(s => s.trim()).filter(Boolean));
    broadcast({ type: 'status', status: getStatus() });
  }
}

function readProps(dirOverride) {
  const file = path.join(dirOverride || config.serverDir, 'server.properties');
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const l of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!l || l.startsWith('#')) continue;
    const i = l.indexOf('=');
    if (i > 0) out[l.slice(0, i).trim()] = l.slice(i + 1).trim();
  }
  return out;
}
function writeProps(changes) {
  const file = path.join(config.serverDir, 'server.properties');
  let lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split(/\r?\n/) : [];
  const done = new Set();
  lines = lines.map(l => {
    if (!l || l.startsWith('#')) return l;
    const k = l.slice(0, l.indexOf('=')).trim();
    if (k in changes) { done.add(k); return `${k}=${changes[k]}`; }
    return l;
  });
  for (const k of Object.keys(changes)) if (!done.has(k)) lines.push(`${k}=${changes[k]}`);
  fs.writeFileSync(file, lines.join('\n'));
}

// IPs de este PC en la red de casa, la más probable primero (cable/Wi-Fi antes que VPNs y máquinas virtuales)
function lanIPs() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces()))
    for (const n of list || []) {
      if (n.family !== 'IPv4' && n.family !== 4) continue;
      if (n.internal || n.address.startsWith('169.254.')) continue;
      let score = 50;
      if (/^192\.168\./.test(n.address)) score = 10;
      else if (/^10\./.test(n.address)) score = 20;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(n.address)) score = 30;
      if (/^192\.168\.56\./.test(n.address)) score = 80;                    // VirtualBox
      if (/^26\./.test(n.address) || /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(n.address)) score = 85; // Radmin / Tailscale
      if (/vethernet|virtual|vmware|vbox|hyper-v|radmin|hamachi|zerotier|tailscale|wsl|docker|loopback|vpn|tap|tun/i.test(name)) score += 40;
      if (/ethernet|wi-?fi|wlan|eth\d|en\d|local/i.test(name) && !/vethernet/i.test(name)) score -= 5;
      out.push({ ip: n.address, score });
    }
  return out.sort((a, b) => a.score - b.score).map(x => x.ip);
}

function detectSoftware() {
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(config.serverDir, '.minepanel.json'), 'utf8'));
    if (meta.type) return meta.type[0].toUpperCase() + meta.type.slice(1) + ' ' + meta.version;
  } catch {}
  try {
    const files = fs.readdirSync(config.serverDir).map(f => f.toLowerCase());
    if (files.includes('mods') && files.some(f => f.includes('fabric'))) return 'Fabric';
    if (files.some(f => f.includes('neoforge'))) return 'NeoForge';
    if (files.some(f => f.includes('forge')) || files.includes('run.bat') && files.includes('libraries')) return 'Forge';
    if (files.some(f => f.includes('paper'))) return 'Paper';
    if (files.some(f => f.includes('purpur'))) return 'Purpur';
    if (files.some(f => f.includes('spigot'))) return 'Spigot';
    if (files.includes('mods')) return 'Modded';
    return 'Vanilla';
  } catch { return 'Desconocido'; }
}

// "Huella" de lo instalado: cambia al cambiar de versión, restaurar un respaldo, tocar mods/plugins o el mundo
function dataRev(props) {
  const parts = [path.resolve(config.serverDir), props['level-name'] || 'world', detectedVersion || '',
    config.myPlayer, config.jar, config.startCommand, config.bedrockAddress, config.minecraftDir];
  for (const f of ['.minepanel.json', 'server.properties', '.minepanel-locations.json'])
    try { parts.push(f + fs.statSync(path.join(config.serverDir, f)).mtimeMs); } catch {}
  for (const sub of ['mods', 'plugins']) {
    try { for (const f of fs.readdirSync(path.join(config.serverDir, sub)).sort()) { const st = fs.statSync(path.join(config.serverDir, sub, f)); parts.push(f + ':' + st.size + ':' + Math.round(st.mtimeMs)); } } catch {}
  }
  return crypto.createHash('md5').update(parts.join('|')).digest('hex').slice(0, 12);
}
const pushStatusSoon = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => broadcast({ type: 'status', status: getStatus() }), 300); }; })();
function getStatus() {
  const props = readProps();
  const port = props['server-port'] || '25565';
  return {
    panelVersion: PANEL_VERSION,
    dataRev: dataRev(props),
    state, needsEula,
    uptime: startedAt ? Date.now() - startedAt : 0,
    players: [...players],
    maxPlayers: props['max-players'] || '20',
    motd: props['motd'] || 'A Minecraft Server',
    address: (config.publicAddress || lanIPs()[0] || 'localhost') + ':' + port,
    lan: lanIPs().map(ip => ip + ':' + port),
    software: detectSoftware(),
    ram: { min: config.minRam, max: config.maxRam },
    sysMem: { total: os.totalmem(), free: os.freemem() },
    serverDirExists: fs.existsSync(config.serverDir),
    serverMeta: (() => { try { return JSON.parse(fs.readFileSync(path.join(config.serverDir, '.minepanel.json'), 'utf8')); } catch { return null; } })()
  };
}

let app_routes_orphan;
// ---------- servidor "huérfano" (quedó encendido sin el panel) ----------
const net = require('net');
function portInUse(port) {
  return new Promise(resolve => {
    const t = net.createServer().once('error', () => resolve(true)).once('listening', () => t.close(() => resolve(false)));
    t.listen(port, '0.0.0.0');
  });
}
function findPidOnPort(port) {
  return new Promise(resolve => {
    if (process.platform !== 'win32') return resolve(null);
    exec('netstat -ano -p TCP', { windowsHide: true }, (err, out) => {
      if (err) return resolve(null);
      const line = out.split(/\r?\n/).find(l => new RegExp(`[:.]${port}\\s+\\S+\\s+(LISTENING|ESCUCHANDO)`, 'i').test(l) || (new RegExp(`[:.]${port}\\s`).test(l) && /LISTEN|ESCUCH/i.test(l)));
      const m = line && line.trim().match(/(\d+)\s*$/);
      resolve(m ? Number(m[1]) : null);
    });
  });
}
async function orphanInfo() {
  if (proc) return { orphan: false };
  const port = Number(readProps()['server-port'] || 25565);
  if (!(await portInUse(port))) return { orphan: false };
  return { orphan: true, port, pid: await findPidOnPort(port) };
}
app_routes_orphan = app => {
  app.get('/api/orphan', async (req, res) => res.json(await orphanInfo()));
  app.post('/api/orphan/kill', async (req, res) => {
    const o = await orphanInfo();
    if (!o.orphan) return res.json({ ok: true });
    if (!o.pid) return res.status(400).json({ error: 'No pude identificar el proceso. Ciérralo en el Administrador de tareas (java.exe).' });
    exec(`taskkill /PID ${o.pid} /T /F`, { windowsHide: true }, err => {
      if (err) return res.status(400).json({ error: 'No pude cerrarlo: ' + err.message });
      pushLog('[MinePanel] Cerré el servidor huérfano (PID ' + o.pid + ').');
      setTimeout(() => broadcast({ type: 'status', status: getStatus() }), 1000);
      res.json({ ok: true });
    });
  });
};

async function startServer() {
  if (proc) return { ok: false, error: 'El servidor ya está en marcha' };
  if (extras && extras.busy()) return { ok: false, error: 'Espera a que termine la tarea en curso (instalación o respaldo)' };
  const orphan = await orphanInfo();
  if (orphan.orphan) return { ok: false, error: `Ya hay un servidor de Minecraft funcionando en el puerto ${orphan.port} fuera del panel. Ciérralo con el botón "Cerrar servidor huérfano" de la página principal.`, orphan: true };
  if (!fs.existsSync(config.serverDir)) return { ok: false, error: 'No existe la carpeta del servidor: ' + config.serverDir };
  // ---- Elegir la versión de Java correcta para este servidor ----
  let javaExe = config.javaPath || 'java';
  if (!config.javaPath || config.javaPath === 'java') {
    let mcVersion = null;
    try { mcVersion = JSON.parse(fs.readFileSync(path.join(config.serverDir, '.minepanel.json'), 'utf8')).version; } catch {}
    if (!mcVersion) mcVersion = detectedVersion;
    try {
      const j = await javaMgr.resolveFor(mcVersion);
      if (j && j.needsDownload) {
        if (javaMgr.isDownloading()) return { ok: false, error: `Ya estoy descargando Java ${j.needsDownload}. El servidor arrancará solo al terminar.` };
        pushLog(`[MinePanel] Minecraft ${mcVersion} necesita Java ${j.needsDownload} y no está instalado. Lo descargo automáticamente (solo la primera vez).`);
        javaMgr.downloadJava(j.needsDownload, pushLog)
          .then(() => startServer().then(r => { if (!r.ok) pushLog('[MinePanel] ' + r.error); }))
          .catch(e => pushLog('[MinePanel] ' + e.message));
        return { ok: true, info: `Descargando Java ${j.needsDownload}… el servidor arrancará solo cuando termine (mira la consola).` };
      }
      if (j && j.exe) { javaExe = j.exe; pushLog(`[MinePanel] Usando Java ${j.major} para Minecraft ${mcVersion}: ${j.exe}`); }
    } catch (e) { pushLog('[MinePanel] No pude elegir Java automáticamente: ' + e.message); }
  }
  needsEula = false; players = new Set(); manualStop = false;
  let cmd, args, opts = { cwd: config.serverDir, windowsHide: true };
  if (javaExe !== 'java') {
    const bin = path.dirname(javaExe);
    opts.env = { ...process.env, JAVA_HOME: path.dirname(bin), PATH: bin + path.delimiter + (process.env.PATH || process.env.Path || '') };
    if (process.platform === 'win32') delete opts.env.Path; // evitar PATH duplicado en Windows
  }
  if (config.startCommand && config.startCommand.trim()) {
    cmd = config.startCommand; args = []; opts.shell = true;
  } else {
    if (!fs.existsSync(path.join(config.serverDir, config.jar))) return { ok: false, error: 'No encuentro el archivo ' + config.jar + ' en la carpeta del servidor' };
    cmd = javaExe;
    args = [`-Xms${config.minRam}`, `-Xmx${config.maxRam}`, ...config.extraArgs.split(' ').filter(Boolean), '-jar', config.jar, 'nogui'];
  }
  pushLog(`[MinePanel] Iniciando: ${cmd} ${args.join(' ')}`);
  if (modcheck) modcheck.warnOnStart();
  try { if (modrinth) modrinth.patchGeyser(); } catch {}
  try { proc = spawn(cmd, args, opts); } catch (e) { return { ok: false, error: e.message }; }
  startedAt = Date.now();
  setState('starting');
  let partial = '';
  const onData = d => {
    partial += d.toString();
    const lines = partial.split(/\r?\n/);
    partial = lines.pop();
    lines.forEach(l => l && pushLog(l));
  };
  proc.stdout.on('data', onData);
  proc.stderr.on('data', onData);
  proc.on('error', e => pushLog('[MinePanel] Error: ' + e.message + ' (¿Java está instalado y en el PATH?)'));
  proc.on('exit', code => {
    pushLog(`[MinePanel] El servidor se detuvo (código ${code}).`);
    proc = null; startedAt = null; players = new Set();
    setState('offline');
    if (config.autoRestart && !manualStop && code !== 0 && !needsEula) {
      pushLog('[MinePanel] Reinicio automático en 5 s...');
      setTimeout(() => startServer(), 5000);
    }
  });
  return { ok: true };
}
function sendCommand(c) {
  if (!proc) return false;
  proc.stdin.write(c.replace(/^\//, '') + '\n');
  pushLog('> ' + c);
  return true;
}
function silentQuery(cmd, match, ms, onLine = () => {}, once = false) {
  if (!proc || state !== 'online') return;
  silent.push({ match, until: Date.now() + ms, onLine, once });
  proc.stdin.write(cmd + '\n');
}
// Comandos que el servidor conoce (incluye los de mods/plugins), sacados de /help
let serverCommands = {};
function refreshCommands() {
  const found = {};
  silentQuery('help', /\]: \/[a-z0-9_:.-]+/i, 4000, l => {
    const m = l.match(/\]: \/([a-z0-9_:.-]+)\s*(.*)$/i);
    if (m) found[m[1]] = m[2];
  });
  setTimeout(() => { if (Object.keys(found).length) { serverCommands = found; broadcast({ type: 'complete-changed' }); } }, 4200);
}
setInterval(() => silentQuery('list', /There are \d+ (of a max|out of maximum)/, 3000), 15000);

function stopServer() {
  if (!proc) return { ok: false, error: 'El servidor no está en marcha' };
  manualStop = true;
  setState('stopping');
  sendCommand('stop');
  const p = proc;
  setTimeout(() => { if (proc === p) killServer(); }, 60000);
  return { ok: true };
}
function killServer() {
  if (!proc) return;
  manualStop = true;
  if (process.platform === 'win32') exec(`taskkill /pid ${proc.pid} /T /F`);
  else proc.kill('SIGKILL');
}

// ---------- Autenticación ----------
const sessions = new Set();
function getToken(req) {
  const m = (req.headers.cookie || '').match(/mp_token=([a-f0-9]+)/);
  return m ? m[1] : null;
}
const isAuthed = req => sessions.has(getToken(req));

// ---------- App ----------
const app = express();
app.use(express.json({ limit: '20mb' }));
app.use('/packs', express.static(PACKS_DIR));
// APK de la app Android (cuando la compilas con Android Studio) para descargarla en el celular
function findApk() {
  const base = path.join(__dirname, 'android-app', 'app', 'build', 'outputs', 'apk');
  for (const p of [path.join(base, 'release', 'app-release.apk'), path.join(base, 'debug', 'app-debug.apk'), path.join(__dirname, 'MinePanel.apk')])
    if (fs.existsSync(p)) return p;
  return null;
}
app.get('/app.apk', (req, res) => {
  const p = findApk();
  if (!p) return res.status(404).send('Todavía no has compilado el APK en Android Studio.');
  res.download(p, 'MinePanel.apk', { headers: { 'Content-Type': 'application/vnd.android.package-archive' } });
}); // público: los jugadores descargan la textura de aquí
// Sin caché vieja: el celular, la app y el navegador siempre reciben la última versión del panel
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: res => res.setHeader('Cache-Control', 'no-cache') }));

app.post('/api/login', (req, res) => {
  const ok = req.body && req.body.password === config.password;
  if (!ok) return res.status(401).json({ error: 'Contraseña incorrecta' });
  const t = crypto.randomBytes(24).toString('hex');
  sessions.add(t);
  res.setHeader('Set-Cookie', `mp_token=${t}; HttpOnly; Path=/; SameSite=Strict; Max-Age=2592000`);
  res.json({ ok: true });
});
app.post('/api/logout', (req, res) => { sessions.delete(getToken(req)); res.json({ ok: true }); });
app.use('/api', (req, res, next) => isAuthed(req) ? next() : res.status(401).json({ error: 'No autorizado' }));

const safe = rel => {
  const base = path.resolve(config.serverDir);
  const p = path.resolve(base, rel || '.');
  if (p !== base && !p.startsWith(base + path.sep)) throw new Error('Ruta no permitida');
  return p;
};
const wrap = fn => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(400).json({ error: e.message }); } };

app.get('/api/status', (req, res) => res.json(getStatus()));
app.post('/api/start', async (req, res) => res.json(await startServer()));
app.post('/api/stop', (req, res) => res.json(stopServer()));
app.post('/api/kill', (req, res) => { killServer(); res.json({ ok: true }); });
app.post('/api/restart', (req, res) => {
  if (!proc) return startServer().then(r => res.json(r));
  const p = proc; stopServer();
  p.once('exit', () => setTimeout(startServer, 1500));
  res.json({ ok: true });
});
app.post('/api/command', (req, res) => res.json({ ok: sendCommand(String(req.body.command || '')) }));
app.post('/api/eula', wrap(async (req, res) => {
  await fsp.writeFile(safe('eula.txt'), 'eula=true\n'); needsEula = false;
  broadcast({ type: 'status', status: getStatus() }); res.json({ ok: true });
}));

// server.properties
app.get('/api/properties', (req, res) => res.json(readProps()));
app.put('/api/properties', wrap(async (req, res) => { writeProps(req.body || {}); pushStatusSoon(); res.json({ ok: true }); }));

// Archivos
app.get('/api/files', wrap(async (req, res) => {
  const dir = safe(req.query.path);
  await fsp.mkdir(dir, { recursive: true });
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const list = await Promise.all(entries.map(async e => {
    const st = await fsp.stat(path.join(dir, e.name)).catch(() => ({ size: 0, mtimeMs: 0 }));
    return { name: e.name, dir: e.isDirectory(), size: st.size, mtime: st.mtimeMs };
  }));
  list.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
  res.json(list);
}));
app.get('/api/file', wrap(async (req, res) => {
  const p = safe(req.query.path); const st = await fsp.stat(p);
  if (st.size > 5 * 1024 * 1024) throw new Error('Archivo demasiado grande para editar (máx. 5 MB)');
  res.json({ content: await fsp.readFile(p, 'utf8') });
}));
app.put('/api/file', wrap(async (req, res) => { await fsp.writeFile(safe(req.body.path), req.body.content ?? ''); pushStatusSoon(); res.json({ ok: true }); }));
app.delete('/api/file', wrap(async (req, res) => { await fsp.rm(safe(req.query.path), { recursive: true, force: true }); pushStatusSoon(); res.json({ ok: true }); }));
app.post('/api/rename', wrap(async (req, res) => { await fsp.rename(safe(req.body.from), safe(req.body.to)); pushStatusSoon(); res.json({ ok: true }); }));
app.post('/api/mkdir', wrap(async (req, res) => { await fsp.mkdir(safe(req.body.path), { recursive: true }); res.json({ ok: true }); }));
// Abrir una carpeta (o seleccionar un archivo) en el Explorador de Windows de este PC
app.post('/api/open-folder', wrap(async (req, res) => {
  const p = safe(req.body.path || '');
  if (!fs.existsSync(p)) { await fsp.mkdir(p, { recursive: true }); }
  const isFile = fs.statSync(p).isFile();
  if (process.platform === 'win32') spawn('explorer.exe', isFile ? ['/select,', p] : [p], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  else if (process.platform === 'darwin') spawn('open', isFile ? ['-R', p] : [p], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  else spawn('xdg-open', [isFile ? path.dirname(p) : p], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  res.json({ ok: true, path: p });
}));
// Código QR para abrir la app del celular
app.get('/api/qr', wrap(async (req, res) => {
  const QR = require('qrcode');
  const svg = await QR.toString(String(req.query.text || '').slice(0, 300), { type: 'svg', margin: 1, color: { dark: '#000000', light: '#ffffff' } });
  res.type('image/svg+xml').send(svg);
}));
app.get('/api/apk-info', (req, res) => {
  const p = findApk();
  if (!p) return res.json({ exists: false, project: path.join(__dirname, 'android-app') });
  const st = fs.statSync(p);
  res.json({ exists: true, size: st.size, date: st.mtimeMs, project: path.join(__dirname, 'android-app') });
});
app.get('/api/folder-path', wrap(async (req, res) => res.json({ path: safe(req.query.path || '') })));
app.get('/api/download', wrap(async (req, res) => res.download(safe(req.query.path))));

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      try {
        const dir = req.query.target === 'packs' ? PACKS_DIR : req.query.target === 'backups' ? BACKUP_DIR : safe(req.query.path);
        fs.mkdirSync(dir, { recursive: true }); cb(null, dir);
      } catch (e) { cb(e); }
    },
    filename: (req, file, cb) => cb(null, path.basename(Buffer.from(file.originalname, 'latin1').toString('utf8')))
  }),
  limits: { fileSize: 1024 * 1024 * 1024 }
});
app.post('/api/upload', upload.array('files'), (req, res) => { pushStatusSoon(); res.json({ ok: true, count: req.files.length }); });

// Texturas (resource packs)
app.get('/api/packs', wrap(async (req, res) => {
  const props = readProps();
  const files = (await fsp.readdir(PACKS_DIR)).filter(f => f.toLowerCase().endsWith('.zip'));
  res.json({
    active: props['resource-pack'] || '',
    required: props['require-resource-pack'] === 'true',
    packs: files.map(f => ({ name: f, size: fs.statSync(path.join(PACKS_DIR, f)).size }))
  });
}));
app.delete('/api/packs', wrap(async (req, res) => { await fsp.rm(path.join(PACKS_DIR, path.basename(req.query.name)), { force: true }); res.json({ ok: true }); }));
app.post('/api/packs/activate', wrap(async (req, res) => {
  const name = path.basename(req.body.name);
  const buf = await fsp.readFile(path.join(PACKS_DIR, name));
  const sha1 = crypto.createHash('sha1').update(buf).digest('hex');
  const host = config.publicAddress || lanIPs()[0] || 'localhost';
  const url = `http://${host}:${config.port}/packs/${encodeURIComponent(name)}`;
  writeProps({ 'resource-pack': url.replace(/:/g, '\\:'), 'resource-pack-sha1': sha1, 'require-resource-pack': req.body.required ? 'true' : 'false' });
  res.json({ ok: true, url, sha1 });
}));
app.post('/api/packs/deactivate', wrap(async (req, res) => { writeProps({ 'resource-pack': '', 'resource-pack-sha1': '', 'require-resource-pack': 'false' }); res.json({ ok: true }); }));

// Jugadores
// ---------- Coordenadas: posición de un jugador y lugares guardados ----------
function entityData(name, dataPath) {
  return new Promise(resolve => {
    if (!proc || state !== 'online') return resolve(null);
    const t = setTimeout(() => resolve(null), 3500);
    silentQuery(`data get entity ${name} ${dataPath}`, /has the following entity data|No entity was found|Found no elements|No player was found|not found/i, 3500, line => { clearTimeout(t); resolve(line); }, true);
  });
}
app.get('/api/player-pos', wrap(async (req, res) => {
  const name = String(req.query.name || '');
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) throw new Error('Nombre de jugador no válido');
  if (state !== 'online') throw new Error('El servidor no está en línea');
  const posLine = await entityData(name, 'Pos');
  const m = posLine && posLine.match(/\[\s*(-?[\d.E-]+)d?\s*,\s*(-?[\d.E-]+)d?\s*,\s*(-?[\d.E-]+)d?\s*\]/);
  if (!m) throw new Error(`No pude leer la posición de ${name}. ¿Está conectado?`);
  const dimLine = await entityData(name, 'Dimension');
  const d = dimLine && dimLine.match(/"([a-z0-9_.:\/-]+)"/);
  res.json({ x: Math.floor(Number(m[1])), y: Math.floor(Number(m[2])), z: Math.floor(Number(m[3])), dim: d ? d[1] : 'minecraft:overworld' });
}));
// ---------- Reparar objetos (funciona en cualquier versión) ----------
const REPAIR_INLINE = '{function:"minecraft:set_damage",damage:1.0}';
const OLD_SLOTS = ['weapon.mainhand', 'weapon.offhand', 'armor.head', 'armor.chest', 'armor.legs', 'armor.feet',
  ...Array.from({ length: 9 }, (_, i) => 'hotbar.' + i), ...Array.from({ length: 27 }, (_, i) => 'inventory.' + i)];
function packFormatFor(v) {
  const c = (a, b) => { const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; } return 0; };
  if (c(v, '1.17') < 0) return 6; if (c(v, '1.18') < 0) return 7; if (c(v, '1.18.2') < 0) return 8; if (c(v, '1.19') < 0) return 9;
  if (c(v, '1.19.4') < 0) return 10; if (c(v, '1.20') < 0) return 12; if (c(v, '1.20.2') < 0) return 15; if (c(v, '1.20.3') < 0) return 18; return 26;
}
// Datapack con el modificador "minepanel:repair" para versiones anteriores a la 1.20.5
function ensureRepairPack(mc) {
  const lvl = readProps()['level-name'] || 'world';
  const dir = path.join(config.serverDir, lvl, 'datapacks', 'minepanel');
  const file = path.join(dir, 'data', 'minepanel', 'item_modifiers', 'repair.json');
  if (fs.existsSync(file)) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fmt = packFormatFor(mc);
  fs.writeFileSync(path.join(dir, 'pack.mcmeta'), JSON.stringify({ pack: { pack_format: fmt, supported_formats: [4, 41], description: 'MinePanel: reparar objetos' } }, null, 2));
  fs.writeFileSync(file, JSON.stringify({ function: 'minecraft:set_damage', damage: 1.0 }, null, 2));
  return true;
}
const quietCmd = c => silentQuery(c, /^(?!.*has the following).*(?:slot|modif|Applied|No targets|has no item|no item|cannot|could not|not applicable|No entity|No player|Unknown|Incorrect|Expected)/i, 2500, () => {}, true);
app.post('/api/repair', wrap(async (req, res) => {
  if (state !== 'online') throw new Error('El servidor no está en línea');
  const target = String(req.body.target || '');
  if (!/^(@a|[A-Za-z0-9_]{1,16})$/.test(target)) throw new Error('Jugador no válido');
  const all = req.body.scope === 'all';
  const mc = (modcheck && modcheck.serverInfo().mc) || detectedVersion || '1.20.1';
  const modern = vcmp(mc, '1.20.5') >= 0;
  if (modern) {
    if (all) ['armor.*', 'weapon.offhand', 'container.*'].forEach(sl => quietCmd(`item modify entity ${target} ${sl} ${REPAIR_INLINE}`));
    else sendCommand(`item modify entity ${target} weapon.mainhand ${REPAIR_INLINE}`);
    return res.json({ ok: true, method: 'moderno', mc });
  }
  const created = ensureRepairPack(mc);
  const run = () => {
    if (all) OLD_SLOTS.forEach(sl => quietCmd(`item modify entity ${target} ${sl} minepanel:repair`));
    else sendCommand(`item modify entity ${target} weapon.mainhand minepanel:repair`);
  };
  if (created) {
    pushLog('[MinePanel] Instalé el datapack de reparación (solo la primera vez) y recargo los datapacks…');
    sendCommand('reload');
    const done = new Promise(r => { const fn = l => { if (/reload|Reloaded|Loaded \d+ (recipes|advancements)/i.test(l)) { lineListeners.delete(fn); r(); } }; lineListeners.add(fn); setTimeout(() => { lineListeners.delete(fn); r(); }, 15000); });
    await done;
    sendCommand('datapack enable "file/minepanel"');
    await new Promise(r => setTimeout(r, 800));
  }
  run();
  res.json({ ok: true, method: 'datapack', mc, firstTime: created });
}));

// Lugares favoritos: se guardan en la carpeta de CADA servidor y por mundo
const LOC_FILE = () => path.join(config.serverDir, '.minepanel-locations.json');
function readLocs() {
  let d = { worlds: {} }; try { d = JSON.parse(fs.readFileSync(LOC_FILE(), 'utf8')); } catch {}
  if (!d.worlds) d.worlds = {};
  const lvl = readProps()['level-name'] || 'world';
  // pasar los favoritos antiguos (guardados en la config) al servidor actual, una sola vez
  if (Array.isArray(config.savedLocations) && config.savedLocations.length) {
    d.worlds[lvl] = [...(d.worlds[lvl] || []), ...config.savedLocations.filter(o => !(d.worlds[lvl] || []).some(l => l.name === o.name))];
    delete config.savedLocations; saveConfig(); writeLocs(d);
  }
  return { d, lvl, list: d.worlds[lvl] || [] };
}
function writeLocs(d) { try { fs.writeFileSync(LOC_FILE(), JSON.stringify(d, null, 2)); } catch {} pushStatusSoon(); }
app.get('/api/locations', (req, res) => { const { list, lvl } = readLocs(); res.set('X-World', lvl); res.json(list); });
app.post('/api/locations', wrap(async (req, res) => {
  const { name, x, y, z, dim } = req.body || {};
  const n = String(name || '').trim().slice(0, 40);
  if (!n) throw new Error('Ponle un nombre al lugar');
  if (![x, y, z].every(v => /^-?\d+(\.\d+)?$/.test(String(v).trim()))) throw new Error('Las coordenadas deben ser números');
  const { d, lvl, list } = readLocs();
  const nl = list.filter(l => l.name.toLowerCase() !== n.toLowerCase());
  nl.push({ name: n, x: Math.round(Number(x)), y: Math.round(Number(y)), z: Math.round(Number(z)), dim: /^[a-z0-9_.:\/-]+$/.test(dim || '') ? dim : 'minecraft:overworld', saved: Date.now() });
  d.worlds[lvl] = nl; writeLocs(d); res.json(nl);
}));
app.delete('/api/locations', wrap(async (req, res) => {
  const { d, lvl, list } = readLocs();
  d.worlds[lvl] = list.filter(l => l.name !== req.query.name); writeLocs(d); res.json(d.worlds[lvl]);
}));

app.get('/api/players', wrap(async (req, res) => {
  const rd = async f => { try { return JSON.parse(await fsp.readFile(safe(f), 'utf8')); } catch { return []; } };
  res.json({
    online: [...players],
    whitelist: await rd('whitelist.json'), ops: await rd('ops.json'),
    banned: await rd('banned-players.json'), bannedIps: await rd('banned-ips.json')
  });
}));

// Autocompletado: datos del servidor, de los mods y de Minecraft
const VANILLA = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'vanilla.json'), 'utf8'));
let modCache = { key: '', data: null };
function scanMods() {
  const dir = path.join(config.serverDir, 'mods');
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith('.jar')); } catch {}
  const key = dir + '|' + files.map(f => { try { return f + fs.statSync(path.join(dir, f)).mtimeMs; } catch { return f; } }).join(',');
  if (modCache.key === key) return modCache.data;
  const items = new Set(), blocks = new Set(), entities = new Set(), mods = [];
  for (const f of files) {
    try {
      const zip = new AdmZip(path.join(dir, f));
      for (const e of zip.getEntries()) {
        const n = e.entryName; let m;
        if ((m = n.match(/^assets\/([^/]+)\/models\/item\/([^/]+)\.json$/))) items.add(m[1] + ':' + m[2]);
        else if ((m = n.match(/^assets\/([^/]+)\/blockstates\/([^/]+)\.json$/))) blocks.add(m[1] + ':' + m[2]);
        else if ((m = n.match(/^assets\/([^/]+)\/lang\/en_us\.json$/))) {
          try { for (const k of Object.keys(JSON.parse(e.getData().toString('utf8')))) { const em = k.match(/^entity\.([^.]+)\.([^.]+)$/); if (em) entities.add(em[1] + ':' + em[2]); } } catch {}
        }
      }
      mods.push(f);
    } catch {}
  }
  const data = { items: [...items].filter(i => !i.startsWith('minecraft:')), blocks: [...blocks].filter(i => !i.startsWith('minecraft:')), entities: [...entities].filter(i => !i.startsWith('minecraft:')), mods };
  modCache = { key, data };
  return data;
}
function readJsonList(f) { try { return JSON.parse(fs.readFileSync(path.join(config.serverDir, f), 'utf8')).map(x => x.name).filter(Boolean); } catch { return []; } }
app.get('/api/complete', (req, res) => {
  const mod = scanMods();
  const props = readProps();
  res.json({
    serverCommands,
    players: [...players],
    known: [...new Set([...readJsonList('usercache.json'), ...readJsonList('whitelist.json'), ...readJsonList('ops.json')])],
    items: [...VANILLA.items, ...mod.items], blocks: [...VANILLA.blocks, ...mod.blocks],
    entities: [...VANILLA.entities, ...mod.entities], effects: VANILLA.effects, enchantments: VANILLA.enchantments,
    biomes: VANILLA.biomes, particles: VANILLA.particles, mods: mod.mods, world: props['level-name'] || 'world'
  });
});
// Avisar al navegador cuando cambian whitelist / ops / baneos
let playerFilesStamp = '';
setInterval(() => {
  const stamp = ['whitelist.json', 'ops.json', 'banned-players.json', 'usercache.json'].map(f => { try { return fs.statSync(path.join(config.serverDir, f)).mtimeMs; } catch { return 0; } }).join('|');
  if (playerFilesStamp && stamp !== playerFilesStamp) broadcast({ type: 'players-changed' });
  playerFilesStamp = stamp;
}, 2000);

app_routes_orphan(app);
extras = require('./extras')(app, {
  config, saveConfig, broadcast: m => { broadcast(m); if (m.type === 'task' && m.task && m.task.state !== 'running') pushStatusSoon(); }, BACKUP_DIR, lineListeners, pushLog: l => pushLog(l),
  getState: () => state, sendCommand: c => sendCommand(c), readProps: () => readProps(), readPropsOf: d => readProps(d), writeProps
});
modcheck = require('./modcheck')(app, {
  config, broadcast: m => broadcast(m), pushLog: l => pushLog(l), runTask: (t, f) => extras.runTask(t, f), download: (...a) => extras.download(...a),
  getDetectedVersion: () => detectedVersion, detectSoftware
});
const vcmp = (a, b) => { const pa = String(a).split(/[.-]/).map(n => parseInt(n) || 0), pb = String(b).split(/[.-]/).map(n => parseInt(n) || 0); for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; } return 0; };
modrinth = require('./modrinth')(app, {
  config, saveConfig, pushLog: l => pushLog(l), lineListeners, getState: () => state, vcmp,
  runTask: (t, f) => extras.runTask(t, f), download: (...a) => extras.download(...a), setTask: p => extras.setTask(p),
  serverInfo: () => modcheck.serverInfo(), afterModsChanged: () => { broadcast({ type: 'mods-changed' }); pushStatusSoon(); }
});
require('./icons')(app, { config, vcmp, serverInfo: () => modcheck.serverInfo() });
require('./names')(app, { config, vcmp, serverInfo: () => modcheck.serverInfo() });
require('./moderation')(app, {
  config, vcmp, lineListeners, broadcast: m => broadcast(m), getState: () => state, getPlayers: () => players,
  sendCommand: c => sendCommand(c), rawCommand: c => { if (proc && state === 'online') proc.stdin.write(c + '\n'); }, silentQuery: (...a) => silentQuery(...a),
  mcVersion: () => (modcheck && modcheck.serverInfo().mc) || detectedVersion
});

// Ajustes del panel
app.get('/api/settings', (req, res) => { const { password, ...rest } = config; res.json(rest); });
app.put('/api/settings', (req, res) => {
  const allowed = Object.keys(DEFAULT_CONFIG);
  for (const k of allowed) if (k in req.body) {
    if (k === 'password' && !req.body.password) continue;
    config[k] = typeof DEFAULT_CONFIG[k] === 'number' ? Number(req.body[k]) : req.body[k];
  }
  saveConfig();
  pushStatusSoon();
  res.json({ ok: true });
});

// ---------- HTTP + WebSocket ----------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws, req) => {
  ws.authed = isAuthed(req);
  if (!ws.authed) return ws.close(4001, 'No autorizado');
  ws.send(JSON.stringify({ type: 'history', lines: logBuffer }));
  ws.send(JSON.stringify({ type: 'status', status: getStatus() }));
  ws.on('message', m => {
    try { const d = JSON.parse(m); if (d.type === 'command') sendCommand(String(d.command)); } catch {}
  });
});
setInterval(() => broadcast({ type: 'status', status: getStatus() }), 5000);

server.on('error', e => {
  if (e.code === 'EADDRINUSE') {
    console.log('\n==============================================');
    console.log('  ERROR: el puerto ' + config.port + ' ya está en uso.');
    console.log('  Probablemente hay OTRO MinePanel abierto (una versión anterior).');
    console.log('  Ciérralo: Administrador de tareas > Detalles > termina "node.exe",');
    console.log('  y vuelve a abrir INICIAR.bat.');
    console.log('==============================================\n');
  } else console.log('Error del panel: ' + e.message);
  process.exit(1);
});
server.listen(config.port, () => {
  console.log('==============================================');
  console.log('  MinePanel listo');
  console.log('  En este PC:   http://localhost:' + config.port);
  lanIPs().forEach(ip => console.log('  En tu red:    http://' + ip + ':' + config.port));
  console.log('  Carpeta del servidor: ' + config.serverDir);
  if (config.password === 'cambiar123') console.log('  ¡Cambia la contraseña en config.json o en Ajustes!');
  console.log('==============================================');
});
function shutdown() {
  if (!proc) return process.exit();
  pushLog('[MinePanel] Cerrando: apagando el servidor de Minecraft…');
  try { stopServer(); } catch {}
  proc.once('exit', () => process.exit());
  setTimeout(() => { killServer(); setTimeout(() => process.exit(), 500); }, 8000);
}
process.on('SIGINT', shutdown);
process.on('SIGHUP', shutdown);   // Windows: al cerrar la ventana negra
process.on('SIGBREAK', shutdown);
process.on('exit', () => { if (proc && process.platform === 'win32') { try { require('child_process').execSync(`taskkill /pid ${proc.pid} /T /F`, { windowsHide: true }); } catch {} } });
