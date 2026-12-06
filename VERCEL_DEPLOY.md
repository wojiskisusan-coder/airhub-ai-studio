# Deploying AirHub to Vercel

AirHub is pre-configured to deploy cleanly to **Vercel** via `vercel.json` with an auto-updating PWA (`sw.js`, `manifest.webmanifest`, `version.json`), client-side E2EE messaging, encrypted file transfers, and serverless WebRTC voice/video signaling.

---

## 1. Vercel Project Settings

Import this repository in Vercel and keep the defaults detected from `vercel.json`:

- **Framework Preset:** `Vite`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Install Command:** `npm install`

`vercel.json` automatically configures:
- `Cache-Control: no-store, no-cache, must-revalidate, max-age=0` on `/sw.js`, `/manifest.webmanifest`, `/version.json`, `/index.html`, `/`, and `/workbox-*.js` so installed PWAs pick up every new deployment immediately.
- Immutable 1-year caching on `/assets/*`.
- SPA fallback rewrites excluding `/api/*`, `/assets/*`, and PWA service worker files.
- A lightweight `/api/health` serverless endpoint (`api/health.js`).

---

## 2. Enable Firebase Auth for Your Vercel Domain (Required)

After deploying to `air-hub-chats.vercel.app` (or any custom domain):

1. Open **Firebase Console** → Project `gen-lang-client-0843911933` (`https://console.firebase.google.com/project/gen-lang-client-0843911933/authentication/settings`).
2. Go to **Authentication** → **Settings** → **Authorized domains**.
3. Click **Add domain** and add `air-hub-chats.vercel.app` (exact hostname, no `https://`).

Without this step, Google Sign-In popups (`signInWithPopup`) will be blocked on `air-hub-chats.vercel.app`.

---

## 3. Serverless Mode vs. Optional External Relay (`VITE_RELAY_URL`)

### Mode A: 100% Serverless on Vercel + Firebase (Zero Extra Hosting Required)
Works out of the box with no environment variables set:
- **Auth, Directory, Global Search, Admin Badges, Groups/Communities:** Firestore
- **1:1 & Group E2EE Messaging + Typing Indicators:** Firestore
- **Voice/Video Calling, Multi-Party Calls, Camera Flip & Screen Sharing:** WebRTC with automatic serverless Firestore signaling (`/calls/{callId}/signals`)
- **Encrypted Attachments (`<= 15 MB`):** Firestore chunked storage (`firestore://chunks`)
- **Custom Avatars & Group Photos:** Client-side adaptive WebP/JPEG compression stored on Firestore
- **Instant Auto-Updating PWA:** Checks `/version.json` + Workbox `registerType: 'autoUpdate'`

### Mode B: Vercel Frontend + Optional Node Relay Backend
Because Vercel Serverless Functions do not support persistent `/ws` WebSockets or local disk uploads, you can optionally host `server.ts` on Render, Railway, Fly.io, or Cloud Run and connect it:

1. Deploy this repo as a Node Web Service running:
   - Build: `npm install && npm run build`
   - Start: `npm start`
   - Optional Env: `ALLOWED_ORIGINS=https://air-hub-chats.vercel.app` (`https://*.vercel.app` and `https://air-hub-chats.vercel.app` are already permitted by default)
2. In **Vercel → Project Settings → Environment Variables**, add:
   - `VITE_RELAY_URL` = `https://your-relay-host.onrender.com` (no trailing slash)
3. Redeploy on Vercel.

Connecting `VITE_RELAY_URL` upgrades live WebSocket online-presence badges, instant typing frames, HD avatar storage, and encrypted file transfers up to `100 MB`.
