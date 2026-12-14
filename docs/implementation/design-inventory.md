# Design Inventory

Every supplied Stitch file is listed below. The source directory is:

`design/stitch-export/source/stitch_brainarena_score_and_share_fixes/`

Each screen is `<folder>/code.html`. The archive `design/stitch-export/brainarena-uiux-export.zip` is the same export and is preserved as-is. The design-system file in that directory uses older logical paths such as `screens/welcome/WelcomeOnboarding.html`. Those paths are not on disk. The folder names in this inventory are the files that exist.

## Count

| Group | Files | Artboard width |
| --- | ---: | --- |
| Component sticker sheets | 11 | Unframed, except navigation and table samples at 390px |
| Player mobile | 25 | 390px, min-height 884px |
| Player responsive web, mobile browser | 1 | 390px |
| Player tablet, core play | 5 | 768px, min-height 1024px, 96px icon rail |
| Player tablet, account and safety | 6 | 834px, min-height 1024px, single column |
| Player desktop, logged-in and auth | 14 | 1280px, min-height 1024px |
| Player responsive web, desktop browser | 1 | 1280px |
| Admin desktop | 12 | 1280px |
| Admin tablet | 12 | 834px |
| Admin mobile | 12 | 390px |
| **Total HTML** | **99** | |

The design-system markdown is the 100th source file and is not a screen.

Artboard width is the frame used in the HTML (`max-w-[390px]`, `768px`, `834px`, or `1280px`). Responsive ranges remain the ones in the design system: 360–430, 768–1024, and 1280–1920. Two tablet frames exist on purpose. Core play was drawn at 768px. Account, safety, and admin tablet were drawn at 834px. Both sit in the same tablet range. Implementation uses one tablet breakpoint and the layout of the matching artboard.

## How screens become routes

A route is stable across viewports. The layout component changes with width. Where the export splits one journey into several mobile files and one desktop file, those files are states or panels of the same route, not extra products.

Player routes live in `packages/player-ui` and are mounted by `apps/player-mobile` and `apps/player-web`. Admin routes live in `apps/admin-web`.

### Player route index

