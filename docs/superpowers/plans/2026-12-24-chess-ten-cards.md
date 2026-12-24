# Chess with Ten Cards (rules version 11, Tasks 1–11)

> **For agentic workers:** REQUIRED SUB-SKILL: inline execution (superpowers:executing-plans). One session implements every task. **No subagents** (owner, CLAUDE.md): every code review and security review is an inline self-review, left on the PR as a comment. Steps use checkbox (`- [ ]`) syntax for tracking. For motion, use `game-feel` and the `gsap-*` skills; for the finish, `impeccable` (detect, then a self-review against the mockup).

**Goal:** Every chess room plays the ten cards as the owner approved them on 24/12/2026, on a contract where a future card is one engine file, one block of texts and one figure.

**Architecture:**
- **Physics apart from cards.** `Position` and `movegen.py` know terrain that burns, slides, holds or blocks, shielded pieces, promotion rows and promotion pieces. They never name a card. A card only says how it changes that physics, for how long, and what it asks the player.
- **One file per card** in `backend/app/engine/chess/cards/`, each a `ChessCard` with defaults for everything. `turns.py` runs them by generic hooks. Rules, view, bot, services and table never name a card.
- **Version 10 stays in the rooms until Task 11.** The new rules are `ChessRules11`, a subclass that replaces only the chaos seams of `ChessRules`. The frontend tells the two apart by the view's `cards` key alone. Task 11 flips the rooms, merges the two classes and deletes version 10.

**Tech Stack:** Python 3.12, pytest, Hypothesis, mypy strict · WebGL 2 (the chess renderer), GSAP 3, React 19, TypeScript, Vitest, Playwright · Blender (bpy) for the figures, never in CI.

**Spec:** `docs/superpowers/specs/2026-11-24-chaos-cards-wave-1-design.md` §12; `DESIGN.md` §11, "The ten cards". The approved look and rules are the local mockup `.superpowers/brainstorm/xadrez-motor/`; `diff -r ../xadrez-motor-antes-onda1 ../xadrez-motor` shows what the ten cards added. Its rule checks are `xadrez-cartas-arte/rules4.cjs` and `rules5.cjs`: port their cases.

## Decisions (mine; the owner may change them)

1. **Time is counted in plies.** An effect has `at` (when it starts) and `until` (when it ends), both the start of a turn of the side whose turns it counts: `until = at + 2 * turns`. A temporary piece and a role swap use the same clock, so no card has its own.
2. **The turn's order:** effects that ran out end; live Lava burns the side to move; announced effects of that side start; then, on White's turn, the table draws and the deal happens. The match is judged last.
3. **A change that would leave the side that just moved in check waits one turn** (a wall falling, a burn). **A change that would give any new check waits** (a role swap, a temporary piece going back).
4. **The new card arrives at the start of full moves 5, 10, 15…**, in time to be played in that move, as the mockup does.
5. **The Archbishop and the Chancellor take the grafts' place.** Metamorfose offers knight → bishop (for good) or Archbishop or Chancellor (2 turns), bishop → knight (for good) or Archbishop (2), rook → Chancellor (3), pawn → bishop (3), as in the mockup. The packed piece loses its graft bits and gains a ninth kind, the Amazona `z`.
6. **A takeback goes back to the start of my turn**, so it returns every card played in it, and both moves of a Pressa.
7. **A card's own reading lives in its file.** The default reading searches the best move with and without the card and plays it when it gains the level's margin (260 beginner, 130 club, 80 strong).
8. **The upgraded cards are in the engine now;** their look waits for F4, since rooms never deal them.

## Global Constraints

