# The 21's Cards on My Own Turn (rules version 10, Tasks 1–10)

> **For agentic workers:** REQUIRED SUB-SKILL: inline execution (superpowers:executing-plans). One session implements every task. **No subagents** (owner, CLAUDE.md): every code review and security review is an inline self-review, left on the PR as a comment. Steps use checkbox (`- [ ]`) syntax for tracking. For motion, use `game-feel` and the `gsap-*` skills; for the finish, `impeccable` (detect, then a self-review against the mockup).

**Goal:** In every 21 room the ten chaos cards are dealt into each hand, played on their owner's own turn and act at once, staged on the phone table as the owner approved on 23/12/2026.

**Architecture:**
- The new rules live beside today's behind one constructor parameter, `BlackjackRules(catalog, own_turn=True)`, with the card logic in a new pure module, `blackjack/plays.py`. Rooms keep version 9 until the last task, so `main` is green after every PR.
- The view of an own-turn match carries `plays`; the frontend tells the two rule sets apart by that key alone. The scene stages what the views say and decides no rule.
- Task 10 flips the rooms, bumps `RULES_VERSION` to 10 and deletes the version 9 paths, engine and frontend.

**Tech Stack:** Python 3.12, pytest, Hypothesis, mypy strict · WebGL 2 (our engine), GSAP 3, React 19, TypeScript, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-24-chaos-cards-wave-1-design.md` §11.2 and §11.4; `DESIGN.md` §12, the block "The cards on my own turn". The approved look is the local mockup `.superpowers/brainstorm/21-motor/` (scenes `N-*`, `C-*`, `L-gala`); `diff -r ../21-motor-antes-vez ../21-motor` shows exactly what it added.

## Decisions (mine; the owner may change them)

1. **One flag, removed at the flip.** `own_turn` is never a room setting and never reaches a client. Nothing outside tests, the fixture script and the dev page turns it on before Task 10.
2. **`needs` instead of `card_choices`**, as in the poker: `you.needs[i]` is `{"choice": [...]}`, `{"hand": [...]}` or `{}`.
3. **19 is offered when my hand in play does not bust counted with 19** (Ace + 9 counts 10, so it is offered), as the mockup does.
4. **Regra dos cinco needs a fifth card still to come:** a hand already holding 5 cards cannot take it. Otherwise it would be a certain win with no decision.
5. **A waiting hand over the new limit busts too,** and one exactly on it stands, as a dealt hand does. Neither can be saved by the Seguro.
6. **A curse stays on for its 3 rounds** even once its card was dealt, as today: saying it ended would tell that the dealer's hole card took it.
7. **`bust_pending` tells the table that the seat holds a Seguro.** The pause itself already gives that away.
8. **The upgrades are in the engine now** (their rules are part of §11.2); their look waits for F4, since rooms never deal them.

## Global Constraints

- **No AI trace in git, ever.** The commit author is the repo's git user. Never `git commit -a` in the main checkout: `.claude/settings.json`, `.github/hooks/`, `.impeccable/` and `PRODUCT.md` stay out of every commit.
- One branch and one PR per task, in this order, TDD, Conventional Commits. Merge with `gh pr merge --squash`, without `--delete-branch`, on green CI and after the self-review comment. Update a branch by merging `origin/main`; never force-push.
- The gate before every push is CI's. Backend: `uv run pytest -q`, `uv run pytest -m "rooms or slow" -n auto`, `uv run mypy --strict app`, `uv run ruff check`, `uv run ruff format --check`, `uv run lint-imports`, `uv run alembic check`. Frontend: `npm run lint && npm run typecheck && npm test && npm run build`, `node scripts/npm-audit.mjs`. UI tasks add the E2E and screenshots at 390 × 633 and 390 × 844 beside the mockup's same scene.
- Never two Playwright runs at once on this machine.
- `app/engine` imports only the stdlib and itself; randomness comes from the state's `Rng` streams. Hidden information leaves only through `view()`: never the hole card but to its Carta virada, never the curse's place, never another seat's hand of cards.
- Room deal: 1 card at round 2, then every 3 rounds, to a seat holding fewer than 2. Curse window 15 cards, 3 rounds counting this one. Rarity weights 60 / 30 / 10.
- The poker and the chess stay identical. A task that touches the kit compares `/dev/poker` frames before and after (at most 0.1% of pixels off by more than 2 levels).
- Light: nothing new loops at rest; **no ring, border or halo round the chips**. Reduced motion: things appear in place, and every staging ends equal to the view. Every target is at least 44 px.

## Review Focus

- **Limite 19 played while others already stood, one with a blackjack:** 20 busts, A + K counts 11 and loses its 3:1, a hand at 19 or less is untouched, and the player's own stood split hand busts too (Task 1).
- **The last player's card ends the round** (Bandeira branca, or a Limite that busts everyone): the next view is already the betting, so `last_round.plays` must carry the play for the table to stage it (Tasks 2 and 7).
- **A split after a Curinga or a Gala:** the mark stays with the first of the two hands and is never lost or doubled (Task 2).
- **The turn times out with the panel open, or a card's answer is refused:** the panel closes, the card returns to the felt, the plates come back (Task 6).
- **The shoe reshuffles between a Carta virada+ and the next draw, or during a curse:** no wrong next card is shown and no curse points at the new shoe (Task 2).

---

### Task 1: The own-turn engine: the deal, the timing and the collective cards

**Files:**
- Create: `backend/app/engine/blackjack/plays.py`, `backend/tests/unit/engine/test_blackjack_own_turn.py`
- Modify: `backend/app/engine/blackjack/state.py`, `rules.py`, `events.py`; `backend/app/engine/catalog.py`

**Interfaces — Produces:**
- `state.ChaosPlay(card_id: str, seat: SeatId, upgraded: bool = False, choice: int = 0, hand: int | None = None)`; `card_id` is always the base id.
- `BlackjackState.plays: tuple[ChaosPlay, ...]` (this round's, public); `RoundResult.plays`; `Action.hand: int = -1`.
- `events.OWN_TURN_CARDS: tuple[ChaosCardDef, ...]` (trigger `never`; Carta amaldiçoada common, Limite móvel rare) and `catalog.OWN_TURN_CATALOG: Catalog` (them with the poker's and the chess's cards).
- `BlackjackRules(catalog: Catalog = CATALOG, own_turn: bool = False)`.
- `plays.py`: `Needs = dict[str, list[int]]`; `playable(rules, state, seat) -> tuple[int, ...]`; `needs(rules, state, seat, index) -> Needs`; `play(rules, state, action) -> tuple[BlackjackState, list[Fact]]`; `deal_cards(rules, state, round_no) -> tuple[BlackjackState, list[Fact]]`.
- View: top-level `plays: [{id, owner, hand, params, upgraded}]`; `events.active` holds only collective cards; `you.needs`; no `card_choices`.

- [ ] **Step 1: Write the failing tests**, each on `BlackjackRules(OWN_TURN_CATALOG, own_turn=True)` with pinned shoes (reuse the helpers of `test_blackjack_rules.py`):

```python
def test_no_card_is_dealt_before_round_2_then_every_3_rounds_up_to_2()   # rounds 2, 5, 8; a seat with 2 spends no draw
def test_the_deal_draws_by_rarity_from_the_rooms_cards()                 # RANDOM/DRAFT all ten, CHOSEN the chosen, OFF none
def test_cards_are_playable_only_on_my_turn_and_in_the_last_round_too()  # betting: legal == ("bet",); others' turn: ()
def test_two_of_a_type_never_go_in_one_round()                           # CARD_NOT_PLAYABLE
def test_playing_a_card_keeps_my_turn()
def test_limit_19_busts_stood_hands_and_fells_a_blackjack()              # 20 -> bust, A+K -> 11, 19 stays, my own stood split hand busts
def test_limit_19_moves_the_dealer_to_15_and_25_to_21()
def test_limit_19_is_offered_only_while_my_hand_does_not_bust_at_19()    # needs == {"choice": [25]} with T K
def test_limit_25_pays_a_made_blackjack_one_to_one_and_reopens_nothing()
def test_my_hand_on_the_new_limit_stands_and_the_turn_passes()
def test_one_limit_and_one_drunk_dealer_a_round_for_the_table()
def test_the_drunk_dealers_stand_wins_over_the_limits()                  # 25 + "para no 15" -> dealer stands on 15
def test_a_curse_sits_in_the_next_15_cards_and_lasts_3_rounds_with_this_one()
def test_only_one_curse_at_a_time()
def test_a_choice_the_card_does_not_offer_is_illegal()                   # choice 21, a hand on a collective card
def test_the_draft_still_reveals_in_the_middle_third()
```

- [ ] **Step 2:** `uv run pytest tests/unit/engine/test_blackjack_own_turn.py -q` → FAIL (no `own_turn`).
- [ ] **Step 3: Implement.** Collective cards become `ActiveEvent`s in `scheduler.active` at once (`remaining` = the card's duration, this round included) and keep their hooks; the round's start only counts them down. Dealing uses the `draft` stream, seats in order. `_is_natural` in own-turn needs the target to be 21. After a Limite, every hand not already busted or surrendered is recounted (decision 5), then `_advance` runs.
- [ ] **Step 4:** the same command → PASS; the whole backend suite stays green with version 9 untouched.
- [ ] **Step 5: Commit** `feat(blackjack): own-turn chaos cards behind a flag, the deal and the collective ones`

### Task 2: The individual cards and the settlement

**Files:** Modify `plays.py`, `state.py`, `rules.py`; Test: `test_blackjack_own_turn.py`

**Interfaces — Produces:**
- `PlayerHand`: `gala: int = 1` (what its win is multiplied by), `five_pays: int = 0`, `jokers_due: int = 0`, `insured: int = 0`. `Seat`: `sees_hole: bool = False`, `next_seen: int | None = None` (a shoe position), `free_split: bool = False`, `split_aces_play: bool = False`. All cleared at the round's start.
- `HandOutcome.multiplier: int = 1`.
- View, per hand: `gala`, `five_pays`, `jokers_due`; `you.next_card: str | None`; `last_round.plays` and, per hand, `multiplier`. `insurance_uses` is always 0.
- Legal kinds on a bust: `play_card` (the Seguro only) and `accept_bust`, plus `use_insurance` while `insured > 0`.

- [ ] **Step 1: Write the failing tests:**

```python
def test_gala_doubles_only_the_chosen_hand_even_one_that_stood()          # 50 -> +100; the other hand +50
def test_gala_doubles_a_five_card_win_too()
def test_five_cards_win_at_once_only_on_the_chosen_hand()                 # dealer 21: still +bet
def test_five_cannot_go_to_a_hand_that_already_holds_five()
def test_the_next_card_of_the_chosen_hand_is_a_joker_from_no_shoe()       # shoe_pos unchanged
def test_a_split_keeps_the_marks_on_the_first_hand()
def test_face_up_shows_the_hole_only_to_its_owner_until_the_dealer_turns_it()
def test_the_flag_gives_half_the_bet_back_and_ends_the_hand()             # 25 -> 12 back; only with my first two cards
def test_the_flag_from_the_last_seat_settles_with_the_play_in_last_round()
def test_free_split_splits_any_two_cards_and_opens_split_up_to_4_hands()
def test_free_split_needs_the_chips_for_the_second_bet()
def test_a_bust_waits_only_for_a_seat_holding_the_insurance()
def test_the_insurance_drops_the_last_card_and_the_hand_plays_on()
def test_no_other_card_is_playable_on_a_bust()
def test_a_limit_bust_is_never_offered_the_insurance()
def test_timeout_on_a_bust_accepts_it()
def test_upgrades()  # gala x3, five 2:1, two jokers, flag after a hit, split ace draws, next shoe card seen, insured twice, limit 19..25, drunk 2 rounds, curse bonus
def test_a_reshuffle_forgets_the_seen_card_and_the_curse()
```

- [ ] **Step 2:** run → FAIL. **Step 3:** implement. **Step 4:** run → PASS, whole suite green.
- [ ] **Step 5: Commit** `feat(blackjack): the seven individual cards on my own turn`

### Task 3: Bots and properties

**Files:** Modify `backend/app/engine/bots/blackjack.py`, `blackjack_strategy.py` (only if a value is missing); Test: `backend/tests/unit/engine/test_blackjack_own_turn_bot.py`, `backend/tests/property/test_blackjack_own_turn_properties.py`, `backend/tests/adversarial/test_hidden_info.py`

**Interfaces — Consumes:** `you.needs`, `plays`. **Produces:** `decide(view)` returns `{"kind": "play_card", "index", "choice"?, "hand"?}` for own-turn views and today's payloads for the rest.

The bot's rules are §11.2's "Bot" column. Fixed readings of it: a high dealer card is 7 to Ace, a weak one 2 to 6; the surrender table is hard 15 against 10 and hard 16 (not 8-8) against 9, 10 and Ace; "leads" means more chips than every other live seat.

- [ ] **Step 1: Failing tests:** one parametrised test per card with a view that plays it and one that keeps it; `test_a_bot_on_a_bust_uses_its_insurance`; properties over 300 seeds of whole bot matches: chips never negative, every play was in `playable_cards`, no play outside the owner's turn, **an individual card never changes another seat's result** (replay the round without it), same seed and actions give the same state; hidden information: no view but the owner's shows the hole or next card, none shows the curse's place or another's cards.
- [ ] **Steps 2–4:** FAIL, implement, PASS. **Step 5: Commit** `feat(bots): the 21's bots play their cards on their own turn`

