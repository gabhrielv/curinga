# Salle Privée + Reward Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Re-skin Curinga as the "Salle Privée" art deco casino and add a Balatro-style reward layer, so every round shows its outcome and every win is a moment.

**Architecture:** The engine starts exposing the public outcome of each settled round in `last_round` (Task 1). The frontend swaps its design tokens, fonts and base components (Task 2), restyles the table and lobby (Task 3), and gains a separate `rewards/` module (Task 4): a pure `detect()` diff of consecutive views feeds a queue that stages the round outcome and plays tiered win effects with the Web Animations API, `canvas-confetti` and synthesized sounds. A victory screen (Task 5) and the remaining pages (Task 6) complete it.

**Tech Stack:** Python 3.12 engine (stdlib only) · React 19 + TypeScript + Tailwind v4 + Motion + canvas-confetti · Vitest + Testing Library · Playwright.

**Spec:** `docs/superpowers/specs/2026-10-01-salle-privee-design.md` (and the approved mockup `docs/superpowers/mockups/2026-10-01-salle-privee-vitoria.html`).

## Global Constraints

- Palette, one job per color (spec §3.2): room `#0c1612`, room-raised `#12201a`, felt `#14583c`, felt-edge `#0a3524`, gold `#d4af37`, gold-light `#f3dd92`, gold-deep `#c9a23c`, ivory `#f6efdc`, ivory-dim `#c8bfa6`, bordeaux `#6b1020`, danger `#ff8a7a`, chaos-mint `#3cffd0`, chaos-uv `#5200ff`, chaos-ink `#12063a`, boss `#000000`, ceremony `#ffc000`.
- Mint + ultraviolet only for chaos; black + `#ffc000` only for victory, boss and Ascension.
- Fonts: Limelight (display, numbers) and Josefin Sans 600/700 (text, buttons), self-hosted with `@fontsource` (CSP `font-src 'self'`). No Pixelify Sans, no Rubik, no Google Fonts.
- No looping animation at rest; every animation answers a game event (spec §3.5).
- Reduced motion (account setting or `prefers-reduced-motion`): no shake, no flying chips, no confetti, no counting; results appear at once.
- WCAG AA 4.5:1 for text, 44 px touch targets, no sideways scroll at 360 px.
- Chaos hands never appear in `last_round` (main spec decision 3).
- One PR per task, Conventional Commits, no AI trace in commits or PRs; merge with `gh pr merge --squash` (no `--delete-branch`).

## Review Focus

