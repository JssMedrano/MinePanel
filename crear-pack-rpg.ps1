# ==========================================================
#  Pack RPG Medieval (Forge 1.20.1 / 47.4.23) para MinePanel
#  - Descarga los mods desde Modrinth con sus dependencias
#  - Crea el servidor en servidores\rpg-medieval
#  - Deja los mods del jugador en packs\RPG-Medieval-cliente
# ==========================================================
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'

$panel   = Split-Path -Parent $MyInvocation.MyCommand.Path
$forgeVer = '1.20.1-47.4.23'
$dest    = Join-Path $panel 'servidores\rpg-medieval'
$cliDir  = Join-Path $panel 'packs\RPG-Medieval-cliente'
$cache   = Join-Path $panel 'packs\.rpg-cache'
$api     = 'https://api.modrinth.com/v2'
$ua      = @{ 'User-Agent' = 'MinePanel-RPG-Pack/1.0' }

$java = Get-ChildItem (Join-Path $panel 'java\java-17') -Recurse -Filter java.exe -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $java) { Write-Host 'No encuentro Java 17 en MinePanel\java\java-17.' -ForegroundColor Red; exit 1 }
$reinstall = $false
if (Test-Path $dest) {
  Write-Host 'servidores\rpg-medieval ya existe: solo reinstalo sus mods (el mundo y la configuracion no se tocan).' -ForegroundColor Yellow
  Write-Host 'Asegurate de que el servidor este APAGADO en MinePanel.' -ForegroundColor Yellow
  Remove-Item (Join-Path $dest 'mods') -Recurse -Force -ErrorAction SilentlyContinue
  $reinstall = $true
}