| Route | Purpose | Mobile artboard | Tablet artboard | Desktop / web artboard |
| --- | --- | --- | --- | --- |
| `/` native welcome | First launch | `welcome_onboarding` | Use the desktop composition adapted to the 834px column. No tablet welcome file exists. | `desktop_welcome_sign_in` |
| `/` web home | Logged-out browser | `responsive_web_mobile_browser` | Adapt the desktop web header into two columns. No tablet web file exists. | `responsive_web_desktop_browser` |
| `/enter` | Guest, sign-in, registration, verification, recovery, error states | `player_guest_entry_sign_in_registration` | `tablet_player_guest_entry_sign_in_registration` | `desktop_player_guest_entry_sign_in_registration` |
| `/guest/transfer` | Idempotent progress merge and its failure states | `player_guest_session_progress_transfer` | `tablet_player_guest_session_progress_transfer` | `desktop_player_guest_session_progress_transfer` |
| `/home` | Dashboard | `home_dashboard` | `tablet_home_dashboard` | `desktop_home_dashboard` |
| `/zones` | All five zones | `game_zone_discovery` | `tablet_game_zone_discovery` | `desktop_game_zone_discovery` |
| `/zones/mystery` | Zone catalogue | `mystery_zone` | Zone detail is not a separate tablet file. Use the 768px discovery grid plus the mobile catalogue content. | Zone cards live inside `desktop_game_zone_discovery`. A zone detail route still exists; its desktop layout is the discovery grid filtered to that zone, using the mobile catalogue's case list. |
| `/zones/funny` | Zone catalogue | `funny_zone` | Same as Mystery | Same as Mystery |
| `/zones/idea-lab` | Zone catalogue | `idea_lab` | Same as Mystery | Same as Mystery |
| `/zones/puzzle` | Zone catalogue | `puzzle_zone` | Same as Mystery | Same as Mystery |
| `/zones/what-if` | Zone catalogue | `what_if_zone` | Same as Mystery | Same as Mystery |
| `/challenges/:id` | Ranked play, hints, incorrect feedback, reveal, result | `challenge_gameplay`, `hint_interaction`, `incorrect_answer_feedback`, `solution_reveal`, `challenge_completion_points` | `tablet_challenge_hints` shows play and hints together. Incorrect, reveal, and result use the same two-pane frame; those states are only fully drawn on mobile and on the desktop files. | `desktop_challenge_hints_feedback`, `desktop_completion_points` |
| `/leaderboards` | World board | `world_leaderboard` | `tablet_world_country_leaderboards` | `desktop_leaderboard` |
| `/leaderboards/country` | Country board, registered country preserved | `country_leaderboard` | Same tablet file, country segment | Same desktop file, country segment |
| `/achievements` | Trophy shelf | `achievements` | No separate file. The tablet profile screen includes a short achievement strip. The shelf itself follows the mobile list inside the 768px rail shell. | Combined into `desktop_player_profile_achievements` |
| `/profile` | Identity, ledger, recent plays | `player_profile` | `tablet_profile_privacy_ai_settings` | `desktop_player_profile_achievements` |
| `/settings/privacy` | Visibility and spoiler-free shares | `profile_privacy_settings` | Same tablet file | `desktop_privacy_ai_helper_settings` |
| `/settings/ai` | Quirk nudges and Strict Solo | `ai_helper_settings` | Same tablet file | Same desktop file |
| `/notifications` | Inbox, empty, loading, error, quiet hours | `player_notifications_quiet_hours` | `tablet_player_notifications_quiet_hours` | `desktop_player_notifications_quiet_hours` |
| `/security` | Devices, revoke, password, session expiry | `player_security_active_devices_sessions` | `tablet_player_security_active_devices_sessions` | `desktop_player_security_active_devices_sessions` |
| `/account/deletion` | Request, grace, cancel, completed | `player_account_deletion_data_removal` | `tablet_player_account_deletion_grace_period` | `desktop_player_account_deletion_grace_period` |
| `/reports` | Report, decision notice, appeal | `player_report_submit_appeal` | `tablet_player_reporting_moderation_appeals` | `desktop_player_reporting_moderation_appeals` |

Settings on desktop and tablet is one screen with two sections. Mobile keeps two pushed screens. The routes stay separate so deep links work.

### Admin route index

| Route | Module | Desktop | Tablet | Mobile |
| --- | --- | --- | --- | --- |
| `/login` | Auth, optional MFA, access denied, session expired, account disabled | `admin_login_optional_mfa_access_denied` | `tablet_admin_login_mfa_access_denied` | `mobile_admin_login_mfa_access_denied` |
| `/` | Operational overview | `admin_operational_overview_dashboard` | `tablet_admin_operational_overview` | `mobile_admin_operational_overview` |
| `/content` | Content studio and review. Role previews are states of this route. | `admin_content_studio_review_workflow` | `tablet_admin_content_studio_review` | `mobile_admin_content_studio_review` |
| `/games` | Zones, daily schedule, seasons, ledger investigation | `admin_game_management_seasons` | `tablet_admin_game_management_seasons` | `mobile_admin_game_management_seasons` |
| `/achievements` | Catalogue and bulk mastery recalculation | `admin_achievements_bulk_mastery_recalculation` | `tablet_admin_achievements_mastery` | `mobile_admin_achievements_mastery` |
| `/players` | Directory and detail | `admin_player_directory_detail_drawer` | `tablet_admin_player_directory` | `mobile_admin_player_directory` |
| `/moderation` | Reports and cases | `admin_moderation_reports_cases` | `tablet_admin_moderation_cases` | `mobile_admin_moderation_cases` |
| `/appeals` | 72-hour SLA queue and conflict guard | `admin_appeals_queue_sla_review` | `tablet_admin_appeals_queue_72h_sla` | `mobile_admin_appeals_queue_72h_sla` |
| `/operations` | Queues and job history | `admin_operations_control_centre_queues` | `tablet_admin_operations_queues` | `mobile_admin_operations_queues` |
| `/dlq` | Replacement chain and final override | `admin_failed_jobs_dlq_replacement_chain_recovery` | `tablet_admin_dlq_replacement_chain` | `mobile_admin_dlq_replacement_chain` |
| `/audit` | Hash-chain integrity | `admin_audit_trail_hash_chain_integrity` | `tablet_admin_audit_hash_chain_integrity` | `mobile_admin_audit_hash_chain_integrity` |
| `/platform` | Leaderboards, comms, RBAC matrix, budget alerts, privileged settings | `admin_leaderboards_marketing_analytics_system` | `tablet_admin_leaderboards_comms_system` | `mobile_admin_leaderboards_comms_system` |

