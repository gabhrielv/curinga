# Design System: Curinga

Source of truth for how Curinga looks, moves and sounds. Tokens live in
`frontend/src/index.css` (`@theme`), components in `frontend/src/design/`. When this file and
the code disagree, fix one of them in the same PR. The reasoning behind the direction is in
`docs/superpowers/specs/2026-10-01-salle-privee-design.md`.

> **Design read.** A late-night card room for friends (and recruiters opening a link),
> played on a phone held in one hand as often as on a laptop. The language is the
> **Salle Privée**: the private room of a 1920s casino. Lacquered green-black walls, a double
> gold rule around the screen, an art deco fan behind the dealer, ivory cards and flat Valor chips.
> The room stays still and quiet; the dopamine is spent on wins (Balatro-style reward
> sequences) and on chaos, which breaks the room with mint and ultraviolet on purpose.

| Dial | Value | Why |
|---|---|---|
| Variance | 5 | Game screens are structured (a table has a dealer, seats, an action bar). Personality comes from material and ceremony, not from breaking the grid. |
| Motion | 7 at events, 0 at rest | Nothing loops while you think. A win, a chaos card or a victory gets a full orchestrated sequence. |
| Density | 5 | A 6-seat table on a 360 px phone is busy by nature. Group by seat, never by decoration. |

---

## 1. Visual Theme & Atmosphere

- **One dark theme, always.** `color-scheme: dark`, no light mode. Cosmetic themes (F5) swap
  the CSS variables below, never the structure.
- **Three layers, back to front:** the **room** (`SalleRoom`: lacquer, a fixed SVG grain at
  14% in `overlay`, the double gold rule 45% outside / 25% inside with 5 px between), the
  **felt table** (radial felt with a gold rule on top and the art deco fan behind the
  dealer), and **plates** (panels, buttons, cards, chips).
- **Color has jobs.** Gold means "the house": rules, frames, the primary action, money.
  Mint + ultraviolet means "the rules just changed" (chaos). Black + `#ffc000` means
  ceremony (victory, boss, ascension). Nothing else gets those colors.
- **The memorable thing is the win.** The room is still; a winning hand makes the fan sweep,
  chips fly into the balance plaque and the number shakes with fire. See §6.

## 2. Color Palette & Roles

All values are `@theme` variables, so Tailwind exposes them as `bg-*`, `text-*`, `border-*`.

### Room
| Token | Hex | Role |
|---|---|---|
| `room` | `#0c1612` | Room lacquer; text on gold |
| `room-raised` | `#12201a` | Inputs, inner surfaces |
| `felt` | `#14583c` | Felt center |
| `felt-edge` | `#0a3524` | Felt edge, the table vignette |
| `ivory` | `#f6efdc` | Reading text on felt and lacquer |
| `ivory-dim` | `#c8bfa6` | Secondary text |
| `danger` | `#ff8a7a` | Errors, "bust", the countdown under 5 s |

### The house (gold)
| Token | Hex | Role |
|---|---|---|
| `gold` | `#d4af37` | Rules, borders, secondary buttons, the fan |
| `gold-light` | `#f3dd92` | Gold text, the balance, the top of the primary button |
| `gold-deep` | `#c9a23c` | The bottom of the primary button |
| `bordeaux` | `#6b1020` | Chips, the alert fill |
| `bordeaux-light` | `#f2a0a8` | Destructive button text and border |

### Chaos (chaos events and the cursed card only)
| Token | Hex | Role |
|---|---|---|
| `chaos-mint` | `#3cffd0` | Cartouche rule, event name |
| `chaos-uv` | `#5200ff` | Cursed card ring, cartouche accents |
| `chaos-ink` | `#12063a` | Cartouche fill |
| `chaos-text` | `#eafff7` | Event description |

### Ceremony (victory, boss, ascension only)
| Token | Hex | Role |
|---|---|---|
| `boss` | `#000000` | Victory screen, boss panel |
| `ceremony` | `#ffc000` | Crown, "Vitória", the podium, the ceremony button |

### Cards
| Token | Hex | Role |
|---|---|---|
| `card` | `#fdfbf6` | Card face |
| `card-red` / `card-black` | `#c3172a` / `#15151a` | Hearts and diamonds / spades and clubs |

### Paper and ink (the run's desk and the pause of its fights only, §13)
| Token | Hex | Role |
|---|---|---|
| `paper` / `paper-worn` | `#eec485` / `#d6ab6e` | The darkest patch of paper text may lie on, and O Agiota's worn one; the paper itself is a texture, `#fad59f` at its middle |
| `ink` | `#2a1512` | Everything read on paper, the debt while it is safe |
| `ink-soft` | `#553a2e` | Labels and asides on paper |
| `ink-line` | `#1a1038` | What the pen draws: my path, a strike, the signature |
| `blood` / `blood-worn` | `#a30f1f` / `#8b0b18` | The second on O Agiota's paper. Headings on paper, elites, the boss's name, common wax, the debt in danger |
| `wax-rare` / `wax-legend` | `#173563` / `#a06a07` | A deal's figure in its wax colour (figures only, never text) |
| `leather-text` | `#ecd9b4` | Text on a ledger's cover |
| `cover-brass` / `cover-silver` | `#e2bd62` / `#dfe2e2` | Numbers and names stamped on a cover: brass on A Casa and O Agiota, silver on O Banco and A Sociedade |
| `cover-casa` / `-banco` / `-sociedade` / `-agiota` | `#4b2d1e` / `#354832` / `#443e39` / `#3f4c51` | The lightest patch of each cover, to measure text against |

Measured on the pictures themselves (the 5% darkest of a page, the 5% lightest of a cover). O Agiota's cover was darkened until brass passed on it.

### Verified contrast (WCAG 2.2, enforced by `design/contrast.test.ts`)

| Text on surface | Ratio |
|---|---|
| ivory on room / room-raised / felt / felt-edge | 16.1 / 14.7 / 7.3 / 11.8 |
| ivory-dim on room / room-raised / felt-edge | 10.1 / 9.2 / 7.4 |
| gold-light on room / felt-edge | 13.7 / 10.1 |
| room on gold-light / gold-deep (primary button) | 13.7 / 7.7 |
| bordeaux-light on room | 9.1 |
| danger on room / felt-edge | 8.0 / 5.9 |
| chaos-mint / chaos-text on chaos-ink | 14.7 / 18.1 |
| ceremony on boss, boss on ceremony | 12.8 |
| card-red / card-black on card | 5.8 / 17.6 |
| ink / ink-soft / ink-line / blood on paper | 10.6 / 6.3 / 11.0 / 4.9 |
| ink / ink-soft / ink-line / blood-worn on paper-worn | 8.2 / 4.9 / 8.4 / 4.6 |
| leather-text on the four covers | 6.4 at least |
| cover-brass on casa / agiota, cover-silver on banco / sociedade | 6.9 / 4.9, 7.6 / 8.1 |

Every pair clears AA 4.5:1. `ivory-dim` is never used on `felt` itself (only on `felt-edge`).
The grain sits under every plate and is too faint to move these ratios.

## 3. Typography Rules

- **Display: Limelight**, `font-display`. Art deco caps-and-lowercase: titles, "Curinga",
  chaos event names, the balance, reward numbers ("+150", "Blackjack", "Vitória"). Never for
  paragraphs, never below 16 px.
- **Body: Josefin Sans 600/700**, `font-body` (the default). Everything that is read:
  rules text, forms, errors, buttons, chaos descriptions. Minimum 16 px for paragraphs on
  phones, 14 px for labels. Line length 65 characters or less.
- **Numbers that change** (chips, bets, timers, totals) use `tabular-nums`, so a counting
  animation never jitters.
- Both fonts are self-hosted through `@fontsource` (the Caddy CSP allows `font-src 'self'`).
- **Scale** (rem): 0.875 labels / 1 body / 1.25 lead / 1.5 section title / 2 to 2.75 screen
  title. Hierarchy comes from Limelight vs Josefin and gold vs ivory first, size second.
- **Banned:** Inter, gradient text, all-caps paragraphs, letter-spaced micro eyebrows above
  every heading.

## 4. Component Stylings

### BevelButton (`design/BevelButton.tsx`)
- A lacquered pill (`rounded-full`), 1 px border, a short hard drop (`0 3px 0` black 45%).
  Hover lifts 1 px; press sinks 2 px and the drop collapses. Disabled: 40% opacity.
- Variants:
  - `primary`: gold leaf (gradient `gold-light` to `gold-deep`), lacquer text. One per screen.
  - `secondary`: lacquer, gold border, `gold-light` text.
  - `danger`: lacquer, `bordeaux-light` border and text. Only for losing something (leave the
    seat, close the room, log out).
  - `ceremony`: `#ffc000` with black text. Victory, boss and ascension only.
- Sizes `sm` / `md` / `lg`; every size is at least 44 x 44 px. Defaults to `type="button"`.
  Labels never wrap: shorten the copy instead.

### Panel (`design/Panel.tsx`)
- `rounded-2xl`, 1 px border. Tones (`data-tone` exposes it):
  - `room` (default): lacquer at 85% with the double gold rule (outer border 45%, inner inset
    rule 25%). Menus and forms.
  - `felt`: the table surface, radial felt to felt-edge, gold border.
  - `boss`: black with a ceremony border. Ceremony only.
  - `chaos`: chaos ink with a mint border. Chaos only.
- Do not nest panels in panels; inside a panel, group with spacing or a single gold rule.

### SalleRoom (`design/SalleRoom.tsx`)
- The fixed room behind every page: lacquer, grain, the double gold rule inset 12 px (20 px
  from `sm:`). `aria-hidden`, `pointer-events: none`, `-z-10`. Static.

### PlayingCard (`design/PlayingCard.tsx`)
- Card face, 1 px gold border, `rounded-md`, rank + suit index in the corners (Josefin 700)
  and a large center pip.
- Face down: the `card-back` utility, a lacquer and gold diagonal lattice.
- `cursed`: a static ultraviolet ring with a mint offset, and the accessible name says so:
  color is never the only signal.
- Accessible names are translated: "10 of hearts" / "10 de copas", "face-down card" /
  "carta virada para baixo".

### Chip, ChipSprite and ChipStack (`design/Chip.tsx`, `design/chipArt.ts`)
- **The Valor chip**: flat and seen from above, six inserts on the edge, the value engraved in
  Limelight under its suit. The color says the value and reads on the green felt: pearl grey 1,
  ivory 5, bordeaux 25, onyx 100, gold 500 (no green chip: it vanishes on the felt). Under 24 px
  the lite drawing drops the engraving.
- Each value is drawn once per page in `ChipSprite` (mounted by the app shell); every chip is an
  `<svg>` that points to it with `<use>`, so a pot of 120 chips stays light. The flat shadow and
  the rim stay put (the light comes from above) and only the face turns. Effects outside React
  build the same chip with `chipNode`.
- `ChipStack` is a short tower (1 to 8 chips, 3 px a chip) beside a balance, the big chips at the
  bottom, and carries `data-reward="stack"` for the reward layer.

### BalancePlaque (`design/BalancePlaque.tsx`)
- The player's balance: a chip stack and the number in Limelight `gold-light`, tabular.
  While a reward plays it shows `held` (the balance before the win) and counts up to the
  real value; screen readers always get the real value once.
- Hooks for the reward layer: `data-reward="balance"`, `"balance-value"` and `"aura"` (the
  fire behind the digits, invisible at rest).

### ChipCount (`design/ChipCount.tsx`)
- Live chip or bet number. Counts from the previous value to the new one and pops when it
  changes. Formatted for the active language: 1.000 (PT-BR), 1,000 (EN).

### Chaos cartouche (built in the table task)
- An elongated hexagon (`clip-path`, 16 px points), a double mint rule, chaos-ink fill, the
  event name in Limelight mint and the description in Josefin `chaos-text`. In the 21 and chess
  the next turn's event sits in a mint pill below: "Próximo turno: <nome>" (poker announces
  nothing, §10; the phone 21 of §12 puts it inside the cartouche's foot as "Na próxima: <nome>").
  **No ornaments on the points.**

### Forms
- Label above the input, helper below, error below in `danger` with `role="alert"`.
- Inputs (`design/fields.ts`): `room-raised` fill, 1 px gold border at 45%, 44 px tall.
  Checkboxes and ranges use `accent-gold`. Never a placeholder as the label.

### Focus
- `:focus-visible` is a 3 px `gold-light` outline with 2 px offset on every interactive
  element. It reads on lacquer, felt, ivory cards and the gold button (thanks to the offset).

## 5. Layout Principles

- **Portrait phone first.** Design at 360 x 740, then widen. Nothing may scroll
  horizontally at 360 px (asserted in E2E).
- **The table on a phone:** the felt plate with the dealer and the fan on top, other seats as
  a compact 2-column grid, your seat large at the bottom with the balance plaque, and the
  **action bar pinned to the bottom** in thumb reach (`pb-[env(safe-area-inset-bottom)]`). This
  is the DOM 21 of the desktop and of a phone without WebGL 2, until after F7; a phone that draws
  WebGL 2 plays the 21 on the engine table of §12.
- **Touch targets** at least 44 x 44 px (`min-h-11 min-w-11`), at least 8 px apart.
- **Containers:** `max-w-5xl mx-auto px-4`, kept inside the gold frame. Full-height screens
  use `min-h-dvh`, never `h-screen`. The poker and chess tables are full-screen canvases with
  their HUD over them (§10, §11), and so is the phone 21 (§12). The run's desk is a full-screen
  scene of rendered objects in the DOM (§13). Until the poker table ships (§10 status), `main`'s desktop
  poker table (layout A) still widens the column to 90rem from `lg` (`.salle-column` follows
  `[data-layout="wide"]`).
- **Grid over flex math.** CSS Grid for seats and menus; no percentage `calc()` widths.
- **Z-index scale:** room `-z-10`, content 0, sticky action bar `z-10`, reward layer `z-30`,
  chaos announcement `z-40`, victory screen and dialogs `z-50`.
- **Radii rule:** cards 6 px, panels 16 px, the table 28 px, buttons and pills full.

## 6. Motion & Interaction

