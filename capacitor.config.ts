/**
 * Capacitor configuration for building an Android APK from the Holick web build.
 * See APK_BUILD_GUIDE.md for build instructions.
 */
const config = {
  appId: 'id.holotell.app',
  appName: 'Holick',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    // Leave `url` unset for standalone offline-capable APK (built with `npm run build:apk`).
    // Or set `url` to your deployed HTTPS backend/GitHub Pages URL for instant OTA updates.
    cleartext: false,
  },
  android: {
    backgroundColor: '#0B1120',
    allowMixedContent: false,
  },
};

export default config;
