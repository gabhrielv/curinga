# The Wave 1 Cards on the Poker Table (Tasks 1–9)

> **For agentic workers:** REQUIRED SUB-SKILL: inline execution (superpowers:executing-plans). One session implements every task. **No subagents** (owner, CLAUDE.md): every code review and security review is an inline self-review, left on the PR as a comment that says so. Steps use checkbox (`- [ ]`) syntax for tracking. Use the skills that fit your role (`.claude/agents/<role>.md`):
> - TDD, verification before completion and systematic debugging;
> - for motion, `game-feel` and the `gsap-*` skills;
> - for the finish, `impeccable` (detect, then a self-review against the mockup).

**Goal:** The poker's six new chaos cards (wave 1 spec §5.2) and the revised rules of §11.3 play in every poker room, each staged on the engine table (desktop and phone) the way the owner chose in the grill and pre-approved in the mockup on 03/12/2026:
- the Mordaça goes **with** a bet, a raise or a call, ties a mint ribbon round the pot and locks everyone's Aumentar behind a padlock;
- the Coringa is played only from the flop on, and the deferred choice of a preflop Coringa (`choose_wild`, `Phase.CHOOSING`) leaves the game;
- Troca, Queima and Raio-X move real cards between the hand, the box and the burn pile, with the frosted glass for the Raio-X's owner;
- Rede and Degrau stand as objects by their owner's cards and settle at the showdown (the refund before the pots; the struck name and the stepped one, or the step that sinks);
- the bots play every card by their reading of the hand, never by a draw.

Then the six cards join `CATALOG` and `RULES_VERSION` goes to 9.

**Architecture:**
- Three engine tasks first: the Mordaça's new rule, the Coringa's, the bots' readings. Then one task gives the table its view fields and a fixture for every path it stages.
- One kit task ports the mockup's kit diff (faces, card backs, stamp, meshes); the 21 stays identical.
- Three frontend tasks port the mockup's `wave1.js`: the HUD, then the scene in two groups (the cards that move cards; the objects and the showdown).
- **The flip is last**, so no room deals a card the table cannot stage.

**Tech Stack:** WebGL 2 (our own engine), GSAP 3, React 19, TypeScript, Vitest, Playwright · Python 3.12, pytest, Hypothesis, mypy strict.

**Spec:** `docs/superpowers/specs/2026-11-24-chaos-cards-wave-1-design.md` §5, §7 to §9 and §11 (§11.3 wins over §5 where they differ); `docs/superpowers/specs/2026-10-07-f2-poker-design.md` §3.5 and §4; `DESIGN.md` §10, the block "The wave 1 cards".

The approved look is the local mockup `.superpowers/brainstorm/poker-motor/` (the wave is `wave1.js`, plus the diffs in `art.js`, `mesh.js`, `render.js`, `scene.js`, `stage.js` and `index.html`), published as https://claude.ai/artifact/7fnGCTfNvyK915aqk3A8Uf. Its scenes open with `#<name>`: `N-swap`, `N-burn`, `N-gag`, `N-gag-other`, `N-xray`, `N-xray-other`, `N-xray-deal`, `N-net`, `N-net-lost`, `N-step`, `N-step-lose`, `N-others`, `N-wild-pre`. The table before the wave is `.superpowers/brainstorm/poker-motor-antes-onda1/`, so `diff -r` between the two folders shows exactly what the wave added. Both folders are ignored by git and exist only in the main checkout.

## Decisions (mine; the owner pre-approved the mockup and the specs on 03/12/2026 and asked for the implementation straight away)

