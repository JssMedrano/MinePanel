// MinePanel - Comprobación de compatibilidad de mods/plugins y sugerencias (Modrinth)
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const AdmZip = require('adm-zip');

const UA = { 'User-Agent': 'MinePanel/1.0 (servidor local)', 'Content-Type': 'application/json' };
const MR = 'https://api.modrinth.com/v2';
const BASE_IDS = new Set(['minecraft', 'java', 'fabricloader', 'fabric-loader', 'forge', 'neoforge', 'quilt_loader', 'javafml', 'mixinextras']);

// ---------- versiones ----------
const nums = v => String(v).split('-')[0].split('+')[0].split('.').map(n => parseInt(n) || 0);
function vcmp(a, b) {
  const pa = nums(a), pb = nums(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d; }
  return 0;
}
// Fabric/Quilt: "~1.21.1", ">=1.20 <1.21", "1.21.x", "*", o lista (OR)
function fabricMatch(spec, v) {
  if (spec == null) return true;
  if (Array.isArray(spec)) return spec.length === 0 || spec.some(s => fabricMatch(s, v));
  spec = String(spec).trim();
  if (!spec || spec === '*') return true;
  return spec.split(/\s+/).every(part => {
    const m = part.match(/^(>=|<=|>|<|=|~|\^)?(.+)$/); if (!m) return true;
    const op = m[1] || '=', ver = m[2];
    if (/[xX*]/.test(ver)) {
      const pre = ver.replace(/\.?[xX*].*$/, ''); if (!pre) return true;
      const pp = nums(pre), pv = nums(v);
      return pp.every((n, i) => n === (pv[i] || 0));
    }
    const c = vcmp(v, ver), n = nums(ver);
    switch (op) {
      case '>=': return c >= 0; case '<=': return c <= 0; case '>': return c > 0; case '<': return c < 0;
      case '~': return c >= 0 && vcmp(v, `${n[0]}.${(n[1] || 0) + 1}`) < 0;
      case '^': return c >= 0 && vcmp(v, `${n[0] + 1}`) < 0;
      default: return c === 0;
    }
  });
}
// Forge/NeoForge (rangos Maven): "[1.20.1,1.21)", "[1.20.1]", "[1.20,)", "1.20.1"
function mavenMatch(range, v) {
  if (!range) return true;
  range = range.trim();
  if (!/^[\[(]/.test(range)) return vcmp(v, range) >= 0;
  const parts = range.match(/[\[(][^\])]*[\])]/g) || [];
  return parts.some(r => {
    const lo = r[0], hi = r[r.length - 1], inner = r.slice(1, -1);
    if (!inner.includes(',')) return vcmp(v, inner.trim()) === 0;
    const [a, b] = inner.split(',').map(s => s.trim());
    if (a && (lo === '[' ? vcmp(v, a) < 0 : vcmp(v, a) <= 0)) return false;
    if (b && (hi === ']' ? vcmp(v, b) > 0 : vcmp(v, b) >= 0)) return false;
    return true;
  });
}
// Texto legible de qué versión pide un mod
function describeRange(r) {
  if (!r) return '?';
  if (Array.isArray(r)) return r.join(' o ');
  return String(r);
}

