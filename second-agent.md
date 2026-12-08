# If you are the first agent, read this after switching

## Handoff Summary
- **Current State**: Completed all 7 requested UX/infrastructure upgrades across chat layout alignment, shimmer loading UIs, zero-hassle approved Guest Mode, 15MB–100MB encrypted media transfers without requiring `VITE_RELAY_URL`, animated emojis, custom animated SVG icons, and overall glass/spring AirHub UI polish. Security rules (`firestore.rules`) are deployed and verified.
- **Repository Readiness**: This repository (`Airhub-Backup`) is ready to be connected to Vercel for production deployment at `air-hub-chats.vercel.app` (`air-hub-chat.vercel.app` is also supported in relay CORS defaults).

## Completed Work in This Session
1. **Outgoing Chat Bubble Alignment Fixed (`SwipeableMessageRow.tsx`, `ChatView.tsx`, `GroupChatView.tsx`)**:
   - Fixed the left-shift / trailing right margin inside `SwipeableMessageRow` by ensuring the motion wrapper is `w-full max-w-full min-w-0 flex flex-col ${mine ? 'items-end' : 'items-start'}` and aligning bubble row wrappers (`ml-auto flex-row-reverse` vs `mr-auto flex-row`).
2. **All-Time Shimmer Loading UI (`src/index.css`, `src/components/ui/Shimmer.tsx`, `App.tsx`, `AttachmentCard.tsx`, `GifMessageBubble.tsx`, `ExpressionTray.tsx`)**:
   - Added theme-aware `@keyframes airhubShimmer` / `.airhub-shimmer` utilities (with `prefers-reduced-motion` support) and reusable skeletons (`ShimmerBlock`, `ChatListShimmer`, `ChatThreadShimmer`, `FeedListShimmer`, `AppShellShimmer`, `MediaTransferShimmer`).
   - Replaced plain `"Loading…"` screens, boot screens, lazy drawer fallbacks, GIF loading text, GIF picker spinners, and encrypted attachment transfer states with full shimmer skeletons and live progress overlays.
3. **Instant Approved Guest Mode Without Firebase Console Hassle (`src/lib/guestSession.ts`, `src/components/AuthScreen.tsx`, `src/App.tsx`, `src/lib/realtimeClient.ts`)**:
   - Added 1-tap Guest sign-in with optional nickname on `AuthScreen`. Uses Firebase `signInAnonymously` when enabled, and falls back seamlessly without errors into an encrypted local workspace (`airhub_local_guest_session_v2`, 2h TTL) featuring **AirHub Concierge** (auto-replies + attachments/reactions/pins/edits) and **AirHub Guest Lounge** sandbox community.
   - Guarded `PhoneVerificationModal`, `sharedPhones` listeners, and `realtimeClient` actions cleanly so local guest sessions never trigger permission errors or suspended gates.
4. **15MB+ Encrypted Image & File Transfers Approved (`firestore.rules`, `src/lib/realtimeClient.ts`)**:
   - Removed the 15 MB client restriction and mandatory `VITE_RELAY_URL` blocker; encrypted attachments up to 100 MB now chunk natively into 500 KB Firestore chunks with 4-chunk parallel uploads.
   - Updated `firestore.rules` (`isValidAttachmentChunk`: `index <= 250`, `dataBase64.size() <= 720000`), linted with `npx eslint firestore.rules`, and deployed via `DeployRules`.
5. **Animated Emojis (`src/lib/iosEmoji.ts`, `src/components/RichEmojiText.tsx`, `src/components/RichEmojiComposer.tsx`, `src/components/ExpressionTray.tsx`)**:
   - Upgraded emoji rendering to live Noto Animated WebP (`fonts.gstatic.com/s/e/notoemoji/latest/.../512.webp`) with cascading fallback to Apple CDN PNGs (including `fe0f` stripped variant) and native glyph fallback, plus spring-animated jumbo emojis and reaction pill pops (`ChatView.tsx`, `GroupChatView.tsx`).
6. **Animated SVG Icons & Full Interface Polish (`src/components/ui/AnimatedIcons.tsx`, `src/index.css`, `App.tsx`, `ChatView.tsx`, `GroupChatView.tsx`, `ChatList.tsx`, `AccountHubView.tsx`, `ExpressionTray.tsx`)**:
   - Created bespoke animated multi-layer SVG icons (`AnimatedMessageIcon`, `AnimatedStatusOrbitIcon`, `AnimatedCommunitiesIcon`, `AnimatedPhoneRingIcon`, `AnimatedVideoCamIcon`, `AnimatedGlobeIcon`, `AnimatedQrMatrixIcon`, `AnimatedSettingsGearIcon`, `AnimatedThemeOrbIcon`, `AnimatedShieldLockIcon`, `AnimatedSendPlaneIcon`, `AnimatedMicWaveIcon`, `AnimatedPaperclipIcon`, `AnimatedSmileSparkIcon`, `AnimatedSearchPulseIcon`, `AnimatedPlusFabIcon`, `AnimatedSparklesIcon`).
   - Added frosted glass header styling (`.airhub-glass-header`), focus-glow composer pills (`.airhub-composer-pill`), tactile spring transitions, and an upgraded Auth card & desktop welcome experience.

## Verification
- `compile_applet`: Passed (clean Vite production bundle).
- `lint_applet` (`npx tsc --noEmit`): Passed (0 TypeScript errors).
- `firestore.rules`: Deployed to Firebase project `gen-lang-client-0843911933`.

## Next Steps / Notes
- Reminder for production: Ensure `air-hub-chats.vercel.app` is listed under **Firebase Console → Authentication → Settings → Authorized domains** (`https://console.firebase.google.com/project/gen-lang-client-0843911933/authentication/settings`).
- Keep `firebase-applet-config.json`, `vercel.json`, `metadata.json`, and `firestore.rules` database bindings untouched during future handoffs.
