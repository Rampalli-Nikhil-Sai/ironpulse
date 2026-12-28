# IronPulse design system

A timeless athletic interface: neutrals carry the chrome, one energy
accent is rationed, typography does the shouting, and motion only
confirms or orients. This document records the research behind the
2026 redesign, what was adopted or rejected and why, and the tokens
that implement it in `css/styles.css`.

Original design throughout: principles were borrowed, never brand
assets, logos, or trade dress (no swoosh, stripes, or cat motifs).

## Research: how the great athletic brands do it

### Nike — monochrome discipline, one voltage
Nike's digital surfaces are black (`#111111`) on white with a single
high-voltage accent (Volt) "held in reserve for moments of energy".
Display type is condensed, bold, uppercase, tightly tracked; body text
is a clean grotesque. Buttons are pills. Sections invert black/white
for editorial rhythm. Nike Run Club goes dark-first: true-black canvas,
volt progress rings, giant condensed stats, tabular numbers.
**Lesson:** a view should work in monochrome; accent is the exception
that creates emphasis. Condensed shouts, grotesque reads.

### adidas — achromatic restraint, one typeface
adidas chrome is essentially black, white, and greys, with colour
reserved for functional messaging. One proprietary grotesque carries
every tier; hierarchy comes from weight, size, and uppercase tracking.
Almost-square corners, black primary buttons, no shadows or gradients.
**Lesson:** restraint is what makes a system last decades; hierarchy
does not need decoration.

### PUMA — near-black, DIN capitals, photography as colour
PUMA's storefront is near-black (`#191919`) and white with a cool-grey
ladder; chromatic moments come from campaign imagery, not CSS fills.
FF DIN capitals with slight tracking, 2px corners, kinetic quick-cut
motion. Brand red appears generously on campaign banners, scarcely on
individual elements.
**Lesson:** if everything is coloured, nothing is. Spend colour on
moments, not chrome.

### ASICS — navy ink, scarce red
ASICS inverts the template: inky navy (`#0a1f4f`) is the primary ink
instead of black, white canvas, hairline dividers, and a single red
held in scarce reserve. Grotesque-only type, negative tracking on
display, positive tracking on uppercase labels, small-step radius plus
pill CTA.
**Lesson:** navy can be a brand's black — trust and endurance without
coldness. This is closest to IronPulse's existing equity.

### On — Swiss precision, pill actions
On pairs bold grotesque headlines and monospaced uppercase utility
labels with a strict black-and-white palette, pill-shaped actions,
square media, and flat surfaces separated by whitespace. Colour
changes settle in ~200ms, content fades ~300ms.
**Lesson:** whitespace and type scale are the luxury; motion is quick
and decisive.

### Strava — one orange, warm paper, tabular data
Strava is an athlete's logbook: warm off-white surfaces, near-black
text, and a single vivid orange for primary actions, active states,
and the route line. Flat cards with hairline dividers, big bold
tabular numerals with quiet unit labels, small corner radius.
**Lesson:** for a training log, data is the content; one warm accent
plus disciplined numbers beats a rainbow dashboard.

## Colour psychology for athletes

- **Orange** — energy, enthusiasm, sustained effort; the endurance
  motivator. It sits between red's aggression and yellow's cheer, so
  it motivates without spiking anxiety. Ideal for the moments that ask
  for effort: today's session, XP, pace, streaks.
- **Deep navy blue** — trust, stability, calm focus, long-term
  commitment. The coaching/longevity colour; it lowers perceived
  exertion and suits a tendon-first, injury-free programme that must
  feel safe to follow for months.
- **Black / near-black + white** — strength, premium quality,
  seriousness. The timeless base every brand above converges on.
- **Green** — health, balance, recovery, sustainable progress. Used
  semantically (done, healthy range, coach tip), never decoratively.
- **Gold** — achievement. Reserved for rewards and XP so it keeps its
  meaning.