# ---- Lista de mods (nombre, slugs a probar en orden) ----
$wanted = @(
  # === COMBATE, ANIMACIONES Y CAMARA ===
  @{ n='Better Combat';                 s=@('better-combat') },
  @{ n='Combat Roll';                   s=@('combat-roll') },
  @{ n='Shoulder Surfing Reloaded';     s=@('shoulder-surfing-reloaded') },
  @{ n='Not Enough Animations';         s=@('not-enough-animations') },
  @{ n='Shield Expansion';              s=@('shield-expansion') },
  # === ARMAS Y ARMADURAS ===
  @{ n='Simply Swords';                 s=@('simply-swords') },
  @{ n='Epic Knights';                  s=@('epic-knights-shields-armor-and-weapons','epic-knights') },
  @{ n='Immersive Armors';              s=@('immersive-armors') },
  @{ n='Artifacts';                     s=@('artifacts') },
  @{ n='Relics';                        s=@('relics-mod','relics') },
  # === CLASES Y MAGIA ===
  @{ n="Iron's Spells 'n Spellbooks";   s=@('irons-spells-n-spellbooks') },
  @{ n='Ars Nouveau';                   s=@('ars-nouveau') },
  # === NIVELES, STATS, ARBOL DE NODOS Y LOOT RPG ===
  @{ n="Pufferfish's Skills";           s=@('skills','pufferfish-skills') },
  @{ n='Default Skill Trees';           s=@('default-skill-trees') },
  @{ n='LevelUp (stats por nivel)';     s=@('levelup-mod') },
  @{ n='Apotheosis (afijos, gemas, jefes)'; s=@('apotheosis') },
  @{ n='Legendary Tooltips';            s=@('legendary-tooltips') },
  # === MAZMORRAS, LABERINTOS Y TORRES ===
  @{ n='When Dungeons Arise';           s=@('when-dungeons-arise') },
  @{ n='When Dungeons Arise Seven Seas';s=@('when-dungeons-arise-seven-seas') },
  @{ n='Dungeons and Taverns';          s=@('dungeons-and-taverns') },
  @{ n='Dungeons Enhanced';             s=@('dungeons-enhanced') },
  @{ n='Repurposed Structures';         s=@('repurposed-structures-forge','repurposed-structures') },
  @{ n='Integrated Dungeons and Structures'; s=@('integrated-dungeons-and-structures') },
  @{ n='Spiral Dungeon of Babel';       s=@('sdob') },
  @{ n='Roguelike Tower';               s=@('roguelike-tower') },
  @{ n='Explorify';                     s=@('explorify') },
  @{ n='Structory';                     s=@('structory') },
  @{ n='Structory Towers';              s=@('structory-towers') },
  @{ n="YUNG's Better Dungeons";        s=@('yungs-better-dungeons') },
  @{ n="YUNG's Better Mineshafts";      s=@('yungs-better-mineshafts') },
  @{ n="YUNG's Better Strongholds";     s=@('yungs-better-strongholds') },
  @{ n="YUNG's Better Desert Temples";  s=@('yungs-better-desert-temples') },
  @{ n="YUNG's Better Jungle Temples";  s=@('yungs-better-jungle-temples') },
  @{ n="YUNG's Better Nether Fortresses"; s=@('yungs-better-nether-fortresses') },
  @{ n="YUNG's Better Ocean Monuments"; s=@('yungs-better-ocean-monuments') },
  @{ n="YUNG's Better Witch Huts";      s=@('yungs-better-witch-huts') },
  @{ n='Lootr';                         s=@('lootr') },
  # === JEFES Y MONSTRUOS ===
  @{ n="L_Ender's Cataclysm";           s=@('l_enders-cataclysm','lenders-cataclysm') },
  @{ n="Mowzie's Mobs";                 s=@('mowzies-mobs') },
  @{ n='Bosses of Mass Destruction';    s=@('bosses-of-mass-destruction-forge','bosses-of-mass-destruction') },
  @{ n='Aquamirae';                     s=@('aquamirae') },
  @{ n='Born in Chaos';                 s=@('born-in-chaos') },
  @{ n="Alex's Mobs";                   s=@('alexs-mobs') },
  @{ n='Mutant Monsters';               s=@('mutant-monsters') },
  @{ n='Illager Invasion';              s=@('illager-invasion') },
  @{ n='Enhanced AI';                   s=@('enhanced-ai') },
  # === DIMENSIONES ===
  @{ n='The Twilight Forest';           s=@('the-twilight-forest') },
  @{ n='Deeper and Darker';             s=@('deeper-and-darker') },
  @{ n='The Undergarden';               s=@('the-undergarden','undergarden') },
  # === MUNDO, CIUDADES Y ALDEAS ===
  @{ n='Terralith';                     s=@('terralith') },
  @{ n='Tectonic';                      s=@('tectonic') },
  @{ n='Towns and Towers';              s=@('towns-and-towers') },
  @{ n='ChoiceTheorems Overhauled Village'; s=@('ct-overhaul-village') },
  @{ n='Guard Villagers';               s=@('guard-villagers') },
  # === ECONOMIA Y TIENDAS ===
  @{ n="Lightman's Currency";           s=@('lightmans-currency') },
  @{ n='Goblin Traders';                s=@('goblin-traders') },
  # === MAPA, GRUPOS Y VIAJE ===
  @{ n="Xaero's Minimap";               s=@('xaeros-minimap') },
  @{ n="Xaero's World Map";             s=@('xaeros-world-map') },
  @{ n='Open Parties and Claims';       s=@('open-parties-and-claims') },
  @{ n='Waystones';                     s=@('waystones') },
  @{ n="Nature's Compass";              s=@('natures-compass') },
  @{ n="Explorer's Compass";            s=@('explorers-compass') },
  # === INVENTARIO Y CALIDAD DE VIDA ===
  @{ n='Sophisticated Backpacks';       s=@('sophisticated-backpacks') },
  @{ n='Curios API';                    s=@('curios') },
  @{ n='JEI';                           s=@('jei') },
  @{ n='Jade';                          s=@('jade') },
  @{ n='AppleSkin';                     s=@('appleskin') },
  @{ n='Mouse Tweaks';                  s=@('mouse-tweaks') },
  @{ n='Corpse';                        s=@('corpse') },
  @{ n='Carry On';                      s=@('carry-on') },
  @{ n="Farmer's Delight";              s=@('farmers-delight') },
  # === AMBIENTE ===
  @{ n='Sound Physics Remastered';      s=@('sound-physics-remastered') },
  @{ n='AmbientSounds';                 s=@('ambientsounds') },
  @{ n='Falling Leaves';                s=@('fallingleaves','falling-leaves') },
  # === RENDIMIENTO Y SHADERS ===
  @{ n='Embeddium';                     s=@('embeddium') },
  @{ n='Oculus (shaders)';              s=@('oculus') },
  @{ n='FerriteCore';                   s=@('ferrite-core') },
  @{ n='ModernFix';                     s=@('modernfix') },
  @{ n='Entity Culling';                s=@('entityculling') },
  @{ n='AttributeFix';                  s=@('attributefix') },
  @{ n='Clumps';                        s=@('clumps') },
  # === Dependencias que Modrinth no declara ===
  @{ n="Iron's Lib (para Iron's Spells)"; s=@('irons-lib','iron-lib','irons_lib') },
  @{ n='Lithostitched (para Tectonic)';  s=@('lithostitched') }
)
$skipSlugs = @('rubidium','immediatelyfast','better-mob-combat','mob-player-animator')
# Mods que Modrinth marca solo-cliente pero que otro mod exige tambien en el servidor
$forceServer = @('simplytooltips','simply-tooltips')
$shaders = @('complementary-reimagined','complementary-unbound')

