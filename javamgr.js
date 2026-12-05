// MinePanel - Gestor de Java
// Elige automáticamente la versión de Java correcta para cada servidor
// (1.20.1 -> Java 17, 1.21 -> Java 21, 26.x -> Java 25...) y, si no está
// instalada, descarga una copia portátil de Eclipse Temurin en MinePanel/java/.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const https = require('https');
const { execFile } = require('child_process');
const AdmZip = require('adm-zip');

const JAVA_DIR = path.join(__dirname, 'java');
const WIN = process.platform === 'win32';
const EXE = WIN ? 'java.exe' : 'java';

// ---------- Qué Java necesita cada versión ----------
function fallbackRequired(v) {
  const p = String(v || '').split('.').map(Number);
  if (!p.length || isNaN(p[0])) return null;
  if (p[0] >= 26) return 25;                // versiones nuevas (26.x)
  if (p[0] !== 1) return null;
  const minor = p[1] || 0, patch = p[2] || 0;
  if (minor <= 16) return 8;
  if (minor === 17) return 17;
  if (minor <= 19) return 17;
  if (minor === 20) return patch >= 5 ? 21 : 17;
  return 21;                                // 1.21.x
}

function getJSON(url) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'MinePanel' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return resolve(getJSON(res.headers.location)); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      let d = ''; res.on('data', c => d += c); res.on('end', () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

const reqCache = {};
async function requiredJava(mcVersion) {
  if (!mcVersion) return null;
  if (reqCache[mcVersion]) return reqCache[mcVersion];
  let major = null;
  try {
    const m = await getJSON('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
    const v = m.versions.find(x => x.id === mcVersion);
    if (v) { const j = await getJSON(v.url); major = j.javaVersion ? j.javaVersion.majorVersion : 8; }
  } catch {}
  if (!major) major = fallbackRequired(mcVersion);
  if (major === 16) major = 17; // 1.17 funciona con 17 y es LTS
  return (reqCache[mcVersion] = major);
}

// ---------- Buscar Javas instaladas ----------
function javaMajor(exe) {
  return new Promise(resolve => {
    execFile(exe, ['-version'], { timeout: 8000, windowsHide: true }, (err, out, errOut) => {
      const m = ((errOut || '') + (out || '')).match(/version "(\d+)(?:\.(\d+))?/);
      if (!m) return resolve(null);
      resolve(m[1] === '1' ? Number(m[2]) : Number(m[1]));
    });
  });
}

function candidateRoots() {
  const roots = [JAVA_DIR];
  if (WIN) {
    for (const pf of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean))
      for (const v of ['Java', 'Eclipse Adoptium', 'Eclipse Foundation', 'Microsoft', 'Zulu', 'Amazon Corretto', 'BellSoft', 'Semeru'])
        roots.push(path.join(pf, v));
    if (process.env.USERPROFILE) roots.push(path.join(process.env.USERPROFILE, '.jdks'));
  } else {
    roots.push('/usr/lib/jvm', '/Library/Java/JavaVirtualMachines');
  }
  return roots;
}

async function findInstalled() {
  const found = [];
  for (const root of candidateRoots()) {
    let dirs; try { dirs = await fsp.readdir(root); } catch { continue; }
    for (const d of dirs) {
      const exes = [path.join(root, d, 'bin', EXE), path.join(root, d, 'Contents', 'Home', 'bin', EXE)];
      // copias portátiles: java/java-17/jdk-17.x-jre/bin/java.exe (un nivel más adentro)
      try { for (const sub of await fsp.readdir(path.join(root, d))) exes.push(path.join(root, d, sub, 'bin', EXE)); } catch {}
      for (const exe of exes) {
        if (!fs.existsSync(exe)) continue;
        const major = await javaMajor(exe);
        if (major) found.push({ major, exe });
      }
    }
  }
  return found;
}

// ---------- Descargar Temurin portátil ----------
function download(url, dest, onPct) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'MinePanel' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return resolve(download(res.headers.location, dest, onPct)); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const total = Number(res.headers['content-length']) || 0; let got = 0, last = -10;
      const out = fs.createWriteStream(dest);
      res.on('data', c => { got += c.length; if (total) { const p = Math.floor(got * 100 / total); if (p >= last + 10) { last = p; onPct(p); } } });
      res.pipe(out);
      out.on('finish', () => out.close(resolve));
      out.on('error', reject); res.on('error', reject);
    }).on('error', reject);
  });
}

let downloading = null;
const known = {};      // major -> ruta de java.exe ya encontrada/descargada
const failedOnce = {}; // evita bucles de descarga
async function downloadJava(major, log) {
  if (downloading) return downloading;
  downloading = (async () => {
    await fsp.mkdir(JAVA_DIR, { recursive: true });
    const os = WIN ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x64';
    const zip = path.join(JAVA_DIR, `temurin-${major}.zip`);
    let ok = false;
    for (const type of ['jre', 'jdk']) {
      const url = `https://api.adoptium.net/v3/binary/latest/${major}/ga/${os}/${arch}/${type}/hotspot/normal/eclipse`;
      try {
        log(`[MinePanel] Descargando Java ${major} (Eclipse Temurin ${type.toUpperCase()}, portátil)...`);
        await download(url, zip, p => log(`[MinePanel] Java ${major}: ${p}%`));
        ok = true; break;
      } catch (e) { log(`[MinePanel] No se pudo descargar el ${type} de Java ${major}: ${e.message}`); }
    }
    if (!ok) throw new Error(`No pude descargar Java ${major}. Instálalo a mano desde adoptium.net`);
    log(`[MinePanel] Descomprimiendo Java ${major}...`);
    const target = path.join(JAVA_DIR, `java-${major}`);
    await fsp.rm(target, { recursive: true, force: true });
    new AdmZip(zip).extractAllTo(target, true);
    await fsp.rm(zip, { force: true });
    // el zip trae una carpeta tipo jdk-17.0.x+y-jre: la subimos un nivel
    const inner = (await fsp.readdir(target)).map(d => path.join(target, d)).find(d => fs.existsSync(path.join(d, 'bin', EXE)));
    const exe = inner ? path.join(inner, 'bin', EXE) : path.join(target, 'bin', EXE);
    if (!WIN) { try { fs.chmodSync(exe, 0o755); } catch {} }
    if (!fs.existsSync(exe)) throw new Error('Java descargado pero no encuentro ' + EXE);
    log(`[MinePanel] Java ${major} listo en ${path.dirname(path.dirname(exe))}`);
    known[major] = exe;
    return { major, exe };
  })();
  try { return await downloading; } finally { downloading = null; }
}

// Devuelve { exe, major } listo para usar, o { needsDownload: major }
async function resolveFor(mcVersion) {
  const major = await requiredJava(mcVersion);
  if (!major) return null;
  if (known[major] && fs.existsSync(known[major])) return { major, exe: known[major] };
  const inst = await findInstalled();
  const exact = inst.find(j => j.major === major);
  if (exact) { known[major] = exact.exe; return exact; }
  if (failedOnce[major]) throw new Error(`Java ${major} se descargó pero no arranca. Revisa la carpeta MinePanel\\java o instálalo desde adoptium.net`);
  return { needsDownload: major };
}

module.exports = { resolveFor, downloadJava, requiredJava, findInstalled, isDownloading: () => !!downloading };
