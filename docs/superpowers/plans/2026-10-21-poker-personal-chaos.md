# Poker, Part 1: Personal Chaos (Tasks 1–4)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Use the skills that make sense for your role (your `.claude/agents/<role>.md` lists them): TDD, verification before completion, systematic debugging.

**Goal:** Poker plays the chaos the owner approved in the `poker-motor` mockup.
- There is no table draw and no announcement.
- Each player gets cards in their own hand and plays them on their own turn.
- A card acts at once, on this hand, and only for whoever played it. The exception is the inverted hand, which affects the whole table.
- The Coringa and the Espiã are chosen by the player who plays them.
- Três cartas replaces Blinds dobram.

The current poker table plays all of this until the engine-look table (Part 2) replaces it.

**Architecture:** The engine stays pure and keeps the `GameRules` contract.
- Poker drops the shared scheduler, the Draft and the carried hands. The scheduler stays for the 21 and chess.
- Per-hand chaos lives in `PokerState`: the plays, the spies, each seat's wild and pending wild.
- A `Phase.CHOOSING` holds the hand when the flop comes while a preflop Coringa still needs its card.
- Bots, timeouts and the takeover choose with the same pure helpers (`choices.py`).
- **Every task leaves `main` green and playable.** The first task is the rules switch: it changes the engine, the bot, the codec, the room config, the takeover, the shared tests and the minimum on the table in one PR. The `rules_version` bump is what makes old matches safe (recovery aborts them, `verify` says "regras antigas"), so nothing that changes how a match re-simulates can ship apart from it.

**Tech Stack:** Python 3.12, FastAPI, pytest + hypothesis + pytest-xdist, mypy strict, ruff, import-linter · React 19, TypeScript, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-02-f2-poker-design.md` (merged in #93), revision of 20/10/2026:
- decisions 14 to 18 (19 and 20 are the engine-look table, Part 2);
- §3.5, §4, §6.3, §8 and §9;
- §10, deliveries 1 to 3.

The engine-look table (deliveries 4 to 7) is Part 2, planned separately. The approved behaviour is the local mockup `.superpowers/brainstorm/poker-motor/game.js` (`fireEvent`, `chooseWild`, `chooseSpyTarget`, `botPlaysCard`, the deal every 4 hands).

## Global Constraints

- **No AI trace in git, ever.** No `Co-Authored-By`, no `Claude-Session`, no "Generated with Claude Code" in commits, PR titles or bodies, or review comments. The commit author is the repo's git user. Never `git commit -a`: the local `.claude/settings.json` is modified on purpose and stays out of every commit.
- **One branch and one PR per task, in this order.**
  - A task with several owners is one branch. The owners commit on it in the order the task lists them, and each owner commits only their own files.
  - TDD for every change, with Conventional Commits.
  - Each PR gets a code review and a security review left as PR comments. Once CI is green, merge with `gh pr merge --squash` **without** `--delete-branch`.
  - Update a branch by merging `origin/main` into it; never force-push.
  - Every bug found on the way gets a test that fails without its fix, checked against the code with the fix removed.
- **The gate of every task is CI's**, run before every push.
  - Backend, from `backend/`: `uv run pytest -q`, `uv run pytest -m "rooms or slow" -n auto`, `uv run mypy --strict app`, `uv run ruff check`, `uv run ruff format --check`, `uv run lint-imports`, `uv run alembic check`, `uv run pip-audit --strict`.
  - Frontend, from `frontend/`: `npm run lint && npm run typecheck && npm test && npm run build && npm audit --audit-level=high`.
  - E2E: when a task touches the UI or a flow, also `E2E_BASE_URL=http://localhost:5173 npx playwright test e2e/poker.spec.ts` against the dev servers.
  - Read the full diff as a reviewer before pushing.
