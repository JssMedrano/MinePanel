# MinePanel para Android (APK)

App que abre la app de moderador de tu panel a pantalla completa, sin navegador.
Todo lo que ves viene del panel de tu PC, así que **se actualiza sola**: si cambias mods,
de versión de Minecraft, o se añaden funciones nuevas al panel, la app las muestra al momento.
No hace falta volver a compilar ni reinstalar el APK.

## Crear el APK (solo una vez)
1. Instala **Android Studio**: https://developer.android.com/studio (gratis, oficial de Google).
2. Ábrelo → **Open** → elige esta carpeta (`android-app`).
   La primera vez descarga lo que necesita (Gradle y el SDK de Android). Espera a que
   termine la barra de abajo a la derecha. Si te ofrece instalar algo que falta
   ("Install missing SDK platform"), acepta.
3. Menú **Build → Build App Bundle(s) / APK(s) → Build APK(s)**.
4. Cuando termine, el APK queda en `app/build/outputs/apk/debug/app-debug.apk`.

## Pasarlo al celular
- **Lo más fácil:** en el panel del PC entra en **📱 App del celular** → apartado **App Android (APK)**
  y escanea el código QR con el celular. Se descarga directamente.
- Ábrelo y pulsa **Instalar**. La primera vez Android pide permitir
  "instalar apps de origen desconocido" para el navegador o el gestor de archivos.

## Usarla
- Al abrirla te pide la dirección del panel (la que sale en el panel, por ejemplo `192.168.1.7:8080`).
- Entras con la contraseña del panel una vez; la sesión queda guardada.
- Para cambiar de servidor: pestaña **Más → 🔌 Cambiar dirección del servidor**.
- Desde fuera de casa: usa la dirección de un túnel TCP de playit.gg hacia el puerto del panel.

## Opcional: instalarla directamente con cable
Activa "Depuración USB" en el celular (Opciones de desarrollador), conéctalo al PC y pulsa ▶ **Run** en Android Studio.
