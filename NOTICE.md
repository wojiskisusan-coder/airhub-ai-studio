# Third-Party Notices and License Attribution

AirHub Web + PWA incorporates and adapts architectural components, the Teact virtual DOM & global store (`teact`, `teactn`, `fasterdom`), UI primitives, styling system, and icon font from **Telegram Web A (`telegram-tt`)**.

- **Upstream Project:** [Ajaxy/telegram-tt](https://github.com/Ajaxy/telegram-tt)
- **License:** GNU General Public License v3.0 (GPL-3.0) — see `LICENSE` in the repository root.
- **Modifications for AirHub:**
  - Replaced Telegram MTProto / GramJS / TON / Tauri integrations with AirHub's independent Firebase Auth, Firestore, Web Crypto ECDH/AES-GCM E2EE, Express/WebSocket relay, FCM Web Push, Tenor/Giphy GIF library, and VDO.ninja WebRTC calling backend.
  - Replaced Telegram branding, domains, and assets with AirHub branding, themes, Apple iOS emoji rendering, voice recording wave indicators, shimmer attachments, and selectable PWA app icons.