> **Status:** the poker parts of this section and of §9 (the rest list, GSAP on the WebGL table,
> the hourglass, the ladder, the ceremonies and the kit) are the target, like §10; the chess
> match end in the kit ships with the chess match-end redo (§11 status). Until then `main` keeps
> the oval poker table's rules: five loops at rest (the lamp, the dust, the twinkles, the rim
> light and my cards tilting toward the mouse; the lamp, the rim light and the dust go out for the
> tab's session where the browser cannot hold 25 fps), GSAP in `frontend/src/table/`, three
> animation exceptions (the turn ring's `stroke-dashoffset` draining over 30 s, a plate's
> `box-shadow` flare when its bet or raise lands, 0.7 s, and the rim flare, a 50 px glow through
> `box-shadow`), the gold turn ring turning `danger` in the last 5 s with a tremble and a tick,
> the all-in screen flash, and the ladder "A escada" with confetti from rung 3, a flash and the
> fire aura, its stagings on WAAPI like the 21's (`rewards/ladder.ts`,
> `rewards/PokerRewardLayer.tsx`), as recorded in the git history of this section.
> The 21 rules below (the round outcome, the tiers, the match victory, WAAPI) are the DOM 21's:
> the desktop's and a phone's without WebGL 2, until after F7; the phone 21 plays §12.

- **Every animation answers a game event** (bet, card, result, chaos, victory) or a tap. At
  rest only the live tables move, each with its own short list, all stopped under reduced
  motion: the poker table (§10, "At rest": the cigarette's smoke, the slow sheen across the
  brass plates, the hourglass running for whoever acts, and the mint chooser's options breathing
  while it is open) and the chess table (§11: the lamp, the dust in its light, and live terrain
  while it is in play: Lava, Ice mist, Fog). No breathing seats, no pulsing glows elsewhere.
- **Engine:** Motion (`motion/react`) for component springs; GSAP for both WebGL tables (poker
  §10, chess §11, and the phone 21 in §12) and for the run's desk (§13, in the DOM); the DOM 21's reward layer keeps WAAPI
  (`Element.animate`). In the DOM, animate
  only `transform`, `opacity` and `filter`.
- **Springs** (`design/motion.ts`): `snap` for cards and chips, `pop` for number bumps. CSS
  transitions use `ease-snappy` (`cubic-bezier(0.16, 1, 0.3, 1)`).
- **Round outcome** (2 to 4.5 s): the dealer's hole card flips, the dealer draws card by
  card, the other seats settle quickly, then my hand plays its tier. Tapping skips to the end.
- **Reward layer** (`frontend/src/rewards/`): `detect()` diffs consecutive views into events.
  Bets, dealt cards and busts answer at once. Stagings (a settled round, a chaos announcement,
  a won chaos card) play one at a time over the table, so the action bar stays usable. The
  plaque holds the old balance from the moment the result arrives until the count ends.
- **Hand win tiers (21)** by `delta / initial bet` of my seat: **3** if 2 or more, **2** on
  blackjack or 1.5 or more, **1** otherwise.

  | | Tier 1 | Tier 2 | Tier 3 |
  |---|---|---|---|
  | Text | "+20" (34 px) | "Blackjack" + "+150" (44 px) | "+400" (54 px) |
  | Gold sweep on the fan | no | 1.1 s | 1.1 s |
  | Chips flying to the plaque | 2 | 7 | 12 |
  | Balance count | 520 ms | 1,000 ms | 1,400 ms |
  | Digit shake | light | medium | strong, with the fire aura |
  | Screen shake | no | no | 7 px, 520 ms, with a flash |
  | Sound | rising ticks | ticks and a chord | ticks and a chord |
  | Gold confetti | no | small burst | large burst |

  This is the DOM 21's ladder, the desktop's (and a phone's without WebGL 2) until after F7. The
  phone 21 plays on the matter and light kit below with its own ladder (§12): gold leaf instead of
  confetti, no flash, no fire aura.
- **Poker** has its own ladder, "the hand gives the signature, the pot gives the volume" (§10,
  "My win"), played on the WebGL table.
- **Match victory (21):** black and `#ffc000` over the table, the crown drops, "Vitória" bounces
  letter by letter, confetti rain, the final total counts up with the fire aura, then the
  podium enters seat by seat. Players who did not win see the podium without crown or fire.
  Poker and chess end in the kit's ceremonies (§10, §11).
- **Reduced motion** (`prefers-reduced-motion` or the account setting): no shakes, no flying
  chips, no confetti or gold leaf, no counting. The result text appears in place and the
  balance shows the final value. Components read `usePrefersReducedMotion()`; the app shell sets
  `<html data-reduced-motion>` so the global CSS collapse applies too.
- **Timers:** the decision countdown is a pill with seconds left; under 5 s it turns
  `danger`. On the poker table the brass hourglass runs for whoever acts (§10).

### Matter and light ("matéria e luz")

The effects language of the WebGL tables, shared by poker (§10) and chess (§11) and reused by
the phone 21 (§12). The weight of an effect comes from motion, sound and
matter; light is calm and sharp. Code in the mockups: `poker-motor/scene.js` and `stage.js`,
`xadrez-motor/brass.js` and `scene.js`.

- **Gold leaf instead of confetti.** Thin metal flakes (linear F0: poker (1.0, 0.74, 0.30); chess
  draws each flake from (1.0, 0.78, 0.34), (0.95, 0.70, 0.26), (1.0, 0.86, 0.52) and
  (0.90, 0.64, 0.22)) that turn over as they fall and flash when a face meets the lamp. Poker
  throws them low and wide out of the pot and lets more fall from just above the felt; chess
  throws them from the two near corners and rains them from above. A flake fades as it leaves
  the felt on screen or passes in front of a plate, and never rests on a card. The amount scales
  with the moment (poker: with the pot in big blinds).
- **Cast brass letters.** Words are signed distance fields of Limelight (150 px field, 18 px
  spread) drawn with a round stroke of 5.5% of the size (5% in chess) so the hairlines (the
  bowls of D, P, 0) survive at stamp size. The shader cuts a bevel from the field's slope, lights
  it with a key from the upper left and the lamp, darkens the cut edge and drops a soft dark
  shadow under the letters, so brass reads over ivory and chips alike. Brass is clamped to 1.0:
  polished metal, never a light, it never blooms. A stamp drops 1.6 above its spot in 0.22 s
  (`power3.in`), slams (a knock scaled by its size, a shake of 0.32 × size, a puff of felt dust),
  squashes back elastically, catches one light run across the bevel (0.7 s), holds, then lifts
  0.5 and fades in 0.35 s. Alloys: brass (0.92, 0.66, 0.28) in poker, (0.92, 0.68, 0.30) in
  chess; ceremony brass (1.0, 0.80, 0.30) for the top rungs and "Vitória"; chess keeps a dark
  copper (0.86, 0.34, 0.28) for the loser's words and a bright gold (1.0, 0.76, 0.16) for
  "Xeque-mate"; poker's time out tints to (0.9, 0.2, 0.15). Words land on free felt (§10,
  "Fitting") and shrink before they move.
- **The ceremony spotlight.** For the top rungs and victory the room dims (0.42 to 0.5) and a
  spotlight holds the cards or the seat that won; gold leaf, brass letters and the winning cards
  are exempt from the dim. Chess adds rays of light in the smoke on my win.
- **The lamp that cools on defeat.** No celebration: the lamp turns cold ((0.70, 0.80, 1.0)
  poker; a (0.70, 0.84, 1.08) grade in chess), drops to about half, the colour drains (poker
  saturation 0.55, chess 0.6) and the words land quietly.
- **Light caught on the card (sheen).** To mark a card, its face flares (+0.9 in 0.07 s, back in
  0.45 s) and a few glints fly off its edge; a run of light along an arc over the felt links
  cards. Nothing is drawn around a card: a gilded card, or an option of the mint chooser, lights
  its own edge.
- **Impacts are matter.** A card slams with a 6% scale overshoot that settles back, dust and a
  thud; chips land with a thud, a dent ring pressed into the nap and dust; big hits add sparks, a
  hit stop (70 to 90 ms) or a ripple that bends the image.
- **Banned in this language:** confetti, big glows and auras, words over chips or cards, and a
  card resting on another card.
- **Flash and bloom differ by table.** Poker never flashes the screen (its mockup keeps `flash()`
  as a no-op) and blooms only past a threshold of 2.0, so bloom is a short glint on an edge; the
  phone 21 follows poker (§12). Chess keeps what the owner approved in
  `xadrez-motor`: a short tinted flash with the hit stop when I break a minor piece or a rook,
  when I take the queen, on the mating blow and on the king's burst (`scene.js`, `flash()`), and
  bloom from 1.2 (0.8 without float targets, `engine.js`) at strength 0.9 (`scene.js`).

## 7. Sound

- Cards and chips are recorded: Kenney's Casino Audio (CC0) in `frontend/public/sfx` as MP3
  (`sample()`: shuffle, slide, place, shove, fan, lay, collide, stack, handle). Each family has
  a few takes, one drawn at random with its speed varied by up to 6%, at most once every 38 ms.