The desktop overview sidebar lists 13 labels: Overview, Content Studio, Game Management, Seasons & Rewards, Players, Moderation, Operations & Jobs, Audit & Security, Leaderboards, Notifications, Email Marketing, Analytics, System Settings. Appeals and DLQ are missing from that list and exist as their own modules. Notifications, email, analytics, and system settings have no separate artboard; they are sections of `/platform`. Seasons and mastery are `/games` and `/achievements`. The shell built in Phase 6 should use the 12 routes in the table. Condensed labels on mobile (five drawer items on the overview) group those routes. They do not delete routes.

Player detail on desktop is a drawer. On mobile it is a full-screen view. Same `/players/:id` route.

## Component sticker sheets

These 11 files are the component source. Each variant has a `data-component-id` and a `<!-- COMPONENT: ... -->` marker. Build them before screen-specific copies.

| Folder | Title | Variants to implement | Used by |
| --- | --- | --- | --- |
| `component_badge` | Badge | `badge-numeric`, `badge-status`, `badge-success`, `badge-dot` | Points, ranks, zone eyebrows, unread markers. Player and admin. |
| `component_button` | Button | `button-primary`, `button-primary-disabled`, `button-secondary`, `button-tertiary`, `button-icon`, `button-with-icon` | Orange game-key once per player screen. Admin primary actions use violet, not orange. |
| `component_card` | Card | `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2` | Daily case, zone tiles, suspect choices, completion stage. |
| `component_toggle` | Toggle | `toggle-standard`, `toggle-label`, `toggle-description` | Privacy and AI settings. |
| `component_typography` | Typography | `typography-display`, `typography-body`, `typography-label` | All text. Display uses the mobile size at 390px. |
| `component_input_validation` | Input and validation | `input-standard`, `input-error` | Auth, deletion confirmation, admin filters. Error copy includes typing `DELETE`. |
| `component_modal_confirmation_dialog` | Modal | `modal-confirm`, `modal-destructive` | Guest transfer, device revoke, publish, deletion. |
| `component_table_responsive_list` | Table and list | `table-dense`, `list-mobile-card` | Admin desktop tables. Admin mobile becomes stacked cards. |
| `component_status_indicator` | Status | `status-indicators` | Healthy, completed, published, approved, processing, under review, pending, SLA at risk, failed, blocked, permanent, archived, closed, expired. |
| `component_navigation` | Navigation | `nav-player-bottom`, `nav-admin-sidebar` | Player mobile bottom bar. Admin desktop sidebar. Tablet and mobile admin chrome are specified by the admin artboards, not by this sheet alone. |
| `component_empty_loading_success_error_states` | States | `state-empty`, `state-loading`, `state-success`, `state-error` | Inbox, sync, save, and retry across player and admin. |

Player implementations of these live in `packages/player-ui`. Admin implementations live in `apps/admin-web` and follow the same tokens and variant names. They are two codebases of one design.

