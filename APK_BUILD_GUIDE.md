# Building an Android APK for Holick

Holick is pre-configured as an installable **Progressive Web App (PWA)** with a complete Web App Manifest, Service Worker, offline card image storage, `capacitor.config.ts`, `public/.well-known/assetlinks.json`, and an automated GitHub Actions APK builder.

---

## Option A: Trusted Web Activity (TWA) APK via PWABuilder or Bubblewrap (Recommended)

This is the easiest and best option when your app is live on **GitHub Pages (`https://<username>.github.io/...`)** because it runs inside Chrome's engine, so **Google Sign-In works natively**, and updates automatically whenever you push to GitHub:

1. Deploy Holick to GitHub Pages (push to `main` and enable **Settings → Pages → Source: GitHub Actions**).
2. Visit **https://www.pwabuilder.com/** and enter your GitHub Pages URL (e.g., `https://<username>.github.io/holick/`) → click **Package for stores → Android** to download your APK — or use Bubblewrap locally:
   ```bash
   npm i -g @bubblewrap/cli
   bubblewrap init --manifest https://<username>.github.io/holick/manifest.webmanifest
   bubblewrap build
   ```
3. Copy the SHA-256 fingerprint of your Android signing keystore into `public/.well-known/assetlinks.json` and push to redeploy so the APK opens full-screen without the Chrome address bar.

---

## Option B: One-Click Capacitor APK via GitHub Actions (No Android Studio Needed)

If you want a standalone `.apk` built in the cloud without installing Android Studio locally:

1. Go to your GitHub repository → **Actions** tab.
2. Select **Build Holick Android APK** → click **Run workflow**.
3. When finished, download the **`holick-debug-apk`** artifact (`app-debug.apk`) and install it on your Android phone.

> **Note on Google Sign-In in Capacitor WebView**:
> Android WebView (`https://localhost`) restricts Google OAuth popups (`disallowed_useragent`). Standalone Capacitor APKs work best for **Local / Guest mode, Portfolio, Wishlist, and Market Prices**; for full **Google Sign-In + Admin Dashboard**, use **Option A (TWA APK)** or install the PWA directly from Chrome ("Add to Home screen").

---

## Option C: Local Capacitor Android Build (With Android Studio)

1. Build the static APK web bundle (`VITE_STATIC_SITE=true`, root `/`):
   ```bash
   npm install --legacy-peer-deps
   npm run build:apk
   ```
2. Install Capacitor and initialize the Android project:
   ```bash
   npm install --no-save --legacy-peer-deps @capacitor/core @capacitor/cli @capacitor/android
   npx cap add android
   npx cap sync android
   ```
3. Open in Android Studio and build your APK (**Build → Build Bundle(s) / APK(s) → Build APK(s)**):
   ```bash
   npx cap open android
   ```
   Or build directly from the terminal:
   ```bash
   cd android && ./gradlew assembleDebug
   ```
