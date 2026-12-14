---
name: "BrainArena 2.0 — Color Burst Universe"
description: "Hybrid 2D + 3D gaming design system for BrainArena: crisp 2D reading surfaces in warm cream and deep ink, paired with vibrant electric violet, energetic orange, cyan, and lime for Quirk, game zones, and rewards."
---

## Overview

BrainArena is a colourful, energetic thinking-and-play universe for players aged 15–30. Tagline: **THINK. PLAY. EXPLORE.**

- **Visual style:** Premium hybrid 2D + 3D. Crisp 2D typography and cards for everything you read and tap; expressive 3D renders for Quirk (the mascot), game-zone worlds, daily cases, podiums, and rewards.
- **Anti-patterns:** Never look like an educational app, exam-prep tool, school portal, generic SaaS dashboard, or conventional AI chatbot.
- **Mascot:** Quirk — an original, playful electric-violet character with a lime antenna spark. One Quirk per screen, reacting after player actions rather than spoiling answers.

## Colors

Warm cream (`#FFF8F0`) and deep ink (`#211B38`) carry ~80% of every screen so reading is effortless. Electric violet (`#7047FF`) leads brand identity and selected states; energetic orange (`#FF7043`) appears once per screen on the primary game-key action; electric cyan (`#00C9D8`) marks hints and discovery paths; lime (`#C6F36B`) celebrates points, bonus meters, and wins.

```yaml
colors:
  primary: "#5A32E6"
  on-primary: "#FFFFFF"
  primary-container: "#EAE3FF"
  on-primary-container: "#211B38"
  secondary: "#FF7043"
  on-secondary: "#211B38"
  secondary-container: "#FFE4DA"
  on-secondary-container: "#211B38"
  tertiary: "#00C9D8"
  on-tertiary: "#211B38"
  tertiary-container: "#E6FAFB"
  on-tertiary-container: "#211B38"
  surface: "#FFF8F0"
  on-surface: "#211B38"
  surface-container-lowest: "#FFFFFF"
  surface-container-low: "#F6EFE6"
  surface-container: "#EFE6DA"
  surface-container-high: "#E6DCCD"
  on-surface-variant: "#4A435E"
  outline: "#DCD1C0"
  outline-variant: "#EFE6DA"
  electric-violet: "#7047FF"
  on-electric-violet: "#FFFFFF"
  deep-ink: "#211B38"
  on-deep-ink: "#FFFFFF"
  deep-ink-muted: "#DCD6EE"
  lime: "#C6F36B"
  on-lime: "#211B38"
  funny-yellow: "#FFD23F"
  idea-pink: "#FF5FA2"
  puzzle-blue: "#2F6BFF"
  success: "#0F6B4F"
  on-success: "#FFFFFF"
  error: "#B3400F"
  on-error: "#FFFFFF"
```

Never place light text on lime (`#C6F36B`), cyan (`#00C9D8`), or orange (`#FF7043`); always pair them with `on-lime`, `on-tertiary`, or `on-secondary` (`#211B38`).

## Typography

**Bricolage Grotesque** brings chunky, playful game personality to display titles, zone headers, and tabular scores (18px and up). **Plus Jakarta Sans** keeps clues, options, and navigation crisp and scannable. **JetBrains Mono** formats codes and technical tokens. Scores and ranks always use `tabular-nums`.

```yaml
typography:
  display-lg:
    fontFamily: "Bricolage Grotesque"
    fontSize: 64px
    fontWeight: 800
    lineHeight: 68px
    letterSpacing: -0.02em
  display-lg-mobile:
    fontFamily: "Bricolage Grotesque"
    fontSize: 32px
    fontWeight: 800
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: "Bricolage Grotesque"
    fontSize: 36px
    fontWeight: 800
    lineHeight: 42px
    letterSpacing: -0.01em
  headline-lg-mobile:
    fontFamily: "Bricolage Grotesque"
    fontSize: 28px
    fontWeight: 800
    lineHeight: 32px
    letterSpacing: -0.01em
  headline-md:
    fontFamily: "Bricolage Grotesque"
    fontSize: 24px
    fontWeight: 800
    lineHeight: 28px
    letterSpacing: -0.01em
  title-lg:
    fontFamily: "Bricolage Grotesque"
    fontSize: 20px
    fontWeight: 800
    lineHeight: 26px
  title-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 800
    lineHeight: 22px
  body-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 15px
    fontWeight: 500
    lineHeight: 22px
  body-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
  body-sm:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
  label-lg:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 15px
    fontWeight: 800
    lineHeight: 20px
  label-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 12px
    fontWeight: 800
    lineHeight: 16px
    letterSpacing: 0.06em
  label-sm:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 11px
    fontWeight: 700
    lineHeight: 14px
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
```