Repeated screen patterns that should also be shared inside each app, beyond the sticker sheet:

- Quirk stage and reaction slot.
- Score breakdown (base, bonus, free miss, hint cost, reveal).
- Hint ledger, including the locked second hint.
- Points-ledger summary (season, all-time, world rank, country rank).
- Zone tile with its accent.
- Leaderboard row and the current-player pin.
- Admin KPI tile, environment badge, role badge, and detail drawer.

## Player mobile — 390px (26 files)

Twenty-five are in-app screens. `responsive_web_mobile_browser` is the logged-out phone browser shell and is included here because it uses the same frame.

Bottom navigation appears on home, zones, leaderboards, achievements, and profile. Pushed flows use a back control and omit the tab bar. Root tabs: Home, Explore, Ranks, Profile.

| Folder | Title | Route | What the artboard contains |
| --- | --- | --- | --- |
| `welcome_onboarding` | Welcome & Onboarding | `/` | Deep-ink welcome, Season 12, tagline, zone count, max points, free first miss, Enter and existing-profile actions. |
| `player_guest_entry_sign_in_registration` | Guest entry, sign-in, registration | `/enter` | Tabbed states: guest entry, sign-in, create account, email verification, forgot and reset password, invalid credentials, expired link, account exists, session expired, restricted account. No social SSO. Age category derived once. |
| `player_guest_session_progress_transfer` | Guest progress transfer | `/guest/transfer` | Ready-to-merge ledger, confirm, pending, processing, completed, failed with safe retry, already transferred, guest session expired. |
| `home_dashboard` | Home dashboard | `/home` | Greeting, streak, daily case, season ledger, world and India ranks, all-time total, zone jump list. |
| `game_zone_discovery` | Game zone discovery | `/zones` | Five zone entries with case counts: Mystery 12, Funny 18, Idea Lab 9, Puzzle 15, What If 10. |
| `mystery_zone` | Mystery Zone | `/zones/mystery` | Featured case, progress 8/12, more cases, ranked and replay rows. |
| `funny_zone` | Funny Zone | `/zones/funny` | Featured pun, recent rounds, a revealed round at 0 points. |
| `idea_lab` | Idea Lab | `/zones/idea-lab` | Featured spark, active sparks, a scored replay. |
| `puzzle_zone` | Puzzle Zone | `/zones/puzzle` | Featured grid, grid pack, a scored replay. |
| `what_if_zone` | What If? Zone | `/zones/what-if` | Featured scenario, archive, ranked and scored rows. |
| `challenge_gameplay` | Challenge gameplay | `/challenges/:id` | Ranked header, bonus remaining, daily case, three suspects, one already tried for free, primary accuse action. |
| `hint_interaction` | Hint interaction | `/challenges/:id` hint state | One hint used, second hint locked with the new maximum, reveal at 0 points. |
| `incorrect_answer_feedback` | Incorrect-answer feedback | `/challenges/:id` miss state | First miss free, bonus still 40/40, next-miss rule of −5, retry and hint actions. |
| `solution_reveal` | Solution reveal | `/challenges/:id` reveal state | 0 points, explanation, recent-plays note, next case. |
| `challenge_completion_points` | Completion and points | `/challenges/:id` result state | +85 recorded once, breakdown, share, replay at 0 points. |
| `world_leaderboard` | World leaderboard | `/leaderboards` | Season and all-time switch, podium, pinned self row, country noted as registered India. |
| `country_leaderboard` | Country leaderboard | `/leaderboards/country` | Viewing country versus registered country. Browsing does not change the home rank. |
| `achievements` | Achievements | `/achievements` | Shelf progress, unlocked and locked trophies. |
| `player_profile` | Player profile | `/profile` | Handle, level, season and all-time figures, recent plays, link to achievements. |
| `profile_privacy_settings` | Profile privacy | `/settings/privacy` | World visibility, country badge, spoiler-free share cards, country lock copy. |
| `ai_helper_settings` | AI helper | `/settings/ai` | Nudges, post-case explanation, Strict Solo. Copy states that hints still cost 15. |
| `player_notifications_quiet_hours` | Notifications and quiet hours | `/notifications` | Unread engagement, essential security, achievement read state, detail, empty, loading, error, quiet hours, promotional opt-in. |
| `player_security_active_devices_sessions` | Security and sessions | `/security` | Current device, other devices, single revoke, log out others, success, failure, session expired, password change. Security mail ignores quiet hours. |
| `player_account_deletion_data_removal` | Account deletion | `/account/deletion` | Consequences, re-auth, pending grace, cancel confirmed, grace expired, session unavailable. |
| `player_report_submit_appeal` | Reporting and appeals | `/reports` | Report form, submitted status, decision notice, one appeal, attachment rules, appeal submitted. |
| `responsive_web_mobile_browser` | Responsive web, mobile browser | `/` on the web | Browser header, Sign In, play daily case, guest sync prompt. No install step. |