### Task 4: Real views for the table, and the protocol

**Files:** Modify `backend/scripts/blackjack_view_fixtures.py`, `backend/tests/unit/engine/test_blackjack_view_fixtures.py`, `frontend/src/net/protocol.ts`; Create: `frontend/src/games/blackjack/fixtures/own-turn.json` (generated)

**Interfaces — Produces:** `BlackjackPlayView { id, owner, hand: number | null, params, upgraded }`; optional `BlackjackView.plays`, `you.needs`, `you.next_card`, `last_round.plays`, and the per-hand fields of Task 2; action payloads take `choice` and `hand`. Scenarios: `deal_round_2`, `limit_19_table` (one stood 20, one blackjack), `limit_25`, `drunk_18`, `drunk_15`, `curse_three_rounds`, `gala_split_choice`, `gala_bot`, `five_win`, `joker_hit`, `faceup_mine`, `faceup_bot`, `flag_mine_last`, `flag_bot`, `free_split_4`, `insurance_bust`, `two_collective`, `play_two_types`.

- [ ] **Step 1:** failing test: every scenario name is in the file, and `--check` passes. **Steps 2–4:** FAIL, implement, generate, PASS; `npm run typecheck` green. **Step 5: Commit** `test(blackjack): server views of the own-turn cards for the table`