- **No AI trace in git, ever.** The commit author is the repo's git user. Never `git commit -a` in the main checkout: `.claude/settings.json`, `.github/hooks/`, `.impeccable/` and `PRODUCT.md` stay out of every commit.
- One branch and one PR per task, in this order, TDD, Conventional Commits. Merge with `gh pr merge --squash`, without `--delete-branch`, on green CI and after the self-review comment. Update a branch by merging `origin/main`; never force-push.
- The gate before every push is CI's. Backend: `uv run pytest -q`, `uv run pytest -m "rooms or slow" -n auto`, `uv run mypy --strict app`, `uv run ruff check`, `uv run ruff format --check`, `uv run lint-imports`, `uv run alembic check`. Frontend: `npm run lint && npm run typecheck && npm test && npm run build`, `node scripts/npm-audit.mjs`. UI tasks add the E2E and screenshots at 390 × 633, 390 × 844 and 1440 × 900 beside the mockup's same scene.
- Never two Playwright runs at once on this machine.
- `app/engine` imports only the stdlib and itself; randomness comes from the state's `Rng` streams. Hidden information leaves only through `view()`: never the other hand's cards, never what the Fog hides, not even by which squares a card may take.
- Hands: 2 cards at the start, 1 more at the start of full moves 5, 10, 15…, 3 at most, by rarity 60 / 30 / 10 from the `draft` stream, white's seat first. The table's draw: board cards only, chance `k / 50`, none before 5 full moves, none while a board card is live or announced, never the same card twice running.
- Turns: Lava 4, Gelo 4, Muralha 3, Coroação 3, Troca 3, Escudo 2 replies, Névoa 1 reply, Mutação until the promotion. Upgraded: Lava and Gelo 6 squares, Muralha 3 squares, Coroação 5th rank, Troca 5 turns, Escudo 3 replies, Névoa 2, Mutação promotes on the 7th rank, Metamorfose 4 offers, Pressa's second move may capture.
- The poker and the 21 stay identical.
- Light: nothing new loops at rest but live terrain and lit crowns; no ring, border or halo. Reduced motion: things appear in place, and every staging ends equal to the view. Every target is at least 44 px.

## Review Focus

- **A double check with a Muralha in hand:** two walls can stop it, one in each line; no single square looks useful, but the match must go on (Task 2).
- **The Fog and a card that asks for squares:** neither the squares offered, nor the pairs, nor the suggestion may tell where a hidden piece or king is (Task 4).
- **A card played, then the clock falls, or the choice arrives twice or late:** the card is spent once and the match stays playable (Tasks 2 and 8).
- **A piece that a card marks is captured, promoted, burned or swapped again:** its mark, its timer and its return to the old form go with it, never to the piece that took its square (Task 3).
- **Reconnecting in the middle of a choice, of the offers, or between the two moves of a Pressa:** the table opens where the match stands, with nothing replayed (Task 8).

---

### Task 1: The board's physics

**Files:**
- Modify: `backend/app/engine/chess/board.py`, `movegen.py`, `state.py`, `bots/chess_eval.py`, `bots/chess_search.py`, `bots/chess.py`
- Delete: `LATER_CHESS_CARDS`, `WAVE1_CHESS_CARDS` and `wave1_chess_cards()` from `chess/events.py` with their helpers in `chaos.py` and their tests (rooms never dealt them; Tasks 2 and 3 write them on the contract)
- Test: `backend/tests/unit/engine/test_chess_board.py`, `test_chess_movegen.py`

**Interfaces — Produces:**
- `board.KINDS = "pnbrqkcaz"`, kind in 4 bits, no `extra`; `VALUES["z"] = 12`; `KIND_ATOMS` for `z` is bishop, rook and knight.
- `Position.promotions` keeps one string per colour; `make()` puts a colour's back to `"qrbn"` after its promotion. `AMAZON_PROMOTIONS = "zqrbn"`.
- `movegen.shield_breaks`: `make()` drops a shield whose piece gives check.
- `movegen.burn(pos: Position) -> tuple[Position, tuple[int, ...]]`: the pieces of `pos.turn` on `pos.lava` go, never a king, never one whose going would leave the side that just moved in check; returns their squares.
- `movegen.exposed(pos: Position) -> bool`: the side that just moved is in check.
- `movegen.gives_check(pos: Position, before: Position) -> bool`: a check on either king that `before` had not.

- [ ] **Step 1: Write the failing tests:**