- **Volt yellow-green** — pure performance electricity (Nike). Rejected
  as a brand colour: it is strongly associated with one competitor and
  fails text contrast on light surfaces. Its *role* (one rationed
  voltage) is played by pulse orange instead.

Caveat honoured throughout: colour-psychology claims are associations,
not physics. Contrast, hierarchy, and consistency do the real work;
hue sets the emotional temperature.

## Principles adopted / rejected

Adopted:
- Neutral canvas + ink, one rationed accent (all six brands).
- Navy as the brand's black (ASICS), keeping IronPulse's existing
  navy/orange equity and matching the Muse avatar kit.
- Bold uppercase display type with tight tracking; quiet grotesque
  body (Nike, PUMA, On).
- Tabular numbers for every stat (Nike Run Club, Strava).
- Pill primary buttons with ink fill; colour spent on state, not
  chrome (Nike, On). Orange-on-white text fails AA, so orange fills
  are graphic/large only and `--pulse-deep` is the text-safe accent.
- Flat cards, hairline borders, one soft shadow (adidas, Strava, On).
- Pale blue-grey canvas in light mode; deep ink-navy ambience with a
  soft blue glow in dark mode and the header/rings zone
  (Noise-inspired theme, 2026-12-20; original adaptation, no copied
  assets or trade dress).
- Dark mode via `prefers-color-scheme` tokens (Strava, Nike Run Club):
  the same system inverted, header and splash stay navy in both.
- Motion 150–320ms, ease-out entrances, transform/opacity only,
  stagger for lists, full reduced-motion support.

Rejected:
- Volt/neon palettes, gradients-as-decoration, glassmorphism, 3D,
  parallax — trend markers that date a UI within a few years.
- Pure-black canvas everywhere — dramatic, but IronPulse is a daily
  coaching tool read in daylight; light-first with a true dark mode
  serves more athletes.
- External (CDN) fonts — offline PWA reliability beats a custom face
  fetched at runtime. Inter is therefore self-hosted (see Typography).
- Sharp 2–3px corners (PUMA/adidas retail) — IronPulse is a friendly
  companion, not a storefront; 16–20px card radius with pill actions
  keeps warmth without softness.

## Palette and contrast (WCAG 2.1, computed)

| Token | Light | Role | Key contrast |
|---|---|---|---|
| `--ink-navy` | `#071c3d` | Hero, splash, deepest ink | White on it: 16.90:1 |
| `--navy` | `#123f7b` | Headings, links, primary button | White on it: 10.38:1 |
| `--pulse` | `#c1273f` | Cranberry-red accent, graphic/large only | On white: 5.79:1 (never body text) |
| `--pulse-deep` | `#8f0f2e` | Accent as text on light | On white: 9.23:1; on `--pulse-soft`: 7.83:1; on `--paper`: 8.41:1 |
| `--paper` | `#eef5ff` | Canvas (very pale blue) | `--ink` on it: 14.81:1 |
| `--card` | `#ffffff` | Card surface | `--ink` on it: 16.25:1 |
| `--ink` | `#0a1f44` | Body text (deep navy) | See above |
| `--ink-soft` | `#38517a` | Secondary text | On white: 8.00:1; on paper: 7.29:1 |
| `--violet-deep` | `#123f7b` | Progress / test text (blue in light) | On `--violet-soft` `#dbeafe`: 8.51:1 |
| `--info` | `#1456a0` | Blue info / active nav | On white: 7.32:1; on `--info-soft`: 6.00:1 |
| `--success` | `#1456a0` | Done / healthy / recovery (blue in light) | On white: 7.32:1; on soft `#dbeafe`: 6.00:1 |
| `--gold-deep` | `#123f7b` | Rewards text (blue in light) | On `--gold-soft` `#dbeafe`: 8.51:1 |
| `--danger` | `#a31621` | Errors, delete | On `--danger-soft` `#fde7ec`: 6.61:1 |