- **File ownership** (`.claude/agents/*.md`):
  - `engine-coder` writes `backend/app/engine/**`, `backend/tests/unit/engine/**` and `backend/tests/property/**`.
  - `platform-coder` writes `backend/app/{services,api,ws,db,core}/**`, `backend/app/main.py` and `backend/tests/integration/**`.
  - `frontend` writes `frontend/**` except `frontend/e2e/**` (so it owns `frontend/src/net/schema.d.ts` and runs `npm run gen:api`).
  - `qa-tester` writes `frontend/e2e/**` and `backend/tests/adversarial/**`.
  - No agent file lists `backend/scripts/**`. For this plan the lead gives it to `engine-coder` (Task 4's fixture script).
- **Engine purity:** `backend/app/engine` imports only the stdlib and itself. Every random choice comes from the match's `Rng` streams:
  - `draft` for the cards dealt to hands;
  - `secret` for the spied card;
  - the bots' own `bots:<version>:<seat>`.
- **Server-authoritative:** nobody's chaos cards, third card or spied card leave the server except to their own seat through `view()`. Each seat's wild card is public.
- **`RULES_VERSION` becomes 6** in Task 1. The 21 and chess do not change: their scheduler paths, chaos clock and codecs stay bit for bit, and their existing tests prove it.
- **Numbers from the spec (§3.5, §6.3):**
  - every player still in the match gets a card at hand 3 and then every 4 hands (7, 11, 15…), at the start of the hand and before the blinds, first the seat after the button;
  - **a seat already holding 2 gets nothing and spends no draw**;
  - cards are drawn by rarity weight (`RARITY_WEIGHT`: common 60, rare 30) from the `draft` stream;
  - cards may be played in every hand, the last hand of a limited match included;
  - a bot plays a card with a 40% chance per turn once its condition holds, and at most one card per turn;
  - the wild choice times out with the 30 s turn timer.

## Implementation decisions

1. **The state.**
   - `PokerState` gains:
     - `plays: tuple[ChaosPlay, ...]`, one per card played this hand;
     - `spies: tuple[SpyMark, ...]`.
   - `Player` gains `wild: str | None` (Task 1) and `wild_pending: bool` (Task 2).
   - Whether the board runs out after a CHOOSING pause is computed (one player or none in the hand with chips), not stored.
   - All of these reset in `_start_hand`. The next deal is computed from `hand_no` (`hand_no >= 3 and (hand_no - 3) % 4 == 0`), not stored.
2. **What leaves poker** (Task 1):
   - the Blinds dobram card and its hook;
   - the Draft: `Phase.DISCARDING`, `_discard`, `Player.pending_discard`, `PokerState.draft` and `draft_awards`, `OPEN_DRAFT_HANDS`, `discard_card`;
   - `PokerConfig.chosen_events` and `PokerConfig.initial_hands`;
   - the scheduler parts: `PokerState.scheduler`, `events_rng`, `hand_facts`, `wild_index`, `spy`, and the methods `ctx()` and `wild_card()`;
   - the old resolution of the spy and the wild in `events.py`.

   `POKER_CARDS` keeps the four card definitions (with `Trigger("never")`), for the catalog, rarity and i18n only.
3. **`ChaosPlay(card_id: str, owner: SeatId, street: Street, at: int)`**, where `at` is `len(history)` when the card was played. It renders in `events.active` as `{id, params: {}, owner, remaining: 1, street, at}`. That keeps the shape `ChaosCartouche` reads, and lets a bot see that it already played a card this turn.
4. **One spy per seat per hand** (the same-type rule): `SpyMark(spy, target, card)`, where `card` is an index into the target's hole drawn with `secret.randbelow(len(hole))` at the moment of play. `you.spied` stays `{seat, card} | null`.
5. **Each seat is evaluated with its own wild:** `best_five((*p.hole, *board), p.wild)`. `ShownHand` gains `wild: str | None`, rendered as `shown[].wild`.
6. **The old view keys stay, with neutral values, until Task 4:**
   - `events.pending: []`;
   - `draft: {"enabled": false, "stake": null}`;
   - `blinds.doubled: false`;
   - `wild_index: null` (top level, `last_hand` and `recent_hands[]`);
   - `seats[].pending_discard: false`;
   - `spy` (the first `SpyMark` as `{spy, target}`, or `null`).

   The bot stops reading them in Task 1. Task 4 removes them once the table reads the new ones.
7. **The new view keys** (§8):
   - `seats[i]`: `wild`, `invested` (public), `choosing` (Task 2). The existing `cards` counts 3 with Três cartas, and `chaos_hand_size` counts the chaos cards;
   - `spies: [{spy, target}]`;
   - `you.needs`, aligned with `chaos_hand`, each `{}` or `{"card": [board cards]}` or `{"target": [seats]}`;
   - `you.wild_choices` (Task 2);
   - `you.hand_rank`, which uses my wild and my third card;
   - `outcome().data` is `{}` (no card carries to the next match).
8. **The poker takeover never plays the absent person's cards.** `GameAdapter` gains `takeover_view: Callable[[dict[str, Any]], dict[str, Any]] | None = None`, set only on `POKER` (the 21's takeover keeps playing its cards). `services/games.py` defines `poker_takeover_view(view) -> dict`. It returns a copy with `you.chaos_hand`, `you.playable_cards` and `you.needs` emptied and `play_card` out of `you.legal`, but keeps `choose_wild`. `_bot_move` (`services/matches.py`) decides on it when `slot.kind == "user"` and the adapter has one. The harness's takeover seats use it too.

## Review Focus

These failure modes are implied by the spec, but no main test exercises them. Each one names the test that pins it, in the task that owns the code.