function Enc($t) { [uri]::EscapeDataString($t) }
function Get-Proj($id)  { try { Invoke-RestMethod -Headers $ua -Uri "$api/project/$id" } catch { $null } }
function Get-Ver($id) {
  $q = 'loaders=' + (Enc '["forge"]') + '&game_versions=' + (Enc '["1.20.1"]')
  try { $v = @(Invoke-RestMethod -Headers $ua -Uri "$api/project/$id/version?$q") } catch { return $null }
  if ($v.Count -eq 0) { return $null }
  $rel = @($v | Where-Object { $_.version_type -eq 'release' })
  if ($rel.Count) { return $rel[0] } else { return $v[0] }
}

New-Item -ItemType Directory -Force -Path $cache | Out-Null
$done    = @{}          # project_id -> info
$missing = New-Object System.Collections.ArrayList
$log     = New-Object System.Collections.ArrayList

function Add-Mod($id, $label) {
  $p = Get-Proj $id
  if (-not $p) { return $false }
  if ($done.ContainsKey($p.id)) { return $true }
  if ($skipSlugs -contains $p.slug) { Write-Host ('  - ' + $p.title + ' omitido (lo reemplaza otro mod del pack)'); return $true }
  $v = Get-Ver $p.id
  if (-not $v) { return $false }
  $f = @($v.files | Where-Object { $_.primary }); if (-not $f.Count) { $f = @($v.files) }
  $f = $f[0]
  $out = Join-Path $cache $f.filename
  if (-not (Test-Path $out)) {
    $okDl = $false
    for ($i = 1; $i -le 3 -and -not $okDl; $i++) {
      try { Invoke-WebRequest -Headers $ua -Uri $f.url -OutFile ($out + '.part') -UseBasicParsing -TimeoutSec 300; Move-Item ($out + '.part') $out -Force; $okDl = $true }
      catch { Write-Host ('    reintento ' + $i + ' de ' + $f.filename + ': ' + $_.Exception.Message) -ForegroundColor DarkYellow; Start-Sleep -Seconds 3 }
    }
    if (-not $okDl) { Remove-Item ($out + '.part') -Force -ErrorAction SilentlyContinue; Write-Host ('  x No se pudo descargar ' + $p.title) -ForegroundColor Red; return $false }
  }
  $done[$p.id] = @{ title=$p.title; slug=$p.slug; file=$out; name=$f.filename; client=$p.client_side; server=$p.server_side; ver=$v.version_number }
  Write-Host ('  + ' + $p.title + '  ' + $v.version_number)
  foreach ($d in @($v.dependencies)) {
    if ($d.dependency_type -eq 'required' -and $d.project_id) {
      if (-not (Add-Mod $d.project_id ('dependencia de ' + $p.title))) { [void]$missing.Add("$($d.project_id) (dependencia de $($p.title))") }
    }
  }
  return $true
}

Write-Host 'Descargando mods desde Modrinth (Forge 1.20.1)...' -ForegroundColor Cyan
foreach ($w in $wanted) {
  $ok = $false
  foreach ($s in $w.s) {
    try { if (Add-Mod $s $w.n) { $ok = $true; break } }
    catch { Write-Host ('  x Error con ' + $w.n + ': ' + $_.Exception.Message) -ForegroundColor Red }
  }
  if (-not $ok) { [void]$missing.Add($w.n) }
}

