// MinePanel - Chat con los jugadores, invocar criaturas y ver inventarios
module.exports = function setup(app, ctx) {
  const wrap = fn => async (req, res) => { try { await fn(req, res); } catch (e) { res.status(400).json({ error: e.message }); } };
  const NAME_RX = /^\.?[A-Za-z0-9_]{1,16}$/; // el punto es el prefijo de los jugadores de Bedrock (Floodgate)
  const online = () => ctx.getState() === 'online';
  const mc = () => ctx.mcVersion() || '1.20.1';
  const atLeast = v => ctx.vcmp(mc(), v) >= 0;

  // =================== CHAT ===================
  // {t, kind:'player'|'panel'|'system'|'private'|'dm-in', who, text, to}
  const fs = require('fs'), path = require('path');
  const CHAT_FILE = path.join(__dirname, 'data', 'chat.json');
  let chat = []; try { chat = JSON.parse(fs.readFileSync(CHAT_FILE, 'utf8')); } catch {}
  let saveT;
  function addChat(m) {
    m.t = Date.now();
    chat.push(m); if (chat.length > 1000) chat.splice(0, chat.length - 1000);
    ctx.broadcast({ type: 'chat', msg: m });
    clearTimeout(saveT); saveT = setTimeout(() => { try { fs.writeFileSync(CHAT_FILE, JSON.stringify(chat)); } catch {} }, 1500);
  }
  const DEATH = /^(\.?\w{1,16}) (was |died|drowned|fell |burned|blew up|hit the ground|went up in flames|went off with a bang|walked into|suffocated|starved|froze|experienced kinetic|discovered the floor|tried to swim|withered away|was squashed|didn't want to live|left the confines|was killed|was slain|was shot|was blown|was fireballed|was pummeled|was impaled|was stung|was poked|was squished|was obliterated|was skewered|was struck)/;
  ctx.lineListeners.add(raw => {
    const line = raw.replace(/§./g, '');
    const body = (line.match(/\]:\s(.*)$/) || [])[1];
    if (!body) return;
    let m;
    if ((m = body.match(/^(?:\[Not Secure\] )?<([^>]{1,40})> (.*)$/))) {
      // "@admin mensaje" (o @panel / @TuNombre) = mensaje privado para ti en la app
      const me = String(ctx.config.myPlayer || '').replace(/[^A-Za-z0-9_]/g, '');
      const dm = m[2].match(new RegExp(`^@(admin|panel${me ? '|' + me : ''})\\b[:,]?\\s*(.*)$`, 'i'));
      if (dm && dm[2]) return addChat({ kind: 'dm-in', who: m[1], text: dm[2] });
      return addChat({ kind: 'player', who: m[1], text: m[2] });
    }
    if ((m = body.match(/^\* (\.?\w{1,16}) (.*)$/)) && (!ctx.getPlayers || ctx.getPlayers().has(m[1]))) return addChat({ kind: 'player', who: m[1], text: m[2], emote: true });
    if ((m = body.match(/^\[(Server|Rcon)\] (.*)$/))) return addChat({ kind: 'panel', who: 'Servidor', text: m[2], say: true });
    // /say y avisos de comandos de un jugador conectado (no confundir con mensajes de plugins o mods)
    const isPl = n => !!(ctx.getPlayers && ctx.getPlayers().has(n));
    if ((m = body.match(/^\[(\.?\w{1,16})\] (.*)$/)) && isPl(m[1])) return addChat({ kind: 'player', who: m[1], text: m[2], say: true });
    if ((m = body.match(/^\[(\.?\w{1,16}): (.*)\]$/)) && isPl(m[1])) return addChat({ kind: 'cmd', who: m[1], text: m[2] });
    if ((m = body.match(/^(\.?\w{1,16}) joined the game$/))) return addChat({ kind: 'system', ev: 'join', who: m[1], text: `➕ ${m[1]} entró al servidor` });
    if ((m = body.match(/^(\.?\w{1,16}) left the game$/))) return addChat({ kind: 'system', ev: 'leave', who: m[1], text: `➖ ${m[1]} salió del servidor` });
    if ((m = body.match(/^(\.?\w{1,16}) has (made the advancement|completed the challenge|reached the goal) \[(.+)\]$/))) return addChat({ kind: 'system', ev: 'adv', adv: m[2] === 'completed the challenge' ? 'challenge' : m[2] === 'reached the goal' ? 'goal' : 'task', who: m[1], name: m[3], text: `🏆 ${m[1]} logró: ${m[3]}` });
    if (DEATH.test(body) && !/^\w+ (was |)(kicked|banned)/.test(body)) return addChat({ kind: 'system', ev: 'death', who: body.match(DEATH)[1], text: '💀 ' + body });
  });
  const jsonText = s => JSON.stringify(String(s));
  app.get('/api/chat', (req, res) => res.json(chat));
  app.post('/api/chat', wrap(async (req, res) => {
    if (!online()) throw new Error('El servidor no está en línea');
    const text = String(req.body.text || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 250);
    if (!text) throw new Error('Escribe un mensaje');
    const from = String(ctx.config.myPlayer || 'Admin').slice(0, 16);
    const to = String(req.body.to || '');
    if (to && !NAME_RX.test(to)) throw new Error('Jugador no válido');
    // tellraw no deja rastro en la consola, así que lo apuntamos nosotros
    const comp = `[{"text":"[Panel] ","color":"gold"},{"text":${jsonText('<' + from + '> ')},"color":"yellow"},{"text":${jsonText(text)},"color":"white"}]`;
    const compPriv = `[{"text":"[Privado] ","color":"light_purple"},{"text":${jsonText('<' + from + '> ')},"color":"yellow"},{"text":${jsonText(text)},"color":"white"},{"text":"  (responde escribiendo @admin y tu mensaje)","color":"gray","italic":true}]`;
    ctx.sendCommand(`tellraw ${to || '@a'} ${to ? compPriv : comp}`);
    addChat({ kind: to ? 'private' : 'panel', who: from, to, text });
    res.json({ ok: true });
  }));

  // =================== INVOCAR CRIATURAS ===================
  app.post('/api/summon', wrap(async (req, res) => {
    if (!online()) throw new Error('El servidor no está en línea');
    const { entity, count, where = {}, name, noAI, glowing } = req.body;
    const id = String(entity || '').toLowerCase();
    if (!/^[a-z0-9_.-]+(:[a-z0-9_./-]+)?$/.test(id)) throw new Error('Criatura no válida');
    const full = id.includes(':') ? id : 'minecraft:' + id;
    const n = Math.max(1, Math.min(20, Number(count) || 1));
    // NBT según la versión de Minecraft
    const tags = [];
    const nm = String(name || '').trim().slice(0, 40);
    if (nm) {
      if (atLeast('1.21.5')) tags.push(`CustomName:${jsonText(nm)}`, 'CustomNameVisible:1b');
      else tags.push(`CustomName:'${JSON.stringify({ text: nm }).replace(/'/g, "\\'")}'`, 'CustomNameVisible:1b');
    }
    if (noAI) tags.push('NoAI:1b', 'PersistenceRequired:1b');
    if (glowing) tags.push('Glowing:1b');
    const nbt = tags.length ? ' {' + tags.join(',') + '}' : '';
    let prefix, pos;
    if (where.type === 'player') {
      if (!NAME_RX.test(String(where.player || ''))) throw new Error('Jugador no válido');
      prefix = `execute at ${where.player} run `; pos = '~ ~ ~';
    } else if (where.type === 'coords') {
      const xyz = [where.x, where.y, where.z].map(v => String(v).trim());
      if (!xyz.every(v => /^(~|~?-?\d+(\.\d+)?)$/.test(v))) throw new Error('Coordenadas no válidas');
      const dim = /^[a-z0-9_.:\/-]+$/.test(where.dim || '') ? where.dim : 'minecraft:overworld';
      prefix = `execute in ${dim} run `; pos = xyz.join(' ');
    } else throw new Error('Elige dónde invocar');
    for (let i = 0; i < n; i++) ctx.sendCommand(`${prefix}summon ${full} ${pos}${nbt}`);
    res.json({ ok: true, count: n });
  }));

  // =================== PUNTOS DE REAPARICIÓN ===================
  // kind: 'world' (spawn del mundo) | 'player' (cama/reaparición de un jugador o de todos)
  // where: {type:'player', player} (donde está ese jugador) | {type:'coords', x,y,z,dim}
  app.post('/api/spawn', wrap(async (req, res) => {
    if (!online()) throw new Error('El servidor no está en línea');
    const { kind, target, where = {} } = req.body;
    let prefix, pos;
    if (where.type === 'player') {
      if (!NAME_RX.test(String(where.player || ''))) throw new Error('Jugador no válido');
      prefix = `execute at ${where.player} run `; pos = '~ ~ ~';
    } else if (where.type === 'coords') {
      const xyz = [where.x, where.y, where.z].map(v => String(v).trim());
      if (!xyz.every(v => /^-?\d+(\.\d+)?$/.test(v))) throw new Error('Escribe X, Y y Z con números');
      const dim = /^[a-z0-9_.:\/-]+$/.test(where.dim || '') ? where.dim : 'minecraft:overworld';
      prefix = `execute in ${dim} run `; pos = xyz.join(' ');
    } else throw new Error('Elige el lugar');
    if (kind === 'world') {
      if (where.type === 'coords' && where.dim && where.dim !== 'minecraft:overworld' && !atLeast('1.21.9')) throw new Error('En tu versión el spawn del mundo solo puede estar en el mundo normal (no en el Nether ni en el End)');
      ctx.sendCommand(`${prefix}setworldspawn ${pos}`);
    } else {
      const t = String(target || '');
      if (t !== '@a' && !NAME_RX.test(t)) throw new Error('Elige a quién');
      ctx.sendCommand(`${prefix}spawnpoint ${t} ${pos}`);
    }
    res.json({ ok: true });
  }));

  // =================== INVENTARIO ===================
  // Lector de SNBT (el formato con el que Minecraft muestra los datos)
  function parseSNBT(s) {
    let i = 0;
    const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
    const str = () => { const q = s[i++]; let out = ''; while (i < s.length && s[i] !== q) { if (s[i] === '\\') i++; out += s[i++]; } i++; return out; };
    const bare = () => { const st = i; while (i < s.length && /[A-Za-z0-9_\-.+]/.test(s[i])) i++; return s.slice(st, i); };
    function value() {
      ws();
      const c = s[i];
      if (c === '{') {
        i++; const o = {}; ws();
        if (s[i] === '}') { i++; return o; }
        while (i < s.length) {
          ws(); const k = (s[i] === '"' || s[i] === "'") ? str() : bare(); ws();
          if (s[i] === ':') i++;
          o[k] = value(); ws();
          if (s[i] === ',') { i++; continue; }
          if (s[i] === '}') { i++; break; }
          break;
        }
        return o;
      }
      if (c === '[') {
        i++; ws();
        if (/[BIL]/.test(s[i]) && s[i + 1] === ';') i += 2;
        const a = []; ws();
        if (s[i] === ']') { i++; return a; }
        while (i < s.length) {
          a.push(value()); ws();
          if (s[i] === ',') { i++; continue; }
          if (s[i] === ']') { i++; break; }
          break;
        }
        return a;
      }
      if (c === '"' || c === "'") return str();
      const t = bare();
      const num = t.match(/^(-?\d+(?:\.\d+)?(?:E-?\d+)?)[bBsSlLfFdD]?$/);
      if (num) return Number(num[1]);
      if (t === 'true') return 1; if (t === 'false') return 0;
      return t;
    }
    return value();
  }
  function textOf(v) {
    if (v == null) return '';
    if (typeof v === 'string') { try { const j = JSON.parse(v); return textOf(j); } catch { return v; } }
    if (Array.isArray(v)) return v.map(textOf).join('');
    if (typeof v === 'object') return (v.text || v.translate || '') + (v.extra ? textOf(v.extra) : '');
    return String(v);
  }
  // Normaliza un objeto (formato antiguo con "tag" o nuevo con "components")
  function item(o, slot) {
    if (!o || !o.id) return null;
    const comp = o.components || {};
    const tag = o.tag || {};
    const damage = comp['minecraft:damage'] ?? tag.Damage ?? 0;
    let maxDamage = comp['minecraft:max_damage'] ?? null;
    let ench = [];
    const e1 = comp['minecraft:enchantments'];
    if (e1) { const lv = e1.levels || e1; ench = Object.entries(lv).filter(([k]) => k !== 'show_in_tooltip').map(([k, v]) => `${k.replace('minecraft:', '').replace(/_/g, ' ')} ${v}`); }
    if (Array.isArray(tag.Enchantments)) ench = tag.Enchantments.map(e => `${String(e.id).replace('minecraft:', '').replace(/_/g, ' ')} ${e.lvl}`);
    const name = textOf(comp['minecraft:custom_name'] ?? (tag.display && tag.display.Name));
    return { slot, id: o.id, count: o.count ?? o.Count ?? 1, damage: Number(damage) || 0, maxDamage, ench, name };
  }
  function entityData(name, path) {
    return new Promise(resolve => {
      if (!online()) return resolve(null);
      const t = setTimeout(() => resolve(null), 4000);
      ctx.silentQuery(`data get entity ${name} ${path}`, /has the following entity data|No entity was found|Found no elements|No player was found|not found|Unknown|Expected/i, 4000, line => { clearTimeout(t); resolve(line); }, true);
    });
  }
  const dataPart = line => { if (!line) return null; const i = line.indexOf('has the following entity data:'); return i < 0 ? null : line.slice(i + 30).trim(); };
  const SLOT_EQ = { 100: 'feet', 101: 'legs', 102: 'chest', 103: 'head', '-106': 'offhand' };
  app.get('/api/inventory', wrap(async (req, res) => {
    const name = String(req.query.name || '');
    if (!NAME_RX.test(name)) throw new Error('Jugador no válido');
    if (!online()) throw new Error('El servidor no está en línea');
    const invLine = await entityData(name, 'Inventory');
    const invRaw = dataPart(invLine);
    if (invRaw == null) throw new Error(`No pude leer el inventario de ${name}. ¿Está conectado?`);
    const out = { name, inventory: [], equipment: {}, ender: [], selected: null };
    let list = []; try { list = parseSNBT(invRaw) || []; } catch {}
    for (const o of Array.isArray(list) ? list : []) {
      const it = item(o, Number(o.Slot));
      if (!it) continue;
      if (SLOT_EQ[String(it.slot)]) out.equipment[SLOT_EQ[String(it.slot)]] = it; else out.inventory.push(it);
    }
    // 1.21.5+: armadura y otra mano están en "equipment"
    if (atLeast('1.21.5')) {
      const eq = dataPart(await entityData(name, 'equipment'));
      if (eq) { try { const e = parseSNBT(eq); for (const k of ['head', 'chest', 'legs', 'feet', 'offhand']) if (e[k]) out.equipment[k] = item(e[k], k); } catch {} }
    }
    const sel = dataPart(await entityData(name, 'SelectedItemSlot'));
    if (sel != null) out.selected = Number(sel);
    const en = dataPart(await entityData(name, 'EnderItems'));
    if (en) { try { out.ender = (parseSNBT(en) || []).map(o => item(o, Number(o.Slot))).filter(Boolean); } catch {} }
    res.json(out);
  }));
  // Quitar un objeto de una casilla concreta
  app.post('/api/inventory/remove', wrap(async (req, res) => {
    if (!online()) throw new Error('El servidor no está en línea');
    const name = String(req.body.name || ''), slot = String(req.body.slot);
    if (!NAME_RX.test(name)) throw new Error('Jugador no válido');
    const target = req.body.ender ? (/^\d+$/.test(slot) && Number(slot) < 27 ? 'enderchest.' + slot : null)
      : ({ head: 'armor.head', chest: 'armor.chest', legs: 'armor.legs', feet: 'armor.feet', offhand: 'weapon.offhand' }[slot]
        || (/^\d+$/.test(slot) ? (Number(slot) < 9 ? 'hotbar.' + slot : Number(slot) < 36 ? 'inventory.' + (Number(slot) - 9) : null) : null));
    if (!target) throw new Error('Casilla no válida');
    ctx.sendCommand(`item replace entity ${name} ${target} with minecraft:air`);
    res.json({ ok: true, slot: target });
  }));


  // =================== ORDENAR INVENTARIO / GUARDAR EN COFRES ===================
  // Solo se tocan las casillas 9-35 (inventario principal). La barra de acción (0-8),
  // la armadura y la otra mano NUNCA se mueven.
  const COLORS = 'white|orange|magenta|light_blue|yellow|lime|pink|gray|light_gray|cyan|purple|blue|brown|green|red|black';
  const CAT_RX = [
    ['color', new RegExp(`^(${COLORS})_(wool|carpet|terracotta|glazed_terracotta|concrete|concrete_powder|stained_glass|stained_glass_pane|bed|candle|banner|shulker_box)$|^(terracotta|glass|glass_pane|tinted_glass|candle)$`)],
    ['nature', /_ore$|_log$|_stem$|leaves$|sapling$|_seeds$|flower|tulip|orchid|allium|bluet|daisy|poppy|dandelion|rose|lilac|peony|sunflower|fern$|grass|dirt$|^sand$|^red_sand$|gravel|^clay$|^mud$|ice$|snow|coral|kelp|seagrass|vine|lily|mushroom|cactus|sugar_cane|^bamboo$|moss|azalea|dripleaf|roots$|fungus|nylium|^netherrack$|soul_sand|soul_soil|^basalt$|^blackstone$|^end_stone$|obsidian|sculk|amethyst|dripstone|^calcite$|^tuff$|^deepslate$|^stone$|^granite$|^diorite$|^andesite$|^cobblestone$|^cobbled_deepslate$|magma_block|glowstone|pumpkin|^melon$|hay_block|wart|^podzol$|^mycelium$|^coarse_dirt$|^rooted_dirt$|raw_.*_block$/],
    ['func', /_sign$|_hanging_sign$|_head$|_skull$|^(crafting_table|furnace|blast_furnace|smoker|anvil|enchanting_table|brewing_stand|cauldron|chest|barrel|ender_chest|beacon|torch|soul_torch|lantern|soul_lantern|campfire|soul_campfire|painting|item_frame|glow_item_frame|flower_pot|armor_stand|bookshelf|loom|cartography_table|fletching_table|smithing_table|stonecutter|grindstone|composter|bell|ladder|scaffolding|respawn_anchor|lodestone|jukebox|beehive|chain)$/],
    ['red', /redstone|_button$|_pressure_plate$|rail$|minecart$|^(repeater|comparator|piston|sticky_piston|observer|hopper|dropper|dispenser|lever|tripwire_hook|daylight_detector|target|tnt|note_block|trapped_chest|lightning_rod|slime_block|honey_block|lectern)$/],
    ['tools', /_(pickaxe|axe|shovel|hoe|bucket|boat|chest_boat|raft)$|^music_disc_|^(shears|flint_and_steel|fishing_rod|carrot_on_a_stick|compass|recovery_compass|clock|spyglass|lead|name_tag|bucket|brush|map|filled_map|writable_book|written_book|ender_pearl|ender_eye|saddle|goat_horn|experience_bottle)$/],
    ['combat', /_(sword|helmet|chestplate|leggings|boots|horse_armor)$|^(bow|crossbow|arrow|spectral_arrow|tipped_arrow|shield|trident|mace|totem_of_undying|turtle_helmet|elytra|end_crystal|firework_rocket|snowball|egg|wind_charge)$/],
    ['food', /^(apple|golden_apple|enchanted_golden_apple|melon_slice|sweet_berries|glow_berries|chorus_fruit|carrot|golden_carrot|potato|baked_potato|poisonous_potato|beetroot|beetroot_soup|dried_kelp|beef|porkchop|mutton|chicken|rabbit|rabbit_stew|cod|salmon|tropical_fish|pufferfish|bread|cookie|cake|pumpkin_pie|rotten_flesh|spider_eye|mushroom_stew|suspicious_stew|honey_bottle|milk_bucket|potion|splash_potion|lingering_potion)$|^cooked_/],
    ['ingr', /_ingot$|_nugget$|^raw_(iron|gold|copper)$|_dye$|_shard$|_scrap$|_smithing_template$|_sherd$|_powder$|_rod$|_tear$|_ball$|_dust$|_fragment$|^(diamond|emerald|coal|charcoal|quartz|lapis_lazuli|stick|string|feather|leather|rabbit_hide|flint|bone|bone_meal|gunpowder|paper|book|brick|nether_brick|nautilus_shell|heart_of_the_sea|sugar|wheat|glass_bottle|nether_star|fermented_spider_eye|magma_cream|honeycomb|ink_sac|glow_ink_sac|rabbit_foot|shulker_shell|blaze_rod|enchanted_book|cocoa_beans|bowl|fire_charge|slime_ball|ender_pearl)$/],
    ['eggs', /_spawn_egg$/]
  ];
  const CAT_ORDER = ['build', 'color', 'nature', 'func', 'red', 'tools', 'combat', 'food', 'ingr', 'eggs'];
  function catOf(id) {
    const [ns, nm] = id.includes(':') ? id.split(':') : ['minecraft', id];
    if (ns !== 'minecraft') return 'mod:' + ns;
    for (const [c, rx] of CAT_RX) if (rx.test(nm)) return c;
    return 'build';
  }
  const catRank = c => c.startsWith('mod:') ? 100 : CAT_ORDER.indexOf(c);
  const STACK16 = /^(minecraft:)?(ender_pearl|snowball|egg|blue_egg|brown_egg|bucket|honey_bottle|armor_stand|written_book|\w+_sign|\w+_hanging_sign|\w+_banner)$/;
  // ¿Es un objeto "simple" (sin encantamientos, nombre, daño…)? Solo esos se juntan en montones
  const isPlain = o => !o.tag && !(o.components && Object.keys(o.components).length);
  const cnt = o => Number(o.count ?? o.Count ?? 1) || 1;
  // Tamaño máximo de un montón, calculado con prudencia para no perder nada
  function maxStack(id, counts) {
    const top = Math.max(...counts);
    if (top > 16) return 64;
    if (top <= 1) return 1;
    if (STACK16.test(id)) return 16;
    return id.startsWith('minecraft:') ? 64 : top;
  }
  const qCmd = c => ctx.silentQuery(c, /^(?!.*has the following)(?=.*\]: (Replaced|Summoned|Teleported|Killed|No entity|No player|Unknown|Incorrect|Expected|Could not|Cannot|Unable|Gamerule|Changed|Test ))/i, 2500, () => {}, true);
  // Que los OP no vean decenas de avisos grises en el chat mientras movemos cosas
  function queryLine(cmd, rx, ms = 3000) {
    return new Promise(resolve => {
      const t = setTimeout(() => resolve(null), ms);
      ctx.silentQuery(cmd, rx, ms, l => { clearTimeout(t); resolve(l); }, true);
    });
  }
  async function quietOps(run) {
    // En las versiones nuevas la regla se llama log_admin_commands
    let rule = 'logAdminCommands';
    let l = await queryLine('gamerule ' + rule, /logAdminCommands|log_admin_commands|Unknown|Incorrect/i, 2000);
    if (!l || /Unknown|Incorrect/i.test(l)) { rule = 'log_admin_commands'; l = await queryLine('gamerule ' + rule, /log_admin_commands|Unknown|Incorrect/i, 2000); }
    const wasOn = !!(l && /(set to|is currently)[^\n]*true/i.test(l));
    if (wasOn) qCmd(`gamerule ${rule} false`);
    try { return await run(); }
    finally { if (wasOn) setTimeout(() => qCmd(`gamerule ${rule} true`), 1500); }
  }
  async function readMain(name) {
    if (!atLeast('1.17')) throw new Error('Esta función necesita Minecraft 1.17 o superior');
    const raw = dataPart(await entityData(name, 'Inventory'));
    if (raw == null) throw new Error(`No pude leer el inventario de ${name}. ¿Está conectado?`);
    let list = []; try { list = parseSNBT(raw) || []; } catch {}
    return (Array.isArray(list) ? list : []).filter(o => o && o.id && Number(o.Slot) >= 9 && Number(o.Slot) <= 35);
  }
  const invSlot = s => 'inventory.' + (s - 9);
  const sortKey = (id, nbt) => { const c = catOf(id); return [catRank(c), c, id.replace(/^minecraft:/, ''), nbt ? 1 : 0]; };
  const cmpKey = (a, b) => { for (let i = 0; i < a.length; i++) { if (a[i] < b[i]) return -1; if (a[i] > b[i]) return 1; } return 0; };

  app.post('/api/inventory/sort', wrap(async (req, res) => {
    if (!online()) throw new Error('El servidor no está en línea');
    const name = String(req.body.name || '');
    if (!NAME_RX.test(name)) throw new Error('Jugador no válido');
    const out = await quietOps(async () => {
      const items = await readMain(name);
      if (!items.length) return { changed: 0, msg: 'El inventario (sin contar la barra de acción) está vacío' };
      // 1) juntar los objetos simples iguales y separar los especiales
      const plain = new Map(), entries = [];
      for (const o of items) {
        if (isPlain(o)) { const g = plain.get(o.id) || { id: o.id, counts: [] }; g.counts.push(cnt(o)); plain.set(o.id, g); }
        else entries.push({ id: o.id, src: Number(o.Slot), count: cnt(o), key: sortKey(o.id, true) });
      }
      for (const g of plain.values()) {
        const max = maxStack(g.id, g.counts);
        if (max === 1) { g.counts.forEach(c => entries.push({ id: g.id, plain: true, count: c, key: sortKey(g.id, false) })); continue; }
        let total = g.counts.reduce((a, b) => a + b, 0);
        while (total > 0) { const c = Math.min(max, total); entries.push({ id: g.id, plain: true, count: c, key: sortKey(g.id, false) }); total -= c; }
      }
      entries.sort((a, b) => cmpKey(a.key, b.key) || b.count - a.count);
      if (entries.length > 27) throw new Error('No cabe ordenado');
      // 2) plan: casilla destino -> origen
      const target = {}; entries.forEach((e, i) => { target[9 + i] = e; });
      const occupiedNbt = new Set(entries.filter(e => !e.plain).map(e => e.src));
      const pending = new Map(); // destino -> origen (solo objetos especiales que cambian de sitio)
      for (const [t, e] of Object.entries(target)) if (!e.plain && e.src !== Number(t)) pending.set(Number(t), e.src);
      const vacant = s => !occupiedNbt.has(s);
      const cmds = []; let usedTmp = false;
      const TMP = '@e[type=armor_stand,tag=mp_tmp,limit=1]';
      let progress = true;
      while (pending.size && progress) {
        progress = false;
        for (const [t, s] of [...pending]) if (vacant(t)) {
          cmds.push(`item replace entity ${name} ${invSlot(t)} from entity ${name} ${invSlot(s)}`);
          pending.delete(t); occupiedNbt.delete(s); occupiedNbt.add(t); progress = true;
        }
      }
      while (pending.size) { // ciclos: se usa un soporte de armaduras invisible como casilla temporal
        if (!usedTmp) { cmds.unshift(`execute at ${name} run summon armor_stand ~ ~ ~ {Tags:["mp_tmp"],Invisible:1b,Marker:1b,NoGravity:1b,Invulnerable:1b,Silent:1b}`); usedTmp = true; }
        const t0 = pending.keys().next().value;
        cmds.push(`item replace entity ${TMP} weapon.mainhand from entity ${name} ${invSlot(t0)}`);
        let cur = t0;
        for (;;) {
          const s = pending.get(cur); pending.delete(cur);
          if (s === t0) { cmds.push(`item replace entity ${name} ${invSlot(cur)} from entity ${TMP} weapon.mainhand`); break; }
          cmds.push(`item replace entity ${name} ${invSlot(cur)} from entity ${name} ${invSlot(s)}`); cur = s;
        }
      }
      // 3) objetos simples y casillas que quedan libres
      for (let sl = 9; sl <= 35; sl++) {
        const e = target[sl];
        if (e && e.plain) cmds.push(`item replace entity ${name} ${invSlot(sl)} with ${e.id} ${e.count}`);
        else if (!e && items.some(o => Number(o.Slot) === sl)) cmds.push(`item replace entity ${name} ${invSlot(sl)} with minecraft:air`);
      }
      if (usedTmp) cmds.push(`item replace entity ${TMP} weapon.mainhand with minecraft:air`, `execute as @e[type=armor_stand,tag=mp_tmp] at @s run tp @s ~ -400 ~`, `kill @e[type=armor_stand,tag=mp_tmp]`);
      cmds.forEach(qCmd);
      return { changed: cmds.length, stacks: entries.length, before: items.length };
    });
    res.json({ ok: true, ...out });
  }));

  function blockItems(x, y, z) {
    return queryLine(`data get block ${x} ${y} ${z} Items`, /has the following block data|Found no elements|is not a block entity|not loaded|Unknown|Expected|Incorrect/i, 3000).then(l => {
      if (!l) return null;
      const i = l.indexOf('has the following block data:');
      if (i < 0) return /Found no elements/i.test(l) ? [] : null;
      try { const v = parseSNBT(l.slice(i + 29).trim()); return Array.isArray(v) ? v : []; } catch { return null; }
    });
  }
  app.post('/api/inventory/stash', wrap(async (req, res) => {
    if (!online()) throw new Error('El servidor no está en línea');
    const name = String(req.body.name || '');
    if (!NAME_RX.test(name)) throw new Error('Jugador no válido');
    const R = Math.max(3, Math.min(10, Number(req.body.radius) || 6));
    const out = await quietOps(async () => {
      const items = await readMain(name);
      if (!items.length) return { moved: 0, chests: 0, msg: 'No hay nada que guardar fuera de la barra de acción' };
      // 1) buscar cofres y barriles alrededor (se marcan con entidades invisibles "marker")
      // Cada búsqueda usa su propia etiqueta, así ninguna respuesta vieja se confunde con la de ahora
      const TAG = 'mp_c' + Date.now().toString(36);
      const SEL = `@e[type=marker,tag=${TAG},sort=nearest,limit=1]`;
      const probe = `if data block ~ ~ ~ x unless block ~ ~ ~ minecraft:ender_chest unless block ~ ~ ~ #minecraft:shulker_boxes run summon marker ~ ~ ~ {Tags:["${TAG}"]}`;
      const scan = [];
      for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) for (let dy = -2; dy <= 3; dy++) {
        scan.push(`execute at ${name} positioned ~${dx} ~${dy} ~${dz} align xyz if block ~ ~ ~ #minecraft:guarded_by_piglins ${probe}`);
        if (atLeast('1.21.9')) scan.push(`execute at ${name} positioned ~${dx} ~${dy} ~${dz} align xyz if block ~ ~ ~ #minecraft:copper_chests ${probe}`);
      }
      ctx.rawCommand(scan.join('\n'));
      const chests = [], seenPos = new Set();
      for (let n = 0; n < 80; n++) {
        const l = await queryLine(`execute at ${name} run data get entity ${SEL} Pos`, /Marker has the following entity data|No entity was found/i, 4000);
        const d = dataPart(l); if (d == null) break;
        ctx.rawCommand(`execute at ${name} run kill ${SEL}`);
        let p; try { p = parseSNBT(d); } catch { continue; }
        if (Array.isArray(p) && p.length === 3) {
          const c = p.map(v => Math.floor(Number(v))); const k = c.join(' ');
          if (!seenPos.has(k)) { seenPos.add(k); chests.push(c); }
        }
      }
      ctx.rawCommand(`kill @e[type=marker,tag=${TAG}]`);
      ctx.rawCommand('kill @e[type=marker,tag=mp_c]'); // restos de versiones anteriores del panel
      if (!chests.length) return { moved: 0, chests: 0, msg: `No encontré cofres ni barriles a ${R} bloques de ${name}` };
      // 2) leer lo que tiene cada cofre
      const boxes = [];
      for (const [x, y, z] of chests) {
        const its = await blockItems(x, y, z); if (its == null) continue;
        const slots = Array(27).fill(null);
        its.forEach(o => { const sl = Number(o.Slot); if (sl >= 0 && sl < 27) slots[sl] = { id: o.id, count: cnt(o), plain: isPlain(o) }; });
        const cats = {}; slots.forEach(s => { if (s) cats[catOf(s.id)] = (cats[catOf(s.id)] || 0) + 1; });
        const main = Object.entries(cats).sort((a, b) => b[1] - a[1])[0];
        boxes.push({ x, y, z, slots, cat: main ? main[0] : null });
      }
      // 3) repartir: primero junto a lo mismo, luego con su categoría, luego cofres vacíos
      const cmds = []; let moved = 0; const left = [];
      const free = b => b.slots.findIndex(s => !s);
      const sorted = items.map(o => ({ o, key: sortKey(o.id, !isPlain(o)) })).sort((a, b) => cmpKey(a.key, b.key));
      for (const { o } of sorted) {
        const sl = Number(o.Slot), id = o.id, cat = catOf(id);
        let n = cnt(o); const plain = isPlain(o);
        if (plain) {
          const seen = [n]; boxes.forEach(b => b.slots.forEach(s => { if (s && s.id === id && s.plain) seen.push(s.count); }));
          const max = maxStack(id, seen);
          for (const b of boxes) for (let i = 0; i < 27 && n > 0; i++) {
            const s = b.slots[i];
            if (s && s.id === id && s.plain && s.count < max) {
              const put = Math.min(max - s.count, n); s.count += put; n -= put;
              cmds.push(`item replace block ${b.x} ${b.y} ${b.z} container.${i} with ${id} ${s.count}`);
            }
          }
        }
        if (n > 0) {
          const pick = boxes.find(b => free(b) >= 0 && b.slots.some(s => s && s.id === id))
            || boxes.find(b => free(b) >= 0 && b.cat === cat)
            || boxes.find(b => free(b) >= 0 && !b.slots.some(Boolean) && !b.cat)
            || boxes.find(b => free(b) >= 0);
          if (pick) {
            const i = free(pick);
            if (n === cnt(o)) cmds.push(`item replace block ${pick.x} ${pick.y} ${pick.z} container.${i} from entity ${name} ${invSlot(sl)}`);
            else cmds.push(`item replace block ${pick.x} ${pick.y} ${pick.z} container.${i} with ${id} ${n}`);
            pick.slots[i] = { id, count: n, plain }; if (!pick.cat) pick.cat = cat;
            n = 0;
          }
        }
        if (n === 0) { cmds.push(`item replace entity ${name} ${invSlot(sl)} with minecraft:air`); moved++; }
        else { if (n !== cnt(o)) cmds.push(`item replace entity ${name} ${invSlot(sl)} with ${id} ${n}`); left.push(id.replace(/^minecraft:/, '')); }
      }
      cmds.forEach(qCmd);
      return { moved, total: items.length, chests: boxes.length, left };
    });
    res.json({ ok: true, ...out });
  }));

  module.exports._parseSNBT = parseSNBT;
  return { parseSNBT, item };
};