1. **A view arrives mid-staging** (the next round's bets, a chaos announcement) while the round outcome is still playing: the queue must finish or skip the current event without dropping or duplicating the next one. → Task 4, `RewardLayer` test "queues events that arrive while one plays".
2. **Reconnect or first view of a running match** carries a `last_round` from before: no win celebration for an old round. → Task 4, `detect` test "never celebrates the first view".
3. **Split hands with mixed outcomes** (one win, one loss) and **a cursed card on a winning hand**: the tier uses the seat delta over the initial bet, not a single hand. → Task 1 engine test + Task 4 `tierFor` tests.
4. **Spectators** (no seat) see the outcome staging but no personal win effects and no balance plaque animation. → Task 4, `detect` test "spectators get no personal events".
5. **The victory overlay blocks the lobby** (host cannot press Revanche, E2E cannot reach the podium) → Task 5, the overlay closes with "Continuar" or Escape and the host's "Revanche" works from inside it; E2E fixture closes it.

---

### Task 1: Public round outcome in `last_round` (engine)

**Files:**
- Modify: `backend/app/engine/blackjack/state.py` (RoundResult and two new dataclasses)
- Modify: `backend/app/engine/blackjack/rules.py` (`_finish_round`, `_render`)
- Test: `backend/tests/unit/engine/test_blackjack_rules.py`, `backend/tests/adversarial/test_hidden_info.py`

**Interfaces:**
- Produces (view JSON, consumed by Task 4): `view["last_round"] = {"round": int, "deltas": [int], "dealer_total": int, "dealer_busted": bool, "dealer": {"cards": [str], "total": int, "busted": bool, "natural": bool}, "seats": [{"seat": int, "bet": int | null, "delta": int, "hands": [{"cards": [str], "bet": int, "total": int, "outcome": "blackjack" | "win" | "push" | "lose" | "bust", "cursed": bool, "delta": int}]}]}`.

- [ ] **Step 1: Write the failing tests** (append to `test_blackjack_rules.py`)

```python
def _outcome_of(s: BlackjackState) -> dict[str, object]:
    view = R.view(s, 0)
    assert view["last_round"] is not None
    return view["last_round"]  # type: ignore[no-any-return]


def test_last_round_shows_the_dealer_draws_and_a_blackjack() -> None:
    # seat0 A+K (natural), seat1 9+9, dealer K+6 then draws T (busts with 26)
    s = bet_all(rig(table(), "AS", "9H", "KD", "KH", "9C", "6S", "TC"))
    s = act(s, "stand", 1)
    last = _outcome_of(s)
    assert last["round"] == 1
    assert last["dealer"] == {"cards": ["KD", "6S", "TC"], "total": 26, "busted": True, "natural": False}
    seat0, seat1 = last["seats"]  # type: ignore[misc]
    assert seat0 == {"seat": 0, "bet": 10, "delta": 15, "hands": [
        {"cards": ["AS", "KH"], "bet": 10, "total": 21, "outcome": "blackjack", "cursed": False, "delta": 15}]}
    assert seat1["hands"][0]["outcome"] == "win" and seat1["delta"] == 10
    assert last["deltas"] == [15, 10] and last["dealer_total"] == 26 and last["dealer_busted"] is True


def test_last_round_outcomes_for_push_lose_and_bust() -> None:
    # seat0 T+7 = 17 (push vs dealer 17), seat1 T+6 hits T = 26 (bust), dealer T+7
    s = bet_all(rig(table(), "TS", "TH", "TD", "7S", "6H", "7D", "TC"))
    s = act(s, "stand", 0)
    s = act(s, "hit", 1)
    last = _outcome_of(s)
    outcomes = [seat["hands"][0]["outcome"] for seat in last["seats"]]  # type: ignore[index]
    assert outcomes == ["push", "bust"]
    assert [seat["delta"] for seat in last["seats"]] == [0, -10]  # type: ignore[index]


def test_last_round_keeps_the_initial_bet_of_a_doubled_hand() -> None:
    # seat0 5+6 doubles and draws T (21), seat1 stands on 9+9, dealer T+7
    s = bet_all(rig(table(), "5S", "9H", "TD", "6S", "9C", "7D", "TC"))
    s = act(s, "double", 0)
    s = act(s, "stand", 1)
    seat0 = _outcome_of(s)["seats"][0]  # type: ignore[index]
    assert seat0["bet"] == 10 and seat0["delta"] == 20
    assert seat0["hands"][0]["bet"] == 20 and seat0["hands"][0]["outcome"] == "win"


def test_last_round_hand_deltas_include_the_curse() -> None:
    s = bet_all(rig(table(), "TS", "9H", "TD", "QS", "9C", "7D"))
    s = replace(s, seats=(replace(s.seats[0], hands=(replace(s.seats[0].hands[0], cursed_at=0),)), s.seats[1]))
    s = act(s, "stand", 0)
    s = act(s, "stand", 1)
    hand = _outcome_of(s)["seats"][0]["hands"][0]  # type: ignore[index]
    assert hand["cursed"] is True and hand["outcome"] == "win" and hand["delta"] == 0


def test_eliminated_seats_have_an_empty_outcome() -> None:
    s = table(3)
    s = replace(s, seats=(s.seats[0], s.seats[1], replace(s.seats[2], eliminated=True, chips=0)))
    s = bet_all(rig(s, "TS", "9H", "TD", "QS", "9C", "7D"))
    s = act(s, "stand", 0)
    s = act(s, "stand", 1)
    assert _outcome_of(s)["seats"][2] == {"seat": 2, "bet": None, "delta": 0, "hands": []}
```

Append to `backend/tests/adversarial/test_hidden_info.py` (inside the random-match loop test, after the existing assertions on `view`):

```python
                last = view["last_round"]
                if last is not None:
                    assert "chaos_hand" not in json.dumps(last)
                    assert {s["seat"] for s in last["seats"]} == set(range(3))
```

- [ ] **Step 2: Run them to see them fail**

Run: `cd backend && uv run pytest tests/unit/engine/test_blackjack_rules.py -k last_round -q`
Expected: FAIL with `KeyError: 'round'` / `'dealer'`.

Note: `bet_all` bets with `bet_all(..., amount=10)`; `test_eliminated_seats_have_an_empty_outcome` relies on `bet_all` skipping eliminated seats — if `act(..., "bet")` raises for the eliminated seat, change the helper call in that test to bet seats 0 and 1 only.

- [ ] **Step 3: Implement** — `state.py`

```python
@dataclass(frozen=True, slots=True)
class HandOutcome:
    cards: tuple[str, ...]
    bet: int
    total: int
    outcome: str  # blackjack | win | push | lose | bust
    cursed: bool
    delta: int


@dataclass(frozen=True, slots=True)
class SeatOutcome:
    seat: SeatId
    bet: int | None  # the initial bet of the betting phase (before double or split)
    delta: int
    hands: tuple[HandOutcome, ...]


@dataclass(frozen=True, slots=True)
class RoundResult:
    round_no: int
    deltas: tuple[int, ...]  # chips won/lost per seat in the last round
    dealer_cards: tuple[str, ...]
    dealer_total: int
    dealer_busted: bool
    dealer_natural: bool
    seats: tuple[SeatOutcome, ...]
```

`rules.py`, in `_finish_round` (replace the per-seat settlement loop and the `last_round=` construction):

```python
        deltas: list[int] = []
        seats: list[Seat] = []
        outcomes: list[SeatOutcome] = []
        for s in state.seats:
            if s.eliminated:
                deltas.append(0)
                seats.append(s)
                outcomes.append(SeatOutcome(s.seat, None, 0, ()))
                continue
            delta = 0
            hands: list[HandOutcome] = []
            for hand in s.hands:
                result = self._settle_hand(hand, target, dealer_total, dealer_bust, dealer_natural)
                hand_delta = result - (hand.bet if hand.cursed else 0)
                delta += hand_delta
                hands.append(
                    HandOutcome(
                        cards=hand.cards,
                        bet=hand.bet,
                        total=hand_total(hand.cards, target)[0],
                        outcome=self._outcome(hand, result, target),
                        cursed=hand.cursed,
                        delta=hand_delta,
                    )
                )
                if result > 0:
                    facts.append(
                        Fact("hand_won", {"seat": s.seat, "natural": self._is_natural(hand, target)})
                    )
            delta = max(delta, -s.chips)  # a cursed loss can cost more than the stack
            deltas.append(delta)
            seats.append(replace(s, chips=s.chips + delta))
            outcomes.append(SeatOutcome(s.seat, s.bet, delta, tuple(hands)))
            facts.append(Fact("round_settled", {"seat": s.seat, "delta": delta}))
        state = replace(
            state,
            seats=tuple(seats),
            last_round=RoundResult(
                round_no=state.round_no,
                deltas=tuple(deltas),
                dealer_cards=state.dealer,
                dealer_total=dealer_total,
                dealer_busted=dealer_bust,
                dealer_natural=dealer_natural,
                seats=tuple(outcomes),
            ),
        )
```

Add the helper next to `_settle_hand`:

```python
    def _outcome(self, hand: PlayerHand, result: int, target: int) -> str:
        if hand_total(hand.cards, target)[0] > target:
            return "bust"
        if result > 0:
            return "blackjack" if self._is_natural(hand, target) else "win"
        return "push" if result == 0 else "lose"
```

In `_render`, replace the `"last_round"` entry with `self._render_last_round(state.last_round)` and add:

```python
    def _render_last_round(self, last: RoundResult | None) -> dict[str, Any] | None:
        """The public outcome of the settled round: the hole card is revealed at settlement."""
        if last is None:
            return None
        return {
            "round": last.round_no,
            "deltas": list(last.deltas),
            "dealer_total": last.dealer_total,
            "dealer_busted": last.dealer_busted,
            "dealer": {
                "cards": list(last.dealer_cards),
                "total": last.dealer_total,
                "busted": last.dealer_busted,
                "natural": last.dealer_natural,
            },
            "seats": [
                {
                    "seat": seat.seat,
                    "bet": seat.bet,
                    "delta": seat.delta,
                    "hands": [
                        {
                            "cards": list(h.cards),
                            "bet": h.bet,
                            "total": h.total,
                            "outcome": h.outcome,
                            "cursed": h.cursed,
                            "delta": h.delta,
                        }
                        for h in seat.hands
                    ],
                }
                for seat in last.seats
            ],
        }
```

Import `HandOutcome, SeatOutcome` in `rules.py`. Update any existing test that builds `RoundResult(...)` positionally (grep `RoundResult(`).

- [ ] **Step 4: Run the engine and adversarial suites**

Run: `cd backend && uv run pytest tests/unit tests/property tests/adversarial -q && uv run mypy --strict app && uv run ruff check && uv run ruff format --check && uv run lint-imports`
Expected: all pass (property test `replay(seed, actions) == live` covers the new fields).

- [ ] **Step 5: Commit and PR**

```bash
git add backend
git commit -m "feat(blackjack): expose the public outcome of each settled round"
```

---

### Task 2: Visual foundation (tokens, fonts, base components, the room)

**Files:**
- Modify: `frontend/package.json` (fonts), `frontend/src/main.tsx`, `frontend/src/index.css`, `DESIGN.md`
- Modify: `frontend/src/design/{BevelButton,Panel,PlayingCard}.tsx`, `frontend/src/design/contrast.test.ts`, `frontend/src/design/components.test.tsx`
- Create: `frontend/src/design/SalleRoom.tsx`, `frontend/src/design/Chip.tsx`, `frontend/src/design/BalancePlaque.tsx`
- Delete: `frontend/src/design/{SwirlBackground.tsx,swirl.ts,swirl.test.tsx,CrtOverlay.tsx}`
- Modify: `frontend/src/app/AppShell.tsx`, `frontend/src/app/AppShell.test.tsx`, `frontend/src/pages/SettingsPage.tsx` (drop CRT toggle), i18n (`settings.crt` removed)
- Modify (mechanical token renames): every `.tsx` using `night`, `ink`, `felt-dark`, `orange`, `blue`, `red`, `gold`, `boss` classes (list below)

**Interfaces:**
- Produces: tokens `room, room-raised, felt, felt-edge, gold, gold-light, gold-deep, ivory, ivory-dim, bordeaux, bordeaux-light, danger, chaos-mint, chaos-uv, chaos-ink, chaos-text, boss, ceremony, card, card-red, card-black`; fonts `--font-display: "Limelight"`, `--font-body: "Josefin Sans"`.
- Produces: `BevelButton` variants `'primary' | 'secondary' | 'danger' | 'ceremony'` (old `blue`/`ghost` → `secondary`, `red` → `danger`, `gold` → `ceremony`).
- Produces: `<Chip color="ivory" | "bordeaux" | "green" size? />`, `<ChipStack count={n} />`, `<BalancePlaque value={number} held?: number | null />` with `data-reward="balance"` and `data-reward="stack"` hooks for Task 4.
- Produces: `<SalleRoom />` (fixed background: lacquer, grain, double gold frame).

- [ ] **Step 1: Failing tests** — rewrite `contrast.test.ts` pairs and approved colors:

```ts
const TEXT_PAIRS: [string, string][] = [
  ['ivory', 'room'], ['ivory', 'room-raised'], ['ivory', 'felt'], ['ivory', 'felt-edge'],
  ['ivory-dim', 'room'], ['ivory-dim', 'room-raised'], ['ivory-dim', 'felt-edge'],
  ['gold-light', 'room'], ['gold-light', 'felt-edge'], ['room', 'gold-light'], ['room', 'gold-deep'],
  ['bordeaux-light', 'room'], ['danger', 'room'], ['danger', 'felt-edge'],
  ['chaos-mint', 'chaos-ink'], ['chaos-text', 'chaos-ink'],
  ['ceremony', 'boss'], ['boss', 'ceremony'],
  ['card-red', 'card'], ['card-black', 'card'],
]

it('keeps the colors approved in the spec', () => {
  expect(tokens).toMatchObject({
    room: '#0c1612', felt: '#14583c', gold: '#d4af37', 'gold-light': '#f3dd92', ivory: '#f6efdc',
    bordeaux: '#6b1020', 'chaos-mint': '#3cffd0', 'chaos-uv': '#5200ff', boss: '#000000', ceremony: '#ffc000',
  })
})
```

(Delete the swirl luminance test.) In `components.test.tsx` replace the two CRT tests with:

```tsx
it('draws the room under everything, without blocking taps', () => {
  render(<SalleRoom />)
  const room = screen.getByTestId('salle-room')
  expect(room.className).toMatch(/pointer-events-none/)
  expect(room.className).toMatch(/fixed/)
})

it('renders a balance plaque that shows the held value while a reward plays', () => {
  const { rerender } = render(<BalancePlaque value={1150} held={1000} />)
  expect(screen.getByTestId('balance-value')).toHaveTextContent('1.000')
  rerender(<BalancePlaque value={1150} held={null} />)
  expect(screen.getByTestId('balance-value')).toHaveTextContent('1.150')
})
```

Update `AppShell.test.tsx`: drop CRT expectations; the "skip link" test asserts `screen.getByTestId('salle-room')` instead of the CRT film.

- [ ] **Step 2: Run** `cd frontend && npx vitest run src/design src/app` → FAIL (missing tokens/components).

- [ ] **Step 3: Implement**
  - `npm i @fontsource/limelight @fontsource/josefin-sans && npm rm @fontsource/pixelify-sans @fontsource-variable/rubik`
  - `main.tsx`: replace the three font imports with `import '@fontsource/limelight'`, `import '@fontsource/josefin-sans/600.css'`, `import '@fontsource/josefin-sans/700.css'`.
  - `index.css` `@theme` colors (replace the whole color block):

```css
  --color-room: #0c1612;
  --color-room-raised: #12201a;
  --color-felt: #14583c;
  --color-felt-edge: #0a3524;
  --color-gold: #d4af37;
  --color-gold-light: #f3dd92;
  --color-gold-deep: #c9a23c;
  --color-ivory: #f6efdc;
  --color-ivory-dim: #c8bfa6;
  --color-bordeaux: #6b1020;
  --color-bordeaux-light: #f2a0a8;
  --color-danger: #ff8a7a;
  --color-chaos-mint: #3cffd0;
  --color-chaos-uv: #5200ff;
  --color-chaos-ink: #12063a;
  --color-chaos-text: #eafff7;
  --color-boss: #000000;
  --color-ceremony: #ffc000;
  --color-card: #fdfbf6;
  --color-card-red: #c3172a;
  --color-card-black: #15151a;
  --font-display: "Limelight", Georgia, serif;
  --font-body: "Josefin Sans", system-ui, sans-serif;
```

  Remove `--animate-swirl`, the `swirl` keyframes, `neon-breathe` and `@utility neon-glow`. Replace `@utility card-back` background with `repeating-linear-gradient(45deg, var(--color-room) 0 5px, var(--color-gold) 5px 6px)` on `var(--color-room)`. `html { background: var(--color-room) }`, `body { color: var(--color-ivory) }`, `:focus-visible { outline: 3px solid var(--color-gold-light) }`. Add the grain utility:

```css
@utility salle-grain {
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>");
}
```

  - `SalleRoom.tsx`:

```tsx
/** The room behind every page: lacquer, grain and the double gold frame (DESIGN.md §1). */
export function SalleRoom() {
  return (
    <div data-testid="salle-room" aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-room">
      <div className="salle-grain absolute inset-0 opacity-[0.14] mix-blend-overlay" />
      <div className="absolute inset-3 rounded-[22px] border border-gold/45 sm:inset-5">
        <div className="absolute inset-[5px] rounded-[18px] border border-gold/25" />
      </div>
    </div>
  )
}
```

  - `BevelButton.tsx` variants/classes:

```tsx
type Variant = 'primary' | 'secondary' | 'danger' | 'ceremony'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-[linear-gradient(var(--color-gold-light),var(--color-gold-deep))] text-room border-gold-light',
  secondary: 'bg-room text-gold-light border-gold',
  danger: 'bg-room text-bordeaux-light border-bordeaux-light',
  ceremony: 'bg-ceremony text-boss border-ceremony', // victory, boss, ascension only
}
// base classes: 'inline-flex items-center justify-center gap-2 whitespace-nowrap select-none rounded-full border
// font-body font-bold tracking-wide transition-[translate] duration-150 ease-snappy hover:-translate-y-px
// active:translate-y-0.5 disabled:pointer-events-none disabled:opacity-40 min-h-11 min-w-11'
```

  - `Panel.tsx` tones: `night` → `room: 'bg-room/85 border-gold/45'` (plus an inner ring `ring-1 ring-inset ring-gold/25 ring-offset-0`), `felt: 'border-gold bg-[radial-gradient(80%_60%_at_50%_10%,var(--color-felt),var(--color-felt-edge)_75%)]'`, `boss: 'bg-boss border-ceremony'`, `chaos: 'bg-chaos-ink border-chaos-mint'`. Base: `rounded-2xl border p-4`. Default tone `room`.
  - `PlayingCard.tsx`: `border border-gold bg-card font-body font-bold`; cursed → `ring-2 ring-chaos-uv` (static, no glow).
  - `Chip.tsx` and `BalancePlaque.tsx`:

```tsx
const CHIP_COLORS = { ivory: '#f3ebd9', bordeaux: '#6b1020', green: '#14583c' } as const
export type ChipColor = keyof typeof CHIP_COLORS

/** A clay chip: body, edge spots and inlay ring, drawn with gradients. */
export function Chip({ color = 'bordeaux', size = 30 }: { color?: ChipColor; size?: number }) {
  const c = CHIP_COLORS[color]
  return (
    <span aria-hidden className="inline-block rounded-full shadow-[0_3px_0_rgb(0_0_0/0.35)]"
      style={{ width: size, height: size, background:
        `radial-gradient(circle, ${c} 0 37%, #fff 38% 41%, ${c} 42% 62%, transparent 63%), repeating-conic-gradient(${c} 0 22deg, #f6f1e4 22deg 34deg)` }} />
  )
}

