# Preview and regression matrix

Canonical scenarios come from `design-system/scenarios.json`: default, selected, disabled, loading, empty, error, offline, queued, stale, destructive, and long localized copy.

| Fixture | Web `/dev/visual-system` | SwiftUI preview | Compose preview |
|---|---:|---:|---:|
| Base route numbering with progress, queued, long copy, disabled | yes | pending | pending |
| Player next/required base, hidden destination, route completed | yes | pending | pending |
| Core controls and feedback | yes | pending | pending |
| Semantic status and sync | yes | pending | pending |
| Base/challenge save status: local, saving, saved, failed/retry, conflict choices, storage unavailable | yes (also Storybook) | n/a | n/a |
| Accepted-answer chips: literals, variables, unknown keys, suggestions and editing | yes | n/a | n/a |
| Readiness: loading, retry, blockers, Go live, launching and refused launch | yes | n/a | n/a |
| Continue organizing: setup/live/ended and long game name | yes | n/a | n/a |
| Player field banners and submission states | pending | yes | yes |
| Player QR scanner chrome | partial | n/a | n/a |
| Public homepage: playable board by day and night, three steps, what to pack, organizer workspace, pricing, closing call to action; phone menu, three languages, both themes, reduced motion, images blocked, 320–1600 px | no (Playwright `web/e2e/homepage.spec.ts`, Vitest `LandingPage.test.tsx`) | n/a | n/a |
| Native welcome home (join / sign in) and the player map prompt after joining | pending | n/a | n/a |
| Brand mark alone (16–96 px), mark with wordmark, reversed on the brand tile and on an inverse surface, both themes; favicon at 16/32 px | yes (also Storybook `Brand/BrandMark`) | n/a (launcher assets only) | n/a (launcher assets only) |
| Player location check-in panel: locating, denied, far, near, arrived, claim gating | pending | n/a | n/a |
| Player arrival notice: named base, hidden base found, queued offline | pending | n/a | n/a |
| Player map check-in radius rings and method-aware scan control | pending | n/a | n/a |
| Player map chrome and detail states | pending | yes | yes |
| Player documents: list, empty, error, cached offline, file vs document rows, inline document | pending | n/a | n/a |
| Player account: signed-in join, create / sign in before joining, save this game to the account, linked with resend / unlink / sign out / delete, conflict switch dialog, switch blocked, my games list, unverified map notice | pending | n/a | n/a |
| Login service: opening, failed, offline, waiting for the browser, invitation, signed out, connect an older account, back in the app | no (Vitest `features/auth/sso.test.tsx`) | n/a | n/a |
| Operator stats, review cards, and rescue actions | partial | yes | yes |
| Operator setup readiness, resources, and launch | partial | yes | yes |
| Operator game library and workspace switching | partial | yes | yes |
| Operator teams and resource management rows | partial | yes | yes |
| Operator assignments and variable completeness | partial | yes | yes |
| Operator editor context and readiness | partial | yes | yes |
| Results, billing, and admin summaries | partial | n/a | n/a |
| Public broadcast panels and responsive viewer | partial | n/a | n/a |
| Notifications and organization summary | partial | yes | yes |
| Map markers and selection | yes | partial | partial |
| Inspector / sheet shell | yes | pending | pending |
| Light and dark | yes | yes | yes |
| Reduced motion | browser setting | pending | pending |
| Dynamic type / font scale | responsive long copy | scenario matrix | scenario matrix |
| Player live loop | pending | partial | partial |
| Operator command/review/rescue | partial | partial | partial |
| Scored quiz: setup marks vs game points, detach confirmation, counted and duplicate receipts, long German team name, stale/empty/error, reasoned override and swap confirmations | yes (`QuizOperatorFixtures`, no network writes) | n/a | n/a |
| Operator map-centered setup builder | partial | partial | partial |
| Operator game library | partial | partial | partial |
| Operator teams, bases, challenges, and stages | partial | partial | partial |
| Operator assignments and team variables | partial | partial | partial |
| Operator base, challenge, and stage editors | partial | partial | partial |
| Results and public broadcast viewer | partial | n/a | n/a |
| Notifications, organization, billing, and administration | partial | partial | partial |
| Check-in method badges and claim states | yes | pending | n/a |
| Printable QR codes and codes sheet | yes | n/a | n/a |
| Operator check-in radius ring on the location picker | partial | n/a | n/a |
| Operator readiness rows per check-in method | partial | pending | pending |
| Guided tutorial coach bubble, spotlight and collapsed pill | yes | n/a | n/a |
| Operator guided tutorials: welcome card, per-step coach marks, first-game method branches, fixed-route, exploration, practice-game badge and keep/delete closing card | partial | n/a | n/a |
| Operator assignment grid: bases × (all teams + each team) with per-cell challenge pickers, all-teams/per-team conversion, refused-write reason inline; challenge and base assignment sections in both modes | partial | n/a | n/a |
| Operator tutorials, advanced: unlock chain (reveals editor), a different path (grid), a variable outcome (team variables in completion text); progress bar instead of a step counter | partial | n/a | n/a |
| Operator drawer quick filters: stage chips (Bases, only with stages) and tag chips (Bases and Challenges), combined with search, clear control, no-match copy | yes | n/a | n/a |
| Operator assignment grid on phones: base list with per-base sheet; ChallengePicker (searchable, rich rows) in every assignment cell on both layouts | yes | n/a | n/a |
| Choice questions: organizer options (valid, refused), player single/multiple picker, sending, closed after a wrong answer, operator review, answer-type badges | yes | n/a | n/a |
| Game content language: named, uncommon code, not specified, discovery card | yes | n/a | n/a |
| Content sections: Build shortcuts and phone section chooser | yes | n/a | n/a |
| Listing reports: report form (online, offline), admin review grouped by game | yes | n/a | n/a |
| Stage routes: route editor with an exploratory and an ordered stage, setup and read-only | yes | n/a | n/a |
| Operator document viewer: read, edit, empty, offline, file | yes | n/a | n/a |

Required screenshot widths for migrated web journeys: 390, 768, 1280, and 1600 pixels. A row moves to `yes` only when its canonical states render without backend data and the relevant accessibility labels are present. Check-in method rows are marked `n/a` for the legacy Swift and Compose apps: those apps keep working for NFC bases only and receive no QR or location UI. Guided tutorials are marked `n/a` for the legacy apps too: the operator tutorial engine ships once in `web/` for the browser and the Tauri shell.

Unified experience iteration (2026-09-10): `/dashboard` is the real account home,
with Home/Play/Organize; `/profile` extends the existing profile. Old preview and
alternate entry paths redirect. Local development uses an isolated seeded backend
for account, participation, documents, game editing and XP/history. Discovery
uses authenticated published listings with search, featured, nearby and joining. Existing Game Settings handles explicit publication; a real-API smoke covers draft/publish/join/unpublish.
No prototype labels appear in-product.

The Playwright matrix covers 360/390/768/1280 px, EN/PT/DE, both themes and reduced
motion. Mobile smoke checks include player tour/back/settings, documents/history,
operator entry, direct map placement and existing base editor. Focused tests cover
legend fade/recall, empty-challenge linking retry, readiness, settings and editor
rules. Physical device, expired-session and full offline/recovery journeys still
need verification. See [repository context](../product/repository-context.md) and the
[release checklist](../store-submission/release-checklist.md) for current scope and gates.