## Layout & Spacing

A strict 4px base grid governs all spacing across Mobile, Tablet, Laptop/Desktop, and Responsive Web.

- **Breakpoints:**
  - **Mobile (`360px` – `430px`, reference `390px`):** Single-column fluid layout, `20px` horizontal margins, minimum `44px` touch targets, persistent bottom navigation (`Home`, `Explore`, `Ranks`, `Profile`) on root destinations.
  - **Tablet (`768px` – `1024px`, reference `768px` / `834px`):** Two-column adaptive grids, `24px` gutters, compact left navigation rail or top-adaptive bar, side-by-side challenge & clue/hint panels.
  - **Laptop & Desktop (`1280px` – `1920px`, reference `1280px` / `1440px`):** Persistent left navigation sidebar (`240px`), main content area (`max-w-4xl` or `8-col`), and optional right contextual panel (`4-col` for Quirk, Ledger, and Scoring Rules). Never stretch mobile cards full-width across desktop.
  - **Responsive Web:** Browser-friendly top header with Sign In / Account Sync status, responsive grid reflow, and zero horizontal overflow across all viewports.
- **Cross-Device Continuity:** One common points ledger (`Season` & `All Time`), consistent registered country vs. viewed country, and identical scoring rules (`60 base + 40 bonus`, `max 2 hints @ -15`, `1st miss free`, `+5 per extra miss`, `0 on reveal/replay`) across every device.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
  3xl: 32px
  4xl: 48px
```

## Elevation & Depth

Shadows stay soft in 2D; tactile depth is reserved for 3D mascot/zone objects and the primary energetic-orange game-key button (`box-shadow: 0 5px 0 #C2410C`). Cards rest on `surface-container-lowest` (`#FFFFFF`) over `surface` (`#FFF8F0`) with subtle `1px` `outline-variant` borders and gentle ambient ink shadows. Dark stage cards use `deep-ink` (`#211B38`) with `on-deep-ink` (`#FFFFFF`) text.

## Shapes

Generous, friendly radii signal a playful game world: `8px` for micro tags, `12px` for icon tiles, `16px` for hint notes, `20px` for standard cards, `28px` for hero stages and modal sheets, and `9999px` pills for buttons and chips.

```yaml
rounded:
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 28px
  full: 9999px
```

## Motion & Micro-interaction

Motion feels bouncy and responsive without distracting from reading. Micro-presses land in `120ms`, card lifts and pop-ins settle in `280ms`, and floating 3D mascot bobs use slow, gentle loops. Always honour `prefers-reduced-motion` and animate only `transform` and `opacity`.

```yaml
motion:
  press:
    duration: 120ms
    delay: 0ms
    timingFunction: ease-out
  pop:
    duration: 280ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0.9, 0.3, 1.25)
  float:
    duration: 4000ms
    delay: 0ms
    timingFunction: ease-in-out
```

## Voice & Content Strategy

