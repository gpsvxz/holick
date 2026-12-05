# Building an Android APK for HoloTell

HoloTell is pre-configured as an installable **Progressive Web App (PWA)** with a complete Web App Manifest, Service Worker, offline card image storage, mobile bottom navigation, and `capacitor.config.ts`.

You can generate an Android `.apk` using either **Option A (Fastest — TWA / PWABuilder)** or **Option B (Capacitor Native Wrapper)**.

---

## Option A: Trusted Web Activity (TWA) APK via PWABuilder or Bubblewrap (Recommended)

Because HoloTell already ships with a full PWA manifest (`manifest.webmanifest`), PNG icons (`192x192`, `512x512`, `maskable`), Service Worker, and `public/.well-known/assetlinks.json`:

1. Deploy HoloTell to your public HTTPS URL.
2. Visit **https://www.pwabuilder.com/** and enter your deployed URL — or run Bubblewrap locally:
   ```bash
   npm i -g @bubblewrap/cli
   bubblewrap init --manifest https://YOUR-DOMAIN/manifest.webmanifest
   bubblewrap build
   ```
3. Copy the SHA-256 fingerprint of your Android signing keystore into `public/.well-known/assetlinks.json` and redeploy so the APK launches full-screen without the Chrome URL bar.

---

## Option B: Capacitor Android Project (Direct APK with Android Studio)

1. Install Capacitor CLI and Android platform locally:
   ```bash
   npm install @capacitor/core
   npm install -D @capacitor/cli @capacitor/android
   ```
2. Build the production web bundle:
   ```bash
   npm run build
   ```
3. Initialize Android project using the included `capacitor.config.ts`:
   ```bash
   npx cap add android
   npx cap sync android
   ```
4. Open in Android Studio and build your signed APK:
   ```bash
   npx cap open android
   ```
   Then choose **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

> **Note on Live Market API & Google Sign-In in APK**:
> Set `server.url` in `capacitor.config.ts` to your deployed HTTPS HoloTell URL (or configure your Firebase Authorized Domains) so `/api/market`, `/api/card-image`, and Google Sign-In work seamlessly inside the Android WebView.