### Task 5: Card faces, the coupe and the lit chips

**Files:** Modify `frontend/src/games/kit/` (card art, chip shader, vignette uniform, meshes) and `frontend/src/games/blackjack/scene/build.ts`; Tests beside each.

These serve version 9 too, so they show in rooms as soon as they merge: the figure at 82%, two-line names and rules; tray chips 1.88 with 0.55 of their own light, 0.3 in the circles; the vignette fading out of the bottom strip (17% to 10% of the height) while bets are open; the brass coupe mesh.

- [ ] **Step 1: Failing tests:** `test_name_wraps_to_two_lines_and_never_overflows` over every card in pt-BR; `the tray's chips carry 0.55 own light only while bets are open`; `the vignette is whole outside the betting`.
- [ ] **Steps 2–4:** FAIL, port, PASS; the poker's pixel comparison. **Step 5: Commit** `feat(blackjack): readable card faces and bright bet chips`

### Task 6: My cards on the felt, reading them and playing one

**Files:** Create `frontend/src/games/blackjack/hud/ReadPanel.tsx`, `scene/hand.ts` (poses of my cards at rest, open and read; port of the mockup's `chaosPoses`, `openCards`, `showPick`); Modify `BlackjackEngineTable.tsx`, `hud/Bar.tsx`, `hud/bj.css`, `scene/stage.ts`, `i18n/pt-BR.json`; Tests beside each.

**Interfaces — Produces:** `restPoses`, `openPoses`, `readPose` `(layout, model) => Pose[]`; `<ReadPanel name rule why owner? choices? hands? onPlay(choice?: number, hand?: number) onClose>`; `whyNot(view, index): string | null` in `scene/why.ts`, an i18n key derived from the view only.

- [ ] **Step 1: Failing tests:** my cards open off my turn and only Voltar shows; Jogar appears in place when my turn opens; the reason for each unplayable case; a card with `needs.choice` sends the choice; with two hands in `needs.hand` it asks "Para qual mão?" and with one it does not ask; tapping the hand on the felt plays it; Render and Seguro plates are gone, a bust offers Deixar / Usar seguro, which sends `play_card`; the panel closes when the turn times out and a refusal brings the card and the plates back; the finger line plays the Bandeira branca I hold.
- [ ] **Steps 2–4:** FAIL, port, PASS; screenshots. **Step 5: Commit** `feat(blackjack): read my chaos cards at any moment and play them on my turn`

### Task 7: Plays on the table, mine and the others'

**Files:** Create `frontend/src/games/blackjack/scene/plays.ts`; Modify `scene/sync.ts`, `scene/model.ts`, `scene/labels.ts`, `scene/build.ts`; Tests beside each, on `own-turn.json`.

**Interfaces — Produces:** `newPlays(prev, next): BlackjackPlayView[]` (reads `last_round.plays` when the round settled); `stagePlay(st, play, prev, next): Promise<void>`; `SeatModel.marks: string[]`.

- [ ] **Step 1: Failing tests:** every scenario ends with the table equal to the view, also with reduced motion and when skipped; another's card says "Joga X", rises, holds 1 s and flies; a mark stays on the medallion while the effect lasts; Carta virada of another never shows a hole card; the flag of the last seat is staged before the settlement.
- [ ] **Steps 2–4:** FAIL, port, PASS; screenshots of `C-*` and `L-gala`. **Step 5: Commit** `feat(blackjack): each card played shows at its player's place`

### Task 8: The collective cards, the cartouche and the new cards

**Files:** Modify `scene/chaos.ts`, `scene/print.ts`, `scene/sync.ts`, `hud/Cartouche.tsx`, `hud/Corner.tsx`; Tests beside each.

- [ ] **Step 1: Failing tests:** `limit_19_table` busts the stood 20 with "Estourou · 20" and cools the blackjack with "Blackjack cai · 11", round the U; the arcs read "LIMITE 19 · SEM BLACKJACK" and "O DEALER PARA EM 15"; the third arc is empty; the cartouche names the rule and who played it, joins two, says a play for 2.8 s and shows the round when nothing is on (the corner hides it then); a tap on the cartouche, on a marked tag or on the Draft's stake opens the reading panel; new cards leave the shoe 0.11 s apart and mine shows for 1.6 s.
- [ ] **Steps 2–4:** FAIL, port, PASS; screenshots of `N-*`. **Step 5: Commit** `feat(blackjack): the table's rules bend in the middle of a round`

### Task 9: The desktop's DOM table, function only

**Files:** Modify `BlackjackTable.tsx`, `ChaosCartouche.tsx`, `i18n/pt-BR.json`, `dev/DevBlackjack.tsx`; Test: `BlackjackTable.test.tsx`

- [ ] **Step 1: Failing tests:** on my turn my cards are buttons with their whole rule; a card with choices or hands asks before sending; a bust offers the Seguro; the active collective rules and this round's plays are listed.
- [ ] **Steps 2–4:** FAIL, implement, PASS. **Step 5: Commit** `feat(blackjack): own-turn cards on the desktop table`

### Task 10: The flip to rules version 10

**Files:** Modify `backend/app/services/games.py`, `backend/app/engine/version.py`, `catalog.py`, `rules.py`, `state.py`, `events.py`, the bot, the fixtures; `backend/tests/property/test_every_room_setting.py`; the frontend's version 9 paths; `frontend/e2e/blackjack-*.spec.ts`; `DESIGN.md` §12; main spec §5 (its card table).

- [ ] **Step 1: Failing tests:** a version 9 match is refused by recovery and verification with 10; every room setting of the 21 plays to the end and a card is dealt at round 2 unless chaos is off; an API match verifies after it ends.
- [ ] **Step 2: Flip:** rooms use the new rules, `RULES_VERSION = 10`.
- [ ] **Step 3: Delete version 9:** the flag, the scheduler's boundary and pool in the 21, table-wide hooks, `insurance_uses`, `card_choices`, `win_multiplier` of the round, the pick panel, SEGURO tokens, champagne bucket and bell, the "next" pill, and the old fixtures; `own-turn.json` becomes `views.json`. `grep -rn "own_turn\|ownTurn"` finds nothing.
- [ ] **Step 4: E2E** on the phone: read a card off my turn, play an individual and a collective card, answer "Para qual mão?", use the Seguro on a bust; one desktop match with a card played.
- [ ] **Step 5:** the whole gate, `PW_GPU=1` for the 21; DESIGN.md says "built". **Commit** `feat(blackjack): the 21's cards on my own turn in every room (rules version 10)`