- **Tone:** Playful, sharp, encouraging, and concise. Never academic, preachy, or robotic.
- **Capitalisation:** Sentence case for headings, buttons, and body copy. Uppercase reserved for short `11–12px` eyebrows (`DAILY CASE · TRY 2`, `MYSTERY ZONE`).
- **Action labels:** Concrete game verbs (`Play Daily Case`, `Accuse Mei`, `Use Hint (−15)`, `Reveal Solution`, `Share Result`).
- **Numbers:** Tabular figures for all points (`+85`, `12,480 pts`), ranks (`#3,412`), and bonus meters (`25 / 40`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Toggle** → `@components/toggle.html` — `toggle-standard`, `toggle-label`, `toggle-description`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
- **Input & Validation** → `@components/input-validation.html` — `input-standard`, `input-error`
- **Modal & Confirmation Dialog** → `@components/modal-dialog.html` — `modal-confirm`, `modal-destructive`
- **Table & Responsive List** → `@components/table-list.html` — `table-dense`, `list-mobile-card`
- **Status Indicator** → `@components/status-indicator.html` — `status-indicators`
- **Navigation** → `@components/navigation.html` — `nav-player-bottom`, `nav-admin-sidebar`
- **Empty, Loading, Success & Error States** → `@components/states.html` — `state-empty`, `state-loading`, `state-success`, `state-error`

## Admin Panel — Responsive Operational Parity

- **Desktop Web (`1280px` – `1920px`, reference `1440px` / `1280px`):** Persistent `w-60` `deep-ink` sidebar, `PROD`/environment badge, role badge (`Content Manager`, `Reviewer`, `Operations Manager`, `Super Admin`), dense data tables, and side detail drawers.
- **Tablet Web (`768px` – `1024px`, reference `834px`):** Compact top operational bar, 2-column KPI/detail grids, and adaptive drawers.
- **Mobile Web (`360px` – `430px`, reference `390px`):** Collapsible navigation drawer, stacked operational cards, searchable lists, full-screen detail views, and sticky primary action bars.
- **Strict Operational Guardrails & 4-Role RBAC:**
  - **Content Manager:** Create/edit drafts, manage draft versions, submit for review, view review feedback. Cannot approve own content or publish to Production.
  - **Reviewer:** Review submitted content, approve or reject with mandatory reason. Cannot publish to Production.
  - **Operations Manager:** Manage permitted ops tasks, handle moderation and eligible appeals. Cannot decide an appeal against own original moderation action, nor perform Super Admin recovery or Production publishing.
  - **Super Admin:** Approve Production publishing, manage privileged system settings, perform permitted DLQ final override, perform approved audit integrity recovery, manage role assignments and privileged controls.

## Complete Screen Inventory

### Player Application — Core Gameplay & Profile (Mobile `390px`, Tablet `834px`, Desktop `1280px`+)
| Journey | Mobile (`390px`) | Tablet (`834px`) | Desktop / Web (`1280px`+) |
| :--- | :--- | :--- | :--- |
| Welcome & Onboarding | `screens/welcome/WelcomeOnboarding.html` | — | `screens/desktop-welcome/DesktopWelcomeAuth.html` |
| Home Dashboard | `screens/home/HomeDashboard.html` | `screens/tablet-home/TabletHomeDashboard.html` | `screens/desktop-home/DesktopHomeDashboard.html` |
| Game Zones (All 5 Zones) | `screens/discover/GameZoneDiscovery.html` + `zone-*` | `screens/tablet-discover/TabletGameZones.html` | `screens/desktop-discover/DesktopGameZones.html` |
| Challenge, Hints, Feedback, Reveal, Solved | `screens/challenge/*`, `hints/*`, `feedback-wrong/*`, `solution-reveal/*`, `solved/*` | `screens/tablet-challenge/TabletChallengeGameplay.html` | `screens/desktop-challenge/*`, `desktop-solved/*` |
| Leaderboards (World & Country) | `screens/leaderboard-world/*`, `leaderboard-country/*` | `screens/tablet-leaderboard/TabletLeaderboards.html` | `screens/leaderboard-desktop/DesktopLeaderboard.html` |
| Profile, Achievements, Privacy & AI | `screens/profile/*`, `achievements/*`, `profile-privacy/*`, `ai-settings/*` | `screens/tablet-profile/TabletProfileSettings.html` | `screens/desktop-profile/*`, `desktop-settings/*` |
| Responsive Web Shell | `screens/web-app-mobile/WebBrowserMobile.html` | — | `screens/web-app/WebBrowserDesktop.html` |

### Player Application — 6 New Account, Safety & Lifecycle Journeys (Full 3-Viewport Parity)
| Journey | Mobile (`390px`) | Tablet (`834px`) | Desktop Web (`1280px`) |
| :--- | :--- | :--- | :--- |
| A. Guest Entry, Sign In & Registration | `screens/player-auth/PlayerAuthFlow.html` | `screens/tablet-player-auth/TabletPlayerAuthFlow.html` | `screens/desktop-player-auth/DesktopPlayerAuthFlow.html` |
| B. Guest Session & Progress Transfer | `screens/player-guest-transfer/GuestProgressTransfer.html` | `screens/tablet-player-guest-transfer/TabletGuestProgressTransfer.html` | `screens/desktop-player-guest-transfer/DesktopGuestProgressTransfer.html` |
| C. Security, Active Devices & Sessions | `screens/player-security/PlayerSecuritySessions.html` | `screens/tablet-player-security/TabletPlayerSecuritySessions.html` | `screens/desktop-player-security/DesktopPlayerSecuritySessions.html` |
| D. Notifications Inbox & Quiet Hours | `screens/player-notifications/PlayerNotificationsInbox.html` | `screens/tablet-player-notifications/TabletPlayerNotificationsInbox.html` | `screens/desktop-player-notifications/DesktopPlayerNotificationsInbox.html` |
| E. Account Deletion & Grace Period | `screens/player-delete/PlayerAccountDeletion.html` | `screens/tablet-player-delete/TabletPlayerAccountDeletion.html` | `screens/desktop-player-delete/DesktopPlayerAccountDeletion.html` |
| F. Reporting & Moderation Appeals | `screens/player-moderation/PlayerReportAppeal.html` | `screens/tablet-player-moderation/TabletPlayerReportAppeal.html` | `screens/desktop-player-moderation/DesktopPlayerReportAppeal.html` |

### Admin Panel — 12 Operational Modules (Full 3-Viewport Parity)
| Module | Mobile Web (`390px`) | Tablet Web (`834px`) | Desktop Web (`1280px`) |
| :--- | :--- | :--- | :--- |
| A. Admin Auth & MFA | `screens/mobile-admin-auth/MobileAdminLoginMFA.html` | `screens/tablet-admin-auth/TabletAdminLoginMFA.html` | `screens/admin-auth/AdminLoginMFA.html` |
| B. Operational Overview | `screens/mobile-admin-dashboard/MobileAdminOverviewDashboard.html` | `screens/tablet-admin-dashboard/TabletAdminOverviewDashboard.html` | `screens/admin-dashboard/AdminOverviewDashboard.html` |
| C. Content Studio & Review | `screens/mobile-admin-content-studio/MobileAdminContentStudio.html` | `screens/tablet-admin-content-studio/TabletAdminContentStudio.html` | `screens/admin-content-studio/AdminContentStudio.html` |
| D. Game Management & Seasons | `screens/mobile-admin-game-seasons/MobileAdminGameSeasons.html` | `screens/tablet-admin-game-seasons/TabletAdminGameSeasons.html` | `screens/admin-game-seasons/AdminGameSeasons.html` |
| E. Achievements & Mastery | `screens/mobile-admin-mastery-recalc/MobileAdminMasteryRecalc.html` | `screens/tablet-admin-mastery-recalc/TabletAdminMasteryRecalc.html` | `screens/admin-mastery-recalc/AdminMasteryRecalc.html` |
| F. Player Directory | `screens/mobile-admin-players/MobileAdminPlayerDirectory.html` | `screens/tablet-admin-players/TabletAdminPlayerDirectory.html` | `screens/admin-players/AdminPlayerDirectory.html` |
| G. Moderation & Cases | `screens/mobile-admin-moderation/MobileAdminModerationQueue.html` | `screens/tablet-admin-moderation/TabletAdminModerationQueue.html` | `screens/admin-moderation/AdminModerationQueue.html` |
| H. Appeals Queue & 72h SLA | `screens/mobile-admin-appeals/MobileAdminAppealsWorkflow.html` | `screens/tablet-admin-appeals/TabletAdminAppealsWorkflow.html` | `screens/admin-appeals/AdminAppealsWorkflow.html` |
| I. Operations & Queues | `screens/mobile-admin-operations/MobileAdminOperationsJobs.html` | `screens/tablet-admin-operations/TabletAdminOperationsJobs.html` | `screens/admin-operations/AdminOperationsJobs.html` |
| J. DLQ & Replacement Chain | `screens/mobile-admin-dlq-recovery/MobileAdminDLQRecovery.html` | `screens/tablet-admin-dlq-recovery/TabletAdminDLQRecovery.html` | `screens/admin-dlq-recovery/AdminDLQRecovery.html` |
| K. Audit & Hash-Chain Integrity | `screens/mobile-admin-audit/MobileAdminAuditIntegrity.html` | `screens/tablet-admin-audit/TabletAdminAuditIntegrity.html` | `screens/admin-audit/AdminAuditIntegrity.html` |
| L. Leaderboards, Comms & System | `screens/mobile-admin-comms-system/MobileAdminCommsAnalyticsSystem.html` | `screens/tablet-admin-comms-system/TabletAdminCommsAnalyticsSystem.html` | `screens/admin-comms-system/AdminCommsAnalyticsSystem.html` |

