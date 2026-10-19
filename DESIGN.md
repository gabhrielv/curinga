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
  event name in Limelight mint and the description in Josefin `chaos-text`. The next turn's
  event sits in a mint pill below: "Próximo turno: <nome>". **No ornaments on the points.**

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
  **action bar pinned to the bottom** in thumb reach (`pb-[env(safe-area-inset-bottom)]`).
- **Touch targets** at least 44 x 44 px (`min-h-11 min-w-11`), at least 8 px apart.
- **Containers:** `max-w-5xl mx-auto px-4`, kept inside the gold frame. Full-height screens
  use `min-h-dvh`, never `h-screen`. The desktop poker table (layout A, §10) widens the column
  to 90rem from `lg` (`.salle-column` follows `[data-layout="wide"]`).
- **Grid over flex math.** CSS Grid for seats and menus; no percentage `calc()` widths.
- **Z-index scale:** room `-z-10`, content 0, sticky action bar `z-10`, reward layer `z-30`,
  chaos announcement `z-40`, victory screen and dialogs `z-50`.
- **Radii rule:** cards 6 px, panels 16 px, the table 28 px, buttons and pills full.

## 6. Motion & Interaction

- **Every animation answers a game event** (bet, card, result, chaos, victory) or a tap. At
  rest only the five loops of the live poker table move (§10, "At rest"): the lamp, the dust,
  the twinkles, the rim light and my cards tilting toward the mouse. They stop under reduced
  motion. Where the browser cannot hold 25 fps with them (no GPU), the lamp, the rim light and
  the dust go out for the tab's session (§10, "At rest"). The chess table (§11) has its own
  rest: the lamp, the dust in its light, and live terrain while it is in play (Lava, Ice mist,
  Fog). No breathing seats, no pulsing glows elsewhere.
- **Engine:** Motion (`motion/react`) for component springs; GSAP (`frontend/src/table/`) for
  the poker table's motion; the reward layer's stagings keep WAAPI (`Element.animate`). Animate
  only `transform`, `opacity` and `filter`, with two exceptions on one element each: the turn
  ring's `stroke-dashoffset` (one SVG ring draining over 30 s) and a plate's `box-shadow` flare
  when its bet or raise lands (0.7 s).
- **Springs** (`design/motion.ts`): `snap` for cards and chips, `pop` for number bumps. CSS
  transitions use `ease-snappy` (`cubic-bezier(0.16, 1, 0.3, 1)`).
- **Round outcome** (2 to 4.5 s): the dealer's hole card flips, the dealer draws card by
  card, the other seats settle quickly, then my hand plays its tier. Tapping skips to the end.
- **Reward layer** (`frontend/src/rewards/`): `detect()` diffs consecutive views into events.
  Bets, dealt cards and busts answer at once. Stagings (a settled round, a chaos announcement,
  a won chaos card) play one at a time over the table, so the action bar stays usable. The
  plaque holds the old balance from the moment the result arrives until the count ends.
- **Hand win tiers** by `delta / initial bet` of my seat: **3** if 2 or more, **2** on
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

- **Poker: the win ladder ("A escada", spec F2 §7.2).** The 21 keeps the tiers above; poker climbs a
  ladder where the hand sets the rung and each rung adds a signature moment to the ones below.
  The common rungs are already full, because they are the ones people see most:

  | Rung | Hand | Signature | Chips / count |
  |---|---|---|---|
  | 1 | won without a showdown | the pot bursts into chips flying to the balance; the amount jumps with sparks and a gold ring | 8 / 800 ms |
  | 2 | high card, pair | the five cards of my hand bump one by one with rising ticks, the rest dims; the name stamps down | 8 / 800 ms |
  | 3 | two pair, trips | the matching cards jump to the middle in blows (pá, pá, PÁ), each harder, the last with a chip fountain | 12 / 950 ms |
  | 4 | straight, flush | the five cards cascade to the middle, a giant suit lights behind (flush), the fan sweeps, the name drops letter by letter with a chord | 14 / 1,100 ms |
  | 5 | full house, quads | the cards open in a fan, the name unrolls on a gold-leaf ribbon with a shine and a fanfare, three fireworks, a coin rain, a flash and the fire aura | 16 / 1,350 ms |
  | 6 | straight flush, five of a kind | all of rung 5, plus the room dimming, rays turning and every letter slamming | 22 / 1,900 ms |

  Doubling my stack or knocking a player out climbs one rung (up to 6) and stamps "Dobrou!" or
  "Eliminou X" at the end. Confetti starts at rung 3. Code: `rewards/ladder.ts`, `rewards/PokerRewardLayer.tsx`.