1. **An old poker room stored with `chosen_events: ["poker.double_blinds"]`** must still come back at boot and start its next match with chaos on. → Task 1, `test_recovery_restores_an_old_poker_room_with_chosen_double_blinds`.
2. **A bot that plays a Coringa before the flop** must never freeze the room when the flop comes. → Task 2, `test_a_room_of_bots_and_an_absent_person_with_preflop_wilds_plays_to_the_end` and the harness rule that a pending poker bot always answers (Task 1).
3. **A Coringa played before the flop by someone who then folds** must never stop the hand at the flop. → Task 2, `test_a_folded_owner_loses_the_pending_wild_and_the_flop_plays_on`.
4. **A Coringa played before the flop when everyone is all in** must still let its owner choose before the board runs out. → Task 2, `test_a_preflop_wild_is_chosen_before_an_all_in_board_runs_out`.
5. **An absent person's seat under the takeover** keeps its cards and keeps the hands moving. → Task 1, `test_the_takeover_never_spends_the_absent_persons_cards`.

---

### Task 1: The rules switch: personal chaos everywhere, before the preflop Coringa

Branch `feat/poker-personal-chaos`. Owners, in commit order: `engine-coder`, `platform-coder`, `qa-tester`, `frontend`.

What a person gets after this task: every card plays at once on their turn. The Espiã asks whom to spy when two or more opponents are in the hand. The Coringa asks which board card, and **is not playable before the flop until Task 2** (it stays out of `playable_cards` preflop). Accepted gaps until Task 4: the board does not mark wild cards (my `hand_rank` already counts mine), the plates do not show chaos counts, and a played card makes no chaos sound (`pokerDetect` still listens to `pending`).

**Files:**
- `engine-coder`:
  - `backend/app/engine/poker/events.py`: the four ids (`THREE_CARDS = "poker.three_cards"`, common), `Trigger("never")`, nothing else;
  - `backend/app/engine/poker/state.py`: decisions 1 to 4 and 6; `CARD_FIRST_HAND = 3`, `CARD_EVERY = 4`, `HAND_CAP = 2`; `Action` gains `card: str = ""` and `target: int = -1`;
  - `backend/app/engine/poker/rules.py`: `setup`, `_start_hand`, `legal_actions`, `pending_seats`, `parse_action`, `_play_card`, `_showdown`, `_end_hand`, `_end_match`, `outcome`, `view`, `_render_you`, `_render_seat`, `_render_hand`;
  - Create `backend/app/engine/poker/choices.py`;
  - `backend/app/engine/bots/poker.py`: the minimal change, below;
  - `backend/app/engine/version.py`: `RULES_VERSION = 6`;
  - Tests: `backend/tests/unit/engine/test_poker_events.py` (rewrite), `test_poker_rules.py`, `test_poker_bot.py`, `poker_helpers.py` (it still sets `scheduler`), `backend/tests/property/test_poker_properties.py`, `backend/tests/property/test_every_room_setting.py`.
- `platform-coder`:
  - `backend/app/services/games.py`: the codec, `_poker_config`, `GameAdapter.takeover_view` and `poker_takeover_view`;
  - `backend/app/services/matches.py`: `_bot_move` uses `takeover_view`;
  - `backend/app/services/room_config.py`;
  - Tests: `backend/tests/integration/test_poker_rooms.py`, `test_rooms_api.py`.
- `qa-tester`: `backend/tests/adversarial/test_poker_hidden_info.py`.
- `frontend`:
  - `frontend/src/games/RoomConfigForm.tsx` (poker modes off/random);
  - `frontend/src/games/poker/ChaosHand.tsx`;
  - `frontend/src/net/protocol.ts` (`PokerSeat.wild`, `invested`; `PokerYou.needs`; `spies`);
  - `frontend/src/net/schema.d.ts` (`npm run gen:api`);
  - the i18n files: add `events.poker.three_cards.{name,desc}`, remove `events.poker.double_blinds.*`.
  - `frontend/src/games/poker/fixtures.ts` (the hand-built views gain the new keys);
  - Tests: Create `frontend/src/games/poker/ChaosHand.test.tsx` and `frontend/src/games/RoomConfigForm.test.tsx`.

**Interfaces (produced):**
- `ChaosPlay(card_id: str, owner: SeatId, street: Street, at: int)`, frozen.
- `PokerRules.playable_indices(state, seat) -> tuple[int, ...]`. A card is playable when:
  - the phase is BETTING, `to_act == seat`, the seat is in the hand with chips, and events are on;
  - this seat has not played the same type this hand;
  - for `INVERTED_HAND`: nobody has played one this hand, and no Coringa was played this hand (pending, chosen or folded);
  - for `WILD_CARD`: no inverted hand this hand and a non-empty board (the preflop Coringa arrives in Task 2).