Dark scheme (`prefers-color-scheme: dark`): deep ink-navy canvas
`#060d1d`, charcoal-navy card `#101a2e`, ink `#eef3fb` (15.59:1 on
card), secondary `#a9b8d0` (8.65:1), accent text `#ffb08a`,
violet text `#c9b3ff` on `#241a44` (8.71:1), info `#7fb0ff` on
`#12294f` (6.56:1), success `#4cc79a` (8.22:1 on card), primary
button inverts to white with ink-navy text (16.62:1). Header carries the
navy gradient + blue glow in both schemes (light splash is
white/pale-blue with red pulse). Light scheme is permanently
white/blue/red (2026-12-22, promoted from the Christmas light
palette the athlete liked): blue readiness/progress/info, red
effort/accent, no pine/gold/orange/violet in light tokens. Dark
classic keeps green readiness/good, pulse orange effort, violet
progress/test, blue info.

Noise-inspired theme (2026-12-20, after studying NoiseFit
screenshots): light canvas moved from warm stone to pale blue-grey,
then (2026-12-22) to the permanent white/blue/red scheme above
(`#eef5ff` canvas, white cards, navy text); dark canvas deepened to
`#060d1d` with charcoal-navy cards; a soft blue glow (`--glow`)
washes the header/rings zone and page top; ring centres sit on a
disc (`--ring-disc`). Ambience is rationed to those zones — cards
stay flat. All ratios above recomputed after the change.

Rule: every text/background pair in the system meets WCAG AA
(≥4.5:1 body, ≥3:1 large). `--pulse` at full strength is for fills,
rings, borders, and large display only.

## Typography

Inter first, system stack fallback:
`"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
"Helvetica Neue", Arial, sans-serif`.

Inter (latin subset, weights 400/500/600/700, ~24 KB per weight) is
self-hosted in `css/fonts.css` as base64 woff2 `@font-face` data
URIs with `font-display: swap`, precached by the service worker so
it works fully offline. Data URIs rather than binary `.woff2` files
because the GitHub snapshot push path carries UTF-8 text only.
Licensed under the SIL Open Font License 1.1; full text in
`fonts/OFL.txt`.

Spacing/typography foundation pass (2026-12-20, lesson from studying
the NoiseFit app): whitespace does the decluttering and hierarchy is
contrast — large tabular numerals against small muted labels, modest
headings. Tokens live in `:root` (`--space-section`, `--space-card-gap`,
`--card-pad`, `--page-pad`, `--text-*`); colours are unchanged.

| Role | Size | Weight | Tracking | Case |
|---|---|---|---|---|
| View title | 1.25rem (20px) | 900 | -0.015em | Uppercase |
| Athlete name (slim header) | 12px auto-fit (shrinks within left column) | 800 | 0.01em | As entered, complete on one line, never truncates |
| Session title | clamp 1.25–1.5rem | 900 | -0.015em | Uppercase |
| Card heading | 1.0625rem (17px) | 850 | 0.07em | Uppercase |
| Section / field label | 0.75rem (12px) | 800–850 | 0.06–0.16em | Uppercase, muted |
| Body | 0.875rem (14px) / 1.6 | 400 | normal | Sentence |
| Secondary / caption | 0.75–0.8125rem | 400 | normal | Sentence |
| Stat number | 1.75rem | 900 | -0.02em | Tabular |
| Chip / nav label | 0.6875–0.75rem | 750–800 | 0.03–0.04em | Uppercase |
| Inputs | 16px minimum | 400 | normal | — (prevents iOS focus zoom) |

## Slim header

Every tab shares one compact navy header bar (~62px plus safe area):
small avatar with pencil badge and the athlete's complete name
stacked at the left, "Level N" with "<current> XP / <next threshold>
XP to Level N+1" beneath it (no level titles anywhere in the UI),
streak flame at the right, and the XP progress bar as the header's
4px bottom edge. No logo, brand eyebrow, date, or streak tile —
identity is persistent but small, and Today's rings are the visual
hero. The Level/XP segment always stays at exact screen centre:
the header grid uses equal `1fr` left/right columns around the
centre column, so name or streak width can never push it off
centre. The XP details under "Level N" are always written in one
line only: the centre segment is capped (`min(12rem, 50vw)`) and
the XP line auto-shrinks (font size, then letter spacing) by
measured fit until the whole line fits inside it — never wrapping,
never widening the segment, never pushing the name or the centre. The name auto-fits automatically for any length by
measured shrink-to-fit from 12px inside the left column only, so
even a 40-character name shows completely on one line, never
ellipsised and never expanding across the header.
The sync whisper stays under the Today title.

