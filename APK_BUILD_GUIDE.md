# Building & Deploying the Holick Android APK

Holick supports direct automated APK builds and deployment right through your **GitHub Repository** using GitHub Actions, as well as Progressive Web App (PWA) and Trusted Web Activity (TWA) builds.

---

## 🚀 Deploy APK Directly Through GitHub (One-Click)

Your repository includes an automated GitHub Actions workflow (`.github/workflows/build-apk.yml`) that builds and deploys the APK for you without needing Android Studio or Java installed on your computer.

### Steps to Deploy:
1. Push your code to your GitHub repository.
2. In your GitHub repository, click on the **Actions** tab at the top.
3. In the left sidebar, click **Build & Deploy Holick Android APK**.
4. Click the **Run workflow** dropdown button on the right:
   - Check **"Publish as a downloadable GitHub Release"** (checked by default).
   - Click the green **Run workflow** button.
5. GitHub will compile the app and automatically create a **GitHub Release**!
6. Visit your repository's **Releases** page (`https://github.com/<your-username>/<your-repo>/releases`) to download **`Holick.apk`** directly to your Android device with one tap.

---

## 🔑 Where is the Signing Key's SHA-256 Fingerprint?

The SHA-256 fingerprint is the cryptographic signature of the certificate used to sign your Android APK. It is required for Android's **Digital Asset Links** (`assetlinks.json`) and Firebase Authentication to verify that the app running on the device belongs to your authorized domain.

Here is where to find it:

### 1. Directly in GitHub Actions (Automatic)
The GitHub Actions build workflow automatically extracts the SHA-256 fingerprint from the compiled APK!
- When the **Build & Deploy Holick Android APK** workflow finishes, click on the completed run.
- Under **Summary**, you will see a box titled **"Android Signing Certificate SHA-256 Fingerprint:"** with the exact value (e.g. `14:6D:E9:...`).

### 2. From Any Downloaded APK (Using Command Line)
If you already downloaded `Holick.apk` or `app-debug.apk`, run this command in your terminal:
```bash
keytool -printcert -jarfile Holick.apk
```
Look for the line that starts with `SHA256:`.

### 3. If Generating Your Own Release Keystore
If you create your own release keystore for production:
```bash
keytool -genkey -v -keystore my-release-key.jks -alias holick -keyalg RSA -keysize 2048 -validity 10000
```
Inspect its fingerprint with:
```bash
keytool -list -v -keystore my-release-key.jks -alias holick
```

### 4. If Using PWABuilder (for TWA)
When PWABuilder packages your site into an Android app:
- It creates and signs the package.
- It provides a download containing `assetlinks.json` already filled in with the signing key's SHA-256 fingerprint, or provides a copy of your `.keystore` file.

### 5. If Using Google Play App Signing
If you upload to the Google Play Store:
- Go to **Google Play Console** → Select your app.
- Go to **Release → Setup → App Integrity**.
- Under **App signing key certificate**, copy the **SHA-256 certificate fingerprint**.

---

## 📋 What to Do With Your SHA-256 Fingerprint

1. Open `public/.well-known/assetlinks.json`.
2. Replace `"REPLACE_WITH_YOUR_ANDROID_SIGNING_KEY_SHA256_FINGERPRINT"` with your fingerprint:
   ```json
   [
     {
       "relation": ["delegate_permission/common.handle_all_urls"],
       "target": {
         "namespace": "android_app",
         "package_name": "com.holick.app",
         "sha256_cert_fingerprints": [
           "14:6D:E9:XX:XX:XX:..."
         ]
       }
     }
   ]
   ```
3. In [Firebase Console](https://console.firebase.google.com/):
   - Go to **Project Settings → Your apps → Android app (`com.holick.app`)**.
   - Click **Add fingerprint** and paste the SHA-256 value so Firebase allows your Android app to authenticate.