- `PokerRules.card_needs(state, seat, index) -> dict[str, list[str] | list[int]]`:
  - `WILD_CARD` with a board gives `{"card": [board]}`;
  - `SPY_CARD` with two or more opponents in the hand gives `{"target": [their seats]}`;
  - otherwise `{}`.
- `Action("play_card", seat, index=i, card=c, target=t)`. `parse_action` reads `card` as a string and `target` as an integer, with the same type checks as `index`.
- `choices.best_wild(hole: Sequence[str], board: Sequence[str], options: Sequence[str]) -> str`: the option giving the highest `hand_key`; ties go to the first option.
- `choices.spy_target(seats: Sequence[Mapping[str, Any]], spy: int) -> int`: among the view's seats that are `in_hand` and not `spy`, the one with the most `invested`, then the most `chips`, then the first seat after `spy`.
- `games.poker_takeover_view(view: dict[str, Any]) -> dict[str, Any]`, set as `POKER.takeover_view` (decision 8).
- The poker codec stores `{"raise": ("amount",), "play_card": ("index", "card", "target")}`. `_codec.from_json` builds each kind from its field map (a field missing from the log keeps the `Action` default), so the 21's `Action` gets exactly the fields it has today.

- [ ] **Step 1: Write the failing engine tests** (`engine-coder`)
  - `test_cards_are_dealt_at_hand_3_and_every_4_up_to_2`:
    - with events on, every `chaos_hand` is empty in hands 1 and 2;
    - at hand 3 every live seat holds 1 card, and at hand 7 it holds 2;
    - at hand 11 every seat still holds 2, and `draft_rng` is the same as before that hand's start;
    - with events off, every hand is still empty at hand 11.
  - `test_a_full_seat_spends_no_draw`: with seat 1 holding 2 and seat 2 holding 1 at hand 7, only seat 2 gets a card. Seat 2's card equals the first weighted draw from a copy of `draft_rng` taken before the hand; the copy's state after the deal equals `draft_rng` after it (one draw spent).
  - `test_cards_are_drawn_by_rarity_weight`: over 600 seeds, the share of common cards (Espiã, Três cartas) dealt at hand 3 is within 0.62 to 0.71 (expected 120/180 = 0.667; the mockup drew uniformly, 0.5).
  - `test_cards_go_first_to_the_seat_after_the_button`: with every seat empty at hand 3, the draws go in order from `button + 1`.
  - `test_a_card_is_played_only_on_my_turn_without_spending_it`: seat 1's `play_card` leaves `to_act == 1`. `"play_card"` is in seat 1's `legal_actions`, and is not in any other seat's.
  - `test_a_card_is_refused_off_turn_folded_or_all_in`: each raises `EngineError("CARD_NOT_PLAYABLE")`, the state is unchanged, and the index is not in `playable_cards`.
  - `test_a_card_is_played_in_the_last_hand_but_never_with_events_off`: this replaces `test_no_card_is_played_in_the_last_hand_or_with_events_off`.
  - `test_the_same_type_twice_and_two_inverted_hands_are_refused`, which checks that:
    - a seat with two Espiãs plays one, and the second raises `CARD_NOT_PLAYABLE` in the same hand but is playable in the next;
    - a second `INVERTED_HAND` in the hand, by anyone, raises;
    - two seats may each play a Coringa on the flop;
    - a Coringa refuses the inverted hand, and the inverted hand refuses the Coringa.
  - `test_the_preflop_wild_waits_for_task_2`: before the flop a held Coringa is not in `playable_cards`.
  - `test_playing_a_card_restarts_the_turn_key`: `decision_key(state, seat)` differs before and after the play.
  - `test_a_missing_or_invalid_choice_is_illegal`: each of these raises `ILLEGAL_ACTION` and changes nothing:
    - an Espiã with two opponents and no `target`;
    - a `target` that has folded, is out of the hand, or is the spy;
    - a Coringa with no `card`, or with a card not on the board.
  - `test_the_spy_sees_one_card_of_the_chosen_target`:
    - with targets {2, 3}, `target=3` makes `you.spied == {"seat": 3, "card": hole3[k]}` for the spy only;
    - `spies == [{"spy": s, "target": 3}]` in every view;
    - with one opponent left, `target` is optional and that opponent is spied.
  - `test_the_wild_is_only_its_owners`: on the flop, `card="7D"` sets `players[s].wild`. Only the owner's `hand_rank` uses it, and at the showdown only the owner is evaluated with it (`shown[s].wild == "7D"`, and another seat's `wild` is `None`).
  - `test_three_cards_gives_only_the_owner_a_third_hole_card`:
    - after the play, only the owner holds 3 cards;
    - `seats[s].cards == 3` in every view;
    - the next streets never deal a card that is in a hole.
  - `test_three_cards_then_a_wild_on_the_river_reads_eight_cards_for_the_owner_only`: the owner's shown hand has 3 cards and its rank equals `hand_key((*hole, *board), wild)[0]`. Another seat with the same board is not helped.
  - `test_the_inverted_hand_plays_from_now_for_everyone`: played on the turn, every pot of this hand goes to the weakest hand, and the next hand is not inverted.
  - `test_chaos_ends_with_the_hand`: when the next hand starts, `plays`, `spies`, every `wild` and `inverted` are empty or false.
  - `test_the_view_hides_other_seats_cards_and_shows_counts`:
    - for seat 0, `seats[1]["chaos_hand_size"] == 2` and `seats[1]["cards"] == 3`;
    - no other seat's `chaos_hand`, hole or spied card appears in seat 0's JSON;
    - the old keys hold their neutral values (decision 6).
  - `test_no_draft_and_no_carried_hands`: `outcome().data == {}`, and the phase never becomes `discarding`.
  - Choices: `test_best_wild_and_spy_target` covers pure cases with known answers, including the ties.
  - Bot: `test_a_bot_sends_the_choice_its_card_needs`: a bot playing a multiway Espiã sends `target == spy_target(...)`, and a bot playing a Coringa on the flop sends `card == best_wild(...)`. `test_the_bot_reads_its_own_wild_and_never_the_old_keys`: with `blinds.doubled` and `wild_index` removed from the view, `decide` still answers.
  - Property `test_chaos_cards_never_make_or_lose_chips_or_cards` (hypothesis, events on, random legal plays with valid choices):
    - chips are conserved;
    - no card appears twice among the holes and the board;
    - replaying the actions from `setup` gives an equal state.