## Shape, spacing, elevation

- Radius: cards 20px, panels 16px, inputs 12px, actions/chips pill.
- Spacing: 4px base; page side padding 20px (16px under 380px so a
  320px phone keeps usable card width); card padding 20px (18px under
  380px); stacked-card gap 18px; section rhythm 32px before a section
  heading, 14px after; content column max 760px. Density is
  deliberately low: list rows 14px vertical padding, goal/stat tiles
  18px, welcome/onboarding cards 22px on a 36px top inset.
- Elevation: one soft shadow token, one lift token for hover/primary
  actions. Borders do most of the separation work.
- Touch targets ≥44px; bottom nav respects safe-area insets; focus
  is a visible 3px accent ring (`:focus-visible`).

## Motion tokens

| Token | Value | Use |
|---|---|---|
| `--motion-fast` | 150ms | Press, hover, colour/state change |
| `--motion-base` | 240ms | Toast, badge lift, tab feedback |
| `--motion-slow` | 320ms | View entrance (staggered 40ms steps) |
| Progress fills | 600ms | XP / quest / distance bars (earned, not UI chrome) |
| `--ease-out` | `cubic-bezier(0.2, 0, 0, 1)` | Entrances, settles |
| `--ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | Exits |

Rules: transform/opacity only; entrances ease-out, exits ease-in;
stagger top-to-bottom; nothing interactive over ~500ms;
`prefers-reduced-motion` collapses all animation/transition to
near-zero and freezes avatar/splash motion. The splash and animated
avatars keep their character motion, which is brand expression, not
UI chrome — and both respect reduced motion.

## Welcome gate

First-time visitors land on a full-screen welcome after the splash:
navy brand field (same gradient family as splash/header in both
schemes), pulse motif, uppercase display headline, three value
points, and a scheme-token form card (Google, then a Sign in /
Create account segmented toggle, email + password, forgot password).
No guest/skip action. Create account is the default tab for
first-time visitors; after an explicit sign-out the gate defaults
to Sign in. Sequencing is structural (splash → welcome → profile →
Today, shell hidden from initial markup, versioned assets) so
neither Today nor the gate flashes and a stale cache cannot reveal
Today under the gate; grandfathered local-data athletes and
signed-in athletes go straight inside. Focus moves only on a real
sign-in transition — a plain refresh never paints an outline around
the Today heading (headings are non-interactive context targets;
keyboard `:focus-visible` rings on controls remain). Errors are
announced via `role="alert"` and sign-in service errors render
inside the welcome screen with retry, never on Today.

## Profile onboarding & editing

Sequence for a new athlete is splash → welcome → build your athlete
profile → Today. Onboarding is a full-screen navy step in the welcome
family (brand, uppercase headline, why-it-matters copy, scheme-token
form card, subtle skip) shown only while the profile is essentially
empty and no skip is recorded on the device; a profile arriving via
cloud sync dismisses it automatically, and existing athletes never
see it. Sequencing is structural (`html.profile-pending`, decided
synchronously pre-paint like the welcome gate) so Today never flashes.
Afterwards the profile leaves Today entirely: a small pulse-orange
pencil badge overlaps the header avatar (44px hit area, visible on
every view because the slim header is persistent) and opens the same shared
form in a bottom sheet (centred panel on larger screens, `role=
"dialog"`, Esc/backdrop close, focus returns to the pencil).

## Rewards level ladder

One theme across the whole app (decision 2026-12-20): no screen
gets its own visual language. The Rewards level ladder is a classic
IronPulse card on the shared tokens — card surface in both colour
schemes, ink-navy headings, hairline-separated rows, tabular
numbers, pulse-orange current level and XP bar, standard radius,
shadow, and motion tokens. A short-lived anime-inspired "system
window" variant was retired the same day in favour of the classic
setup: restraint lasts, trends date.

The reveal mechanic stays. Levels reveal in blocks of five: the
athlete's current block is fully visible (✓ ACHIEVED / CURRENT —
status alone, no XP figure — / NEXT / AHEAD with XP thresholds); the next block renders as blurred
placeholder rows behind a centred lock note, "🔒 Level not enough —
Finish Level N to unlock" (N = last visible level); blocks beyond
that are not rendered at all. Locked titles and thresholds never
enter the DOM, so they cannot be read, selected, or announced —
screen readers get one line ("Levels 6 to 10 locked. Finish Level 5
to unlock."). Finishing a block (e.g. reaching Level 6) reveals it
with a subtle fade (disabled under reduced motion) and blurs the
following block. Rows show Level N only — no level titles. Hidden
prestige (Level 17+) is unchanged: invisible until earned.

## Logging surfaces

Log order is session fields → Quick Entry → exercises. The
Exercises card is collapsed by default: header with summary
("No exercises yet" / "N exercises · M sets"), a 44px chevron
toggle (`aria-expanded`, rotates when open), and Add exercise;
felt/soreness/Save sit below the collapse so saving never requires
expanding. Quick Entry
and custom-exercise name fields share autocomplete suggestion chips
(classic tokens, 44px targets, overlay/in-flow so nothing jumps or
overlaps); a partial exercise name shows suggestions, not a parse
warning. Sets are compact chips with one inline editor open at a
time; blank sets open expanded. The Sets stepper is compact
(`− [n] +`, 64px input, hint flows after/below — global full-width
input rules must not stretch it). Date inputs are constrained
inside their cards on iOS/Android (`min-width: 0`, shrinkable grid
tracks, 16px inputs).

## Declutter: progressive disclosure

Text is folded, not removed. Session meta is chips (Session N ·
Cycle C, category, effort, minutes, XP); "Why this session?" is a
disclosure (`aria-expanded`, open state preserved across re-renders);
adaptation/benchmark notes show a one-line summary with expandable
detail; the coach tip is one line. Stats detail cards (Benchmarks,
Personal records, Training mix) collapse behind headline summaries;
Rewards folds the breakdown into "How XP works · N XP gained".
Copy is halved throughout — Quick Entry shows two example lines,
with full format help behind a `?` button — 30px visible circle
beside its heading, 44px hit area (same pattern reopens
"How IronPulse works" beside "Today's session" on Today, with the
rings pulled up tight under the title/whisper). New athletes with no logs see a
guided 6-step spotlight quick tour on landing Today after profile onboarding, switching tab per step (profile → Today → Week → Log → Stats → Rewards, bottom menu/tabs kept on screen and undimmed throughout with the tooltip above it, copy kept generic with no exercise detail, returning to Today at the end; Next/Back/Skip, progress dots, Esc; replayable from the `?` help; existing athletes never auto-see it; completion/skip stored device-local
stores device-local `ironpulse.firstRunSeen`, never synced; athletes
with workouts on record never see it). Safety copy (stop-if-it-hurts,
medical disclaimer) stays visible and unshortened in substance.

## Sources

Brand design analyses (third-party measurements of public surfaces):
- Nike: https://oh-my-design.kr/design-systems/nike
- Nike Run Club: https://www.aiwebstyle.com/styles/nike-run-club.html
- adidas: https://www.shadcn.io/design/adidas
- adidas palette: https://www.colorpalettegenerator.ai/brands/adidas
- PUMA: https://www.shadcn.io/design/puma
- PUMA measured tokens: https://getappdesign.md/designs/puma
- ASICS: https://www.shadcn.io/design/asics
- On: https://www.designmdpro.app/websites/on-running
- Strava: https://github.com/meliwat/awesome-ios-design-md/blob/HEAD/design-md/fitness/strava/DESIGN.md
- Strava web: https://stylr.dev/styles/strava

Colour psychology and motion:
- https://designdeluxe.in/fitness-brand-color-psychology/
- https://kawasaki-sports.com/guides/team-color-theory-sports-branding/
- https://coloracci.ai/blog/sports-fitness-color-psychology-gym-motivation-energy-design
- https://github.com/eneryleen/ai-web-design-codex/blob/HEAD/07-aesthetics-and-trends/micro-interactions-and-motion.md
- https://github.com/cgallic/design-os/blob/HEAD/design_os/canon/motion-design.md


## Today dashboard (Phase 1, 2026-12-20)

NoiseFit lesson adapted in the classic theme: three SVG rings
(Readiness green, Effort pulse orange, Progress navy) with large
tabular numerals, small labels, and a verdict word; tapping a ring
explains its formula. Above the rings sits ONE clearable
morning-only **Today briefing** (merged morning summary + insight:
one sentence, yesterday line, expandable Why, 44px ×) — no
readiness/streak chips and no exercises/duration, because rings/
header and the session card own those. There is no athlete strip
(streak/level in header, week km/BMI in Stats). Clearing writes
both legacy dismissal keys; either earlier clear is honoured.
Order is Briefing → Rings → Today's session. Sync status is a
whisper under the Today title — "Synced · just now" fades after a
few seconds; offline, error, and verify-email states persist and
tap through to the compact account card. Daily
reminder settings live in the profile sheet (toggle, time picker,
snooze/turn-off, status line) with the no-push-server limit stated
in plain words beside the control — clarity over a promise the
browser cannot keep. Ring formulas: Readiness base 82 adjusted by felt, soreness,
gap, benchmark trend, and imported health data (sleep/resting-HR/HRV
vs 28-day baseline, bounded −12…+6, itemised in the explanation;
new athletes 75, "Fresh start", plus the same bounded health term); Effort =
60% of 4 weekly sessions + 40% of weekly-km target (profile, else
10 km); Progress = XP percent through the current level.


## Phase 2 tiles + consistency calendar (Stats, 2026-12-23)

NoiseFit Phase 2 landed on Stats, not Today, so Today keeps one
filled main action ("Log this session") and its briefing/rings
stay uncluttered. Two compact cards under the stat totals: "This
week" (readiness contributors — sleep/soreness/last effort/recovery
with a tone dot, then weekly goals sessions/distance/tendon with
slim progress bars and `role="progressbar"`) and "Consistency"
(last 12 Monday-start weeks, Mon–Sun rows: filled dot = suggested
session, ring = extra, filled+ring = both, pale = rest, dashed =
upcoming, today outlined; legend plus a "Week by week (text)"
disclosure listing each week's session/extra/rest days, and the
grid itself is `role="img"` with a totals label). Small uppercase
labels, large tabular numerals, whitespace over borders; every
colour comes from theme tokens, so permanent light, classic dark,
and Christmas pine all follow with no scheme-specific rules. The
optional Watch-form link inside an opened Today guide follows the
same restraint: a quiet 44px text link labelled optional, never a
filled button.

## Permanent light scheme + Christmas season (Dec 20–Jan 1)

Light scheme is white/blue/red **year-round** (2026-12-22: the
Christmas light palette was liked and made permanent). Very pale
blue canvas (`#eef5ff`), white cards with blue borders/shadows,
navy text (`#0a1f44`), blue buttons/nav/rings
(`#123f7b`/`#1d5fae`/`#1456a0`), cranberry-red accent (`#c1273f`,
text `#8f0f2e`), white/pale-blue splash with red pulse — no pine,
gold, orange or violet in light tokens or components (asserted in
tests), AA text pairs. It applies on Jan 2 and in July exactly as
on Dec 25; there is no seasonal light variant to revert.