- Small synthesized effects for the rest (`audio/sfx.ts`: chaos, win, lose, click, the knock
  of a check, the clock's tick, and the reward ticks, chord, thump and boom). No music.
- Nothing plays before the first user gesture (`unlockAudio()`), volume 0 to 1 plus mute,
  both stored in the profile.

## 8. Accessibility and Language

- WCAG 2.2 AA text contrast (table above), visible focus everywhere, the whole game playable
  with Tab / Shift+Tab / Enter / Space.
- State is never color-only: cursed cards, busted hands, the active seat and chaos rows all
  carry text. Reward numbers are announced once, never frame by frame.
- PT-BR is the default language, EN the second. Every visible string and every accessible
  name goes through react-i18next; server errors are translated by their code.

## 9. Anti-Patterns (Banned)

- A moving background, a CRT film, neon outer glows, anything that loops at rest (except the
  poker table's smoke, plate sheen, running hourglass and open mint chooser, §10, with `main`'s
  oval table keeping its five loops until then, §6 status; the chess
  table's lamp, dust, live terrain and lit crowns, §11; and the phone 21's plate sheen, cursed shoe's smoke
  and the ice in the drunk dealer's glass, §12).
- Mint or ultraviolet on anything that is not chaos. (Chess terrain is matter, not chaos ink:
  Lava orange, Ice blue, Fog smoke, stone walls, §11; mint there only counts turns or marks what
  a card changed.) Black + `#ffc000` on anything that is
  not victory, boss or ascension.
- Fan ornaments on the points of the chaos cartouche.
- Paper, ink and wax anywhere but the run's desk and its note on the tables (§13).
- Soft blurred drop shadows on plates, glassmorphism, `backdrop-blur` on scrolling content.
  Gradients only where the material has them (gold leaf, felt, chips, the table's lacquer rail).
- Inter, gradient text, Limelight for paragraphs.
- Emoji in the interface (suits are typographic glyphs, not emoji).
- Em dashes in interface copy; generic filler copy ("Unleash", "Seamless").
- Confetti: gold leaf takes its place (§6, "Matter and light"). Only the DOM 21 (a tier 2+ win,
  the match victory, the chaos announcement; the desktop and a phone without WebGL 2 until after
  F7), and the oval poker table and the chess table in `main` (poker from rung 3; chess on my
  taking of the queen and my mate), keep it until they move to the kit (§6 status, §11 status);
  no new surface uses it. Flicker or strobe effects; custom cursors.
- Screen flashes (a white or coloured flash over the image, a flash in post), except the short
  impact flashes of the approved chess table (§6, "Flash and bloom differ by table"). The DOM
  21's tier 3 flash and the oval poker table's flash in `main` go with their redos (the phone 21
  of §12 has none).
- Big glows, halos and auras around objects or words. Light comes from the lamp and from the
  chaos object that casts it; bloom is only a short glint on an edge. (The fire aura of the 21,
  and the fire aura and rim glow of the oval poker table in `main`, go with their redos.)
- On the WebGL tables and in the kit (§6, "Matter and light"):
  - words over chips or cards: brass words land on free felt, a bot's words on its own plate;
  - a card resting on another card (a spied card slides beside its partner, winning cards light
    where they are, gold leaf never rests on a card);
  - rings drawn around a card to mark it (it catches the light instead, and the card's own edge
    may light: a gilded card, a chooser option).

  The DOM 21 keeps its cursed-card ring (§2, §4) and its overlapping hand (the desktop until
  after F7), and `main`'s oval poker table keeps its rings on the wild and the spied card and its
  "All-in" stamp over the board, until their redos (§6 status). The phone 21 (§12) scorches the
  cursed card instead of ringing it; its cards lie on one another only where the owner chose it:
  the others' columns (half over the next, so each jumbo corner shows), the double's card sideways
  across the two, and a hand that closes up to fit.
- Hover-only affordances (phones have no hover); targets under 44 px.
- `h-screen`, horizontal scroll at 360 px, z-index values outside the scale.
- Game rules in components: the view from the server decides what is legal and what to show.

## 10. Mesa de poker

> **Status:** shipped on 03/11/2026 (plan `2026-10-27-poker-engine-table`, PRs #103 to #110):
> every poker room plays on this table, and the oval table and its motion layer are gone. Where
> the build differs from the mockup, the text below says what shipped.
> **The wave 1 cards** (03/12/2026): the block "The wave 1 cards" under "Chaos as objects" is
> the target of plan `2026-12-03-poker-wave1-table`, until its flip ships them.

Approved on 20/10/2026 from the mockup `poker-motor`, played by the owner in three rounds (spec
F2 §7 and decisions 9 to 20, contract `.impeccable/surfaces/frontend-src-games-poker.md`,
composition "O poço de luz"). It replaces the oval DOM table and the "mesa em movimento"; from
those the poker keeps only the recorded sounds and GSAP. Code: `frontend/src/games/poker/`.
Values below come from the mockup (`index.html` for the HUD, `render.js`, `mesh.js`, `art.js`
and `scene.js` for the world, `stage.js` for the staging, `audio.js`, `game.js`).

- **An engine, not a page.** One WebGL2 canvas holds the whole table; the HUD is DOM over it.
  The render uses the screen's own density (phone up to 3x, desktop up to 2x); a slow device
  drops effects, never resolution. **No flat table:** without a GPU the same WebGL runs in
  software in the **lite mode** ("modo leve", below).
- **Camera and composition.** Orthographic 3/4: 45° on the desktop, 62° on the phone (a stage
  under 640 px wide is a phone). The room is near black (`#050807` around the canvas) and the
  table lives in one pool of lamp light. Desktop: a long oval, semi-axes 5.5 × 3.1 world units,
  framed with its far seats' medallions inside the stage minus the HUD (top 112 px, bottom 96,
  sides 24; 88 and 70 under 800 px tall). Phone: the whole screen is the table, a superellipse
  (exponent 5, half-width 3.0, the length fitted to the screen, at least 5.6) whose leather's
  outer edge meets the screen's sides. A screen shorter than the layout's reference (a half-length
  of 7.58, a 390 × 795 stage: most phones in a browser, whose bars take some height) keeps that
  length and lowers the camera instead, down to 45° (390 × 664 looks from about 47°), so nothing
  moves closer to anything.
- **The lamp.** One warm lamp (linear (1.0, 0.86, 0.66)) at height 8.6 and 1.08 times its base
  intensity (11.5 and 1.55 times on the long phone table, about 1.44 times the desktop), a soft
  pool (cone half-angles 0.3 to 0.9 rad on the desktop, 0.42 to 0.92 on the phone; the shader takes
  their cosines) and a shadow map (2048, PCF over four Poisson taps). It never sways. When the turn
  changes its pool slides 40% of the way toward the acting seat (30% on the phone) in about half a
  second. **Light rules:** calm and sharp; no animated haze, no screen flash; bloom starts at 2.0,
  so only a short glint on an edge blooms; a filmic tone curve, a vignette (0.9) and a light
  adaptive sharpen without halos; card and chip atlases sampled a little sharper than their mips.
- **Materials** (linear albedos from the shaders):
  - **felt:** green wool (0.010, 0.074, 0.036) with visible fibres toward (0.022, 0.12, 0.062)
    that catch the lamp, a quarter darker toward the rail, a fine printed gold line 0.62 inside
    the edge;
  - **bordeaux leather:** a padded cushion (0.105, 0.006, 0.014), pebbled, two stitched seams
    with gold-brown thread (0.62, 0.48, 0.25) and a brass filet;
  - **rosewood:** the apron, dark with a wavy figure, a reddish heart and open pores, under a
    clear lacquer; ebony for small fittings;
  - **black lacquer:** the card box; **bordeaux lacquer:** the blind discs;
  - **brass:** polished and faintly brushed, F0 (0.95, 0.74, 0.40), roughness 0.22 to 0.30;
    the name plates are brushed brass with the letters cut and filled with black enamel.
- **Cards.** 0.62 × 0.87 world units, with thickness and the lamp's broad soft sheen, never a
  mirror that washes the ink out. Faces: ivory stock `#fbf7ec` with a faint grain, a gold rule
  `#c9a23c` inside the edge, the index in Josefin Sans 700, `#b3142a` red and `#15151a` ink.
  **J, Q and K wear art deco court figures**: a gold-framed double panel mirrored about a
  divider with a gold boss, a sunburst behind the head, skin `#f3e6cc`, gold `#e7c96a` outlined
  `#7a5a14`, the suit's colour with a second one (ink for red suits, green `#14583c` for black).
  The ace's pip sits in a gold sunburst ring. Back: bordeaux `#3a0b15` with a gold lattice inside
  a double `gold-light` rule and the house "C" in Limelight on a lacquer oval. The joker is a deco
  jester on chaos ink.
- **Clay chips only** (no mother-of-pearl plaques): radius 0.19, 0.034 thick, six inserts on the
  edge, the face art embossed.

  | Value | Body | Inserts |
  |---|---|---|
  | 1 | pearl grey `#a7b0ad` | `#f3ebd9` |
  | 5 | ivory `#efe6cf` | `#7a1424` |
  | 25 | bordeaux `#8c1527` | `#f3ebd9` |
  | 100 | onyx `#1b1b21` | `#f3ebd9` |
  | 500 | **yellow** `#d4af37` | `#1b1b21` |

  Amounts break into a pyramid (a few 1s, 5s and 25s, then the big chips; 500s only while 1,000
  or more is left). Chips stand in **heaps of columns** on a hex grid (pitch 0.41: never one
  inside another), the tallest at the back; a heap holds **at most 7 columns** (9 in the pot) and
  past that grows upward. A bet is a short row along the rail, 4 columns a row. **My chips are
  the HUD's balance:** no heap is drawn in front of me; a pot I win flies to my hand.
- **Seats.** Each seat is a **brass medallion** (a monogram in Limelight over a dark disc with 24
  gold rays and a `gold-light` ring, until the portraits arrive) above a **brass plate** (1.60 ×
  0.40) with the name in Limelight and the stack or status under it, engraved. They stand on the
  rail turned to the camera, leaning back like a lectern so they never mirror the lamp; on my side
  of the table they step out onto the wood. On screen a plate is never narrower than 150 px on the
  desktop, 92 px on the phone. The acting seat's plate lights up; a folded seat dims (55%), an
  eliminated one goes dark. **A bot's plate is where it speaks:** its action is engraved for a
  moment with a knock of brass ("Aposta 120", "Aumenta 180", "Paga 40", "Passa", "Desiste",
  "Tempo esgotado" in the time-out red, "All-in"), its showdown hand name stays engraved until the
  next hand, its Coringa shows as "Curinga 7♦", and its chaos cards show as up to two small
  engraved card backs at the plate's right end.
- **Dealer kit and props.**
  - card box: black lacquer walls with brass caps, corner posts, band and foot, the deck's backs
    inside, standing on the felt (desktop: near the far rail; phone: against the left rail, beside
    the board's first card);
  - burn pile on the felt left of the board (the phone has no felt to spare: the burned card is
    tucked back under the box);
  - dealer disc: ivory `#f6efdc`, "D" in `#2a1a08`, rim `#b8922e`; SB and BB: bordeaux lacquer
    `#6b1020`, letters `gold-light`, rim `gold`; on the phone they ride on top of the blind's bet;
  - **brass hourglass** for the turn (it replaces the gold ring): its sand runs out over the 30 s;
    it travels to the next player turning over in 0.42 s; under 5 s it trembles each second with a
    warning tick. Playing a chaos card turns it over to a full 30 s where it stands (the server
    restarts the turn, spec F2 §3.5; the mockup only pauses it while the card plays). Desktop: on
    the leather beside the acting plate (mine: right of my cards). Phone: only on my turn; a bot's
    turn shows by its lit plate and the lamp;
  - a brass loupe (Carta espiã);
  - **desktop only**, at the edge of the light in the bottom corners: two rosewood side tables,
    an onyx ashtray with a cigarette in a long ebony and brass deco holder whose smoke rises in
    the light, and a cut-glass tumbler (real facets, refracting what is behind) with whisky and
    two ice cubes. No dust motes: on screen they read as insects.
- **Fitting: nothing touches anything on screen.** No object touches another as it appears on
  screen: cards, chip columns (with the height they hide behind them), the box, discs, the
  hourglass, plates and medallions, and brass words at the height they float. Every seat's spots
  (cards, heap, bet, hourglass, button, blind), the pot, the box, the burn pile and the active
  chaos cards come from a footprint search over the felt, for six seats on the desktop (the right
  side mirrors the left) and for the phone (measured at a 390 × 795 table). Brass words look for
  free felt near their speaker and shrink before they move. A fit test runs the full table (every
  seat with chips, bet and cards, board, pot, discs, the hourglass at each seat, open hands, the
  full fan of active chaos cards and my chaos cards) at the reference sizes and fails on any
  touch: the desktop at 1280 × 720, 1440 × 900 and 1920 × 1080; the phone at full screen
  (390 × 844, 412 × 915) and in the browser (360 × 740, 390 × 750, 412 × 780, 390 × 664, 360 × 700).
  A plate or medallion stands turned to the camera, so on the felt it hides 1/sin(elevation) more
  depth than its width.
- **Desktop layout** (reference 1440 × 900): the oval centred with up to six seats on its rim, me
  at the bottom, my two cards lying on the near felt; board in the middle (five spots 0.68 apart),
  the pot between the board and my cards, the active chaos cards beside the pot, my chaos cards on
  the felt left of my hand. The chaos cartouche at the top centre (470 px); the action bar of
  brass and lacquer plates across the bottom (HUD, below).
- **Phone layout** (tested at the sizes above): **felt edge to edge**, the leather as the
  screen's frame. The cartouche on top over the felt; the others in **2 + 1 + 2** (two on each
  long side, one at the top; fewer players keep the same slots: 2 → top, 3 → the two high sides,
  4 → low sides and top, 5 → the four sides); board and pot in the middle with a free band for
  brass words. **The cards everyone reads draw large:** the board at 1.35 times (about 47 px wide
  on a 390 px phone; 0.89 apart, a little right of the middle so the box stands clear against the
  left rail), the two cards a seat shows at 1.15 times; the active chaos cards under the board's
  right end. My cards large at the bottom with the balance and "Sua vez" on the left, and my
  chaos cards standing between the balance and my cards; the action bar at the foot. On a short
  screen the top seat's medallion can sit under the cartouche; its plate (name and chips) stays
  in view.
- **Chaos as objects** (personal cards, no announcement, spec F2 §3.5). A played card flies from
  the player's hand or plate to the middle (a full turn, 0.5 s), slams with a boom, throws mint
  light on the felt and mint sparks; several fan out beside the pot in up to 3 places, and from the
  4th they stack on the 3rd. The cartouche lights with the names and whose they are ("Coringa
  (você, A Rocha)"); on the phone the name also lands in brass in the middle band. With no card
  active: "Sem caos ativo" / "Cada jogador tem suas cartas de caos e pode jogá-las na sua vez",
  the rule in gold at 55% over lacquer; with chaos off, "Caos desligado" over "Poker clássico".
  - **Coringa:** mine burns in mint flame (1.3 s) into the jester; another's gives its card a mint
    flash and its plate reads "Curinga 7♦".
  - **Mão invertida:** the board cards spin end over end, the light comes from under the felt and
    the lamp drops to 55%; my hand's name carries "(invertida)" in mint.
  - **Carta espiã:** the brass loupe glides to the target; the spied card slides out beside its
    partner (never onto it) and opens only for the spy, under the glass.
  - **Três cartas:** the third card comes off the deck while the other two make room.
  - At the end of the hand the active cards leave like folded cards.
  - Tapping one of my chaos cards opens a chaos-ink box with "Guardar" and "Jogar a carta" (mint
    button). **Coringa and Espiã open the mint chooser:** a chaos-ink panel with a 1 px mint border
    (radius 10 px) under the cartouche ("Qual carta da mesa vira o seu curinga?", or the opponents
    in the hand), while the options on the table breathe in mint, each casting a soft mint light on
    the felt under it, and take a direct tap (the Coringa's board cards, the cards of the seats the
    Espiã may target). The time left is the bar's
    "Sua vez"; one opened from my hand has "Voltar". **The Coringa waits for the board**
    (wave 1 spec §11.3): before the flop it sits in my hand at 55% with no mint, its plate in the
    bar is disabled, and a tap says "O Coringa só vale com cartas na mesa"; an Espiã with a single
    opponent in the hand goes straight to them, with no chooser.
- **The wave 1 cards** (spec `2026-11-24-chaos-cards-wave-1-design.md` §5.2 and §11.3; mockup
  `poker-motor`, `wave1.js`, scenes `N-swap` to `N-wild-pre`; the owner chose each effect in a
  grill on 03/12/2026 and pre-approved the mockup the same day; built by plan
  `2026-12-03-poker-wave1-table`). Each card is revealed like the first four (the flight, the
  slam, the fan), then its effect runs. The faces carry line figures like the first four: two
  cards with arrows (Troca), a card with a UV flame (Queima), a chip stack tied with a bow
  (Mordaça), a back with an eye (Raio-X), posts with a net over chips (Rede), deco treads with a
  card and an arrow (Degrau). The poker's card atlas grows to 9 × 8 cells. The
  improved look is the next bullet's.
  - **Troca:** mine opens the mint chooser "Escolha a carta que sai" over my two cards (each takes
    a direct tap). The card that goes turns face down and slides to the burn pile (0.42 s, arc
    0.25; on the phone it tucks under the card box and fades in 0.25 s); the deck's next card
    leaves the box face down (from 0.35 s), lifts 0.25 over my place, turns up and lands (0.3 s)
    with a small slam. Another's swaps face down in its place and its plate says "Trocou".
  - **Queima:** the next board card leaves the box face down for the burn pile (0.45 s, arc 0.3,
    askew 0.42 rad), its edges singe in from 0.3 s (0.7 s) and keep a thin mint line (0.45) until
    the hand ends, so the burns stay countable. On the desktop the pile lies 0.18 toward the felt's
    edge from the street's burns (a large bet of the seat beside them reaches that far), each card
    0.003 higher; on the phone it lies under the card box, a corner showing below its front
    (−0.25, −0.38 from the box). Both are set where nothing touches them at any size (`fit.test`).
  - **Raio-X:** the next board card slides half out of the box (0.55 s, `power2.out`): on the
    desktop to the box's left (−0.5, a 0.1 rad tilt), on the phone out of its front (0, −0.3),
    clear of the board and of the plates of a short phone. For me its back turns to **dark frosted
    glass** with the face's ink in mint behind it (0.6 s); for the others it stays a back with a
    mint rim (0.6). When the street deals it, it is the same card: the frost thins to a plain back
    (0.3 s) as it lands and turns. Queima after Raio-X burns the seen card from where it stands.
  - **Mordaça** goes with my bet: tapping it **arms** it (the card lifts 0.05, mint 0.85; its bar
    button is pressed). Armed, the call and raise plates turn mint and gain a second line, "Pagar
    40 / e travar", "Aumentar 120 / e travar"; a second tap disarms. As the action lands, a
    **ribbon of mint silk with a bow** drops onto the pot (from 0.25 above, 1.35 × on the desktop,
    1.45 × on the phone, scaling in from 1.35 × with `back.out(1.6)`, a chip clack at 0.42 s).
    While the cap holds, everyone's **Aumentar goes dim gold with an engraved padlock** ("Aumentar:
    travado pela Mordaça em 120" for screen readers) and the cartouche says "Teto 120: ninguém
    aumenta nesta rodada". When the betting round ends the ribbon lifts 0.3 and fades (0.45 s).
    A bot's plate says "Travou".
  - **Rede:** a net of ivory silk (a diamond mesh with a faint mint light, folded over a brass
    bar) stands by its owner's cards (rising from under the felt, 0.45 s, `back.out(2.2)`): mine
    left of my cards on the desktop (1.15 ×) and on the felt above them, right, on the phone
    (1.42 ×); another's small beside its cards (0.8 ×, 0.62 × on the phone). Every spot, a seat's
    net and its step each at their own (a seat holds one of each), is swept over every seat
    count, button, hourglass and screen size so that nothing touches it (`place.ts` `SPOT`). A
    **mint pill by my balance** says what it would give back now ("Rede · 90"), popping as it
    grows. On a lost showdown, before the pots: the chips fly from the pot to the owner, my pill
    turns solid mint with what came back, a bot's plate says "Rede +120".
  - **Degrau:** three brass treads stand by the owner's cards (mine right of them on the desktop at
    1.45 ×, above them, left, on the phone at 1.79 ×; another's 0.95 ×, 0.67 × on the phone, as the
    net). At the showdown, mine: my hand's name in brass ("Par") lands on the free felt beside my
    cards (both names as one block, where nothing else is), **a mint line strikes it** (0.32 s),
    the stepped name ("Dois pares") rises above it in mint brass (0.55 s, `back.out(1.8)`), and
    my five cards rise to the step's top tread (0.35 s, 50 ms apart). Against a real hand of that category **the step sinks** into the felt (0.7 s),
    the stepped name falls back and fades, the strike clears and the cards settle. Another's
    plate says "Par › Dois pares" (then "Par" if it sank).
  - Every object leaves with its card at the end of the hand (0.5 s fade); none moves at rest.
- **A run's improved cards ("+")** (mockup `poker-motor`, group "Melhoradas"; only a run deals them, so
  a room's atlas does not paint them: a run's is 11 × 8 cells, theirs from cell 76). The face has a gold
  filet, a "+" by the name and the improvement's two lines; the chaos back has the filet and a "+" in two
  corners. The name says "Troca+" everywhere (bar, sheet, cartouche, live region), and the sheet adds
  "Melhorada: ..." in mint after the rule. A rival's hidden improved card keeps the plain back: the back
  tells nothing. What each does on the table:
  - **Troca+:** no chooser; both of my cards go, one after the other. Another's plate: "Trocou todas".
  - **Queima+:** two singed cards in the pile. **Mordaça+:** the plate says "Travou a mão".
  - **Raio-X+ and Três cartas+:** two cards half out of the box, a step of 0.3 apart, so the corner with
    each one's index shows. The deck gives them in that order, to the board or to whoever draws next.
    With a Três cartas+ they also take a tap: the panel "Qual das duas você fica?" opens by itself, with
    no "Voltar"; the kept one joins my hand and the other goes to the pile, face down.
  - **Espiã+:** both cards turn up for the spy; the loupe rests by their lower edge, both indexes in sight.
  - **Coringa+:** the panel asks twice ("Com 5 de copas, qual mais?"; "Voltar" goes to the first). Both
    burn into jokers for me; another's plate names the two ("Curingas 5♥ 2♠").
  - **Mão invertida+:** the light from below comes up again as the next hand is dealt, and the cartouche
    says the rule there too, with nobody's name.
- **My win: the hand gives the signature, the pot gives the volume.** The five cards of the
  winning hand (the server's `shown[].best`, a wild counting as the card it stands for) **light up
  where they are** (they rise a little and gild one by one, 70 ms apart; the rest step back into
  the dark); no card passes over another. The signature acts on the cards that make the rank (the
  arc links the pair, the blows strike the three).

  | Hand | Signature |
  |---|---|
  | no showdown | the pot bursts with sparks and flies to me |
  | high card | the card catches the light |
  | pair / two pair | a run of gold light arcs over the felt from one card to its twin (two arcs, the second stronger) |
  | trips | three blows, each card catching the light, gold leaf |
  | straight | the light runs along the five in order, a rising note on each, then a chord |
  | flush | the five light in turn and the suit burns into the felt (only its edge glowing as embers, cooling) |
  | full house / quads | the cards catch the light one by one, blows (quads: a ring of force over the felt and a hit stop), fanfare, gold leaf |
  | straight flush, royal, five of a kind | the room dims, a spotlight on the hand, the light runs twice, a gong, a rain of gold leaf |

  Then **the pot runs first**: it bursts into a fountain of chips that rains onto my hand while the
  **balance counts up** with coin ticks; only then does the hand's name land in brass where the pot
  stood (larger for higher rungs; the ceremony alloy from straight flush up). "+N" lands on the open
  felt right of the board (desktop) or beside the balance (phone). **The volume** grows with the pot
  in big blinds (capped at 200): chips in the fountain 16 to 60, gold leaf, shake, the length of the
  count. Layers: "Dobrou!" (gold leaf burst, fanfare), "Eliminou X" (gong) and **win streaks**: the
  pill "N seguidas" in the HUD and, from the second, a climbing arpeggio, more gold leaf and the
  camera leaning in a little. Another's win: its plate pops, the chips fly to its heap, "+N" lands
  near it.
- **Showdown suspense.** The hourglass leaves the table, the camera leans in (desktop 5%, phone
  1.5%) under a rising sound, the hands open one at a time, card by card (0.17 s apart), each
  slamming; if my hand is live, two heartbeats before the last; a pause; then the result. **My
  hand's name shows only in the result**, never during the hand.
- **Impacts.**
  - deal and streets: the flop lands face down, fans and turns where it lies, card by card, each
    slamming on the felt; turn and river turn with weight; a river with my hand live leans in, two
    heartbeats, a peek, then the turn;
  - bets land with a thud, a dent ring in the nap and dust, harder the bigger; each call stamps in
    brass over free felt by its speaker (a bot's on its plate), sized by what it costs relative to
    the pot; a pot-sized raise adds a camera punch and a low boom;
  - check: two knocks, two dent rings; fold: the cards are tossed a little forward and fade;
  - an uncalled bet (an all-in called for less, say) flies back to its owner before the pots are
    paid, so the pot that runs to the winner holds only what was won;
  - all-in: the camera leans in, a low swell, "All-in" in brass with a ripple, and a 70 ms hit
    stop when the chips land; an all-in run-out rocks each missing card (0.64 s turn, 1.44 s river)
    under heartbeats before it turns.
- **Ceremonies at the end of the match.**
  - **Victory:** the room dims, the button, the blinds and the hourglass leave the table, a
    spotlight on my seat, the lamp leans to me, brighter and warmer; "Vitória" lands letter by
    letter (0.16 s apart) in ceremony brass, a gong, a fanfare, a rain of gold leaf. Then the room's
    victory screen comes over the table (it waits for the ceremony; after poker it throws no confetti
    and lights no fire aura), and the table's plates give way
    to "Revanche" (the host) and "Voltar à sala" (the table covers the room's podium).
  - **Defeat:** the lamp cools to (0.70, 0.80, 1.0) at 55%, the colour drains to 55% in 1.6 s, a
    cooling sound, "Fora em Nº" lands slowly and quietly in plain brass on free felt (the place is
    1 plus the seats still in; seats knocked out together share it). When the match goes on without
    me, the light and the colour come back once the word has left; at the match's end they stay,
    and the plates give way to "Revanche" and "Voltar à sala". A loss when the hands run out says
    "Terminou em Nº".
- **Sound** (`audio.js`). Recorded Kenney samples (CC0) for cards and chips (shuffle, slide,
  place, shove, fan, chip lay, chips handle and collide) and synthesized effects: knock, card slam,
  thud, brass stamp, boom, ticks and pings, chord, arpeggio (streak), fanfare, gong, heartbeat,
  riser, swell, whoosh, sparkle, leaf, flame, lens, sand (hourglass), warning tick, cool, coin.
- **HUD** (DOM over the canvas, Limelight for names and amounts, Josefin Sans for what is read):
  - the chaos cartouche (§4), 470 px on the desktop, full width with a one-line description on the
    phone;
  - my corner: the balance (Limelight 2.1rem, 1.5rem on the phone, `gold-light`, tabular, counts
    up when I win), my hand's name at the result, the "N seguidas" pill, "Pote X · Blinds a/b";
  - "Sua vez N" in a lacquer pill with a `gold-light` rule, `danger` under 5 s (the server's
    seconds); my turn waits at most 1.5 s behind the staging, except the end of a hand I played to
    the end (my showdown, my win), which plays in full before the next deal lands at once;
  - the table's corner (top right): "Mão N de 30" and the pause button; on the phone they stack,
    and the cartouche leaves them room;
  - the HUD follows the view the table shows, never the newest one: the balance, the pot and my
    hand's name never run ahead of the staging;
  - the action bar of brass and lacquer plates: Desistir (danger), Passar or Pagar X, ½ pote,
    Pote, All-in, the slider (150 px) and Aumentar para X (gold leaf, `#fff0b8` → `#e2c065` →
    `#c9a23c` → `#9a7826`, border `#7a5a14`; "Apostar X" when nobody has bet). Plates are pills at
    least 46 px tall with a 1 px `gold` border over lacquer (`#13211a` → `#070d0a`) and a hard drop
    (`0 3px 0` black 55%). On the phone: Desistir, Pagar and Aumentar in one row (1fr 1fr 1.25fr),
    the sizing row above it on my turn. When I am all-in the bar says "All-in" and drops the sizing
    and Aumentar;
  - table gestures on top, only on my decision with nothing paused and no panel open: drag my
    balance (my pile is the HUD's balance) up onto the felt to raise; the further up, the bigger
    (`lerp(min, max, u²)` in small blinds, armed past 0.6 world units), a short stack of chips
    following the finger and a pill with "Arraste para a mesa", then "Aumentar para X" or
    "Apostar X"; throw my cards to the middle to fold ("Solte para desistir"; with nothing to pay
    they come back and the table says "Passar é grátis: toque duas vezes na mesa"); double tap the
    felt to check ("Para continuar, pague X" when there is something to pay). My cards turn up by
    themselves; holding them lifts them 0.12 and tilts them toward the lamp, on any turn;
  - a tap on the felt while the decision is not mine finishes the staging at once (a tap on the
    HUD never does);
  - what can be tapped on the canvas carries a transparent target over it (the board cards in a
    Coringa choice, the seats in an Espiã choice, my chaos cards on the phone's felt) for touch,
    out of the tab order: the keyboard and the screen readers reach the same actions through the
    chooser and the plates (on the phone the chaos cards' buttons stay, visually hidden). My hand
    carries a passive marker the touch passes through;
  - veils: "Preparando a mesa…" while the art bakes; without WebGL 2, "Este navegador não consegue
    desenhar a mesa (WebGL 2 desligado)" with "Recarregar" (no flat table);
  - the mockup's panels ("Nova partida", the end) did not ship: a match starts from the room's form
    and ends with the room's victory screen and podium;
  - a polite live region says each action once; the seats, the board, my hand and the card I
    spied ("A 2ª carta de bia é 9 de ouros") are listed for screen readers.
- **At rest** (the live table; nothing under reduced motion or in the lite mode): the lamp holds
  still; the cigarette's smoke rises (desktop); a slow warm sheen crosses the brass plates; the
  hourglass runs for whoever acts; while the mint chooser is open, its options breathe.
- **Reduced motion:** brass words appear in place, hold and fade; no shake, punch, zoom, hit stop,
  ripple, flying chips, fountain, gold leaf or smoke; the hourglass and the counts jump to their
  values; numbers and names still show.
- **Lite mode** ("modo leve"): for software WebGL, or switched on when 180 frames in a row run
  slower than 22 fps. No MSAA, bloom, haze or smoke, a 1024 shadow map, still at the screen's
  resolution, at most 30 frames a second. No test runs in this mode (owner, 27/10/2026): the poker
  table's E2E run on the GPU (`PW_GPU=1`) and skip in CI. Tuning it belongs to the optimization
  stage (F6).

## 11. Mesa de xadrez

> **Status:** the ladder's queen and mate below, and "The match end", are the target: they ship
> with the chess match-end redo. Until then `main` throws confetti on my taking of the queen,
> turns the beaten army to sand and throws confetti on the mate (`scene/captures.ts`,
> `scene/ceremony.ts`), as recorded in the git history of this section.

Approved from the mockup `xadrez-motor`, played by the owner in six rounds (16 to 18/10/2026;
spec F3 §8, contract `.impeccable/surfaces/frontend-src-games-chess.md`). Code:
`frontend/src/games/chess/`.

- **An engine, not a page.** One WebGL2 canvas fills the screen while the match is on
  (`render/Renderer.ts`, three passes: the board and the table, the lit pieces, bloom and post).
  The pieces, the clock and the book are signed-distance models baked once in workers
  (`render/bake.worker.ts`) into normal, thickness, gold and occlusion textures, and lit every
  frame by a lamp that leans toward whoever plays. The render uses the screen's own density
  (phone up to 4x, desktop up to 2x); a slow device drops effects, never resolution. Without
  WebGL2, or when the browser would draw it on the CPU (no GPU: `failIfMajorPerformanceCaveat`),
  the same view plays on a flat board (`FlatBoard.tsx`) with the same plates, running clocks and
  the score book written as text beside it (`BookText.tsx`; on the phone, behind "Jogadas"). The
  phone's book is that text on both tables, a page that scrolls (on a canvas, Safari stretched it over the
  way out); the desktop's 3D table carries it for screen readers.
- **Materials.** Board of brushed old gold and mirror green lacquer, in a carved black lacquer
  frame with a brass filet, brass corner caps and coordinates engraved on brass plates. White
  is milky crystal, black is obsidian, each with gold collars and only a short sheen at its base.
  The table is dark rosewood under lacquer. The clock is bordeaux lacquer and brass with black
  glass displays; the score book is open leather with the ink bent on its pages.
- **Composition.** Desktop: the board centred with its whole frame, the book on the left, the
  clock turned 20° on the right with the captured pieces lying before it, one per kind with a
  round brass "×N" badge on the piece's own corner; the chaos cartouche at the top; the plates
  above and below the board. Phone: each thing in its own band and nothing over the board (the
  cartouche and the corner's buttons, the other side's plate, its captures, the board, mine, my
  plate with my clock, the actions); the board fills the width with a 4 px margin and may run up
  to 15% deeper into spare height; the book opens full screen from "Jogadas".
- **Plates and words.** Limelight for names, clocks and stamps; Josefin Sans for everything
  read. "Branco"/"Preto" name the sides; the other side's chaos cards show as backs.
- **Moves.** The touched square decides; a second tap puts the piece down; legal moves are
  dots drawn above the pieces and the fog; drag works with finger and mouse; every square is a
  button for the keyboard, named with its piece, "selecionada" and "lance possível". A move
  lifts, travels and lands with weight; the clock jolts and its button slams; the move is inked
  in the book.
- **The ladder.** A pawn flies to the tray; a minor piece or a rook breaks as glass with a hit
  stop; check stamps over the king; my taking of the queen explodes with its crown, a gold sweep,
  gold leaf and "Dama!"; checkmate is a scene (dark room, spotlight, heartbeats, the king cracks
  and bursts in slow motion, then the beaten army shatters in a wave from the king outward, the
  nearest piece first, each one cracking, then bursting into glass; no sand). My own losses break
  too, without celebration.
- **The match end** (the kit of §6, "Matter and light"). **My win:** the room goes black but for
  rays of light in the smoke, "Xeque-mate" lands letter by letter in cast brass (bright gold
  alloy), and gold leaf is thrown from the two near corners and rains from above, with a fanfare.
  **My loss:** the lamp goes cold and dim, the colour drains, the letters land in dark copper,
  nothing falls.
- **Terrain is matter.** Lava is a crater with a charred rim, glowing seams, bubbles, heat haze
  and orange light on the pieces near it; Ice is a thick slab with cold mist, and the piece it
  holds frosts over; the Fog covers the other side's half under the pieces, and each of my
  pieces keeps its square clear. Announced terrain is marked on its squares one turn ahead.
- **The ten cards** (rules version 11, spec wave 1 §12; mockup `xadrez-motor`, `cards.js`,
  `index.html`, `cards/`; approved 24/12/2026). **Status:** built, in every chess room. Code:
  `cards/` (the plaques, the rule, the chooser, the stage, the cartouche) and `scene/` (what they do
  to the board).
  - **My cards are plaques.** Each is a lacquer plaque (ultraviolet, `plaque-chaos`; bordeaux and
    gold for a legendary, `plaque-legend`) with the card's **modelled and rendered figure**
    standing out of its top edge and the name in Limelight under it. Never a line icon on a flat
    box. Plaques and keys are nine-slice images (`border-image` 84 and 52 px of the source), so
    any width keeps its corners. A card that cannot be played dims (0.7, its figure 0.74) and
    still opens. Three fit side by side at 360 px.

    | | phone | short phone (≤ 760 px) | desktop |
    |---|---|---|---|
    | plaque height | 92 px | 62 px | 84 px |
    | figure, 2 cards / 3 cards | 80 / 74 px | 50 / 50 px | 82 / 66 px |
    | name, 2 cards / 3 cards | 1.05 / 0.9 rem | 0.95 / 0.86 rem | 1 / 0.9 rem |
    | playing it | tap opens the rule, the rule plays it | the same | the name opens the rule, a mint key plays it |

  - **The cartouche has room for its words.** On the phone the pause is its sign beside Jogadas, and
    in "name: card" a long name is the one cut, never the card's. On the desktop my plate and the
    match's buttons stay on one line, so my cards never leave the screen.
  - **The whole rule, any time.** A chaos panel with the painted card on the left and the name,
    rarity, full rule, why it cannot be played now (gold), Jogar and Voltar on the right. On the
    phone it opens just above the plaques. From 1200 px wide it opens beside the board, under the
    clock, and covers no square.
  - **The card's face** (330 × 480): chaos ink with a double mint rule (bordeaux with gold for a
    legendary), a pool of light, the figure at 224 px, the name up to 50 px in Limelight, the short
    line at 24 px. It is the same face in the panel and on the stage.
  - **Choosing on the board.** The board darkens but for the squares or pieces that count; the
    suggestion is already marked; a tap takes or puts one. The bar under the board says
    "Lava · 4 de 4" with Confirmar and Cancelar; Confirmar stays dim while the choice is short or
    would leave me no move, and the bar says which. For Metamorfose, three plaques name the
    offers, and a tap shows the new piece on its square before Confirmar.
  - **The other side's card** flies from the backs beside its name, turns, stands 232 × 337 px
    (200 × 291 on a short phone) for about 1 s and gives way to the effect; a tap skips it.
  - **A legendary recolours the board.** Pressa: the green squares go bordeaux and the gold ones
    warm brass, the clock's colours, in a wave from the side of whoever played, with a bright
    front; it lasts both moves and flows back. Each future legendary brings its own two colours.
  - **Marks are matter, and count.** Escudo: brass plates rise from the base and close round the
    body with mint light in the seams and the head free; one plate cracks when one reply is left;
    they burst at the end or on a check. Muralha: a low wall of dark dressed stone with brass
    filets and three merlons, lower than a pawn, one more crack each turn, then it crumbles;
    announced by the table, its square shows the joints. Coroação: a thin brass crown let into
    every square of both ranks, a cut when announced, lit mint when live, dimmer each turn. A
    piece changed for a time: its gold turns mint and its base steps light up, one for each turn
    left. A piece on live lava smoulders until its owner's turn, then burns.
  - **New pieces** are a knight's head wearing the other piece's top: the Chanceler the rook's
    battlements, the Arcebispo the bishop's mitre, the Amazona the queen's gold crown on a taller
    body.
  - **Mate that a wall can stop:** the cartouche says "Só a Muralha salva" and "Um muro entre o
    rei e o ataque", and the Muralha is the only lit plaque. The mate scene waits for its answer.
  - **A new card needs no design work beyond its figure.** The plaque, the panel, the face, the
    chooser, the stage, the cartouche and the plate's mark are drawn from the card's own data. A
    card without a staging of its own gets the common one: the card on the stage, then mint light
    on the squares and pieces it marks, with the chaos sound. Figures are modelled with the studio
    in `tools/card-art/` (Blender, one function per card, the same lamp, lens and materials for
    all) and shipped as 512 px webp with their own shadow, under 64 KB each.
- **A run's improved cards ("+")** (only a run deals them). The name says "Lava+" everywhere: plaque, rule,
  cartouche, the player's plate, the other side's card on the stage, the score book and each square's label.
  The face's line is what the improvement gives; the rule adds "Melhorada: ..." in mint after the card's own.
  Where the table says what a card does, it says what it does now ("Peões promovem na 5ª fileira"): a card
  whose own line the improvement makes untrue has a `line_up`. On the board nothing new is drawn: six squares
  of Lava or Gelo, three walls, the crowns one rank nearer than usual, plates for three replies. A piece
  changed for five turns keeps its three steps lit until three are left; a tap says how many.
  - **Metamorfose+:** four offers. On the desktop, four plaques in the row; on the phone, two rows of two, each
    with the piece on one line and its new form and turns on the next. In a low window they go down toward
    Confirmar, so my first rank stays in sight.
  - **Pressa+:** the second move's cartouche says "Pode capturar, mas sem dar xeque; ou encerre a vez".
- **The end.** The result, the review (White's winning chance as a gold line over the 50% rule,
  up to four key moments, the marks ?? ? ! beside the moves) and "✓ partida verificada" are
  written in the book.
- **Reduced motion.** No travel, shake, hit stop, shards or particles; terrain, walls and armour
  appear in place, the recolour is a cut, the other side's card is a still for 1 s; the result and
  the values still show.

## 12. Mesa de 21 (celular)

> **Status:** shipped on 18/11/2026 (plan `2026-11-09-blackjack-engine-table`, PRs #116 to #127):
> a phone that draws WebGL 2 plays every 21 room on this table; the desktop and a phone without
> WebGL 2 keep the DOM table `BlackjackTable.tsx` (§4 to §6). The owner played the phone mockup
> `21-motor` and approved it on 09/11/2026 ("gostei", then "gostei, ta bom"), then played the built
> table on the phone and approved it on 18/11/2026 ("gostei"). Where the build
> differs from the mockup, the text below says what shipped. Later: F6 measures the frame time
> on phones (60 fps is its goal, as for the poker); F7 is followed by the desktop engine table.
> **Phone only:** the table is chosen by the poker's phone query,
> `(max-width: 699px), (max-aspect-ratio: 3/4)`. The desktop keeps the DOM 21 until after F7.
> **The wave 1 cards** (spec `2026-11-24-chaos-cards-wave-1-design.md` §4): the owner chose each
> card's table effects in a grill (25 to 27/11/2026) and approved the mockup on 01/12/2026
> ("gostei, segue"); plan `2026-12-01-blackjack-wave1-table` built them. The upgraded cards' look
> is in the mockup too, but it ships with the run (F4), since rooms never deal upgrades.
> **The cards on my own turn** (rules version 10, spec §11.2): the owner closed the rules in a
> grill and approved the reworked phone mockup on 23/12/2026 ("ta bom"); plan
> `2026-12-23-blackjack-own-turn-cards` built it (PRs #185 onwards). Every 21 card is played from
> its player's hand on their own turn, so the scheduled events of the first builds are gone, and
> with them the third arc, the SEGURO tokens at rest, the champagne bucket, the warm lamp, the
> bell, the Render plate, the "Na próxima" pill and the closed fan of chaos backs.

Approved from the mockup `.superpowers/brainstorm/21-motor/`, built over eight composition
rounds from 04 to 09/11/2026 (contract `.impeccable/surfaces/frontend-src-games-blackjack.md`,
composition "Os círculos impressos"). Where the rounds overrule the contract, this section
follows the rounds. Code: `frontend/src/games/blackjack/` (`BlackjackEngineTable.tsx`, `hud/`,
`scene/`) on the tables' shared kit, `frontend/src/games/kit/`. Values below come from the mockup (`index.html` for the HUD, `table21.js` for the layout,
print, plates and poses, `play21.js` for the staging, the ladder, chaos and input, `bj.js` for
the rules and the words, `render.js` and `art.js` for the kit and its changes).

- **The poker's kit, seen from straight above.** The same WebGL2 engine, house and materials as
  §10 (felt, bordeaux leather, brass, the lamp at the phone's height and strength, Kenney samples,
  GSAP). The camera looks **straight down (90°)**, not tilted, so every card reads the same and
  the crupiê's cards read as clearly as mine. An orthographic camera cannot show height, so
  **height reads as scale**: a card in the air grows by 32% of its lift, a chip by 25 to 30%, a
  brass word by 45% as it drops.
- **The kit's changes for a top-down table** (in the 21's `render.js` and `art.js`):
  - the lamp's highlights are capped (`uSpecK` 0.35) and its mirrored spot in the room
    reflection drops to 2%, so flat faces never mirror the lamp into the camera;
  - cards: a soft sheen capped at 0.05, the room reflection at 0.06 (poker 0.3); a dimmed card
    darkens by a squared factor (`max(0.06, 1 + 1.6·light)²`), since ivory runs hot from above;
  - brass: the polished brass's lamp highlight is capped at 0.9; the cast brass letters' key
    light, room and lamp sheen drop to 22% from above, and they are clamped by their brightest
    channel, so they never bloom and keep their hue; the medallions' glass coat takes the lamp up
    to 2.5 and its highlight caps at 0.06;
  - a winning card takes a gold tint as its gold rises past 0.45 (toward (1.0, 0.8, 0.46));
  - a negative card burn is the **cursed scorch**: a ragged dark rim eats in from the edge with
    a mint glowing front;
  - smoke has a mint term, so chaos smoke carries its own faint mint light;
  - the deck is a **casino deck with a jumbo index** (`CARD_JUMBO`): the rank in Josefin Sans
    700 at about a third of the card in the top left and (turned) bottom right corners, its suit
    under it; the other two corners carry a large pip (the ace's ringed in gold) or half the deco
    court in a gold frame. A small card still reads at a glance. The poker's deck is unchanged;
  - the brass **"SEGURO" token** (bust insurance): a brass disc, a mint ring, a large "S" in
    Limelight and "SEGURO" in Josefin Sans cut in;
  - the 21's chaos card faces (`CHAOS21`) on the chaos back: Limite móvel (a dial with its needle
    between 19 and 25), Amaldiçoada (a card with a flame rising from it), Dealer bêbado (a tumbler
    with its whisky line and two cubes), Seguro (the token's ring and S).
- **Layout.** A vertical flow made for a phone in a browser. Sizes are in px of a 390 px wide
  stage (a wider phone scales by `width / 390`); the layout lerps between **two reference sizes,
  390 × 633 (the owner's in-app browser) and 390 × 844**, by `t = (H − 633) / 211`, clamped.
  Always check both.

  | | 390 × 633 | 390 × 844 |
  |---|---|---|
  | crupiê's box, top to bottom | 70 to 156 | 92 to 236 |
  | crupiê's plate and medallion row | 170 | 254 |
  | gold arc (its lowest point) | 204 | 306 |
  | second arc | 224 | 336 |
  | the others' zone starts | 248 | 387 |
  | middle stage's top | 262 | 401 |
  | my cards' centre | 521 | 708 |
  | the bar's top | 567 | 778 |
  | card scale: crupiê / others / middle stage / mine | 1.25 / 1.3 / 1.19 / 1.45 | 1.45 / 1.5 / 1.28 / 1.6 |
  | card width in px (the same order) | 43 / 45 / 41 / 50 | 50 / 52 / 44 / 55 |

  A card at scale 1 is 0.62 × 0.87 world units, 34.5 × 48.5 px. The felt fills the screen with
  the leather at its sides (superellipse, exponent 5, half-width 3.0; the screen spans ±3.5).
  Nothing is drawn over the felt but the HUD: the cartouche, the corner, the pill, the balance,
  the bar and the panel of a card I read.
- **The felt print is the layout.** Gold ink laid into the nap (it takes the fibres' light), drawn
  once per rule set:
  - the **CRUPIÊ box**: a rounded rectangle (line 0.03, radius 0.18 world units) from x 146 to 296
    px, "CRUPIÊ" in Limelight (0.25 units, 14 px) on its top edge with the line broken behind it.
    When three left seats fit under the arcs (from 390 × 921), or when two or fewer sit on the
    left, the box starts at 56 px;
  - **two arcs** bowing toward me, letter by letter in Limelight with 16% spacing (a longer rule
    shrinks to the house line's span): the first (radius 5.6, 12 to 15 px letters) "BLACKJACK PAGA
    3 PARA 2", the second (radius 6.4, 10 to 12 px) "O DEALER PARA EM 17";
  - **my circle** on the right of my cards: a ring and a fine inner ring (radius 28 to 33 px);
  - a collective card that changes a rule reprints its line in **mint light** ("LIMITE 19 · SEM
    BLACKJACK", "O DEALER PEDE ATÉ 18", "O DEALER PARA NO 15", "O DEALER PARA EM 15" or "EM 21").
    Mint letters shine with their own light, no halo;
  - **the line burns into the new one**: the old print is kept (`setPrint(…, burn)`) and over 1.8 s
    (`printMix`, `power1.inOut`) a ragged front burns the old letters away, orange embers along
    the front, mint flaring where the new letters show; embers rise from points along the changed
    arc and a flame sounds. The way back to the house rule burns the same way.
- **The crupiê** (the house; no person):
  - its cards in the box, centred, spread a card's width plus 0.08 apart, closing up to fit; the
    hole card lies face down;
  - its **brass plate** under the box (0.86 of a plate, about 79 px) says "Crupiê" with its total
    under it (the up card's total, "Blackjack", "Para · 18", "Estourou · 24"); it lights while the
    crupiê acts and dims when it busts;
  - its **house medallion** (the "C") left of the plate (0.62 of a medallion); under Limite móvel
    it becomes **the dial** (below);
  - the **shoe**: black lacquer, right of the box at (330, box top + 40), turned −0.32 rad; every
    card leaves from it face down at 0.85;
  - the **whisky glass** at (315, box bottom + 15) while the dealer is drunk;
  - the **bank** spot at the box's top centre, where lost chips fly and pay comes from.
- **The others' seats.** Up to five others (bots or friends): three down the left, two down the
  right, each turned 90° toward the middle. With fewer seats (spec §5.3), 4 others sit 2 + 2, 3
  sit 2 + 1, 2 sit 1 + 1 and 1 sits on the left, each place at the full table's height from the
  top of the zone.
  - **The name row:** a straight, horizontal row over its cards: the medallion at the screen's
    side (0.56 of a medallion, each player's tone), then the name tag (a brass plate, 0.8 to 0.9
    of a plate, about 74 to 83 px) with the name over the status. The tag's right end engraves its
    chaos cards as small card backs. The tag is **where a seat speaks**.
  - **The cards** are turned 90° toward the seat, about half of each under the leather at the
    screen's edge, each lying half over the next so every jumbo corner shows. The left side
    reads top to bottom (newest lowest), the right bottom to top (newest just under its tag). A
    long hand closes up. A split's second hand steps 0.24 units in from the edge, two steps apart.
    A doubled card turns 0.5 rad off the column.
    On its turn a split lies on the middle stage instead, between the side columns; three or four
    hands take one row or two (0.16 units apart), whichever keeps the cards larger over my hands
    (33 px wide with room, 21 px at the least: eighteen cards in four hands at 390 × 633).
  - **Placing them:** at both reference sizes the first left seat (Davi, third base) sits beside
    the crupiê's box (from y 66 to 88 down to the zone's top); the other two left seats share the
    rest down to my cards; the right two end 44 px above my cards, leaving room for the pill.
  - **Play order** round the U: first base on the crupiê's left (the screen's right: O Maníaco,
    then O Pescador), me, then Bia, A Rocha, Davi.
  - **State:** the acting seat's medallion (0.75) and tag (0.9 × 0.75 = 0.675) light up; that is the only mark of
    the turn besides the pill. **No light on the felt marks a turn** (owner, 09/11/2026). A seat out
    of chips dims to 60% and reads "Fora"; a seat that lost dims 25% at settlement; busted cards
    step back into the dark (light −0.4).
- **My place.** My cards whole and face up at the foot, centred at x 225 px (a two-card hand's
  first card at about x 197), a card's width plus 0.12 apart (closing up to end by x 298), my circle right of them (x 326), my chaos cards left
  of them (x 120). A split shows two hands at 0.8 of my scale, centred at x 186 and 262, each under
  a small plate "Mão 1" / "Mão 2" with its total; the hand in play rises 0.06 and lights (0.32), the
  other steps back (−0.05). With a double, the bet moves 0.2 left of the circle's centre and the
  second stack stands 0.21 right of it, 0.41 apart.
- **The chip tray** (bets open only): on my rail at the bar's left, four piles of five clay chips
  (§10's colours) at 1.8 times, 5, 25, 100 and 500 at x 27, 70, 113 and 156 px, 31 px above the
  stage's foot. A pile shows only while my balance covers it; a tap (25 px radius) pops it 12% and
  tosses one chip.
- **HUD** (DOM over the canvas, as §10):
  - **the cartouche** top left (8 px from the top, 10 px from the left, 112 px from the right for
    the corner): §4's hexagon in chaos ink with its mint rule, padding 4 px 22 px 14 px, the name in
    Limelight mint 1rem, one line of description in Josefin `chaos-text` 0.76rem. It names the
    collective rules in play and who played them. With none it is lacquer at 86% with a gold rule
    at 55%: "Rodada 7 de 10" / "A mesa joga as regras da casa" in
    `ivory-dim`. A rule that starts makes it fire (1.1 s: scale 0.9, 1.08, then 1, brighter);
  - **short messages** take the cartouche's second line in `gold-light` for 2.8 s and never cover
    the seats ("Carta marcada para Bia", "Seguro: a carta voltou ao sapato", "Draft: quem vencer
    leva Seguro", "Saldo curto para essa ficha", "Bia joga Rodada de gala");
  - **the corner** top right: "Rodada N de M" (Josefin 700, 0.82rem, `ivory-dim`) over "Pausar"
    (a plate, 44 px tall: the mockup's 40 px rises to the 44 px floor of §5 and §9);
  - **my balance** in Limelight 1.5rem `gold-light` (from 100.000 on it shrinks to stay
    74 px wide, clear of my chaos cards), tabular, at the bar's left 26 px over it, with
    "Aposta 100 · mín. 10" under it in betting, then "Aposta 100" / "Você tem 18/8", or "Mão 1 18" /
    "Mão 2 X" when split (0.75rem). A gain flashes beside it ("+150", "−100" in `danger`, Limelight
    1.15rem) and fades after 1.6 s; the count pops the number 12% and ticks coins;
  - **the pill** (a lacquer pill with a `gold-light` rule, 0.8rem) on the right, 6 px over my cards
    (12 px higher when split): "Apostas 20", "Sua vez 30" (`danger` with a warning tick from 5 s),
    "Seguro? 30", "Vez de Bia", "Crupiê espia", "Vez do crupiê", "Mão cheia: descarte uma". It
    hides while my chaos cards are open or a card is read;
  - **the bar** at the foot (8 px from the sides and the bottom), one row of plates in equal
    columns, 6 px apart. Plates are §10's: pills at least 46 px tall, a 1 px `gold` border over
    lacquer (`#13211a` → `#070d0a`), Josefin 700 at 0.82rem, Limelight for amounts; Pedir and Apostar
    in gold leaf, Limpar and Deixar in bordeaux (`danger`), Usar seguro in mint. The bar's empty room is felt: taps pass through to the table. Modes:

    | Mode | Plates |
    |---|---|
    | bet | Repetir (while the circle is empty) or Limpar (once there is a bet), Apostar N (disabled under 10); they start 178 px from the left, leaving the tray, at 1 : 1.45 |
    | play | Dividir (only on a pair I can split, or any two cards after my Divisão livre), Dobrar (only on two cards), Parar, Pedir |
    | wait | the play plates at 42%, the gold leaf desaturated |
    | insure | Deixar, Usar seguro (the server's 30 s; its time-out lets the bust stand) |
- **Gestures** (casino signals on top of the bar; only on my decision):
  - **double tap the felt = Pedir** (two taps under 320 ms each, within 340 ms and 44 px), with a
    knock;
  - **swipe sideways over my hand = Parar** (55 px across, under 45 px up or down), with a whoosh;
  - **drag my stack from the circle = Dobrar**, dropped onto my pair = Dividir; armed past 40 px,
    with a label "Dobrar", "Dividir ou dobrar" or "Dividir" over the finger;
  - betting: tap a tray pile to toss one chip; drag my stack off the circle to take the bet back
    ("Tirar a aposta", then "Solte para tirar");
  - keys: H = Pedir, S = Parar, D = Dobrar. P pauses, the room's key (main spec §6), so the
    mockup's P = Pedir and Escape = pause did not ship.
- **Staging** (GSAP timelines; a new scene drops the one running):
  - **bets** (20 s): the bots' bets land over the first seconds, each tag saying "Aposta 25". A
    tossed chip flies an arc (0.4 s, 0.85 high, spinning), clacks, hops once, hops smaller and
    settles on the stack. **No 500 ceiling**: chips add up to my balance (owner, 09/11/2026). Limpar
    sends every chip back to the balance. At deadline − 1.5 s the chips in the circle go as the
    bet once they reach the minimum; an empty circle lets the server's time-out bet the minimum
    (10). Nothing is sent while the room is paused;
  - **deal:** two passes round the U, then the crupiê, 0.1 s apart, each card skidding from the
    shoe in 0.3 s (an arc 0.35 high) with a slide and a place; my two cards catch the light and
    gild for a moment; naturals sign at once (a bot's tag says "Blackjack");
  - **hit:** the card leaves the shoe (0.34 s, arc 0.45) and the hand makes room (0.25 s); 21 makes
    my cards catch the light, one by one, with a chord;
  - **stand:** a knock (a bot's tag: "Parou · 18");
  - **double:** my chips toss from the balance to a second stack, then the card lands **sideways
    across the two**, 0.2 of my card's height lower, their corners still showing above it;
  - **split:** a shove, the pair slides apart (0.5 s) to two hands with their plates, the second
    stack lands, each hand takes its card; split aces take one card each;
  - **bust:** my cards shudder sideways, a thud, a shake (0.2), "Estourou" lands in brass with the
    danger tint just above my hand (0.72, hold 0.9 s) and my chips fly to the bank at once;
  - **the peek:** when the view says the crupiê peeks (`dealer.peeked`): under an ace or a ten at
    21; an 8, a 9, a ten or an ace at 19; never at 25. The pill says "Crupiê espia", the
    hole card bends and its corner lifts (0.34 s), holds 0.6 s and lies back. **No heartbeat.** If
    it is a natural, the hole card turns at once (0.5 s), the medallion pops and the round settles;
  - **the hole card** turns slowly on the crupiê's turn (1.05 s, bending as it goes);
  - **the crupiê plays:** "Vez do crupiê", a card every 0.45 s (0.6 s drunk); the plate keeps the up
    card's total until the play ends (the views carry no total per draw), then says how it ended; it stands with a knock ("Para · 17"); a bust raises dust off each card, they shudder and
    dim, a thud, a shake (0.22) and "Estourou" in danger brass;
  - **the others' turns, on the middle stage:** whose turn it is lights its tag and medallion and the
    pill says "Vez de Bia"; after a moment of thought (0.4 to 0.75 s in the mockup; in the room the
    server's bot delay is the thought) each card it takes flies **large to the
    middle stage** under the arcs (1.19 to 1.28 times) while its tag says the action ("Pede · 15",
    "Dobra · 19" with the card sideways, "21!", "Estourou · 24" with dust, a thud and a small shake),
    holds 0.62 s (0.8 s on a bust), then slides into its column. A split plays both hands **side
    by side on the stage** (tag "Divide", the hand in play lit), then back to the column with
    "Mãos 20 e 18" on the tag. My own cards never go to the stage;
  - **settlement:** the others first, 0.14 s apart: the tag says "+50 · 1.070", "Blackjack +37",
    "−25 · 915" or "Empate · 1.000", winnings fly from the bank to its medallion; then my hands play their
    rung;
  - **the sweep:** every card slides toward the screen's left, the crupiê's right (0.34 s, 0.02 s
    apart), and fades, with
    a shove.
- **My win ladder** (every winning rung pays the same way: the bank's chips rain into my circle,
  then my circle runs into my balance while it counts up, about 1.25 s later; the lamp rises to
  1.08):

  | Rung | Signature | Chips into the circle |
  |---|---|---|
  | lose | my cards step back into the dark (0.4 s), a soft thud, my chips fly to the bank, "−N" by the balance | |
  | push | "Empate" lands quietly (0.5, hold 0.9 s), a click, my chips come home (count 0.6 s) | |
  | common win | each card catches the light in turn (0.12 s apart, a rising tick), gilds and settles; "+N" in brass (0.62, hold 1.0 s) | 8 to 10 |
  | crupiê busts | the common win, plus sparks off the crupiê's cards, a clack, the stamp with a ripple, sparks on the chips | 8 to 10 |
  | double | the sideways card rises and gilds, three rings of light climb from it on three notes, "Dobrou!" (0.78, tilted, ripple), a shake (0.18), gold leaf (30) | 14 to 16 |
  | 21 in three or more | rings rise from each card in turn on a climbing note (0.17 s apart), then the target ("21", or "19", "25") in brass (1.0, ripple), a chord, gold leaf (36) | 10 to 12 |
  | **blackjack** (the biggest common layer) | the room dims (0.3), the two cards rise and gild 0.14 s apart, a run of gold light bridges them, "Blackjack" slams (0.92, hold 1.7 s, ripple) with an 80 ms hit stop, a shake (0.32), a fanfare, gold leaf (80) | 22 to 26, a high arc, sparks |
  | both hands won | after the two rungs, "As duas!" (0.8, ripple), an arpeggio, gold leaf (40) | |
  | 3 in a row and up | on top of the rung: a climbing arpeggio, more gold leaf (30 + 22 per win, up to six), a stronger shake, the camera leaning in (2% + 0.8% per win), "3 seguidas" (0.7) | |
  | 5 in a row and up | as above, "5 seguidas" larger (0.86) in ceremony brass, the room dims (0.45) under a spotlight on my cards, a gong and a rain of gold leaf (120 over 2.2 s) | |

  Stamps land just over my hand (26 px over my cards' top; 0.4 units higher when split). The
  streak counts rounds won in a row; a push keeps it, a loss ends it.
- **Chaos as objects with mint light.** The rules are the spec's (§11.2); the objects only stage
  them. A card acts where it lands, on its player's turn. The cursed shoe, the glass and the
  Draft's stake cast a soft mint light on the felt under them. The three collective cards change
  the table for everyone; the seven individual ones mark only their player.
  - **Limite móvel** (19 or 25): the crupiê's medallion becomes a **brass dial** 1.3 times larger
    (a dark green face, 24 ticks with every sixth in mint, a mint ring, the number in pale mint) and
    clicks from 21 to its target a number at a time (0.17 s each, turning with a snap, a click and a
    tick), then a mint burst and a ping; both printed lines burn into their mint versions ("LIMITE
    19 · SEM BLACKJACK", "O DEALER PARA EM 15"). Then round the U each hand over it busts (0.45 s
    each, "Estourou · 20") and a made blackjack cools to its new total ("Blackjack cai · 11", 0.6 s).
    With the round it clicks back to 21 and the medallion returns;
  - **Dealer bêbado** (pede até 18 or para no 15): a whisky tumbler with two ice cubes grows by the
    shoe (0.7 s, `back.out`), a bell, a mint burst and mint light under it; the second line
    reprints; the crupiê's cards land askew (±0.1 across, ±0.07 down, ±0.3 rad) and it draws slower
    with a shove and a flash of light on each card;
  - **Carta amaldiçoada** (three rounds): embers and mint burst from the shoe with a flame; while
    it lasts **the shoe smokes**: wisps with their mint term rise from its mouth every 0.08 s, a mint
    spark every 0.35 to 0.8 s, mint light under it. The marked card's face **scorches** as it lands
    (0.9 s, embers, a flame) and the message names its holder. Only a seat's card scorches: a
    cursed card dealt to the crupiê shows nothing, as the engine keeps it private (it may be the
    hole card; main spec §7.1.3). At settlement one chip floats from
    the holder to the bank (1.1 to 1.2 s): "Carta marcada: −100 para a casa";
  - **Seguro de estouro:** it waits in my cards. On my bust the bar turns to Deixar / Usar seguro;
    the card itself flies from my cards over the one that busted me, strikes the brass "SEGURO"
    token there, and both go back to the shoe (the card in 0.55 s, a full spin; the token after it
    in 0.6 s, flipping) with mint bursts, a lens and a sparkle. A bot's tag says "Seguro · 15".
- **The individual cards** (mockup `21-motor`, scenes `C-*`, `L-gala` and `N-*`). What a card
  stands by its player's circle grows in as it is played (0.5 to 0.7 s, `back.out`, a mint burst,
  mint light under it at 0.26) and shrinks away with the round (0.5 s, `power2.in`); none loops at
  rest. Another player's card leaves a small mint figure on their medallion instead. Each card's
  face carries a figure in one line style: a dial, a flame, a tumbler, a token, a coupe (Gala), a
  flag (Bandeira branca), two cards and a blade (Divisão livre), a hand mirror over an A (Carta
  virada), a five-card fan (Regra dos cinco), a jester's cap over the house's C (Curinga).
  - **Rodada de gala:**
    - a mint ring on the bet of the hand it is for (0.09 units out, line 0.03), and a **brass coupe**
      by my circle at (350, my centre + 38 to 58);
    - **the win pays in two stacks:** the bank's first half rains as usual, then 0.55 s later the
      second half flies from the bank on a higher arc (1.2 times) with mint sparks and a clack.
  - **Bandeira branca:**
    - no plate in the bar: I play it from my cards, or with **the casino signal**, a finger line
      from my circle sideways (over 50 px across, under 18 px up or down; the chips stay, the label
      says "Render", a whoosh);
    - **my surrender:** a **white silk flag** on a brass staff comes in above my circle's right at
      (351, my cards' centre − 18 to 24), lifts (35% larger, 0.3 s, `back.out`) and waves 1.8 s
      (six cloth frames at 9 a second), then goes with the hand; my two cards turn face down (0.32 s), slide to the CRUPIÊ box's near corner (box left + 0.45, box
      bottom + 0.32 units) at 0.9 and fade, with a shove; the house's half of the bet flies to the
      bank, mine back to my balance, which counts up; "Rendeu" lands in quiet brass (0.55, hold
      0.9 s) and the cartouche's line says "Rendeu: 50 de volta". My balance line reads "Aposta
      100 / Rendeu";
    - **a bot's surrender:** its tag says "Rende", its two cards fly to the middle stage (0.4 s),
      hold 0.45 s, turn down and slide to the same corner; the tag says "Rendeu · 50 de volta" and
      two chips fly to its medallion, two to the bank.
  - **Divisão livre:**
    - a thin **brass blade** grows in across my circle's lower right at (337, my cards' centre + 22
      to 36), turned 0.62 rad, 0.85 times, and a **mint dashed line** (0.07 on, 0.06 off, 0.025
      wide) cuts my circle from top to bottom;
    - **playing it splits my hand:** the blade flies into the gap between the two cards (0.42 s,
      lifting 0.25 and turning across them), a shove and a clack; when the two cards differ, **a
      mint spark** bursts between them; it flies home 0.5 s later (0.45 s). Later splits of the
      round come from the bar's Dividir. Each
      new hand gets **a small mint circle** (radius 0.2 units, a double ring) that burns into the
      felt in a row 14 px above my cards' top (x 301, 327 and 353 px), and its stack slides into it.
      The small circles burn away at the sweep. While they show, the pill rises above them;
    - **two hands** lie as a normal split. **Three or four:** the hand in play keeps my band at my
      full scale; the others lie at the others' scale (0.95 to 1.02) **on a row just above it**,
      centred at x 168 px, in order, each card 55% over the next, each hand under a small plate
      (0.6) "Mão 2 · 18". The next hand slides down large as the finished one rises small (0.45 s).
      My balance line names only the hand in play: "Mão 2 de 4 · 15";
    - **a bot's split** after its card: its tag says "Divide livre" when the two cards differ.
  - **Carta virada:**
    - a small **brass peek mirror** by my circle at (310, my centre + 38 to 58), clear of a third card,
      0.7 times; it glints (a lens) when it lands and when the hole card shows;
    - **for my eyes only:** the hole card stays down, its back **frosted glass**, dark green with the
      face showing through in mint; a mint burst, the glint, and the cartouche's line "Só você vê a
      carta escondida". On the crupiê's turn the glass clears, then it turns;
    - another player's card shows me that it was played, never the card they saw.
  - **Regra dos cinco:**
    - **five small mint dots** sit inside the top of my ring (0.34 rad apart, 0.17 units in), one lit per card of my hand in play;
    - **a 5th card under the target:** the hand opens into a **fan** (radius 2.3 units, 0.16 rad
      between cards); each card shines and flashes mint in turn (0.07 s apart, a rising tick);
      **"5 cartas"** lands in brass (0.7, hold 1.1 s, ripple) with a chord. The hand stands and is
      paid at settlement on the common win's rung. Its plate and my balance line say "5 cartas ·
      19".
  - **Curinga:**
    - its face is the jumbo deck's: chaos-ink stock, **what it counts now** as the jumbo index in
      mint (1 to 11) with a gold C under it, half an **art deco jester** in a gold frame in the
      other corners, like the court cards;
    - **the joker my hand draws next** leaves the shoe slower and higher than a card (1.4 times the
      time, 1.5 times the arc) with a mint trail and a bell's ring; it lands in mint that fades;
    - **its index clicks** to what it counts after every card of its hand, one value at a time
      (0.06 s a step, a click and a tick, a flash of light), then a small mint burst.
  - **Reduced motion:** objects appear and leave in place, the flag never waves, the blade jumps home, the fan and the plates land at once, the index shows its value.
  - **A run's improved cards ("+")** (mockup's group "Melhoradas"; only a run deals them, so a room's
    atlas does not paint them): the face has a gold filet, a "+" by the name and the improvement's two
    lines; the chaos back has the filet and a "+" in two corners. The name says "Seguro+" everywhere
    (panel, tag, cartouche, messages, live region), the figure a card leaves on a medallion has a small
    "+" beside it, and the panel adds "Melhorada: ..." in mint after the rule. What each does here:
    - **Limite móvel+:** seven plates, 19 to 25, three to a row with only the number, Guardar beside
      the last; a screen reader hears "Limite 23".
    - **Dealer bêbado+:** the cartouche counts "2 rodadas"; the whisky and the mint rule stay for the next.
    - **Carta virada+:** after the hole card, **the shoe's next card** slides half out of the shoe
      toward me, 0.42 units along it and over its lip, behind the same frosted glass (for my eyes only);
      the message says "Próxima do sapato: 7 de ouros". Whoever draws next, it is that very card that
      flies, its glass clearing as it goes. Nobody drew it: it slides back at the sweep.
    - **Rodada de gala+:** the win is paid in three stacks, 0.6 s apart.
    - **Carta amaldiçoada+:** with the marked card on the crupiê, one bet more comes from the bank straight
      to my balance after my hands' rungs, "Marcada no dealer: +50 para você"; another's is a
      second line on their tag, after their result. It never makes a lost hand look won.
    - **Seguro+:** the first card taken back says "Seguro: ainda vale mais uma vez".
    - **Curinga+:** the jester stays on the medallion until the second joker is out.
    - **Regra dos cinco+, Bandeira branca+, Divisão livre+:** staged as the plain ones; a hand from a split
      says why it cannot be given up.
- **The Draft's card:**
  - **the Draft's stake** (once, in the middle third: rounds 4 to 6 of 10, 6 to 10 of 15, 7 to
    13 of 20): a card leaves the shoe spinning (0.7 s)
    and stands face up in the CRUPIÊ box's left corner with mint light; the crupiê's cards make room;
    the message says "Draft: quem vencer leva Seguro". At the match end it flies to the winner;
  - **a 4th card:** my four cards open in two rows with the new one lit, the pill says "Mão cheia:
    descarte uma", a tap on an old one opens the panel with Voltar / Descartar, and the discarded card
    scorches, rises and fades with embers, mint and a flame ("Seguro descartada"). The new one
    cannot be the one discarded.
- **The cards on my own turn** (rules version 10; mockup `21-motor`, scenes `N-*`; approved
  23/12/2026). The px are of the 390 px stage, the two values 390 × 633 and 390 × 844.
  - **My cards on the felt:** face up, never a face-down stack: scale 1.24 to 1.36 (43 to 47 px
    wide), centred at (135, my cards' centre − 2), clear of "Você tem 18/8"; at x 120 beside a
    split's hands, or at x 214 while no cards of mine are down.
    Two or three cascade toward me, 0.5 to 0.56 units apart (closing up past two), so every
    figure shows. On my turn the playable ones take mint (0.55) and a soft mint light (0.16).
  - **The card faces:** a figure at 82%, the name in Limelight on up to two lines (48 to 54 px of
    the 320 × 448 cell), the rule in Josefin 700 as large as its two lines fit (up to 38 px).
  - **Open to read at any moment**, on anyone's turn: a tap on my cards (30 × 50 px round them)
    lays them side by side, 98 px wide, 10 px apart, between the crupiê's plate and my hand. A tap
    on one puts it at the left (104 px wide) with the **panel** beside it (from x 134 to 10 px off
    the right edge): the name 1.35rem, **the whole rule at 1.06rem (17 px)**, why it cannot be
    played in mint 0.94rem, then Jogar over Guardar, two variant plates side by side over Guardar
    ("Limite 19" / "Limite 25", "Pede até 18" / "Para no 15"), or only Voltar. If my turn opens
    while I read, the panel turns playable in place. Larger reading cards (150 px) were tried and
    turned down as "exagerado".
  - **Reading a card in play:** a tap on the cartouche (its active rules in turn), on the tag of a
    player with a mark, or on the Draft's stake opens the same panel, saying who played it.
  - **Which hand:** with a split, the hands the card may go to light in mint (0.8), the others dim
    (−0.45), and a panel above them asks "Para qual mão?" with one plate a hand ("Mão 2 · 12"),
    three to a row. A tap on the hand or on its plate plays the card. One candidate: no question.
  - **A new card** (rounds 2, 5 and 8, before the bets): the shoe sends one to each seat, 0.11 s
    apart; mine stops on the stage 112 px wide for 1.6 s, then lies with the others.
  - **Another player's card:** its tag says "Joga Rodada de gala", the card rises to the stage
    (0.5 s), holds 1 s and flies to what it changes (0.5 s, turning mint). While it lasts, a small
    mint figure stands on that player's medallion. Carta virada never shows the card they saw.
  - **The cartouche** keeps the collective rules and who played them ("Limite 19 / Para a mesa
    toda · Maníaco", "Bêbado 18 + Limite 25"); any play speaks there for 2.8 s. With none on, it
    reads "Rodada 7 de 10" and the corner's round hides: the round is written once.
  - **The bet's chips are bright by light alone.** They lie on the leather, out of the lamp's cone
    and in the picture's vignette, so while bets are open the tray's chips (1.88 times) add 0.55
    of their own colour, and the vignette fades out of the bottom strip (from 17% to 10% of the
    height). Chips in my circle add 0.3. **No ring, border or halo round them** (a gold ring was
    tried and turned down as "muito feia").
- **At rest:** the lamp holds still and the kit's slow sheen crosses the brass plates; while
  cursed, the shoe smokes and sparks (not under reduced motion); while drunk, an ice cube turns
  slowly in the whisky. No cigarette, no hourglass, no light marking the turn.
- **The match end** (the mockup's): my win throws a fanfare, a rain of gold leaf (140 over 2.4 s)
  and a burst from the middle; a loss cools the room (a cooling sound, dim 0.35 over 1.2 s). Then
  the Draft's stake flies to the winner, and a panel lists the places: black with a ceremony rule
  and "Você venceu" in ceremony gold for my win, bordeaux lacquer with an inset brass rule for "A
  mesa é de outro" or "Fora da mesa", with "Nova partida". In the room that panel gives way to
  the room's podium, as the poker's did (§10): the table holds the podium until its ceremony ends
  (spec `2026-11-09-blackjack-engine-table-design.md` §5.11).
- **Sound:** the kit's (§10, `audio.js`). Samples: card slide, place and shove, chips handle,
  stack, collide and lay. Synthesized: knock, stamp, thud, clack, click, tick, ping, coin, chord,
  fanfare, gong, streak arpeggio, swell, bell (the glass), flame (burn, scorch), lens, whoosh,
  sparkle, leaf, the warning tick and the cooling sound.
- **Reduced motion:** every timeline jumps to its end and every wait is zero; cards go straight to
  their places; brass words appear in place, hold and fade; no shake, hit stop, ripple, zoom,
  chips flying to the bank or the balance, gold leaf, smoke or cartouche fire; the counts jump. Numbers and names still show.
- **Words.** The box and the plate say **"Crupiê"** (never "Banca"); every rule and event keeps
  **"dealer"** ("O DEALER PARA EM 17", "Dealer bêbado", "o dealer pede até 18"). Tags speak in
  short words with a middle dot: "Aposta 25", "Pede · 15", "Dobra · 19", "Parou · 18", "21!",
  "Estourou · 24", "Divide", "Mãos 20 e 18", "Seguro · 15", "Joga Seguro", "Blackjack", "+50 ·
  1.070", "Fora".
- **Not in the mockup:** the lite mode (§10's, for WebGL 2 in software, untested as in the
  poker) and the transparent key targets over the tray, my circle, my cards and my chaos cards
  (§10's). **No WebGL 2 veil:** a phone without WebGL 2 plays the 21 on the DOM table instead
  (spec §5.1). The mockup has a polite live region for events and messages, the canvas hidden
  from screen readers and `role="status"` on the cartouche. The spec also adds these, so the
  finish review should not count them as drift from the mockup:
  - "Caos desligado · 21 clássico" with events off;
  - the reasons a chaos card cannot be played (above);
  - fewer than six seats (2 + 2, 2 + 1, 1 + 1, 1 on the left);
  - the peek under an 8 or a 9 at target 19, from `dealer.peeked`;
  - the bet sent 1.5 s before the deadline;
  - nothing shown for a cursed card dealt to the crupiê;
  - 44 px for Pausar and the panel's buttons;
  - the Seguro decision counts the server's 30 s (the mockup ran its own 10 s timer and sent
    Deixar itself); the table never sends `accept_bust` on its own.
- **Shipped differently from the mockup** (each one came from the views, the fit or the finish
  review, 17/11/2026):
  - another seat's column closes up to fit its room, and a bot's split on the middle stage sits
    just below the side tags' row when they would touch;
  - once the match is over (`discarding`, `over`) the last round is swept: no hands lie on the
    felt. The Draft's card then leaves the crupiê's box and flies to its winners; mine becomes the
    lit 4th card;
  - the curse's toll is staged for a busted cursed hand too;
  - after any action the bar dims until the view that answers it, and the key targets are
    focusable buttons;
  - a signal counts only if it began while its action was legal (the tap that skips a staging
    never pairs into a Pedir); the drag's first label says "Dividir" when only the split is
    legal; drag labels stay 8 px inside the screen;
  - at a full hand the cartouche says "Toque numa das antigas para descartar", since the pill
    already says "Mão cheia".
- **Exceptions the owner approved** (they ship as the mockup has them, on this table only):
  - the bar's plates add a soft shadow under their hard lip (`0 2px 0` black 40% plus `0 4px 10px`
    black 45%), where §9 bans soft blurred shadows on plates and the poker ships the hard lip
    alone (`0 3px 0` black 55%);
  - the crupiê's "Estourou" lands over its own cards, where §9 says no words over cards.

## 13. A mesa do credor (a run)

> **Status:** the target. The owner approved the phone mockup `run-motor` on 25/12/2026
> ("aprovada") together with four choices listed to them: how a deal is signed, the boss's black
> folder, the torn bill of a won run, and a debt of zero written "nada". The same day they approved
> the rest ("aprovado o mockup"): the pause of a fight on the three tables, the start of a run, the
> shop's two prices and the computer's composition. Nothing of it is in `main` yet. The rules are
> the spec's (`2026-11-24-f4-run-design.md`); this section only says how they look, move and sound.

Approved from the mockup `.superpowers/brainstorm/run-motor/` (contract
`.impeccable/surfaces/frontend-src-run.md`). Values come from it: `desk.css` for sizes and
colours, `desk.js` for the layout, the papers and their motion, `start.js` for the start and the
hub, `pause.js` for the pause of a fight, `fight.js` for the cards the house offers, `audio.js` for
the sounds, `art/desk.py` for the renders.

- **One desk, no pages.** Everything between fights happens on the desk of whoever I owe, seen
  from straight above under one lamp. The ledger is the map, a deal is a contract I sign, my
  deals are wax seals, the pen is me. No menu, card grid or panel: a thing that needs words is a
  paper laid on the desk.
- **Rendered objects, words as ink.** The desk, the ledger, its cover, the papers, the folder, the
  pen, the stamp, the die, the plaques, the seals and the emblems are Blender renders (WebP, about
  2 MB for the four creditors; the build loads only the set of whoever I owe). Text is always DOM text over
  them. Papers and the cover stretch by nine slices (`border-image`), so any length of text fits.
- **The four creditors** keep every thing in its place and change its matter:

  | | Desk | Ledger | Metal | Emblem |
  |---|---|---|---|---|
  | **A Casa** | bordeaux leather | bordeaux leather | brass, stepped corners | the house's C |
  | **O Banco** | green marble | green leather | steel | a bank's front |
  | **A Sociedade** | dark wood | near-black leather | silver | a keyhole in an octagon |
  | **O Agiota** | worn wood | cheap blue cloth, one corner left | worn brass, chewed pen | a bitten coin |

- **Layout on the phone,** in px of a 390 px wide stage (a wider phone scales by `width / 390`; a
  window that is neither a phone nor a computer shows the desk 430 px wide in its middle). Checked at
  390 × 633, 390 × 844 and 360 × 640.
  - The seals' band takes the bottom 86 px, 110 px when more than 7 lie there (two rows). The
    ledger fills the rest: 418 px wide from x −23, so its spine leaves the screen on the left; its
    page is 324 px wide from x 47.
  - The page's head, 74 px: "Você deve à Casa" (15 px), the debt (Limelight, 40 px), "Ato 1 ·
    limite 50.000" (15 px). The Fichas are a pile of brass plaques on the page's top right corner,
    104 × 80 px. The red ribbon at x 222 opens the ledger's own pause.
  - The map fills the page below: the boss at the top with its name, then 8 floors, 4 columns.
- **Layout on a computer** (900 × 560 px or more): the whole ledger lies open, its spine in the
  middle of the window, and the desk scales by the smaller of `height / 660` and `width / 900`.
  - The right page is the phone's, head and map. The left one is "Meus acordos": "3 de 5 espaços",
    then each deal with its seal (70 px), its text, what it asks and its style; free slots are
    dashed rings of ink. With more than 5 they fold into two columns of seal (52 px) and name. There
    is no band of seals below.
  - Papers open over the left page, so the map stays in sight; the boss's folder opens in the
    middle. The dusk is lighter (44%).
  - The closed ledger lies in the middle of the desk and slides to its spine's place as it opens.
  - What can be tapped turns to the red ink under the mouse.
- **The map.** Stops are ink prints of what is there: the knight, the poker chip, the two cards of
  the 21, the envelope (❓), the price tag, the bed; elites are red with a crown. Ink strength says
  what I can do: the stops I can go to now are full ink, 40 px, in a pool of lamp light; those
  still ahead of me 56%; those I can no longer reach 20%. Dotted ways join them. Behind me the pen
  leaves a solid blue-black path, a check on a stop won or used and a red cross on a fight lost.
  The pen rests with its nib on my stop, lying over the floors I crossed. The lamp follows the
  open stops, but never leaves the page's head and the boss's name in the dark: there the same leaf
  lies over the shade, with a soft edge (without it the debt fell to 1.6:1 on a tall phone at the
  first floor; with it the least is 5.9:1).
- **Papers.** A tap on any stop lays its slip at the foot of the desk (what it is, what winning
  and losing do, "Voltar" and "Jogar"), over a dusk of 62%. Contracts, the shop, the rest and the
  events are sheets in the middle. A paper slides in from below turning from 7° to about 0.5°
  (0.52 s, `power3.out`) and leaves the same way (0.34 s). One brass plate per paper says yes;
  stepping back is underlined ink. A long list scrolls inside its paper and fades at its foot.
- **A deal is negotiated in one contract.** "Você ganha" lists the offers, each with its figure in
  the colour of its wax. I tap one: the pen strikes out the others and they fold away. "Em troca"
  appears with two checkboxes; I tap one and it gets its check. With no room left, "Sem espaço:
  rompa um" lists mine. Then the line to sign, "Recusar" and "Assinar".
- **Signing:** the pen writes the signature in 1 s; three drops of wax fall and join; the die comes
  down (0.1 s, `power4.in`), the desk shakes 7 px and the seal is there. If luck gives a style, the
  seal flares once, a chord plays and its name and effect show for 1.7 s; "Sem nada em troca"
  strikes the price. Then the seal flies from the paper to its place on the desk (0.5 s).
- **The seals.** Round wax with the deal's figure in relief: red common, blue rare, amber
  legendary. The style changes the matter, so nothing is drawn around it: **À vista** gilded,
  **Sem nada em troca** glass, **Com fiador** plain wax over a silk ribbon, **Por fora** lying loose
  at the right, outside the row. Free slots are hollows pressed in the desk; O Agiota has none. A
  tap opens the deal's slip, with "Romper" and "Guardar".
- **The shop has two prices** for each deal, on one plate: "18.000" and, under it, "ou 13.000".
  A deal that never asks for anything has only the first. The plate opens the contract "Comprar o
  acordo", where "Quanto você paga" is three lines with a box each: "Sem nada em troca." at the
  whole price, and the two prices of the deal ("Em troca: ...") at the smaller one. I check one
  and sign. What is sold fades to 40% and reads "Vendido". Below the deals: "Limpar um acordo" and
  paying the debt in steps of 1.000.
- **The pause, on the three tables.** Nothing of the debt lies on a table during a fight: only a
  seal of wax with two bars, 56 px, in the table's corner (75 px on a computer). A tap stops the
  table and lays a slip over it, with a dusk of 62%:
  - "Você deve à Casa", the debt (46 px), "de 50.000", the ruler's 10 marks and what the next step
    takes off. Then the red button "Pedir carta **1.000**". When asking is not possible it turns to
    ink on paper and says why: "Peça na sua vez", "Mão cheia: jogue uma", "Passaria do limite",
    "Nenhuma serve agora".
  - Then an index, each line opening one sheet of its own with "Voltar": "Meus acordos", "Cartas da
    casa" (every chaos card of this game by rarity, how often each rarity comes, and which are in my
    hand), "Esta luta" (how it is won, the rival or the boss's rule, what a step, a win and a loss
    do), "Opções" (sound and motion) and "Guardar e sair", which keeps the fight as it is.
  - "Continuar" gives the table back. One sheet shows at a time. Escape opens the pause and steps
    back.
- **Chaos cards arrive by themselves** in a fight, dealt from the house's side as in the rooms
  (§10, §11, §12); nothing is said beyond the card itself.
  - **Asking for one more:** the pen strikes the sum on the slip and writes the new one, a stamp
    falls, the slip leaves and the cards slide in and turn face up. "A casa oferece", the cards
    150 px wide (108 for three, 210 on a computer), what each does in 76 characters or fewer (the
    whole rule is in "Cartas da casa"), "Dá para jogar agora." or "Não serve agora.", and "Ficar".
    My hand stays in sight below; the bar steps back. "Ver a mesa" puts the cards aside, since the
    choice depends on the position; "Voltar às cartas" brings them back, and covers none of mine.
  - **Nobody has a clock:** no hourglass at the poker, no clock on the plates nor beside the board
    at chess (a room "sem relógio" loses it too). At chess, resigning reads "Desistir da luta" and
    asks "Perder a luta?"; four to eight cards stand as equal narrow plaques, each figure whole.
  - **What a boss brings:** A Cartomante's loupe stays over the card of mine it sees, its corner
    still mine to read; a card a boss gains flies from the house's box to its plate; at chess, the
    tab under the cartouche counts the moves to the boss's next card: "Lava do chefe: **em 2
    lances**".
  - **A step:** a strip of paper (218 × 74 px) slides out under the seal with the debt and its
    limit, the next mark is stamped (0.16 s), the pen writes the smaller sum and the strip leaves
    after half a second. It also shows for 1.9 s when a fight opens. Never at rest.
- **The settlement** is a slip on the desk: the marks left are stamped one by one, 0.14 s each, a
  note higher each time, while "Você deve" falls; what a deal adds is a line of its own; the
  Fichas land as plaques on the corner. A loss drops a stamp's weight on the paper, the desk
  shakes and the sum climbs in red.
- **Danger is in the ink.** From 45% to 90% of the limit the debt's ink goes from `ink` to a
  bright red, in the ledger, on the pause and on the strip alike; from 50% the paper browns and
  burns from its edges. The number is always written beside its limit, so colour is never the only
  sign.
- **The boss** comes in a black folder with ceremony gold (the only `#ffc000` on the desk): its
  game, name and rule, how many cards the debt still allows, "Vencer apaga a dívida. Perder acaba
  a run." and "Apostar a vida".
- **The ends.**
  - Beating a boss: a rubber stamp slams **QUITADO** in green over the page (shake 14 px), a
    fanfare, the pen writes "nada"; the folder then offers "A sua parte".
  - Losing the run: a heartbeat, the lamp closes in, the stamp slams **COBRADO** in red, and the
    ledger's cover falls shut (0.62 s) on the path. The cover lists the run and offers "Dever de
    novo".
  - Winning the run: the creditor lays "A sua conta", which says "Resta nada", and tears it in two;
    the halves fall off the desk and the cover closes with a fanfare on "A conta fechou".
- **The start.** The closed ledger asks "Para quem você vai dever?": the creditor's name, their
  emblem between two arrows (each one slides in with its own desk), the limit, the slots, what the
  first card costs, one line on what they are like, the Ascensão and "Abrir a conta".
  - **Ascensão** opens a sheet with a number between two arrows and the rules it brings, one a
    line, the newest in red; it goes only as far as I have unlocked, and says what winning it
    unlocks. In the **Infinito** the complications drawn are stamped one by one on a sheet I
    accept.
  - Then "Para começar", the courtesy, and, for a guest, once: "Esta run fica neste navegador",
    with "Criar conta" (username and password on the same paper) and "Agora não".
- **The ledger's own pause** (the ribbon): "Meus acordos", "Regras desta run", "Opções", "Guardar e
  sair" and, in red, "Abandonar a run", which asks once more.
- **In the hub** the run is a panel of the creditor's desk with their closed ledger lying across
  its edge: "Nova run", or "Você deve 12.000 à Casa, de 50.000", the act and floor and "Continuar a
  run", which goes first and takes the wider column. "Abandonar e começar outra" is underlined
  below it.
- **Words.** "Você ganha" and "Em troca"; never "cláusula". A card asked of the house is a
  "pedido"; "carta" is any chaos card. A creditor takes its article ("à Casa",
  "ao Banco"). **A debt of zero is written "nada"**: Limelight's 0 alone reads as an ornament. A
  rival is named by who they are, the crupiê stays "Crupiê" (§12).
- **At rest nothing moves.** Every motion answers a tap or an event.
- **Sound:** the kit's (§7), plus ink, paper, wax and rubber, synthesized: the nib's scratch,
  paper sliding, a tear, the drip and press of wax, a mark that climbs a scale, the stamp's slam,
  the book's slam, the plaques' clink, a heartbeat before COBRADO.
- **Reduced motion:** papers, seals and stamps appear in place, sums change at once, the pen does
  not travel, nothing shakes.
- **Accessibility.** Every stop, seal and plate is a real button of 44 px or more with its full
  name ("Elite de Xadrez, andar 4, dá para ir"), and a paper is a modal dialog. The build adds what
  the mockup lacks: the focus kept inside the paper and given back after it, Escape to step back on
  the desk too, and the map as a list by floor for screen readers.
- **Contrast,** measured on the darkest 5% of each paper and the lightest 5% of each cover: ink
  9.4 to 12.5, soft ink 5.6 to 7.5, blood 4.3 to 5.8; cover text 5.2 to 9.0, cover numbers 4.0 to
  8.2. The two under 4.5 are both O Agiota's: the build darkens that cover and its page's blood ink
  until they pass.
- **Exceptions, on this surface only:** the brass plates on paper cast a soft shadow (`1px 3px 4px`),
  as objects on a desk do; the open stops lie in a soft pool of lamp light.
- **On the poker and chess tables** the mockup shows the pause over a picture of the real table. In
  the build it lies over the live one, on the phone and on the computer.
