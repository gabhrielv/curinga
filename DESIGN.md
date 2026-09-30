# Design System: Curinga

Source of truth for how Curinga looks, moves and sounds. Tokens live in
`frontend/src/index.css` (`@theme`), components in `frontend/src/design/`. When this file and
the code disagree, fix one of them in the same PR.

> **Design read.** A late-night card room for friends (and recruiters opening a link),
> played on a phone held in one hand as often as on a laptop. The language is Balatro's
> arcade casino: a hypnotic painted swirl behind a green felt table, chunky beveled buttons
> that physically press, pixel-type titles, and chaos cards that break the room's palette on
> purpose. Borrowed parts: beveled "console plastic" buttons (Nintendo.com 2001),
> black + gold ceremony (Lamborghini), acid-mint + ultraviolet hazard tape (The Verge).

| Dial | Value | Why |
|---|---|---|
| Variance | 5 | Game screens are structured (a table has a dealer, seats, an action bar). Personality comes from material and motion, not from breaking the grid. |
| Motion | 7 | Juicy: cards snap, chips count, buttons press, chaos tears the screen. Every animation answers a game event or a tap. |
| Density | 5 | A 6-seat table on a 360 px phone is busy by nature. Group by seat, never by decoration. |

---

## 1. Visual Theme & Atmosphere

- **One dark theme, always.** The room is lit by the felt and the swirl; there is no light
  mode. `color-scheme: dark`. Cosmetic themes (F5) swap the CSS variables below, never the
  structure.
- **Three layers, back to front:** the **swirl** (fixed, painted, slowly turning), the
  **felt table** (the play surface, with a vignette), and **plates** (panels, buttons, cards:
  physical objects with a lit top edge and a hard shadow). An optional **CRT scanline** film
  lies over the swirl and under the plates: it textures the room, never the text, so the
  contrast table in §2 holds with it on.
- **Color has jobs.** Warm action colors mean "act here". Gold on black means ceremony
  (boss, ascension, victory). Mint + ultraviolet means "the rules just changed" (chaos).
  Nothing else gets those colors.
- **The memorable thing is the swirl.** Everything in front of it stays disciplined:
  flat fills, hard shadows, no glass, no gradients on plates.

## 2. Color Palette & Roles

All values are `@theme` variables, so Tailwind exposes them as `bg-*`, `text-*`, `border-*`.

