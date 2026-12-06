# AirHub (RelayLine) — Native Android Development Specification

> Complete technical blueprint for porting the **AirHub / RelayLine** web application (React + TypeScript + Express + WebSocket + Firebase Firestore + Web Crypto E2EE + WebRTC) into a **native Kotlin + Jetpack Compose** Android app inside Google AI Studio's Android framework, maintaining **100% wire compatibility** with the existing Firebase database and Web clients.

---

## 1. Target Toolchain & AI Studio Android Constraints

| Component | Exact Requirement |
|---|---|
| **Language** | Kotlin (with Java interop if needed); Jetpack Compose for all UI |
| **UI System** | Material 3 (`androidx.compose.material3`), Liquid Glass & Shimmer effects |
| **Build System** | Gradle Kotlin DSL (`build.gradle.kts`, `settings.gradle.kts`, `gradle/libs.versions.toml`) |
| **JDK** | JDK 21 (Temurin) |
| **Android SDK** | `compileSdk = 36`, `targetSdk = 36`, `minSdk = 26` (adaptive fallback for blur; Android 14+ foreground service types declared) |
| **AGP / Gradle / Kotlin** | AGP `9.1.1`, Gradle `9.3.1`, Kotlin `2.4.21`, KSP `2.3.5` |
| **Application Module** | `app/` (`com.android.application`) — single app module, **no product flavors** |
| **APK Output Path** | `app/build/outputs/apk/debug/app-debug.apk` (hardcoded by AI Studio build runner) |
| **Debug Signing** | Use `${rootDir}/debug.keystore`, store/key password `android`, alias `androiddebugkey`. **Never modify `debug.keystore`.** |
| **Secrets** | `com.google.android.libraries.mapsplatform.secrets-gradle-plugin` reading `.env` & `.env.example` into `BuildConfig.*` |
| **Testing** | Local JVM unit tests (`test/` + Robolectric) only — **no `androidTest/`** |

---

## 2. Project Metadata, Backend Relay & Firebase Identifiers

The Android app connects to the **exact same Firebase project and named Firestore database** as the Web app, plus the hosted Express/WebSocket relay server (`server.ts`) for real-time signaling, presence, typing indicators, custom avatar/group photo uploads, and large attachment relays.

- **Firebase Project ID**: `gen-lang-client-0843911933`
- **Named Firestore Database ID**: `ai-studio-relayline-6229470a-4491-4291-8804-725bdd4ab49a` *(CRITICAL: Not `(default)`!)*
- **Google OAuth Web Client ID**: `398021704019-du4u0nir0hhtf29lv8bp7j705mnq8ini.apps.googleusercontent.com`
- **Super Admin Email**: `mahmudnil48@gmail.com`
- **Hosted Relay & Upload Server Base URL**: `https://ais-pre-bx5oimpmeosba4kk44wtnk-389861743317.asia-east1.run.app` *(via `BuildConfig.RELAY_BASE_URL`)*
- **WebSocket Signaling URL**: `wss://ais-pre-bx5oimpmeosba4kk44wtnk-389861743317.asia-east1.run.app/ws`

### Recommended Package Structure (`app/src/main/java/com/relayline/airhub/`)

