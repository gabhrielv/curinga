# Chaos Cards, Wave 1: the Engine and the Bots (Tasks 1–15)

> **For agentic workers:** REQUIRED SUB-SKILL: inline execution (superpowers:executing-plans). The owner's rule is no subagents: one session implements every task, reviews its own diff before each push, and one review covers the whole range at the end. Steps use checkbox (`- [ ]`) syntax for tracking. Use TDD, verification before completion and systematic debugging.

**Goal:** Every card of the first wave plays in the engine, with its upgrade, and the bots and the chess AI handle it:
- 16 new cards: 6 for the 21, 6 for poker, 4 for chess;
- the 3 chess cards that wait in the engine;
- the upgraded (+) version of all 30.

**Architecture:**
- The new cards stay **out of `CATALOG`** in this plan, the way `LATER_CHESS_CARDS` already does. They live in a second catalog, `WAVE1_CATALOG`, that the tests (and later the dev pages) use. Rooms keep playing today's 11 cards, so nothing reaches a table that cannot draw it yet, and `RULES_VERSION` stays 7.
- Each game's table plan (after its mockups) moves its cards into `CATALOG` and bumps `RULES_VERSION` to 8. That "flip" is out of this plan.
- An upgraded card is the base id with a `+` (`"chess.lava+"`) in a hand. Only the run (F4) will put one there. A drawn card is never upgraded.

**Tech Stack:** Python 3.12, pytest + hypothesis, mypy strict, ruff, import-linter; the frontend's i18n JSON in Task 15.

**Spec:** `docs/superpowers/specs/2026-11-24-chaos-cards-wave-1-design.md` (§2–§8). Base rules: spec principal §5 and §7.1, spec F2 §4 (poker), spec F3 §4 (chess).

## Global Constraints

- Engine purity (CLAUDE.md rule 4): only the stdlib and the engine itself; randomness only from the state's `Rng` streams.
- **With `CATALOG`, every seed and every action log replays exactly as before** (`RULES_VERSION` stays 7). Every task runs `tests/property/test_hash_seed_determinism.py` and the view-fixture tests unchanged.
- Rarities, durations and effects are the spec's tables, verbatim:
  - 21 (§4.2): Rodada de gala C/1, Bandeira branca C/3, Divisão livre C/2, Carta virada R/1, Regra dos cinco R/2, Curinga L/1;
  - poker (§5.2): Troca C, Queima C, Mordaça C, Raio-X R, Rede R, Degrau L;
  - chess (§6.2): Muralha C/3, Escudo C/2, Coroação R/3, Pressa L/1.
- Card ids: `blackjack.gala_round`, `blackjack.white_flag`, `blackjack.free_split`, `blackjack.face_up`, `blackjack.five_card_rule`, `blackjack.joker`; `poker.swap`, `poker.burn`, `poker.gag`, `poker.xray`, `poker.safety_net`, `poker.step_up`; `chess.wall`, `chess.shield`, `chess.coronation`, `chess.haste`.
- Chips are conserved in poker in every hand, with any cards (spec §5.2).
- The chess golden rule (F3 §4.3): after any action, the side not to move is never in check, and the chaos never leaves the side to move without a legal move.
- Hidden information leaves the server only through `view()` (CLAUDE.md rule 5).
- Commits: Conventional Commits, one PR per task, no AI trace (CLAUDE.md rule 1). Before every push, run the full backend checks from CLAUDE.md (`uv run pytest`, `mypy --strict`, `ruff check`, `ruff format --check`, `lint-imports`).

## Review Focus

1. **Old logs still read.** A stored 21 `play_card` without `choice`, or a poker one without `card2`, decodes to the same action as before. Pinned in Tasks 2 and 7.
2. **A room can never ask for an upgraded card.** `RoomConfig.chosen_events` with `"blackjack.moving_target+"` is refused even though the catalog knows the id. Pinned in Task 1.
3. **Private sights stay private.** No other seat's view ever holds:
   - the hole card shown by a Carta virada played from a hand;
   - a Raio-X sight;
   - the two cards of a Três cartas+ pick.

   Pinned in Tasks 5, 7 and 8 (adversarial suites).
4. **A bot never freezes the table on a new decision.** With `surrender` or `pick_card` legal, the bot always returns a legal payload. Pinned in Tasks 6 and 10.
5. **Pressa never skips into an illegal position.** The second move never gives check, a first move that gives check ends the haste, and the boundary comes once per full move. Pinned in Task 13 and the property in Task 14.

---

### Task 1: Upgrades in the event system, and the wave catalog

**Files:**
- Modify: `backend/app/engine/events/catalog.py`, `backend/app/engine/events/scheduler.py`, `backend/app/engine/events/play.py`, `backend/app/engine/catalog.py`, `backend/app/services/room_config.py`
- Test: `backend/tests/unit/engine/test_upgrades.py`, `backend/tests/unit/services/test_room_config.py` (add to it, or create it if it is missing)

**Interfaces:**
- Produces, in `events/catalog.py`:
  - `UPGRADE_MARK = "+"`;
  - `base_id(card_id: str) -> str`, `is_upgraded(card_id: str) -> bool` and `upgraded(card_id: str) -> str`;
  - `@dataclass(frozen=True, slots=True) class Upgrade`, every field defaulting to "same as the base":
    - `duration: int | None = None`;
    - `resolve: Resolver | None = None`;
    - `resolve_on: StateResolver | None = None`;
    - `choices: tuple[int, ...] = ()`;
    - `choose: Callable[[int], Mapping[str, Any]] | None = None`;
  - `ChaosCardDef.upgrade: Upgrade | None = None`;
  - `ActiveEvent.upgraded: bool = False`.
- Produces `Catalog(cards, *, require_upgrades: bool = False)`:
  - `has("x+")` is true only when `x` exists and has an upgrade;
  - `get("x+")` returns `x`'s def;
  - with `require_upgrades`, a card without one raises `CatalogError("<id>: every card needs an upgrade")`.
