// MinePanel - Nombres de los ítems en español (los mismos que usa el juego)
// Lee los archivos de idioma de tu Minecraft instalado; si no están, los descarga una vez de Mojang
// y los guarda en data/lang. Los nombres de los mods salen de los archivos de idioma de cada mod.
const fs = require('fs');
const path = require('path');
const os = require('os');
const AdmZip = require('adm-zip');

const LANGS = ['es_mx', 'es_es', 'es_ar', 'es_cl', 'es_uy', 'es_ve', 'en_us'];

module.exports = function setup(app, ctx) {
  const { config } = ctx;
  const dataDir = path.join(__dirname, 'data', 'lang');
  let cache = { key: '', value: null };
  let building = null;

  const mcRoots = () => [config.minecraftDir, process.env.APPDATA && path.join(process.env.APPDATA, '.minecraft'),
    path.join(os.homedir(), '.minecraft'), path.join(os.homedir(), 'Library', 'Application Support', 'minecraft')].filter(Boolean);
  const readJSON = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };

  // 1) Desde tu Minecraft instalado (.minecraft/assets)
  function localLang(mc, lang) {
    for (const r of mcRoots()) {
      const idxDir = path.join(r, 'assets', 'indexes');
      let files = []; try { files = fs.readdirSync(idxDir).filter(f => f.endsWith('.json')); } catch { continue; }
      // primero el índice de la misma versión del servidor, luego los más nuevos
      const vj = mc && readJSON(path.join(r, 'versions', mc, mc + '.json'));
      const want = vj && vj.assetIndex && vj.assetIndex.id;
      files.sort((a, b) => { try { return fs.statSync(path.join(idxDir, b)).mtimeMs - fs.statSync(path.join(idxDir, a)).mtimeMs; } catch { return 0; } });
      if (want) files.sort((a, b) => (b === want + '.json') - (a === want + '.json'));
      for (const f of files) {
        const idx = readJSON(path.join(idxDir, f));
        const o = idx && idx.objects && idx.objects[`minecraft/lang/${lang}.json`];
        if (!o) continue;
        const j = readJSON(path.join(r, 'assets', 'objects', o.hash.slice(0, 2), o.hash));
        if (j) return j;
      }
    }
    return null;
  }

  // 2) Descargado de Mojang (una sola vez por versión e idioma)
  async function remoteLang(mc, lang) {
    const file = path.join(dataDir, `${mc}-${lang}.json`);
    const saved = readJSON(file); if (saved) return saved;
    try {
      const get = async u => { const r = await fetch(u, { headers: { 'User-Agent': 'MinePanel' } }); if (!r.ok) throw new Error(r.status); return r.json(); };
      const man = await get('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
      const v = man.versions.find(x => x.id === mc) || man.versions.find(x => x.id === man.latest.release);
      const vj = await get(v.url);
      const idx = await get(vj.assetIndex.url);
      const o = idx.objects[`minecraft/lang/${lang}.json`]; if (!o) return null;
      const j = await get(`https://resources.download.minecraft.net/${o.hash.slice(0, 2)}/${o.hash}`);
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(j));
      return j;
    } catch { return null; }
  }

  // Convierte claves como "item.minecraft.diamond" o "block.create.cogwheel" en { id: nombre }
  function addNames(out, json) {
    if (!json || typeof json !== 'object') return;
    const blocks = {}, items = {};
    for (const [k, v] of Object.entries(json)) {
      const m = k.match(/^(item|block)\.([a-z0-9_-]+)\.([a-z0-9_/]+)$/);
      if (!m || typeof v !== 'string' || !v.trim()) continue;
      const id = m[2] === 'minecraft' ? m[3] : `${m[2]}:${m[3]}`;
      (m[1] === 'item' ? items : blocks)[id] = v;
    }
    // cada archivo nuevo (el del idioma elegido) manda sobre el anterior; dentro de un archivo, el nombre del ítem manda sobre el del bloque
    Object.assign(out, blocks, items);
  }

  function modJars() {
    const out = [];
    for (const sub of ['mods']) {
      const dir = path.join(config.serverDir || '', sub);
      let files = []; try { files = fs.readdirSync(dir).filter(f => /\.jar$/i.test(f)); } catch {}
      for (const f of files) { try { out.push({ p: path.join(dir, f), m: fs.statSync(path.join(dir, f)).mtimeMs }); } catch {} }
    }
    return out;
  }

  async function build(lang) {
    const mc = (ctx.serverInfo && ctx.serverInfo().mc) || '';
    const jars = modJars();
    const key = [mc, lang, config.serverDir, ...jars.map(j => j.p + j.m)].join('|');
    if (cache.key === key && cache.value) return cache.value;
    const names = {}; let source = 'none';
    // juego base: primero en inglés como respaldo, luego el idioma pedido encima
    const base = localLang(mc, 'en_us') || null;
    addNames(names, base);
    let tr = null;
    for (const l of [lang, ...LANGS.filter(x => x !== lang && x.startsWith('es_'))]) {
      tr = localLang(mc, l); if (tr) { source = 'local:' + l; break; }
      tr = await remoteLang(mc, l); if (tr) { source = 'mojang:' + l; break; }
    }
    addNames(names, tr);
    // mods: su archivo de idioma en español, o en inglés si no traen
    for (const j of jars) {
      let z; try { z = new AdmZip(j.p); } catch { continue; }
      const byNs = {};
      for (const e of z.getEntries()) {
        const m = e.entryName.match(/^assets\/([^/]+)\/lang\/([a-z_]+)\.json$/i);
        if (m) (byNs[m[1]] = byNs[m[1]] || {})[m[2].toLowerCase()] = e;
      }
      for (const files of Object.values(byNs)) {
        const pick = [lang, ...LANGS.filter(x => x !== lang)].map(l => files[l]).filter(Boolean);
        for (const e of pick.reverse()) { try { addNames(names, JSON.parse(e.getData().toString('utf8').replace(/^﻿/, ''))); } catch {} }
      }
    }
    const value = { lang, source, mc, count: Object.keys(names).length, names };
    cache = { key, value };
    return value;
  }

  app.get('/api/itemnames', async (req, res) => {
    const lang = LANGS.includes(String(req.query.lang)) ? String(req.query.lang) : (config.itemLang || 'es_mx');
    try {
      if (!building) building = build(lang).finally(() => { building = null; });
      const v = await building;
      res.set('Cache-Control', 'no-cache').json(v);
    } catch (e) { res.json({ lang, source: 'error', names: {}, error: e.message }); }
  });
};