```text
com.relayline.airhub/
├── AirHubApplication.kt             # Initializes FirebaseApp, named Firestore, WebRTC PeerConnectionFactory
├── MainActivity.kt                  # Edge-to-edge WindowInsets host, media/notification permission launchers, NavHost
├── data/
│   ├── model/
│   │   ├── UserModels.kt            # AccountType, AvailabilityStatus, BadgeTier, PublicKeyJwk, SyncedPrivateKeyJwk, UserPublicProfile, UserPrivateAccount
│   │   ├── ChatModels.kt            # ConversationDoc, EncryptedMessageDoc, DecryptedMessage, AttachmentMeta
│   │   ├── GroupModels.kt           # GroupKind, GroupDoc, GroupMessageDoc, DecryptedGroupMessage
│   │   └── CallModels.kt            # CallSessionDoc, RemotePeerMedia, CallTransportStats, RtcSignalMessage
│   ├── crypto/
│   │   └── E2eeCryptoManager.kt     # ECDH P-256 + raw shared-secret AES-256-GCM + JWK serializer + EncryptedSharedPreferences keyring
│   ├── firebase/
│   │   ├── FirebaseProvider.kt      # Named Firestore initialization + BlueprintLimits + auth helpers
│   │   ├── AuthRepository.kt        # Credential Manager Google Sign-In -> FirebaseAuth + email_verified check
│   │   └── AirHubRepository.kt      # Firestore listeners & mutations strictly matching firestore.rules
│   ├── realtime/
│   │   ├── RelayWebSocketClient.kt  # OkHttp WebSocket client (/ws) with 1.5s auto-reconnect & event flow
│   │   └── RelayUploadClient.kt     # OkHttp HTTP client for /api/avatars, /api/attachments/*, /api/uploads/:id + Firestore /chunks dual-write
│   └── rtc/
│       ├── CallTransportManager.kt  # Multi-peer WebRTC mesh (2–12 peers), Perfect Negotiation, TURN/STUN, relay escalation
│       ├── CameraSwitchHelper.kt    # Camera2Enumerator front/back switching without dropping AudioTrack
│       └── ScreenShareService.kt    # MediaProjection ForegroundService + ScreenCapturerAndroid track replacement
└── ui/
    ├── theme/
    │   ├── Theme.kt                 # 6 AirHub themes (default/slate, emerald/forest, ocean, sunset/warm, midnight, rose/cobalt)
    │   └── LiquidGlass.kt           # Frosted glass Modifier, RenderEffect blur (API 31+), Shimmer sweep, gold/silver/blue badge gradients
    ├── components/
    │   ├── VerifiedBadge.kt         # Animated Gold/Silver/Blue seal + interactive perks sheet
    │   ├── AttachmentCard.kt        # Live progress bar, decrypt & Open/Share via FileProvider
    │   ├── ContactInfoDrawer.kt     # ModalBottomSheet for 1:1 peer profile, badges, block/unblock
    │   └── GroupInfoDrawer.kt       # ModalBottomSheet for Group/Community photo, members, admin controls
    ├── screens/
    │   ├── AuthScreen.kt            # Google Sign-In + Hybrid Professional / Personal / Enterprise onboarding
    │   ├── HomeScreen.kt            # Responsive Chat & Community list + mobile bottom bar (Chats, Directory, New Group, Settings)
    │   ├── DirectChatScreen.kt      # E2EE 1:1 timeline, typing indicator, file picker, voice/video call triggers
    │   ├── GroupChatScreen.kt       # E2EE Group/Community timeline + group call trigger
    │   ├── GlobalSearchSheet.kt     # Global accounts, filter chips, UID lookup, Public Community Join
    │   ├── GroupCreateSheet.kt      # Group vs Community creator + Android Photo Picker upload
    │   ├── AdminConsoleSheet.kt     # Super Admin only (mahmudnil48@gmail.com) badge & perks manager
    │   ├── SettingsSheet.kt         # Hybrid profile edit, E2EE key backup/restore/rotate, 6 themes, relay toggle
    │   └── CallOverlayScreen.kt     # Adaptive 1–12 tile WebRTC grid, floating controls, Camera flip, Screen Share, Invite picker
    └── viewmodel/
        ├── AuthViewModel.kt
        ├── MainViewModel.kt         # Coordinates E2EE keyring sync, Firestore streams, WS events, and decryption
        └── CallViewModel.kt         # Manages active/ringing CallSessionDoc + WebRTC transport lifecycle
```

---

## 3. Firebase Android Setup & Named Database Configuration

