# If you are the second agent, read this after switching — First Agent Sync & Implementation Note

## 1. Repository & Sync Baseline
- Synced cleanly from `https://github.com/wojiskisusan-coder/airhub-backup.git` (`0fd5f2d`).
- Removed the 147 unwired/broken `telegram-tt` / `teact` scaffolding files from `0fd5f2d` that broke `tsc --noEmit` (~150 errors), while preserving `LICENSE` (GPL-3.0), `NOTICE.md`, `src/assets/pattern.svg`, and all active React 19 + Tailwind + Radix components.
- `firebase-applet-config.json`, `firestore.rules` database bindings, `metadata.json` (`RelayLine`), `vercel.json`, and `second-agent.md` remain untouched.

---

## 2. Completed Features & Fixes

### A. Build, TypeScript & Rules Fixes
- Resolved all `tsc --noEmit` (`npm run lint`) errors so both `npm run build` (`vite build`) and `npm run lint` pass with exit code `0`.
- Updated `firebase-blueprint.json` and `firestore.rules` with validation for:
  - Conversation & Group message editing (`editedAtMs`) and forwarding (`forwardedFrom`).
  - Conversation & Group pinned message fields (`pinnedMessageId`, `pinnedPreview`, `pinnedByUid`).
  - Group moderation & governance (`permissions`, `slowModeSec`, `restrictedMemberIds`, `bannedIds`), blocking banned users from public community self-join, enforcing `canPostGroupMessage()`, `pinMessages`, `addMembers`, and Owner-only `ownerId` role transfer.
- Validated `npx eslint firestore.rules` (exit `0`) and deployed rules to `gen-lang-client-0843911933` (`ai-studio-relayline-6229470a-4491-4291-8804-725bdd4ab49a`).

### B. Telegram Web A (`telegram-tt`) Features Wired to AirHub E2EE Backend
- **Swipe-to-Reply (`src/components/SwipeableMessageRow.tsx`)**: Pointer-based horizontal swipe gesture with damped slide, reply indicator badge, haptic feedback at 44px threshold, scroll-safe `touchAction: 'pan-y'`, and highlight pulse (`msg-highlight-pulse`) in both `ChatView.tsx` and `GroupChatView.tsx`.
- **Inline Message Editing & Forwarding (`src/components/ForwardMessageModal.tsx`, `src/lib/realtimeClient.ts`)**: Edit own E2EE text messages in place (`editConversationMessage`, `editGroupMessage`) with `(edited)` indicator; forward messages across multiple selected 1:1 contacts and groups with full E2EE re-encryption (`forwardMessageToTargets`) and `Forwarded from …` attribution.
- **Pinned Messages & Reply Jump (`ChatView.tsx`, `GroupChatView.tsx`)**: Pin/unpin messages in 1:1 conversations (`toggleConversationPin`) and groups (`toggleGroupPin`), with a top pinned banner that smoothly scrolls to and highlights the pinned or replied-to message.
- **Thread Folder Filtering (`src/components/ChatList.tsx`)**: Added `Direct` filter tab alongside `All`, `Unread`, `Groups`, and `Verified`.
- **Composer Banner Layout Fix**: Moved `{replyingTo}` and `{editingMsg}` banners above `<form>` in both `ChatView.tsx` and `GroupChatView.tsx` so they stack full-width instead of compressing inside the horizontal composer flex row.

### C. Enhanced Chat & Call Backgrounds + Bangla `SolaimanLipi` Font
- **Chat & Call Wallpaper (`src/index.css`, `src/lib/chatThemes.ts`, `src/components/SettingsDialog.tsx`, `src/components/CallOverlay.tsx`)**:
  - Updated `.chat-doodle-bg` (`position: absolute; inset: 0`) using Telegram Web A's `src/assets/pattern.svg` vector mask over Light/Dark multi-stop ambient gradients.
  - Added selectable Call Stage Backgrounds (`spatial`, `telegram-pattern`, `aurora-mesh`, `obsidian-grid`) configurable from both `SettingsDialog` and the in-call settings drawer in `CallOverlay`, with `z-10` layering on incoming call controls.
- **Bangla Font (`index.html`, `src/index.css`, `src/main.tsx`, `src/lib/chatThemes.ts`)**:
  - Loaded `SolaimanLipi` from Maateen CDN (`https://fonts.maateen.me/solaiman-lipi/font.css`), wired it into `--font-display` / `--font-sans`, and added a `Bangla Auto` / `Priority` toggle in `SettingsDialog`.

### D. Organized Group Admin, Permissions, Moderation & Role Transfer
- **4-Tab Group Hub (`src/components/GroupInfoDrawer.tsx`)**: Reorganized into `Overview`, `Members`, `Admin`, and `Media` tabs:
  - **Members**: Member search, `Add` member drawer (respecting `permissions.addMembers` for non-admins), Promote/Demote Admin (`toggleGroupMemberAdmin`), Mute/Unmute (`toggleGroupMemberMute`), Kick (`kickOrBanGroupMember`), Kick & Ban, and a `Banned Users` list with `Unban` (`unbanGroupMember`).
  - **Admin**: Edit Group Name, Description, Category, Accent Color, and Public/Private visibility (`updateGroupProfileDoc`); toggle Chatting Permissions (`sendMessages`, `sendMedia`, `addMembers`, `pinMessages`) and Slow Mode cooldown (`Off`, `10s`, `30s`, `1m`, `5m`); Owner-only **Transfer Ownership** confirmation workflow (`transferGroupOwnership`).
- **In-Chat Enforcement (`src/components/GroupChatView.tsx`)**: Enforces muted member lockouts, admin-only messaging mode, media upload permissions, banned lockout on join screens, and per-message slow-mode countdowns for non-admin members.

---

## 3. Verification & Vercel Readiness
- `npx tsc --noEmit` (`npm run lint`): **Passed** (0 errors).
- `npm run build` (`vite build`): **Passed**.
- `npx eslint firestore.rules`: **Passed** & rules deployed.
- Ready to connect/deploy directly to Vercel (`air-hub-chats.vercel.app`).
