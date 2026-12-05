# ==========================================================
#  Teclas comodas para el pack RPG Medieval (sin choques)
#  Uso: abre el juego UNA vez con los mods, cierralo y ejecuta esto.
#  Edita solo las lineas de teclas de options.txt (hace copia antes).
# ==========================================================
$ErrorActionPreference = 'Stop'

$opt = $args[0]
if (-not $opt) { $opt = Join-Path $env:APPDATA '.minecraft\options.txt' }
if ((Test-Path $opt) -and (Get-Item $opt).PSIsContainer) { $opt = Join-Path $opt 'options.txt' }
if (-not (Test-Path $opt)) {
  Write-Host 'No encontre options.txt en:' -ForegroundColor Red
  Write-Host ('  ' + $opt)
  Write-Host 'Arrastra la carpeta del juego (la que tiene options.txt y mods) sobre CONFIGURAR-TECLAS.bat'
  exit 1
}

$K = 'key.keyboard.'
$U = 'key.keyboard.unknown'
# nombre de la accion => tecla[:MODIFICADOR]
$map = [ordered]@{
  # --- Movimiento y basicas (vanilla) ---
  'key.forward'='w'; 'key.left'='a'; 'key.back'='s'; 'key.right'='d'
  'key.jump'='space'; 'key.sneak'='left.shift'; 'key.sprint'='left.control'
  'key.attack'='MOUSE:left'; 'key.use'='MOUSE:right'; 'key.pickItem'='MOUSE:middle'
  'key.inventory'='e'; 'key.drop'='q'; 'key.swapOffhand'='h'
  'key.chat'='t'; 'key.command'='slash'; 'key.playerlist'='tab'
  'key.togglePerspective'='f5'; 'key.screenshot'='f2'; 'key.fullscreen'='f11'
  'key.advancements'='l'; 'key.socialInteractions'='NONE'
  'key.saveToolbarActivator'='NONE'; 'key.loadToolbarActivator'='NONE'
  'key.smoothCamera'='NONE'; 'key.spectatorOutlines'='NONE'
  'key.hotbar.1'='1'; 'key.hotbar.2'='2'; 'key.hotbar.3'='3'; 'key.hotbar.4'='4'; 'key.hotbar.5'='5'
  'key.hotbar.6'='6'; 'key.hotbar.7'='7'; 'key.hotbar.8'='8'; 'key.hotbar.9'='9'

  # --- Combate ---
  'keybinds.combatroll.roll'='left.alt'
  'keybinds.bettercombat.feint'='z'
  'keybinds.bettercombat.toggle_mine_with_weapons'='NONE'
  'key.simplyswords.mainhand_ability'='v'
  'key.simplyswords.offhand_ability'='v:SHIFT'
  'key.cataclysm.ability'='y'
  'key.cataclysm.helmet_ability'='y:SHIFT'
  'key.cataclysm.chestplate_ability'='y:CONTROL'
  'key.cataclysm.boots_ability'='y:ALT'

  # --- Magia: Iron's Spells (principal) ---
  'key.irons_spellbooks.spell_quick_cast_1'='r'
  'key.irons_spellbooks.spell_quick_cast_2'='f'
  'key.irons_spellbooks.spell_quick_cast_3'='g'
  'key.irons_spellbooks.spell_quick_cast_4'='r:SHIFT'
  'key.irons_spellbooks.spell_quick_cast_5'='f:SHIFT'
  'key.irons_spellbooks.spell_quick_cast_6'='g:SHIFT'
  'key.irons_spellbooks.spell_quick_cast_7'='NONE'; 'key.irons_spellbooks.spell_quick_cast_8'='NONE'
  'key.irons_spellbooks.spell_quick_cast_9'='NONE'; 'key.irons_spellbooks.spell_quick_cast_10'='NONE'
  'key.irons_spellbooks.spell_quick_cast_11'='NONE'; 'key.irons_spellbooks.spell_quick_cast_12'='NONE'
  'key.irons_spellbooks.spell_quick_cast_13'='NONE'; 'key.irons_spellbooks.spell_quick_cast_14'='NONE'
  'key.irons_spellbooks.spell_quick_cast_15'='NONE'
  'key.irons_spellbooks.spellbook_cast'='c'
  'key.irons_spellbooks.spell_wheel'='x'
  'key.irons_spellbooks.spell_wheel_toggle'='NONE'

  # --- Magia: Ars Nouveau (con Ctrl) ---
  'key.ars_nouveau.qc1'='r:CONTROL'; 'key.ars_nouveau.qc2'='f:CONTROL'; 'key.ars_nouveau.qc3'='g:CONTROL'
  'key.ars_nouveau.qc4'='NONE'; 'key.ars_nouveau.qc5'='NONE'; 'key.ars_nouveau.qc6'='NONE'
  'key.ars_nouveau.qc7'='NONE'; 'key.ars_nouveau.qc8'='NONE'; 'key.ars_nouveau.qc9'='NONE'; 'key.ars_nouveau.qc10'='NONE'
  'key.ars_nouveau.open_book'='c:CONTROL'
  'key.ars_nouveau.next_slot'='x:CONTROL'
  'key.ars_nouveau.previous_slot'='z:CONTROL'
  'key.ars_nouveau.familiar_toggle'='v:CONTROL'
  'key.ars_nouveau.selection_hud'='NONE'
  'key.ars_nouveau.head_curio_hotkey'='NONE'

  # --- Personaje y progresion ---
  'key.puffish_skills.open'='k'
  'key.levelup.open_gui'='j'
  'key.levelup.upgrade_con'='NONE'; 'key.levelup.upgrade_str'='NONE'; 'key.levelup.upgrade_dex'='NONE'
  'key.levelup.upgrade_vit'='NONE'; 'key.levelup.upgrade_end'='NONE'; 'key.levelup.upgrade_wis'='NONE'
  'key.levelup.upgrade_int'='NONE'
  'key.curios.open.desc'='i'
  'key.relics.ability_list'='k:SHIFT'
  'key.apotheosis.toggle_radial_mining'='NONE'
  'artifacts.key.night_vision_goggles.toggle'='n'
  'artifacts.key.universal_attractor.toggle'='n:SHIFT'
  'artifacts.key.helium_flamingo.activate'='NONE'

  # --- Camara al hombro ---
  'key.shouldersurfing.swap_shoulder'='o'
  'key.shouldersurfing.free_look'='grave.accent'
  'key.shouldersurfing.adjust_camera_left'='NONE'; 'key.shouldersurfing.adjust_camera_right'='NONE'
  'key.shouldersurfing.adjust_camera_in'='NONE'; 'key.shouldersurfing.adjust_camera_out'='NONE'
  'key.shouldersurfing.adjust_camera_up'='NONE'; 'key.shouldersurfing.adjust_camera_down'='NONE'
  'key.shouldersurfing.toggle_camera_coupling'='NONE'

  # --- Mapa (Xaero) y shaders (Oculus) ---
  'gui.xaero_open_map'='m'
  'gui.xaero_new_waypoint'='b:SHIFT'
  'gui.xaero_waypoints_key'='u'
  'gui.xaero_minimap_settings'='f8'
  'gui.xaero_pac_key_open_menu'='apostrophe'

  # --- Inventario, dinero y utilidades ---
  'key.sophisticatedbackpacks.open_backpack'='b'
  'key.sophisticatedbackpacks.tool_swap'='NONE'
  'key.sophisticatedbackpacks.inventory_interaction'='NONE'
  'key.sophisticatedbackpacks.toggle_upgrade_1'='NONE'; 'key.sophisticatedbackpacks.toggle_upgrade_2'='NONE'
  'key.sophisticatedbackpacks.toggle_upgrade_3'='NONE'; 'key.sophisticatedbackpacks.toggle_upgrade_4'='NONE'
  'key.sophisticatedbackpacks.toggle_upgrade_5'='NONE'
  'key.lightmanscurrency.open_wallet'='p'
  'key.lightmanscurrency.portable_atm'='NONE'
  'key.lightmanscurrency.portable_terminal'='NONE'
  'key.corpse.death_history'='NONE'
  'iris.keybind.wireframe'='NONE'
  'iris.keybind.shaderPackSelection'='f6'
  'iris.keybind.toggleShaders'='f7'
  'iris.keybind.reload'='NONE'
}