## Player tablet

### Core play — 768px, 96px icon rail

Rail items from the home artboard: Home, Zones, Ranks, Profile. Achievements and Settings are not separate rail items at this width; profile owns those sections.

| Folder | Title | Route | What the artboard contains |
| --- | --- | --- | --- |
| `tablet_home_dashboard` | Home dashboard | `/home` | Daily case beside the common ledger, latest score, zone grid. |
| `tablet_game_zone_discovery` | Game zone discovery | `/zones` | Featured Mystery zone plus the other four zones. |
| `tablet_challenge_hints` | Challenge and hints | `/challenges/:id` | Case and suspects on the left, hint ledger on the right, accuse and reveal actions. |
| `tablet_world_country_leaderboards` | World and country leaderboards | `/leaderboards` | World and country segments, season points, registered-country all-time figure. |
| `tablet_profile_privacy_ai_settings` | Profile, privacy, AI | `/profile` | Profile header, recent plays, world visibility, Quirk nudges. |

### Account and safety — 834px, single column

These artboards do not include the game rail. Stack them as full-width settings documents. The app chrome still needs a way back to profile.

| Folder | Title | Route | What the artboard contains |
| --- | --- | --- | --- |
| `tablet_player_guest_entry_sign_in_registration` | Guest, sign-in, registration | `/enter` | Guest token, sign-in and recovery, create account, verification and error states. |
| `tablet_player_guest_session_progress_transfer` | Guest progress transfer | `/guest/transfer` | Confirm merge and the five transfer states. |
| `tablet_player_notifications_quiet_hours` | Notifications and quiet hours | `/notifications` | Inbox rows, detail and empty/loading/error notes, quiet hours. |
| `tablet_player_security_active_devices_sessions` | Security and sessions | `/security` | Two sessions, revoke versus log out others, password alerts. |
| `tablet_player_account_deletion_grace_period` | Account deletion | `/account/deletion` | Request, pending window, cancel, expired and unavailable states. |
| `tablet_player_reporting_moderation_appeals` | Reporting and appeals | `/reports` | Report, open status, appeal form and attachment limits. |

## Player desktop — 1280px

Logged-in sidebar: Home, Game Zones, Leaderboards, Achievements, Profile, Settings, plus the player chip. Challenge screens add a right-hand Quirk and rules panel. Welcome and the public web home do not use that sidebar.

