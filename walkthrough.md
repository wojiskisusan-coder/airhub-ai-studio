# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 5

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Access Control & Self-Verification | `firestore.rules` | 428 | Regular signed-in users could write `phoneVerified: true` and flip `accountStatus` back to `'active'` on their own public profile and private settings documents, bypassing Super Admin mobile approval and the 3-day grace suspension gate. | High | Fixed | Removed `phoneVerified` and `phoneVerifiedAtMs` from self-writable fields, locked account unsuspension to `isSuperAdmin()`, blocked forged verification fields on document creation, removed the legacy `recordPhoneVerifiedSuccess` client helper, and redeployed rules. |
| Conversation Request Bypass | `firestore.rules` | 547 | Any conversation member (including a guest or unaccepted requester) could create a conversation pre-accepted or update `requestStatus` to `'accepted'` without recipient consent or two-way exchange. | Medium | Fixed | Restricted conversation creation to `requestStatus == 'pending'`, `requesterId == request.auth.uid`, and `messageCount <= 1`; restricted `accepted` transitions on update to the `recipientId` or non-guest conversations reaching `messageCount >= 2` (excluding declined threads). |
| Phone Format Validation | `src/components/AdminPanel.tsx` | 156 | Opening the Super Admin phone approval drawer pre-filled a dummy phone number (`+14155552671`) when no phone was saved, and both admin approval and user submission paths lacked strict international E.164 validation. | Medium | Fixed | Replaced the pre-filled dummy number with an empty field and enforced `BLUEPRINT_LIMITS.PHONE_PATTERN` validation in `AdminPanel.tsx` and `src/lib/realtimeClient.ts`. |
| Unwired Privacy & Guest Upgrade Flows | `src/App.tsx` | 1261 | `ContactInfoDrawer` omitted per-contact phone sharing listeners/callbacks and request decision handlers, while `AccountHubView` and `SettingsDialog` lacked the guest-to-Google upgrade handler and Super Admin grace-window exemption. | Medium | Fixed | Added live `sharedPhones` listeners for the active peer, wired `onToggleSharePhone`, `onRespondRequest`, `onOpenPhoneVerify`, and `onUpgradeGuest` (with forced token refresh after `linkWithPopup`), and exempted the Super Admin from auto-suspension lockouts. |
| Stale Modal State & Domain Copy | `src/components/PhoneVerificationModal.tsx` | 50 | Reopening the verification modal kept stale form state from the previous mount, and email templates / legacy QR & invite fallbacks still referenced SMS OTP or `air-hub-chats.vercel.app`. | Low | Fixed | Added `useEffect` state sync on `[open, currentPhoneNumber, phoneVerificationRequested]`, updated suspension email copy in `server.ts` and `api/account-suspension-email.js`, updated `ContactInfoDrawer.tsx` CTA copy, and added `https://air-hub-chat.vercel.app` across relay CORS defaults and fallback links. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Firebase Auth & Admin Gate | `firestore.rules` | Admin actions (`verifiedBadge`, `phoneVerified`, `phoneVerifiedAtMs`, unsuspension) require `request.auth.token.email_verified == true` and exact match on `mahmudnil48@gmail.com`. |
| End-to-End Encryption | `src/lib/e2ee.ts` | 1:1 and group chats use client-side ECDH P-256 + AES-GCM encryption before payloads leave the browser. |
| HTML Safety & Copy Escaping | `api/account-suspension-email.js` | User display names interpolated into notification HTML strip `<`, `>`, `&`, `"`, and `'` characters; React JSX binds all UI strings safely. |
| Dependency Advisories | `bun.lock` | Audited lockfile via `bun audit`: remaining notices are limited to upstream transitive dependencies in `firebase` (`@grpc/grpc-js`, `websocket-driver`) and dev/build tooling (`eslint`, `vite-plugin-pwa`). |

## PoC Verification

### Self-Verification and Unsuspension Bypass on User Documents

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Field-Level Authorization Check |
| Impact | High |
| Affected File | `firestore.rules:428` |
| Test Scenario | Authenticated non-admin user attempts `updateDoc(doc(db, 'users', uid), { phoneVerified: true, accountStatus: 'active', updatedAt: serverTimestamp() })` or `setDoc` with `phoneVerified: true` / `phoneVerifiedAtMs`. |

#### How It Was Fixed
Firestore security rules on `/users/{userId}` and `/users/{userId}/private/{docId}` now exclude `phoneVerified` and `phoneVerifiedAtMs` from regular-user `create` and `update` rules, and forbid regular users from writing `accountStatus: 'active'` once `existing().accountStatus == 'suspended'`. The unused client-side `recordPhoneVerifiedSuccess` writer was removed.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Non-admin client issues `update` on `/users/{uid}` setting `phoneVerified: true`. | Enters `allow update` at `firestore.rules:424`. |
| 2 | Self-update branch (`request.auth.uid == userId`) checks `affectedKeys().hasOnly(...)` at `firestore.rules:432`. | `'phoneVerified'` is absent from the allowed keys list; `isSuperAdmin()` evaluates `false`. |
| 3 | Non-admin suspended user tries setting `accountStatus: 'active'`. | Guard `existing().accountStatus != 'suspended' \|\| incoming().accountStatus == 'suspended'` evaluates `false`. |
| 4 | All write branches evaluate `false`. | Firestore rejects the write with `PERMISSION_DENIED`. |

### Unauthorized Conversation Request Auto-Accept

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing State Transition Authorization |
| Impact | Medium |
| Affected File | `firestore.rules:561` |
| Test Scenario | Authenticated guest or unaccepted requester attempts `create` with `requestStatus: 'accepted'` or `update` setting `requestStatus: 'accepted'` while `messageCount == 1`. |

#### How It Was Fixed
Conversation creation rules now require initial `requestStatus` to be `'pending'` with `messageCount <= 1` and `requesterId == request.auth.uid`. Update rules on `requestStatus` transitions to `'accepted'` now require either `request.auth.uid == existing().recipientId` or a non-guest thread with `incoming().messageCount >= 2` that was not previously declined.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Guest or requester creates `/conversations/{id}` with `requestStatus: 'accepted'`. | `allow create` at `firestore.rules:546` checks `incoming().requestStatus == 'pending'`, returning `false`. |
| 2 | Requester sends `update` setting `requestStatus: 'accepted'` and `messageCount: 1`. | `allow update` at `firestore.rules:567` checks `request.auth.uid == existing().recipientId` (false) and `incoming().messageCount >= 2 && !isGuestAuth()` (false). |
| 3 | Guest tries bumping `messageCount` on a `'pending'` thread via `update`. | Rule at `firestore.rules:564` requires `existing().requestStatus == 'accepted' \|\| !isGuestAuth()`, returning `false`. |
| 4 | Unauthorized state transition fails rule evaluation. | Firestore rejects the write with `PERMISSION_DENIED`. |