Christmas (Dec 20–Jan 1 local, `isChristmasSeason` in
`js/logic.js`, mirrored inline in `index.html`) is now a seasonal
layer only: the wreath-pulse logo (`icons/icon-christmas.svg` —
pine wreath, berries, gold star/baubles, cranberry pulse line,
Santa hat, snow dots) in splash/welcome/favicon (never
the slim header, where the athlete name gets the width; and
never the manifest, which is static with no date logic, so it
stays classic icon + navy `#060d1d` year-round and new installs
never pick up the wreath after the season), a gentle snow
sparkle (fixed, pointer-transparent, below nav/dialogs, opacity
breathing only, stilled under reduced motion; pale-blue/white in
light), "Merry Christmas" splash greeting, and — dark scheme only
— deep pine (`#0a2a1c`/`#14532d`), cranberry (`#e63950`, text
`#ffb3ab`) and warm gold (`#f2c14e`) tokens/components. Pine
Christmas rules are scoped to `prefers-color-scheme: dark` so they
can never override the permanent light scheme. Dark outside the
season is the classic ink-navy theme. Layout, copy, tour and tab
order never change; on Jan 2 snow/logo retire and Christmas dark
returns to classic dark, while light stays white/blue/red.

Date × scheme matrix (theme-color matches): light any date =
white/blue/red (`#eef5ff`); dark Dec 20–Jan 1 = Christmas pine
(`#071a12`); dark otherwise = classic navy (`#060d1d`).