| Folder | Title | Route | What the artboard contains |
| --- | --- | --- | --- |
| `desktop_welcome_sign_in` | Welcome and sign-in | `/` native-style entry on a wide window | Tagline, cross-device copy, handle or email, registered country, enter. |
| `responsive_web_desktop_browser` | Responsive web, desktop browser | `/` logged-out web | Top header: Play Now, Zones, Leaderboards, Scoring Rules, Sign In. Daily case, sync explanation, scoring summary, country browsing. |
| `desktop_player_guest_entry_sign_in_registration` | Guest, sign-in, registration | `/enter` | Guest column, sign-in and recovery, create account, error list. |
| `desktop_player_guest_session_progress_transfer` | Guest progress transfer | `/guest/transfer` | Eligible ledger and six labelled states. |
| `desktop_home_dashboard` | Home dashboard | `/home` | Greeting, daily case, zone row, common ledger, recent plays. |
| `desktop_game_zone_discovery` | Game zone discovery | `/zones` | Five zones in a desktop grid with ledger context. |
| `desktop_challenge_hints_feedback` | Challenge, hints, feedback | `/challenges/:id` | Brief, suspects, keyboard accuse hint, Quirk panel, hint ledger, reveal. |
| `desktop_completion_points` | Completion and points | `/challenges/:id` result | +85, share, replay, breakdown, ranks. |
| `desktop_leaderboard` | Leaderboard | `/leaderboards` | World and country segments, season and all-time, pinned self, scoring rules panel. |
| `desktop_player_profile_achievements` | Profile and achievements | `/profile` and `/achievements` | Identity, ledger, recent plays, trophy shelf. |
| `desktop_privacy_ai_helper_settings` | Privacy and AI helper | `/settings/privacy` and `/settings/ai` | Both setting groups on one page. |
| `desktop_player_notifications_quiet_hours` | Notifications and quiet hours | `/notifications` | Inbox, detail, empty/loading/error, quiet hours, promotional mail off. |
| `desktop_player_security_active_devices_sessions` | Security and sessions | `/security` | Current device, revoke, failure and expiry, password alerts. |
| `desktop_player_account_deletion_grace_period` | Account deletion | `/account/deletion` | Three-step deletion lifecycle. |
| `desktop_player_reporting_moderation_appeals` | Reporting and appeals | `/reports` | Report, status, appeal and attachment validation. |

## Admin desktop — 1280px

Persistent 240px deep-ink sidebar, `PROD` badge, signed-in name, role. Main region is a dense operational surface. Sample operators in the artboards (Vikram Mehta, Elena Rostova, Priya Sharma, Marcus Vance, Arjun Patel) are fixtures, not accounts to seed.

| Folder | Title | Route | What the artboard contains |
| --- | --- | --- | --- |
| `admin_login_optional_mfa_access_denied` | Login, MFA, access denied | `/login` | Credentials, optional TOTP, 403 for a Reviewer opening DLQ or audit recovery, 30-minute expiry, disabled account. |
| `admin_operational_overview_dashboard` | Operational overview | `/` | The 13-label sidebar, search, four KPIs, critical alerts, ledger and spend summary. |
| `admin_content_studio_review_workflow` | Content studio | `/content` | Scripted role switcher for Content Manager, Reviewer, and Super Admin. Draft edit, feedback versions, approve or reject with reason, production publish. |
| `admin_game_management_seasons` | Game management and seasons | `/games` | Zone table (three of five rows populated), 00:00 UTC reset, Season 12 active, Season 13 scheduled, read-only ledger search. |
| `admin_achievements_bulk_mastery_recalculation` | Achievements and mastery | `/achievements` | Filter form, preview count, running job, pause, cancel, CSV. Labelled for Super Admin and Operations Manager. |
| `admin_player_directory_detail_drawer` | Player directory | `/players` | Directory row and drawer. Registered and guest examples. Sensitive fields called out as hidden. |
| `admin_moderation_reports_cases` | Moderation | `/moderation` | Status filters, case list, evidence snapshot, action set. Content Manager and Reviewer are view-only. |
| `admin_appeals_queue_sla_review` | Appeals | `/appeals` | SLA column, conflict lock when the viewer issued the original action, attachments, escalate, uphold and overturn locked for that viewer. |
| `admin_operations_control_centre_queues` | Operations and queues | `/operations` | Critical, Standard, and Analytics queue health, job table, latest five executions. |
| `admin_failed_jobs_dlq_replacement_chain_recovery` | DLQ recovery | `/dlq` | Permanent, transient, and unknown rows, chain depth 3, Super Admin override form. |
| `admin_audit_trail_hash_chain_integrity` | Audit trail | `/audit` | Healthy chain, checkpoint every 10 records, hash columns, blocked-write policy. |
| `admin_leaderboards_marketing_analytics_system` | Leaderboards, comms, RBAC, system | `/platform` | Projection reconciliation, SMTP and consent, budget alerts, the four-role matrix, Dev / Staging / Production note for Super Admin. |

