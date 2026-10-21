# Poker, Part 1: Personal Chaos (Tasks 1–5)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Use the skills that make sense for your role (your `.claude/agents/<role>.md` lists them): TDD, verification before completion, systematic debugging.

**Goal:** Poker plays the chaos the owner approved in the `poker-motor` mockup. There is no table draw and no announcement. Each player gets cards in their own hand and plays them on their turn. A card acts at once, on this hand, and only for whoever played it, except the inverted hand, which affects the whole table. Coringa and Espiã are chosen by the player, and Três cartas replaces Blinds dobram. The current poker table shows all of this until the engine-look table (Part 2) replaces it.

**Architecture:** The engine stays pure and keeps the `GameRules` contract.
- Poker stops using the shared scheduler's clock and announcements. The scheduler stays for the 21 and chess.
- Per-hand chaos lives in `PokerState`:
  - the plays of this hand;
  - each seat's wild card and pending wild;
  - the spies.
- A new `Phase.CHOOSING` holds the hand when the flop arrives and someone's preflop Coringa still needs its card.
- Bots and the takeover pick with the same pure helpers the engine uses for timeouts.
- The platform only changes the room config (events on or off, old rooms read leniently), the action codec and the takeover.
- The current React table learns the new view fields. The old view keys stay with neutral values until Task 5 removes them, so `main` keeps a working table between merges.