/** A short stack of chips seen from the side. */
export function ChipStack({ count }: { count: number }) {
  const colors: ChipColor[] = ['ivory', 'bordeaux', 'green']
  return (
    <span aria-hidden data-reward="stack" className="relative inline-block h-16 w-[34px]">
      {Array.from({ length: Math.max(1, Math.min(8, count)) }, (_, i) => (
        <i key={i} className="absolute left-0 h-2.5 w-[34px] rounded-[50%] shadow-[inset_0_-3px_0_rgb(0_0_0/0.25),0_1px_0_rgb(0_0_0/0.4)]"
          style={{ bottom: i * 7, background: CHIP_COLORS[colors[i % 3]!],
            backgroundImage: 'repeating-linear-gradient(90deg, transparent 0 5px, rgb(255 255 255 / .75) 5px 8px)' }} />
      ))}
    </span>
  )
}
```

```tsx
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ChipStack } from './Chip'

/** The player's balance: a chip stack and the number. While a reward plays it shows `held`. */
export function BalancePlaque({ value, held = null }: { value: number; held?: number | null }) {
  const { i18n } = useTranslation()
  const format = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language])
  const shown = held ?? value
  return (
    <span data-reward="balance" className="inline-flex items-end gap-2.5">
      <ChipStack count={2 + Math.floor(Math.max(0, shown - 1000) / 120) + 3} />
      <span className="relative font-display text-2xl text-gold-light tabular-nums">
        <span data-reward="aura" aria-hidden className="pointer-events-none absolute -inset-4 rounded-full opacity-0 blur-[4px] bg-[radial-gradient(closest-side,rgb(255_190_60/0.75),rgb(255_120_20/0.35)_55%,transparent)]" />
        <span className="sr-only">{format.format(value)}</span>
        <span data-testid="balance-value" data-reward="balance-value" aria-hidden>{format.format(shown)}</span>
      </span>
    </span>
  )
}
```

  - `AppShell.tsx`: replace `<SwirlBackground />` and `<CrtOverlay … />` with `<SalleRoom />`; drop `crt` from `Settings`. `SettingsPage.tsx`: delete the CRT `<label>` block; remove `settings.crt` from both i18n files.
  - Mechanical renames in components and pages: `bg-night`→`bg-room`, `text-night`→`text-room`, `night-raised`→`room-raised`, `text-ink-dim`→`text-ivory-dim`, `text-ink`→`text-ivory`, `bg-ink/10`→`bg-ivory/10`, `felt-dark`→`felt-edge`, `text-gold` (RoomPage podium)→`text-ceremony`, `text-gold`/`border-gold` (BlackjackTable chips and countdown)→`text-gold-light`/`border-gold`, `text-red`/`border-red` (countdown ≤ 5 s)→`text-danger`/`border-danger`, `bg-red/80` (RoomPage alert)→`bg-bordeaux/90`, `variant="red"`→`"danger"`, `variant="blue"`/`"ghost"`→`"secondary"`, `variant="gold"`→`"ceremony"`, `font-display` stays (now Limelight).
  - `DESIGN.md`: rewrite §1–§9 for the Salle Privée (room, palette table from Global Constraints with roles, typography, components, chaos cartouche, motion rules of spec §3.5 and §5, accessibility, anti-patterns: no swirl, no CRT, no neon outer glow, no loops at rest, mint/UV only for chaos, black+ceremony only for victory).

- [ ] **Step 4: Gate** `cd frontend && npm run lint && npm run typecheck && npm test && npm run build` → green. `grep -rn "Pixelify\|Rubik\|swirl\|Crt" src` → nothing.

- [ ] **Step 5: Real run** (Vite + backend, headless Chrome, 1280×800 and 360×740): hub, sign-in, settings render in the new room with no CSP errors and no sideways scroll. Commit `feat(design): Salle Privée tokens, fonts, base components and room`, PR with screenshots.

---

### Task 3: Table and lobby in the Salle Privée

**Files:**
- Create: `frontend/src/design/DecoFan.tsx`, `frontend/src/games/blackjack/ChaosCartouche.tsx` (replaces `ChaosBanner.tsx`)
- Modify: `frontend/src/games/blackjack/BlackjackTable.tsx`, `BlackjackTable.test.tsx`, `frontend/src/pages/RoomPage.tsx`
- Delete: `frontend/src/games/blackjack/ChaosBanner.tsx`

**Interfaces:**
- Produces: `<DecoFan />` with `data-reward="fan"` and a child `data-reward="fan-sweep"` (Task 4 adds the sweep class); `<ChaosCartouche active={ChaosEventView[]} pending={ChaosEventView[]} names={string[]} />`; `BlackjackTable` renders `<BalancePlaque value={mySeat.chips} held={held} />` (prop `held?: number | null`, default null) and a `data-reward="stage"` wrapper with `position: relative; overflow: hidden`.

- [ ] **Step 1: Failing tests** (`BlackjackTable.test.tsx`; replace the neon-glow test)

```tsx
it('shows the active chaos event in an art deco cartouche and the next one below it', () => {
  const view = makeView({ events: {
    active: [{ id: 'blackjack.moving_target', params: { target: 25 }, owner: null, remaining: 1 }],
    pending: [{ id: 'blackjack.drunk_dealer', params: { variant: 'stand_on_15', threshold: 15 }, owner: null, remaining: 1 }],
  } })
  render(<BlackjackTable view={view} names={['Ana', 'Bot 2']} />)
  const cartouche = screen.getByRole('region', { name: 'Eventos de caos' })
  expect(cartouche).toHaveTextContent('Limite móvel')
  expect(screen.getByText('Próximo turno:')).toBeInTheDocument()
  expect(screen.getByText('Dealer bêbado')).toBeInTheDocument()
  expect(document.querySelector('.neon-glow')).toBeNull()
})