# ---- Servidor ----
Write-Host ''
Write-Host 'Creando servidor en servidores\rpg-medieval ...' -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path (Join-Path $dest 'mods') | Out-Null
if (-not (Test-Path (Join-Path $dest 'run.bat'))) {
  Write-Host ('Instalando Forge ' + $forgeVer + ' (servidor)...')
  $inst = Join-Path $dest ('forge-' + $forgeVer + '-installer.jar')
  Invoke-WebRequest -Headers $ua -UseBasicParsing -OutFile $inst -Uri ('https://maven.minecraftforge.net/net/minecraftforge/forge/' + $forgeVer + '/forge-' + $forgeVer + '-installer.jar')
  Push-Location $dest
  & $java.FullName -jar $inst --installServer | Out-Null
  Pop-Location
  Remove-Item $inst -Force -ErrorAction SilentlyContinue
  Remove-Item (Join-Path $dest '*installer.jar.log') -Force -ErrorAction SilentlyContinue
  if (-not (Test-Path (Join-Path $dest 'run.bat'))) { Write-Host 'No se pudo instalar Forge.' -ForegroundColor Red; exit 1 }
}
# run.bat de Forge usa "java" del sistema: lo apunto al Java 17 de MinePanel
$rb = Join-Path $dest 'run.bat'
(Get-Content $rb) -replace '^java ', ('"' + $java.FullName + '" ') -replace '^pause$','' | Set-Content $rb -Encoding ASCII
Set-Content (Join-Path $dest 'user_jvm_args.txt') -Value @('-Xms4G','-Xmx8G') -Encoding ASCII
Set-Content (Join-Path $dest 'eula.txt') -Value 'eula=true' -Encoding ASCII
@'
{
  "type": "forge",
  "version": "1.20.1",
  "jar": "server.jar",
  "startCommand": "run.bat nogui",
  "installed": "2026-11-28T15:00:00.000Z"
}
'@ | Set-Content (Join-Path $dest '.minepanel.json') -Encoding ASCII

# ---- Reparto servidor / jugador ----
if (Test-Path $cliDir) { Remove-Item $cliDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path (Join-Path $cliDir 'mods') | Out-Null
$srvN = 0; $cliN = 0
foreach ($m in $done.Values) {
  if ($m.server -ne 'unsupported' -or $forceServer -contains $m.slug -or $m.name -like 'SimplyTooltips*') { Copy-Item $m.file (Join-Path $dest 'mods'); $srvN++ }
  if ($m.client -ne 'unsupported') { Copy-Item $m.file (Join-Path $cliDir 'mods'); $cliN++ }
  [void]$log.Add(('{0,-40} {1,-22} cliente:{2,-11} servidor:{3}' -f $m.title, $m.ver, $m.client, $m.server))
}
# Shaders (van en la carpeta shaderpacks del jugador)
New-Item -ItemType Directory -Force -Path (Join-Path $cliDir 'shaderpacks') | Out-Null
foreach ($sh in $shaders) {
  try {
    $q = 'game_versions=' + (Enc '["1.20.1"]')
    $v = @(Invoke-RestMethod -Headers $ua -Uri "$api/project/$sh/version?$q")
    if ($v.Count) {
      $f = @($v[0].files | Where-Object { $_.primary }); if (-not $f.Count) { $f = @($v[0].files) }
      Invoke-WebRequest -Headers $ua -Uri $f[0].url -OutFile (Join-Path $cliDir ('shaderpacks\' + $f[0].filename)) -UseBasicParsing
      Write-Host ('  + shader ' + $f[0].filename)
    } else { [void]$missing.Add('shader ' + $sh) }
  } catch { [void]$missing.Add('shader ' + $sh) }
}
$zip = Join-Path $panel 'packs\RPG-Medieval-cliente-mods.zip'
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $cliDir 'mods'), (Join-Path $cliDir 'shaderpacks') -DestinationPath $zip

$log | Sort-Object | Set-Content (Join-Path $panel 'packs\RPG-Medieval-lista.txt') -Encoding UTF8
if ($missing.Count) { Add-Content (Join-Path $panel 'packs\RPG-Medieval-lista.txt') -Value ("`r`nNO ENCONTRADOS:`r`n" + ($missing -join "`r`n")) }

Write-Host ''
Write-Host ('LISTO. Servidor: ' + $srvN + ' mods  |  Jugador: ' + $cliN + ' mods') -ForegroundColor Green
Write-Host ('Mods del jugador (zip): ' + $zip)
Write-Host ('Lista completa: ' + (Join-Path $panel 'packs\RPG-Medieval-lista.txt'))
if ($missing.Count) {
  Write-Host 'No se encontraron para Forge 1.20.1 en Modrinth:' -ForegroundColor Yellow
  $missing | ForEach-Object { Write-Host ('  - ' + $_) -ForegroundColor Yellow }
}