```python
def test_the_amazon_moves_as_a_queen_and_a_knight()                # d4 on an empty board: 27 + 8 moves
def test_a_promotion_to_amazon_ends_the_colours_amazon_right()
def test_a_shielded_piece_that_checks_loses_its_shield()           # 1.e4 e5 2.Qh5 Nc6 3.Qxf7+ with Escudo: Kxf7 is legal
def test_a_shielded_piece_that_uncovers_a_check_keeps_its_shield()
def test_burn_takes_the_pieces_of_the_side_to_move_only()
def test_burn_never_takes_a_king_nor_opens_a_line_onto_the_side_that_moved()
def test_a_check_from_a_piece_on_lava_must_be_answered()
def test_perft_is_unchanged()                                      # the existing perft counts
```

- [ ] **Steps 2–4:** FAIL, implement, PASS; the version 10 fixtures lose only the retired cards' fields, always empty in rooms, and change in nothing else.
- [ ] **Step 5: Commit** `refactor(chess): the board's physics without grafts, with the Amazona and the burn`

### Task 2: The contract, the turn and the board cards

**Files:**
- Create: `backend/app/engine/chess/cards/__init__.py` (the list), `cards/base.py`, `cards/ground.py` (what Lava and Gelo share), `cards/lava.py`, `ice.py`, `wall.py`, `coronation.py`, `role_swap.py`; `backend/app/engine/chess/shelter.py` (which walls leave a move); `backend/app/engine/chess/turns.py`; `backend/app/engine/chess/rules11.py`; `backend/tests/unit/engine/test_chess_shelter.py`, `test_chess_turns.py`, `test_chess_board_cards.py`
- Modify: `chess/rules.py` (only to give the chaos seams a method each), `chess/state.py`

**Interfaces — Produces:**

```python
# state.py (Effect and CardPlay live with the state, so that the cards can import it)
FOREVER = 1 << 30

@dataclass(frozen=True, slots=True)
class Effect:
    card_id: str                    # always the base id
    owner: SeatId | None            # None: drawn by the table
    at: int                         # the turn it starts at (ChessState.turns); announced until then
    until: int = FOREVER
    upgraded: bool = False
    squares: tuple[int, ...] = ()   # what was picked, or drawn by the table
    uids: tuple[int, ...] = ()      # the pieces it marks
    data: tuple[int, ...] = ()      # the card's own

# cards/base.py
@dataclass(frozen=True, slots=True)
class Need:
    count: int = 0                                      # squares to pick; 0 asks nothing
    options: tuple[int, ...] = ()
    sets: tuple[tuple[int, ...], ...] | None = None     # None: any ``count`` of the options
    suggest: tuple[int, ...] = ()

Step = tuple[ChessState, tuple[Fact, ...]]

class ChessCard:
    id: ClassVar[str]
    rarity: ClassVar[Rarity]
    board: ClassVar[bool] = False       # a board card: the table may draw it
    at_once: ClassVar[bool] = True      # played from a hand, it acts in this move
    terrain: ClassVar[bool] = False     # refuses another live terrain that is not a wall
    saves: ClassVar[bool] = False       # may answer a checkmate
    uncovers: ClassVar[bool] = False    # its end may uncover a check on the side to move
    turns: ClassVar[int] = 0            # 0: no expiry
    turns_up: ClassVar[int | None] = None
    def need(self, state: ChessState, seat: SeatId | None, up: bool) -> Need
    def blocked(self, state: ChessState, seat: SeatId) -> str | None    # the card's own reason
    def draw(self, state: ChessState, rng: Rng) -> tuple[int, ...] | None   # the table's own pick
    def change(self, pos: Position, effect: Effect) -> Position         # its physics
    def undo(self, pos: Position, effect: Effect) -> Position
    def start(self, state: ChessState, effect: Effect, rng: Rng) -> Step   # default: change()
    def moved(self, state: ChessState, effect: Effect, move: Move, seat: SeatId) -> Step
    def end(self, state: ChessState, effect: Effect) -> Step            # default: undo()
```

