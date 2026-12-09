/**
 * Capacitor configuration for building an Android APK from the Holick web build.
 * See APK_BUILD_GUIDE.md for build instructions.
 */
const config = {
  appId: 'com.holick.app',
  appName: 'Holick',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    // Leave `url` unset for standalone offline-capable APK (built with `npm run build:apk`).
    // Or set `url` to your deployed HTTPS backend/GitHub Pages URL for instant OTA updates.
    cleartext: false,
  },
  plugins: {
    GoogleAuth: {
      scopes: ['profile', 'email'],
      serverClientId: '626720783867-ul66eksotngpkb0ofmp79nuc31g3s14r.apps.googleusercontent.com',
      forceCodeForRefreshToken: true,
    },
  },
  android: {
    backgroundColor: '#0B1120',
    allowMixedContent: false,
  },
};

export default config;