## Admin tablet — 834px

Top deep-ink bar with the product name, environment badge, and role. Content width is the 834px frame. Module artboards are task surfaces; the shell still has to offer the route list.

| Folder | Title | Route |
| --- | --- | --- |
| `tablet_admin_login_mfa_access_denied` | Login, MFA, access denied | `/login` |
| `tablet_admin_operational_overview` | Operational overview | `/` |
| `tablet_admin_content_studio_review` | Content studio, three role states | `/content` |
| `tablet_admin_game_management_seasons` | Zones, versions, active season | `/games` |
| `tablet_admin_achievements_mastery` | Tiers and bulk job | `/achievements` |
| `tablet_admin_player_directory` | Directory and compact detail | `/players` |
| `tablet_admin_moderation_cases` | Case list and enforcement | `/moderation` |
| `tablet_admin_appeals_queue_72h_sla` | SLA list and conflict lock | `/appeals` |
| `tablet_admin_operations_queues` | Queue health and job history | `/operations` |
| `tablet_admin_dlq_replacement_chain` | Chain and override | `/dlq` |
| `tablet_admin_audit_hash_chain_integrity` | Chain status and export | `/audit` |
| `tablet_admin_leaderboards_comms_system` | Ledger, comms, RBAC summary | `/platform` |

## Admin mobile — 390px

Header with a 44px menu button, title, role, and environment badge. The overview drawer is the navigation pattern. Lists are cards. Primary actions stick to the bottom of the task.

| Folder | Title | Route |
| --- | --- | --- |
| `mobile_admin_login_mfa_access_denied` | Login, MFA, access denied | `/login` |
| `mobile_admin_operational_overview` | Overview and drawer | `/` |
| `mobile_admin_content_studio_review` | Role-scoped studio | `/content` |
| `mobile_admin_game_management_seasons` | Seasons and zone versions | `/games` |
| `mobile_admin_achievements_mastery` | Mastery job, including a failed batch | `/achievements` |
| `mobile_admin_player_directory` | Full-screen player detail | `/players` |
| `mobile_admin_moderation_cases` | Case detail and actions | `/moderation` |
| `mobile_admin_appeals_queue_72h_sla` | Single appeal with locked decisions | `/appeals` |
| `mobile_admin_operations_queues` | Queue cards and failed job | `/operations` |
| `mobile_admin_dlq_replacement_chain` | Exhausted chain and override | `/dlq` |
| `mobile_admin_audit_hash_chain_integrity` | Healthy and blocked states, export | `/audit` |
| `mobile_admin_leaderboards_comms_system` | RBAC summary and ledger note | `/platform` |

## States already drawn inside a single file

Implement each of these as a real state, not a second page that only the prototype script can reach.

| File | States |
| --- | --- |
| `player_guest_entry_sign_in_registration` | `entry`, `register`, `verify`, `errors` |
| `player_guest_session_progress_transfer` | `confirm`, `pipeline`, `errors` |
| `player_notifications_quiet_hours` | `inbox`, `states`, `prefs` |
| `player_security_active_devices_sessions` | `devices`, `revoke`, `alerts` |
| `player_account_deletion_data_removal` | `request`, `pending`, `final` |
| `player_report_submit_appeal` | `report`, `status`, `appeal` |
| `admin_content_studio_review_workflow` | `cm`, `rev`, `sa` |
| `tablet_admin_content_studio_review` | `cm`, `rev`, `sa` |
| `mobile_admin_content_studio_review` | `cm`, `rev`, `sa` |