- Produces `announce_played(state, card, owner, rng, secret_rng=None, game_state=None, *, upgraded: bool = False, choice: int = 0)`. An upgraded play takes the upgrade's duration and resolvers. With `choices`, the params are `choose(choice)` instead of `resolve`. The `event_announced` fact and the event carry `upgraded`.
- Produces `play_from_hand(..., choice: int = 0)`, which passes `upgraded=is_upgraded(card_id)`. A `choice` outside `upgrade.choices` raises `EngineError("ILLEGAL_ACTION")`, and so does any `choice != 0` on a card that takes none.
- Produces `card_choices(catalog: Catalog, card_id: str) -> tuple[int, ...]`, the choices a hand card asks for when played (`()` for most).
- Produces, in `app/engine/catalog.py`: `WAVE1_CATALOG`, built from today's cards plus the wave tuples the game tasks add (`WAVE1_BLACKJACK_CARDS`, `WAVE1_POKER_CARDS`, `wave1_chess_cards()`). Each tuple starts empty in this task.

- [ ] **Step 1: Write the failing tests** in `test_upgrades.py`:
  - `test_upgraded_ids_round_trip`: `base_id("chess.lava+") == "chess.lava"`, `is_upgraded("chess.lava+")`, `not is_upgraded("chess.lava")`, `upgraded("chess.lava") == "chess.lava+"`.
  - `test_the_catalog_knows_an_upgraded_card_only_when_it_has_an_upgrade`: a test card with `Upgrade(duration=2)` gives `has(id + "+")` and `get(id + "+") is` the def; a card without one gives `not has(id + "+")`.
  - `test_require_upgrades_rejects_a_card_without_one`.
  - `test_a_played_upgraded_card_takes_the_upgrade`:
    - `announce_played(..., upgraded=True)` gives an event with `remaining == 2` and `upgraded is True`, its params from the upgrade's `resolve`;
    - the fact's data has `"upgraded": True`.
  - `test_a_choice_sets_the_params`: an upgrade with `choices=(19, 25)` and `choose=lambda c: {"target": c}`, played with `choice=25`, gives `params == {"target": 25}`. `choice=20` raises `ILLEGAL_ACTION`, and `choice=19` on the base card raises `ILLEGAL_ACTION`.
  - `test_a_drawn_card_is_never_upgraded`: over 200 boundaries with a pool of upgradeable cards, every activated event has `upgraded is False`.
- [ ] **Step 2: Write the failing room test** `test_chosen_events_refuse_an_upgraded_card`: `BlackjackRoomConfig(events_mode="chosen", chosen_events=("blackjack.moving_target+",))` raises `ValidationError`. It runs once Task 2 gives the Limite móvel its upgrade; mark it `xfail(strict=True)` until then, and Task 2 removes the mark.
- [ ] **Step 3: Run** `cd backend && uv run pytest tests/unit/engine/test_upgrades.py -v`. Expected: FAIL (`ImportError: cannot import name 'Upgrade'`).
- [ ] **Step 4: Implement** the interfaces above.
  - `_announce` takes `upgraded` and `choice`.
  - `playable_indices` checks `catalog.has(card_id)` and works on `catalog.get(card_id)`.
  - In `room_config._check_events`, refuse any id where `is_upgraded(card_id)`.
- [ ] **Step 5: Run** the new tests, then `uv run pytest tests/unit/engine tests/property/test_hash_seed_determinism.py -q`. Expected: PASS, with the determinism hashes unchanged.
- [ ] **Step 6: Commit** `feat(events): upgraded chaos cards, played from a hand, and the wave 1 catalog`.

### Task 2: 21, the four cards' upgrades and a choice on play

**Files:**
- Modify: `backend/app/engine/blackjack/events.py`, `backend/app/engine/blackjack/state.py`, `backend/app/engine/blackjack/rules.py`, `backend/app/services/games.py` (21 codec)
- Test: `backend/tests/unit/engine/test_blackjack_upgrades.py`, `backend/tests/integration/test_tampered_logs.py` (one case)

**Interfaces:**
- Consumes: Task 1 (`Upgrade`, `play_from_hand(choice=)`, `card_choices`).
- Produces:
  - `Action.choice: int = 0` (21); the codec stores `play_card` as `("index", "choice")`, and `_FIELD_TYPES["choice"] = int`.
  - `view()["you"]["card_choices"]`: one list per hand card (`[]` or the values), from `card_choices`.
  - `Seat.curse_bonus: int = 0`: the extra the Carta amaldiçoada+ owes its owner this round.
  - `SeatOutcome.bonus: int = 0`, rendered as `last_round.seats[i].bonus`.
- The upgrades (spec §4.1):
  - Limite móvel+: `Upgrade(choices=(19, 25), choose=lambda c: {"target": c})`.
  - Dealer bêbado+: `Upgrade(choices=(18, 15), choose=...)`. It gives `{"variant": "hit_to_18", "threshold": 18}` or `{"variant": "stand_on_15", "threshold": 15}`.
  - Carta amaldiçoada+: `Upgrade()`. When the dealer is dealt the cursed card under an upgraded event with an owner, that owner's seat gets `curse_bonus = seat.bet` (the round's initial bet). Settlement adds it to the delta and puts it in `SeatOutcome.bonus`.
  - Seguro de estouro+: `Upgrade()`. `_grant_insurance` adds 2 uses for an upgraded event.

- [ ] **Step 1: Write the failing tests:**
  - `test_moving_target_plus_plays_the_chosen_target`: a hand `("blackjack.moving_target+",)`, `play_card index=0 choice=25`. The next round's `view["target"] == 25`.
  - `test_moving_target_plus_needs_a_choice`: `choice=0` raises `ILLEGAL_ACTION`.
  - `test_the_base_card_takes_no_choice`: `choice=19` on `blackjack.moving_target` raises `ILLEGAL_ACTION`.
  - `test_drunk_dealer_plus_plays_the_chosen_variant`: `choice=15` gives `view["dealer_threshold"] == 15`.
  - `test_cursed_card_plus_pays_its_owner_when_the_dealer_draws_it`: rig the shoe so the cursed index is the dealer's hole card; the owner's `last_round.seats[owner].bonus == bet` and the delta includes it. A seat that did not play it gets 0.
  - `test_bust_insurance_plus_gives_two_uses`: `seats[owner].insurance_uses == 2` after activation.
  - `test_card_choices_in_the_view`: a hand `("blackjack.moving_target+", "blackjack.cursed_card")` gives `card_choices == [[19, 25], []]`.
  - In `test_tampered_logs.py`: `test_an_old_21_play_card_without_choice_decodes`. `{"kind": "play_card", "seat": 0, "index": 1}` gives `Action("play_card", 0, index=1, choice=0)`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `parse_action` reads `choice` (an int, never a bool) and `_play_card` passes it to `play_from_hand`.
  - Remove Task 1's `xfail` mark.
