---
name: "whatsapp-chat-ui"
description: >
  Production UI/UX architecture and design system for WhatsApp-inspired real-time
  chatting, communities, status updates, QR contact sharing, and audio/video calling
  across Mobile (single-stack + thumb navigation) and Desktop (multi-pane rail +
  master-detail workspace) in Light and Dark modes with access-tier dynamic palettes.
---

# WhatsApp-Inspired Chatting Application UI & UX Skill

This skill defines the structural, visual, and interactive specification for AirHub's
messaging, updates, communities, calling, account hub, and QR sharing interfaces.

---

## 1. Dual-Mode Palette & Access-Level Dynamic Tokens

### Base Surfaces (Light Mode)
- Primary Canvas: `#FFFFFF`
- Secondary Surface / Search Pill / Input Track: `#F0F2F5`
- Chat Wallpaper Base: `#EFEAE2` with low-contrast line-art doodle SVG overlay (`rgba(11, 20, 26, 0.045)`)
- Sent Message Bubble: `#D9FDD3` (Text: `#111B21`)
- Received Message Bubble: `#FFFFFF` (Text: `#111B21`, hairline border `rgba(11, 20, 26, 0.06)`)
- Primary Text: `#111B21` · Muted Metadata: `#54656F`
- Read Receipt Double-Tick: `#53BDEB`

### Base Surfaces (Dark Mode)
- Primary Canvas: `#0B141A`
- Secondary Rail / Panel Surface: `#111B21`
- Elevated Card / Search Pill / Composer Input: `#202C33`
- Chat Wallpaper Base: `#0B141A` with subtle dark doodle SVG overlay (`rgba(233, 237, 239, 0.035)`)
- Sent Message Bubble: `#005C4B` (Text: `#E9EDEF`)
- Received Message Bubble: `#202C33` (Text: `#E9EDEF`, subtle border `rgba(255, 255, 255, 0.06)`)
- Primary Text: `#E9EDEF` · Muted Metadata: `#8696A0`
- Read Receipt Double-Tick: `#53BDEB`

### Dynamic Access-Level Accent Overrides (`data-access-tier`)
Adapts primary brand highlights, active tab pills, FABs, focus rings, and profile accents
according to the signed-in user's verification tier (`verifiedBadge`):
- `none` (Standard): Light `#1DAB61` (tint `#D8FDD2`), Dark `#00A884` (tint `#005C4B`)
- `blue` (Trusted Blue Verified): Light `#1D9BF0` (tint `#E0F2FE`), Dark `#38BDF8` (tint `#0C2D48`)
- `silver` (Pro Silver Verified): Light `#475569` (tint `#E2E8F0`), Dark `#94A3B8` (tint `#1E293B`)
- `gold` (Official Gold / Super Admin): Light `#CA8A04` (tint `#FEF3C7`), Dark `#EAB308` (tint `#422006`)

---

## 2. Verification Checkmark Standard (X/Twitter Style)

Replace cartoonish crowns or pill stickers with crisp 12-point scalloped starburst SVG seals
containing a centered checkmark:
- **Gold** (`gold`): Warm gold scalloped seal (`#F59E0B` -> `#CA8A04`) + white checkmark
- **Blue** (`blue`): X-Blue scalloped seal (`#1D9BF0`) + white checkmark
- **Silver** (`silver`): Metallic slate-silver scalloped seal (`#94A3B8` -> `#64748B`) + white checkmark

---

## 3. Navigation & Responsive Layout Architecture

### Mobile Layout (`< 768px`, single-stack thumb-first)
- **Top App Bar**: Brand title (`AirHub`), quick camera capture trigger, search trigger, and 3-dot overflow menu (`New group`, `New community`, `Profile QR`, `Account`, `Theme Light/Dark`, `Settings`).
- **Search & Filter Strip**: Rounded search pill + horizontal interactive chips (`All`, `Unread`, `Groups`, `Verified`).
- **Bottom 4-Tab Navigation Bar**: `Chats` (with unread count badge), `Updates` (status + channels), `Communities`, `Calls`. Active tab displays a rounded pill capsule behind the icon (`#D8FDD2` light / `#005C4B` dark) with crisp single-line labels.
- **Floating Action Button (FAB)**: Bottom-right above the tab bar (`New Chat` on Chats, `New Status` on Updates, `New Call` on Calls).
- **Full-Screen Push**: Opening any 1:1 chat, group, status viewer, QR card, or Account hub covers the viewport cleanly (`100dvh`, `pt-safe` / `pb-safe`) with a top-left back arrow.