Desktop and tablet versions of the player account journeys show those same states stacked on one artboard instead of behind a tab script.

## Assets and behaviour in the HTML

- Fonts: Bricolage Grotesque (700, 800), Plus Jakarta Sans (500, 700, 800), JetBrains Mono (500), Material Symbols Outlined. Linked from Google Fonts in every file.
- Tailwind is loaded from the CDN with one repeated theme. Do not import that CDN into the apps.
- External Quirk and zone images use `https://lh3.googleusercontent.com/aida/...`. Nineteen files also embed a `data:image` payload, which is why those files are about 1.1–1.4 MB. Affected files include the home dashboards, zone discovery, challenge and hint screens, solution reveal, idea lab, puzzle zone, what-if zone, guest flows, and the desktop web home.
- Images appear on player surfaces. Admin artboards are typographic and do not depend on those renders.
- Interactive behaviour beyond links is the tab and role switchers listed above, plus the mobile admin menu button that toggles `#nav-drawer`.

## Coverage gaps to respect

These are missing files, not permission to invent a different layout.

- No tablet or desktop file for an individual zone catalogue. Mobile has all five. Wider layouts show the five zones on the discovery screen.
- No separate tablet or desktop file for incorrect-answer feedback or solution reveal. Mobile has both. Desktop folds feedback into `desktop_challenge_hints_feedback` and has a separate completion screen. Reveal copy still has to appear in the wide challenge layout.
- No tablet welcome, and no tablet responsive-web shell.
- No separate tablet achievements shelf.
- The game-management table header says five zones and the body draws three. Puzzle and What If mastery numbers are absent.
- Admin sidebar contents differ by artboard. Use the route table, not a literal copy of whichever sidebar happened to be in that file.
- Catalogue counts differ between player discovery (for example Mystery "12 cases") and admin mobile (for example Mystery "42 active"). Those are different scopes in the mock. The API distinguishes published player-facing cases from the admin catalogue.

## Design-system path crosswalk

The markdown inventory and the export folders describe the same journeys. Use the folder when opening a file.

| Design-system path | Folder on disk |
| --- | --- |
| `screens/welcome/WelcomeOnboarding.html` | `welcome_onboarding` |
| `screens/desktop-welcome/DesktopWelcomeAuth.html` | `desktop_welcome_sign_in` |
| `screens/home/HomeDashboard.html` | `home_dashboard` |
| `screens/tablet-home/TabletHomeDashboard.html` | `tablet_home_dashboard` |
| `screens/desktop-home/DesktopHomeDashboard.html` | `desktop_home_dashboard` |
| `screens/discover/GameZoneDiscovery.html` | `game_zone_discovery` |
| `screens/tablet-discover/TabletGameZones.html` | `tablet_game_zone_discovery` |
| `screens/desktop-discover/DesktopGameZones.html` | `desktop_game_zone_discovery` |
| `screens/leaderboard-desktop/DesktopLeaderboard.html` | `desktop_leaderboard` |
| `screens/tablet-leaderboard/TabletLeaderboards.html` | `tablet_world_country_leaderboards` |
| `screens/web-app/WebBrowserDesktop.html` | `responsive_web_desktop_browser` |
| `screens/web-app-mobile/WebBrowserMobile.html` | `responsive_web_mobile_browser` |
| `screens/admin-auth/AdminLoginMFA.html` | `admin_login_optional_mfa_access_denied` |
| `screens/admin-dashboard/AdminOverviewDashboard.html` | `admin_operational_overview_dashboard` |
| `components/*.html` | `component_*` folders |

The same pattern applies to the remaining `screens/...` names: the export flattened them to snake-case directories with `code.html` inside.