- **Poker staging, on the seats.** The table keeps showing the hand that ended (`useRewardStore().reveal`):
  the board runs out, the shown cards turn on the plates with the hand's name in a pill, the winners
  light up and the losers dim; while my win plays, its name and amount stand under the board. The
  action bar keeps serving the next hand. A tap anywhere on the stage skips.
- **Match victory:** black and `#ffc000` over the table, the crown drops, "Vitória" bounces
  letter by letter, confetti rain, the final total counts up with the fire aura, then the
  podium enters seat by seat. Players who did not win see the podium without crown or fire.
- **Reduced motion** (`prefers-reduced-motion` or the account setting): no shakes, no flying
  chips, no confetti, no counting. The result text appears in place and the balance shows the
  final value. Components read `usePrefersReducedMotion()`; the app shell sets
  `<html data-reduced-motion>` so the global CSS collapse applies too.
- **Timers:** the decision countdown is a pill with seconds left; under 5 s it turns
  `danger`. On the poker table a gold ring drains around the plate whose turn it is; in the
  last 5 s it turns `danger` and the plate trembles once a second with a short tick.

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
  poker table's five, §10, and the chess table's lamp, dust and live terrain, §11).
- Mint or ultraviolet on anything that is not chaos. (Chess terrain is matter, not chaos ink:
  Lava orange, Ice blue, Fog smoke, §11.) Black + `#ffc000` on anything that is
  not victory, boss or ascension.
