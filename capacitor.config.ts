/**
 * Capacitor configuration for building an Android APK from the HoloTell web build.
 * See APK_BUILD_GUIDE.md for build instructions.
 */
const config = {
  appId: 'id.holotell.app',
  appName: 'HoloTell',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    // When running in APK mode pointing to your hosted HoloTell backend API,
    // set url to your deployed HTTPS origin (e.g., https://your-holotell-domain.run.app)
    // so /api/market, /api/history, and /api/card-image work seamlessly.
    cleartext: false,
  },
  android: {
    backgroundColor: '#0B1120',
    allowMixedContent: false,
  },
};

export default config;