- [ ] **Step 4: Run** the new tests, `test_blackjack_rules.py`, `test_blackjack_view_fixtures.py` and the determinism test. Expected: PASS, with the fixtures unchanged.
- [ ] **Step 5: Commit** `feat(blackjack): the upgraded 21 cards, with the target or the variant chosen on play`.

### Task 3: 21, Rodada de gala and Regra dos cinco

**Files:**
- Modify: `backend/app/engine/blackjack/events.py` (add to `WAVE1_BLACKJACK_CARDS`), `backend/app/engine/blackjack/rules.py`
- Test: `backend/tests/unit/engine/test_blackjack_wave1.py`

**Interfaces:**
- Produces two rule points.
  - `blackjack.win_multiplier`, read as `transform(..., 1)`. A win pays `bet × m` and a natural pays `(bet × 3) // 2 × m`.
  - `blackjack.five_card_pays`, read as `transform(..., 0)`. 0 is off. Otherwise, a hand that gets its 5th card at or under the target stands at once, and at settlement it wins `bet × pays × win_multiplier` with outcome `"five_card"`.
- Rodada de gala: `GALA_ROUND = "blackjack.gala_round"`, common, duration 1, symmetric. The hook gives 2. `Upgrade(duration=2)`.
- Regra dos cinco: `FIVE_CARD_RULE = "blackjack.five_card_rule"`, rare, duration 2, symmetric. The hook gives 1, or 2 when `event.upgraded`. `Upgrade()`.

- [ ] **Step 1: Write the failing tests** (states from `BlackjackRules(WAVE1_CATALOG)`, the shoe rigged with `dataclasses.replace`):
  - `test_gala_doubles_a_win_and_a_natural`: under the active event, a 20 vs a dealer 18 with bet 100 gives delta +200; a natural with bet 100 gives +300.
  - `test_gala_leaves_a_loss_as_it_is`: a 17 vs a dealer 20 with bet 100 gives −100.
  - `test_five_cards_under_the_target_stand_and_win`: 2-3-4-2-5 (16) against a dealer 20 gives outcome `"five_card"` and +bet. The hand is `stood` right after the 5th card.
  - `test_five_card_rule_plus_pays_two_to_one`.
  - `test_five_cards_that_bust_still_lose`.
  - `test_gala_and_five_cards_multiply`: both active gives `bet × 1 × 2`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `_settle_hand` gets the multiplier and five-card pays from the context.
  - `_after_card` stands a 5-card hand under the rule.
  - `_outcome` returns `"five_card"`.
- [ ] **Step 4: Run** the new tests and the 21 suite with the determinism test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(blackjack): Rodada de gala and Regra dos cinco`.

### Task 4: 21, Bandeira branca and Divisão livre

**Files:**
- Modify: `backend/app/engine/blackjack/events.py`, `backend/app/engine/blackjack/state.py`, `backend/app/engine/blackjack/rules.py`
- Test: `backend/tests/unit/engine/test_blackjack_wave1.py`

**Interfaces:**
- Produces the rule point `blackjack.player_abilities`, read as `transform(..., frozenset())`, holding any of `"surrender"`, `"surrender_late"`, `"free_split"` and `"split_aces_play"`.
- Produces the action kind `"surrender"` in `_CLIENT_KINDS` and `ActionKind`.
  - It is legal on the seat's only hand (never after a split), with two cards, while it has not drawn, under `"surrender"`.
  - Under `"surrender_late"`, it is legal at any point before the hand stands or busts.
  - The hand stands with `PlayerHand.surrendered = True`, and settlement takes `bet - bet // 2` (outcome `"surrender"`).
- Produces free split. Under `"free_split"`, `split` is legal on any two-card hand that has not drawn, while `len(me.hands) < 4` and the free chips cover the bet.
- `_split` splits **the current hand** (`state.turn[1]`) into two, in place, instead of replacing all hands.
- Split aces get one card, unless `"split_aces_play"` holds.
- Bandeira branca: `WHITE_FLAG = "blackjack.white_flag"`, common, duration 3, symmetric. It adds `"surrender"`, plus `"surrender_late"` when upgraded.
- Divisão livre: `FREE_SPLIT = "blackjack.free_split"`, common, duration 2, symmetric. It adds `"free_split"`, plus `"split_aces_play"` when upgraded.