- [ ] **Step 2: Run them and see them fail**: `cd backend && uv run pytest tests/unit/engine -q -k poker`.
- [ ] **Step 3: Implement the engine** (decisions 1 to 7).
  - Draw per seat with `RARITY_WEIGHT` over `POKER_CARDS`.
  - The bot's minimal change:
    - drop `DOUBLE_BLINDS`, `Style.keep`, `_discard` and the discard branch;
    - `_card_to_play` keeps today's conditions (spy at once; wild or inverted when below the average stack), and returns a payload with `card` or `target` from `you.needs`, via `best_wild` or `spy_target`;
    - `_preflop` stops reading `blinds.doubled`;
    - `_postflop` reads its own wild from `view["seats"][me]["wild"]`, not `wild_index`.
- [ ] **Step 4: Update the room-setting harness** (`engine-coder`, `test_every_room_setting.py`):
  - poker rooms use the modes `("off", "random")`, which gives 5 × 2 × 2 × 3 × 3 = 180 settings;
  - the person sends `card` or `target` from `rules.card_needs`;
  - with no off-turn poker plays, the `_next` off-turn branch skips poker;
  - `_check_poker` drops the last-hand assertion;
  - poker hands hold at most `HAND_CAP`;
  - a poker seat played by the takeover decides on `POKER.takeover_view(view)`; a 21 takeover seat stays as it is;
  - **a pending poker bot or takeover must answer**: `payload is None` fails the test for poker instead of timing the seat out.
- [ ] **Step 5: Write the failing platform tests** (`platform-coder`)
  - `test_poker_events_are_on_or_off`: `POST /api/rooms` with a poker `events_mode` of `"chosen"` or `"draft"` gets 422.
  - `test_an_old_poker_config_reads_as_events_on`: `parse_room_config` on a stored poker dict with `events_mode: "chosen"` and `chosen_events: ["poker.double_blinds"]` gives `"random"` and empty `chosen_events`. So does `"draft"`. The API models stay strict, because the mapping lives only in `parse_room_config` (the stored path).
  - `test_recovery_restores_an_old_poker_room_with_chosen_double_blinds` (Review Focus 1): a stored room row with that config, plus stored room hands holding `poker.double_blinds`, comes back from `recover()`, and its next match starts with events on and empty hands.
  - `test_the_poker_codec_round_trips_play_card_with_a_choice`: `play_card` with `card`, then with `target`; a 21 action round-trips unchanged.
  - `test_the_takeover_never_spends_the_absent_persons_cards` (Review Focus 5): after a person is taken over past the grace, over 40 hands that seat's `chaos_hand` never shrinks, and the match's `hand_no` keeps rising.
  - `test_a_poker_room_with_bots_plays_personal_chaos_to_the_end`, which checks that:
    - with a pinned seed, the stored action log has a `play_card` with `target` and one with `card`;
    - the match ends;
    - `verify_match` returns ok.
  - `test_the_21_takeover_still_plays_its_cards`: `BLACKJACK.takeover_view is None`, and a 21 seat under the takeover still plays a held chaos card when its bot would.
  - `test_rooms_api.py:31`: the poker catalog lists `poker.three_cards`, not `poker.double_blinds`.
  - Two existing cases in `test_poker_rooms.py` change: `test_poker_configs_validate_their_own_fields_and_cards` (the dump has no chosen poker cards, and the poker `chosen` case becomes a 422) and `test_a_poker_room_with_bots_plays_to_the_end` (`events_mode="random"` instead of `"draft"`).
  - A "pinned seed" in these tests means `monkeypatch.setattr("app.services.matches.secrets.token_bytes", ...)`, as `test_auth.py:240` does for tokens; the server has no seed hook.
