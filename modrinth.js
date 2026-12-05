// MinePanel - Buscador de Modrinth (instalar / quitar con un clic) y juego desde móvil (Geyser + Floodgate)
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');

const MR = 'https://api.modrinth.com/v2';
const UA = { 'User-Agent': 'MinePanel/1.0 (servidor local)', 'Content-Type': 'application/json' };
const MANIFEST = '.minepanel-mods.json';

module.exports = function setup(app, ctx) {
  const { config } = ctx;
  const wrap = fn => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(400).json({ error: e.message }); } };
  async function mr(url, opts = {}) {
    let r;
    try { r = await fetch(MR + url, { headers: UA, ...opts }); } catch { throw new Error('No pude conectar con Modrinth. ¿Hay internet en este PC?'); }
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('Modrinth respondió con error ' + r.status);
    return r.json();
  }
  const enc = o => encodeURIComponent(JSON.stringify(o));

  // ---------- servidor ----------
  const LOADERS = { fabric: ['fabric'], quilt: ['quilt', 'fabric'], forge: ['forge'], neoforge: ['neoforge'], bukkit: ['paper', 'purpur', 'spigot', 'bukkit'] };
  function srv() {
    const s = ctx.serverInfo();
    const loaders = LOADERS[s.family];
    return { ...s, loaders, folder: s.family === 'bukkit' ? 'plugins' : 'mods', kind: s.family === 'bukkit' ? 'plugin' : 'mod' };
  }
  function requireModdable(s) {
    if (!s.loaders) throw new Error(s.family === 'vanilla' ? 'Tu servidor es Vanilla y no admite mods ni plugins. Activa Fabric, Forge o Paper en "Versiones".' : 'No sé qué tipo de servidor tienes. Instálalo desde "Versiones".');
    if (!s.mc) throw new Error('No conozco la versión de Minecraft del servidor. Inícialo una vez y vuelve a intentarlo.');
  }

  // ---------- qué hay instalado (por proyecto de Modrinth) ----------
  function readManifest(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), 'utf8')); } catch { return {}; } }
  function writeManifest(dir, m) { fs.writeFileSync(path.join(dir, MANIFEST), JSON.stringify(m, null, 2)); }
  const hashCache = new Map();
  async function installed() {
    const s = srv();
    const dir = path.join(config.serverDir, s.folder);
    let files = []; try { files = (await fsp.readdir(dir)).filter(f => /\.jar$/i.test(f)); } catch {}
    const man = readManifest(dir);
    const map = {}; // projectId -> {file, title, version}
    const unknown = [];
    for (const f of files) {
      if (man[f] && man[f].projectId) { map[man[f].projectId] = { file: f, ...man[f] }; continue; }
      const p = path.join(dir, f), st = await fsp.stat(p), key = p + st.size + st.mtimeMs;
      let h = hashCache.get(key);
      if (!h) { h = crypto.createHash('sha1').update(await fsp.readFile(p)).digest('hex'); hashCache.set(key, h); }
      unknown.push({ f, h });
    }
    if (unknown.length) {
      try {
        const res = await mr('/version_files', { method: 'POST', body: JSON.stringify({ hashes: unknown.map(u => u.h), algorithm: 'sha1' }) });
        for (const u of unknown) {
          const v = res && res[u.h];
          if (v) { man[u.f] = { projectId: v.project_id, versionId: v.id, version: v.version_number }; map[v.project_id] = { file: u.f, ...man[u.f] }; }
        }
        writeManifest(dir, man);
      } catch {}
    }
    return { map, dir, folder: s.folder };
  }

  // ---------- elegir versión e instalar con dependencias ----------
  async function compatibleVersion(project, s) {
    const vers = await mr(`/project/${encodeURIComponent(project)}/version?loaders=${enc(s.loaders)}&game_versions=${enc([s.mc])}`);
    if (!vers || !vers.length) return null;
    return vers.find(v => v.version_type === 'release') || vers[0];
  }
  function checkVersion(v, s) {
    const loaderOk = v.loaders.some(l => s.loaders.includes(l));
    const mcOk = v.game_versions.includes(s.mc);
    if (loaderOk && mcOk) return null;
    const parts = [];
    if (!loaderOk) parts.push(`es para ${v.loaders.join('/')} y tu servidor es ${s.loader}`);
    if (!mcOk) parts.push(`es para Minecraft ${v.game_versions.slice(-4).join(', ')} y tu servidor es ${s.mc}`);
    return 'Esta versión ' + parts.join(', y ') + '.';
  }
  async function installVersion(v, s, inst, title, seen = new Set()) {
    if (seen.has(v.project_id)) return [];
    seen.add(v.project_id);
    const done = [];
    // dependencias obligatorias primero
    for (const d of v.dependencies || []) {
      if (d.dependency_type !== 'required') continue;
      const pid = d.project_id || (d.version_id && (await mr('/version/' + d.version_id) || {}).project_id);
      if (!pid || inst.map[pid] || seen.has(pid)) continue;
      const dv = d.version_id ? await mr('/version/' + d.version_id) : null;
      const use = dv && !checkVersion(dv, s) ? dv : await compatibleVersion(pid, s);
      const dp = await mr('/project/' + pid);
      if (!use) throw new Error(`Necesita "${dp ? dp.title : pid}", pero no tiene versión para ${s.loader} ${s.mc}.`);
      done.push(...await installVersion(use, s, inst, dp ? dp.title : pid, seen));
    }
    const file = v.files.find(f => f.primary) || v.files[0];
    ctx.setTask({ text: `Descargando ${title} ${v.version_number}…` });
    await fsp.mkdir(inst.dir, { recursive: true });
    // quitar versión anterior del mismo proyecto
    const prev = inst.map[v.project_id];
    if (prev && prev.file !== file.filename) await fsp.rm(path.join(inst.dir, prev.file), { force: true });
    await ctx.download(file.url, path.join(inst.dir, file.filename), 'Descargando ' + title);
    const man = readManifest(inst.dir);
    if (prev) delete man[prev.file];
    man[file.filename] = { projectId: v.project_id, versionId: v.id, version: v.version_number, title };
    writeManifest(inst.dir, man);
    inst.map[v.project_id] = { file: file.filename, ...man[file.filename] };
    done.push(`${title} ${v.version_number}`);
    return done;
  }
  async function installProject(project, versionRef, s) {
    const p = await mr('/project/' + encodeURIComponent(project));
    if (!p) throw new Error('No encontré ese proyecto en Modrinth');
    let v;
    if (versionRef) {
      v = await mr(`/project/${encodeURIComponent(project)}/version/${encodeURIComponent(versionRef)}`);
      if (!v) throw new Error('No encontré esa versión');
      const bad = checkVersion(v, s); if (bad) throw new Error(bad);
    } else {
      v = await compatibleVersion(p.id, s);
      if (!v) throw new Error(`"${p.title}" no tiene versión para ${s.loader} ${s.mc}.`);
    }
    const inst = await installed();
    return installVersion(v, s, inst, p.title);
  }

  // ---------- API del buscador ----------
  app.get('/api/mr/search', wrap(async (req, res) => {
    const s = srv(); requireModdable(s);
    const facets = [s.loaders.map(l => 'categories:' + l), ['versions:' + s.mc], ['project_type:' + s.kind], ['server_side:required', 'server_side:optional']];
    const index = ['relevance', 'downloads', 'follows', 'newest', 'updated'].includes(req.query.sort) ? req.query.sort : 'relevance';
    const r = await mr(`/search?limit=20&offset=${Number(req.query.offset) || 0}&index=${index}&query=${encodeURIComponent(req.query.q || '')}&facets=${enc(facets)}`);
    const inst = await installed();
    res.json({ server: { loader: s.loader, mc: s.mc, kind: s.kind }, total: r.total_hits, hits: r.hits.map(h => ({
      id: h.project_id, slug: h.slug, title: h.title, description: h.description, icon: h.icon_url, downloads: h.downloads, author: h.author,
      categories: h.display_categories, clientSide: h.client_side, serverSide: h.server_side, installed: inst.map[h.project_id] ? inst.map[h.project_id].file : null
    })) });
  }));
  app.get('/api/mr/installed', wrap(async (req, res) => {
    const s = srv(); if (!s.loaders) return res.json({});
    res.json((await installed()).map);
  }));
  // Pegar un enlace de Modrinth (proyecto o versión concreta)
  app.get('/api/mr/resolve', wrap(async (req, res) => {
    const s = srv(); requireModdable(s);
    const m = String(req.query.url || '').match(/modrinth\.com\/(?:mod|plugin|datapack|project)\/([^/?#]+)(?:\/version\/([^/?#]+))?/i);
    const slug = m ? m[1] : String(req.query.url || '').trim();
    if (!slug) throw new Error('Pega un enlace de modrinth.com');
    const p = await mr('/project/' + encodeURIComponent(slug));
    if (!p) throw new Error('No encontré ese mod en Modrinth');
    let requested = null, problem = null;
    if (m && m[2]) {
      requested = await mr(`/project/${p.id}/version/${encodeURIComponent(m[2])}`);
      if (requested) problem = checkVersion(requested, s);
    }
    const best = await compatibleVersion(p.id, s);
    if (p.server_side === 'unsupported') problem = 'Este mod es solo para el cliente (el juego), no sirve en el servidor.';
    const inst = await installed();
    res.json({
      server: { loader: s.loader, mc: s.mc }, project: { id: p.id, slug: p.slug, title: p.title, description: p.description, icon: p.icon_url, serverSide: p.server_side, clientSide: p.client_side },
      requested: requested && { id: requested.id, number: requested.version_number, loaders: requested.loaders, mc: requested.game_versions },
      problem, compatible: best && { id: best.id, number: best.version_number }, installed: inst.map[p.id] ? inst.map[p.id].file : null
    });
  }));
  app.post('/api/mr/install', wrap(async (req, res) => {
    const s = srv(); requireModdable(s);
    const { project, version, title } = req.body;
    res.json(ctx.runTask('Instalando ' + (title || project), async () => {
      const done = await installProject(project, version, s);
      ctx.afterModsChanged();
      return `Instalado: ${done.join(', ')}. Reinicia el servidor para usarlo.`;
    }));
  }));
  app.post('/api/mr/remove', wrap(async (req, res) => {
    const inst = await installed();
    const it = inst.map[req.body.project]; if (!it) throw new Error('No está instalado');
    await fsp.rm(path.join(inst.dir, it.file), { force: true });
    const man = readManifest(inst.dir); delete man[it.file]; writeManifest(inst.dir, man);
    ctx.afterModsChanged();
    res.json({ ok: true, file: it.file });
  }));

  // ¿Quién tiene que instalar cada mod? (servidor / jugadores)
  const sideCache = new Map();
  app.get('/api/mr/sides', wrap(async (req, res) => {
    const s = srv(); if (!s.loaders) return res.json({});
    const inst = await installed();
    const ids = Object.keys(inst.map).filter(id => !sideCache.has(id));
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const projs = await mr('/projects?ids=' + enc(chunk)).catch(() => null) || [];
      for (const p of projs) sideCache.set(p.id, { client: p.client_side, server: p.server_side, title: p.title, slug: p.slug, type: p.project_type, icon: p.icon_url });
    }
    const out = {};
    for (const [id, it] of Object.entries(inst.map)) { const c = sideCache.get(id); if (c) out[it.file] = { ...c, projectId: id, page: `https://modrinth.com/${c.type || 'mod'}/${c.slug}` }; }
    res.json(out);
  }));

  // =================== JUEGO DESDE MÓVIL (Bedrock) ===================
  const GEYSER_CONFIGS = ['plugins/Geyser-Spigot/config.yml', 'config/Geyser-Fabric/config.yml', 'config/Geyser-NeoForge/config.yml', 'plugins/Geyser-Velocity/config.yml'];
  function geyserConfig() {
    for (const c of GEYSER_CONFIGS) { const p = path.join(config.serverDir, c); if (fs.existsSync(p)) return p; }
    return null;
  }
  function readBedrockPort() {
    const p = geyserConfig(); if (!p) return 19132;
    const txt = fs.readFileSync(p, 'utf8');
    const m = txt.match(/^bedrock:\s*\r?\n(?:[ \t]+.*\r?\n|\s*\r?\n|[ \t]*#.*\r?\n)*?[ \t]+port:\s*(\d+)/m);
    return m ? Number(m[1]) : 19132;
  }
  // Ajusta la configuración de Geyser para usar Floodgate (sin cuenta Java)
  function patchGeyser() {
    const p = geyserConfig(); if (!p) return false;
    let txt = fs.readFileSync(p, 'utf8'), before = txt;
    txt = txt.replace(/^([ \t]*auth-type:\s*)\S+/m, '$1floodgate');
    if (txt !== before) { fs.writeFileSync(p, txt); return true; }
    return false;
  }
  const SUPPORTED = { bukkit: true, fabric: true, neoforge: true };
  async function bedrockStatus() {
    const s = srv();
    const inst = s.loaders ? await installed().catch(() => ({ map: {} })) : { map: {} };
    const ids = { geyser: 'wKkoqHrH', floodgate: 'bWrNNfkb' };
    const has = k => !!inst.map[ids[k]];
    // también detecta instalaciones manuales por nombre de archivo
    let files = []; try { files = fs.readdirSync(path.join(config.serverDir, s.folder || 'mods')); } catch {}
    const byName = re => files.find(f => re.test(f) && !f.endsWith('.disabled'));
    return {
      server: { loader: s.loader, mc: s.mc, family: s.family }, supported: !!SUPPORTED[s.family],
      geyser: has('geyser') || !!byName(/geyser/i), floodgate: has('floodgate') || !!byName(/floodgate/i),
      viaversion: !!byName(/viaversion/i), configured: !!geyserConfig(), port: readBedrockPort(),
      address: config.bedrockAddress || '', state: ctx.getState()
    };
  }
  app.get('/api/bedrock', wrap(async (req, res) => res.json(await bedrockStatus())));
  app.put('/api/bedrock/address', wrap(async (req, res) => { config.bedrockAddress = String(req.body.address || '').trim(); ctx.saveConfig(); res.json({ ok: true }); }));
  app.post('/api/bedrock/enable', wrap(async (req, res) => {
    const s = srv(); requireModdable(s);
    if (!SUPPORTED[s.family]) throw new Error(`Geyser no funciona con ${s.loader}. Activa Paper (recomendado) o Fabric en "Versiones" y llévate tu mundo.`);
    res.json(ctx.runTask('Activando juego desde móvil', async () => {
      const done = [];
      const g = await compatibleVersion('geyser', s);
      if (!g) throw new Error(`Geyser todavía no tiene versión para ${s.loader} ${s.mc}.${s.family === 'fabric' ? ' Con Fabric la versión debe coincidir exactamente; prueba Paper.' : ''}`);
      const inst = await installed();
      done.push(...await installVersion(g, s, inst, 'Geyser'));
      const f = await compatibleVersion('floodgate', s);
      if (f) done.push(...await installVersion(f, s, inst, 'Floodgate'));
      // Paper en una versión que no es la más nueva: ViaVersion permite que entren móviles actualizados
      if (s.family === 'bukkit') {
        const newest = g.game_versions.slice().sort((a, b) => ctx.vcmp(b, a))[0];
        if (newest && ctx.vcmp(s.mc, newest) < 0) {
          const vv = await compatibleVersion('viaversion', s);
          if (vv) done.push(...await installVersion(vv, s, inst, 'ViaVersion'));
        }
      }
      patchGeyser();
      ctx.afterModsChanged();
      return `Listo: ${done.join(', ')}. Reinicia el servidor; luego crea en playit.gg un túnel "Minecraft Bedrock" al puerto ${readBedrockPort()}.`;
    }));
  }));
  app.post('/api/bedrock/disable', wrap(async (req, res) => {
    const inst = await installed();
    let n = 0;
    for (const id of ['wKkoqHrH', 'bWrNNfkb']) {
      const it = inst.map[id]; if (!it) continue;
      await fsp.rename(path.join(inst.dir, it.file), path.join(inst.dir, it.file + '.disabled')); n++;
    }
    ctx.afterModsChanged();
    res.json({ ok: true, count: n });
  }));
  // Al arrancar el servidor: asegurar que Geyser usa Floodgate
  ctx.lineListeners.add(line => {
    if (/Geyser.*(Started|Done)|Started Geyser on/i.test(line) && patchGeyser())
      ctx.pushLog('[MinePanel] Configuré Geyser para usar Floodgate (los jugadores de móvil no necesitan cuenta Java). Reinicia el servidor para aplicarlo.');
  });
  return { patchGeyser };
};