it('shows my balance on a plaque that holds the old value while a reward plays', () => {
  render(<BlackjackTable view={makeView()} names={['Ana', 'Bot 2']} held={980} />)
  expect(screen.getByTestId('balance-value')).toHaveTextContent('980')
})

it('draws the art deco fan behind the dealer', () => {
  render(<BlackjackTable view={makeView()} names={['Ana', 'Bot 2']} />)
  expect(document.querySelector('[data-reward="fan"]')).not.toBeNull()
})
```

Existing expectations that change text: `Ativo: Limite móvel` → the cartouche shows the name and the description (`O alvo vira 19 nesta rodada. O dealer para em 15.`) and `jogada por Bot 2`; `Próximo turno: Dealer bêbado` is split as above.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**
  - `DecoFan.tsx`:

```tsx
/** Gold rays in a half circle behind the dealer; still at rest, swept with light on a win. */
export function DecoFan() {
  return (
    <div data-reward="fan" aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-[260px] w-[520px] -translate-x-1/2 overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-[520px] rounded-full bg-[repeating-conic-gradient(from_270deg_at_50%_50%,rgb(212_175_55/0.38)_0_1.2deg,transparent_1.2deg_9deg)] [mask:linear-gradient(#000_50%,transparent_50%)]" />
      <div data-reward="fan-sweep" className="fan-sweep absolute inset-x-0 top-0 h-[260px] overflow-hidden rounded-t-[260px]" />
    </div>
  )
}
```

    with CSS in `index.css`:

```css
.fan-sweep::before { content: ""; position: absolute; inset: -40%; opacity: 0;
  background: conic-gradient(from 180deg, transparent 0 40%, rgb(255 226 140 / .65) 48%, transparent 56%); }
.fan-sweep.go::before { animation: fan-sweep 1.1s ease-in-out both; }
@keyframes fan-sweep { 0% { transform: rotate(-80deg); opacity: 0 } 15%, 85% { opacity: 1 } 100% { transform: rotate(80deg); opacity: 0 } }
```

  - `ChaosCartouche.tsx` (no fan ornaments):

```tsx
import { useTranslation } from 'react-i18next'
import type { ChaosEventView } from '../../net/protocol'

const SHAPE = '[clip-path:polygon(16px_0,calc(100%-16px)_0,100%_50%,calc(100%-16px)_100%,16px_100%,0_50%)]'

function describe(t: (k: string, o?: Record<string, unknown>) => string, event: ChaosEventView): string {
  const params = event.params as { target?: number; threshold?: number }
  return t(`events.${event.id}.desc`, { target: params.target, stand: params.target !== undefined ? params.target - 4 : undefined, threshold: params.threshold })
}

/** Chaos in the Salle Privée: a mint double-ruled cartouche; mint and ultraviolet appear nowhere else. */
export function ChaosCartouche({ active, pending, names }: { active: ChaosEventView[]; pending: ChaosEventView[]; names: string[] }) {
  const { t } = useTranslation()
  if (active.length === 0 && pending.length === 0) return null
  return (
    <section aria-label={t('events.title')} aria-live="polite" className="flex flex-col items-center gap-2">
      {active.map((event) => (
        <div key={`a-${event.id}-${event.owner}`} className={`relative w-full max-w-[340px] bg-chaos-mint p-[2px] ${SHAPE}`}>
          <div className={`bg-chaos-ink p-[3px] ${SHAPE}`}>
            <div className={`bg-chaos-mint p-px ${SHAPE}`}>
              <div className={`flex min-h-11 flex-col items-center justify-center gap-0.5 bg-[linear-gradient(#1d0a55,var(--color-chaos-ink))] px-6 py-1.5 text-center ${SHAPE}`}>
                <span className="font-display text-base text-chaos-mint">{t(`events.${event.id}.name`)}</span>
                <span className="text-xs font-semibold text-chaos-text">{describe(t, event)}</span>
                {event.owner !== null && names[event.owner] && <span className="text-xs text-chaos-text/80">{t('events.by', { name: names[event.owner] })}</span>}
              </div>
            </div>
          </div>
        </div>
      ))}
      {pending.map((event) => (
        <p key={`p-${event.id}-${event.owner}`} className="rounded-full border border-chaos-mint bg-chaos-ink/70 px-4 py-1 text-xs font-semibold text-chaos-text">
          {t('events.nextLabel')} <b className="text-chaos-mint">{t(`events.${event.id}.name`)}</b>
        </p>
      ))}
    </section>
  )
}
```

    i18n: `events.nextLabel` = `"Próximo turno:"` / `"Next turn:"` (keep `events.title`).
  - `BlackjackTable.tsx`: swap `ChaosBanner` for `ChaosCartouche`; wrap the table in `<div data-reward="stage" className="relative overflow-hidden rounded-[28px]">`; dealer section becomes the felt plate with `<DecoFan />` behind the dealer cards (`Panel tone="felt"` styling from Task 2); my seat shows `<BalancePlaque value={me.chips} held={held} />` at the top right of the sticky action bar (always on screen); action bar buttons use `primary` (hit), `secondary` (stand, double, split), `ceremony` is never used here, insurance uses `secondary`, accept bust `danger`; bet presets use `secondary` and the selected one `primary`.
  - `RoomPage.tsx` lobby: seats as `Panel tone="room"` rows; share link field `bg-room-raised`; podium `Panel tone="boss"` with `text-ceremony` title.

- [ ] **Step 4: Gate + real run** (desktop and 360 px, a match with events on): no overlap, cartouche readable, no sideways scroll.

- [ ] **Step 5: Commit** `feat(blackjack-ui): Salle Privée table, chaos cartouche and lobby`, PR with screenshots.

---

### Task 4: Reward layer (round outcome staging and tiered wins)

**Files:**
- Modify: `frontend/src/net/protocol.ts` (`LastRound` types)
- Create: `frontend/src/rewards/{detect.ts,detect.test.ts,effects.ts,RewardLayer.tsx,RewardLayer.test.tsx,RoundReveal.tsx,store.ts}`
- Modify: `frontend/src/audio/sfx.ts` (+ `tick`, `chord`, `clink`), `frontend/src/games/blackjack/BlackjackTable.tsx` (mount layer, pass `held`)

**Interfaces:**
- Consumes: Task 1 JSON, Task 3 `data-reward` hooks, `BalancePlaque held`.
- Produces:

```ts
export type Outcome = 'blackjack' | 'win' | 'push' | 'lose' | 'bust'
export interface HandOutcomeView { cards: string[]; bet: number; total: number; outcome: Outcome; cursed: boolean; delta: number }
export interface SeatOutcomeView { seat: number; bet: number | null; delta: number; hands: HandOutcomeView[] }
export interface LastRound {
  round: number; deltas: number[]; dealer_total: number; dealer_busted: boolean
  dealer: { cards: string[]; total: number; busted: boolean; natural: boolean }
  seats: SeatOutcomeView[]
}
// BlackjackView.last_round: LastRound | null

export type Tier = 0 | 1 | 2 | 3
export type RewardEvent =
  | { kind: 'bet' }
  | { kind: 'deal' }
  | { kind: 'bust' }
  | { kind: 'chaos'; id: string }
  | { kind: 'card_won'; id: string }
  | { kind: 'round'; last: LastRound; mine: SeatOutcomeView | null; tier: Tier; blackjack: boolean; before: number }

export function tierFor(mine: SeatOutcomeView | null): { tier: Tier; blackjack: boolean }
export function detect(prev: BlackjackView | null, next: BlackjackView, seat: number | null): RewardEvent[]
```

- [ ] **Step 1: Failing tests** — `detect.test.ts`

```ts
import { describe, expect, it } from 'vitest'
import type { BlackjackView, LastRound, SeatOutcomeView } from '../net/protocol'
import { detect, tierFor } from './detect'

const seatOut = (delta: number, bet: number | null, outcome: 'win' | 'blackjack' | 'lose' = 'win'): SeatOutcomeView =>
  ({ seat: 0, bet, delta, hands: [{ cards: ['TS', '9H'], bet: bet ?? 0, total: 19, outcome, cursed: false, delta }] })

function view(over: Partial<BlackjackView> = {}): BlackjackView {
  return {
    game: 'blackjack', phase: 'betting', round: 2, total_rounds: 10, target: 21, dealer_threshold: 17, min_bet: 10, max_bet: 500,
    dealer: { cards: [], hidden: 0, total: null }, turn: null, events: { active: [], pending: [] }, draft: { enabled: false, stake: null },
    shoe_remaining: 300, last_round: null,
    seats: [{ seat: 0, chips: 1000, eliminated: false, bet: null, hands: [], insurance_uses: 0, chaos_hand_size: 0, chaos_hand: null, pending_discard: false }],
    you: { seat: 0, chaos_hand: [], legal: ['bet'], playable_cards: [], bet_limits: { min: 10, max: 500 } },
    ...over,
  }
}
const last = (round: number, mine: SeatOutcomeView): LastRound => ({
  round, deltas: [mine.delta], dealer_total: 26, dealer_busted: true,
  dealer: { cards: ['KC', '7D', '9S'], total: 26, busted: true, natural: false }, seats: [mine] })

describe('tierFor', () => {
  it.each([
    [seatOut(10, 10), 1, false], [seatOut(15, 10, 'blackjack'), 2, true], [seatOut(15, 10), 2, false],
    [seatOut(20, 10), 3, false], [seatOut(0, 10), 0, false], [seatOut(-10, 10, 'lose'), 0, false], [seatOut(5, null), 1, false],
  ] as const)('%o is tier %i', (mine, tier, blackjack) => {
    expect(tierFor(mine)).toEqual({ tier, blackjack })
  })
  it('uses the seat delta over the initial bet for split hands with mixed results', () => {
    const split: SeatOutcomeView = { seat: 0, bet: 10, delta: 0, hands: [
      { cards: ['8S', 'TD'], bet: 10, total: 18, outcome: 'win', cursed: false, delta: 10 },
      { cards: ['8H', '9C'], bet: 10, total: 17, outcome: 'lose', cursed: false, delta: -10 } ] }
    expect(tierFor(split)).toEqual({ tier: 0, blackjack: false })
  })
})

describe('detect', () => {
  it('never celebrates the first view (reconnect or late join)', () => {
    expect(detect(null, view({ last_round: last(1, seatOut(150, 100, 'blackjack')) }), 0)).toEqual([])
  })
  it('celebrates a newly settled round with my outcome and the balance before it', () => {
    const prev = view({ round: 1, seats: [{ ...view().seats[0]!, chips: 1000 }] })
    const next = view({ round: 2, last_round: last(1, seatOut(150, 100, 'blackjack')), seats: [{ ...view().seats[0]!, chips: 1150 }] })
    expect(detect(prev, next, 0)).toEqual([expect.objectContaining({ kind: 'round', tier: 2, blackjack: true, before: 1000 })])
  })
  it('spectators get the round staging but no personal events', () => {
    const prev = view({ round: 1, you: null })
    const next = view({ round: 2, you: null, last_round: last(1, seatOut(150, 100, 'blackjack')) })
    expect(detect(prev, next, null)).toEqual([expect.objectContaining({ kind: 'round', mine: null, tier: 0 })])
  })
  it('reports my bet, new cards, a bust, a new chaos announcement and a won chaos card', () => {
    const base = view({ phase: 'playing', seats: [{ ...view().seats[0]!, bet: 10, hands: [{ cards: ['TS', '6H'], bet: 10, total: 16, soft: false, doubled: false, stood: false, busted: false, cursed: false, bust_pending: false }] }] })
    expect(detect(view(), view({ seats: [{ ...view().seats[0]!, bet: 10 }] }), 0)).toContainEqual({ kind: 'bet' })
    const hit = { ...base, seats: [{ ...base.seats[0]!, hands: [{ ...base.seats[0]!.hands[0]!, cards: ['TS', '6H', 'KC'], total: 26, busted: true }] }] }
    expect(detect(base, hit, 0)).toEqual(expect.arrayContaining([{ kind: 'deal' }, { kind: 'bust' }]))
    const announced = { ...base, events: { active: [], pending: [{ id: 'blackjack.drunk_dealer', params: {}, owner: null, remaining: 1 }] } }
    expect(detect(base, announced, 0)).toContainEqual({ kind: 'chaos', id: 'blackjack.drunk_dealer' })
    const won = { ...base, phase: 'over' as const, you: { ...base.you!, chaos_hand: ['blackjack.cursed_card'] } }
    expect(detect(base, won, 0)).toContainEqual({ kind: 'card_won', id: 'blackjack.cursed_card' })
  })
  it('finds nothing when nothing changed', () => {
    expect(detect(view(), view(), 0)).toEqual([])
  })
})
```

`RewardLayer.test.tsx` (fake timers; jsdom has no `Element.animate`, so effects fall back to timeouts):

```tsx
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { RewardLayer } from './RewardLayer'
import { useRewardStore } from './store'
// helpers view()/last()/seatOut() as in detect.test.ts (export them from a shared test fixture file `rewards/fixtures.ts`)
import { last, seatOut, view } from './fixtures'

describe('RewardLayer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { vi.useRealTimers(); setUserReducedMotion(null); useRewardStore.getState().reset() })

  it('stages a blackjack: the word, the amount, then the real balance', () => {
    const prev = view({ round: 1 })
    const next = view({ round: 2, last_round: last(1, seatOut(150, 100, 'blackjack')), seats: [{ ...view().seats[0]!, chips: 1150 }] })
    const { rerender } = render(<RewardLayer view={prev} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={next} seat={0} names={['Ana']} />)
    act(() => vi.advanceTimersByTime(1500))
    expect(screen.getByText('Blackjack')).toBeInTheDocument()
    expect(screen.getByText('+150')).toBeInTheDocument()
    expect(useRewardStore.getState().held).toBe(1000)
    act(() => vi.advanceTimersByTime(6000))
    expect(screen.queryByText('Blackjack')).toBeNull()
    expect(useRewardStore.getState().held).toBeNull()
  })

  it('skips to the end when the staging is tapped', () => {
    const { rerender } = render(<RewardLayer view={view({ round: 1 })} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={view({ round: 2, last_round: last(1, seatOut(20, 10)) })} seat={0} names={['Ana']} />)
    act(() => vi.advanceTimersByTime(100))
    act(() => screen.getByRole('button', { name: 'Pular' }).click())
    act(() => vi.advanceTimersByTime(50))
    expect(useRewardStore.getState().held).toBeNull()
    expect(screen.queryByRole('button', { name: 'Pular' })).toBeNull()
  })

  it('queues events that arrive while one plays', () => {
    const r1 = view({ round: 2, last_round: last(1, seatOut(20, 10)) })
    const r2 = { ...r1, events: { active: [], pending: [{ id: 'blackjack.drunk_dealer', params: {}, owner: null, remaining: 1 }] } }
    const { rerender } = render(<RewardLayer view={view({ round: 1 })} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={r1} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={r2} seat={0} names={['Ana']} />)
    act(() => vi.advanceTimersByTime(8000))
    expect(useRewardStore.getState().played).toEqual(['round', 'chaos'])
  })

  it('shows results at once with reduced motion', () => {
    setUserReducedMotion(true)
    const { rerender } = render(<RewardLayer view={view({ round: 1 })} seat={0} names={['Ana']} />)
    rerender(<RewardLayer view={view({ round: 2, last_round: last(1, seatOut(400, 100)) })} seat={0} names={['Ana']} />)
    act(() => vi.advanceTimersByTime(10))
    expect(screen.getByText('+400')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(1500))
    expect(useRewardStore.getState().held).toBeNull()
  })
})
```

- [ ] **Step 2: Run** `npx vitest run src/rewards` → FAIL (modules missing).

- [ ] **Step 3: Implement**
  - `protocol.ts`: add the types above; `last_round: LastRound | null`.
  - `detect.ts`:

```ts
import type { BlackjackView, SeatOutcomeView } from '../net/protocol'

export type Tier = 0 | 1 | 2 | 3
export type RewardEvent =
  | { kind: 'bet' } | { kind: 'deal' } | { kind: 'bust' }
  | { kind: 'chaos'; id: string } | { kind: 'card_won'; id: string }
  | { kind: 'round'; last: NonNullable<BlackjackView['last_round']>; mine: SeatOutcomeView | null; tier: Tier; blackjack: boolean; before: number }

/** Spec §5.3: the seat's delta over its initial bet (a doubled win or a split double win reach 2). */
export function tierFor(mine: SeatOutcomeView | null): { tier: Tier; blackjack: boolean } {
  if (!mine || mine.delta <= 0) return { tier: 0, blackjack: false }
  const blackjack = mine.hands.some((h) => h.outcome === 'blackjack')
  const ratio = mine.bet ? mine.delta / mine.bet : 0
  return { tier: ratio >= 2 ? 3 : blackjack || ratio >= 1.5 ? 2 : 1, blackjack }
}

const cardsOnTable = (v: BlackjackView) =>
  v.dealer.cards.length + v.dealer.hidden + v.seats.reduce((n, s) => n + s.hands.reduce((m, h) => m + h.cards.length, 0), 0)

/** What changed between two views of the same match, as reward events (spec §5.1). */
export function detect(prev: BlackjackView | null, next: BlackjackView, seat: number | null): RewardEvent[] {
  if (!prev) return []
  const out: RewardEvent[] = []
  const mine = seat === null ? null : next.seats[seat] ?? null
  const before = seat === null ? null : prev.seats[seat] ?? null
  if (next.last_round && next.last_round.round !== prev.last_round?.round) {
    const outcome = seat === null ? null : next.last_round.seats.find((s) => s.seat === seat) ?? null
    out.push({ kind: 'round', last: next.last_round, mine: outcome, ...tierFor(outcome), before: before?.chips ?? 0 })
  }
  if (next.round === prev.round) {
    if (mine && before && before.bet === null && mine.bet !== null) out.push({ kind: 'bet' })
    if (cardsOnTable(next) > cardsOnTable(prev)) out.push({ kind: 'deal' })
    if (mine && before && mine.hands.some((h, i) => h.busted && !before.hands[i]?.busted)) out.push({ kind: 'bust' })
  }
  const known = new Set(prev.events.pending.map((e) => `${e.id}:${e.owner}`))
  for (const e of next.events.pending) if (!known.has(`${e.id}:${e.owner}`)) out.push({ kind: 'chaos', id: e.id })
  const had = prev.you?.chaos_hand.length ?? 0
  const has = next.you?.chaos_hand ?? []
  if (has.length > had && (next.phase === 'discarding' || next.phase === 'over')) out.push({ kind: 'card_won', id: has[has.length - 1]! })
  return out
}
```

  - `store.ts` (zustand): `{ held: number | null; played: string[]; setHeld(n | null); markPlayed(kind); reset() }`.
  - `effects.ts`: `pop(stage, text, { top, size, delay })`, `flyChips(stage, target, count, delay)`, `countUp(el, from, to, ms, intensity, format)`, `shake(el, px, ms)`, `sweep(fanSweep)`, `burst(tier)`. Each starts the visual with `el.animate?.(...)` when available and resolves on a `setTimeout` of the same duration, so tests with fake timers and jsdom work; each resolves immediately when `prefersReducedMotion()`. Timings and keyframes copy the approved mockup (spec §5.3 table): pop overshoot `scale 0 → 1.45 → 0.92 → 1.05 → 1` over 1500 ms; chips 700 ms each, 70 ms apart; count 520/1000/1400 ms with per-tick jitter `intensity × 2.2 px`; shake 7 px/520 ms (tier 3); confetti colors `#ffc000 #f3dd92 #fff1b8 #d4af37`.
  - `sfx.ts`: `tick(step: number, total: number)` (triangle, `520 × 2^(step/total × 1.4)` Hz, 70 ms), `chord()` (523/659/784/1046 Hz, 70 ms apart), `clink()` (2 short square blips) — all silent before the first gesture, like `play`.
  - The plaque lives in the sticky action bar, outside the stage (Task 3): `flyChips` draws its chips in a `fixed` layer from viewport coordinates, so the stage's `overflow: hidden` does not clip them.
  - `RoundReveal.tsx`: overlay inside the stage showing `last.dealer.cards` (first face up, second flipping at 300 ms, the rest appearing every 350 ms), my hands with an outcome label (`blackjack`, `ganhou`, `empate`, `perdeu`, `estourou` from i18n `rewards.outcome.*`), other seats' `+X`/`−X`; a full-size transparent button "Pular" (`rewards.skip`) on top that calls `onSkip`.
  - `RewardLayer.tsx`: keeps `prev` in a ref, calls `detect` on each new `view`, appends to a queue, plays one event at a time (round → `RoundReveal` then the tier sequence: tier ≥ 1 pops `+delta`, blackjack pops `Blackjack`, tier ≥ 2 sweeps the fan and plays `chord`, tier 3 shakes and flashes; chips fly to `[data-reward="stack"]`; balance counts from `before` to `before + delta` on `[data-reward="balance-value"]` while `held = before`, then `held = null`); `bet` → `clink`; `deal` → existing `play('card')`; `bust` → shake the stage 3 px/250 ms; `chaos` → existing `play('chaos')` + cartouche gleam; `card_won` → pop the card name. Records `markPlayed(kind)` after each event. Skip resolves the current event at once (held → null, overlays removed).
  - `BlackjackTable.tsx`: render `<RewardLayer view={view} seat={you?.seat ?? null} names={names} />` inside the stage when `onAction` or spectating (not in replays); pass `held={useRewardStore((s) => s.held)}` to the plaque. Remove the old card-count sound effect (now `deal`).
  - i18n (both languages): `rewards.skip` (`Pular` / `Skip`), `rewards.outcome.{blackjack,win,push,lose,bust}`.

- [ ] **Step 4: Gate + E2E + real run** (play several rounds; see a tier 1 win, a blackjack and a doubled win; spectate one round; reduced motion on). `npm run lint && npm run typecheck && npm test && npm run build`; `PW_CHANNEL=chrome npx playwright test` against the stack.

- [ ] **Step 5: Commit** `feat(rewards): stage each round outcome and celebrate wins in three tiers`, PR with screenshots.

---

### Task 5: Match victory screen

**Files:**
- Create: `frontend/src/rewards/VictoryScreen.tsx`, `VictoryScreen.test.tsx`
- Modify: `frontend/src/pages/RoomPage.tsx`, `frontend/e2e/fixtures.ts` (close the overlay), i18n (`victory.title`, `victory.total`, `victory.continue`)

**Interfaces:**
- Consumes: `store.over` (`MatchResult`, `seed`, `replayUrl`), `effects.ts` (`countUp`, `shake`, `burst`), `sfx.chord`.
- Produces: `<VictoryScreen result={MatchResult} me={number} names={string[]} isHost={boolean} onRematch={() => void} onClose={() => void} />`, a `role="dialog"` with `aria-modal`, focus on its primary button, Escape closes.

- [ ] **Step 1: Failing test**

```tsx
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { VictoryScreen } from './VictoryScreen'

const result = { winners: [0], scores: { '0': 2340, '1': 1610, '2': 870 }, seats: ['ana_1', 'bia_2', 'Bot 3'], data: {} }

describe('VictoryScreen', () => {
  it('crowns the winner, counts the total and lists the podium', async () => {
    vi.useFakeTimers()
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost onRematch={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: 'Vitória' })).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(4000))
    expect(screen.getByTestId('victory-total')).toHaveTextContent('2.340')
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['1. ana_1 2.340', '2. bia_2 1.610', '3. Bot 3 870'])
    vi.useRealTimers()
  })

  it('lets the host rematch and anyone close it with Escape', async () => {
    const onRematch = vi.fn(), onClose = vi.fn()
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost onRematch={onRematch} onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'Revanche' }))
    expect(onRematch).toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })

  it('offers only Continuar to a non-host winner', () => {
    render(<VictoryScreen result={result} me={0} names={result.seats} isHost={false} onRematch={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Revanche' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement** — overlay `fixed inset-0 z-40 bg-[radial-gradient(70%_50%_at_50%_40%,rgb(40_28_0/0.92),rgb(0_0_0/0.96))]`: crown `♛︎` (text glyph) dropping 700 ms; "Vitória" letters (`victory.title`) each a span dropping with 90 ms stagger; confetti rain for 2.6 s; total counting `0 → scores[me]` over 2.2 s starting at 1 s with the aura; final burst + 6 px shake; podium `<ol>` rows sliding in 160 ms apart (my row `bg-ceremony text-boss`); buttons: host → `Revanche` (`ceremony`) + `Continuar` (`secondary`); others → `Continuar`. Reduced motion: everything shown at once. `RoomPage`: when `over` arrives and I am among the winners, render `<VictoryScreen …/>` until closed or the rematch starts (`store.match.id !== over.matchId`); the lobby podium stays underneath (E2E relies on it). `e2e/fixtures.ts` `playUntilPodium`: after the podium heading appears, `await page.getByRole('button', { name: 'Continuar' }).click().catch(() => {})`; `room-match.spec.ts` keeps clicking the lobby `Revanche`.

- [ ] **Step 4: Gate + E2E + real run** (win a short match to see the screen on desktop and 360 px).

- [ ] **Step 5: Commit** `feat(rewards): match victory screen in black and ceremony gold`, PR.

---

### Task 6: Remaining pages in the Salle Privée

**Files:**
- Modify: `frontend/src/pages/{LoginPage,HubPage,SettingsPage,ReplayPage,NotFoundPage}.tsx` and their tests where copy or roles change
- Modify: `frontend/src/app/AppShell.tsx` (header: "Curinga" in Limelight gold-light, account link `text-ivory`)

**Interfaces:**
- Consumes: Task 2 components and tokens; Task 1 `last_round` (replay shows the outcome of each round without rewards).

- [ ] **Step 1: Failing test** (`ReplayPage.test.tsx`)

```tsx
it('shows the outcome of the round a frame settles', async () => {
  // frame(2) gets last_round: dealer KC 7D 9S busted, seat 0 blackjack +15
  renderReplay(replayWithOutcome())
  await userEvent.click(await screen.findByRole('button', { name: 'Próximo' }))
  expect(screen.getByText('Dealer estourou com 26')).toBeInTheDocument()
  expect(screen.getByText('Blackjack +15')).toBeInTheDocument()
})
```

(`replayWithOutcome()` builds the existing `frame(1)`, `frame(2)` with `last_round` set on frame 2 using the `LastRound` shape from Task 4.)

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: Implement**
  - Login: centered `Panel tone="room"` with the crest ("Curinga" Limelight 40 px `text-gold-light`, "Salle Privée" Josefin 12 px `tracking-[0.4em] text-gold`), tabs as `secondary`/`primary` pills, guest button `secondary`.
  - Hub: greeting in Limelight; the 21 room card as `Panel tone="felt"` with two `PlayingCard`s and the `primary` "Criar sala"; solo run card `tone="room"` with a disabled `secondary`.
  - Settings: `Panel tone="room"` groups; native controls `accent-[var(--color-gold)]`; logout `danger`.
  - Replay: `RoundOutcome` strip under the table rendering `last_round` as text: `Dealer estourou com {total}` or `Dealer fez {total}`, then one line per seat `{name}: {outcome label} {+delta|−delta}`; i18n `replay.dealerBust`, `replay.dealerTotal`.
  - NotFound and invalid-link panels: `tone="room"`.
- [ ] **Step 4: Gate + E2E + real run** of every page on desktop and 360 px; `web-design-guidelines` audit of the changed files.
- [ ] **Step 5: Commit** `feat(design): sign-in, hub, settings and replay in the Salle Privée`, PR with screenshots.

---

## Self-review notes

- Spec §3 → Task 2 (+ cartouche in Task 3); §4 → Task 1; §5.1/5.2/5.3/5.5 → Task 4; §5.4 → Task 5; §6 → Tasks 3 and 6; §7 tests → each task; §8 order → task order; §10 spec edits → already merged (#27).
- `held` is defined in Task 2 (`BalancePlaque`), produced by Task 4 (`useRewardStore`), consumed in Task 3 (`BlackjackTable held` prop) — Task 3 passes `null` until Task 4 lands.
- `data-reward` hooks: `stage`, `fan`, `fan-sweep` (Task 3), `balance`, `balance-value`, `aura`, `stack` (Task 2), consumed by Task 4 `effects.ts`.