# Acciones que solo funcionan dentro de menus o que son modificadores: no cuentan como choque
$ignorar = 'jei|emi|mousetweaks|mouse_tweaks|spell_bar_modifier|jade\.|inventory_?sorter|key\.hotbar|key\.carry'
# Teclas libres para mover lo que choque
$libres = @('keypad.1','keypad.2','keypad.3','keypad.4','keypad.5','keypad.6','keypad.7','keypad.8','keypad.9','keypad.0',
            'page.up','page.down','home','end','insert','delete','f8','f9','period','comma','semicolon','left.bracket','right.bracket')

function ToVal($spec) {
  if ($spec -eq 'NONE') { return $U }
  $mod = ''
  if ($spec -match '^(.*):(SHIFT|CONTROL|ALT)$') { $spec = $Matches[1]; $mod = ':' + $Matches[2] }
  if ($spec -like 'MOUSE:*') { return 'key.mouse.' + $spec.Substring(6) + $mod }
  return $K + $spec + $mod
}

$lines = Get-Content $opt -Encoding UTF8
Copy-Item $opt ($opt + '.antes-de-teclas.bak') -Force

$byName = [ordered]@{}
$order  = @()
$other  = @()
foreach ($l in $lines) {
  if ($l -match '^key_(.+?):(key\..+)$') { $byName[$Matches[1]] = $Matches[2]; $order += $Matches[1] }
  else { $other += $l }
}