- [ ] **Step 6: Implement the platform side.**
  - `PokerRoomConfig.events_mode: Literal["off", "random"] = "random"`. The inherited `chosen_events` stays, always empty, as in `ChessRoomConfig`.
  - `parse_room_config` maps a stored poker `chosen` or `draft` to `random` and drops `chosen_events`, before validation.
  - `_poker_config` passes neither `chosen_events` nor hands.
  - Add the codec, `poker_takeover_view` on `POKER` and the `_bot_move` change.
- [ ] **Step 7: Update the adversarial tests** (`qa-tester`, `test_poker_hidden_info.py`):
  - replace the `DOUBLE_BLINDS`, `state.spy`, `state.wild_index` and `draft_awards` uses;
  - add `test_no_view_shows_another_seats_chaos_cards_third_card_or_spied_card`: over many seeded hands with plays, no seat's view holds another seat's `chaos_hand` entry, third card or spied card, and `wild` is the same in every view.
- [ ] **Step 8: Write the failing frontend tests and implement** (`frontend`)
  - `RoomConfigForm: poker offers events off or on only`.
  - `ChaosHand`:
    - `a spy with two opponents asks whom to spy and sends the target`;
    - `a wild on the flop asks which board card and sends it`;
    - `a card with no needs plays at once`;
    - `there is no discard in poker`.
  - Implement the choice as a list of buttons under the card (opponent names, or board cards), with the existing `BevelButton`. Run `npm run gen:api` and commit `schema.d.ts`.
- [ ] **Step 9: Gate**: the whole CI gate, plus the poker E2E (the flow and the form change).
- [ ] **Step 10: Commits**, one per owner, for example:
  - `feat(poker): personal chaos cards dealt to each hand, played on the turn, acting at once`;
  - `feat(poker): rooms play chaos on or off, old rooms read leniently, the takeover keeps the absent person's cards`;
  - `test(poker): no view shows another seat's chaos, third card or spied card`;
  - `feat(poker): the table asks whom to spy and which card is the wild`.

### Task 2: The Coringa before the flop

Branch `feat/poker-preflop-wild`. Owners, in commit order: `engine-coder`, `platform-coder`, `frontend`.

**Files:**
- `engine-coder`:
  - `backend/app/engine/poker/rules.py`: `playable_indices` (the preflop Coringa), `_play_card`, `_end_street`, `_choose_wild`, `_timeout_action`, `legal_actions`, `pending_seats`, `decision_key`, `view`;
  - `backend/app/engine/poker/state.py`: `Phase.CHOOSING`; `ActionKind` gains `choose_wild`;
  - `backend/app/engine/bots/poker.py`: answer `choose_wild`;
  - Tests: Create `backend/tests/unit/engine/test_poker_wild.py`; modify `test_poker_bot.py` and `test_every_room_setting.py`.
- `platform-coder`: `backend/app/services/games.py` (codec `"choose_wild": ("card",)`); `backend/tests/integration/test_poker_rooms.py`.
- `frontend`:
  - Create `frontend/src/games/poker/WildChoice.tsx` and `WildChoice.test.tsx`;
  - modify `ActionBar.tsx`, `PokerTable.tsx`, `DeskTable.tsx`, `protocol.ts` and the i18n files (`choice.*`).

**Interfaces:**
- Consumes: Task 1's `Player.wild`, `card_needs`, `choices.best_wild`.
- Produces:
  - `Action("choose_wild", seat, card=c)`;
  - `phase == "choosing"`;
  - the chooser, derived and not stored: the first seat from the button's left that is in the hand with `wild_pending`;
  - in CHOOSING, `to_act` is `None` (nobody bets), so the current table shows no betting countdown;
  - `seats[i].choosing`, true only for the chooser;
  - `you.wild_choices: list[str] | null`, the 3 flop cards, only for the chooser.