### 3.1 Provisioning via AI Studio
Do **not** hand-write fake config files. In Google AI Studio's Android workspace:
1. Read `/skills/system_skills/firebase-integration-android/SKILL.md`.
2. Call `set_up_firebase` with:
   - `userConfirmedTermsAcceptedInUI = false` first (wait for user confirmation), then `true`.
   - `platform = "android"`
   - `requestedProducts = ["firestore"]`
   - `FirebaseProjectID = "gen-lang-client-0843911933"`
   - `databaseId = "ai-studio-relayline-6229470a-4491-4291-8804-725bdd4ab49a"`
   - `androidConfig = { packageName, sha1Certificate, sha256Certificate }`
3. This generates `app/google-services.json` and `app/src/main/res/values/firebase_applet_config.xml` (containing `firestore_database_id`, `firebase_project_id`, `google_app_id`, etc.).

### 3.2 Initializing the Named Firestore Instance
Web uses `initializeFirestore(app, ..., firebaseConfig.firestoreDatabaseId)`. On Android, you **must** pass the database ID from `res/values/firebase_applet_config.xml` (or `BuildConfig.FIRESTORE_DATABASE_ID` fallback):

```kotlin
object FirebaseProvider {
    fun firestore(context: Context): FirebaseFirestore {
        val dbId = context.getString(R.string.firestore_database_id)
            .ifBlank { BuildConfig.FIRESTORE_DATABASE_ID }
        val db = FirebaseFirestore.getInstance(FirebaseApp.getInstance(), dbId)
        db.firestoreSettings = firestoreSettings {
            setLocalCacheSettings(persistentCacheSettings {
                setSizeBytes(FirebaseFirestoreSettings.CACHE_SIZE_UNLIMITED)
            })
        }
        return db
    }
}
```

### 3.3 Google Sign-In via Credential Manager (`email_verified == true`)
`firestore.rules` enforces `request.auth != null && request.auth.token.email_verified == true`.
Use `androidx.credentials:credentials` + `com.google.android.libraries.identity.googleid:googleid`:
1. Build `GetGoogleIdOption` with `setServerClientId(BuildConfig.GOOGLE_WEB_CLIENT_ID)` and `setFilterByAuthorizedAccounts(false)`.
2. Call `CredentialManager.create(context).getCredential(context, request)`.
3. Extract `GoogleIdTokenCredential.createFrom(result.credential.data).idToken`.
4. Exchange via `FirebaseAuth.getInstance().signInWithCredential(GoogleAuthProvider.getCredential(idToken, null))`.
5. Run startup check `db.collection("test").document("connection").get(Source.SERVER)` cleanly without crashing if offline.

---

## 4. Cross-Platform E2EE Wire Protocol (`src/lib/e2ee.ts` Parity)

Android and Web users **must** be able to decrypt each other's 1:1 messages, attachments, and group messages seamlessly, and share the same synced keyring via `/users/{uid}/private/settings`.

### 4.1 ECDH P-256 Key Format (RFC 7518 JWK)
Web Crypto exports ECDH P-256 keys in JWK format:
- **Public (`PublicKeyJwk`)**: `{ "kty": "EC", "crv": "P-256", "x": "<b64url>", "y": "<b64url>" }`
- **Private (`SyncedPrivateKeyJwk`)**: `{ "kty": "EC", "crv": "P-256", "x": "<b64url>", "y": "<b64url>", "d": "<b64url>" }`

**CRITICAL Android Byte-Padding Rule:**
`java.security.interfaces.ECPublicKey.w.affineX.toByteArray()` and `ECPrivateKey.s.toByteArray()` return signed two's-complement `BigInteger` bytes (which can be 33 bytes with a leading `0x00`, or fewer than 32 bytes when leading zeros occur).
You **must** normalize every coordinate (`x`, `y`, `d`) to **exactly 32 unsigned big-endian bytes** before encoding with `Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING`:

```kotlin
fun BigInteger.toFixed32UnsignedBytes(): ByteArray {
    val raw = toByteArray()
    val out = ByteArray(32)
    when {
        raw.size == 32 -> return raw
        raw.size > 32 -> System.arraycopy(raw, raw.size - 32, out, 0, 32)
        else -> System.arraycopy(raw, 0, out, 32 - raw.size, raw.size)
    }
    return out
}
```
When decoding `x`/`y`/`d` back into `ECPublicKey` or `ECPrivateKey`, decode via `Base64.URL_SAFE` and parse with `BigInteger(1, bytes)` (signum `+1`) against `ECGenParameterSpec("secp256r1")` parameters!