- `cards.CHESS_DECK: tuple[ChessCard, ...]`.
- A start or an end that would give check by itself waits for the next turn of its side. `Turns` applies this rule to every card, so no card writes it.
- `turns.py`, class `Turns(deck)`: `card(card_id) -> ChessCard`, `begin_turn(state) -> Step` (decision 2), `play(state, seat, index, squares) -> Step`, `after_move(state, seat, move) -> Step`, `blocked(state, seat, index) -> str | None`, `needs(state, seat) -> tuple[Need, ...]`, `rescue(state) -> bool`, `deal(state, count) -> Step`, `turns_left(state, effect) -> int`.
- Reasons, in this order: `not_your_turn`, `choosing` (offers wait for a pick), `second_move`, `only_a_save` (checkmate: only a card with `saves`), `same_card` (this turn), `announced`, `terrain`, `already_on` (this card is live: for both sides when it is announced, else my own), `no_choice`, then the card's own.
- `ChessState.effects: tuple[Effect, ...]`, `played: tuple[str, ...]` (this turn), `plays: tuple[CardPlay, ...]` with `CardPlay(card_id, seat, ply, squares, upgraded)`, `chaos_steps: int`, `last_drawn: str`.
- `Action.squares: tuple[int, ...]`; `play_card` takes `"squares": ["e4", …]`; a set the card does not offer is `CARD_NOT_PLAYABLE`.
- `ChessRules11(deck: tuple[ChessCard, ...] = CHESS_DECK)`.

- [ ] **Step 1: Write the failing tests.** `test_chess_turns.py`, on a two-card fake deck that never touches chess's own cards:

```python
def test_an_announced_card_starts_when_the_turn_comes_back_to_its_player()   # white and black: exactly one reply between
def test_a_table_card_starts_on_whites_next_turn()
def test_an_effect_ends_after_its_owners_turns()                             # until = at + 2 * turns
def test_an_end_that_must_wait_is_tried_again_next_turn()
def test_hands_start_with_2_and_gain_1_at_moves_5_10_15_up_to_3()
def test_the_deal_follows_the_rarity()                                       # 20,000 draws, 60/30/10 per card, 1% off at most
def test_the_table_draws_board_cards_only_from_move_6_and_never_twice_running()
def test_a_card_may_be_played_once_per_type_in_one_turn()
def test_every_reason_comes_in_its_order()
def test_a_takeback_returns_the_cards_of_that_turn()
```

`test_chess_board_cards.py`:

```python
def test_lava_and_ice_take_4_empty_squares_anywhere_but_beside_a_king()      # a8 and h1 corners included
def test_lava_burns_at_the_start_of_the_owners_next_turn_for_both_colours()
def test_lava_that_ends_at_the_turn_does_not_burn()
def test_lava_that_opens_now_burns_only_from_the_next_turn()
def test_walls_rise_at_once_beside_my_king_but_never_beside_the_other()
def test_walls_may_be_played_with_lava_live_or_announced_but_not_with_my_own_up()
def test_walls_that_leave_me_without_a_move_are_not_offered()
def test_checkmate_goes_on_when_a_wall_saves_and_ends_when_none_does()
def test_a_double_check_mate_is_saved_by_one_wall_in_each_line()
def test_only_a_save_can_be_played_on_a_mate()                               # move, draw offer and other cards refused; resign allowed
def test_a_falling_wall_brings_the_mate_back()
def test_a_wall_waits_when_its_fall_would_expose_the_side_that_moved()
def test_stalemate_stays_a_draw_with_a_wall_in_hand()
def test_the_player_of_coronation_promotes_first()
def test_role_swap_takes_a_pair_of_different_kinds_and_both_go_back_together()
def test_role_swap_does_nothing_when_one_of_the_pair_is_gone_and_waits_when_it_would_check()
def test_upgrades()                                                          # the values of Global Constraints
```

- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3: Implement.** For the Muralha's `sets`, one pass over the moves answers for every set of walls: a move is legal behind the walls when none stands in its way and each line of attack left on the king has one (`shelter.py`), checked against the board itself in random positions; `None` when every set leaves a move. Budget: 0.2 s for the worst position.
- [ ] **Step 4:** run → PASS; version 10 untouched.
- [ ] **Step 5: Commit** `feat(chess): cards that describe themselves, the turn that runs them and the five board cards`