**Tech Stack:** Python 3.12, FastAPI, pytest + hypothesis + pytest-xdist, mypy strict, ruff, import-linter · React 19, TypeScript, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-02-f2-poker-design.md`, revision of 20/10/2026: decisions 14 to 18, §3.5, §4, §6.3, §8, §9 and §10 deliveries 1 to 3 (Tasks 1 to 5 here). The engine-look table (deliveries 4 to 7) is Part 2, planned separately. The approved mockup is `.superpowers/brainstorm/poker-motor/` (local); `game.js` (`fireEvent`, `chooseWild`, `chooseSpyTarget`, `botPlaysCard`, `draft`) is the behaviour the owner played.

## Global Constraints

- **No AI trace in git, ever.** No `Co-Authored-By`, no `Claude-Session`, no "Generated with Claude Code" in commits, PR titles or bodies, or review comments. The commit author is the repo's git user. Never `git commit -a`: the local `.claude/settings.json` is modified on purpose and stays out of every commit.
- **TDD for every change**, one branch and one PR per task, in this order, with Conventional Commits.
  - Each PR gets a code review and a security review left as PR comments, then `gh pr merge --squash` **without** `--delete-branch` once CI is green.
  - Update a branch by merging `origin/main` into it (never force-push).
  - Before every push, run the task's whole gate (and the E2E when the task touches the UI or a flow) and read the full diff as a reviewer.
  - Every bug found on the way gets a test that fails without its fix, checked against the code with the fix removed.
- **File ownership** (`.claude/agents/*.md`):
  - `engine-coder` writes `backend/app/engine/**` and `backend/tests/{unit/engine,property}/**`.
  - `platform-coder` writes `backend/app/{services,api,ws,db,core,scripts}/**` and `backend/tests/{integration,unit/services,fixtures}/**`.
  - `frontend` writes `frontend/**` except `frontend/e2e/**`.
  - `qa-tester` writes `frontend/e2e/**` and `backend/tests/adversarial/**`.
- **Engine purity:** `backend/app/engine` imports only the stdlib and itself. Every random choice comes from the match's `Rng` streams:
  - `draft` for the cards dealt to hands;
  - `secret` for the spied card;
  - the bots' own `bots:<version>:<seat>` for whether a bot plays a card.
- **Server-authoritative:** nobody's chaos cards, third card or spied card leave the server except to their own seat through `view()`. Each seat's wild card is public.
- **`RULES_VERSION` becomes 6** in Task 1. The 21 and chess rules do not change: their scheduler paths and chaos clock stay bit for bit (their existing tests prove it).
- **Numbers from the spec:**
  - each player still in the match gets a card at hand 3 and then every 4 hands (7, 11, 15…), at the start of the hand, before the blinds;
  - at most 2 cards in hand; the dealt card that would make 3 is lost;
  - cards are drawn by rarity weight (common 60, rare 30) from the `draft` stream, first for the seat after the button;
  - a bot plays a card with a 40% chance per turn once its condition holds;
  - the wild choice times out after the 30 s turn timer.

## Implementation decisions

1. **Per-hand chaos in the state.** `PokerState` gains three fields:
   - `plays: tuple[ChaosPlay, ...]`, one entry per card played this hand;
   - `spies: tuple[SpyMark, ...]`;
   - `next_deal: int`, the hand at which cards are next dealt (0 with events off).

   `Player` gains three fields:
   - `wild: str | None`, a board card that is this seat's joker;
   - `wild_pending: bool`, a Coringa played preflop that still needs its card;
   - `choosing: bool`.

   All of these reset at the start of every hand. `scheduler` stays in the state with an empty pool, and `boundary` is never called for poker.
2. **Three cards** is `poker.three_cards` (common).
   - It appends `deck[deck_pos]` to the player's hole and advances `deck_pos`. The board is dealt from the same `deck_pos`, so no card can come twice.
   - **Blinds dobram leaves the engine** (spec §4): the card, its hook, the `poker.blinds` and `poker.wild_board_index` transforms in `_start_hand`, and their tests.
   - The chaos hand has no cap of active cards and no queue: poker never calls the scheduler (trigger `never`, empty pool).
   - Playing a card restarts the seat's 30 s (today's `decision_key` already includes `players[seat]`; keep it).
3. **The view keeps its old keys until Task 5:** `events.pending` (always `[]`), `draft` (`{"enabled": false, "stake": null}`), `blinds.doubled` (always `false`), `spy` (the first `SpyMark` or `null`) and `wild_index` (`null`). Task 5 removes them once the table reads the new ones.
4. **`hand_key` and `best_five` take up to 8 cards** (3 hole + 5 board). The tests pin 8.
5. **The evaluation is per seat:** `best_five((*p.hole, *board), p.wild)`. `HandResult` replaces `wild_index` with `wilds: tuple[tuple[SeatId, str], ...]` (the seats that showed down and their wild card).
6. **One spied card per spy:** `SpyMark(spy, target, card)`, where `card` is the index into the target's hole, drawn with `secret.randbelow(len(hole))` at the moment of play.

## Review Focus

The spec implies these but no task's main tests exercise them. Each line names the test that pins it, in the task that owns the code.

1. **A Coringa played preflop by someone who then folds** must never stop the hand at the flop. → Task 2, `test_a_folded_owner_loses_the_pending_wild_and_the_flop_plays_on`.
2. **A Coringa played preflop when everyone is all in** must still let its owner choose before the board runs out. → Task 2, `test_a_preflop_wild_is_chosen_before_an_all_in_board_runs_out`.
3. **Three cards on the river, then a Coringa**, so 8 cards are evaluated with a wild. → Task 1, `test_best_five_reads_eight_cards_with_a_wild`.
4. **An old poker room stored with `chosen` or `draft` events** must still open. → Task 4, `test_an_old_poker_room_with_chosen_events_opens_with_events_on`.
5. **Playing a card off-turn, folded, or all in** (a client that sends anyway) must be refused with `CARD_NOT_PLAYABLE` and change nothing. → Task 1, `test_a_card_is_refused_off_turn_folded_or_all_in`.

---

### Task 1: The hand of chaos and the immediate personal cards (engine)

Owner: `engine-coder`. Branch `feat/poker-personal-chaos-engine`.

**Files:**
- Modify: `backend/app/engine/poker/events.py`. Define the cards `WILD_CARD`, `INVERTED_HAND`, `SPY_CARD` and `THREE_CARDS = "poker.three_cards"`. `POKER_CARDS` holds those four with `Trigger("never")`. `DOUBLE_BLINDS` and its hook are deleted.
- Modify: `backend/app/engine/poker/state.py`:
  - add the constants `CARD_FIRST_HAND = 3`, `CARD_EVERY = 4` and `HAND_CAP = 2`;
  - add `ChaosPlay`;
  - add the new `Player` and `PokerState` fields (decision 1);
  - `SpyMark.card` becomes the index into the hole;
  - add `Phase.CHOOSING`;
  - `Action` gains `card: str = ""` and `target: int = -1`.
- Modify: `backend/app/engine/poker/rules.py`: setup, `_start_hand`, `legal_actions`, `pending_seats`, `decision_key`, `parse_action`, `_play_card`, `_showdown`, `_end_hand`, `view` and `_render_you`.
- Modify: `backend/app/engine/poker/hands.py` (8 cards) and `backend/app/engine/version.py` (`RULES_VERSION = 6`).
- Test: `backend/tests/unit/engine/test_poker_events.py` (rewrite the per-card tests), `test_poker_rules.py`, `test_poker_hands.py`, `backend/tests/property/test_poker_properties.py`.

**Interfaces:**
- Produces:
  - `ChaosPlay(card_id: str, owner: SeatId)`, frozen;
  - `PokerRules.playable_indices(state, seat) -> tuple[int, ...]`;
  - `PokerRules.card_needs(state, seat, card_id) -> dict[str, list]` returns `{}` or `{"card": [board cards]}` or `{"target": [seats]}` (the Coringa asks for a card only when the board is not empty; the Espiã asks for a target only with two or more opponents in the hand);
  - `Action("play_card", seat, index=i, card=c, target=t)`.
- View additions:
  - `seats[i]` gains `wild`, `choosing` and `invested` (the chips the seat put in this hand, public: the sum of its public bets); the existing `cards` counts 3 with Três cartas and `chaos_hand_size` counts the chaos cards;
  - `events.active` becomes `[{id, owner}]`, one entry per play;
  - `spies` is `[{spy, target}]`;
  - `you` gains `chaos_hand`, `playable_cards`, `card_needs` (aligned with `chaos_hand`), `spied: [{seat, card}]` and `wild_choices` (Task 2);
  - `you.hand_rank` uses my wild.

- [ ] **Step 1: Write the failing tests**
  - `test_cards_are_dealt_at_hand_3_and_every_4_up_to_2`: with events on, after `_start_hand` of hands 1–2 every `chaos_hand` is empty. At hand 3 every live seat has 1 card, at hand 7 it has 2, and at hand 11 it still has 2 and the fact `card_dealt` has `kept: false`. With events off, every hand is empty at hand 11.
  - `test_cards_go_first_to_the_seat_after_the_button`: the `card_dealt` facts of hand 3 are ordered from `button + 1`.
  - `test_a_card_is_played_only_on_my_turn_without_spending_it` checks that with `to_act == 1` and a spy card:
    - seat 1's `play_card` (with `target`) leaves `to_act == 1`;
    - `"play_card"` is in seat 1's `legal_actions`;
    - for seat 2 off turn, `"play_card"` is not in its `legal_actions`.
  - `test_a_card_is_refused_off_turn_folded_or_all_in`: each of the three raises `EngineError("CARD_NOT_PLAYABLE")`, and the state is unchanged.
  - `test_the_same_type_twice_and_two_inverted_hands_are_refused`: a seat with two spy cards plays one, and the second raises `CARD_NOT_PLAYABLE` in the same hand but is playable in the next. A second `INVERTED_HAND` in the hand (by anyone) raises. Two different seats may each play a Coringa in the same hand.
  - `test_playing_a_card_restarts_the_turn_key`: `decision_key(state, seat)` differs before and after the play (the service gives a fresh 30 s).
  - `test_three_cards_gives_only_the_owner_a_third_hole_card`: after play, `len(hole) == 3` only for the owner, and the next street's board cards are not in anybody's hole.
  - `test_best_five_reads_eight_cards_with_a_wild` (Review Focus 3): `best_five(("AS","AH","AD","AC","KD","KC","7H","9D"), "9D").category is Category.FIVE_OF_A_KIND`, and `hand_key` of the same 8 cards with no wild is `FOUR_OF_A_KIND`.
  - `test_the_inverted_hand_plays_from_now_for_everyone`: played on the turn, every pot of this hand goes to the weakest hand. The next hand is not inverted.
  - `test_the_spy_sees_one_card_of_the_chosen_target`: with targets {2, 3}, `target=3` makes `you.spied == [{"seat": 3, "card": hole3[k]}]` for the spy only, and `spies == [{"spy": s, "target": 3}]` in every view. With one opponent left, `target` may be omitted. A target that is folded, not in the hand, or the spy itself raises `ILLEGAL_ACTION`.
  - `test_chaos_ends_with_the_hand`: after the hand ends, `plays`, `spies` and every `wild` are empty, and `inverted` is false.
  - `test_the_view_hides_other_seats_cards_and_shows_counts`: for seat 0, `seats[1]["chaos_hand_size"] == 2` and `seats[1]["cards"] == 3`, and no other seat's `chaos_hand` or hole appears in the view's JSON (the existing adversarial helper).
  - Property `test_chaos_cards_never_make_or_lose_chips_or_cards` (hypothesis, events on, random plays): chips are conserved, and no card appears twice among holes, board and burned positions.
- [ ] **Step 2: Run them and see them fail** — `cd backend && uv run pytest tests/unit/engine/test_poker_events.py tests/unit/engine/test_poker_rules.py tests/unit/engine/test_poker_hands.py -q` (FAIL: unknown `THREE_CARDS`, `card_dealt` missing, …).
- [ ] **Step 3: Implement**. Decisions 1 to 6.
  - Cards are drawn per seat with weights `RARITY_WEIGHT` over `POKER_CARDS` from the `draft` stream.
  - `_cards_playable_now` becomes: phase BETTING, `to_act == seat`, in the hand, chips > 0, events on.
  - `parse_action` reads `card` (str) and `target` (int) when present, with the same type checks as `index`.
  - **The Draft leaves poker:** `setup` plans none (`DraftState()`), `_end_match` awards nothing and never enters `DISCARDING`, `discard_card` leaves `_CLIENT_KINDS`, and `outcome().data["hands"]` is `{}` (no card carries to the next match).
- [ ] **Step 4: Run the engine suite and the gate** — `uv run pytest tests/unit/engine tests/property -q && uv run mypy --strict app && uv run ruff check && uv run ruff format --check && uv run lint-imports`. Expected: all pass; the 21 and chess tests unchanged.
- [ ] **Step 5: Commit** — `feat(poker): personal chaos cards dealt to each hand, played on the turn, acting at once`

### Task 2: The chosen Coringa (engine)

Owner: `engine-coder`. Branch `feat/poker-chosen-wild` (on Task 1).

**Files:**
- Modify: `backend/app/engine/poker/rules.py` (`_play_card` for `WILD_CARD`, `_end_street`, `_choose_wild`, `_timeout_action`, `legal_actions`, `pending_seats`, `view`).
- Create: `backend/app/engine/poker/choices.py`, with the pure helpers shared by the timeout, the bots and the takeover:
  - `best_wild(hole: Sequence[str], board: Sequence[str], options: Sequence[str]) -> str`: the option giving the highest `hand_key`, ties to the first option;
  - `spy_target(seats: Sequence[Mapping[str, Any]], spy: int) -> int`: among the view's seats `in_hand` other than `spy`, the one with the most `invested`, then the most `chips`, then the first seat after `spy`.
- Test: `backend/tests/unit/engine/test_poker_wild.py`.

**Interfaces:**
- Consumes: Task 1's `Player.wild`, `wild_pending`, `choosing`, `Phase.CHOOSING`, `card_needs`.
- Produces:
  - the `Action("choose_wild", seat, card=c)` kind;
  - `you.wild_choices: list[str] | null`;
  - `phase == "choosing"`, with `seats[i].choosing`;
  - `choices.best_wild` and `choices.spy_target` (used by Task 3 and by Task 4's takeover).

- [ ] **Step 1: Write the failing tests**
  - `test_a_wild_played_with_a_board_takes_the_chosen_card`: on the turn with the flop out, `play_card` with `card="7D"` (on the board) sets `players[s].wild == "7D"`. A card not on the board raises `ILLEGAL_ACTION`. Only the owner's `hand_rank` uses it, and at the showdown only the owner is evaluated with it.
  - `test_a_preflop_wild_waits_for_the_flop_and_holds_the_hand` checks that preflop `play_card` with no `card` sets `wild_pending`, and that when the flop is dealt:
    - `phase == "choosing"`;
    - `pending_seats == (s,)`;
    - `you.wild_choices` is the 3 flop cards for `s` only;
    - betting actions raise `NOT_YOUR_TURN`;
    - `choose_wild` with a flop card returns to BETTING and to the seat that should act.
  - `test_two_pending_wilds_choose_in_order_from_the_button`.
  - `test_the_wild_choice_times_out_to_the_best_card`: `timeout` in CHOOSING picks `best_wild(...)`, and the fact `wild_chosen` has `timed_out: true`.
  - `test_a_folded_owner_loses_the_pending_wild_and_the_flop_plays_on` (Review Focus 1).
  - `test_a_preflop_wild_is_chosen_before_an_all_in_board_runs_out` (Review Focus 2): with everyone all in preflop, the flop is dealt, `phase == "choosing"`, then after the choice the board runs to the river and the showdown pays.
  - `test_wild_and_inverted_never_share_a_hand`: any Coringa played in the hand (chosen, pending, or by a seat that later folded) refuses `INVERTED_HAND`, and an inverted hand refuses `WILD_CARD`.
  - `test_two_seats_may_choose_the_same_board_card`.
  - `test_best_wild_and_spy_target`: pure cases with known answers, including the ties (the first option; the bigger stack, then the first seat after the spy).
- [ ] **Step 2: Run them and see them fail** — `uv run pytest tests/unit/engine/test_poker_wild.py -q`.
- [ ] **Step 3: Implement.** `_end_street` deals the flop and then, if any in-hand player has `wild_pending`, sets `phase=CHOOSING` and marks the choosers in seat order from the button. `_choose_wild` validates that the card is a flop card, sets `wild`, clears the flags, and when nobody is left resumes either `_advance` from the button or the run-out (deal to the river and show down), as `_end_street` would have.
- [ ] **Step 4: Gate** — same commands as Task 1.
- [ ] **Step 5: Commit** — `feat(poker): the Coringa is chosen by its player, at once or when the flop comes`

### Task 3: Bots play and choose their cards (engine)

Owner: `engine-coder`. Branch `feat/poker-bots-personal-chaos` (on Task 2).

**Files:**
- Modify: `backend/app/engine/bots/poker.py`. Rewrite `_card_to_play` and add the `choose_wild` answer. `Style.keep` goes (no discard).
- Modify: `backend/app/engine/bots/poker_equity.py`. The bot's own wild and third card enter its equity; another seat's wild only enters that seat's simulated hand.
- Test: `backend/tests/unit/engine/test_poker_bot.py`.

**Interfaces:**
- Consumes: Task 1's view (`you.chaos_hand`, `card_needs`, `seats[i].chips`) and Task 2's `wild_choices` and `choices.best_wild` / `spy_target`.
- Produces: `decide(view, style, rng)` returns `{"kind": "play_card", "index": i, "card"?: c, "target"?: t}` or `{"kind": "choose_wild", "card": c}`.

- [ ] **Step 1: Write the failing tests**
  - `test_a_bot_plays_spy_or_three_cards_preflop_or_on_the_flop_only`: on the turn and the river it never plays them.
  - `test_a_bot_plays_wild_or_inverted_only_when_behind`: it plays them only when its stack is below 60% of the biggest.
  - `test_a_bot_plays_about_four_times_in_ten_when_it_may`: over 2,000 seeded rngs, the rate is within 0.37–0.43.
  - `test_a_bot_picks_its_best_wild_and_spies_the_biggest_bettor`: its choices equal `best_wild` and `spy_target`.
  - `test_a_bot_answers_its_wild_choice`: a view in `choosing` with my `wild_choices` returns `choose_wild` with `best_wild(...)`.
  - Keep the existing strength tests green: each personality still beats the naive bot (`slow`).
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement** the spec §6.3 rules exactly.
- [ ] **Step 4: Gate**, plus `uv run pytest -m slow -k poker -n auto`.
- [ ] **Step 5: Commit** — `feat(bots): poker bots play their own chaos cards and choose like the table`

### Task 4: The platform for personal chaos

Owner: `platform-coder` (`qa-tester` for the adversarial step). Branch `feat/poker-personal-chaos-platform` (on Task 3).

**Files:**
- Modify: `backend/app/services/room_config.py`. `PokerRoomConfig.events_mode: Literal["off", "random"] = "random"`, with no `chosen_events`. A `mode="before"` validator maps a stored `"chosen"` or `"draft"` to `"random"` and drops `chosen_events`.
- Modify: `backend/app/services/games.py`:
  - `_poker_config` ignores the carried hands (`initial_hands=()`) and passes the events mode;
  - the codec becomes `{"raise": ("amount",), "play_card": ("index", "card", "target"), "choose_wild": ("card",)}`, with `discard_card` gone from poker;
  - the takeover answers `choose_wild` through the bot rules (it already calls `bot_decide` with `takeover_style`) but **never plays the absent person's chaos cards**: the takeover strips `play_card` from what it sends (a flag to `bot_decide`, or filtering its payload).
- Modify: `backend/app/core/messages.py` only if a new code is needed (none expected: `ILLEGAL_ACTION`, `CARD_NOT_PLAYABLE` and `NOT_YOUR_TURN`).
- Test: `backend/tests/unit/services/test_room_config.py`, `backend/tests/integration/test_poker_rooms.py`, `backend/tests/property/test_every_room_setting.py` (with `engine-coder`: poker rooms become events on/off, and the random player sends `play_card` with valid `card`/`target` from `card_needs` and answers `choose_wild`), and `backend/tests/adversarial/test_poker_hidden_info.py` (`qa-tester`).

- [ ] **Step 1: Write the failing tests**
  - `test_poker_events_are_on_or_off`: `"chosen"` and `"draft"` are refused for a new poker room.
  - `test_an_old_poker_room_with_chosen_events_opens_with_events_on` (Review Focus 4): `parse_room_config` on a stored poker dict with `events_mode: "chosen"` and `chosen_events` gives `"random"` and no error.
  - `test_the_codec_round_trips_play_card_with_a_choice_and_choose_wild`.
  - Integration `test_a_room_with_bots_plays_poker_with_personal_chaos_to_the_end`, with these checks:
    - at least one `card_played` fact and one `wild_chosen`;
    - the match ends;
    - `verify` passes on the stored log.
  - Integration `test_the_takeover_chooses_a_pending_wild`: a person who played Coringa preflop disconnects past the grace, and the Rocha chooses at the flop.
  - Integration `test_the_takeover_never_spends_the_absent_persons_cards`: over many hands under the Rocha, the absent seat's `chaos_hand` never shrinks.
  - `test_stored_poker_hands_are_ignored`: a room series whose stored hands hold `poker.double_blinds` starts the next poker match with empty hands and no error.
  - Adversarial `test_no_view_shows_another_seats_chaos_cards_third_card_or_spied_card`, with these checks:
    - every seat's view, over many seeded hands with plays, contains no other seat's `chaos_hand` entry, third card or spied card;
    - `wild` is the same in every view.
  - Every room setting: `uv run pytest -m rooms -k poker -n auto` passes (24 poker settings: seats × chips × limit × speed with events on/off, as the generator defines them).
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Gate.**
  - Run `uv run pytest`, then `uv run pytest -m "rooms or slow" -n auto`.
  - Run `uv run mypy --strict app && uv run ruff check && uv run ruff format --check && uv run lint-imports && uv run alembic check`.
  - Run `cd ../frontend && npm run gen:api`. If the OpenAPI changed, the generated file joins this PR, and `npm run typecheck` still passes.
- [ ] **Step 5: Commit** — `feat(poker): rooms deal and play personal chaos cards, with choices over the wire`

### Task 5: The current table plays personal chaos

Owner: `frontend` (`qa-tester` for the E2E, `engine-coder` for the last step). Branch `feat/poker-table-personal-chaos` (on Task 4).

**Files:**
- Modify: `frontend/src/net/protocol.ts`, the `PokerView` and `PokerSeat` types (Task 1 and 2 fields) and `PokerActionKind` (`choose_wild`; `discard_card` goes).
- Modify: `frontend/src/games/poker/ChaosHand.tsx`. Tapping a card with `card_needs` opens a chooser:
  - the board cards as buttons for `card`;
  - the opponents' names for `target`.

  Then it sends `{kind: "play_card", index, card?, target?}`.
- Create: `frontend/src/games/poker/WildChoice.tsx`, the mint panel shown when `you.wild_choices` is set. It sends `choose_wild`.
- Modify:
  - `frontend/src/games/poker/Board.tsx`: a board card that is somebody's wild gets the mint ring and its owner's name; mine also gets "seu curinga";
  - `SeatPlaque.tsx`: shows `cards` backs (3 with Três cartas), `chaos_hand_size` backs and an "escolhendo" status;
  - `PokerTable.tsx` and `DeskTable.tsx`: the cartouche lists active cards with owners. Remove the pending pill, the draft stake and the doubled blinds;
  - `frontend/src/rewards/pokerDetect.ts`: a new entry in `events.active` (not `pending`) triggers the chaos sound;
  - the i18n keys `events.poker.three_cards.*` and `choice.*` in `pt-BR`/`en`.
- Modify (`engine-coder`): `backend/app/engine/poker/rules.py`. Remove the legacy keys (decision 3) from `view`, with its test.
- Test: `ChaosHand.test.tsx`, `WildChoice.test.tsx`, `Board.test.tsx`, `PokerTable.test.tsx`, `pokerDetect.test.ts`, `frontend/e2e/poker.spec.ts` (`qa-tester`).

- [ ] **Step 1: Write the failing tests**
  - `ChaosHand: a spy with two opponents asks whom to spy and sends the target`.
  - `ChaosHand: a wild on the flop asks which board card and sends it; before the flop it sends no card`.
  - `WildChoice: shows the flop cards and sends choose_wild; hidden when wild_choices is null`.
  - `Board: marks each seat's wild with its owner and mine as "seu curinga"`.
  - `SeatPlaque: shows three backs for cards 3 and the chaos card count`.
  - `pokerDetect: a new active card plays the chaos sound once`.
  - E2E `a poker match with chaos on plays a spy with a target and a wild with a card`: desktop and phone, against bots, ending at the podium.
- [ ] **Step 2: Run them and see them fail** — `cd frontend && npx vitest run src/games/poker src/rewards`.
- [ ] **Step 3: Implement** in the Salle Privée components (`DESIGN.md` §4).
- [ ] **Step 4: Gate.**
  - Run `npm run lint && npm run typecheck && npm test && npm run build`.
  - Run the backend gate for the view change.
  - Run the E2E with `E2E_BASE_URL=http://localhost:5173 npx playwright test e2e/poker.spec.ts` against the dev servers, on desktop and phone.
- [ ] **Step 5: Commit** — `feat(poker): the table plays personal chaos with its choices`