### Room (always on screen)
- **Midnight Plum** `--color-night` (#120718): page canvas, panel fill (`bg-night/85`), text on bright buttons.
- **Raised Plum** `--color-night-raised` (#21102e): inputs, seat plates, nested surfaces.
- **Swirl Violet** `--color-swirl-a` (#2a0f3d), **Swirl Moss** `--color-swirl-b` (#0e3b2e), **Swirl Orchid** `--color-swirl-c` (#3a1459): the background paint, and nothing else.
- **Felt** `--color-felt` (#0f5c3a) and **Deep Felt** `--color-felt-dark` (#0a3f28): the table surface and its vignette edge.
- **Chalk** `--color-ink` (#f7f1e3): primary text, focus ring.
- **Worn Chalk** `--color-ink-dim` (#d6ccb6): secondary text (labels, hints, seat names). Passes AA on felt.
- **Warning Coral** `--color-danger` (#ff8a7a): error and "busted" text on night, raised plum or deep felt. Never on bright felt.

### Action (Nintendo 2001 console plastic)
- **Signal Orange** `--color-orange` (#f39c28) / `--color-orange-dark` (#a8620c): the primary action of a screen (Bet, Start, Join). One per view.
- **Cabinet Red** `--color-red` (#e0403a) / `--color-red-dark` (#9e2622): destructive actions (Leave seat, Close room). Red means "you lose something here".
- **Arcade Blue** `--color-blue` (#2f7de1) / `--color-blue-dark` (#1d4f94): secondary actions (Stand, Copy link, Log in as guest).
- Button text on all three fills is **Midnight Plum**, not Chalk: Chalk on red is 3.8:1 and on blue 3.6:1 (fails AA); Midnight Plum is 4.6:1 and 4.8:1.

### Ceremony (Lamborghini): boss, ascension, victory only
- **Absolute Black** `--color-boss` (#000000) and **Curinga Gold** `--color-gold` (#ffc000) / `--color-gold-dark` (#917300).
- Allowed on: the victory podium, the boss intro, ascension badges, the "Winner" title. Gold is a fill or a title color, never a hairline decoration, never a focus ring.
- Pure black exists **only** here. Everywhere else the darkest color is Midnight Plum.

### Chaos (The Verge hazard tape): chaos events only
- **Jelly Mint** `--color-chaos-mint` (#3cffd0) / `--color-chaos-mint-dark` (#309875), **Ultraviolet** `--color-chaos-uv` (#5200ff) / `--color-chaos-uv-dark` (#3d00bf).
- Allowed on: the chaos banner (active and next), the announcement tear, chaos cards in the hand, a cursed card's ring, chaos particles. If a component is not about a chaos card, it cannot use these colors, including glows.
- The neon glow (`neon-glow` utility: a pseudo-element whose opacity breathes) is the only outer glow in the system and is chaos-only. It replaces the reference's `animate-pulse-neon` and needs a positioned host (`relative`).

### Cards
- **Card Stock** `--color-card` (#fbf7ee), **Pip Red** `--color-card-red` (#c81e1e), **Pip Black** `--color-card-black` (#1b1b1b).
- **Card Back** `--color-card-back` (#e0403a): its own token so cosmetics can reskin backs without touching buttons.

### Verified contrast (WCAG 2.2, enforced by `design/contrast.test.ts`)

| Text | Background | Ratio |
|---|---|---|
| Chalk | Midnight Plum | 17.4 |
| Worn Chalk | Midnight Plum / Felt | 12.3 / 5.0 |
| Midnight Plum | Orange / Red / Blue | 9.0 / 4.6 / 4.8 |
| Black | Gold | 12.8 |
| Warning Coral | Midnight Plum / Deep Felt | 8.6 / 5.2 |
| Jelly Mint | Midnight Plum | 15.3 |
| Chalk | Ultraviolet | 6.7 |
| Pip Red / Pip Black | Card Stock | 5.4 / 16.1 |
| Chalk | the swirl (any pixel) | at least 5.4 |

Only **Chalk** text may sit directly on the swirl: the shader caps its luminance
(`MAX_SWIRL_LUMINANCE`) so Chalk keeps at least 5.4:1 over any pixel. Everything else (Worn
Chalk, Coral, small text) sits on a plate. The CRT film is drawn under the plates and only
darkens the swirl, so it never lowers these ratios (both facts are asserted in tests).

## 3. Typography Rules

- **Display: Pixelify Sans**, `font-display`. Titles, button labels, seat names on the table,
  the round counter, the chaos card name. Always `tracking-wide`; never below 14 px; never for
  paragraphs. **Titles at 400** (the bold "C" closes up and reads as an "O"), button labels at
  700 and uppercase (a silkscreened legend, as on console hardware). Headings are sentence case.
- **Body: Rubik Variable**, `font-body` (the default). Everything that is read: rules text,
  forms, errors, chaos card descriptions. Slightly rounded, chunky terminals that sit well next to
  pixel type and beveled plastic. Minimum 16 px for paragraphs on phones, 14 px for labels.
  Line length 65 characters or less.
- **Numbers that change** (chips, bets, timers, totals) use Rubik 700 with `tabular-nums`, so
  a counting animation never jitters. Pixelify's "1" is narrower than its other digits, so it
  is not used for live numbers.
- **Scale** (rem): 0.875 labels / 1 body / 1.25 lead / 1.5 section title / 2 to 2.5 screen
  title (`clamp(2rem, 6vw, 2.75rem)`). Hierarchy comes from Pixelify vs Rubik and color first,
  size second.
- **Banned:** Inter (the default tell), serif faces, gradient text, all-caps paragraphs,
  letter-spaced microscopic eyebrows above every heading.

## 4. Component Stylings

### BevelButton (`design/BevelButton.tsx`)
- A molded plastic key: flat fill, **lit top edge** (inset 2 px white at 35%), **dark lip**
  (4 px bottom border in the `-dark` shade) and a **hard drop** (`0 4px 0` black 55%). No blur.
- Hover lifts 1 px; press sinks 4 px and the drop collapses to 0, so it feels like a real
  key travel. Disabled: 40% opacity, no press.
- Variants: `primary` (orange), `blue`, `red`, `gold` (ceremony only), `ghost` (quiet
  tertiary, translucent chalk). Sizes `sm` / `md` / `lg`; every size is at least 44 x 44 px.
- Defaults to `type="button"` so it never submits a form by accident.
- Corners: `rounded-lg` (8 px). Labels never wrap on desktop: shorten the copy instead.

### Panel (`design/Panel.tsx`)
- A plate that sits on the swirl or the felt: `rounded-2xl` (16 px), 2 px near-black
  border, lit top edge, hard drop. Tones:
  - `night` (default): Midnight Plum at 85%, for menus and forms.
  - `felt`: the table surface, with a radial vignette toward Deep Felt.
  - `boss`: Absolute Black + gold border. Ceremony only.
  - `chaos`: Midnight Plum with a mint border and the `neon-glow`. Chaos only.
- Use a panel when it groups something the player acts on. Do not nest panels in panels;
  inside a panel, group with spacing or a single divider.

### PlayingCard (`design/PlayingCard.tsx`)
- Card Stock face, 2 px Pip Black border, `rounded-md`, hard small drop. Rank + suit index in
  the top-left and (rotated) bottom-right corners in Pixelify, a large center pip.
- Face down: Card Back fill with a diagonal lattice and an inner inset frame.
- Deals in with a spring (drop from above, slight tilt, settle). Reduced motion: appears in place.
- `cursed`: Ultraviolet ring + `neon-glow` (chaos colors, because the curse is a chaos card),
  and the accessible name says so: color is never the only signal.
- Accessible name is translated: "10 of hearts" / "10 de copas", "face-down card" /
  "carta virada para baixo".
- Sizes: `sm` (40 x 56) for other seats, `md` (56 x 80, 64 x 96 from `sm:`) for the dealer and you.

### ChipCount (`design/ChipCount.tsx`)
- Live chip or bet number. Counts from the previous value to the new one (Rubik 700,
  tabular), and pops (scale 1.15, spring back) when it changes. Screen readers get the final
  value once (visually hidden), never the intermediate frames.
- Formatted for the active language: 1.000 (PT-BR), 1,000 (EN).

### SwirlBackground (`design/SwirlBackground.tsx`)
- The painted vortex: a tiny WebGL fragment shader rendered at 1/6 resolution and scaled up
  with `image-rendering: pixelated`, so it reads as moving pixel paint for almost no GPU
  cost. Colors come from the `--color-swirl-*` variables at mount (cosmetics can reskin it).
  The approved hues are very dark, so the shader lights its paint bands and then caps the
  luminance of every pixel at 0.12 (the Chalk contrast guarantee in §2).
- Each start draws into a canvas of its own; stopping frees the program, shaders and buffer,
  loses the context and removes the canvas (browsers cap live WebGL contexts). When the GPU
  drops the context (iOS under memory pressure) the CSS fallback takes over.
- 30 frames per second at most, paused when the tab is hidden, a single still frame under
  reduced motion. The "Reduce motion" setting is the pause mechanism WCAG 2.2.2 asks for,
  since the loop runs longer than 5 seconds next to content.
- Without WebGL (old devices, tests) a slowly turning CSS conic gradient of the same colors
  stands in (still under reduced motion).
- Fixed, `aria-hidden`, `pointer-events: none`, behind everything.

### CrtOverlay (`design/CrtOverlay.tsx`)
- 1 px dark scanlines every 3 px, `mix-blend-mode: multiply`, fixed at `-z-[5]`: above the
  swirl, under every plate and every line of text, never taking input. No vignette (the swirl
  and the felt have their own), no flicker, no chromatic aberration. A film over the content
  would push dark-on-bright text (Midnight Plum on red) below AA.
- On by default, toggled in settings (`crt` preference). Off means not rendered at all.

### Chaos surfaces (built in the table tasks from these tokens)
- Chaos banner: `Panel tone="chaos"`, card name in Pixelify mint, description in Rubik Chalk,
  owner line in Worn Chalk. "Active" and "Next turn" are two labeled rows.
- Announcement: the screen "tears" (a mint/ultraviolet band slices across, 450 ms), chaos
  particles burst once, the chaos sound plays.

### Forms
- Label above the input, helper below, error below in Warning Coral with `role="alert"`.
- Inputs: Raised Plum fill, 2 px border in `ink/20`, focus ring Chalk. Never a placeholder
  as the label.

### Focus
- `:focus-visible` is a 3 px Chalk outline with 2 px offset on every interactive element.
  Chalk works on every surface here (plum, felt, orange, card stock with the dark border).
  Gold is not a focus color (ceremony only).

## 5. Layout Principles

- **Portrait phone first.** Design at 360 x 740, then widen. Nothing may scroll
  horizontally at 360 px (asserted in E2E).
- **The table on a phone:** dealer strip on top, other seats as a compact 2-column grid of
  `sm` plates, your seat large at the bottom, and the **action bar pinned to the bottom** in
  thumb reach (`pb-[env(safe-area-inset-bottom)]`). On `md:` and up, seats arc around the
  felt and the action bar sits under your hand.
- **Touch targets** at least 44 x 44 px (`min-h-11 min-w-11`), with at least 8 px between
  adjacent targets.
- **Containers:** `max-w-5xl mx-auto px-4`. Full-height screens use `min-h-dvh`, never
  `h-screen`.
- **Grid over flex math.** CSS Grid for seats and menus; no percentage `calc()` widths.
- **Z-index scale:** swirl `-z-10`, CRT film `-z-[5]`, content 0, sticky action bar `z-10`,
  chaos announcement `z-40`, dialogs `z-50`. Nothing else gets a z-index.
- **Radii rule:** cards 6 px, buttons 8 px, panels 16 px, pills (badges, timers) full.

## 6. Motion & Interaction

- **Engine:** Motion (`motion/react`) for component motion; CSS keyframes for loops
  (swirl fallback, neon pulse). Animate only `transform` and `opacity`.
- **Springs** (`design/motion.ts`): `snap` (stiffness 420, damping 22) for cards and chips,
  `pop` (stiffness 600, damping 15) for number bumps. CSS transitions use `ease-snappy`
  (`cubic-bezier(0.16, 1, 0.3, 1)`).
- **Juicy moments:** a dealt card drops and settles; chips count up and pop; a busted hand
  shakes (3 x 6 px); the active seat breathes (scale 1 to 1.02); the chaos announcement tears
  the screen; the winner's name lands on the gold podium.
- **Particles (canvas-confetti) only in five moments across the whole game:** victory,
  chaos announcement (F1), and later lava, fog and the joker glow (F2/F3). Never on a normal
  win of a round.
- **Reduced motion** (`prefers-reduced-motion` or the account setting): no swirl animation
  (one still frame), no particles, no shakes, cards appear in place, numbers jump to their
  final value. Global CSS collapses all CSS animations and transitions.
- **Wiring:** components read `usePrefersReducedMotion()` (`design/motion.ts`): the system
  preference OR `MotionConfig reducedMotion="always"`. The app shell mounts
  `<MotionConfig reducedMotion={setting ? 'always' : 'user'}>` and calls
  `setUserReducedMotion(setting)`, which also sets `<html data-reduced-motion>` so the CSS
  collapse rule (swirl fallback, chaos glow, transitions) applies, and gates the particles. A provider can add
  calm, never remove it (Motion's own `useReducedMotionConfig()` ignores the system unless a
  provider says "user", so it is not used directly).
- **Timers:** the decision countdown is a pill with seconds left; under 5 s it turns
  Warning Coral. No ticking sound.

## 7. Sound

- Small synthesized effects in F1 (`audio/sfx.ts`: card, chips, chaos, win, lose, click);
  CC0 samples replace them in F6. No music.
- Nothing plays before the first user gesture (`unlockAudio()`), volume 0 to 1 plus mute,
  both stored in the profile.

## 8. Accessibility and Language

- WCAG 2.2 AA text contrast (table above), visible focus everywhere, the whole game playable
  with Tab / Shift+Tab / Enter / Space.
- State is never color-only: cursed cards, busted hands, the active seat and chaos rows all
  carry text.
- PT-BR is the default language, EN the second. Every visible string and every accessible
  name goes through react-i18next; server errors are translated by their code.

## 9. Anti-Patterns (Banned)

- Chaos mint or ultraviolet on anything that is not a chaos event. Gold or black on anything
  that is not boss / ascension / victory.
- Chalk text on the red or blue buttons (fails AA).
- Soft blurred drop shadows, glassmorphism, `backdrop-blur` on scrolling content,
  gradient fills on buttons or panels. Depth is bevel + hard shadow.
- Outer glows other than the chaos pulse.
- Inter, serif fonts, gradient text, Pixelify for paragraphs or live numbers.
- Emoji in the interface (suits are typographic glyphs, not emoji).
- Em dashes in interface copy; generic filler copy ("Unleash", "Seamless").
- Particles outside the five moments; flicker or strobe effects; custom cursors.
- Hover-only affordances (phones have no hover); targets under 44 px.
- `h-screen`, horizontal scroll at 360 px, z-index values outside the scale.
- Game rules in components: the view from the server decides what is legal and what to show.
