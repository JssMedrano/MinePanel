# ==========================================================
#  Servidor Crossplay (PC + movil): Paper + Geyser + Floodgate
#  Crea servidores\crossplay. No toca rpg-medieval.
# ==========================================================
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
$ua    = @{ 'User-Agent' = 'MinePanel-Crossplay/1.0 (local server)' }
$panel = Split-Path -Parent $MyInvocation.MyCommand.Path
$dest  = Join-Path $panel 'servidores\crossplay'

if (Test-Path (Join-Path $dest 'server.jar')) {
  Write-Host 'servidores\crossplay ya existe: solo actualizo Geyser y Floodgate.' -ForegroundColor Yellow
}
New-Item -ItemType Directory -Force -Path (Join-Path $dest 'plugins') | Out-Null

function Get-File($url, $out, $label) {
  for ($i = 1; $i -le 3; $i++) {
    try { Invoke-WebRequest -Headers $ua -UseBasicParsing -Uri $url -OutFile ($out + '.part') -TimeoutSec 300; Move-Item ($out + '.part') $out -Force; Write-Host ('  + ' + $label); return }
    catch { Write-Host ('    reintento ' + $i + ': ' + $_.Exception.Message) -ForegroundColor DarkYellow; Start-Sleep 3 }
  }
  throw ('No se pudo descargar ' + $label)
}

# ---- Paper (ultima version con descarga) ----
$meta = Join-Path $dest '.minepanel.json'
if (-not (Test-Path (Join-Path $dest 'server.jar'))) {
  Write-Host 'Buscando la ultima version de Paper...' -ForegroundColor Cyan
  $proj = Invoke-RestMethod -Headers $ua -Uri 'https://fill.papermc.io/v3/projects/paper'
  $versions = @()
  foreach ($g in $proj.versions.PSObject.Properties) { $versions += @($g.Value) }
  $picked = $null; $fallback = $null; $n = 0
  foreach ($v in $versions) {
    if ($n -ge 6) { break }; $n++
    try {
      $b = Invoke-RestMethod -Headers $ua -Uri ("https://fill.papermc.io/v3/projects/paper/versions/$v/builds/latest")
      $d = $b.downloads.'server:default'
      if (-not $d) { continue }
      $cand = @{ v = $v; url = $d.url; id = $b.id }
      if (-not $fallback) { $fallback = $cand }
      if ($b.channel -eq 'STABLE') { $picked = $cand; break }
    } catch { }
  }
  if (-not $picked) { $picked = $fallback }
  if (-not $picked) { throw 'No encontre una version estable de Paper.' }
  Get-File $picked.url (Join-Path $dest 'server.jar') ('Paper ' + $picked.v + ' build ' + $picked.id)
  $json = '{ "type": "paper", "version": "' + $picked.v + '", "jar": "server.jar", "startCommand": "", "installed": "' + (Get-Date).ToUniversalTime().ToString('s') + 'Z" }'
  Set-Content $meta -Value $json -Encoding ASCII
  Set-Content (Join-Path $dest 'eula.txt') -Value 'eula=true' -Encoding ASCII
}

# ---- Geyser + Floodgate (version para Paper/Spigot) ----
Write-Host 'Descargando Geyser y Floodgate...' -ForegroundColor Cyan
Get-File 'https://download.geysermc.org/v2/projects/geyser/versions/latest/builds/latest/downloads/spigot'    (Join-Path $dest 'plugins\Geyser-Spigot.jar')    'Geyser'
Get-File 'https://download.geysermc.org/v2/projects/floodgate/versions/latest/builds/latest/downloads/spigot' (Join-Path $dest 'plugins\floodgate-spigot.jar') 'Floodgate'

Write-Host ''
Write-Host 'LISTO. Servidor crossplay creado en:' -ForegroundColor Green
Write-Host $dest
Write-Host 'En MinePanel: Mis servidores > crossplay > Iniciar.'
Write-Host 'La primera vez MinePanel descarga solo la version de Java que necesite.'