### Task 3: The five personal cards

**Files:** Create `cards/shield.py`, `haste.py`, `mutation.py`, `metamorphosis.py`, `fog.py`; Modify `turns.py`, `rules11.py`, `state.py`; Test: `backend/tests/unit/engine/test_chess_personal_cards.py`, `backend/tests/property/test_chess_deck_properties.py`

**Interfaces — Produces:**
- `Effect.offers: tuple[Offer, ...]` with `Offer(square, to, turns)`, and the action `choose {index}`, which must come before the move. A card asks for offers by putting them in its effect in `start`, and gets the pick in the hook `chosen(state, effect, index) -> Step`; `Turns.offers(state)` reads them.
- `Position.second: int` (0, `QUIET_SECOND`, `FREE_SECOND`): the side to move plays the second of its two moves. The move generator applies its limits, so every reader of `legal_moves` does too. The action `end_turn` exists only then.
- `Position.early: tuple[int, int]`: the promotion row of one colour's next promotion (Mutação upgraded).
- `ChessState.veils: tuple[Veil, ...]` with `Veil(seat, since, board)`: who does not see the other half, and from which move on. Both sides may have one.
- Two more hooks with defaults: `until(at, up) -> int` (when it ends) and `over(state, effect) -> bool` (done before its time).

- [ ] **Step 1: Write the failing tests**, each for both colours:

```python
def test_shield_covers_this_move_for_2_replies_and_travels()
def test_no_mate_is_ever_given_by_a_shielded_piece()
def test_haste_gives_a_second_optional_move_that_neither_takes_nor_checks()
def test_haste_ends_when_the_first_move_checks()
def test_end_turn_runs_the_turn_of_the_other_side()                   # lava burns, effects end
def test_mutation_waits_for_the_next_promotion_and_may_be_declined()  # a queen chosen ends it too
def test_a_second_mutation_is_blocked_while_one_waits()
def test_metamorphosis_offers_3_at_once_and_the_new_piece_may_take_and_check_now()
def test_an_offer_never_checks_by_itself_and_never_takes_a_changed_piece()
def test_a_changed_piece_goes_back_after_its_turns_and_a_captured_one_never_does()
def test_a_changed_pawn_that_would_go_back_on_the_last_rank_becomes_a_queen()
def test_fog_hides_my_half_and_this_move_during_one_reply()
def test_two_cards_in_one_turn_both_act()                             # Escudo and Pressa: the first move's piece is shielded
def test_upgrades()
```

- [ ] **Steps 2–4:** FAIL, implement, PASS. **Step 5: Commit** `feat(chess): the five personal cards act in the move they are played`

### Task 4: The view and the tests every card passes

**Files:** Create `backend/app/engine/chess/view11.py`, `backend/app/engine/chess/sight.py` (what a seat sees; the cards ask it too); Modify `rules11.py`, `backend/app/services/games.py` (`_CHESS_FIELDS`, squares to and from JSON); Test: `backend/tests/unit/engine/test_chess_deck.py`, the properties of Task 3, `backend/tests/adversarial/test_chess_hidden_info.py`

**Interfaces — Produces**, on top of today's view without `events`, `haste`, `shield_next`, `marks` and `terrain.announced`:

```
cards: [{id, owner, upgraded, live, turns, squares, pieces: [{square, back}], marks}]     squares: ground only; turns, back: null without; marks: how many pieces, seen or not
plays: [{id, seat, ply, upgraded, squares}]                                        for the book and the stage
burning: [square]                                                                  pieces on live lava waiting for their owner's turn
second_move: seat | null
hand: {next_deal}
you.needs: [{count, options, sets, suggest} | null]    you.blocked: [reason | null]    you.saving: bool
you.offers: [{square, from, to, turns}]
```

- `needs` are filled only for the cards I can play now; in the Fog, options are the squares on ranks 1 to 3 of my side, pairs use visible pieces only, and the suggestion counts only what I see. The table draws nothing while a seat is in the Fog.