## 14 UI design principles — checklist & audit (2026-12-22, v63)

Every feature is checked against these before shipping. Status from
the v63 audit of all tabs/flows (fixes landed in the same release;
`tests/design-principles.test.js` guards the wiring):

1. **Clarity** — action-named buttons ("Save workout & earn XP",
   "Add to workout"), visible labels on every field (never
   placeholder-only), specific errors with the fix. Fixed: delete/
   remove buttons now name their target for screen readers;
   Quick Entry and weigh-in hints wired via `aria-describedby`.
2. **Consistency** — one component set (pill buttons, chips, cards,
   disclosure chevrons), one theme per scheme (permanent light
   white/blue/red, classic dark, Christmas dark pine in season),
   same patterns every tab. Pass.
3. **Visual hierarchy** — rings + Today's session lead Today;
   primary CTA is the only filled button per card; small muted
   labels, large tabular numerals. Pass.
4. **Feedback** — toasts for save/delete/import/sync, sync whisper,
   listening state on Voice, pressed/active states. Fixed: disabled
   buttons no longer show a "wait" cursor (that is `aria-busy` only).
5. **Accessibility** — AA contrast both schemes, 44px targets,
   focus-visible rings on links/inputs/file labels too (fixed),
   skip-to-content link (fixed), aria labels/pressed/current,
   reduced motion, meaning never colour-alone (verdict words,
   "extra session" text, lock copy). Pass after fixes.
