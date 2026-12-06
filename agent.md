# Agent Execution Guide — Converting AirHub (RelayLine) to Android in Google AI Studio

This repository currently contains the working **AirHub / RelayLine** Web application (React + Vite + Express/WebSocket + Firebase Firestore + Web Crypto E2EE + WebRTC) alongside the complete Android conversion blueprint (`/android-dev.md`).

Follow these exact instructions when running inside **Google AI Studio's Android framework** (whether importing via GitHub, Cross-Framework Rewrite, or Android Migration).

---

## 0. Mandatory Pre-Flight Reading & Rules

Before creating or deleting any code files:
1. **Read** `/android-dev.md`, `/firebase-blueprint.json`, `/firestore.rules`, and `/firebase-applet-config.json`.
2. **Skill Check**:
   - Read `/skills/system_skills/firebase-integration-android/SKILL.md` (if present in the Android workspace) before calling `set_up_firebase`.
   - Follow `/skills/system_skills/github_import_migration/references/android.md` for all Gradle/SDK/Signing/Secrets rules.
3. **Do-Not-Delete-First Rule**:
   - **NEVER delete `src/`, `server.ts`, or `firebase-blueprint.json` at the start!** Keep the TypeScript source files intact as your ground-truth reference for E2EE wire encoding, Firestore payloads, WebSocket signaling frames, and UI flows until `./gradlew assembleDebug` (`compile_applet`) passes cleanly.
4. **Toolchain & Build Constraints (Hard Rules)**:
   - Target **Kotlin + Jetpack Compose (Material 3)** with **Gradle Kotlin DSL**.
   - Target **JDK 21**, **Android SDK 36** (`compileSdk = 36`, `targetSdk = 36`, `minSdk = 26`), **AGP 9.1.1**, **Gradle 9.3.1**.
   - **Never add product flavors** — APK output path MUST stay `app/build/outputs/apk/debug/app-debug.apk`.
   - **Never modify `debug.keystore`** or `debug.keystore.base64`. Point debug signing to `file("${rootDir}/debug.keystore")` with password `android` and alias `androiddebugkey`.
   - **No `androidTest/` instrumented tests** (no ADB/emulator shell access). Use JVM unit tests (`test/`) if testing crypto parity.
   - **Keep App Name**: Preserve `RelayLine` in `metadata.json` (do not rename `metadata.json`).

---

## 1. Step-by-Step Execution Plan

### Phase 1 — Provision Firebase for Android
1. Ensure Firebase is provisioned for the Android package (default `com.relayline.airhub`) using the `set_up_firebase` tool (never hand-write dummy `google-services.json` or `firebase_applet_config.xml`):
   - First call `set_up_firebase` with `userConfirmedTermsAcceptedInUI: false`, `platform: "android"`, `requestedProducts: ["firestore"]`, `FirebaseProjectID: "gen-lang-client-0843911933"`, `databaseId: "ai-studio-relayline-6229470a-4491-4291-8804-725bdd4ab49a"`, and `androidConfig` containing the container's package name, SHA-1, and SHA-256. **Stop and wait for user approval.**
   - After user acceptance, call `set_up_firebase` with `userConfirmedTermsAcceptedInUI: true` and identical parameters.
2. Verify `app/google-services.json` and `app/src/main/res/values/firebase_applet_config.xml` exist and contain the named database ID `ai-studio-relayline-6229470a-4491-4291-8804-725bdd4ab49a`.
3. Deploy or verify `/firestore.rules` stays untouched so existing Web clients and new Android clients share identical security enforcement.

### Phase 2 — Gradle, Secrets & Manifest Scaffolding
1. Inspect existing root Gradle files in the AI Studio Android template (`settings.gradle.kts`, `build.gradle.kts`, `gradle/libs.versions.toml`, `gradle/wrapper/gradle-wrapper.properties`, `app/build.gradle.kts`) and preserve compatible container versions (`compileSdk = 36`, `targetSdk = 36`, AGP `9.1.1`, Gradle `9.3.1`).
2. Wire **Secrets Gradle Plugin** (`com.google.android.libraries.mapsplatform.secrets-gradle-plugin` v`2.0.1`) with:
   - `buildFeatures { buildConfig = true; compose = true }`
   - `secrets { propertiesFileName = ".env"; defaultPropertiesFileName = ".env.example" }`
   - Read `BuildConfig.RELAY_BASE_URL`, `BuildConfig.GOOGLE_WEB_CLIENT_ID`, and `BuildConfig.FIRESTORE_DATABASE_ID` cleanly from `.env.example` / `.env`.