- [ ] **Step 1: Write the failing tests.** `test_chess_deck.py` runs over `CHESS_DECK` with no line per card: metadata valid, an upgrade that differs, `need` always offers its own suggestion, a played card leaves the hand and enters `plays`, the state after it is a legal position, the same play mirrored gives the mirrored result, it is gone when its turns are over, JSON round trip. Properties over 300 seeds of whole random matches, each card seeded into both hands: no illegal position, no check given by chaos alone, no king burned, no mate by a shielded piece, the view of one seat never changes with the other's hand, the same seed and actions give the same state. Hidden information: for a fogged seat, moving any hidden piece leaves `needs`, `cards` and `plays` equal.
- [ ] **Steps 2–4:** FAIL, implement, PASS. **Step 5: Commit** `feat(chess): the view of the cards, and one battery of tests for every card`

### Task 5: The bot

**Files:** Create `backend/app/engine/bots/chess_cards.py`; Modify `bots/chess.py`, `bots/chess_search.py`, the `cards/*.py` with a reading of their own; Test: `backend/tests/unit/engine/test_chess_card_bot.py`

**Interfaces — Produces:**

```python
class Reading(Protocol):                       # what a card may ask the bot (cards/base.py)
    pos: Position; color: int; up: bool
    def best(self) -> int                      # what the position is worth without the card
    def move(self) -> Move | None              # the move that goes with it
    def gain(self, card, squares) -> int       # how much more it is worth with the card on these squares
@dataclass(frozen=True, slots=True)
class Wish: gain: int; squares: tuple[int, ...] = ()
# ChessCard
def carry(self, pos, move, up) -> Position                # the board right after the move the card was played for
def reads(self, r: Reading, need: Need) -> Wish | None    # default: the gain on the suggested squares
```

- `Searcher(pending=...)` becomes a map of plies to position changes, so the search meets any announced card; it burns at each turn's start and stops when the Lava ends.
- Own readings, all from spec §12.4: Lava and Gelo (`Ground`), Muralha, Névoa, Metamorfose, Mutação, Troca. The Escudo, the Pressa and the Coroação are read by the default, through `carry` and `change`.
- The view gains `terrain.shielded` and `promotions`. The level sets the margin (260, 130 and 80 centipawns), the depth and one budget of positions for the whole hand.

- [ ] **Step 1: Failing tests:** one parametrised test per card with a position that plays it and one that keeps it; any level saves itself from a mate; the beginner needs the wider margin; a fake card with only `change()` is played when it wins material; `is_clean` is false with any card live or announced; every level finishes 20 whole matches against itself; the strong level's card decision takes at most 2.5 s on the development machine.
- [ ] **Steps 2–4:** FAIL, implement, PASS; `-m slow` strength test green. **Step 5: Commit** `feat(bots): the chess AI reads its cards from the board`

### Task 6: Real views for the table, and the protocol

**Files:** Modify `backend/scripts/chess_view_fixtures.py`, `frontend/src/net/protocol.ts`; Create `frontend/src/games/chess/fixtures/cards.json`, `deck.json` (both generated)

- `deck.json`: `{cards: [{id, rarity, board, at_once, count}], blocks: [reason]}` from `CHESS_DECK` and `turns.BLOCKS`: what the frontend's tests run over.
- `net/protocol.ts`: `ChessCardsView`, beside the version 10 `ChessView` until the flip; `net/protocol.chess.test.ts` checks the recorded views against it, field by field.
- Scenarios: `lava_announced`, `lava_live`, `lava_burns`, `ice_holds`, `walls_two_turns`, `walls_save_mate`, `walls_after_save`, `coronation_announced`, `coronation_live`, `swap_announced`, `swap_live`, `shield_two`, `shield_one`, `shield_breaks`, `haste_second`, `haste_over`, `mutation_waits`, `mutation_promotes`, `offers`, `changed_piece`, `fog_on_me`, `fog_mine`, `bot_plays_shield`, `three_cards`, `two_plays_one_turn`, `drawn_by_the_table`, `new_card`, and the ends and seconds beside them (`ice_slides`, `coronation_promotes`, `swap_ends`, `haste_left_out`, `haste_by_the_other`).