# 1) Aplicar el mapa
$aplicadas = 0
foreach ($n in $map.Keys) { $byName[$n] = ToVal $map[$n]; if (-not ($order -contains $n)) { $order += $n }; $aplicadas++ }

# 2) Resolver choques: lo del mapa manda; lo demas se mueve a una tecla libre
$usadas = @{}
foreach ($n in $map.Keys) { $v = $byName[$n]; if ($v -ne $U) { $usadas[$v] = $n } }
foreach ($v in $byName.Values) { foreach ($t in $libres) { if ($v -eq ($K + $t)) { $libres = $libres | Where-Object { $_ -ne $t } } } }
$movidas = @()
foreach ($n in $order) {
  if ($map.Contains($n)) { continue }
  $v = $byName[$n]
  if ($v -eq $U -or $n -match $ignorar) { continue }
  if ($usadas.ContainsKey($v)) {
    if ($libres.Count) { $nuevo = $K + $libres[0]; $libres = @($libres | Select-Object -Skip 1) } else { $nuevo = $U }
    $movidas += ('  {0}  ({1} ya era de {2})  ->  {3}' -f $n, $v, $usadas[$v], $nuevo)
    $byName[$n] = $nuevo; $v = $nuevo
  }
  if ($v -ne $U) { $usadas[$v] = $n }
}

$out = @($other) + @($order | ForEach-Object { 'key_' + $_ + ':' + $byName[$_] })
[IO.File]::WriteAllLines($opt, $out, (New-Object Text.UTF8Encoding($false)))

Write-Host ''
Write-Host ('LISTO: ' + $aplicadas + ' teclas configuradas en ' + $opt) -ForegroundColor Green
Write-Host ('Copia del original: ' + $opt + '.antes-de-teclas.bak')
if ($movidas.Count) {
  Write-Host ''
  Write-Host 'Teclas de otros mods que chocaban y se movieron:' -ForegroundColor Yellow
  $movidas | ForEach-Object { Write-Host $_ }
} else { Write-Host 'No quedo ningun choque.' }