// ---------- lectura de metadatos de un .jar ----------
function parseToml(txt) {
  const out = { mods: [], deps: [], loader: null };
  const lm = txt.match(/^\s*modLoader\s*=\s*"([^"]+)"/m); if (lm) out.loader = lm[1];
  const blocks = txt.split(/^\s*\[\[/m).slice(1);
  for (const b of blocks) {
    const head = b.slice(0, b.indexOf(']]'));
    const kv = {}; for (const m of b.matchAll(/^\s*(\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|(\w+))/gm)) kv[m[1]] = m[2] ?? m[3] ?? m[4];
    if (head.trim() === 'mods') out.mods.push(kv);
    else if (head.startsWith('dependencies')) {
      const required = kv.type ? kv.type.toLowerCase() === 'required' : kv.mandatory !== 'false';
      out.deps.push({ id: kv.modId, range: kv.versionRange, required, incompatible: kv.type && /incompatible/i.test(kv.type), side: (kv.side || 'BOTH').toUpperCase() });
    }
  }
  return out;
}
function readJarInfo(buf, name) {
  const zip = new AdmZip(buf);
  const get = n => { const e = zip.getEntry(n); return e ? e.getData().toString('utf8') : null; };
  const info = { file: name, name: name.replace(/\.jar(\.disabled)?$/i, ''), ids: [], provides: [], loaders: [], mc: null, mcKind: null, deps: [], clientOnly: false, version: null, nested: [] };
  // Fabric
  const fab = get('fabric.mod.json');
  if (fab) {
    try {
      const j = JSON.parse(fab.replace(/[\u0000-\u001f]+/g, ' '));
      info.loaders.push('fabric'); info.ids.push(j.id); info.name = j.name || j.id || info.name; info.version = j.version;
      (j.provides || []).forEach(p => info.provides.push(p));
      if (j.environment === 'client') info.clientOnly = true;
      if (j.environment === 'server') info.env = 'server'; else if (j.environment === '*' || !j.environment) info.env = 'both';
      const d = j.depends || {};
      if (d.minecraft != null) { info.mc = d.minecraft; info.mcKind = 'fabric'; }
      for (const [id, r] of Object.entries(d)) if (!BASE_IDS.has(id)) info.deps.push({ id, range: r, required: true, kind: 'fabric' });
      for (const [id] of Object.entries(j.breaks || {})) info.deps.push({ id, incompatible: true });
    } catch {}
  }
  // Quilt
  const qu = get('quilt.mod.json');
  if (qu) { try { const j = JSON.parse(qu); info.loaders.push('quilt'); const q = j.quilt_loader || {}; info.ids.push(q.id); info.name = (q.metadata && q.metadata.name) || q.id || info.name; } catch {} }
  // Forge / NeoForge
  for (const [file, loader] of [['META-INF/mods.toml', 'forge'], ['META-INF/neoforge.mods.toml', 'neoforge']]) {
    const t = get(file); if (!t) continue;
    const p = parseToml(t);
    info.loaders.push(loader);
    const dt = (t.match(/displayTest\s*=\s*"([A-Z_]+)"/) || [])[1];
    if (dt === 'IGNORE_ALL_VERSION' || dt === 'IGNORE_SERVER_VERSION') info.env = 'server'; else if (!info.env) info.env = 'both-maybe';
    if (p.mods[0]) { info.ids.push(...p.mods.map(m => m.modId)); if (!fab) { info.name = p.mods[0].displayName || p.mods[0].modId || info.name; info.version = p.mods[0].version; } }
    for (const d of p.deps) {
      if (!d.id) continue;
      if (d.id === 'minecraft') { if (!info.mc) { info.mc = d.range; info.mcKind = 'maven'; } continue; }
      if (BASE_IDS.has(d.id) || info.ids.includes(d.id)) continue;
      if (d.side === 'CLIENT' && d.required) continue;
      info.deps.push({ id: d.id, range: d.range, required: d.required, incompatible: d.incompatible, kind: 'maven' });
    }
  }
  // Bukkit / Paper
  const py = get('paper-plugin.yml') || get('plugin.yml');
  if (py) {
    info.loaders.push('bukkit'); info.env = 'server';
    const n = py.match(/^name:\s*['"]?([^'"\r\n]+)/m); if (n) info.name = n[1].trim();
    const a = py.match(/^api-version:\s*['"]?([\d.]+)/m); if (a) { info.mc = '>=' + a[1]; info.mcKind = 'fabric'; }
    const dep = py.match(/^depend:\s*\[([^\]]*)\]/m); if (dep) dep[1].split(',').map(s => s.trim().replace(/['"]/g, '')).filter(Boolean).forEach(id => info.deps.push({ id, required: true, kind: 'bukkit' }));
  }
  // Mods anidados (jar-in-jar): aportan IDs
  for (const e of zip.getEntries()) {
    if (/^META-INF\/(jars|jarjar)\/.+\.jar$/i.test(e.entryName)) {
      try { const sub = readJarInfo(e.getData(), path.basename(e.entryName)); info.provides.push(...sub.ids, ...sub.provides); } catch {}
    }
  }
  info.ids = info.ids.filter(Boolean);
  return info;
}

module.exports = function setupModCheck(app, ctx) {
  const { config } = ctx;
  const cache = new Map(); // ruta -> {key, info}
  const wrap = fn => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(400).json({ error: e.message }); } };

  // Versión de Minecraft y cargador del servidor
  function serverInfo() {
    const dir = config.serverDir;
    let meta = null; try { meta = JSON.parse(fs.readFileSync(path.join(dir, '.minepanel.json'), 'utf8')); } catch {}
    let mc = meta && meta.version, loader = meta && meta.type;
    if (!mc) {
      const fromLog = ctx.getDetectedVersion();
      if (fromLog) mc = fromLog;
      else {
        try {
          const z = new AdmZip(path.join(dir, config.jar));
          const v = z.getEntry('version.json'); if (v) mc = JSON.parse(v.getData().toString('utf8')).id;
        } catch {}
      }
    }
    if (!loader) {
      const s = ctx.detectSoftware().toLowerCase();
      loader = ['fabric', 'neoforge', 'forge', 'paper', 'purpur', 'spigot', 'quilt'].find(l => s.includes(l)) || (s.includes('modded') ? 'unknown' : 'vanilla');
    }
    const family = ['paper', 'purpur', 'spigot', 'bukkit'].includes(loader) ? 'bukkit' : loader;
    return { mc: mc || null, loader, family };
  }
  const LOADER_NAME = { fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt', bukkit: 'Paper/Spigot (plugin)', vanilla: 'Vanilla' };
  const MR_LOADERS = { fabric: ['fabric'], quilt: ['quilt', 'fabric'], forge: ['forge'], neoforge: ['neoforge'], bukkit: ['paper', 'spigot', 'bukkit', 'purpur'] };

  async function scanFolder(sub) {
    const dir = path.join(config.serverDir, sub);
    let files = []; try { files = (await fsp.readdir(dir)).filter(f => /\.jar$/i.test(f)); } catch {}
    const out = [];
    for (const f of files) {
      const p = path.join(dir, f);
      const st = await fsp.stat(p); const key = st.size + ':' + st.mtimeMs;
      const c = cache.get(p);
      if (c && c.key === key) { out.push(c.info); continue; }
      try {
        const buf = await fsp.readFile(p);
        const info = readJarInfo(buf, f);
        info.sha1 = crypto.createHash('sha1').update(buf).digest('hex');
        info.folder = sub;
        cache.set(p, { key, info }); out.push(info);
      } catch (e) { out.push({ file: f, name: f, folder: sub, ids: [], provides: [], loaders: [], deps: [], error: 'No se pudo leer el .jar' }); }
    }
    return out;
  }

  async function mrPost(url, body) { const r = await fetch(MR + url, { method: 'POST', headers: UA, body: JSON.stringify(body) }); if (!r.ok) throw new Error('Modrinth HTTP ' + r.status); return r.json(); }
  async function mrGet(url) { const r = await fetch(MR + url, { headers: UA }); if (r.status === 404) return null; if (!r.ok) throw new Error('Modrinth HTTP ' + r.status); return r.json(); }
  const pickFile = v => v && (v.files.find(f => f.primary) || v.files[0]);

  async function analyze(withSuggestions) {
    const srv = serverInfo();
    const mods = [...await scanFolder('mods'), ...await scanFolder('plugins')];
    const provided = new Set();
    mods.forEach(m => [...m.ids, ...m.provides].forEach(id => provided.add(id)));
    if (srv.family === 'fabric' || srv.family === 'quilt') provided.add('fabric'); // alias antiguo
    const missing = new Map();
    for (const m of mods) {
      const problems = [];
      if (m.error) problems.push({ level: 'bad', text: m.error });
      const isPluginFolder = m.folder === 'plugins';
      if (!m.loaders.length && !m.error) problems.push({ level: 'warn', text: 'No reconozco el tipo de este archivo (no tiene datos de mod ni de plugin)' });
      else if (m.loaders.length) {
        const fits = srv.family === 'unknown' || m.loaders.includes(srv.family) || (srv.family === 'quilt' && m.loaders.includes('fabric'));
        if (srv.family === 'vanilla') problems.push({ level: 'bad', text: 'Tu servidor es Vanilla y no carga mods ni plugins. Instala Fabric, Forge o Paper en "Versiones".' });
        else if (!fits) problems.push({ level: 'bad', text: `Es para ${m.loaders.map(l => LOADER_NAME[l] || l).join(' / ')}, pero tu servidor es ${LOADER_NAME[srv.family] || srv.loader}.` });
        else if (isPluginFolder && srv.family !== 'bukkit') problems.push({ level: 'warn', text: 'Está en /plugins pero tu servidor usa mods: muévelo a /mods.' });
        else if (!isPluginFolder && srv.family === 'bukkit') problems.push({ level: 'warn', text: 'Está en /mods pero Paper usa /plugins.' });
      }
      if (srv.mc && m.mc != null && m.loaders.length) {
        const ok = m.mcKind === 'maven' ? mavenMatch(m.mc, srv.mc) : fabricMatch(m.mc, srv.mc);
        if (!ok) problems.push({ level: 'bad', text: `Pide Minecraft ${describeRange(m.mc)} y tu servidor es ${srv.mc}.` });
      }
      if (m.clientOnly) problems.push({ level: 'bad', text: 'Es un mod solo para el cliente (el juego), no para el servidor. Puede impedir que arranque.' });
      for (const d of m.deps) {
        if (d.incompatible) { if (provided.has(d.id)) problems.push({ level: 'bad', text: `No es compatible con el mod "${d.id}" que tienes instalado.` }); continue; }
        if (!d.required || provided.has(d.id)) continue;
        if (!missing.has(d.id)) missing.set(d.id, { id: d.id, requiredBy: [] });
        missing.get(d.id).requiredBy.push(m.name);
        problems.push({ level: 'bad', text: `Necesita el mod "${d.id}", que no está instalado.` });
      }
      m.status = problems.some(p => p.level === 'bad') ? 'bad' : problems.length ? 'warn' : m.loaders.length ? 'ok' : 'unknown';
      m.problems = problems;
    }
    const result = { server: srv, mods: mods.map(({ sha1, provides, nested, ...m }) => ({ ...m, sha1 })), missing: [...missing.values()] };
    if (withSuggestions && srv.mc && MR_LOADERS[srv.family]) await addSuggestions(result, srv);
    return result;
  }

  // Sugerencias desde Modrinth
  async function addSuggestions(result, srv) {
    const loaders = MR_LOADERS[srv.family];
    const bad = result.mods.filter(m => m.status !== 'ok' && m.sha1 && !m.error && !m.clientOnly);
    try {
      if (bad.length) {
        const known = await mrPost('/version_files', { hashes: bad.map(m => m.sha1), algorithm: 'sha1' });
        const upd = await mrPost('/version_files/update', { hashes: bad.map(m => m.sha1), algorithm: 'sha1', loaders, game_versions: [srv.mc] });
        const projIds = [...new Set(Object.values(known).map(v => v.project_id))];
        const projs = projIds.length ? await mrGet('/projects?ids=' + encodeURIComponent(JSON.stringify(projIds))) : [];
        const pmap = Object.fromEntries((projs || []).map(p => [p.id, p]));
        for (const m of bad) {
          const k = known[m.sha1], u = upd[m.sha1];
          const proj = k && pmap[k.project_id];
          if (proj) m.page = `https://modrinth.com/${proj.project_type || 'mod'}/${proj.slug}`;
          if (u && (!k || u.id !== k.id)) {
            const f = pickFile(u);
            m.suggestion = { title: proj ? proj.title : m.name, version: u.version_number, url: f.url, filename: f.filename, size: f.size };
          } else if (k) m.noCompatible = true;
        }
      }
      for (const miss of result.missing) {
        const proj = await mrGet('/project/' + encodeURIComponent(miss.id)).catch(() => null);
        if (!proj) continue;
        miss.page = `https://modrinth.com/${proj.project_type || 'mod'}/${proj.slug}`;
        const vers = await mrGet(`/project/${proj.id}/version?loaders=${encodeURIComponent(JSON.stringify(loaders))}&game_versions=${encodeURIComponent(JSON.stringify([srv.mc]))}`);
        const v = (vers || []).find(x => x.version_type === 'release') || (vers || [])[0];
        if (v) { const f = pickFile(v); miss.suggestion = { title: proj.title, version: v.version_number, url: f.url, filename: f.filename, size: f.size }; }
      }
    } catch (e) { result.suggestError = 'No se pudo consultar Modrinth: ' + e.message; }
  }

  app.get('/api/mods/check', wrap(async (req, res) => res.json(await analyze(req.query.suggest === '1'))));

  // Descargar la versión sugerida (solo desde Modrinth)
  app.post('/api/mods/install-suggested', wrap(async (req, res) => {
    const { url, filename, replace, folder } = req.body;
    const u = new URL(url);
    if (u.hostname !== 'cdn.modrinth.com') throw new Error('Solo se permiten descargas de Modrinth');
    const sub = folder === 'plugins' ? 'plugins' : 'mods';
    const dir = path.join(config.serverDir, sub);
    res.json(ctx.runTask('Descargando ' + filename, async () => {
      await fsp.mkdir(dir, { recursive: true });
      await ctx.download(url, path.join(dir, path.basename(filename)), 'Descargando ' + path.basename(filename));
      if (replace && replace !== filename) {
        const old = path.join(dir, path.basename(replace));
        if (fs.existsSync(old)) await fsp.rename(old, old + '.disabled');
      }
      return `${filename} descargado${replace ? ' (la versión anterior quedó desactivada)' : ''}. Reinicia el servidor para aplicarlo.`;
    }));
  }));

  // Aviso automático al iniciar el servidor
  async function warnOnStart() {
    try {
      const r = await analyze(false);
      const bad = r.mods.filter(m => m.status === 'bad');
      if (bad.length) {
        ctx.pushLog(`[MinePanel] ⚠ ${bad.length} mod(s) con problemas de compatibilidad (mira la pestaña Mods):`);
        bad.slice(0, 15).forEach(m => ctx.pushLog(`[MinePanel]   • ${m.name}: ${m.problems.map(p => p.text).join(' ')}`));
        ctx.broadcast({ type: 'mods-warning', count: bad.length });
      }
    } catch {}
  }
  return { analyze, warnOnStart, serverInfo };
};
module.exports._test = { fabricMatch, mavenMatch, readJarInfo, parseToml };