- [ ] **Step 1: Write the failing engine tests**
  - `test_a_preflop_wild_waits_for_the_flop_and_holds_the_hand`, which checks that:
    - preflop, `play_card` with no `card` sets `wild_pending` (the field arrives in this task);
    - when the flop is dealt, `phase == "choosing"`, `to_act is None`, `pending_seats == (s,)`, and `you.wild_choices` is the flop for `s` only;
    - betting actions raise `NOT_YOUR_TURN`;
    - `choose_wild` with a flop card sets `wild` and returns to BETTING with the seat that should act.
  - `test_two_pending_wilds_choose_one_at_a_time_from_the_button`, which checks that:
    - only the first chooser has `choosing` and is in `pending_seats`;
    - the second's `choose_wild` before its turn raises `NOT_YOUR_TURN`;
    - its `decision_key` changes when its turn comes.
  - `test_a_choose_wild_outside_the_flop_is_illegal`: a card that is not a flop card raises `ILLEGAL_ACTION`.
  - `test_the_wild_choice_times_out_to_the_best_card`: `timeout` in CHOOSING plays `choose_wild` with `best_wild(hole, board, flop)`.
  - `test_a_folded_owner_loses_the_pending_wild_and_the_flop_plays_on` (Review Focus 3).
  - `test_a_preflop_wild_is_chosen_before_an_all_in_board_runs_out` (Review Focus 4): with everyone all in preflop, the flop is dealt and `phase == "choosing"`. After the choice, the board runs to the river and the showdown pays with the chosen wild.
  - `test_two_seats_may_choose_the_same_board_card`.
  - Bot `test_a_bot_answers_its_wild_choice`: a view in `choosing` with my `wild_choices` returns `choose_wild` with `best_wild(...)`.
  - Harness: the person answers `choose_wild` with a random flop card, while the bot and the takeover answer through `decide`.
- [ ] **Step 2: Run them and see them fail**: `uv run pytest tests/unit/engine/test_poker_wild.py -q`.
- [ ] **Step 3: Implement.**
  - When the flop is dealt and an in-hand player has `wild_pending`, `_end_street` sets CHOOSING with `to_act=None`.
  - `_choose_wild` checks the chooser and the card, sets `wild` and clears `wild_pending`. When nobody is left to choose, it resumes as `_end_street` would have (the run-out is computed again): `_advance` from the button, or the run-out to the showdown.
  - A fold clears its seat's `wild_pending`.
- [ ] **Step 4: Write the failing platform tests and implement**
  - `test_the_codec_round_trips_choose_wild`.
  - `test_a_room_of_bots_and_an_absent_person_with_preflop_wilds_plays_to_the_end` (Review Focus 2; a match needs a person, so one person sits and is taken over): a pinned seed whose log has a bot's preflop `play_card` of a Coringa and its `choose_wild`, with `verify_match` ok.
  - `test_a_persons_pending_wild_times_out_to_the_best_card`: the turn timer fires on the chooser, and the stored `choose_wild` card equals `best_wild`.
  - `test_the_takeover_chooses_a_pending_wild`: a person who played a Coringa preflop and was taken over has it chosen at the flop, and the hand goes on.
- [ ] **Step 5: Write the failing frontend tests and implement**
  - `WildChoice`:
    - `shows the flop cards and sends choose_wild`;
    - `is hidden when wild_choices is null`;
    - `another seat choosing shows who is choosing`.
  - `ActionBar: nothing to bet in choosing`.
  - The panel is a chaos-ink box with a 1 px mint border, the flop cards as buttons, and the title "Escolha a carta que vira o seu curinga".
- [ ] **Step 6: Gate**: the CI gate plus the poker E2E.
- [ ] **Step 7: Commits**: `feat(poker): the Coringa played before the flop is chosen when the flop comes`, and one commit per other owner.

### Task 3: Bots play their cards as the spec says (§6.3)

Branch `feat/poker-bots-personal-chaos`. Owner: `engine-coder`.

**Files:** Modify `backend/app/engine/bots/poker.py`, `poker_equity.py` and `poker_ranges.py`. Test: `backend/tests/unit/engine/test_poker_bot.py`.

**Interfaces:**
- Consumes: Task 1's `events.active[].at`, `seats[i].cards`, `seats[i].wild`, `you.needs`; Task 2's `wild_choices`.
- Produces: the same `decide(view, style, rng)` payloads.
- `Opponent` gains `cards: int` and `wild: str | None`.

- [ ] **Step 1: Write the failing tests**
  - `test_a_bot_plays_spy_or_three_cards_preflop_or_on_the_flop_only`: never on the turn or the river.
  - `test_a_bot_plays_wild_or_inverted_only_below_60_percent_of_the_biggest_stack`.
  - `test_a_bot_plays_about_four_times_in_ten_when_it_may`: over 2,000 seeded rngs the rate is within 0.37 to 0.43.
  - `test_a_bot_plays_at_most_one_card_per_turn`: with an `events.active` entry owned by it with `at == len(history)`, it plays no second card.
  - `test_equity_deals_three_cards_to_an_opponent_with_three_cards`: an opponent with `cards == 3` gets 3 cards in the simulation and is evaluated with its own `wild`.
  - `test_preflop_strength_reads_the_best_two_of_three`: `percentile` of 3 hole cards equals the best percentile among its 2-card subsets.
  - Keep the strength tests green: each personality still beats the naive bot (`-m slow`).
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Implement** the §6.3 rules exactly.
- [ ] **Step 4: Gate**: the CI gate.
- [ ] **Step 5: Commit**: `feat(bots): poker bots play their own chaos cards as the table does`.