- Fan ornaments on the points of the chaos cartouche.
- Soft blurred drop shadows on plates, glassmorphism, `backdrop-blur` on scrolling content.
  Gradients only where the material has them (gold leaf, felt, chips, the table's lacquer rail).
- Inter, gradient text, Limelight for paragraphs.
- Emoji in the interface (suits are typographic glyphs, not emoji).
- Em dashes in interface copy; generic filler copy ("Unleash", "Seamless").
- Confetti outside a tier 2+ win (21), a rung 3+ win (poker), my taking of the queen and my checkmate (chess), the match victory and the chaos announcement; flicker or
  strobe effects; custom cursors.
- Hover-only affordances (phones have no hover); targets under 44 px.
- `h-screen`, horizontal scroll at 360 px, z-index values outside the scale.
- Game rules in components: the view from the server decides what is legal and what to show.

## 10. Mesa de poker

Approved on 07/10/2026 from the detailed mockup (spec F2 §7.1); the desktop layout, the motion
and the rest on 07/10/2026 too (spec "Mesa de poker: espaço, movimento e vitórias"). Code:
`frontend/src/games/poker/` and `frontend/src/table/`.

- **Layout.** You sit at the bottom; the others follow clockwise on the rim of the oval. Phone:
  the oval is 4:5 inside the content column, 7:5 from `sm`, your seat in the bar pinned to the
  bottom. From `lg`, **layout A "Palco"** (`DeskTable`): the table box is 30:17, as large as the
  screen allows under the header and over the bar, never narrower than 40rem (a 1280 × 720 or
  1366 × 768 laptop keeps the bar on screen without scrolling); your cards (84 × 118) lie on the
  felt at the bottom with your hand's name to their left and your chaos cards to their right;
  every action is on one bar under the table (balance, turn, Desistir, Pagar, Aumentar para X in
  one tap, and from `xl` the presets). Positions come from
  `table/geometry.ts`, in pixels of a 1200 × 680 box.
- **The rail.** A lacquered bordeaux rail (24 px on the desktop, 10 px on a phone) runs around
  the felt with a gold rule; it is its own element under the felt.
- **On the desktop felt** (`FeltPieces`, `table/pile.ts`): the chips always add up to the amount
  they show, and a pyramid decides which: a few of the top chip the amount can hold (it holds a
  chip once it is worth 1.6 of it), more of each chip below.
  - **A bet**: towers of up to 20 in a row, loose chips at the end and its amount beside them;
    30 chips at most, full at 1.000.
  - **The pot**: what is already in the middle, as a pile that grows with it (a curve, 120 chips
    full at 4.000, every chip of a table of four); past full the same chips color up. Each color
    stands 12, 9, 6 and 3 high, the tallest at the back, and the bigger the pile, the more chips lie
    loose along its front (one for every 16, 8 at most). The pile fits between the board and my
    cards; "Pote X" (every chip in) stands to its right.
  - The deck sits left of the board
  with the burned cards by it; the dealer's ivory disc lies in front of the button's seat and
  slides on each hand (the D badge stays on a phone, and for screen readers on the desktop).
- **Your seat bar** ("Seu lugar"): your cards, the name of your hand ("(invertida)" in mint when
  Mão invertida is on), your turn with the countdown, the balance plaque, the actions and your
  chaos hand. On a phone it is pinned to the bottom, so your cards stay visible on your turn;
  nothing about you lives under the oval. On the desktop your cards lie on the felt and the rest
  is the bar under the table; while a finished hand is staged on the felt, your live hand waits
  in the bar.
- **The plate** (`SeatPlaque`), 88 px on a phone, 112 px from `sm`, 124 px on the desktop table:
  - two face-down cards peek from behind its top edge (24 × 34 on a phone, 40 × 56 from `sm`);
  - name, then chips or the status: Desistiu and Fora in `ivory-dim`, **All-in in Limelight
    `gold-light`** (the most dramatic state on the table);
  - on its turn, a `gold-light` border, the countdown and the draining ring, with a light on the
    felt in front of it;
  - on a phone **the bet hangs under the plate in a pill** (a chip and the amount on `felt-edge`; on the
    desktop it lies on the felt as a stack), and **D,
    SB or BB sits in a badge on its top-right corner** (D ivory, the blinds lacquer with a gold
    rule). On a 304 px table no spot on the felt clears both the plates and the board, so only
    your own bet and marker lie on the felt, in front of you;
  - a tap opens the public stats in a popover under the plate, over the felt, so the plate never
    moves;
  - Carta espiã: the spy sees the spied card face up behind the plate with the chaos ring and the
    pill "você espiou"; everyone else sees "X espiou Y" on the target.
- **Board and pot.** Five positions, 40 × 56 on a phone and 72 × 100 on the desktop table. The wild card
  wears the chaos ring with "curinga" in mint under it, once it is dealt. Under the board, the
  pot plaque in Limelight with each side pot in `ivory-dim`.
- **The action bar.** On a phone Desistir, Pagar and Aumentar share one row of `tight` buttons;
  the amount to call sits under "Pagar" so five digits still fit a third of the row. Aumentar
  opens the sizing (½ pote, Pote, All-in, the amount, the slider, then Voltar and "Aumentar para
  X"), so a raise takes two taps and a stray tap never raises. From `lg` everything is visible
  at once and a raise is one tap. Accessible names stay whole ("Pagar 80", "Aumentar para 160").
- **Table cards** (`TableCard`) have both faces; which one shows follows the angle of the turn
  (`tc-down`), never `backface-visibility`, so a browser that flattens 3D still shows the back.
- **Motion** (`table/`): after every render the table is read from its data hooks
  (`data-card-key`, `data-bet-key`, `data-reward="pile"`, the disc) and the difference is
  played; React always draws the final state. Each action plays as its view arrives; a street
  waits for the chips in flight, gathers, then deals; a new hand waits for the staging.

  | Event | Motion |
  |---|---|
  | New hand | the old cards back to the deck, the disc slides, the deck riffles twice |
  | Deal | each card spins off the deck to its place, 92 ms apart from the small blind; mine turn up last, with a gold shine |
  | Check | the plate dips twice with two ripples and two knocks |
  | Call | 2 to 4 chips arc onto the stack, which takes each one as it lands; a light on the felt |
  | Bet, raise | more chips, a higher arc, the amount slams (54 px) and shrinks into its pill, a gold ring, sparks, the plate flares |
  | Pot-sized or more | all that, 76 px, plus a camera punch, a 7 px quake, a vignette and a low thump |
  | Fold | the cards lift and are thrown spinning to the middle, kick up felt dust, skid and fade; mine turn down first |
  | Time out | the ring goes red, the plate trembles each second; at zero the fold with "Tempo esgotado" |
  | Street | the bets swirl into the pot, the pile grows; a burn, then the flop lands stacked, fans and turns one by one |
  | River (live) | the camera leans in, the edges darken, two heartbeats, the card peeks and turns with a flash |
  | Another's win | the pile breaks into chips that fly to the plate, "+X" slams over it, "Ganhou X" |

  A pill over the seat says each action (plain, gold for bets and raises, dim for folds, danger
  for a time out) and a polite live region says it once. Under reduced motion only the pills
  and the sounds remain; on a phone the particles halve.
- **At rest** (the live table only; nothing under reduced motion): a warm lamp drifts over the
  felt (14 s), a light runs along the gold rim (15 s), a star twinkles every 1.1 to 2.5 s on a
  chip, the disc or the rim, and on the desktop dust floats in the lamp's light and my cards
  tilt toward the mouse with a gloss. The felt watches its own frames in 3 s measures: when the
  median frame is slower than 25 fps (a browser drawing without the GPU: 12 fps on a laptop that
  holds 60 without them), the lamp, the rim light and the dust go out until the tab closes. A
  30 fps cap (battery savers) keeps them; a few long stalls and a hidden tab do not count.
- **My win on the desktop:** the ladder (§6) plays above the board, 1.3 times larger: the cards
  fly to a row 130 px over it, the name stands between that row and the board, and the amount
  pops where the pot lies; the chips leave the pot's pile for my balance.
- **All-in** (spec F2 §7.2; instant, never waits behind a staging, nothing under reduced motion):
  - mine: my chips fly from the balance to the felt in front of me, "All-in" stamps over the middle
    of the table (Limelight, 64 px, the reward-pop gold) with a shockwave, the oval's gold rim flares,
    the stage shakes 8 px with a short flash and a low boom; my seat bar shows "All-in" instead of 0;
  - another's: a 30 px "All-in" stamp over their plate, a ring and sparks, their bet pill bumps,
    and if I am the one to decide, Pagar pulses twice;
  - an all-in run-out on the stage: the hands turn up first; each missing card lands face down and
    rocks (`reward-wobble`, 640 ms for the turn, 1,440 ms for the river) before it turns, under a
    vignette and a double heartbeat that quickens for the river. Hand names wait for the full board.

## 11. Mesa de xadrez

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
  text book is also in the 3D table for screen readers.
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
  confetti and "Dama!"; checkmate is a scene (dark room, spotlight, heartbeats, the king cracks
  and bursts in slow motion, the beaten army runs out as sand, "Xeque-mate" letter by letter).
  My own losses break too, without celebration.
- **Terrain is matter.** Lava is a crater with a charred rim, glowing seams, bubbles, heat haze
  and orange light on the pieces near it; Ice is a thick slab with cold mist, and the piece it
  holds frosts over; the Fog covers the other side's half under the pieces, and each of my
  pieces keeps its square clear. Announced terrain is marked on its squares one turn ahead.
- **The end.** The result, the review (White's winning chance as a gold line over the 50% rule,
  up to four key moments, the marks ?? ? ! beside the moves) and "✓ partida verificada" are
  written in the book.
- **Reduced motion.** No travel, shake, hit stop, shards or particles; terrain appears in place;
  the result and the values still show.