### Desktop Layout (`>= 768px`, 3-zone multi-pane workspace)
- **Navigation Rail (`68px`)**: Leftmost vertical rail with `Chats`, `Updates`, `Communities`, `Calls` navigation icons, plus bottom utilities (`Super Admin`, `Light/Dark Toggle`, `QR Code`, `Settings`, `Profile Avatar`).
- **Master List Column (`360px`–`390px`)**: Contextual list for the active rail destination (Chats list + search/filters, Updates list, Communities list, Calls log).
- **Main Detail Canvas (`flex-1`)**: Active encrypted chat/community timeline with doodle wallpaper, rich 2x4 attachment tray, or contextual desktop workspace for Calls Keypad/Details, Communities Explorer, Status Viewer, and Account Hub.
- **Optional Right Inspector (`320px`)**: Slide-in or inline `ContactInfoDrawer` / `GroupInfoDrawer`.

---

## 4. Screen Specifications

1. **Chats & Conversation Timeline**:
   - Pinned & unread indicators, double-tick delivery status, typing indicator, date separator pills (`Today`, `Yesterday`), scroll-to-bottom button, responsive pill message input (`Emoji/GIF`, `Message`, `📎 Attach Tray`, `📷 Camera`, `Mic / Send` with `min-w-0` shrink safety on narrow mobile viewports), `ExpressionTray` (live search, Fitzpatrick skin tones, recent emojis, Apple iOS 64px emoji artwork + multi-thousand searchable GIF library), and 2x4 Attachment Picker (`Gallery`, `Camera`, `Document`, `Audio`, `Location`, `Contact`, `Poll`, `Event`).
2. **Updates (Status & Channels)**:
   - `Status`: `Add status` composer + `Recent updates` segmented avatar rings opening an interactive full-screen story/status viewer with progress bar and quick reply.
   - `Channels`: Public AirHub communities with follow/join actions and unread/member counts.
3. **Communities**:
   - Structured hero overview (`Start your community`) + joined and discoverable topic hubs.
4. **Calls Hub**:
   - Top 4 circular quick-action buttons (`Call`, `Schedule / Group`, `Keypad`, `Favorites`) + `Recent` Firestore call log with directional arrows (incoming emerald, outgoing emerald, missed crimson) and 1-tap audio/video redial.
5. **Profile Sharing QR & Account Hub**:
   - QR modal with `Share profile | Scan / Connect` toggle, scannable vector QR SVG, copy handle link, and web share actions.
   - Account Hub with doodle header banner, overlapping avatar + editable status bubble, E2EE synced key protection banner, and structured account/privacy/appearance rows.
6. **Responsive Proprietary Call Stage (Mobile vs Desktop)**:
   - **Stage Backdrop**: Obsidian gradient stage (`#070B12`) with subtle access-tier radial aurora glow (`airhub-call-stage`)—no doodle wallpaper replication.
   - **Mobile**: `min-h-[100dvh]` layout with asymmetric frosted top telemetry capsule (`Minimize`, AirHub emblem, Caller + `VerifiedBadge` + `ShieldCheck` + duration, `P2P/Relay`, `Devices`, `Invite`), squircle (`rounded-[36px]`) portrait framing with concentric orbital rings + squircle self-PiP, and proprietary two-tier floating control dock (slim utility pill above sculpted `[Mute] [End Call pill] [Video]` capsule).
   - **Desktop**: Dedicated widescreen stage (`max-w-7xl`), adaptive peer tiles, corner squircle PiP self-preview, slide-in right device/participant inspector drawer, and centered horizontal studio control bar.