### Task 4: The current table tells personal chaos, and the old keys leave

Branch `feat/poker-table-personal-chaos`. Owners, in commit order: `engine-coder` (the fixtures script), `frontend`, `qa-tester` (E2E and the adversarial keys), `engine-coder` (the old keys leave).

**Files:**
- `engine-coder`:
  - Create `backend/scripts/poker_view_fixtures.py`, following `scripts/chess_view_fixtures.py`. It plays real scenarios with pinned states and writes `frontend/src/games/poker/fixtures/views.json`, with a `--check` mode. The scenarios are: a multiway Espiã; a heads-up Espiã; a Coringa on the flop; a preflop Coringa in CHOOSING for me and for a bot; Três cartas; the inverted hand; a showdown with two wilds; the chaos hands at hands 3 and 7.
  - Create its test `backend/tests/unit/engine/test_poker_view_fixtures.py`: the file equals what the engine produces now.
- `frontend`:
  - `Board.tsx`: a board card that is somebody's wild gets the mint ring and its owner's name; mine reads "seu curinga";
  - `SeatPlaque.tsx`: `cards` backs (3 with Três cartas), `chaos_hand_size` backs, the "escolhendo" status;
  - `tableData.ts`: spy notes from `spies` and `you.spied`; the wilds from `seats[].wild` and `shown[].wild`;
  - `PokerTable.tsx`, `DeskTable.tsx`: the cartouche with owners. The poker call sites pass `pending={[]}`, so the 21's `ChaosCartouche` stays untouched. The draft stake and the doubled-blinds colour go;
  - `rewards/pokerDetect.ts`, `PokerRewardLayer.tsx`: a new `events.active` entry plays the chaos sound once; the wilds come from `shown[].wild`;
  - `protocol.ts`, `fixtures.ts`.
  - Tests: Create `Board.test.tsx`; modify `SeatPlaque.test.tsx`, `PokerTable.test.tsx` and `pokerDetect.test.ts`, run on `fixtures/views.json`.
- `qa-tester`: `frontend/e2e/poker.spec.ts`, and `backend/tests/adversarial/test_poker_hidden_info.py` (its checks at lines 57-62 read the old `wild_index` and `spy` keys: move them to `seats[].wild` and `spies` before the keys leave).
- `engine-coder`: `rules.py` removes decision 6's keys, with the test `test_the_view_has_no_legacy_keys`; the fixtures are regenerated.

- [ ] **Step 1: Write the fixture script and its test, and run it** (`engine-coder`).
- [ ] **Step 2: Write the failing frontend tests on the fixtures**
  - `Board: marks each seat's wild with its owner and mine as "seu curinga"`.
  - `SeatPlaque: shows three backs for cards 3 and the chaos card count`.
  - `PokerTable: a multiway spy note names the spy and the target; my spied card shows face up`.
  - `pokerDetect: a new active card plays the chaos sound once`.
  - `PokerTable and DeskTable: no draft stake, no doubled blinds, no pending pill`.
- [ ] **Step 3: Implement**, in the Salle Privée components (`DESIGN.md` §4).
- [ ] **Step 4: The E2E** (`qa-tester`): `a poker match with chaos on deals cards and plays them`, on desktop and phone, in a three-seat room against two bots (so the Espiã asks for a target while both are in the hand) with 2000 chips and a 30-hand limit.
  - The person folds to any raise, so they reach hand 3 and hold a card.
  - They play every card they are dealt at its first chance, through the UI: an Espiã picks the first offered opponent, a Coringa the first board card, and the wild chooser the first flop card.
  - The test asserts:
    - no error toast;
    - the cartouche names the card and "você";
    - the match reaches the podium.

  The fixtures cover each card's path deterministically. The E2E covers the live flow, whichever cards come.
- [ ] **Step 5: Remove the old keys** (`engine-coder`): the test first, then the code, then `uv run python -m scripts.poker_view_fixtures` again.
- [ ] **Step 6: Gate**: the CI gate plus the poker E2E on desktop and phone.
- [ ] **Step 7: Commits**, one per owner, for example:
  - `test(poker): the table's tests run on real server views`;
  - `feat(poker): the table shows each seat's wild, chaos counts and spies`;
  - `test(e2e): a poker match deals and plays personal chaos`;
  - `refactor(poker): the view drops the scheduler and draft keys`.