### 4.2 Raw ECDH Shared Secret -> AES-256-GCM (NO HKDF)
In `src/lib/e2ee.ts` lines 399–405, the Web client calls:
```ts
crypto.subtle.deriveKey(
  { name: 'ECDH', public: peerPublicKey },
  myPrivateKey,
  { name: 'AES-GCM', length: 256 },
  false,
  ['encrypt', 'decrypt']
)
```
In Web Crypto, deriving `AES-GCM 256` directly from `ECDH` uses the **raw 32-byte X coordinate of the ECDH shared secret directly as the 256-bit AES key** (no SHA-256 or HKDF derivation!).
Therefore, Android **must** do:
```kotlin
val ka = KeyAgreement.getInstance("ECDH")
ka.init(myPrivateKey)
ka.doPhase(peerPublicKey, true)
val sharedSecret32 = ka.generateSecret() // Exactly 32 bytes for P-256
val aesKey = SecretKeySpec(sharedSecret32, "AES")
```

### 4.3 AES-256-GCM Cipher Layout
- **Cipher transformation**: `"AES/GCM/NoPadding"`
- **IV**: 12 random bytes (`SecureRandom`), encoded as **standard Base64** (`Base64.NO_WRAP`, NOT URL-safe) in `iv` / `attachmentIv`.
- **Auth Tag**: `GCMParameterSpec(128, ivBytes)` (128-bit tag appended to ciphertext — identical to Web Crypto `SubtleCrypto.encrypt`).
- **Ciphertext**: UTF-8 plaintext bytes encrypted and encoded as **standard Base64** (`Base64.NO_WRAP`).
- **Attachments**: Raw file bytes encrypted with the exact same `aesKey` and a fresh 12-byte IV (`attachmentIv`); raw encrypted bytes (`ciphertext || 16-byte GCM tag`) uploaded to `/api/attachments/:id/chunk-bin` and/or Firestore `/chunks`.

### 4.4 Multi-Device Keyring & Group Symmetric Key
- **Local Keyring Persistence**: Store JSON list of up to 12 `SyncedPrivateKeyJwk` records in `EncryptedSharedPreferences` (`MasterKey.AES256_GCM`) keyed by `uid`.
- **Cloud Sync**: Merge local keyring with `/users/{uid}/private/settings` (`e2eeSyncedKey`, `e2eeKeyHistory`) and update `/users/{uid}` (`publicKeyJwk`, `publicKeyHistory`) strictly preserving all previous keys (max 12).
- **Decryption Candidate Resolution**:
  1. Try `(senderKeyX/recipientKeyX hinted private key) x (hinted peer public key)`.
  2. Try `(active private key) x (peer.publicKeyJwk)`.
  3. Try cross-product of `myKeyRing` x `[peer.publicKeyJwk, *peer.publicKeyHistory]`.
- **Group Key**: `groupKey` on `/groups/{groupId}` is a 32-byte random key in **standard Base64** (`Base64.NO_WRAP`), wrapped directly via `SecretKeySpec(Base64.decode(groupKey, Base64.DEFAULT), "AES")`.

---

## 5. Firestore Collections & Security Rules Invariants (`firestore.rules`)

Android writes **must** obey every `hasAll`, `hasOnly`, `isValidId`, regex, string length, and `serverTimestamp()` constraint in `/firestore.rules`:

1. **`isValidId(id)`**: `^[a-zA-Z0-9_\-]+$`, length `1..128`.
2. **Required timestamps**: Every create/update requires `updatedAt = FieldValue.serverTimestamp()` (and `createdAt = FieldValue.serverTimestamp()` on create, never mutated on update).
3. **`/users/{userId}`**:
   - `handle`: `^@[a-zA-Z0-9_]+$`, length `2..32`.
   - `accentColor`: `^#[0-9A-Fa-f]{6}$`, length `7`.
   - `accountType`: `"personal" | "hybrid" | "enterprise"`.
   - `availability`: `"available" | "in-call" | "busy" | "away"`.
   - `skills`: max `12` items, each `1..32` chars.
   - `displayName` <= 60, `role/company/industry/location` <= 60, `website` <= 180, `bio` <= 200, `avatarUrl` <= 500.
   - **Self-badge protection**: Non-super-admin users cannot set `verifiedBadge` (except `'none'`), `badgePerks`, or `badgeGrantedBy` on create or update! Only `mahmudnil48@gmail.com` can update `['verifiedBadge', 'badgePerks', 'badgeGrantedBy', 'updatedAt']` on other users or auto-assign `'gold'` to self.
4. **`/users/{userId}/private/settings`**:
   - Owner-only `get`/`create`/`update` (`list` forbidden).
   - Fields: `uid`, `email`, `relayOnlyMode`, `autoReconnect`, `chatTheme` (`slate|ocean|cobalt|forest|warm|midnight`), `e2eeSyncedKey`, `e2eeKeyHistory`, `updatedAt`.
5. **`/conversations/{conversationId}`**:
   - `conversationId = listOf(uidA, uidB).sorted().joinToString("__")`.
   - `participantA` = lexicographically smaller UID, `participantB` = larger UID, `participants = [participantA, participantB]`.
   - Typing fallback: update only `typingAUntil`/`typingBUntil` (epoch ms `Long` or `0L`) + `updatedAt` (and optionally `lastMessagePreview`).
6. **`/conversations/{conversationId}/messages/{messageId}`** & **`/chunks/{chunkId}`**:
   - Message listeners must mirror Web's dual-query rule (`whereEqualTo("senderId", myUid)` merged with `whereEqualTo("recipientId", myUid)`) so Firestore security rules (`allow list` checks `senderId == auth.uid || recipientId == auth.uid`) allow the query!
   - `e2eeVersion` must be `1` (integer).
   - Attachment limits: max file size `104,857,600` bytes (100 MB); Firestore `/chunks` dual-write for encrypted payloads `<= 15 MB` (chunk index `0..200`, `dataBase64` `<= 700,000` chars per doc).
7. **`/groups/{groupId}`**, **`/groups/{groupId}/messages/{messageId}`**, **`/chunks/{chunkId}`**:
   - `kind`: `"group" | "community"`.
   - `memberIds`: max `250`, must include `ownerId`. `adminIds`: max `20`, must include `ownerId`.
   - Public community join: non-member updates only `['memberIds', 'updatedAt']` with `size() == old + 1`.
8. **`/calls/{callId}`**:
   - `roomToken`, `callerStreamToken`, `calleeStreamToken`: `^[a-zA-Z0-9_]+$`, `8..64` chars.
   - `participantIds`: `2..12` UIDs, must contain `callerId`.
   - Listen to 3 queries merged by `id`: `callerId == uid`, `calleeId == uid`, `participantIds array-contains uid`.
   - Updates must change only allowed key subsets (`status`, `activeParticipantIds`, `participantIds`, `relayOnly` + `updatedAt`), and never update an already `ended` call.

---

## 6. Real-Time WebSocket & Attachment Relay (`server.ts` Integration)

The Android app uses **OkHttp (`4.12+`)** targeting `BuildConfig.RELAY_BASE_URL`.

### WebSocket `/ws`
JSON frame envelope: `{ "event": "<name>", "payload": { ... } }`:
- **Outbound**:
  - `presence:hello` `{ accountId }` (on socket open & resume)
  - `presence:bye` `{}` (on sign-out)
  - `typing:state` `{ targetId }` (1:1) or `{ targetId: groupId, targetIds: memberIds, groupId }` (group)
  - `rtc:signal` `{ callId, targetId | targetIds, kind, forceRelay?, sdp?, candidate?, micMuted?, camMuted?, screenSharing? }`
  - `attachment:started | progress | complete | error`