- [ ] **Step 1: Write the failing tests:**
  - `test_surrender_needs_the_white_flag`: no `"surrender"` in `legal` without the event.
  - `test_surrender_returns_half_the_bet`: bet 100 gives delta −50; bet 15 gives −8.
  - `test_surrender_only_before_drawing_and_never_after_a_split`.
  - `test_white_flag_plus_surrenders_after_drawing`.
  - `test_free_split_splits_any_two_cards`: K-Q gives two hands of one card each, then one card dealt to each.
  - `test_free_split_resplits_up_to_four_hands`: a 4th split is not legal.
  - `test_split_aces_play_under_free_split_plus`: a split ace may `hit`.
  - `test_base_split_rule_unchanged`: without the event, K-Q cannot split and 8-8 splits once (today's tests stay green).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run** the new tests and the 21 suite with the determinism test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(blackjack): Bandeira branca and Divisão livre`.

### Task 5: 21, Carta virada and Curinga

**Files:**
- Modify: `backend/app/engine/blackjack/cards.py`, `backend/app/engine/blackjack/events.py`, `backend/app/engine/blackjack/rules.py`
- Test: `backend/tests/unit/engine/test_blackjack_wave1.py`, `backend/tests/adversarial/test_hidden_info.py`

**Interfaces:**
- Produces `JOKER = "**"` in `cards.py`.
  - `points(JOKER) == 0`.
  - `hand_total(cards, target)` gives each joker the value from 1 to 11 that makes the best total at or under the target (the smallest bust when none fits). `soft` is true while a joker counts more than 1 or an ace counts 11.
  - A joker never enters the shoe.
- Produces the rule point `blackjack.hole_visible`, read as `transform(..., frozenset())`, holding the seats that see the dealer's hole card; `ALL_SEATS = -1` means everyone. `view(state, seat)` shows the hole card in `dealer.cards` (`hidden == 0`) when `seat` or `ALL_SEATS` is in it.
- Carta virada: `FACE_UP = "blackjack.face_up"`, rare, duration 1, `OWNER_BENEFITS`. Drawn, everyone sees the hole card; from a hand, only the owner does. `Upgrade(duration=2)`.
- Curinga: `JOKER_CARD = "blackjack.joker"`, legendary, duration 1, `OWNER_BENEFITS`.
  - While it is active, `_deal` gives `JOKER` as the first card of each live seat (drawn), or of the owner only (from a hand), without drawing from the shoe.
  - It adds `Fact("joker_dealt", {"seat": s})`.
  - The dealer never gets one.
  - `Upgrade(duration=2)`.

- [ ] **Step 1: Write the failing tests:**
  - `test_joker_takes_the_best_value`:
    - `hand_total(["**", "9H"], 21) == (20, True)`;
    - `hand_total(["**", "KH"], 21) == (21, True)`;
    - `hand_total(["**", "KH", "5C"], 21) == (21, True)`;
    - `hand_total(["**", "KH", "QH"], 21) == (21, False)`;
    - `hand_total(["**", "KH"], 25) == (21, True)`.
  - `test_joker_and_ten_is_a_natural`: it pays 3:2.
  - `test_drawn_joker_goes_to_every_live_seat_not_the_dealer`.
  - `test_played_joker_goes_to_its_owner_only`.
  - `test_face_up_drawn_shows_the_hole_card_to_everyone`.
  - `test_face_up_played_shows_it_to_its_owner_only`: in `test_hidden_info.py`, the other seats' `dealer.cards` has one card and `hidden == 1`.
  - `test_face_up_plus_lasts_two_rounds`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above. For `hand_total` with a joker: count the other cards with aces as 1, then try each joker value from 1 to 11 together with the aces' 1 or 11; at most two jokers can share a hand after a free split.
- [ ] **Step 4: Run** the new tests and the 21 suite with the determinism test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(blackjack): Carta virada and the Curinga`.

### Task 6: The 21 bot with the wave cards

**Files:**
- Modify: `backend/app/engine/bots/blackjack_strategy.py`, `backend/app/engine/bots/blackjack.py`
- Test: `backend/tests/unit/engine/test_bot.py`, `backend/tests/property/test_blackjack_wave1_properties.py` (new)

**Interfaces:**
- Consumes: Tasks 2–5's view fields and rule points:
  - `target` and `dealer_threshold`;
  - `"surrender"` and a 3–4-card `"split"` in `legal`;
  - `dealer.cards` with the hole card;
  - `events.active` and `events.pending` (by `id`);
  - `JOKER`.
- Produces, in `blackjack_strategy.py`:
  - `dealer_outcomes_from(hard: int, aces: int, threshold: int, target: int) -> dict[int, float]`, the walk from any start. `dealer_outcomes(upcard, …)` becomes `dealer_outcomes_from(upcard, int(upcard == 1), …)`.
  - `stand_ev_vs(dist: Mapping[int, float], total: int, target: int) -> float`.
  - `five_card_hit_ev(hard: int, aces: int, cards: int, pays: int, upcard: int, threshold: int, target: int) -> float`.
  - `split_ev(card: int, upcard: int, threshold: int, target: int) -> float`: twice the mean, over the draws, of the best of stand and hit for the card plus one.
- Produces the bot's choices:
  - **surrender** when it is legal and the best of stand, hit and double is below −0.5;
  - **split**:
    - under free split, when `split_ev` beats the best of the rest;
    - otherwise, today's A and 8 rule;
  - **known hole card** (Carta virada): stand and hit EVs from `dealer_outcomes_from` of the two dealer cards;
  - **Regra dos cinco** active: `five_card_hit_ev` for a 4-card hand;
  - **joker in the hand**: decide from `hand["total"]` as a soft hand.
- Produces the bot's bets and plays (spec §4.2, "Bot" column):
  - Rodada de gala announced: bet twice the usual fraction (10%);
  - play Gala when behind (`chips < max`);
  - play Bandeira branca when leading;
  - never play Divisão livre;
  - play Carta virada in the last 3 rounds;
  - play Regra dos cinco when behind;
  - play the Curinga when behind or within 10% of the leader.

- [ ] **Step 1: Write the failing tests** in `test_bot.py:`
  - `test_bot_surrenders_a_hard_16_against_a_ten_under_the_white_flag`;
  - `test_bot_stands_on_a_known_dealer_bust_card`: hole card shown, dealer 16 (T+6), bot 13 against threshold 17 stands;
  - `test_bot_hits_four_cards_for_the_five_card_win`: 2-3-4-2 (11) hits;
  - `test_bot_splits_kq_when_free_split_pays`: assert against `split_ev`;
  - `test_bot_bets_double_when_gala_is_announced`;
  - one test per play heuristic above (`test_bot_plays_gala_when_behind`, `test_bot_keeps_free_split`, and so on);
  - `test_bot_always_answers_a_legal_payload_with_surrender_or_split_legal`.
- [ ] **Step 2: Write the property** `test_every_wave1_21_match_plays_to_the_end`, with hypothesis over seeds, 1–6 seats and `events_mode` `random` or `draft`:
  - the rules and the pool come from `WAVE1_CATALOG`;
  - every seat starts with a hand drawn from the 21 wave cards and their `+` ids (`initial_hands`);
  - bots play every seat until `outcome() is not None`;
  - no `EngineError`, chips never negative, at most 4 hands per seat.
- [ ] **Step 3: Run** them. Expected: FAIL.
- [ ] **Step 4: Implement** the interfaces above.
- [ ] **Step 5: Run** `uv run pytest tests/unit/engine/test_bot.py tests/property/test_blackjack_wave1_properties.py tests/property/test_blackjack_properties.py -q`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(bots): the 21 bot plays and answers the wave 1 cards`.

### Task 7: Poker, the four cards' upgrades

**Files:**
- Modify: `backend/app/engine/poker/events.py`, `backend/app/engine/poker/state.py`, `backend/app/engine/poker/rules.py`, `backend/app/engine/poker/hands.py`, `backend/app/services/games.py` (poker codec)
- Test: `backend/tests/unit/engine/test_poker_upgrades.py`, `backend/tests/adversarial/test_poker_hidden_info.py`, `backend/tests/integration/test_tampered_logs.py`

**Interfaces:**
- Consumes: Task 1 (`base_id`, `is_upgraded`).
- Produces the state and action fields:
  - `ChaosPlay.upgraded: bool = False`;
  - `Player.wild2: str | None = None`;
  - `Player.wild_pending: int = 0` (it was a bool; it now counts the cards still owed: 1, or 2 for a Coringa+);
  - `SpyMark.both: bool = False`;
  - `Player.pick: tuple[str, ...] = ()`: the two cards of a Três cartas+, secret, which the owner must choose between;
  - `PokerState.inverted_next: bool = False`;
  - `Action.card2: str = ""`, which the codec stores for `play_card` (`("index", "card", "card2", "target")`).
- Produces the action kind `"pick_card"` (`index` 0 or 1). While `me.pick` is set, it is the seat's only legal action. It is also the timeout action (index 0).
- Produces `best_five(cards, wild: str | None, wild2: str | None = None)`. With two wilds, try every code for `wild2` and keep the best key.
- The four upgrades (spec §5.1). Each card has `Upgrade()`, and the behaviour reads `play.upgraded`:
  - **Coringa+** chooses two different board cards (`card` and `card2`). Before the flop, `wild_pending = 2`, and `choose_wild` runs twice, `wild` first.
  - **Mão invertida+** sets `inverted_next`. The next hand starts inverted, and in it `_card_allowed` refuses both Mão invertida and Coringa.
  - **Espiã+** gives `SpyMark(both=True)`: the spy sees both hole cards.
  - **Três cartas+** gives `me.pick = deck[deck_pos : deck_pos + 2]` and `deck_pos += 2`. Then `pick_card` adds the chosen card to `hole`, and the other one is lost.
- The deal never hands out an upgraded card.
- `_deal_cards(catalog) -> tuple[tuple[str, ...], tuple[int, ...]]` replaces `_DEAL` and `_DEAL_WEIGHTS`. It lists `POKER_CARDS` first, in their order, then any other poker card of the catalog by id, so `CATALOG` deals exactly as today.

- [ ] **Step 1: Write the failing tests:**
  - `test_coringa_plus_takes_two_board_cards` (evaluation with both wilds: five of a kind);
  - `test_coringa_plus_before_the_flop_chooses_twice`;
  - `test_inverted_plus_turns_the_next_hand_too`;
  - `test_no_coringa_in_a_carried_inverted_hand`;
  - `test_spy_plus_sees_both_cards` (adversarial: the target's other card never reaches a third seat);
  - `test_three_cards_plus_shows_two_and_keeps_the_pick`;
  - `test_the_pick_is_the_only_legal_action_and_times_out_to_the_first`;
  - `test_the_deal_order_is_unchanged_with_the_catalog`: 50 seeds, `CATALOG`, the dealt cards are equal to a recorded list.
  - In `test_tampered_logs.py`: `test_an_old_poker_play_card_without_card2_decodes`.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above. Render `wild2`, `SpyMark.both` and `pick` in `_render_you` and `_render_seat`. `pick` goes only in `you`. `wild_pending` stays a bool in the view (`> 0`).
- [ ] **Step 4: Run** the new tests, `test_poker_rules.py`, `test_poker_view_fixtures.py`, `test_poker_wild.py` and the determinism test. Expected: PASS, with the fixtures unchanged.
- [ ] **Step 5: Commit** `feat(poker): the upgraded poker cards`.

### Task 8: Poker, Troca, Queima and Raio-X

**Files:**
- Modify: `backend/app/engine/poker/events.py` (`WAVE1_POKER_CARDS`), `backend/app/engine/poker/state.py`, `backend/app/engine/poker/rules.py`
- Test: `backend/tests/unit/engine/test_poker_wave1.py`, `backend/tests/adversarial/test_poker_hidden_info.py`

**Interfaces:**
- Produces three cards, each with `trigger=Trigger("never")` and duration 1, like today's poker cards:
  - `SWAP = "poker.swap"`, common;
  - `BURN = "poker.burn"`, common;
  - `XRAY = "poker.xray"`, rare.
- Produces **Troca**. `card_needs` asks for `{"hole": list(me.hole)}`, and `action.card` names the hole card. That card becomes `deck[deck_pos]` and `deck_pos += 1`. Troca+ replaces every hole card and asks nothing. Public: `card_played` with `"count"`.
- Produces **Queima**: `deck_pos += 1` (`+2` upgraded), and the burned cards are never shown.
- Produces **Raio-X**:
  - `Player.xray: tuple[tuple[int, str], ...] = ()`, secret: the deck index and the code of each card seen (1, or 2 upgraded), from `deck_pos`;
  - `you.xray` renders `[{"card": code, "coming": index >= state.deck_pos}]`;
  - it is cleared at the next hand.
- `_card_allowed` admits the three, still one of each type per seat and hand.

- [ ] **Step 1: Write the failing tests:**
  - `test_swap_replaces_the_named_hole_card_with_the_next_of_the_deck`;
  - `test_swap_refuses_a_card_not_in_the_hole`;
  - `test_swap_plus_replaces_both`;
  - `test_burn_skips_the_next_board_card`: rigged deck; the flop/turn card is the one after;
  - `test_burn_plus_skips_two`;
  - `test_xray_shows_the_next_card_to_its_owner_only` (adversarial);
  - `test_xray_then_burn_marks_the_seen_card_gone`: `coming` is false after a Queima;
  - `test_chips_are_conserved_with_the_three` (one rigged hand of each).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run** the new tests and the poker suite with the determinism test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(poker): Troca, Queima and Raio-X`.

### Task 9: Poker, Mordaça, Rede and Degrau

**Files:**
- Modify: `backend/app/engine/poker/events.py`, `backend/app/engine/poker/state.py`, `backend/app/engine/poker/rules.py`, `backend/app/engine/poker/hands.py`
- Test: `backend/tests/unit/engine/test_poker_wave1.py`

**Interfaces:**
- Produces three cards:
  - `GAG = "poker.gag"`, common;
  - `SAFETY_NET = "poker.safety_net"`, rare;
  - `STEP_UP = "poker.step_up"`, legendary.
- Produces **Mordaça**: `PokerState.gag: Literal["", "street", "hand"] = ""` and `gag_street`.
  - While it holds, `_can_raise` is false for everyone, the owner included.
  - `all_in` stays legal only when it does not go above the current bet (a short call).
  - Upgraded, it holds for the whole hand.
- Produces **Rede**: `PokerState.nets: tuple[tuple[SeatId, int], ...]`, holding (seat, quarters): 2, or 3 upgraded.
  - At the showdown: evaluate and pay the pots as today.
  - Then, for each net seat that won 0 chips, `refund = invested × quarters // 4`. Rebuild the side pots with that seat's `invested` lowered by its refund, pay the pots again with the same evaluation, and give the seat its refund.
  - A fold never refunds, and chips are conserved.
- Produces **Degrau**:
  - `PokerState.steps: tuple[tuple[SeatId, bool], ...]`, holding (seat, upgraded);
  - `stepped_key(key: Key, upgraded: bool) -> Key` in `hands.py`.
  - Every showdown key gets a rank flag after the category: `(category, flag, *tiebreak)`, with flag 1 for a real hand. A stepped hand gets `(min(category + 1, FIVE_OF_A_KIND), 0 or 2, *tiebreak)`, so a real hand of that category beats it, unless the card was upgraded.
  - `ShownHand.stepped: bool = False`. The shown category stays the real one.
  - The flag is added to every key only in `_showdown`, so `hand_key` and the bots' equity keep today's keys.

- [ ] **Step 1: Write the failing tests:**
  - `test_gag_stops_every_raise_this_street`;
  - `test_gag_plus_holds_the_whole_hand`;
  - `test_gag_still_allows_a_short_all_in_call`;
  - `test_safety_net_returns_half_on_a_lost_showdown`: invested 400, lost; +200, and the winner's pot is smaller by 200;
  - `test_safety_net_plus_returns_three_quarters`;
  - `test_safety_net_does_nothing_on_a_win_a_split_or_a_fold`;
  - `test_step_up_pair_beats_a_real_pair_and_loses_to_real_two_pair`;
  - `test_step_up_plus_beats_real_two_pair`;
  - `test_step_up_under_the_inverted_hand_makes_it_worse`;
  - `test_chips_are_conserved_with_the_three`, including Rede with side pots and three seats.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run** the new tests and the poker suite with the determinism test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(poker): Mordaça, Rede and Degrau`.

### Task 10: The poker bot with the wave cards

**Files:**
- Modify: `backend/app/engine/bots/poker.py`, `backend/app/engine/bots/poker_equity.py`
- Test: `backend/tests/unit/engine/test_poker_bot.py`, `backend/tests/property/test_poker_wave1_properties.py` (new)

**Interfaces:**
- Consumes: Tasks 7–9's view fields:
  - `you.xray`, `you.pick` and `you.needs` (`hole`);
  - `"pick_card"` in `legal`;
  - the seats' `wild2`;
  - the active plays (`events.active`, by `id`).
- Produces `equity(...)`, which takes `known_next: Sequence[str] = ()`, the coming cards a Raio-X showed. The simulation deals them first.
- Produces the bot's plays (spec §5.2, "Bot" column), each under today's 40% chance per turn and one card per turn:
  - **Troca:** the weakest hole card, when the pre-flop strength is below the style's range;
  - **Queima:** on the flop or the turn, when the equity is below 0.4;
  - **Mordaça:**
    - the Maníaco plays it facing a raise of 3 big blinds or more;
    - the others play it when they are behind (`_behind`);
  - **Raio-X:** before the turn or the river, with an equity between 0.35 and 0.55;
  - **Rede:** facing an all-in call with an equity between 0.35 and 0.5;
  - **Degrau:** on the river, with an equity between 0.3 and 0.5.
- Produces the bot's answers:
  - `pick_card` keeps the card that gives the higher `hand_key` with the board;
  - Coringa+ gets its two cards from `best_wild`, called once for each.

- [ ] **Step 1: Write the failing tests:** one per play above, for example `test_bot_swaps_its_weakest_card_with_a_weak_hand`, plus:
  - `test_bot_picks_the_better_of_the_two`;
  - `test_bot_uses_the_xray_card_in_its_equity`.
- [ ] **Step 2: Write the property** `test_every_wave1_poker_match_plays_to_the_end`, with hypothesis over seeds, 2–6 seats and hand limits 0 or 30:
  - the rules come from `WAVE1_CATALOG` (so the deal covers the new cards);
  - the hands also start with drawn `+` ids;
  - bots play to the end;
  - no `EngineError`, the chips are conserved after every hand, and the bot never returns an illegal payload.
- [ ] **Step 3: Run** them. Expected: FAIL.
- [ ] **Step 4: Implement** the interfaces above.
- [ ] **Step 5: Run** `uv run pytest tests/unit/engine/test_poker_bot.py tests/property/test_poker_wave1_properties.py tests/property/test_poker_properties.py -q`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(bots): the poker bot plays and answers the wave 1 cards`.

### Task 11: Chess, the upgrades of the six cards and the three that come back

**Files:**
- Modify: `backend/app/engine/chess/events.py`, `backend/app/engine/chess/rules.py`, `backend/app/engine/chess/chaos.py`, `backend/app/engine/catalog.py`
- Test: `backend/tests/unit/engine/test_chess_upgrades.py`

**Interfaces:**
- Consumes: Task 1.
- Produces `_near_fight(rng, state, per_half: tuple[int, int] = (2, 2))`. With `(2, 2)` it draws exactly as today; the white half is picked first.
- Produces `wave1_chess_cards() -> tuple[ChaosCardDef, ...]`: Lava, Gelo, Névoa, Troca de papéis, Mutação and Metamorfose, plus Task 12–13's cards.
- `WAVE1_CATALOG` takes its chess cards from `wave1_chess_cards()`, not from `CHESS_CARDS`.
- The upgrades (spec §6.1):
  - Lava+ and Gelo+: `Upgrade(resolve_on=partial(_near_fight, per_half=(3, 3)))`;
  - Névoa+: `Upgrade(duration=2)`;
  - Troca de papéis+: `Upgrade(duration=5)`;
  - Mutação+: `Upgrade(duration=10)`;
  - Metamorfose+: `Upgrade(resolve=_rolls(8))`. `_metamorphosis_on` sets `ChessState.offer_count = 4` for an upgraded event (default 3), and the rules pass it to `chaos.pick_offers(..., n=state.offer_count)`.

- [ ] **Step 1: Write the failing tests:**
  - `test_lava_plus_opens_six_squares_three_per_half`;
  - `test_ice_plus_opens_six_squares`;
  - `test_fog_plus_lasts_two_turns`;
  - `test_role_swap_plus_lasts_five_turns`;
  - `test_mutation_plus_lasts_ten_turns`;
  - `test_metamorphosis_plus_offers_four`;
  - `test_near_fight_default_draws_as_before`: 50 seeds give the same squares as a recorded list;
  - `test_the_three_that_come_back_play_from_a_hand` (one per card, on `WAVE1_CATALOG`).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run** the new tests, `test_chess_events.py`, `test_chess_hand.py` and the determinism test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(chess): the upgraded chess cards, and the three that come back in the wave catalog`.

### Task 12: Chess, Muralha and Coroação

**Files:**
- Modify: `backend/app/engine/chess/board.py` (`Position`), `backend/app/engine/chess/movegen.py`, `backend/app/engine/chess/events.py`, `backend/app/engine/chess/rules.py` (view, `playable_indices`, `position_key`)
- Test: `backend/tests/unit/engine/test_chess_wave1.py`, `backend/tests/unit/engine/test_chess_perft.py` (unchanged, must stay green)

**Interfaces:**
- Produces new `Position` fields:
  - `walls: frozenset[int] = frozenset()`;
  - `promo_rows: tuple[int, int] = (0, 7)`: the row on which each colour's pawn promotes, white at or before it (row 0 = rank 8), black at or after it.
- Produces the movegen rules for walls (`pseudo_moves`, `_ray_moves`, `_pawn_moves` and `attacked`):
  - a wall square stops a ray and is never a destination;
  - a knight jumps over walls but never lands on one;
  - `attacked(board, sq, by, walls=frozenset())` stops rays at walls, and `in_check` passes `pos.walls`;
  - `make()` keeps the walls.
- Produces the promotion: `_pawn_add` promotes when `lands // 8 <= promo_rows[0]` (white) or `>= promo_rows[1]` (black).
- **Muralha:** `WALL = "chess.wall"`, common, duration 3, symmetric.
  - It is announced with `partial(_near_fight, per_half=(1, 1))`; upgraded, `(2, 1)`.
  - `_wall_on` builds the walls from the announced squares that are still empty, and drops any square that would leave the side to move with no legal move.
  - `_wall_off` clears them.
  - It is incompatible with Lava and Gelo. Inside `wave1_chess_cards()`, Lava and Gelo are `replace(...)` copies that add `WALL` to `incompatible_with`, so `CATALOG` never names a card it lacks.
- **Coroação:** `CORONATION = "chess.coronation"`, rare, duration 3, symmetric. The `promo_rows` become `(2, 5)`, or `(3, 4)` upgraded, and they go back to `(0, 7)` on expiry.
- The rules:
  - `playable_indices` refuses a card while a Muralha is active, as it does for Lava and Ice;
  - the view's terrain lists `walls` (active and announced) and `promo_rows`;
  - `position_key` includes `walls` and `promo_rows`.

- [ ] **Step 1: Write the failing tests:**
  - `test_a_wall_stops_a_rook_and_a_bishop`;
  - `test_a_knight_jumps_a_wall_but_never_lands_on_it`;
  - `test_a_pawn_cannot_step_or_double_step_through_a_wall`;
  - `test_a_wall_blocks_a_check`: `in_check` is false behind a wall;
  - `test_a_wall_never_leaves_the_side_to_move_without_a_move` (a position with one legal move through the drawn square);
  - `test_wall_plus_raises_three`;
  - `test_wall_lava_and_ice_are_incompatible`;
  - `test_coronation_promotes_on_the_sixth_rank` (white e5–e6, with promotion options);
  - `test_coronation_promotes_black_on_the_third`;
  - `test_coronation_plus_promotes_on_the_fifth`;
  - `test_promotion_rows_go_back_on_expiry`;
  - perft stays equal to the python-chess oracle without terrain.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run** the new tests, `test_chess_movegen.py`, `test_chess_perft.py`, `test_chess_rules.py` and the determinism test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(chess): Muralha and Coroação`.

### Task 13: Chess, Escudo and Pressa

**Files:**
- Modify: `backend/app/engine/chess/board.py`, `backend/app/engine/chess/movegen.py`, `backend/app/engine/chess/state.py`, `backend/app/engine/chess/events.py`, `backend/app/engine/chess/rules.py`
- Test: `backend/tests/unit/engine/test_chess_wave1.py`

**Interfaces:**
- Produces **Escudo** (`SHIELD = "chess.shield"`, common, duration 2; `Upgrade(duration=3)`).
  - New field `Position.shielded: frozenset[int]` (squares).
  - In movegen:
    - no capture, en passant or Ice knock-out targets a shielded square;
    - `make()` moves the mark from `frm` to `lands`.
  - In the state, `ChessState.shield_next: tuple[bool, bool]` (per seat).
    - Activation sets it for both seats when the card was drawn, or for the owner when it was played.
    - The seat's next `move` adds `lands` to `pos.shielded` and clears its flag.
    - Expiry empties `pos.shielded` and both flags.
  - A shielded piece still attacks and gives check.
- Produces **Pressa** (`HASTE = "chess.haste"`, legendary, duration 1; `Upgrade()`). An upgraded event also sets `ChessState.haste_captures: tuple[bool, bool]` for the same seats, which lets their second move capture.
  - `ChessState.haste: tuple[bool, bool]` (per seat), set for both seats (drawn) or for the owner (played).
  - The seat's next move consumes it, and the seat moves again (`pos.turn` set back, `ep = -1`), unless that first move gave check.
  - The second move's legal list leaves out any move that gives check, and also any capture or knock-out unless upgraded.
  - With no legal second move, the turn passes.
  - The view shows `haste: [bool, bool]`, and `you.legal` lists only the second moves.
- The boundary comes only when the turn really passes from black to white, never between the two moves of a haste.

- [ ] **Step 1: Write the failing tests:**
  - `test_a_shielded_piece_cannot_be_captured`;
  - `test_the_shield_follows_the_piece_and_lasts_two_turns`;
  - `test_shield_plus_lasts_three`;
  - `test_a_check_by_a_shielded_piece_must_be_met_another_way` (block or flee; capturing it is not legal);
  - `test_drawn_shield_marks_the_next_piece_of_each_side`;
  - `test_haste_moves_twice`;
  - `test_haste_second_move_never_captures_or_checks`;
  - `test_haste_plus_second_move_may_capture`;
  - `test_a_checking_first_move_ends_the_haste`;
  - `test_haste_with_no_second_move_passes_the_turn`;
  - `test_one_boundary_per_full_move_with_haste` (scheduler `turn` advances by 1 across white's two moves and black's one).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above.
- [ ] **Step 4: Run** the new tests and the chess suite with perft and the determinism test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(chess): Escudo and Pressa`.

### Task 14: The chess AI with the wave cards

**Files:**
- Modify: `backend/app/engine/bots/chess.py` (`position_from_view`, `understood`, `_search`), `backend/app/engine/bots/chess_search.py`
- Test: `backend/tests/unit/engine/test_chess_bot.py`, `backend/tests/property/test_chess_wave1_properties.py` (new)

**Interfaces:**
- Consumes: Tasks 12–13's view fields (`walls`, `promo_rows`, the shielded squares, `haste`).
- Produces:
  - `position_from_view` fills `walls`, `promo_rows` and `shielded`;
  - `Searcher.best_pair(pos: Position, roots: Sequence[Move], depth: int) -> Move`. For each first move, it searches the best legal second move by Pressa's rules, then the reply at `depth - 2`, and returns the first move of the best pair. `_search` uses it when `view["haste"][me]` holds and the history shows no first move of this haste yet.
- The second decision is an ordinary search over `you.legal`, which already holds only legal second moves.
- The AI does not play the new cards from a hand: it has no hand against a person (F3 §4.1). Today's card heuristics stay as they are.

- [ ] **Step 1: Write the failing tests:**
  - `test_ai_never_moves_onto_or_through_a_wall` (it plays only `you.legal`, and the search agrees);
  - `test_ai_does_not_count_a_shielded_piece_as_hanging`: it does not hang its own queen to win a shielded rook;
  - `test_ai_promotes_on_the_coronation_rank`;
  - `test_ai_uses_haste_to_save_two_forked_pieces`: a FEN where a black knight forks two white pieces; with haste, after white's two moves neither is attacked.
- [ ] **Step 2: Write the property** `test_every_wave1_chess_match_keeps_the_golden_rule`, with hypothesis over seeds and `events_mode="random"`:
  - the pool comes from `wave1_chess_cards()`, and both hands start with drawn wave cards and their `+` ids;
  - the beginner AI plays both sides (playing a card from the hand at a 30% chance when one is playable) for up to 80 plies;
  - after every action, the side not to move is not in check and the side to move has a legal move or the match is over;
  - no `EngineError`.
- [ ] **Step 3: Run** them. Expected: FAIL.
- [ ] **Step 4: Implement** the interfaces above.
- [ ] **Step 5: Run** `uv run pytest tests/unit/engine/test_chess_bot.py tests/property/test_chess_wave1_properties.py tests/property/test_chess_chaos_properties.py -q`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(bots): the chess AI understands Muralha, Escudo, Coroação and Pressa`.

### Task 15: Every card has its upgrade, and the words of all thirty

**Files:**
- Modify: `backend/app/engine/catalog.py`, `frontend/src/i18n/pt-BR.json`, `frontend/src/i18n/en.json`
- Test: `backend/tests/unit/engine/test_catalog_context.py`, the frontend's i18n tests (whichever test checks that the two JSON files have the same keys)

**Interfaces:**
- Produces `WAVE1_CATALOG = Catalog(..., require_upgrades=True)`: 10 cards per game.
- Produces the i18n keys, so each table plan can read them:
  - for each of the 30 cards: `events.<game>.<card>.name`, `.desc` and `.up` (the upgrade's text);
  - for the 16 new cards, `.name` and `.desc` too.
- The texts are the spec's (§4–§6), in both languages, with the English names from the spec's tables. The existing `.name` and `.desc` stay as they are.
- `.desc` uses the same `{{…}}` parameters the view sends (for example, `{{target}}`).

- [ ] **Step 1: Write the failing tests:**
  - `test_the_wave_catalog_has_ten_cards_per_game_each_with_an_upgrade`. Per game, assert the id sets equal the spec's ten, and the rarities count 5 common, 4 rare and 1 legendary.
  - `test_every_wave_card_has_its_words`, in the frontend i18n test: for every id of the 30, `name`, `desc` and `up` exist in pt-BR and en.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** Add `require_upgrades=True` and the 30 × 3 strings.
- [ ] **Step 4: Run** the full backend checks from CLAUDE.md, then `cd frontend && npm run lint && npm run typecheck && npm test`. Expected: all green.
- [ ] **Step 5: Commit** `feat(events): the wave 1 catalog complete, with the words of all thirty cards`.

---

## Out of this plan

These come next, in this order:

1. **One table plan per game**, after the mockups the owner's procedure asks for. Each covers:
   - the effect of each of its cards on the engine table (and the DOM 21 on the desktop);
   - the new decisions on the table: Bandeira branca's surrender, Três cartas+'s pick, Troca's hole card, Coringa+'s second card, the choice of Limite móvel+ and Dealer bêbado+;
   - the "Escolhidas a dedo" list of the 21;
   - **the flip**: its cards join `CATALOG`, and `RULES_VERSION` goes to 8 with its line in `app/engine/version.py`;
   - its E2E.
2. **The F4 plan** (spec `2026-11-24-f4-run-design.md`), which puts upgraded cards in the run's hands.