1. **The scene still decides no rule.** What only the server knows becomes a view field (Tasks 1 and 4): the cap and whose it is, which Mordaça may go with my bet, what my Rede would give back, each refund, the stepped category and whether the step sank. The scene reads the played cards only to choose a look.
2. **The upgrades wait for F4.** Rooms never deal upgraded cards (wave 1 spec §3): the gold filet, the "+", the upgrade's line and the mockup's "Melhoradas" scenes are built by the F4 plan. The engine keeps every upgrade working (Mordaça+ included).
3. **The Mordaça goes with a call, a raise or an all-in**, never with a check or a fold, never alone, never while a cap holds. The cap is the table's bet after that action. Under Mordaça+ a later street may bet and raise up to the cap.
4. **The mockup's dealer burn is not the engine's.** The engine deals the board from the deck with no burn card, so "the next board card" is `deck[deck_pos]`. The table follows the server.
5. **One card per turn for the bots, the first of their hand whose reading says so.** The readings are §11.3's and §5.2's "Bot" column, with the thresholds named in Task 3.
6. **Rede and Degrau of another seat are small, at a spot set per seat** (the mockup's tables for desktop and phone), as the owner chose ("Pequeno no lugar dele").
7. **Hand names by category** ("Par" → "Dois pares"), as the whole table names hands.

## Global Constraints

- **No AI trace in git, ever.** No `Co-Authored-By`, no `Claude-Session`, no "Generated with Claude Code" in commits, PR titles or bodies, or review comments. The commit author is the repo's git user. Never `git commit -a`: the local `.claude/settings.json` is modified on purpose and stays out of every commit, as do `.github/hooks/`, `.impeccable/` and `PRODUCT.md`.
- **One branch and one PR per task, in this order.**
  - TDD and Conventional Commits.
  - The code review and the security review are inline self-reviews, left as one PR comment with the verdict. Once CI is green, merge with `gh pr merge --squash` **without** `--delete-branch`.
  - Update a branch by merging `origin/main` into it; never force-push.
  - Every bug found on the way gets a test that fails without its fix.
- **The gate of every task is CI's**, run before every push.
  - Backend, from `backend/`: `uv run pytest -q` (whole and serial), `uv run pytest -m "rooms or slow" -n auto`, `uv run mypy --strict app`, `uv run ruff check`, `uv run ruff format --check`, `uv run lint-imports`, `uv run alembic check`.
  - Frontend, from `frontend/`: `npm run lint && npm run typecheck && npm test && npm run build` and `node scripts/npm-audit.mjs`.
  - E2E for the UI tasks: `npx playwright test` against the dev servers (`E2E_BASE_URL=http://localhost:5173`), and `PW_GPU=1 npx playwright test e2e/poker*.spec.ts` on this machine's GPU.
  - Read the full diff as a reviewer before pushing.
- **Never two Playwright runs at once** on this machine (E2E, screenshot scripts, frame-time script). Don't edit the frontend tree while the E2E runs.
- **Screenshots for every UI task (5 to 8)**, from the dev fixture player (`/dev/poker`) at 390 × 633 first (the owner's browser), then 390 × 844, 1280 × 720 and 1440 × 900, each next to the mockup's same scene; a frame of each new effect at its moment. Fix what they show before review.
- **File ownership** (`.claude/agents/*.md`): `engine-coder` writes `backend/app/engine/**`, `backend/tests/unit/engine/**`, `backend/tests/property/**` and `backend/scripts/**` (with the generated `frontend/src/games/poker/fixtures/views.json`); `platform-coder` writes `backend/app/services/**` and `backend/tests/integration/**`; `frontend` writes `frontend/**` but `frontend/e2e/**` and `frontend/playwright.config.ts`; `qa-tester` writes `frontend/e2e/**`, `frontend/playwright.config.ts` and `backend/tests/adversarial/**`. One session plays every role, committing each role's files in the order the task lists them.
- **Port, don't redesign.** Every look and timing comes from the mockup and `DESIGN.md` §10. Where the mockup and the spec disagree, the spec wins.
- **The 21 stays identical.** Task 5 touches the kit: compare the 21 before and after with every blackjack unit test, `PW_GPU=1 npx playwright test e2e/blackjack*.spec.ts`, and a pixel diff of `/dev/blackjack` frames at 390 × 844 (at most 0.1% of pixels off by more than 2 levels; the gate counts disc rims as the 21's plan did).
- **Light and rest:** no screen flash, no big glow, halo or aura; nothing new loops at rest; no card rests on another card; every target is at least 44 px.
- **Reduced motion:** objects appear and leave in place, the ribbon lands at once, the names appear struck and stepped without the rise; every staging still ends with the table equal to the view.
- **Words** come from i18n (pt-BR and en): the cards' names, rules and upgrade texts under `events.poker.<card>.*`, the faces under `poker.table.face.<card>.*`, the table's words under `poker.table.*` and `poker.chaos.*`.

## The card ids

| Card | id | Rarity | Figure | Atlas cell |
|---|---|---|---|---|
| Troca | `poker.swap` | common | `swap` | 59 |
| Queima | `poker.burn` | common | `burn` | 60 |
| Mordaça | `poker.gag` | common | `gag` | 61 |
| Raio-X | `poker.xray` | rare | `xray` | 62 |
| Rede | `poker.safety_net` | rare | `net` | 63 |
| Degrau | `poker.step_up` | legendary | `step` | 64 |

Today's four keep cells 55 to 58 (`CHAOS_CARDS` order in `games/poker/faces.ts`).

## Review Focus

Failure modes the spec implies that no main test would catch. Each names the test that pins it.

1. **A Mordaça on a short call** (I call all-in for less than the bet): the cap is the table's bet, not my total, and the side pots still pay right. → Task 1: `test_gag_on_a_short_all_in_call_caps_at_the_table_bet`, and the chips property with gags in its random actions.
2. **The gagging action closes the round** (the last caller gags): the cap dies with the round at once and the next street opens raises; the ribbon lands and lifts. → Task 1: `test_gag_that_closes_the_round_caps_nothing_after_it`; Task 8: `a gag that closes the round ties and lifts the ribbon in one staging`.
3. **Queima after Raio-X burns the card I saw**; my frosted card must go to the pile, not stay half out, and the next street must deal the right card. → Task 7: `a burn after my x-ray sends the seen card to the pile`.
4. **The Raio-X card's face reaches only its owner**, in the view and in the frames: another seat's half-out card is a back. → Task 4: the adversarial `test_xray_face_never_reaches_another_seat_until_dealt`; Task 7: `another's x-ray card is drawn as a back`.
5. **A Rede refund in a three-way showdown with side pots** conserves chips, and the table stages it before the pots. → Task 4: `test_net_refunds_conserve_chips_with_side_pots`; Task 8: `a lost showdown pays the net before the pots`.

---

### Task 1: The Mordaça goes with a bet, a raise or a call

Branch `feat/poker-gag-with-the-bet`. Owners, in commit order: `engine-coder`, `platform-coder`, `frontend`.

What a person gets: nothing visible yet (rooms don't deal the Mordaça until Task 9); the rule the spec revised.

**Files:**
- `engine-coder`: `backend/app/engine/poker/state.py` (`Cap`, `PokerState.cap` replaces `gag` and `gag_street`, `Action.gag`), `backend/app/engine/poker/rules.py`, `backend/app/engine/bots/poker.py`; tests `backend/tests/unit/engine/test_poker_gag.py` (new; the old gag tests in `test_poker_events.py` and `test_poker_upgrades.py` move there, rewritten), `test_poker_bot.py`, `backend/tests/property/test_poker_properties.py` (gags in the random actions).
- `platform-coder`: `backend/app/services/games.py` (the codec stores `gag` on `call`, `raise` and `all_in`, unset `-1`; `poker_takeover_view` clears `you.gag`); `backend/tests/integration/test_poker_rooms.py`.
- `frontend`: `frontend/src/net/protocol.ts`, i18n `events.poker.gag.desc` and `.up`.

**Interfaces:**
- `Cap(owner: SeatId, amount: int, street: Street, hand: bool)` frozen dataclass; `PokerState.cap: Cap | None = None`, cleared in `_start_hand`.
- `Action.gag: int = -1`: the chaos-hand index of the Mordaça that goes with this `call`, `raise` or `all_in`. `parse_action` reads `gag` (an int, default -1); any other kind with `gag != -1` is `ILLEGAL_ACTION`.
- `PokerRules.cap_amount(state) -> int | None`: the cap while it holds (`cap.hand`, or `cap.street is state.street`).
- Under a cap: `raise` is legal only when `min_raise_to <= min(cap, bet + chips)`; `all_in` only when `bet + chips <= cap`; `you.raise.max` is `min(cap, bet + chips)`; a raise above the cap is `ILLEGAL_ACTION`.
- `PokerRules.gag_index(state, seat) -> int | None`: the first Mordaça of the seat's chaos hand when its cards are playable now, it played no Mordaça this hand, no cap holds, and `call`, `raise` or `all_in` is legal. `play_card` never takes a Mordaça (`playable_indices` leaves it out; `CARD_NOT_PLAYABLE`).
- A `call`, `raise` or `all_in` with `gag == i`: `i` must be a Mordaça and `gag_index` not `None`, else `CARD_NOT_PLAYABLE`. The card leaves the hand; after the chips go in and the action is logged, and **before** `_advance`, `cap = Cap(seat, current_bet, street, upgraded)` and `ChaosPlay(GAG, seat, street, at=len(history), upgraded)`; the facts are the action's, then `card_played` with `cap`.
- View: top level `cap: {"owner": int, "amount": int, "hand": bool} | None` (only while it holds); `you.gag: int | None`.
- Bot: `GAG_EQUITY = (0.45, 0.7)`. When `you.gag` is set and the chosen payload is a `call`, `raise` or `all_in`, the bot adds `gag` if its equity against the ranges is in `[0.45, 0.7)`: a good hand, not the best (§11.3). `_wants_gag` and `GAG_RAISE_BB` go.
- `protocol.ts`: `ActionPayload.gag?: number`; `PokerView.cap: { owner: number; amount: number; hand: boolean } | null`; `you.gag: number | null`.
- i18n `events.poker.gag.desc`: "Vai junto com a sua aposta, aumento ou pagamento: o valor da mesa vira o teto até o fim desta rodada, e ninguém aumenta acima dele." / "Goes with your bet, raise or call: the table's bet becomes the cap until this betting round ends, and nobody raises above it."; `.up`: "O teto vale até o fim da mão: nas rodadas seguintes, ninguém aposta nem aumenta acima dele." / "The cap holds until the hand ends: in later rounds nobody bets or raises above it."

- [ ] **Step 1: Write the failing engine tests** in `test_poker_gag.py`:
  - `test_gag_goes_with_a_call_and_caps_the_round`: seat calls 40 with `gag=0`; `view["cap"] == {"owner": s, "amount": 40, "hand": False}`; the next seat's `legal` has no `raise` and no `all_in`; the Mordaça left the hand and `events.active` has it.
  - `test_gag_with_a_raise_caps_at_the_raise` (raise to 120: cap 120; the others may only call or fold).
  - `test_gag_cap_ends_with_its_street` (the flop: `cap` is `None`, `raise` legal again).
  - `test_gag_plus_caps_later_streets` (Mordaça+ at 60: on the turn a bet of 60 is legal, 61 is `ILLEGAL_ACTION`, `raise.max == 60`).
  - `test_gag_is_never_played_alone` (`playable_cards` leaves it out; `play_card` on it is `CARD_NOT_PLAYABLE`).
  - `test_gag_never_goes_with_a_check_or_a_fold` (`parse_action` refuses both).
  - `test_gag_not_while_a_cap_holds` (`you.gag is None`; a call with `gag` is `CARD_NOT_PLAYABLE`).
  - `test_gag_on_a_short_all_in_call_caps_at_the_table_bet`.
  - `test_gag_that_closes_the_round_caps_nothing_after_it`.
- [ ] **Step 2: Write the failing bot tests** in `test_poker_bot.py`: `test_bot_gags_a_call_with_a_good_hand_that_is_not_the_best` (equity patched to 0.55: the payload has `gag`), `test_bot_keeps_the_gag_with_the_nuts` (0.9: no `gag`), `test_bot_never_gags_a_check`.
- [ ] **Step 3: Run** them. Expected: FAIL.
- [ ] **Step 4: Implement** the engine and the bot.
- [ ] **Step 5: Platform:** the codec and the takeover view, with `test_a_gagged_call_round_trips_through_the_store` and `test_takeover_view_hides_the_gag`.
- [ ] **Step 6: Frontend types and words;** `npm run typecheck && npm test`.
- [ ] **Step 7: Run** the backend gate.
- [ ] **Step 8: Commit** `feat(poker): the Mordaça goes with a bet, a raise or a call`.

### Task 2: The Coringa only from the flop; the deferred choice leaves

Branch `feat/poker-wild-from-the-flop`. Owners, in commit order: `engine-coder`, `platform-coder`, `frontend`, `qa-tester`.

What a person gets: before the flop my Coringa is dim and a tap says "O Coringa só vale com cartas na mesa"; no hand ever stops at the flop for a choice.

**Files:**
- `engine-coder`: `state.py` (`Phase.CHOOSING`, `Player.wild_pending` and the `choose_wild` kind go), `rules.py` (`_card_allowed`, and `_chooser`, `_wild_options`, `_choose_wild` with every CHOOSING branch go; the module docstring), `bots/poker.py` (the `choose_wild` branch goes), `backend/scripts/poker_view_fixtures.py` (the choosing scenarios go; `wild_preflop` comes); tests `test_poker_wild.py`, `test_poker_upgrades.py`, `test_poker_view_fixtures.py`, `backend/tests/property/test_poker_properties.py`, `test_every_room_setting.py` (no pending choice).
- `platform-coder`: `services/games.py` (the codec's `choose_wild` and its comment go).
- `frontend`: `protocol.ts` (`choose_wild`, `wild_choices`, `seats[].choosing` go), `games/poker/hud/choice.ts` (`'preflop'` and `forcedChoice` go), `PokerTable.tsx`, `scene/sync.ts` (the late wild and the chooser seat), `scene/model.ts`, the chaos card sheet (the dim Coringa and its words), i18n (`poker.choosing`, `poker.choice.*` go if unused; `poker.chaos.wildNeedsBoard`: "O Coringa só vale com cartas na mesa" / "The Coringa needs cards on the board").
- `qa-tester`: `frontend/e2e/poker-choices.spec.ts` (the preflop choice test becomes `my Coringa waits for the board`).

**Interfaces:**
- `_card_allowed(WILD_CARD)`: `bool(state.board) and not state.inverted`. `card_needs` for a Coringa always asks for board cards.
- `_CLIENT_KINDS` without `choose_wild`; a payload of that kind is `ILLEGAL_ACTION` ("unknown action").
- Fixture `wild_preflop`: preflop, my turn, a Coringa in my hand that `playable_cards` leaves out.

- [ ] **Step 1: Write the failing tests:** `test_wild_is_not_playable_before_the_flop` (left out of `playable_cards`; `play_card` is `CARD_NOT_PLAYABLE`), `test_wild_is_playable_from_the_flop`, `test_choose_wild_is_an_unknown_action`, `test_no_hand_waits_for_a_choice` (property: over many seeds `pending_seats` is the actor or nobody), and in `PokerTable.test.tsx` `a Coringa before the flop is dim and says it needs the board` (no action sent).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement**, removing the choosing path in every layer; regenerate the fixtures.
- [ ] **Step 4: E2E:** `poker-choices.spec.ts` drops the preflop choice and adds `my Coringa waits for the board` (fixture `wild_preflop`: tapping it shows the words and sends nothing).
- [ ] **Step 5: Run** the full gate and `PW_GPU=1 npx playwright test e2e/poker*.spec.ts`.
- [ ] **Step 6: Commit** `feat(poker): the Coringa is played from the flop on, and the hand never waits for its choice`.

### Task 3: The bots play every card by their reading, never by a draw

Branch `feat/poker-bots-read-the-hand`. Owner: `engine-coder`.

What a person gets: the bots' cards come at moments that make sense for their hands.

**Files:** `backend/app/engine/bots/poker.py`; tests `test_poker_bot.py`, `backend/tests/property/test_poker_bot_cards.py` (new).

**Interfaces:**
- `PLAY_CHANCE`, `EARLY_CARDS`, `EARLY_STREETS`, `BEHIND_CARDS` and `_behind` go. `_card_to_play(view, me, rng, style)` plays the first card of the hand, in hand order, whose `wants_card` is true; `None` otherwise. The Mordaça never (Task 1).
- `Reading` frozen dataclass: `street: str`, `category: int` (my made category with no wild), `wild_up: bool` (the best board card as my wild raises the category), `facing_raise: bool` (to call > 0 and someone raised on this street), `facing_all_in: bool`, `below_range: bool`, `equity: float | None` (computed only when a card in hand needs it: Espiã, Queima, Raio-X, Rede, Degrau).
- `wants_card(card_id: str, r: Reading) -> bool`, the readings of §11.3 and §5.2:
  - Espiã: `facing_raise` and `0.3 <= equity <= 0.55`;
  - Três cartas: preflop and `below_range`;
  - Coringa: from the flop and `wild_up`;
  - Mão invertida: from the flop and `category == HIGH_CARD`;
  - Troca: preflop and `below_range`;
  - Queima, Raio-X, Rede, Degrau: `equity_card` as today.

- [ ] **Step 1: Write the failing tests:** one per card for `wants_card` at both sides of each threshold; `test_bot_plays_a_card_whenever_its_reading_says_so` (no draw: the same view always plays); `test_bot_never_plays_a_card_its_reading_refuses`.
- [ ] **Step 2: Write the failing property** `test_bots_play_cards_by_their_reading` (`test_poker_bot_cards.py`): over many seeds, matches with `WAVE1_CATALOG` and every bot style; at every bot decision whose hand holds playable cards, the payload is `play_card` exactly when `wants_card` holds for one of them, and for the first such card.
- [ ] **Step 3: Run** them. Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** the backend gate (the slow bot-strength marker included: the bots must not get weaker against their baseline).
- [ ] **Step 6: Commit** `feat(poker): the bots play their chaos cards by their reading of the hand`.

### Task 4: The view fields and a server view for every new path

Branch `feat/poker-wave1-views`. Owners, in commit order: `engine-coder`, `qa-tester`, `frontend`.

What a person gets: nothing visible; the table tasks get the fields and the fixtures.

**Files:**
- `engine-coder`: `state.py` (`HandResult.refunds`, `ShownHand.stepped_rank` and `step_sank`), `rules.py` (`_render_you`, `_render_hand`, `_showdown`), `backend/scripts/poker_view_fixtures.py` and the regenerated `frontend/src/games/poker/fixtures/views.json`; tests `backend/tests/unit/engine/test_poker_wave1_views.py` (new), `test_poker_view_fixtures.py`.
- `qa-tester`: `backend/tests/adversarial/test_poker_hidden_info.py`.
- `frontend`: `protocol.ts` and the typed literals the new fields break.

**Interfaces:**
- `you.net: int`: what my Rede gives back if I lose the showdown now (`invested * quarters // 4`), 0 without one.
- `HandResult.refunds: tuple[tuple[SeatId, int], ...]`, rendered as `last_hand.refunds: [{"seat": int, "amount": int}]`, equal to the `net_refund` facts.
- `last_hand.shown[]` adds `stepped_rank: str | None` (the category label it counted as) and `step_sank: bool` (stepped, not upgraded, and another shown hand holds that category for real).
- Fixture scenarios on `PokerRules(WAVE1_CATALOG)`, each named in `SCENARIOS` with its line: `swap_mine`, `swap_bot`, `burn_mine`, `burn_then_turn`, `xray_mine`, `xray_other`, `xray_then_burn`, `xray_dealt`, `gag_armable` (my turn, a Mordaça and 40 to call: `you.gag == 0`), `gag_mine`, `gag_bot` (my turn under another's cap), `gag_round_over`, `net_mine`, `net_lost`, `step_mine`, `step_held_win`, `step_sank`, `step_bot`.
- `protocol.ts`: `you.net`, `LastHand.refunds`, `ShownHand.stepped_rank` and `step_sank`.

- [ ] **Step 1: Write the failing engine tests:** `test_you_net_grows_with_what_i_put_in` (a Rede and 180 in: 90), `test_last_hand_lists_each_refund`, `test_net_refunds_conserve_chips_with_side_pots` (three-way, one short all-in), `test_stepped_rank_and_step_sank` (my Par steps to Dois pares; against real Dois pares it sank; Degrau+ never sinks).
- [ ] **Step 2: Write the failing fixture test:** every scenario exists and the committed file equals the generated one.
- [ ] **Step 3: Write the failing adversarial test** `test_xray_face_never_reaches_another_seat_until_dealt`: for every other seat and a spectator, no view contains the seen code until the board holds it; `you.xray` is empty for them.
- [ ] **Step 4: Run** them. Expected: FAIL.
- [ ] **Step 5: Implement**; run `uv run python scripts/poker_view_fixtures.py`.
- [ ] **Step 6: Frontend types;** `npm run typecheck && npm test`.
- [ ] **Step 7: Run** the backend gate. Today's fixtures must not change but for the new fields.
- [ ] **Step 8: Commit** `feat(poker): the view fields and fixtures for the wave 1 cards on the table`.

### Task 5: The kit: six faces, the singed and frosted backs, the struck word, the net, the step, the ribbon

Branch `feat/kit-poker-wave1`. Owner: `frontend`.

What a person gets: nothing visible yet in the poker; the 21 stays identical.

**Files:** `frontend/src/games/kit/render/art.ts`, `shaders.ts`, `mesh.ts`, `Renderer.ts`, `frontend/src/games/kit/scene/effects.ts` (the stamp's fields), `frontend/src/games/poker/faces.ts`, the poker's `paintArt` call (9 columns), i18n `poker.table.face.<swap|burn|gag|xray|safety_net|step_up>.{name,line1,line2}` (the mockup's `art.js` lines); tests `kit/render/art.test.ts`, `mesh.test.ts`, `Renderer.test.ts`, `games/poker/faces.test.ts`.

**Interfaces:**
- `ChaosFigure` adds `'swap' | 'burn' | 'gag' | 'xray' | 'net' | 'step'`, painted as the mockup's `art.js` draws them. `CHAOS_CARDS` in `faces.ts` appends the six ids in the table's order above; the poker paints a 9 × 8 atlas (cells 0–64 used).
- **The frosted back for any camera:** on a face-down card, `burn` in (1, 2] mixes in the glass at `burn − 1` (the mockup's encoding, so a face-up Coringa's burn never frosts its back). The 21's `topDown` branch with `burn` in (0, 1] stays as it is.
- **The singed back:** on a face-down card off `topDown`, `burn < 0` chars the rim inward with a mint ember, as the cursed card's front does (the 21's face-down cards never singe).
- **The struck word:** `StampOptions` adds `mint?: number` (the brass turns mint, 0–1) and `strike?: number` (a mint line across the word, its drawn length 0–1).
- `MAT` adds `netSilk: 35` (ivory silk with a faint mint light) and `mintSilk: 36` (the ribbon). The flag's `silk: 28` is untouched.
- Meshes from the mockup's `mesh.js`: `stepMesh()`, `netMesh()`, `ribbonMesh(r = 0.42)`, registered as `step`, `net` and `ribbon`.

- [ ] **Step 1: Write the failing tests:** the poker's ten ids map to cells 55–64 and its atlas canvas is 9 × 320 wide; each new figure paints without throwing; each mesh builds with finite positions and normals and the mockup's bounding box (± 5%); the renderer registers the three names; the shader source has the frosted branch on `burn > 1.` and the singed one off `topDown`; a stamp with `strike` passes it to the instance.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement**, porting the mockup's diffs (`art.js`, `mesh.js`, `render.js`).
- [ ] **Step 4: Prove the 21 identical** (the constraint's three checks), and the poker's `/dev/poker` frames identical at 1440 × 900 and 390 × 844 (the same gate).
- [ ] **Step 5: Run** the frontend gate.
- [ ] **Step 6: Commit** `feat(kit): the poker's six new faces, the singed and frosted backs, the struck word, the net, the step and the ribbon`.

### Task 6: The HUD: the armed Mordaça, the padlock, the Troca's choice, the Rede's pill

Branch `feat/poker-wave1-hud`. Owners, in commit order: `frontend`, `qa-tester`.

What a person gets: in the fixture player, every new card can be played from my hand with the right bar.

**Files:** `games/poker/hud/ActionPlates.tsx`, `Hud.tsx`, `ChaosCardSheet.tsx`, `choice.ts`, `ChoicePanel.tsx`, `KeyTargets.tsx`, `poker.css`, `games/poker/PokerTable.tsx`, `games/poker/scene/gestures.ts` (my hole cards as the Troca's targets), `games/poker/words.ts` (the cartouche's lines), i18n; tests `PokerTable.test.tsx`, `words.test.ts`, `scene/gestures.test.ts`.

**Interfaces:**
- `gagArmed` lives in `PokerTable` and resets when the decision moment (`hand:history.length`) changes. A tap on my Mordaça (on the felt, in the bar's chaos row, or its sheet) toggles it while `you.gag !== null`, instead of opening "Jogar a carta"; its button has `aria-pressed`. Without `you.gag` the tap says `poker.chaos.gagWhen` ("A Mordaça vai junto com a sua aposta, na sua vez").
- Armed, the call and raise plates add the class `armed` (the mockup's mint gradient) and a second line `poker.table.hud.andLock` ("e travar"), and send `{ kind, amount?, gag: you.gag }`.
- `view.cap` with `current_bet >= cap.amount`: the raise plate is `locked` (dim gold, the engraved padlock SVG of the mockup), disabled with the presets and the slider, `aria-label` `poker.table.hud.lockedBy` ("Aumentar: travado pela Mordaça em {{amount}}"). With a cap still above the bet (Mordaça+), the plate adds "teto {{amount}}" and the slider stops at `you.raise.max`.
- `Choice` adds `{ kind: 'swap'; index: number; cards: string[] }`: title `poker.chaos.swapWhich` ("Escolha a carta que sai"), options `{ kind: 'play_card', index, card }`, my hole cards as direct targets.
- The Rede's pill `#pk-net` (mint, by my balance): `poker.table.hud.net` ("Rede · {{amount}}") while `you.net > 0`, popping (scale 1.18 → 1, `back.out(3)`) as it grows; solid mint with the refund when the controller calls `onRefund(amount)` (Task 8), hidden at the next deal.
- The cartouche and the phone's pill name the six cards from `events.poker.<card>.name`; the Mordaça's line while a cap holds: `poker.table.chaos.capRound` ("Teto {{amount}}: ninguém aumenta nesta rodada") or `capHand` ("Teto {{amount}} até o fim da mão: ninguém aposta acima dele").

- [ ] **Step 1: Write the failing tests:** `arming the Mordaça turns Pagar into "Pagar 40 e travar" and sends gag`, `a second tap disarms it`, `the arm resets on a new decision`, `under a cap Aumentar is locked with its label`, `the Troca opens "Escolha a carta que sai" and sends the card`, `the net pill shows what comes back`, `the cartouche says the cap`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement**, from the mockup's `index.html` CSS and `wave1.js`'s `updateHud`.
- [ ] **Step 4: Screenshots** of the bar armed, locked and with the pill at the four sizes (the bar must not overflow at 1280: the short labels under 1360 px wide, as the mockup's fix).
- [ ] **Step 5: E2E:** `frontend/e2e/poker-wave1.spec.ts` (new, `PW_GPU`): on routed fixtures, the armed Mordaça sends `{ kind: 'call', gag: 0 }`; under a cap Aumentar is disabled; the Troca sends `{ kind: 'play_card', index: 0, card }`.
- [ ] **Step 6: Run** the frontend gate and `PW_GPU=1 npx playwright test e2e/poker*.spec.ts`.
- [ ] **Step 7: Commit** `feat(poker): the bar plays the wave 1 cards (the armed Mordaça, the padlock, the Troca's choice, the Rede's pill)`.

### Task 7: The scene: Troca, Queima and Raio-X

Branch `feat/poker-wave1-cards-move`. Owner: `frontend`.

What a person gets: the three cards that move real cards, staged as `DESIGN.md` §10 says.

**Files:** `games/poker/scene/chaos.ts`, `place.ts`, `sync.ts`, `stage.ts` (the card's `burn` and `mint` already exist), `PokerScene.ts`; tests `scene/sync.test.ts`, `scene/fit.test.ts`.

**Interfaces:**
- `place.ts`: `pilePose(w, k, askew): Pose` (desktop: the burn pile with a 0.003 rise per card; phone: tucked under the card box, a corner showing, `s` 0.86), `halfOutPose(w, k): Pose` (the mockup's `halfOutPose`).
- `chaos.ts`: `swapCards(st, place, seat, out: number[], fresh: (string | null)[], mine): Promise<void>`; `burnNext(st, codes: (string | null)[]): Promise<void>` (a card already half out goes from there); `xrayPeek(st, faces: (string | null)[], mine): Promise<void>`; `xrayDealt(st, codes)` (the glass fades as the street deals that same card object).
- `sync.ts`: `poker.swap` → which of the owner's cards changed (mine from `you.hole`; another's face down, its plate `poker.table.said.swapped` "Trocou"); `poker.burn` → one card (the `count` of an upgraded play is F4's); `poker.xray` → mine from `you.xray` (coming), another's as backs with a mint rim. The street's deal takes a half-out card from where it is.

- [ ] **Step 1: Write the failing tests:** `stages my swap and ends with my new hole`, `another's swap stays face down and its plate says Trocou`, `a burn before the turn leaves one singed card in the pile until the hand ends`, `my x-ray card becomes the turn without a second card`, `another's x-ray card is drawn as a back`, `a burn after my x-ray sends the seen card to the pile`, and the reduced-motion snap of each.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement**, from `wave1.js`'s `swapFx`, `burnFx`, `xrayFx`, `xrayClear`.
- [ ] **Step 4: Screenshots** of each effect at its moment at the four sizes, next to `#N-swap`, `#N-burn`, `#N-xray`, `#N-xray-other`, `#N-xray-deal`.
- [ ] **Step 5: Run** the frontend gate and `PW_GPU=1 npx playwright test e2e/poker*.spec.ts`.
- [ ] **Step 6: Commit** `feat(poker): Troca, Queima and Raio-X on the table`.

### Task 8: The scene: the Mordaça's ribbon, the Rede and the Degrau

Branch `feat/poker-wave1-objects`. Owner: `frontend`.

What a person gets: the ribbon on the pot, the net and the step by their owners, and the showdown that pays the net and steps the hand up.

**Files:** `games/poker/scene/chaos.ts`, `place.ts` (`objectSpot`), `fit.ts`, `sync.ts`, `ladder.ts` (my result's name uses `stepped_rank` when the step held), `build.ts` (the world draws `net`, `step` and `ribbon`), `PokerScene.ts`, `PokerTable.tsx` (`onRefund`); tests `scene/sync.test.ts`, `scene/fit.test.ts`, `scene/ladder.test.ts`.

**Interfaces:**
- `objectSpot(w, place, slot): [number, number]`: mine at `[0.98 + slot * 0.64, -2.5]` on the desktop and `[1.8, -3.5]` then `[-1.7, -3.5]` on the phone; another's from its cards plus the mockup's per-seat offsets (the six-seat layout's places 1 to 5), the second slot 0.42 (desktop) or 0.34 (phone) outward. Scales: step 1.7 and net 1.35 for me (× 1.05 on the phone), 0.95 and 0.8 for another (× 0.78 on the phone).
- `chaos.ts`: `gagTie(st)`, `gagOff(st)`, `standObject(st, kind: 'net' | 'step', place)`, `netPay(st, place, amount)`, `stepUp(st, place, real: HandRank, up: HandRank, sank: boolean, best: string[], mine)`, and `chaosEnd` sends the objects away.
- `sync.ts`: a `poker.gag` play ties the ribbon after its action; a view whose `cap` is gone lifts it. At a showdown: the steps first (`stepped_rank`, `step_sank`), then each refund of `last_hand.refunds` (chips from the pot, `onRefund` for mine, the plate `poker.table.said.netBack` "Rede +{{amount}}" for another's), then the pots as today.

- [ ] **Step 1: Write the failing tests:** `the ribbon ties when a gag is played and lifts when its round ends`, `a gag that closes the round ties and lifts the ribbon in one staging`, `a net and a step stand by their owner and leave at the next deal`, `a lost showdown pays the net before the pots`, `my step strikes Par and raises Dois pares`, `a sunk step leaves the real name and the step goes under`, `another's step speaks on its plate`, the fit test `two objects per seat at 390 × 633 touch nothing`, and the reduced-motion snaps.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement**, from `wave1.js`'s `gagFx`, `ribbonOff`, `standObj`, `objSpot`, `netRefunds`' staging, `stepStage`.
- [ ] **Step 4: Screenshots** next to `#N-gag`, `#N-gag-other`, `#N-net`, `#N-net-lost`, `#N-step`, `#N-step-lose`, `#N-others` at the four sizes.
- [ ] **Step 5: Run** the frontend gate and `PW_GPU=1 npx playwright test e2e/poker*.spec.ts`; extend `poker-wave1.spec.ts` with the Rede's pill after a lost showdown (fixture `net_lost`).
- [ ] **Step 6: Commit** `feat(poker): the Mordaça's ribbon, the Rede and the Degrau on the table`.

### Task 9: The flip: the six cards in every poker room, RULES_VERSION 9

Branch `feat/poker-wave1-live`. Owners, in commit order: `engine-coder`, `platform-coder`, `qa-tester`.

What a person gets: the six cards dealt in every poker room with chaos on, and the bots playing them.

**Files:**
- `engine-coder`: `backend/app/engine/catalog.py` (`CATALOG` adds `*WAVE1_POKER_CARDS`), `backend/app/engine/version.py` (`RULES_VERSION = 9`, its line "9: the poker's wave 1 cards join the rooms' catalog, the Mordaça goes with the bet, the Coringa from the flop"), `test_every_room_setting.py` (the poker settings deal the six), the fixtures regenerated if the deal changed them;
- `platform-coder`: `backend/tests/integration/test_rules_version.py` (`== 9`), the catalog API test (ten poker cards);
- `qa-tester`: `poker-wave1.spec.ts` (a room with chaos on plays to the podium with bots, desktop and phone, no console error).

**Interfaces:** none new. Version 8 matches are refused by recovery and verify as every bump does.

- [ ] **Step 1: Write the failing tests:** the version; `CATALOG`'s ten poker ids with 5 common, 4 rare and 1 legendary; each room setting with bots to the end.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement the flip.**
- [ ] **Step 4: E2E** on the real stack, as the file list says.
- [ ] **Step 5: Run** the full gate, the slow rooms marker and the whole E2E.
- [ ] **Step 6: Commit** `feat(poker): the wave 1 cards in every poker room (rules version 9)`.

---

## After this plan

1. The owner plays the poker with the six cards, on the phone and the desktop.
2. The 21's new rules (§11.2, `RULES_VERSION` 10): its own grill and mockup first.
3. The chess's table plan.
4. The F4 plan, which also builds the upgraded cards' look from both mockups' "Melhoradas" groups.