- **Inbound**:
  - `presence:update` `{ onlineAccounts: List<String> }`
  - `typing:state` `{ accountId, targetId?, groupId? }`
  - `rtc:signal` `{ callId, fromId, kind, ... }`
  - `attachment:*`

### HTTP REST Endpoints (`/api/*`)
- `POST /api/avatars`: JSON `{ dataBase64, mimeType, fileName }` -> `201 { avatarUrl: "/api/uploads/avatar_..." }` (store relative path or resolve against `RELAY_BASE_URL` when rendering via Coil!). Note: Web stores `/api/uploads/...` in Firestore `avatarUrl` / `photoUrl`, so Android **must** resolve relative `/api/...` paths to `${BuildConfig.RELAY_BASE_URL}$path` before loading with Coil!
- `POST /api/attachments/init` -> `POST /api/attachments/{id}/chunk-bin` (`Content-Type: application/octet-stream`, header `x-chunk-index`) -> `POST /api/attachments/{id}/complete` / `fail`.
- `GET /api/uploads/{id}`: Downloads raw encrypted bytes for decryption, OR falls back to reading Firestore `.../chunks` ordered by `index` when `attachmentUrl == "firestore://chunks"` or HTTP returns 404.

---

## 7. WebRTC Multi-Party Calling, Screen Share & Camera Switching

Recommended library: `io.getstream:stream-webrtc-android:1.3.x` (maintains modern Chromium WebRTC with Unified Plan, `Camera2Enumerator`, `MediaProjection`, and hardware H264/VP8 codecs).

### 7.1 Multi-Device Mesh (2–12 Participants)
- Match `src/lib/callTransport.ts` signaling rules exactly so **Android <-> Web** calls work in mixed rooms:
  - ICE Servers: Google/Cloudflare STUN + `https://turnservers.vdo.ninja/` dynamic fetch (2.2s timeout) + built-in `FALLBACK_TURN_SERVERS`.
  - Polite peer role: `val isPolite = myUid < peerUid` (lexicographical string compare).
  - Transceivers: Initiator pre-allocates `audio` and `video` `RtpTransceiver` with `SEND_RECV` so upgrading audio -> video or starting screen share only swaps the `VideoTrack` via `videoSender.setTrack(newTrack, false)` without SDP renegotiation failures.
  - Relay escalation: If any peer fails to reach `CONNECTED` within 6500ms (or enters `FAILED`), recreate that peer with `IceTransportsType.RELAY`.

### 7.2 Reliable Two-Side Camera Switching (Feature 8)
Never restart the `AudioTrack` or tear down the `PeerConnection` during a camera flip:
1. Hold a single `CameraVideoCapturer` created via `Camera2Enumerator(context)`: find front (`isFrontFacing`) and back (`isBackFacing`) device names.
2. On user tap of Switch Camera:
   - Invoke `cameraCapturer.switchCamera(object : CameraVideoCapturer.CameraSwitchHandler { ... })`.
   - If `switchCamera` fails on single-camera/emulator hardware, catch gracefully and report `"Only one active camera is available"` without closing audio.
   - Update UI mirror flag (`mirror = isFrontFacing`) on the local `VideoSurface` `TextureViewRenderer`.

### 7.3 Native Screen Sharing via `MediaProjection` (Feature 7)
Browser `getDisplayMedia` maps natively to Android `MediaProjection`:
1. Launch `MediaProjectionManager.createScreenCaptureIntent()` via `ActivityResultContracts.StartActivityForResult`.
2. Before initializing `MediaProjection` / `ScreenCapturerAndroid`, start `ScreenShareForegroundService` via `ContextCompat.startForegroundService(...)` with `foregroundServiceType = FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION` (required on Android 10–15 / SDK 36!).
3. Call `cameraCapturer.stopCapture()` (while keeping `AudioTrack` active!), create a new `VideoSource` + `ScreenCapturerAndroid(data, projectionCallback)` -> `startCapture(1920, 1080, 30)` (or clamped device screen resolution), create `screenVideoTrack`, and call `videoSender.setTrack(screenVideoTrack, false)` across all active peers.
4. Broadcast `rtc:signal { kind: "media-state", screenSharing: true, camMuted: false, micMuted }` over `/ws`.
5. On Stop Screen Share (or `MediaProjection.Callback.onStop()`), stop screen capturer & foreground service, restart camera capture if camera was previously active (or set track `null` if audio-only), and broadcast `screenSharing: false`.

