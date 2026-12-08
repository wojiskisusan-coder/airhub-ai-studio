# If you are the first agent, read this after switching

## Handoff Summary
- **Current State**: Completed all requested UX/infrastructure upgrades plus converted **Guest Mode** from an offline local demo into a **real live Firebase Auth + Firestore user signup** so guests can message, send chat requests, join public communities, and talk to real AirHub users. Added Email/Password sign-up & sign-in, fixed the `/users` directory `limit(50)` query bug (which previously failed `PERMISSION_DENIED` for non-admin users/guests), and hydrated missing conversation/call peers via `fetchUsersByIds`. Security rules (`firestore.rules`) are updated and deployed live.
- **Repository Readiness**: This repository (`Airhub-Backup`) is ready to be connected to Vercel for production deployment at `air-hub-chats.vercel.app` (`air-hub-chat.vercel.app` is also supported in relay CORS defaults).

## Completed Work in This Session
1. **Live Firebase Guest Sign-Up & Email Account Auth (`firestore.rules`, `src/App.tsx`, `src/components/AuthScreen.tsx`)**:
   - Removed the offline `createLocalGuestSession` demo fallback so guests actually sign up as real Firebase Auth + Firestore users (`users/{uid}` + `users/{uid}/private/settings`) and can communicate with real AirHub users.
   - `handleGuestSignIn` tries `signInAnonymously(auth)` first and falls back automatically to `createUserWithEmailAndPassword` (`guest_<id>@guest.airhub.app`) if Anonymous Auth is disabled; if both providers are disabled in Firebase Console, `AuthScreen` renders an actionable setup error with a direct link to Firebase Auth Sign-in Providers (`https://console.firebase.google.com/project/gen-lang-client-0843911933/authentication/providers`).
   - Added Email Sign-Up / Sign-In (`handleEmailAuth`) in `App.tsx` and tabbed `Guest Sign-Up` / `Email Account` UI in `AuthScreen.tsx`.
   - Updated `isSignedIn()` in `firestore.rules` to accept `email_verified == true`, `anonymous`, and `password` sign-in providers (keeping `isSuperAdmin()` strictly locked to verified `mahmudnil48@gmail.com`) and deployed rules via `DeployRules`.
   - Exempted fallback `@guest.airhub.app` guest accounts alongside `isAnonymous` from the 3-day phone verification suspension gate while allowing `handleUpgradeGuest` (`linkWithPopup`) to upgrade them to Google.
2. **User Directory & Peer Hydration Fixes (`src/App.tsx`)**:
   - Added `limit(50)` to `usersQuery` (matching `firestore.rules` line 411 `request.query.limit <= 50`), `publicGroupsQuery`, and `statusesQuery`, resolving `PERMISSION_DENIED` on `/users` for non-admin users and guests.
   - Added `extraPeers` hydration (`fetchUsersByIds`) for any conversation or call peer UIDs outside the initial 50-user directory snapshot.
3. **Previous Session Polish Preserved**:
   - Outgoing chat bubble alignment (`SwipeableMessageRow.tsx`, `ChatView.tsx`, `GroupChatView.tsx`), all-time shimmer skeletons (`src/components/ui/Shimmer.tsx`), 15MB–100MB chunked encrypted attachments (`firestore.rules`, `src/lib/realtimeClient.ts`), Noto Animated WebP emojis (`src/lib/iosEmoji.ts`, `RichEmojiText.tsx`), and custom animated SVG icons (`src/components/ui/AnimatedIcons.tsx`).

## Verification
- `npx eslint firestore.rules`: Passed (0 errors).
- `DeployRules` (`gen-lang-client-0843911933`): Deployed live.
- `compile_applet`: Passed (clean Vite production bundle).
- `lint_applet` (`npx tsc --noEmit`): Passed (0 TypeScript errors).

## Next Steps / Notes
- **Firebase Console Auth Providers**: Ensure **Anonymous** and/or **Email/Password** are enabled at `https://console.firebase.google.com/project/gen-lang-client-0843911933/authentication/providers` so 1-tap Guest Sign-Up and Email Sign-Up work seamlessly in production.
- **Authorized Domains**: Ensure `air-hub-chats.vercel.app` is listed under **Firebase Console → Authentication → Settings → Authorized domains** (`https://console.firebase.google.com/project/gen-lang-client-0843911933/authentication/settings`).
- Keep `firebase-applet-config.json`, `vercel.json`, `metadata.json`, and `firestore.rules` database bindings untouched during future handoffs.