6. **Simplicity** — decluttered copy, one job per card, tour at tab
   level. Pass.
7. **Flexibility** — Quick Entry, voice, form entry and repeat-last
   are parallel paths; responsive 320px→desktop. Fixed: bottom nav
   arrow/Home/End keyboard navigation.
8. **Error prevention** — duplicate-exercise guard, prefill-as-
   estimate, range checks with example + focus + `aria-invalid`
   (fixed), future-dated workout confirm (fixed), empty/invalid
   import rejected with data unchanged (fixed).
9. **Affordance** — buttons look pressable, chips expand, chevrons
   rotate, underline on quiet links, pencil badge on avatar. Pass.
10. **User control** — skip tour/onboarding, clear briefing, cancel
    voice, sign-out now confirms (fixed). Fixed: Undo toast (8s)
    after deleting a workout/weigh-in and after import.
11. **Efficiency** — shorthand/voice logging, autocomplete, repeat
    last, remembered distance range, progressive disclosure. Pass.
12. **Familiarity** — bottom tab bar with icon+label, standard
    date/number inputs, pencil-to-edit, × to close/clear. Pass.
13. **Closure** — "Logged successfully" blurred session until
    11:59pm, XP/badge toast names the next step, import/export/
    weigh-in confirmations say what happened next. Pass.