- [ ] **Steps:** failing test (every scenario exists, `--check` passes), implement, generate, `npm run typecheck`. **Commit** `test(chess): server views of the ten cards for the table`

### Task 7: The cards in the hand: figures, plaques, reading

**Files:** Create `tools/card-art/` (`studio.py`, `figures.py`, `plaque.py`, `render.py`: the one command that renders a card, `README.md`), `frontend/public/cards/chess/*.webp`, `frontend/src/games/chess/tableView.ts`, `cards/deck.ts` (over `cards/deck.json`, moved from the fixtures: the table reads each card's rarity there), `cards/face.ts`, `cards/cards.css`, `Hand.tsx`, `RulePanel.tsx`, `Cartouche.tsx`, `dev/DevChess.tsx`; Modify `ChessTable.tsx`, `scene/Scene.ts` (`roomBelow`), `i18n/*.json`; Tests beside each, `cards/deck.test.ts` and `scripts/chess-cards.test.mjs`

**Interfaces — Produces:** `tableView(view): TableView`, one view with the fields of versions 10 and 11 (`ten` tells which; Task 11 deletes it); `cardWords(t, id)`, `rarityOf(id)`, `isBoard(id)`, `figureOf(id)`; `cardFace(id, words): HTMLCanvasElement`; `<Hand view upright reading onOpen onPlay />`; `<RulePanel id index view onPlay onClose />`; `<Cartouche view onOpen />`. Until Task 8's chooser, a card that asks for squares is played on the view's suggestion. Texts: `events.chess.<id>` gains `short` and `rule`; `chess.why.<reason>` for every reason of Task 2.

- [ ] **Step 1: Failing tests.** `deck.test.ts` over `deck.json`, no line per card: name, short name, line, rule and upgrade exist in pt-BR; the figure exists, is webp and under 64 KB (a legendary's two colours come with the stagings, Task 8). The hand: three plaques fit 390 px; a tap opens the rule on the other side's turn too; the reason shows; Jogar sends `play_card`.
- [ ] **Steps 2–4:** FAIL, port `cards.js` (`CARD_ART`, `hands`, `openRule`) and its CSS, PASS; screenshots. **Step 5: Commit** `feat(chess): chaos cards as rendered plaques, with their whole rule at any time`

### Task 8: Choosing on the board, the offers and the stage

**Files:** Create `cards/chooser.ts`, `cards/Pickbar.tsx`, `cards/Offers.tsx`, `cards/StageCard.tsx`, `cards/index.ts`, `cards/common.ts`, `cards/Marks.tsx`, `scene/choosing.ts`; Modify `ChessTable.tsx`, `scene/sync.ts`, `scene/Scene.ts`, `KeySquares.tsx`, `FlatBoard.tsx`, `squares.ts`, `render/shaders.ts`; Tests beside each

**Interfaces — Produces:**

```ts
interface Pick { count: number; options: Square[]; sets: Square[][] | null; chosen: Square[]; given: Square[] }
toggle(pick, square): Pick        ready(pick): boolean          // from the view's Need alone
interface Staging {               // a card's own line in cards/index.ts, for those that have one
  colors: { dark: Rgb; light: Rgb } | null                       // a legendary's board
  ground: Terrain['type'] | 'light'                              // how its squares show before it acts
}
stagingFor(id: string): Staging                                  // common.ts fills what a card leaves out
```

- [ ] **Step 1: Failing tests:** the suggestion comes marked, a tap takes and puts, a full choice drops nothing by itself, `ready` follows `sets`; Cancelar gives the card back; a refusal or the end of my turn closes the chooser; offers show on their pieces and send `choose`; a Pressa shows "Mais um lance" and Encerrar a vez; the other side's card stands about 1 s and a tap skips it, mine never does; two plays in one view stage in order; opening on a view in the middle of a choice stages nothing; a card without staging lights its squares and pieces; the cartouche says "Só a Muralha salva" when `you.saving`.
- [ ] **Steps 2–4:** FAIL, port, PASS; screenshots. **Step 5: Commit** `feat(chess): choose on the board, take an offer and see the other side's card`

### Task 9: The new matter

**Files:** Modify `render/bakeSprite.ts`, `render/shaders.ts`, `render/Renderer.ts`, `scene/Scene.ts`, `scene/state.ts`, `scene/sync.ts`, `scene/terrain.ts`, `scene/captures.ts`, `audio.ts`, `cards/common.ts`, `cards/index.ts`; Create `render/sdf.ts`, `render/models.ts`, `render/chaosModels.ts`, `scene/matter.ts`; Test: `scene/matter.test.ts`

No file per card: one function, `showMatter(scene, prev, next)`, brings the table to what the view's cards say, and a card's staging is a line of `cards/index.ts` (what stands on its squares, the crowns' ranks, whether its pieces wear plates, its two colours). The changed pieces' mint gold needs no line at all.

Port from the mockup's `engine.js`, `scene.js` and `cards.js`: the three new pieces, `sdWall`, `sdArmor`, `uCrown`, `uMint`, `uHue`, the burn at a turn's start. Bakes stay in the workers.

- [ ] **Step 1: Failing tests:** every scenario of `cards.json` ends with the table equal to the view, also with reduced motion and when skipped; the armour cracks with one reply left; the wall's cracks and the mint steps follow `turns`; the recolour starts at the player's side and is gone after the Pressa; a mate with `you.saving` never starts the mate scene.
- [ ] **Steps 2–4:** FAIL, port, PASS; screenshots of every scenario beside the mockup; frame time no worse than 10% of `main`'s on the same scene. **Step 5: Commit** `feat(chess): walls, armour, crowns, the new pieces and the recoloured board`

### Task 10: The flat board

**Files:** Modify `FlatBoard.tsx`, `squares.ts`, `BookText.tsx`, `chess.css`, `pieceIcon.ts`; Test: `FlatBoard.test.tsx`, `squares.test.ts`

- [ ] Every card is playable by keyboard and by touch with the same chooser; each square's name says what stands on it, its terrain, its mark and its turns; new pieces have icons. Marks of any card come from `cards[].squares` and `pieces`, so a new card shows with no change. **Commit** `feat(chess): the ten cards on the flat board`

### Task 11: The flip to rules version 11

**Files:** Modify `backend/app/services/games.py`, `backend/app/engine/version.py`, `catalog.py`, `chess/rules.py`, `analysis.py`; `backend/tests/property/test_every_room_setting.py`; `frontend/e2e/chess.spec.ts`; `DESIGN.md` §11; `CLAUDE.md`'s first paragraph. Delete `chess/events.py`, `chaos.py`, `rules11.py` and `view11.py` (merged into `rules.py` and `view.py`), `HandRule`, `events/scheduler.py` and `events/play.py` where nothing uses them any more, and the frontend's version 10 paths.

- [ ] **Step 1: Failing tests:** a version 10 match is refused by recovery and verification with 11; every chess room setting plays to the end against a person and at the three levels; both sides are dealt the same number of cards; an API match with every card verifies after it ends.
- [ ] **Step 2: Flip and delete.** `grep -rn "rules11\|HandRule\|shield_next" backend frontend/src` finds nothing. `grep -rnE "chess\.(lava|ice|wall|fog|shield|haste|mutation|metamorphosis|coronation|role_swap)" backend/app frontend/src --include=*.py --include=*.ts --include=*.tsx` finds only `chess/cards/` and `games/chess/cards/` outside tests.
- [ ] **Step 3: Prove the cost.** On a throwaway branch, add an eleventh card (Areia: "uma casa que ninguém ocupa por 1 turno") with only the three pieces of spec §12.8, play it in a local match on the phone size, and write the diff's size in the PR. Do not merge it.
- [ ] **Step 4: E2E** on phone and desktop: save a mate with a Muralha, choose Lava's squares, a Pressa with Encerrar a vez, a Metamorfose, a rule read on the AI's turn.
- [ ] **Step 5:** the whole gate, `PW_GPU=1` for the chess; DESIGN.md says "built". **Commit** `feat(chess): ten chaos cards in every chess room (rules version 11)`