3. Add required dependencies:
   - Jetpack Compose BOM + Material 3 + Material Icons Extended + Navigation Compose
   - Firebase BOM (`firebase-auth-ktx`, `firebase-firestore-ktx`) + `com.google.gms.google-services` plugin
   - Credential Manager (`androidx.credentials:credentials`, `androidx.credentials:credentials-play-services-auth`, `com.google.android.libraries.identity.googleid:googleid`)
   - Security Crypto (`androidx.security:security-crypto`) for `EncryptedSharedPreferences`
   - Networking & Images (`com.squareup.okhttp3:okhttp`, `io.coil-kt:coil-compose`, `org.jetbrains.kotlinx:kotlinx-serialization-json`)
   - Native WebRTC (`io.getstream:stream-webrtc-android`)
4. Configure `AndroidManifest.xml` with all permissions & foreground service types from `/android-dev.md` Section 9 (`INTERNET`, `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `POST_NOTIFICATIONS`, `FOREGROUND_SERVICE_CAMERA`, `FOREGROUND_SERVICE_MICROPHONE`, `FOREGROUND_SERVICE_MEDIA_PROJECTION`) plus `FileProvider`.

### Phase 3 — Core Data, E2EE Crypto & Relay Transport
1. **Models & Limits (`data/model/`)**: Port every interface from `src/types/chat.ts` and `BLUEPRINT_LIMITS` from `src/lib/firebase.ts`.
2. **Named Firestore Instance (`data/firebase/FirebaseProvider.kt`)**:
   - Initialize `FirebaseFirestore.getInstance(FirebaseApp.getInstance(), databaseId)` using `@string/firestore_database_id`. **Never** call default `FirebaseFirestore.getInstance()` without the database ID!
3. **Byte-Exact E2EE Crypto (`data/crypto/E2eeCryptoManager.kt`)**:
   - Port `src/lib/e2ee.ts` with 100% Web-Crypto compatibility:
     - ECDH `secp256r1` (`P-256`).
     - Pad/trim JWK `x`, `y`, `d` to **exact 32 unsigned bytes** -> unpadded Base64URL.
     - Derive conversation AES key directly from `KeyAgreement.getInstance("ECDH").generateSecret()` (32 raw bytes, **NO HKDF**!) wrapped in `SecretKeySpec(secret, "AES")`.
     - AES-256-GCM (`AES/GCM/NoPadding`, 12-byte random IV, 128-bit tag), `iv` and `ciphertext` encoded in **standard Base64** (`Base64.NO_WRAP`).
     - Persist up to 12 historical `SyncedPrivateKeyJwk` keys in `EncryptedSharedPreferences` and synchronize with `/users/{uid}/private/settings` (`e2eeSyncedKey`, `e2eeKeyHistory`).
   - Add a local JVM JUnit test verifying JWK coordinate 32-byte normalization, ECDH key agreement symmetry, and AES-GCM round-trip!
4. **Firestore & Auth Repositories**:
   - Implement Google Sign-In via Credential Manager exchanging ID token with Firebase Auth (`email_verified == true` verified).
   - Match every Firestore query and mutation to `/firestore.rules` (dual queries for `/conversations/{id}/messages` `senderId == uid` & `recipientId == uid`; 3 queries for `/calls`; `FieldValue.serverTimestamp()`; strict allowed keys; super admin email `mahmudnil48@gmail.com`).
5. **OkHttp Relay Client (`data/realtime/`)**:
   - Connect `WebSocket` to `wss://<RELAY_BASE_URL>/ws`, send `presence:hello`, handle `presence:update`, `typing:state`, `rtc:signal`, `attachment:*`.
   - Upload photos (`/api/avatars`) and encrypted attachment chunks (`/api/attachments/init`, `/chunk-bin`, `/complete`, plus Firestore `/chunks` dual-write up to 15 MB).
   - Resolve relative `/api/uploads/...` URLs against `BuildConfig.RELAY_BASE_URL` when displaying avatars, group photos, or downloading attachments.

### Phase 4 — Native WebRTC Multi-Party Calls, Camera Switch & Screen Share
1. Implement `CallTransportManager` using `stream-webrtc-android` matching `src/lib/callTransport.ts`:
   - `isPolite = myUid < peerUid`, pre-allocated `SEND_RECV` audio & video transceivers, ICE candidate buffering, TURN fallback (`turnservers.vdo.ninja` + hardcoded fallbacks), 6.5s automatic `RELAY` escalation.
   - Multi-peer mesh supporting 2–12 participants simultaneously.
2. Implement `CameraSwitchHelper`:
   - `Camera2Enumerator` front/back switching via `CameraVideoCapturer.switchCamera(...)` **without stopping or interrupting the `AudioTrack`**.
3. Implement `ScreenShareService`:
   - Foreground service (`mediaProjection` type) + `MediaProjectionManager` launcher + `ScreenCapturerAndroid` swapping the outgoing video track via `RtpSender.setTrack(screenTrack, false)` and restoring camera on stop.

### Phase 5 — Jetpack Compose UI & 8-Feature Parity
Build all screens in `ui/screens/` and components in `ui/components/` matching the design & features in `/android-dev.md` Section 8:
- **Liquid Glass & Shimmer** (`ui/theme/LiquidGlass.kt`), **6 AirHub Themes** (`ui/theme/Theme.kt`), **Edge-to-Edge WindowInsets** (`imePadding()`), mobile bottom bar.
- **8 Mandatory Features**:
  1. Hybrid Professional Account Creation (`Personal`, `Hybrid Pro`, `Enterprise`, company, industry, skills, website, collab flag)
  2. Super Admin Panel (`mahmudnil48@gmail.com` auto-Gold + Gold/Silver/Blue badges & custom perks)
  3. Global Account & Community Search (filters, UID lookup, Public Community Join)
  4. Liquid Glass, Shimmer & Mobile Optimization
  5. Groups & Communities + Photo Upload (`PickVisualMedia`)
  6. Multi-Device Calls (2–12 participants, adaptive grid, live in-call invite)
  7. Screen Sharing on Voice & Video Calls (`MediaProjection`)
  8. Two-Side Camera Switching (front/rear toggle during active calls)

### Phase 6 — Build & Verify
1. Verify pre-compile checklist:
   - `debug.keystore` untouched and referenced in `app/build.gradle.kts`
   - No product flavors
   - `google-services.json` and `firebase_applet_config.xml` present
   - APK path `app/build/outputs/apk/debug/app-debug.apk`
2. Run `compile_applet` (runs `./gradlew assembleDebug`).
3. If compilation fails, read the exact Gradle/Kotlin error, fix it, and retry (max 3 attempts; stop and report if still blocked after 3 retries).

### Phase 7 — Post-Verify Web Cleanup (ONLY AFTER `compile_applet` PASSES)
Once `compile_applet` produces `app/build/outputs/apk/debug/app-debug.apk` with zero errors:
- Remove web-only files no longer needed in the Android applet (`src/`, `public/`, `server.ts`, `package.json`, `bun.lock`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js`, `index.html`, `dev-dist/`, `.relayline-uploads/`, `node_modules/`, `dist/`).
- Keep `/firestore.rules`, `/firebase-blueprint.json`, `/firebase-applet-config.json`, `/.env.example`, `/metadata.json`, `/android-dev.md`, `/agent.md`, and all Android project files (`app/`, `gradle/`, `build.gradle.kts`, `settings.gradle.kts`, `debug.keystore`, `google-services.json`).
- Re-run `compile_applet` once more after cleanup to guarantee the final Android APK builds cleanly.
