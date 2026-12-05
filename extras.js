// MinePanel - Versiones (descargar servidores) y Respaldos
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn, execFile } = require('child_process');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const archiver = require('archiver');
const extractZip = require('extract-zip');

const UA = { 'User-Agent': 'MinePanel/1.0 (servidor local)' };
const META_FILE = '.minepanel.json';

module.exports = function setup(app, ctx) {
  const { config, saveConfig, broadcast, BACKUP_DIR } = ctx;
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const SERVERS_DIR = path.join(__dirname, 'servidores');
  fs.mkdirSync(SERVERS_DIR, { recursive: true });
  if (!Array.isArray(config.knownDirs)) config.knownDirs = [];
  const remember = d => { d = path.resolve(d); if (!config.knownDirs.includes(d)) { config.knownDirs.push(d); saveConfig(); } };
  remember(config.serverDir);
  const inServers = d => path.resolve(d).startsWith(SERVERS_DIR + path.sep);

  // ---------------- Tareas con progreso ----------------
  let task = null; // {id,title,text,pct,state:'running'|'done'|'error'}
  const busy = () => !!(task && task.state === 'running');
  function setTask(patch) { task = { ...task, ...patch }; broadcast({ type: 'task', task }); }
  function runTask(title, fn) {
    if (busy()) throw new Error('Ya hay una tarea en curso: ' + task.title);
    task = { id: Date.now(), title, text: 'Preparando…', pct: 0, state: 'running' };
    broadcast({ type: 'task', task });
    (async () => {
      try { const msg = await fn(); setTask({ state: 'done', pct: 100, text: msg || 'Completado' }); }
      catch (e) { setTask({ state: 'error', text: e.message }); ctx.pushLog('[MinePanel] Error en "' + title + '": ' + e.message); }
    })();
    return task;
  }
  app.get('/api/task', (req, res) => res.json(task));

  const wrap = fn => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(400).json({ error: e.message }); } };

  // ---------------- Utilidades de red ----------------
  const cache = new Map();
  async function getJSON(url, ttl = 10 * 60 * 1000) {
    const c = cache.get(url);
    if (c && Date.now() - c.t < ttl) return c.v;
    let r;
    try { r = await fetch(url, { headers: UA }); } catch { throw new Error(`No pude conectar con ${new URL(url).host}. ¿Hay internet en este PC?`); }
    if (!r.ok) throw new Error(`No se pudo consultar ${new URL(url).host} (HTTP ${r.status})`);
    const v = await r.json(); cache.set(url, { t: Date.now(), v }); return v;
  }
  async function download(url, dest, label) {
    let r;
    try { r = await fetch(url, { headers: UA, redirect: 'follow' }); } catch { throw new Error(`No pude conectar con ${new URL(url).host} para descargar. ¿Hay internet en este PC?`); }
    if (!r.ok) throw new Error(`Error al descargar (HTTP ${r.status}): ${url}`);
    const total = Number(r.headers.get('content-length')) || 0;
    let got = 0, last = 0;
    const body = Readable.fromWeb(r.body);
    body.on('data', ch => {
      got += ch.length;
      if (Date.now() - last > 300) {
        last = Date.now();
        setTask({ text: `${label}: ${(got / 1048576).toFixed(1)} MB${total ? ' de ' + (total / 1048576).toFixed(1) + ' MB' : ''}`, pct: total ? Math.round(got / total * 90) : task.pct });
      }
    });
    await pipeline(body, fs.createWriteStream(dest));
  }
  const vcmp = (a, b) => {
    const pa = a.split(/[.-]/).map(n => parseInt(n) || 0), pb = b.split(/[.-]/).map(n => parseInt(n) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0);
    return 0;
  };
  const isStable = v => !/(pre|rc|snapshot|w\d|beta|alpha)/i.test(v);

  // ---------------- Listado de versiones ----------------
  const SOFTWARE = {
    vanilla: 'Vanilla', paper: 'Paper', purpur: 'Purpur', fabric: 'Fabric', forge: 'Forge'
  };
  async function listVersions(type, all) {
    switch (type) {
      case 'vanilla': {
        const m = await getJSON('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
        return m.versions.filter(v => all ? v.type === 'release' || v.type === 'snapshot' : v.type === 'release').map(v => v.id);
      }
      case 'paper': {
        const p = await getJSON('https://fill.papermc.io/v3/projects/paper');
        return Object.values(p.versions).flat().filter(v => all || isStable(v)).sort(vcmp);
      }
      case 'purpur': {
        const p = await getJSON('https://api.purpurmc.org/v2/purpur');
        return p.versions.slice().sort(vcmp);
      }
      case 'fabric': {
        const g = await getJSON('https://meta.fabricmc.net/v2/versions/game');
        return g.filter(v => all || v.stable).map(v => v.version);
      }
      case 'forge': {
        const p = await getJSON('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
        return [...new Set(Object.keys(p.promos).map(k => k.replace(/-(latest|recommended)$/, '')))].sort(vcmp);
      }
      default: throw new Error('Software desconocido');
    }
  }
  app.get('/api/versions', wrap(async (req, res) => res.json(await listVersions(req.query.type, req.query.all === '1'))));

  // Java: instalada y requerida
  function detectJava() {
    return new Promise(resolve => {
      execFile(config.javaPath || 'java', ['-version'], { timeout: 8000, windowsHide: true }, (err, out, errOut) => {
        const txt = (errOut || '') + (out || '');
        const m = txt.match(/version "(\d+)(?:\.(\d+))?/);
        if (!m) return resolve({ found: false });
        const major = m[1] === '1' ? Number(m[2]) : Number(m[1]);
        resolve({ found: true, major, raw: txt.split(/\r?\n/)[0] });
      });
    });
  }
  async function javaRequired(mcVersion) {
    try {
      const m = await getJSON('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
      const v = m.versions.find(x => x.id === mcVersion); if (!v) return null;
      const j = await getJSON(v.url, 24 * 3600 * 1000);
      return j.javaVersion ? j.javaVersion.majorVersion : 8;
    } catch { return null; }
  }
  app.get('/api/java', wrap(async (req, res) => {
    const installed = await detectJava();
    const required = req.query.version ? await javaRequired(req.query.version) : null;
    res.json({ installed, required });
  }));

  // Servidor actual y otros servidores (carpetas hermanas)
  function readMeta(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, META_FILE), 'utf8')); } catch { return null; } }
  function writeMeta(dir, meta) { fs.writeFileSync(path.join(dir, META_FILE), JSON.stringify(meta, null, 2)); }
  app.get('/api/instances', wrap(async (req, res) => {
    const cur = path.resolve(config.serverDir);
    let dirs = [];
    try { dirs = (await fsp.readdir(SERVERS_DIR, { withFileTypes: true })).filter(d => d.isDirectory()).map(d => path.join(SERVERS_DIR, d.name)); } catch {}
    dirs = [...new Set([cur, ...config.knownDirs.filter(d => fs.existsSync(d)), ...dirs])];
    const list = dirs.map(d => ({ dir: d, name: path.basename(d), current: d === cur, meta: readMeta(d), managed: inServers(d),
      hasWorld: fs.existsSync(path.join(d, (ctx.readPropsOf(d)['level-name'] || 'world'), 'level.dat')) }));
    res.json({ current: { dir: cur, meta: readMeta(cur) }, list, serversDir: SERVERS_DIR });
  }));
  const WORLD_FILES = ['server.properties', 'whitelist.json', 'ops.json', 'banned-players.json', 'banned-ips.json', 'usercache.json', 'eula.txt'];
  app.post('/api/instances/use', wrap(async (req, res) => {
    if (ctx.getState() !== 'offline') throw new Error('Detén el servidor antes de cambiar de versión');
    const dir = path.resolve(req.body.dir), cur = path.resolve(config.serverDir);
    if (!inServers(dir) && !config.knownDirs.includes(dir)) throw new Error('Carpeta no permitida');
    if (!fs.existsSync(dir)) throw new Error('No existe la carpeta');
    if (dir === cur) throw new Error('Esa versión ya está activa');
    res.json(runTask('Activando ' + path.basename(dir), async () => {
      if (req.body.copyWorld) {
        const lvl = ctx.readProps()['level-name'] || 'world';
        const worlds = [lvl, lvl + '_nether', lvl + '_the_end'].filter(w => fs.existsSync(path.join(cur, w)));
        if (worlds.length) {
          setTask({ text: 'Respaldo de seguridad de tu mundo…' });
          await makeBackup('world', 'antes-de-cambiar-version', true);
          let i = 0;
          for (const w of worlds) {
            setTask({ text: `Copiando ${w} a la nueva versión…`, pct: 50 + Math.round(++i / worlds.length * 40) });
            await fsp.rm(path.join(dir, w), { recursive: true, force: true });
            await fsp.cp(path.join(cur, w), path.join(dir, w), { recursive: true, filter: src => !src.endsWith('session.lock') });
          }
        }
        for (const f of WORLD_FILES) if (fs.existsSync(path.join(cur, f))) await fsp.copyFile(path.join(cur, f), path.join(dir, f));
      }
      remember(cur);
      const meta = readMeta(dir) || {};
      config.serverDir = dir;
      if (meta.jar) config.jar = meta.jar;
      config.startCommand = meta.startCommand || '';
      remember(dir); saveConfig();
      broadcast({ type: 'status-refresh' });
      return `Activado: ${meta.type ? meta.type + ' ' + meta.version : path.basename(dir)}${req.body.copyWorld ? ' con tu mundo' : ''}. Ya puedes iniciar el servidor.`;
    }));
  }));
  app.delete('/api/instances', wrap(async (req, res) => {
    const dir = path.resolve(req.query.dir);
    if (!inServers(dir)) throw new Error('Solo se pueden borrar versiones descargadas por el panel');
    if (dir === path.resolve(config.serverDir)) throw new Error('No puedes borrar la versión activa');
    await fsp.rm(dir, { recursive: true, force: true });
    res.json({ ok: true });
  }));

  // ---------------- Instalar un servidor ----------------
  app.post('/api/install', wrap(async (req, res) => {
    const { type, version, mode, folder, backupFirst, activate } = req.body;
    if (!SOFTWARE[type] || !version) throw new Error('Elige software y versión');
    if (ctx.getState() !== 'offline') throw new Error('Detén el servidor antes de instalar otra versión');
    let dir = path.resolve(config.serverDir);
    if (mode === 'new') {
      const name = String(folder || '').trim().replace(/[<>:"/\\|?*]/g, '');
      if (!name) throw new Error('Pon un nombre para la carpeta nueva');
      dir = path.join(SERVERS_DIR, name);
      if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error('La carpeta "' + name + '" ya existe y no está vacía');
    }
    res.json(runTask(`Instalando ${SOFTWARE[type]} ${version}`, async () => {
      await fsp.mkdir(dir, { recursive: true });
      if (mode !== 'new' && backupFirst && fs.existsSync(path.join(dir, 'server.properties'))) {
        setTask({ text: 'Creando respaldo de seguridad del servidor actual…' });
        await makeBackup('full', 'antes-de-cambiar-version', true);
      }
      const result = await installServer(type, version, dir);
      const meta = { type, version, jar: result.jar, startCommand: result.startCommand || '', installed: new Date().toISOString() };
      writeMeta(dir, meta);
      const act = mode !== 'new' || activate;
      if (act) { remember(config.serverDir); config.serverDir = dir; config.jar = meta.jar; config.startCommand = meta.startCommand; remember(dir); saveConfig(); }
      const req = await javaRequired(version), have = await detectJava();
      let msg = act ? `${SOFTWARE[type]} ${version} instalado y activado.` : `${SOFTWARE[type]} ${version} descargado. Actívalo en "Versiones descargadas".`;
      if (req && (!have.found || have.major < req)) msg += ` ⚠ Esta versión necesita Java ${req} y ${have.found ? 'tienes Java ' + have.major : 'no se encontró Java'}. Instálalo desde adoptium.net.`;
      ctx.pushLog('[MinePanel] ' + msg);
      broadcast({ type: 'status-refresh' });
      return msg;
    }));
  }));

  async function installServer(type, version, dir) {
    const jarPath = path.join(dir, 'server.jar');
    // quitar el server.jar anterior para no mezclar
    if (type !== 'forge') await fsp.rm(jarPath, { force: true });
    switch (type) {
      case 'vanilla': {
        setTask({ text: 'Buscando la versión en Mojang…' });
        const m = await getJSON('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
        const v = m.versions.find(x => x.id === version); if (!v) throw new Error('Versión no encontrada');
        const j = await getJSON(v.url, 24 * 3600 * 1000);
        if (!j.downloads || !j.downloads.server) throw new Error('Mojang no ofrece servidor para esta versión');
        await download(j.downloads.server.url, jarPath, 'Descargando servidor');
        return { jar: 'server.jar' };
      }
      case 'paper': {
        setTask({ text: 'Buscando la última compilación de Paper…' });
        const b = await getJSON(`https://fill.papermc.io/v3/projects/paper/versions/${encodeURIComponent(version)}/builds/latest`, 0);
        const d = b.downloads && (b.downloads['server:default'] || Object.values(b.downloads)[0]);
        if (!d) throw new Error('Paper no tiene descarga para esta versión');
        await download(d.url, jarPath, `Descargando Paper build ${b.id}`);
        return { jar: 'server.jar' };
      }
      case 'purpur': {
        await download(`https://api.purpurmc.org/v2/purpur/${encodeURIComponent(version)}/latest/download`, jarPath, 'Descargando Purpur');
        return { jar: 'server.jar' };
      }
      case 'fabric': {
        setTask({ text: 'Consultando Fabric…' });
        const loaders = await getJSON('https://meta.fabricmc.net/v2/versions/loader');
        const inst = await getJSON('https://meta.fabricmc.net/v2/versions/installer');
        const loader = (loaders.find(l => l.stable) || loaders[0]).version;
        const installer = (inst.find(i => i.stable) || inst[0]).version;
        await download(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(version)}/${loader}/${installer}/server/jar`, jarPath, `Descargando Fabric (loader ${loader})`);
        await fsp.mkdir(path.join(dir, 'mods'), { recursive: true });
        return { jar: 'server.jar' };
      }
      case 'forge': {
        setTask({ text: 'Consultando Forge…' });
        const p = await getJSON('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
        const build = p.promos[`${version}-recommended`] || p.promos[`${version}-latest`];
        if (!build) throw new Error('No hay Forge para esta versión');
        const full = `${version}-${build}`;
        const inst = path.join(dir, 'forge-installer.jar');
        await download(`https://maven.minecraftforge.net/net/minecraftforge/forge/${full}/forge-${full}-installer.jar`, inst, `Descargando instalador de Forge ${build}`);
        setTask({ text: 'Instalando Forge (descarga librerías, puede tardar varios minutos)…', pct: 92 });
        await new Promise((resolve, reject) => {
          const p2 = spawn(config.javaPath || 'java', ['-jar', 'forge-installer.jar', '--installServer'], { cwd: dir, windowsHide: true });
          let lastLine = '';
          const onData = d => { const l = d.toString().trim().split(/\r?\n/).pop(); if (l) { lastLine = l; setTask({ text: 'Forge: ' + l.slice(0, 140) }); } };
          p2.stdout.on('data', onData); p2.stderr.on('data', onData);
          p2.on('error', e => reject(new Error('No se pudo ejecutar Java: ' + e.message)));
          p2.on('exit', c => c === 0 ? resolve() : reject(new Error('El instalador de Forge falló: ' + lastLine)));
        });
        await fsp.rm(inst, { force: true }); await fsp.rm(path.join(dir, 'forge-installer.jar.log'), { force: true });
        await fsp.mkdir(path.join(dir, 'mods'), { recursive: true });
        const win = process.platform === 'win32';
        if (fs.existsSync(path.join(dir, win ? 'run.bat' : 'run.sh'))) {
          // Forge moderno: la RAM va en user_jvm_args.txt
          const argsFile = path.join(dir, 'user_jvm_args.txt');
          let txt = fs.existsSync(argsFile) ? fs.readFileSync(argsFile, 'utf8') : '';
          txt = txt.split(/\r?\n/).filter(l => !/^\s*-Xm[sx]/.test(l)).join('\n') + `\n-Xms${config.minRam}\n-Xmx${config.maxRam}\n`;
          fs.writeFileSync(argsFile, txt);
          if (win) { // quitar el "pause" final para que el panel controle el proceso
            const rb = path.join(dir, 'run.bat');
            fs.writeFileSync(rb, fs.readFileSync(rb, 'utf8').replace(/^\s*pause\s*$/gim, ''));
          }
          return { jar: 'server.jar', startCommand: win ? 'run.bat nogui' : 'sh run.sh nogui' };
        }
        const j = fs.readdirSync(dir).find(f => /^forge-.*\.jar$/i.test(f) && !/installer/i.test(f));
        if (!j) throw new Error('Forge se instaló pero no encuentro el .jar para arrancarlo');
        return { jar: j };
      }
    }
  }

  // ---------------- Respaldos ----------------
  function worldDirs() {
    const lvl = ctx.readProps()['level-name'] || 'world';
    return [lvl, lvl + '_nether', lvl + '_the_end'].filter(d => fs.existsSync(path.join(config.serverDir, d)));
  }
  const EXCLUDE_FULL = new Set(['logs', 'crash-reports', 'cache', 'debug', '.minepanel-restaurando']);
  async function walkSize(p) {
    let total = 0;
    const st = await fsp.stat(p).catch(() => null); if (!st) return 0;
    if (!st.isDirectory()) return st.size;
    for (const e of await fsp.readdir(p)) total += await walkSize(path.join(p, e));
    return total;
  }
  function waitForLine(re, ms) {
    return new Promise(resolve => {
      const fn = l => { if (re.test(l)) { ctx.lineListeners.delete(fn); clearTimeout(t); resolve(true); } };
      const t = setTimeout(() => { ctx.lineListeners.delete(fn); resolve(false); }, ms);
      ctx.lineListeners.add(fn);
    });
  }
  async function makeBackup(kind, label, inTask) {
    const dir = path.resolve(config.serverDir);
    if (!fs.existsSync(dir)) throw new Error('No existe la carpeta del servidor');
    const meta = readMeta(dir) || {};
    const entries = kind === 'world' ? worldDirs() : (await fsp.readdir(dir)).filter(e => !EXCLUDE_FULL.has(e));
    if (!entries.length) throw new Error(kind === 'world' ? 'Todavía no hay mundo que respaldar (inicia el servidor una vez)' : 'La carpeta del servidor está vacía');
    const online = ctx.getState() === 'online';
    if (online) {
      setTask({ text: 'Guardando el mundo…' });
      ctx.sendCommand('save-off');
      const saved = waitForLine(/Saved the game|Saved the world|ThreadedAnvilChunkStorage.*All dimensions are saved/i, 20000);
      ctx.sendCommand('save-all flush');
      await saved;
    }
    try {
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const ver = meta.type ? `${meta.type}-${meta.version}` : 'servidor';
      const name = `${stamp}_${kind}_${ver}${label ? '_' + label : ''}.zip`.replace(/[<>:"/\\|?*\s]/g, '_');
      const dest = path.join(BACKUP_DIR, name);
      let total = 0; for (const e of entries) total += await walkSize(path.join(dir, e));
      await new Promise((resolve, reject) => {
        const out = fs.createWriteStream(dest);
        const zip = archiver('zip', { zlib: { level: 5 } });
        out.on('close', resolve); zip.on('error', reject); zip.on('warning', () => {});
        let last = 0;
        zip.on('progress', p => {
          if (Date.now() - last < 300) return; last = Date.now();
          setTask({ text: `Comprimiendo ${kind === 'world' ? 'mundo' : 'servidor'}: ${(p.fs.processedBytes / 1048576).toFixed(0)} de ${(total / 1048576).toFixed(0)} MB`, pct: total ? Math.round(p.fs.processedBytes / total * 100) : 50 });
        });
        zip.pipe(out);
        zip.append(JSON.stringify({ kind, created: new Date().toISOString(), server: meta, levelName: ctx.readProps()['level-name'] || 'world', entries }, null, 2), { name: 'minepanel-backup.json' });
        for (const e of entries) {
          const full = path.join(dir, e);
          if (fs.statSync(full).isDirectory()) zip.glob('**/*', { cwd: full, dot: true, ignore: ['session.lock'] }, { prefix: e });
          else zip.file(full, { name: e });
        }
        zip.finalize();
      });
      return name;
    } finally {
      if (online && ctx.getState() === 'online') ctx.sendCommand('save-on');
    }
  }
  function pruneAuto() {
    const keep = Math.max(1, Number(config.keepBackups) || 10);
    const autos = fs.readdirSync(BACKUP_DIR).filter(f => f.includes('_automatico')).sort();
    autos.slice(0, Math.max(0, autos.length - keep)).forEach(f => fs.rmSync(path.join(BACKUP_DIR, f), { force: true }));
  }

  app.get('/api/backups', wrap(async (req, res) => {
    const files = (await fsp.readdir(BACKUP_DIR)).filter(f => f.toLowerCase().endsWith('.zip'));
    const list = files.map(f => {
      const st = fs.statSync(path.join(BACKUP_DIR, f));
      const kind = /_full_/.test(f) ? 'full' : /_world_/.test(f) ? 'world' : 'subido';
      return { name: f, size: st.size, date: st.mtimeMs, kind, auto: f.includes('_automatico') };
    }).sort((a, b) => b.date - a.date);
    res.json({ list, autoBackupHours: config.autoBackupHours || 0, keepBackups: config.keepBackups || 10, dir: BACKUP_DIR });
  }));
  app.post('/api/backups', wrap(async (req, res) => {
    const kind = req.body.kind === 'full' ? 'full' : 'world';
    const label = String(req.body.label || '').trim().slice(0, 40);
    res.json(runTask(kind === 'full' ? 'Respaldo completo' : 'Respaldo del mundo', async () => {
      const n = await makeBackup(kind, label, true);
      return 'Respaldo creado: ' + n;
    }));
  }));
  app.delete('/api/backups', wrap(async (req, res) => { await fsp.rm(path.join(BACKUP_DIR, path.basename(req.query.name)), { force: true }); res.json({ ok: true }); }));
  app.get('/api/backups/download', wrap(async (req, res) => res.download(path.join(BACKUP_DIR, path.basename(req.query.name)))));
  app.put('/api/backups/settings', wrap(async (req, res) => {
    config.autoBackupHours = Math.max(0, Number(req.body.autoBackupHours) || 0);
    config.keepBackups = Math.max(1, Number(req.body.keepBackups) || 10);
    saveConfig(); res.json({ ok: true });
  }));

  app.post('/api/backups/restore', wrap(async (req, res) => {
    if (ctx.getState() !== 'offline') throw new Error('Detén el servidor antes de restaurar un respaldo');
    const name = path.basename(req.body.name);
    const zipPath = path.join(BACKUP_DIR, name);
    if (!fs.existsSync(zipPath)) throw new Error('No existe ese respaldo');
    res.json(runTask('Restaurando ' + name, async () => {
      const dir = path.resolve(config.serverDir);
      if (req.body.safety !== false && fs.existsSync(dir) && worldDirs().length) {
        setTask({ text: 'Respaldo de seguridad del mundo actual…' });
        await makeBackup('world', 'antes-de-restaurar', true);
      }
      const tmp = path.join(dir, '.minepanel-restaurando');
      await fsp.rm(tmp, { recursive: true, force: true });
      setTask({ text: 'Descomprimiendo…', pct: 30 });
      let n = 0;
      await extractZip(zipPath, { dir: tmp, onEntry: () => { if (++n % 200 === 0) setTask({ text: `Descomprimiendo… ${n} archivos` }); } });
      let meta = null; try { meta = JSON.parse(await fsp.readFile(path.join(tmp, 'minepanel-backup.json'), 'utf8')); } catch {}
      await fsp.rm(path.join(tmp, 'minepanel-backup.json'), { force: true });
      setTask({ text: 'Colocando archivos…', pct: 80 });
      await fsp.mkdir(dir, { recursive: true });
      const move = async (from, to) => { await fsp.rm(to, { recursive: true, force: true }); await fsp.rename(from, to); };
      if (meta && meta.kind === 'full') {
        for (const e of await fsp.readdir(dir)) if (!EXCLUDE_FULL.has(e)) await fsp.rm(path.join(dir, e), { recursive: true, force: true });
        for (const e of await fsp.readdir(tmp)) await move(path.join(tmp, e), path.join(dir, e));
        const m2 = readMeta(dir);
        if (m2) { if (m2.jar) config.jar = m2.jar; config.startCommand = m2.startCommand || ''; saveConfig(); }
      } else {
        // Mundo: la raíz tiene level.dat, o carpetas que lo contienen
        let worlds = [];
        if (fs.existsSync(path.join(tmp, 'level.dat'))) {
          const lvl = ctx.readProps()['level-name'] || 'world';
          const tmp2 = path.join(dir, '.minepanel-restaurando-w'); await fsp.rm(tmp2, { recursive: true, force: true });
          await fsp.rename(tmp, tmp2); await fsp.mkdir(tmp); await fsp.rename(tmp2, path.join(tmp, lvl));
          worlds = [lvl];
        } else {
          worlds = (await fsp.readdir(tmp)).filter(e => fs.existsSync(path.join(tmp, e, 'level.dat')) || /_(nether|the_end)$/.test(e));
        }
        if (!worlds.length) throw new Error('El .zip no contiene ningún mundo (no encuentro level.dat)');
        for (const w of worlds) await move(path.join(tmp, w), path.join(dir, w));
        const main = worlds.find(w => !/_(nether|the_end)$/.test(w));
        if (main && main !== (ctx.readProps()['level-name'] || 'world')) ctx.writeProps({ 'level-name': main });
      }
      await fsp.rm(tmp, { recursive: true, force: true });
      return 'Respaldo restaurado. Ya puedes iniciar el servidor.';
    }));
  }));

  // ---------------- Resetear el mundo ----------------
  app.post('/api/world/reset', wrap(async (req, res) => {
    if (ctx.getState() !== 'offline') throw new Error('Detén el servidor antes de resetear el mundo');
    if (req.body.confirm !== 'RESETEAR') throw new Error('Confirmación incorrecta');
    const seed = String(req.body.seed || '').trim();
    res.json(runTask('Reseteando el mundo', async () => {
      const dir = path.resolve(config.serverDir);
      const worlds = worldDirs();
      let backupName = null;
      if (req.body.backup !== false && worlds.length) {
        setTask({ text: 'Respaldo del mundo actual antes de borrarlo…' });
        backupName = await makeBackup('world', 'antes-de-resetear', true);
      }
      setTask({ text: 'Borrando el mundo…', pct: 90 });
      for (const w of worlds) await fsp.rm(path.join(dir, w), { recursive: true, force: true });
      const changes = { 'level-seed': seed };
      if (req.body.levelType) changes['level-type'] = req.body.levelType;
      ctx.writeProps(changes);
      // los favoritos de ese mundo ya no sirven: se borran
      try {
        const lf = path.join(dir, '.minepanel-locations.json');
        const d = JSON.parse(fs.readFileSync(lf, 'utf8')); const lvl = ctx.readProps()['level-name'] || 'world';
        if (d.worlds && d.worlds[lvl]) { delete d.worlds[lvl]; fs.writeFileSync(lf, JSON.stringify(d, null, 2)); }
      } catch {}
      ctx.pushLog(`[MinePanel] Mundo reseteado${seed ? ' con la semilla ' + seed : ' (semilla aleatoria)'}. Se creará uno nuevo al iniciar el servidor.`);
      return `Mundo borrado${backupName ? ' (respaldo guardado: ' + backupName + ')' : ''}. Inicia el servidor para generar el mundo nuevo.`;
    }));
  }));

  // Respaldos automáticos
  let lastAuto = Date.now();
  setInterval(() => {
    const h = Number(config.autoBackupHours) || 0;
    if (!h || busy() || ctx.getState() !== 'online') return;
    if (Date.now() - lastAuto < h * 3600 * 1000) return;
    lastAuto = Date.now();
    try { runTask('Respaldo automático', async () => { const n = await makeBackup('world', 'automatico', true); pruneAuto(); return 'Respaldo automático: ' + n; }); } catch {}
  }, 60 * 1000);

  return { busy, runTask, download, setTask };
};
