// MinePanel - Imágenes de los ítems (de tus mods y de tu Minecraft instalado), servidas solo a tu panel
const fs = require('fs');
const path = require('path');
const os = require('os');
const AdmZip = require('adm-zip');

module.exports = function setup(app, ctx) {
  const { config } = ctx;
  const zips = new Map();        // ruta jar -> AdmZip
  const cache = new Map();       // id -> Buffer | null
  let nsIndex = { key: '', map: new Map() }; // namespace -> [rutas de jar]

  const openZip = p => { if (!zips.has(p)) { try { zips.set(p, new AdmZip(p)); } catch { zips.set(p, null); } } return zips.get(p); };

  // Índice: qué jar de /mods contiene cada namespace (assets/<ns>/...)
  function modIndex() {
    const dir = path.join(config.serverDir, 'mods');
    let files = []; try { files = fs.readdirSync(dir).filter(f => /\.jar$/i.test(f)); } catch {}
    const key = dir + files.map(f => { try { return f + fs.statSync(path.join(dir, f)).mtimeMs; } catch { return f; } }).join();
    if (nsIndex.key === key) return nsIndex.map;
    const map = new Map();
    for (const f of files) {
      const z = openZip(path.join(dir, f)); if (!z) continue;
      const seen = new Set();
      for (const e of z.getEntries()) { const m = e.entryName.match(/^assets\/([^/]+)\/textures\//); if (m && !seen.has(m[1])) { seen.add(m[1]); (map.get(m[1]) || map.set(m[1], []).get(m[1])).push(path.join(dir, f)); } }
    }
    nsIndex = { key, map }; cache.clear();
    return map;
  }

  // Tu Minecraft instalado (.minecraft/versions/<versión>/<versión>.jar): contiene las texturas normales
  let clientJar = { key: '', path: null };
  function findClientJar() {
    const mc = ctx.serverInfo().mc;
    const key = String(mc) + (config.minecraftDir || '');
    if (clientJar.key === key) return clientJar.path;
    const roots = [config.minecraftDir, process.env.APPDATA && path.join(process.env.APPDATA, '.minecraft'), path.join(os.homedir(), '.minecraft'),
      path.join(os.homedir(), 'Library', 'Application Support', 'minecraft')].filter(Boolean);
    let found = null;
    for (const r of roots) {
      const vdir = path.join(r, 'versions');
      let vers = []; try { vers = fs.readdirSync(vdir); } catch { continue; }
      const jarOf = v => { const j = path.join(vdir, v, v + '.jar'); return fs.existsSync(j) && fs.statSync(j).size > 5e6 ? j : null; };
      // primero la misma versión del servidor; si no, la más nueva que haya
      found = (mc && jarOf(mc)) || vers.filter(v => /^\d+\.\d+/.test(v)).sort((a, b) => ctx.vcmp(b, a)).map(jarOf).find(Boolean) || null;
      if (found) break;
    }
    clientJar = { key, path: found };
    return found;
  }

  function readJson(z, p) { const e = z.getEntry(p); if (!e) return null; try { return JSON.parse(e.getData().toString('utf8')); } catch { return null; } }
  const ref = (s, ns) => { const [n, p] = String(s).includes(':') ? String(s).split(':') : [ns, String(s)]; return { ns: n, p }; };

  // Busca la textura de un ítem siguiendo sus modelos
  function textureFor(z, ns, name) {
    const tex = (r) => { const e = z.getEntry(`assets/${r.ns}/textures/${r.p}.png`); return e ? e.getData() : null; };
    let direct = tex({ ns, p: 'item/' + name }); if (direct) return direct;
    // 1.21.4+: assets/<ns>/items/<name>.json apunta al modelo
    let modelRef = null;
    const def = readJson(z, `assets/${ns}/items/${name}.json`);
    if (def) { const m = JSON.stringify(def).match(/"model"\s*:\s*"([^"]+)"/); if (m) modelRef = ref(m[1], ns); }
    if (!modelRef) modelRef = { ns, p: 'item/' + name };
    for (let depth = 0; depth < 5 && modelRef; depth++) {
      const model = readJson(z, `assets/${modelRef.ns}/models/${modelRef.p}.json`);
      if (!model) break;
      const t = model.textures || {};
      const pick = t.layer0 || t.all || t.side || t.front || t.top || t.end || t.texture || t.cross || t.plant || t.particle || Object.values(t).find(v => typeof v === 'string' && !v.startsWith('#'));
      if (pick && !String(pick).startsWith('#')) { const b = tex(ref(pick, modelRef.ns)); if (b) return b; }
      modelRef = model.parent && !/builtin|generated|handheld/.test(model.parent) ? ref(model.parent, modelRef.ns) : null;
    }
    return tex({ ns, p: 'block/' + name }) || tex({ ns, p: 'block/' + name + '_side' }) || tex({ ns, p: 'block/' + name + '_top' }) || tex({ ns, p: 'block/' + name + '_front' });
  }

  function icon(id) {
    const [ns, name] = id.includes(':') ? id.split(':') : ['minecraft', id];
    if (!/^[a-z0-9_.-]+$/.test(ns) || !/^[a-z0-9_./-]+$/.test(name)) return null;
    const key = ns + ':' + name;
    if (cache.has(key)) return cache.get(key);
    let buf = null;
    const jars = ns === 'minecraft' ? [findClientJar()].filter(Boolean) : (modIndex().get(ns) || []);
    for (const j of jars) { const z = openZip(j); if (z && (buf = textureFor(z, ns, name))) break; }
    cache.set(key, buf);
    return buf;
  }

  app.get('/api/itemicon', (req, res) => {
    let buf = null;
    try { modIndex(); buf = icon(String(req.query.id || '').toLowerCase()); } catch {}
    if (!buf) return res.status(404).end();
    res.set('Cache-Control', 'private, max-age=86400').type('image/png').send(buf);
  });
  // ---------- logo de cada mod (miniatura) ----------
  const logoCache = new Map();
  function logoFromJar(jarPath) {
    const st = (() => { try { return fs.statSync(jarPath); } catch { return null; } })(); if (!st) return null;
    const key = jarPath + st.size + st.mtimeMs;
    if (logoCache.has(key)) return logoCache.get(key);
    let buf = null;
    try {
      const z = new AdmZip(jarPath);
      const get = n => { if (!n) return null; const e = z.getEntry(String(n).replace(/^\/+/, '')); return e ? e.getData() : null; };
      const fab = get('fabric.mod.json');
      if (fab) { try { const j = JSON.parse(fab.toString('utf8').replace(/[\u0000-\u001f]+/g, ' ')); let ic = j.icon; if (ic && typeof ic === 'object') ic = ic[Object.keys(ic).sort((a, b) => b - a)[0]]; buf = get(ic); } catch {} }
      if (!buf) { const q = get('quilt.mod.json'); if (q) { try { let ic = (JSON.parse(q.toString('utf8')).quilt_loader || {}).metadata?.icon; if (ic && typeof ic === 'object') ic = Object.values(ic).pop(); buf = get(ic); } catch {} } }
      if (!buf) for (const t of ['META-INF/mods.toml', 'META-INF/neoforge.mods.toml']) { const tx = get(t); const m = tx && tx.toString('utf8').match(/logoFile\s*=\s*"([^"]+)"/); if (m && (buf = get(m[1]))) break; }
      if (!buf) for (const n of ['pack.png', 'icon.png', 'logo.png']) if ((buf = get(n))) break;
      if (!buf) { const e = z.getEntries().find(e => /^assets\/[^/]+\/(icon|logo)\.png$/i.test(e.entryName)); if (e) buf = e.getData(); }
    } catch {}
    if (buf && !(buf[0] === 0x89 && buf[1] === 0x50)) buf = null; // solo PNG
    logoCache.set(key, buf);
    return buf;
  }
  app.get('/api/modicon', (req, res) => {
    let jar = null;
    if (req.query.file) {
      const folder = req.query.folder === 'plugins' ? 'plugins' : 'mods';
      jar = path.join(config.serverDir, folder, path.basename(String(req.query.file)));
    } else if (req.query.ns) {
      const jars = modIndex().get(String(req.query.ns)) || [];
      jar = jars.find(j => logoFromJar(j)) || jars[0];
    }
    const buf = jar ? logoFromJar(jar) : null;
    if (!buf) return res.status(404).end();
    res.set('Cache-Control', 'private, max-age=3600').type('image/png').send(buf);
  });

  app.get('/api/itemicon/info', (req, res) => {
    let jar = null; try { jar = findClientJar(); } catch {}
    res.json({ vanilla: !!jar, vanillaJar: jar, modNamespaces: [...modIndex().keys()] });
  });
};
