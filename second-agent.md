# If you are the first agent, read this after switching

## Handoff Summary
- **Current State**: AirHub / RelayLine Vercel production domain shifted from `air-hub-chats.vercel.app` to `air-hub-chat.vercel.app`. Firestore permission errors on conversation creation resolved.
- **Repository Readiness**: This repository (`Airhub-Backup`) is fully ready and synced with Vercel for deployment at `air-hub-chat.vercel.app`.

## Completed Work & Deployment Notes
1. **Vercel Production Domain Update**:
   - Updated all references to `air-hub-chat.vercel.app`.
2. **Firebase Firestore & Hosting**:
   - Firestore database ID: `ai-studio-relayline-6229470a-4491-4291-8804-725bdd4ab49a` in project `gen-lang-client-0843911933`.
   - Firestore Console / Approving Page: [Firebase Console Firestore](https://console.firebase.google.com/project/gen-lang-client-0843911933/firestore)
   - To deploy rules to Firebase: Run `npx firebase deploy --only firestore:rules` or use `deploy_firebase`.
   - To deploy hosting: Run `npm run build` (`vite build`) and deploy the `dist/` directory via Firebase Hosting (`npx firebase deploy --only hosting`).
3. **Verification & Build**:
   - `npx tsc --noEmit` (`npm run lint`): Passed (0 errors).
   - `npm run build` (`vite build`): Passed successfully.

## Next Steps / Handoff
- Repo is connected to Vercel at `air-hub-chat.vercel.app`.
- Keep `firebase-applet-config.json`, `vercel.json`, `metadata.json`, and `firestore.rules` database bindings untouched during future handoffs.
