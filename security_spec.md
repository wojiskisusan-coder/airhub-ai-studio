# Security Specification & Payload-First TDD

## Data Invariants
1. Zero unauthenticated access: Every read and write requires an authenticated, email-verified Google user (`request.auth != null && request.auth.token.email_verified == true`).
2. PII & key sync isolation: User email addresses and synced private E2EE key material (`e2eeSyncedKey`) live strictly under `/users/{userId}/private/{docId}` and are readable/writable only by `userId` (`allow list: if false`). `/users/{userId}` contains no PII or private keys.
3. E2EE message privacy: Messages under `/conversations/{conversationId}/messages/{messageId}` are readable and writable only by the two participants recorded on the parent `/conversations/{conversationId}` document (`get()` Master Gate). Typing indicator fields (`typingAUntil`, `typingBUntil`) can only be updated by their respective participant (`participantA` / `participantB`).
4. Call session isolation: Call signaling documents under `/calls/{callId}` and WebRTC signals under `/calls/{callId}/signals/{signalId}` can only be read by active call participants (`callerId`, `calleeId`, or `participantIds`), terminal `'ended'` status blocks new signals and cannot be reverted, and signals enforce `senderId == request.auth.uid` and immutability.
5. Strict schema & immutability: All IDs validate `^[a-zA-Z0-9_\-]+$` and `<= 128` chars, timestamps validate `== request.time`, and `hasOnly()` blocks ghost/shadow fields.
6. Ephemeral 24h statuses: Documents under `/statuses/{statusId}` enforce `isPublic == true`, `authorId == request.auth.uid` on create, `createdAt == request.time`, immutability (`update: if false`), and delete restricted to the author or super-admin.
7. Push token ownership: FCM and Web Push tokens live under `/users/{userId}/pushTokens/{tokenId}` and are strictly readable, writable, and deletable only by `request.auth.uid == userId` (never leaked across users). Call expiration (`expiresAtMs`) and `endReason` validate bounds and terminal `'ended'` state immutability.

## Dirty Dozen Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. Unauthenticated read of `/users/uidA` -> DENIED.
2. Unverified email token writing `/users/uidA` -> DENIED.
3. User B reading `/users/uidA/private/settings` (PII / synced private key leak) -> DENIED.
4. Shadow/ghost field injection (`isAdmin: true`) on `/users/uidA` create -> DENIED.
5. Identity spoofing: User B creating `/users/uidA` with `uid: "uidA"` -> DENIED.
6. Oversized 10KB string injected into `displayName` or `handle` -> DENIED.
7. Non-participant User C reading `/conversations/uidA_uidB/messages/msg1` -> DENIED.
8. Non-participant User C listing `/conversations` without matching `participants` -> DENIED.
9. Client forging past `createdAt` timestamp on message create (`!= request.time`) -> DENIED.
10. Sender spoofing: User B writing message in `uidA_uidB` with `senderId: "uidA"` or forging `typingAUntil` when signed in as `participantB` -> DENIED.
11. Re-opening an ended call (`/calls/call1` transition `ended -> active`) -> DENIED.
12. Mutating immutable `callerId` or `roomToken` on `/calls/call1` update -> DENIED.
13. User B reading, creating, updating, or deleting `/users/uidA/pushTokens/{tokenId}` -> DENIED.