14. **Progressive disclosure** — Why?/Details/help panels,
    collapsed Exercises/Benchmarks/PRs, hidden level blocks. Pass.

Remaining known limits: no screenshot/visual-regression harness
(phone checks are the visual proof); native `confirm()` dialogs
(consistent and accessible, but not themed); undo covers deletes
and import, not in-form set/exercise removal (values are re-typable
and nothing is saved until Save).

## Mobile UX 10 practices — checklist & audit (2026-12-22, v64)

Small screen, one hand, weak signal, half attention: the task must
be short, work offline, and survive interruption. Status from the
v64 audit (`tests/mobile-ux.test.js` guards the wiring):

1. **Tap targets for fingers** — primary buttons 48px+, bottom nav
   56px with 8px gaps, secondary/icon controls 44px minimum (help
   `?` keeps a 30px visible circle inside a 44px hit area), chips/
   suggestions/toggles 44px+, 8–10px between adjacent targets.
   Fixed: nav gap/min-height, distance-toggle gap.
2. **Key actions in thumb reach** — bottom nav; Today’s Log this
   session is full-width low in the card; fixed: Log’s Save workout
   now sticks in a bar above the bottom nav while scrolling the
   form, releasing at the card end so History is never covered.
3. **Cut down typing** — Quick Entry shorthand + voice + autocomplete
   + repeat-last; numeric/decimal keyboards, `enterkeyhint`,
   autocorrect/spellcheck off for shorthand and auth fields,
   name/email autofill where the platform offers it. Fixed: hints
   on every field including dynamic set editors and sign-in.
4. **One main action per screen** — one filled button per screen/
   card (Log this session, Save workout, Save profile, Log
   weigh-in, Create account/Sign in); everything else ghost/quiet.
   Fixed: Quick Add and first-run “Got it” demoted to secondary.
5. **Respond to every tap** — global `:active` press feedback on
   buttons/summaries/labels (transform/opacity only, removed under
   reduced motion), `touch-action: manipulation`, toasts/whisper/
   listening states; nothing looks tappable that is not. Fixed:
   quiet text buttons and icon toggles now answer too.
6. **Platform navigation** — 5 icon+label bottom destinations;
   fixed: tabs are hash routes (`#today`…`#rewards`) so the
   platform Back button walks tabs instead of leaving the app,
   deep links land on the right tab, tour steps add no history.
7. **Value before ask** — welcome states the value before sign-in
   (gate itself is the owner’s chosen flow); mic permission only
   when Voice is tapped, photo only from its picker, no permission
   prompts on load. Pass.
8. **Speed as design** — dependency-free static PWA, precached
   shell, offline after first load; fixed: app scripts `defer`,
   splash minimum 1050ms → 650ms (tap-to-skip, 2.5s fallback).
   Remaining: embedded Inter (`css/fonts.css`, ~130 KB) is
   render-blocking; kept for offline/no-flash type.
9. **Interruptions & errors** — fixed: the log form autosaves a
   device-local draft (`ironpulse.logDraft`, never synced) on every
   edit, flushes on hide/pagehide, restores after reload with a
   “Draft restored” status + Clear draft, clears on save, survives
   cloud-sync rebuilds, and expires after 14 days. Offline queue +
   sync whisper + specific errors already covered sync failures.
10. **Accessibility built in** — AA contrast both schemes, pinch-
    zoom left on (no `user-scalable=no`/`maximum-scale`), rem type
    so 200% text scaling reflows, inputs `max(16px, 1rem)` (no iOS
    focus-zoom, still grows with system text), focus-visible,
    aria state, reduced motion. Fixed: skip-to-content link was
    trapped inside a CSS comment; it is real markup now.

Remaining known limits: no real-device timing/screenshot harness
(phone checks are the proof — sticky Save clearance, Back walking
tabs, draft restore after killing the tab); sticky Save bar is
inside the Exercises card, so it releases before History by design.
