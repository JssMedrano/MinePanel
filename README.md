# ⛏ MinePanel

Panel web estilo **Aternos** para controlar un servidor de Minecraft que corre en tu propio PC.
Desde el navegador (o desde el celular) puedes encender el servidor, instalar mods desde Modrinth,
cambiar de versión, hacer respaldos, moderar jugadores, darles ítems y chatear con ellos.

Todo funciona en tu red local: no necesita ningún servicio de pago ni abrir puertos del router.

---

## Índice

- [Funciones](#funciones)
- [Requisitos](#requisitos)
- [Instalación](#instalación)
- [Configuración](#configuración)
- [Primer uso](#primer-uso)
- [Jugar desde otras redes](#jugar-desde-otras-redes)
- [Jugadores de celular (Bedrock)](#jugadores-de-celular-bedrock)
- [App del celular](#app-del-celular)
- [Scripts incluidos](#scripts-incluidos)
- [Estructura del proyecto](#estructura-del-proyecto)
- [Seguridad](#seguridad)
- [Problemas comunes](#problemas-comunes)

---

## Funciones

**Servidor**
- Iniciar, detener, reiniciar y forzar el cierre, con estado y jugadores en tiempo real.
- Aceptar el EULA con un clic y reinicio automático si el servidor se cae.
- Detecta servidores "huérfanos" que quedaron abiertos y permite cerrarlos.
- Descarga sola la versión de **Java** que necesita cada versión de Minecraft (Java 8, 17 o 21).

**Versiones y servidores**
- Instala **Vanilla, Paper, Purpur, Fabric o Forge** en la versión de Minecraft que elijas.
- Cada servidor vive en su propia carpeta dentro de `servidores/` y puedes cambiar entre ellos.

**Mods y plugins**
- Buscar, instalar y quitar mods de **Modrinth** (con sus dependencias), también pegando un enlace.
- Avisa si un mod es de otra versión o de otro cargador, si le falta una dependencia, y sugiere la versión correcta.
- Etiquetas que indican si un mod es solo del servidor o si los jugadores también lo necesitan.
- Logos de cada mod y botón para abrir la carpeta de mods.

**Mundo y respaldos**
- Respaldos del mundo o completos, manuales o automáticos cada X horas; descargar, subir y restaurar.
- Resetear el mundo (con semilla aleatoria o la que elijas).

**Jugadores y moderación**
- Whitelist, OP, kick, ban, modo de juego, curar, efectos, invencibilidad por unos segundos.
- Teletransportar: ir hacia un jugador, traerlo, o enviarlo a coordenadas.
- Coordenadas favoritas por mundo y puntos de reaparición.
- **Dar ítems** con un menú igual al inventario creativo: categorías, pestañas por mod, fotos de los ítems y **nombres en español**.
- Ver y editar el inventario de un jugador, reparar ítems (también de mods), **ordenar el inventario** y **guardar en cofres cercanos** sin tocar la barra rápida.
- Invocar criaturas donde quieras.

**Chat**
- Chat **General** con el estilo del chat de Minecraft: muestra todo lo que pasa en el servidor.
- Un chat privado por jugador (estilo WhatsApp). Los jugadores responden escribiendo `@admin` en el juego.

**Otros**
- Consola en vivo con autocompletado de comandos, ítems y jugadores.
- Editor de `server.properties` con interruptores y explorador de archivos.
- Subir texturas (resource packs) y dejarlas configuradas en el servidor.
- Soporte para jugadores de **Bedrock** (celular/consola) con Geyser y Floodgate.
- App para el celular (página web instalable o APK de Android) siempre sincronizada con el panel.

---

## Requisitos

| Necesitas | Para qué | Dónde conseguirlo |
|---|---|---|
| **Windows 10 u 11** | Los archivos `.bat`/`.ps1` y algunos botones (abrir carpetas) son de Windows | — |
| **Node.js 20 LTS o más nuevo** | Corre el panel | https://nodejs.org |
| **Java** | Corre el servidor de Minecraft | El panel lo **descarga solo** a la carpeta `java/` (de [Adoptium](https://adoptium.net)). Si prefieres, instálalo tú. |
| **Minecraft Java instalado** (opcional) | Las fotos y los nombres en español de los ítems normales salen de tu juego. Si no está, los nombres se descargan de Mojang. | — |
| **Android Studio** (opcional) | Solo si quieres generar el APK de la app del celular | https://developer.android.com/studio |

Puertos que usa:

| Puerto | Uso |
|---|---|
| `8080` (TCP) | El panel web (se cambia en `config.json`) |
| `25565` (TCP) | Servidor de Minecraft Java |
| `19132` (UDP) | Jugadores de Bedrock (solo si activas Geyser) |

---

## Instalación

1. **Descarga el proyecto**
   ```bash
   git clone https://github.com/JssMedrano/MinePanel.git
   ```
   o usa el botón **Code → Download ZIP** y descomprímelo.

2. **Instala Node.js** desde https://nodejs.org (versión LTS) si no lo tienes.

3. **Haz doble clic en `INICIAR.bat`.**
   La primera vez instala las dependencias (`npm install`) y crea `config.json` con los valores por defecto.
   Luego abre http://localhost:8080 en tu navegador.

> En Linux o macOS también puedes arrancarlo a mano con `npm install` y `npm start`
> (los scripts `.bat` y `.ps1` son solo para Windows).

---

## Configuración

La configuración vive en `config.json` (no se sube a GitHub porque tiene tu contraseña).
Tienes un ejemplo en [`config.example.json`](config.example.json). Casi todo se puede cambiar también
desde **Ajustes del panel**.

| Campo | Qué es | Ejemplo |
|---|---|---|
| `port` | Puerto del panel | `8080` |
| `password` | Contraseña para entrar al panel. **Cámbiala**: por defecto es `cambiar123` | `"una-contraseña-larga"` |
| `serverDir` | Carpeta del servidor activo | `"C:\\MinePanel\\servidores\\paper-1.21.1"` |
| `jar` | Nombre del `.jar` del servidor | `"server.jar"` |
| `startCommand` | Comando de inicio propio (vacío = usa `java -jar`). Para Forge 1.17+ usa `run.bat nogui` | `"run.bat nogui"` |
| `javaPath` | Java a usar (`java` = el que elija el panel) | `"java"` |
| `minRam` / `maxRam` | Memoria del servidor | `"1G"` / `"4G"` |
| `extraArgs` | Argumentos extra para Java | `""` |
| `publicAddress` | Dirección que verán tus amigos (por ejemplo, la de playit.gg) | `"ejemplo.joinmc.link"` |
| `autoRestart` | Reiniciar el servidor si se cae | `true` |
| `autoBackupHours` / `keepBackups` | Respaldo automático cada X horas (0 = apagado) y cuántos guardar | `6` / `10` |
| `myPlayer` | Tu nombre en Minecraft (para "ir", "traer", tu inventario…) | `"Steve"` |
| `bedrockAddress` | Dirección para jugadores de Bedrock | `"ejemplo.ply.gg:19132"` |
| `minecraftDir` | Carpeta de tu Minecraft si no es la normal (`%APPDATA%\.minecraft`) | `""` |
| `itemLang` | Idioma de los nombres de ítems (`es_mx`, `es_es`, `en_us`…) | `"es_mx"` |

> En las rutas de Windows dentro de `config.json` usa doble barra: `C:\\carpeta\\servidor`.

---

## Primer uso

1. Entra a http://localhost:8080 con tu contraseña.
2. Ve a **Versiones**, elige el tipo (Paper, Fabric, Forge…) y la versión de Minecraft, y pulsa **⬇ Descargar y activar**.
3. En **Servidor**, acepta el **EULA** y pulsa **Iniciar**.
4. En **Ajustes del panel**, escribe tu nombre en *Tu nombre en Minecraft*.
5. Conéctate desde Minecraft a `localhost` (mismo PC) o a `IP-DE-TU-PC:25565` (misma red).

**Forge 1.17 o más nuevo:** el panel lo configura solo con `run.bat nogui`.
La memoria se cambia en `user_jvm_args.txt` (pestaña **Archivos**).

---

## Jugar desde otras redes

Sin tocar el router puedes usar un túnel gratuito como **[playit.gg](https://playit.gg)**:

1. Crea una cuenta en playit.gg e instala su programa en el PC del servidor.
2. Crea un túnel **Minecraft Java** apuntando a `localhost:25565`.
3. Copia la dirección que te da y ponla en **Ajustes → Dirección pública** para tenerla siempre a mano.

> Si juegas en el **mismo PC** del servidor, conéctate a `localhost`, no a la dirección del túnel:
> con muchos mods el túnel puede cortar la conexión al cargar el mundo.

---

## Jugadores de celular (Bedrock)

1. En la pestaña **Móvil (Bedrock)** activa el soporte: el panel instala **Geyser** y **Floodgate**
   (servidores Paper/Purpur como plugins; Fabric como mods) y los configura solo.
2. Para jugar desde otras redes, crea en playit.gg un túnel **Minecraft Bedrock** (UDP) a `localhost:19132`
   y pega la dirección en el panel.
3. Los jugadores de Bedrock aparecen con un punto delante del nombre (por ejemplo `.Steve`).

También puedes crear un servidor crossplay listo para usar con `CREAR-CROSSPLAY.bat` (ver abajo).

---

## App del celular

Hay dos formas de usar el panel en el celular (debe estar en la misma red Wi-Fi que el PC):

- **Página web:** en el panel ve a **📱 App del celular** y escanea el código QR.
  Desde el navegador del celular puedes "Agregar a la pantalla de inicio".
- **APK de Android:** abre la carpeta `android-app/` en **Android Studio** y usa
  **Build → Generate Bundle(s)/APK(s) → Generate APK(s)**. Los pasos detallados están en
  [`android-app/LEEME-APK.md`](android-app/LEEME-APK.md).
  Cuando el APK existe, el panel lo ofrece con su propio código QR para instalarlo.

La app no hay que volver a generarla cuando cambias el panel: siempre carga lo último desde tu PC
y se sincroniza sola al cambiar de versión, de mods o al restaurar un respaldo.

---

## Scripts incluidos

| Archivo | Qué hace |
|---|---|
| `INICIAR.bat` | Instala dependencias si faltan, abre el navegador y arranca el panel. |
| `CREAR-CROSSPLAY.bat` | Crea `servidores/crossplay` con Paper + Geyser + Floodgate (PC + celular). No toca tus otros servidores. |
| `CREAR-PACK-RPG.bat` | Crea un servidor Forge 1.20.1 con un pack de mods RPG medieval descargado de Modrinth, y deja en `packs/` los mods que deben instalar los jugadores. |
| `CONFIGURAR-TECLAS.bat` | Ajusta las teclas del pack RPG en `options.txt` para que no choquen (hace copia antes). |

---

## Estructura del proyecto

```
MinePanel/
├── server.js          # Servidor web, proceso de Minecraft, consola y WebSocket
├── extras.js          # Versiones, servidores, respaldos y reset del mundo
├── modcheck.js        # Lectura de mods y avisos de compatibilidad
├── modrinth.js        # Búsqueda e instalación de mods + soporte Bedrock
├── moderation.js      # Chat, invocar, inventarios, ordenar y guardar en cofres
├── icons.js           # Fotos de ítems y logos de mods
├── names.js           # Nombres de ítems en español
├── javamgr.js         # Descarga y elige la versión de Java correcta
├── public/            # Panel web (index.html, app.js) y app del celular (movil.html, movil.js)
├── android-app/       # Proyecto de Android Studio para el APK
├── data/vanilla.json  # Lista base de ítems, bloques y criaturas
├── *.bat / *.ps1      # Scripts de Windows
│
│   (se crean al usarlo, no se suben a GitHub)
├── config.json        # Tu configuración y contraseña
├── servidores/        # Tus servidores y mundos
├── java/              # Java descargado por el panel
├── backups/           # Respaldos
├── packs/             # Texturas y packs de mods
└── data/chat.json     # Historial del chat
```

---

## Seguridad

- **Cambia la contraseña** por defecto (`cambiar123`) antes de usarlo.
- El panel está pensado para tu **red local**. No abras el puerto `8080` a Internet:
  quien entre puede controlar el servidor y los archivos de esa carpeta.
- `config.json` (contraseña), tus mundos, respaldos y el historial del chat están en `.gitignore`
  para que nunca se suban a GitHub.
- La primera vez Windows pedirá permiso del Firewall para Node.js: acéptalo **solo en redes privadas**.

---

## Problemas comunes

| Problema | Solución |
|---|---|
| "El puerto 8080 ya está en uso" | Ya hay un MinePanel abierto. Ciérralo (o termina `node.exe` en el Administrador de tareas) y vuelve a abrir `INICIAR.bat`. |
| Aparece "Reinicia MinePanel" | Se actualizaron archivos del panel: cierra la ventana negra y abre `INICIAR.bat` otra vez. |
| No entro desde el celular u otro PC | Usa la IP que muestra la ventana negra (`http://192.168.x.x:8080`) y permite Node.js en el Firewall para redes privadas. |
| El servidor no arranca: "Failed to load datapacks" | El mundo usaba un mod que quitaste. Vuelve a ponerlo o resetea el mundo. |
| Me quedo en "Cargando terreno" y me desconecta | Tus mods del juego no coinciden con los del servidor, o te conectas por el túnel desde el mismo PC (usa `localhost`). |
| No salen las fotos o los nombres en español de los ítems | Abre una vez Minecraft en la misma versión del servidor, o indica `minecraftDir` en Ajustes. |
| Error de Java al iniciar | El panel descarga Java solo; si falla, instala Java desde https://adoptium.net y pon su ruta en `javaPath`. |