---

## 8. All 8 Core Features & Mobile Compose UI Mapping

| # | Feature | Native Android Implementation |
|---|---|---|
| **1** | **Hybrid Professional Account Creation** | `AuthScreen` + `SettingsSheet`: 3-way selector (`Personal` / `Hybrid Pro` / `Enterprise`), `company`, `industry`, `website`, `openToCollab` toggle, dynamic skill chips (max 12), accent hex swatches, photo picker via `PickVisualMedia`. |
| **2** | **Super Admin Console (`mahmudnil48@gmail.com`)** | Auto-grants `gold` badge & perks to `mahmudnil48@gmail.com` on login/create; Admin button visible only when `auth.currentUser?.email.equals("mahmudnil48@gmail.com", ignoreCase = true)`. Allows search, tier filter (`all|gold|silver|blue|none`), quick Gold/Silver/Blue assignment, and custom perks checklist. |
| **3** | **Global Account & Community Search** | `GlobalSearchSheet`: searches displayName, `@handle`, company, role, industry, location, skills, UID, and badge tier; Filter chips (`All`, `Verified`, `Hybrid Pros`, `Communities`, `Online Now`); direct `Lookup UID` button querying `/users/{uid}`; one-tap `Join` / `Open` for public communities. |
| **4** | **Liquid Glass, Shimmer & Mobile UX** | Edge-to-edge `enableEdgeToEdge()`, translucent glass surfaces (`Color.White.copy(0.68f)` light / `Color(0xFF1E293B).copy(0.72f)` dark + `1.dp` highlight border + `RenderEffect.createBlurEffect` on Android 12+), diagonal `InfiniteTransition` shimmer sweep on brand buttons & Gold/Silver/Blue verified seals, bottom navigation bar + `imePadding()` in chat. |
| **5** | **Groups & Communities + Photo Upload** | `GroupCreateSheet` (`group` vs `community`, `isPublic` toggle, Android Photo Picker upload to `/api/avatars`, member multi-select, generates 32-byte AES `groupKey`). `GroupChatScreen` + `GroupInfoDrawer` for editing photo/details & member management. |
| **6** | **Multi-Device Calls (2–12 Peers)** | `CallOverlayScreen`: supports 1:1 and Group calls up to 12 participants (`activeParticipantIds`, in-call `Invite` picker calling `inviteParticipantToCallDoc`), adaptive Compose `LazyVerticalGrid` layout (1–12 tiles), floating PiP local preview, call timer, RTT/relay indicator. |
| **7** | **Screen Sharing on Calls** | Toolbar button in `CallOverlayScreen` triggers `MediaProjection` consent + `ScreenShareForegroundService` + live `setTrack()` switch across all peers with `Presenting` badge. |
| **8** | **Two-Side Camera Switching** | Toolbar flip icon invokes `CameraVideoCapturer.switchCamera()` without touching microphone capture; updates front-camera mirroring cleanly. |

---

## 9. `AndroidManifest.xml` Required Permissions & Services

```xml
<uses-feature android:name="android.hardware.camera" android:required="false" />

<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_CAMERA" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
```

Inside `<application>`:
```xml
<service
    android:name=".service.CallForegroundService"
    android:exported="false"
    android:foregroundServiceType="microphone|camera" />

<service
    android:name=".service.ScreenShareForegroundService"
    android:exported="false"
    android:foregroundServiceType="mediaProjection" />
```

Include a `FileProvider` (`androidx.core.content.FileProvider`) for opening/sharing decrypted attachments cleanly in external viewers without `FileUriExposedException`.
