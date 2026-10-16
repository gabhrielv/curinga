# F3 Chess, Part 1: the Backend (Tasks 1–9)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Use the skills that make sense for your role (your `.claude/agents/<role>.md` lists them): TDD, verification before completion, systematic debugging.

**Goal:** Chess with chaos plays on the server from start to end: a room against a friend or the AI at three levels, a clock the server keeps, six chaos cards under one golden rule, a hybrid AI (Stockfish on clean positions, our own search on the rest) and the end-of-match review. Spectators and replays leave the whole project. The table (spec §10, Tasks 10–14) is Part 2, so until then the hub offers only 21 and poker (`GAMES` in `frontend/src/games/config.ts`).

**Architecture:** The engine stays pure. `backend/app/engine/chess/` holds the board (64 packed ints, pieces as movement atoms), the move generator (the Ice's slide, the king kept off the Lava), the rules behind the `GameRules` contract, the chaos mechanics and the six cards, the opening book (a generated module) and the pure end-of-match review. `backend/app/engine/bots/chess*.py` is our own AI: the book, then a minimax under a budget of positions. The services own everything with I/O or time: `BotRunner` thinks every bot decision of every game once, in a pool of worker processes. `StockfishClient` talks UCI to one Stockfish process. The chess adapter's hooks let `MatchService` time each move, drop the flag and end a match by abandonment. `AnalysisService` reviews a finished chess match in the background and sends it as `match_extras`.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy 2 (async), Alembic, Postgres 16, pytest + hypothesis + pytest-xdist, mypy strict, ruff, import-linter, python-chess (a development dependency: the perft oracle and the book generator, never imported by the app), Stockfish over UCI (the distribution's package in the image and in CI; the reference ran 17.1) · React 19 and TypeScript only for the protocol types, the store and the end screen's seed check.

**Spec:** `docs/superpowers/specs/2026-10-08-f3-chess-design.md` (PR #64), §10 deliveries 1 to 9, with the numbers of §3 to §7 and the tests of §9. Base: `docs/superpowers/specs/2026-09-29-curinga-design.md`. The approved mockups (`.superpowers/brainstorm/1169302-1791432743/content/`, local) are for Part 2.

**Validated reference.** Every code block below was run before this plan was written, in a copy of `main` at `cef2690` with one commit per task: the local branch `ref/f3-chess-final`, in the worktree `.worktrees/ref-f3-final`. Each commit passes the gate of its task on its own. After Task 9:

- the backend passes 698 tests, and 419 more under `rooms` and `slow` (every room setting played to the end, the 48 chess ones included, and the chess AI's 100 games), plus ruff, `ruff format --check`, `mypy --strict`, import-linter, the migrations up, down and up again with `alembic check`, and a migrated schema equal to the models' (the Stockfish client's test ran against the real 17.1 binary);
- the frontend passes 351 Vitest tests plus `typecheck`, `lint` and `build`;
- the Playwright suite passes on desktop and phone against the builds of Tasks 1, 8 and 9 (11 passed; the 3 restart cases need Docker Compose and are skipped locally).

Applying this document's blocks in order to a clean `cef2690` reproduces every task's commit exactly. Only the opening data comes from commands (Task 4): the five Lichess TSVs, downloaded at a pinned commit, and `openings_data.py`, which `scripts/gen_openings.py` writes byte for byte. Copy each block exactly and follow TDD: write the tests, watch them fail for the stated reason, add the implementation, watch them pass. Every diff applies with `git apply` from the repository root. When a block says "the whole file", create the whole file.

## Global Constraints

- **No AI trace in git, ever.** No `Co-Authored-By`, no `Claude-Session`, no "Generated with Claude Code" in commits, PR titles or bodies, or review comments. The commit author is the repo's git user. Never `git commit -a`: the local `.claude/settings.json` is modified on purpose and stays out of every commit.
- TDD for every change. One branch and one PR per task, in this order. Conventional Commits. Each PR gets a code review and a security review left as PR comments, then `gh pr merge --squash` **without** `--delete-branch` once CI is green. Update a branch by merging `origin/main` into it (never force-push). Before every push, run the task's whole gate (and the E2E when the task touches the UI or a flow) and read the full diff as a reviewer.
- File ownership (`.claude/agents/*.md`): `engine-coder` writes `backend/app/engine/**` and `backend/tests/{unit/engine,property}/**`. `platform-coder` writes `backend/app/{services,api,ws,db,core,scripts}/**`, `backend/app/main.py`, `backend/migrations/**`, `backend/pyproject.toml`, `backend/uv.lock`, `backend/scripts/**`, `backend/data/**`, the Dockerfile, `.github/**`, `backend/tests/{integration,unit/services,fixtures}/**` and `backend/tests/conftest.py`. `frontend` writes `frontend/**` except `frontend/e2e/**`. `qa-tester` writes `frontend/e2e/**` and `backend/tests/adversarial/**`. Steps marked **(lead)** edit the specs, `README.md`, `CLAUDE.md`, `DESIGN.md` and `.claude/agents/`.
- Engine purity: `backend/app/engine` imports only the stdlib and itself (`math` joins the allow-list in Task 9), with no I/O, no clock and no `random`. Every random choice of chess comes from the match's `Rng` streams (`deck` for the colours, `events`, `draft`, `secret`; the bots' own `bots:<version>:<seat>`).
- Server-authoritative: a client sends intents only. The service stamps `elapsed_ms` on a move or a flag; `parse_action` never reads it. Hidden information leaves the server only through `view()`: in the Fog a seat gets no hidden piece and no field that tells the hidden move. Nobody without a seat gets a view. The seed is revealed only in `match_over`.
- `RULES_VERSION` stays 4: the 21 and poker rules do not change (Task 2 keeps their chaos clock bit for bit), and chess is new.
- Main never offers chess without its table: the hub's `GAMES` stays `['blackjack', 'poker']` until Part 2.
- Every room setting plays to the end in `tests/property/test_every_room_setting.py` (Task 8 adds the 48 chess settings). Every bug the review found has a test that fails without its fix (Review Focus).
- Local services: Postgres on `127.0.0.1:5433` (`docker compose up -d db`). Stockfish from `apt install stockfish` (`/usr/games/stockfish`) or at `CURINGA_STOCKFISH_PATH`. Without it the real-binary test is skipped and our search plays every position.

## Implementation decisions

The spec leaves these open, or the validated reference showed they had to differ from it. Each one is applied in the task named.

1. **Packed pieces (Task 3).** Spec §5.1 describes a piece with its colour, atoms, label, the kind it goes back to and its deadline. The board is instead a tuple of 64 ints: bit 0 occupied, bit 1 colour, bits 2–4 the kind (`"pnbrqkca"`), bits 5–9 grafted atoms, bits 10+ a stable id. What is temporary (the kind to go back to, when) lives in `ChessState.temps`, keyed by that id, so the search copies boards cheaply and two positions compare by `shape_of` (without ids).
2. **A move knows where it lands (Task 3).** `Move(frm, to, lands, promotion, flags)`: `to` is the square played (what python-chess, Stockfish and the client name), `lands` where the piece ends after an Ice slide. A double step that slides creates no en passant square; castling never slides; the king never lands on Lava, so a castle onto it is illegal.
3. **The opening book is a generated module (Task 4).** The Lichess list (CC0, `lichess-org/chess-openings` at `a6189a3`) becomes `openings_data.py`: `NAMED` (the ECO code and name of each position where a line ends) and `NEXT` (the moves the lines continue with), keyed by FEN without the move counters. About 1 MB; importing it takes 0.27 s cold, instead of 1.4 s to build it on the event loop. `opening` is the last named position reached; `in_book` says whether the position is on a named line.
4. **A takeback restores the whole state but the clock (Task 4).** `undo` is the state before the human's last move. Bringing it back undoes the reply too and brings back the chaos draws as they were, so the button never re-rolls an event (spec §3.2).
5. **Time in plies (Task 5).** Every chaos deadline counts `len(history)`. A piece changes at the start of its owner's opponent's turn. A burn that would open a line onto the enemy king waits for its owner's next turn: the side not to move is never in check after any action (the golden rule, a hypothesis property).
6. **The Fog leaks nothing but my legal moves (Tasks 5, 6, RF-1).** Besides the hidden pieces and moves, a fogged view drops the hidden side's castling rights, the en passant square, the 50-move count, the opening and `in_book`, the capture marks of my moves, and the check and fork of my own moves made in the Fog. The end of the match lifts it. A bot in the Fog searches against `memory`, the other side as it last saw it.
7. **Budgets in positions, not time (Task 6).** A search budget in positions keeps a decision deterministic for a seed. Levels: beginner 600 positions, slipping 35% of the time to one of the four best moves within 150 cp (scored with a full window at the root); club 5,000; strong 16,000. The development machine searches about 9,000 positions a second: strong about 1.3 s a move, club about 0.4 s. Quiescence searches every evasion when in check, so a mate at the horizon counts; landing on Lava costs 40 cp; a position the game already had scores as a draw; a mop-up term herds a lone king to the edge.
8. **Slow tests (Task 6).** The 100 games against a random mover (with slips: 93 wins, 4 draws, 3 losses; the test plays the beginner's budget without slips) carry the `slow` marker. A plain `pytest` leaves `rooms` and `slow` out, and CI runs `pytest -m "rooms or slow" -n auto`.
9. **One pool thinks for every bot (Task 7).** `BotRunner` owns a `ProcessPoolExecutor` of spawned workers (`bot_workers`, 2 in production; 0 thinks inline, as the tests do), warmed at start-up so the first decision does not pay the imports. The room's lock is held while its bot thinks (the room waits, the other rooms play on). Decisions resolve through the `GAMES` registry, so tests patch `GAMES`, not `match.adapter`. Stockfish: one process for the server, one question at a time, 300 ms a move, `UCI_Elo` 1700 for club and 2100 for strong, `Skill Level` 1 for beginner. A failure, a timeout or a cancelled question kills the process (RF-3), and our search answers instead.
10. **The adapter's clock hooks (Task 8).** `MatchSeats` (kinds, carried hands, the seat that plays white) replaces `build_config`'s seat count everywhere. The chess adapter adds `turn_key` (a chaos card played before moving does not restart my clock), `clock_left`, `stamp` (the measured time rounded up, so a flag at zero is never a millisecond short), `abandon_action` (`forfeit`) and `black_seat`. `RoomRuntime.turn` keeps the running turn's key and start, `Pause.since` moves it on by the pause, and `match_view` carries `clock_started_at` (server time, ms). `CLOCKS` are in seconds. A won draft's discard is timed like a turn, not by the chess clock (RF-2).
11. **The review (Task 9).** `engine/chess/analysis.py` is pure: two lines per position in, white's chances, the marks and up to four key moments out, never a better move. `AnalysisService` reviews one match at a time: Stockfish's `lines()` (MultiPV 2, depth 12) on clean positions, `review_lines` (our search, 5,000 positions) on the rest. The re-simulation runs in the bot pool (RF-4). The review is stored in `matches.analysis` (migration 0005) and announced only while its match is still the room's last (RF-5).
12. **Calibration (Task 7).** `scripts/calibrate_chess.py` plays each level against its Stockfish pair. Smoke run, four games each, a sample too small to mean much: beginner 0% against Skill 1, club 50% against Elo 1700, strong 75% against Elo 2100.

## Review Focus

The spec implies these inputs but does not spell them out. The review of the reference found each one broken; each now has a test that fails without its fix, in the task that owns the code.

1. **[RF-1] The Fog through the side doors.** The view in the Fog hid the pieces but told the hidden move through the en passant square, the 50-move count, the castling rights, the opening's name and `in_book`; my own move's check and fork pointed at the hidden king and pieces; and the board stayed fogged on the end screen. → Task 5, `test_the_fog_leaks_nothing_beyond_my_legal_moves`, `test_the_fog_lifts_when_the_match_ends` and the adversarial property `test_two_hidden_moves_look_the_same_from_the_fog` (two different hidden moves must leave the same view, apart from my legal moves); Task 6 extends the first to the FEN fields.
2. **[RF-2] A person wins the draft with a full hand.** The match waits for a discard, but the chess clock timed it and its flag was refused in that phase. The timer then fired again at once, forever, under the room's lock; without a clock the match never ended. → Task 4, `test_a_seat_out_of_time_or_gone_while_it_discards_drops_its_oldest_card`; Task 8, `test_a_won_draft_s_discard_is_timed_like_a_turn_with_or_without_a_clock`.
3. **[RF-3] A Stockfish question cancelled midway** (a room or the server stopping): its answer stayed in the pipe and became the answer to the next question, about another position. → Task 7, `test_a_question_cancelled_midway_leaves_no_answer_for_the_next`.
4. **[RF-4] A long match re-simulated on the event loop.** At about 2 ms an action, the review of a 250-ply match froze every room for half a second and charged it to the chess clocks of whoever was moving. → Task 9, `test_the_review_replays_the_match_in_the_bot_pool` (a real pool of one worker, so what crosses it must pickle).
5. **[RF-5] A review that finishes after the next match.** It replaced the room's kept review, so a late arrival got the wrong match's. → Task 9, `test_a_review_that_ends_after_the_next_match_is_stored_but_not_announced`.

## Tasks

| # | Branch | Owner | PR title |
|---|---|---|---|
| 1 | `feat/f3-no-spectators` | platform-coder | feat(rooms): no spectators and no replays; the end screen checks the revealed seed |
| 2 | `feat/f3-chaos-clock` | engine-coder | feat(events): a chaos clock per game, with its own pace and a grace before the first draw |
| 3 | `feat/f3-chess-movegen` | engine-coder | feat(chess): a move generator with pieces as movement atoms, the Ice's slide and the king kept off the Lava, checked by perft against python-chess |
| 4 | `feat/f3-chess-engine` | engine-coder | feat(chess): the chess engine: clocks with increment, every ending, takebacks, draw offers, a notated history, captures, material, opening names and views |
| 5 | `feat/f3-chess-events` | engine-coder | feat(chess): Lava, Ice, Role swap, Fog, Mutation and Metamorphosis under one golden rule: the chaos never leaves the side not to move in check |
| 6 | `feat/f3-chess-ai` | engine-coder | feat(chess): our own chess brain: the opening book, then minimax with alpha-beta under a budget of positions, a quiescence that sees mates, the Lava's cost, repetitions as draws and three levels |
| 7 | `feat/f3-bot-runner` | platform-coder | feat(bots): every bot decision thought once, in worker processes, with Stockfish on clean chess positions and our own search for the rest |
| 8 | `feat/f3-chess-rooms` | platform-coder | feat(chess): chess rooms: the room config, the adapter, a server-timed chess clock with its flag, a loss by abandonment, the rematch's colours, the protocol and Stockfish in the image |
| 9 | `feat/f3-chess-review` | engine-coder | feat(chess): the end-of-match review: every position evaluated once in the background, winning chances on one scale, the marks ?? ? ! and up to four key moments, stored and sent as match_extras |

Part 2 (spec §10, Tasks 10–14: the hub card and form, the chess table, the living terrain, the rewards and the end screen, the E2E and real matches) comes with its own validated reference. Task 11 (the table) goes before Task 10 (the hub), so that main never offers chess without a table.

Every task starts the same way: create the branch's worktree from the latest `origin/main` (superpowers:using-git-worktrees), then `docker compose up -d db`, `cd backend && uv sync`, and for Tasks 1, 8 and 9 `cd frontend && npm ci`. The gates:

```bash
# backend (every task)
cd backend && uv run pytest -q && uv run pytest -q -m "rooms or slow" -n auto \
  && uv run mypy --strict app && uv run ruff check && uv run ruff format --check \
  && uv run lint-imports && uv run alembic check
# frontend (Tasks 1, 8 and 9)
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
# E2E (Tasks 1 and 8, which change flows): the full stack as CI runs it (.github/workflows/e2e.yml)
docker compose up -d --build --wait && cd frontend && E2E_GRACE_SECONDS=5 npx playwright test
```


---

### Task 1: No spectators and no replays

**Branch:** `feat/f3-no-spectators` · **Owner:** platform-coder (services, API, tests), engine-coder (`replay_view` leaves the engines), frontend (pages, store, i18n), qa-tester (E2E); the documents (lead) · **PR:** `feat(rooms): no spectators and no replays; the end screen checks the revealed seed`

Spec F3 §7.4 and decision 15. Spectators and replays leave 21 and poker. Someone in the room without a seat in the running match gets the room state and the lobby's notice ("Partida em andamento: você entra na próxima."), never a view of the table, and sits at the next match. The `/api/replays/{id}` route, the replay messages, `replay_view` in the `GameRules` contract and the replay page go away. `verify_match` moves to `app/services/verification.py` with its own messages, and the `verify` CLI keeps working. The end screen checks the revealed seed against the commitment in the browser (`verifyCommit`) and shows ✓ or ✗ with the seed and the commit. The main spec, `README.md`, `CLAUDE.md`, `DESIGN.md` and two agents' files lose the replay.

**Files:**
- Create: `backend/app/services/verification.py`
- Modify: `.claude/agents/engine-coder.md`, `.claude/agents/qa-tester.md`, `CLAUDE.md`, `DESIGN.md`, `README.md`, `backend/app/api/rooms.py`, `backend/app/core/config.py`, `backend/app/core/messages.py`, `backend/app/engine/blackjack/rules.py`, `backend/app/engine/core/types.py`, `backend/app/engine/events/catalog.py`, `backend/app/engine/poker/rules.py`, `backend/app/engine/version.py`, `backend/app/scripts/verify.py`, `backend/app/services/matches.py`, `backend/app/services/runtime.py`, `docs/superpowers/specs/2026-09-29-curinga-design.md`, `frontend/src/app/router.tsx`, `frontend/src/games/blackjack/BlackjackTable.tsx`, `frontend/src/games/blackjack/links.ts`, `frontend/src/games/poker/PokerTable.tsx`, `frontend/src/games/poker/SeatPlaque.tsx`, `frontend/src/games/poker/tableData.ts`, `frontend/src/i18n/en.json`, `frontend/src/i18n/pt-BR.json`, `frontend/src/net/openapi.json`, `frontend/src/net/protocol.ts`, `frontend/src/net/schema.d.ts`, `frontend/src/pages/RoomPage.tsx`, `frontend/src/stores/room.ts`, `frontend/src/table/useTableMotion.ts`
- Delete: `backend/app/services/replays.py`, `frontend/src/games/blackjack/RoundOutcome.tsx`, `frontend/src/games/poker/HandOutcome.tsx`, `frontend/src/pages/ReplayPage.tsx`
- Test: `backend/tests/adversarial/test_hidden_info.py`, `backend/tests/adversarial/test_rules_abuse.py`, `backend/tests/integration/test_pause.py`, `backend/tests/integration/test_poker_rooms.py`, `backend/tests/integration/test_realtime.py`, `backend/tests/integration/test_rooms_api.py`, `backend/tests/integration/test_rules_version.py`, `backend/tests/property/test_blackjack_properties.py`, `backend/tests/unit/engine/test_blackjack_rules.py`, `backend/tests/unit/engine/test_poker_events.py`, `backend/tests/unit/engine/test_poker_rules.py`, `frontend/e2e/late-arrival.spec.ts`, `frontend/e2e/poker.spec.ts`, `frontend/e2e/replay.spec.ts`, `frontend/e2e/room-match.spec.ts`, `frontend/src/games/blackjack/BlackjackTable.sound.test.tsx`, `frontend/src/games/blackjack/links.test.ts`, `frontend/src/games/poker/PokerTable.test.tsx`, `frontend/src/i18n/i18n.test.ts`, `frontend/src/pages/ReplayPage.test.tsx`, `frontend/src/pages/RoomPage.test.tsx`, `frontend/src/stores/room.test.ts`, `frontend/src/table/useTableMotion.test.tsx`

**Interfaces:**
- Consumes: the rooms and matches of F0–F2 (`RoomRuntime.view_payload`, `MatchService._finalize`), the engines' views, `verifyCommit` (`frontend/src/net/verify.ts`).
- Produces: `app.services.verification` with `Verification(ok, message)`, `initial_state(match) -> (adapter, state)` and `verify_match(db, match_id)`; `view_payload(user_id)` is `None` without a seat; `match_over` without `replay_url`; the end screen's `room.verified`, `room.notVerified`, `room.seedAndCommit` and `room.inProgress` strings.

- [ ] **Step 1: Write the failing tests.**

Apply to `backend/tests/adversarial/test_hidden_info.py`:

```diff
diff --git a/backend/tests/adversarial/test_hidden_info.py b/backend/tests/adversarial/test_hidden_info.py
index e2f224b..3352268 100644
--- a/backend/tests/adversarial/test_hidden_info.py
+++ b/backend/tests/adversarial/test_hidden_info.py
@@ -123,6 +123,7 @@ async def test_a_player_never_receives_another_player_s_chaos_hand(
 async def test_a_running_match_has_no_replay(
     app: FastAPI, services: Any, client: AsyncClient
 ) -> None:
+    """There is no replay at all (spec F3 §7.4): nothing about a running match leaves by URL."""
     rooms, _ = services
     host = await make_user(app, "early_replay")
     room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
@@ -133,5 +134,5 @@ async def test_a_running_match_has_no_replay(
     assert room.match is not None
     await eventually(lambda: room.match is not None)
     r = await client.get(f"/api/replays/{room.match.id}")
-    assert r.status_code == 409 and "REPLAY_NOT_AVAILABLE" in r.json()["error"]
+    assert r.status_code == 404 and "NOT_FOUND" in r.json()["error"]
     assert room.match.seed.hex() not in r.text
```

Apply to `backend/tests/adversarial/test_rules_abuse.py`:

```diff
diff --git a/backend/tests/adversarial/test_rules_abuse.py b/backend/tests/adversarial/test_rules_abuse.py
index bdb5c0a..ed64ca4 100644
--- a/backend/tests/adversarial/test_rules_abuse.py
+++ b/backend/tests/adversarial/test_rules_abuse.py
@@ -78,7 +78,9 @@ async def test_illegal_intents_are_refused_and_change_nothing(
     assert await _rejected(rooms, room, who["h"], payload) == code
 
 
-async def test_intents_for_another_match_or_from_a_spectator(app: FastAPI, services: Any) -> None:
+async def test_intents_for_another_match_or_from_a_seatless_member(
+    app: FastAPI, services: Any
+) -> None:
     rooms, _ = services
     room, who = await _setup(app, rooms, "other")
     assert (
```

Apply to `backend/tests/integration/test_pause.py`:

```diff
diff --git a/backend/tests/integration/test_pause.py b/backend/tests/integration/test_pause.py
index aa0739c..2861342 100644
--- a/backend/tests/integration/test_pause.py
+++ b/backend/tests/integration/test_pause.py
@@ -1,6 +1,7 @@
 """The pause (spec §6, Pausa): a seated player stops the table's clocks and bots, and anyone seated
 resumes it. Against bots it is unlimited; with friends each pauses three times a match, and the
-table resumes on its own. It never reaches the match log, so replays stay the same."""
+table resumes on its own. It never reaches the match log, so recovery and the seed check stay
+the same."""
 
 from __future__ import annotations
 
```

Apply to `backend/tests/integration/test_poker_rooms.py`:

```diff
diff --git a/backend/tests/integration/test_poker_rooms.py b/backend/tests/integration/test_poker_rooms.py
index a2f723b..b5df6e7 100644
--- a/backend/tests/integration/test_poker_rooms.py
+++ b/backend/tests/integration/test_poker_rooms.py
@@ -15,10 +15,10 @@ from app.core.errors import AppError
 from app.db.repositories import rooms as repo
 from app.services.matches import MatchService
 from app.services.recovery import recover
-from app.services.replays import build_replay
 from app.services.room_config import BlackjackRoomConfig, PokerRoomConfig, parse_room_config
 from app.services.rooms import RoomService
 from app.services.runtime import RoomRegistry
+from app.services.verification import verify_match
 from tests.integration.test_realtime import FakeConnection, eventually, make_user, play_out
 
 
@@ -100,10 +100,11 @@ async def test_a_poker_room_with_bots_plays_to_the_end(app: FastAPI, services: A
     assert room.match is not None
     over = watcher.last("match_over")
     assert over is not None and "hands" not in over["result"]["data"]
-    replay = await build_replay(app.state.db, room.match.id)
-    assert replay["verified"] is True and replay["game"] == "poker"
-    assert replay["frames"][-1]["view"]["phase"] in ("over", "discarding")
-    assert replay["bot_styles"] == [None, "rock", "maniac"]
+    assert (await verify_match(app.state.db, room.match.id)).ok
+    async with app.state.db.session() as session:
+        row = await repo.get_match(session, room.match.id)
+    assert row is not None and row.game == "poker"
+    assert [seat.get("bot_style") for seat in row.seats] == [None, "rock", "maniac"]
 
 
 async def test_a_double_click_on_raise_is_stale(app: FastAPI, services: Any) -> None:
```

Apply to `backend/tests/integration/test_realtime.py`:

```diff
diff --git a/backend/tests/integration/test_realtime.py b/backend/tests/integration/test_realtime.py
index 68834ea..4791622 100644
--- a/backend/tests/integration/test_realtime.py
+++ b/backend/tests/integration/test_realtime.py
@@ -16,10 +16,10 @@ from app.db.repositories import rooms as repo
 from app.services.auth import AuthService
 from app.services.matches import MatchService
 from app.services.recovery import recover
-from app.services.replays import build_replay
 from app.services.room_config import BlackjackRoomConfig
 from app.services.rooms import RoomService
 from app.services.runtime import RoomRegistry, RoomRuntime
+from app.services.verification import verify_match
 
 
 class FakeConnection:
@@ -111,10 +111,7 @@ async def test_full_match_with_bot_takeover(app: FastAPI, services: Any) -> None
     assert [a.seq for a in logged] == list(range(1, room.match.version + 1))
     assert row is not None and row.status == "finished"
 
-    replay = await build_replay(app.state.db, room.match.id)
-    assert replay["verified"] is True
-    assert len(replay["frames"]) == room.match.version + 1
-    assert replay["frames"][-1]["view"]["phase"] == "over"
+    assert (await verify_match(app.state.db, room.match.id)).ok
 
 
 async def test_chaos_hands_never_leave_the_server_when_a_match_ends(
@@ -125,9 +122,9 @@ async def test_chaos_hands_never_leave_the_server_when_a_match_ends(
     host = await make_user(app, "hands_host")
     room, token = await rooms.create(host, BlackjackRoomConfig(seats=3, events_mode="draft"))
     watcher, conn = FakeConnection(), FakeConnection()
-    spectator = await make_user(app, "hands_watch")
+    late = await make_user(app, "hands_watch")
     await rooms.join(conn, host, token)
-    await rooms.join(watcher, spectator, token)
+    await rooms.join(watcher, late, token)
     await rooms.take_seat(conn, host, 0)
     await rooms.start_match(conn, host)
     await play_out(rooms, room, (conn, host))
@@ -142,7 +139,7 @@ async def test_chaos_hands_never_leave_the_server_when_a_match_ends(
     assert set(saved_hands) == {slot.holder for slot in room.match.seats}  # kept server-side
 
 
-async def test_stale_and_spectator_are_rejected(app: FastAPI, services: Any) -> None:
+async def test_stale_and_seatless_intents_are_rejected(app: FastAPI, services: Any) -> None:
     rooms, _ = services
     host = await make_user(app, "host_2")
     friend = await make_user(app, "friend_2")
@@ -165,12 +162,31 @@ async def test_stale_and_spectator_are_rejected(app: FastAPI, services: Any) ->
     assert stale.value.code == "STALE_ACTION"
     # the friend's decision did not change when the host bet: an older version is still fine
     await rooms.submit(cf, friend, match.id, 0, {"kind": "bet", "amount": 10})
-    with pytest.raises(AppError) as spectator:
+    with pytest.raises(AppError) as seatless:
         await rooms.submit(cw, watcher, match.id, match.version, {"kind": "hit"})
-    assert spectator.value.code == "FORBIDDEN"
-    watcher_view = cw.last("match_view")
-    assert watcher_view is not None and watcher_view["seat"] is None
-    assert watcher_view["view"]["dealer"]["hidden"] in (0, 1)
+    assert seatless.value.code == "FORBIDDEN"
+
+
+async def test_a_member_without_a_seat_waits_in_the_lobby(app: FastAPI, services: Any) -> None:
+    """No spectators (spec F3 §3.4): whoever is in the room without a seat in the running match
+    gets the room state (the lobby, "match in progress"), never a view of the table."""
+    rooms, _ = services
+    host = await make_user(app, "lobby_host")
+    late = await make_user(app, "lobby_late")
+    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
+    ch, cl = FakeConnection(), FakeConnection()
+    await rooms.join(ch, host, token)
+    await rooms.take_seat(ch, host, 0)
+    await rooms.start_match(ch, host)
+    await rooms.join(cl, late, token)  # arrives with the match running
+    assert ch.last("match_view") is not None
+    assert cl.last("match_view") is None
+    state = cl.last("room_state")
+    assert state is not None and state["room"]["match"] is not None
+    assert state["room"]["match"]["finished"] is False
+    await play_out(rooms, room, (ch, host))
+    assert cl.last("match_view") is None
+    assert cl.last("match_over") is not None  # the end of the match reaches every member
 
 
 async def test_engine_details_never_reach_the_client(app: FastAPI, services: Any) -> None:
@@ -377,39 +393,6 @@ async def test_views_never_carry_hidden_state(app: FastAPI, services: Any) -> No
         assert secret not in text
 
 
-async def test_replays_never_show_chaos_hands(app: FastAPI, services: Any) -> None:
-    """Decision 3: a hand held through a whole match stays secret in its replay."""
-    rooms, _ = services
-    host = await make_user(app, "replay_host")
-    config = BlackjackRoomConfig(
-        seats=2, events_mode="chosen", chosen_events=("blackjack.moving_target",)
-    )
-    room, token = await rooms.create(host, config)
-    room.hands[f"user:{host.id}"] = ("blackjack.cursed_card",)  # never drawn, never played
-    conn = FakeConnection()
-    await rooms.join(conn, host, token)
-    await rooms.take_seat(conn, host, 0)
-    await rooms.start_match(conn, host)
-    await play_out(rooms, room, (conn, host))
-    replay = await build_replay(app.state.db, room.match.id)
-    assert "blackjack.cursed_card" not in json.dumps(replay)
-    assert replay["seats"] == [slot.name for slot in room.match.seats]
-
-
-async def test_a_replay_waits_for_the_end_of_the_match(app: FastAPI, services: Any) -> None:
-    rooms, _ = services
-    host = await make_user(app, "early_host")
-    room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
-    conn = FakeConnection()
-    await rooms.join(conn, host, token)
-    await rooms.take_seat(conn, host, 0)
-    await rooms.start_match(conn, host)
-    assert room.match is not None
-    with pytest.raises(AppError) as exc:
-        await build_replay(app.state.db, room.match.id)
-    assert exc.value.code == "REPLAY_NOT_AVAILABLE"
-
-
 async def test_recovery_rebuilds_the_same_state(
     app: FastAPI, services: Any, fast: Settings
 ) -> None:
```

Apply to `backend/tests/integration/test_rooms_api.py`:

```diff
diff --git a/backend/tests/integration/test_rooms_api.py b/backend/tests/integration/test_rooms_api.py
index 6131a69..f2a4d5a 100644
--- a/backend/tests/integration/test_rooms_api.py
+++ b/backend/tests/integration/test_rooms_api.py
@@ -99,8 +99,7 @@ async def test_room_creation_is_limited_per_user(
     assert (await other.post("/api/rooms", json=CONFIG)).status_code == 201
 
 
-async def test_replays_of_unknown_or_malformed_matches(client: AsyncClient) -> None:
-    missing = await client.get(f"/api/replays/{uuid.uuid4()}")
-    assert missing.status_code == 404 and "MATCH_NOT_FOUND" in missing.json()["error"]
-    malformed = await client.get("/api/replays/not-a-uuid")
-    assert malformed.status_code == 422 and "VALIDATION_ERROR" in malformed.json()["error"]
+async def test_there_is_no_replay_route(client: AsyncClient) -> None:
+    """Replays left the project (spec F3 §7.4): the old route is just an unknown path."""
+    r = await client.get(f"/api/replays/{uuid.uuid4()}")
+    assert r.status_code == 404 and "NOT_FOUND" in r.json()["error"]
```

Apply to `backend/tests/integration/test_rules_version.py`:

```diff
diff --git a/backend/tests/integration/test_rules_version.py b/backend/tests/integration/test_rules_version.py
index cb053fa..6f54a91 100644
--- a/backend/tests/integration/test_rules_version.py
+++ b/backend/tests/integration/test_rules_version.py
@@ -1,4 +1,4 @@
-"""Matches remember their rules version; replays, recovery and the verify CLI refuse old ones."""
+"""Matches remember their rules version; recovery and the verify CLI refuse old ones."""
 
 from __future__ import annotations
 
@@ -6,21 +6,19 @@ from typing import Any
 
 import pytest
 from fastapi import FastAPI
-from httpx import AsyncClient
 from sqlalchemy import update
 
 from app.core.config import Settings
-from app.core.errors import AppError
 from app.db.models import Match
 from app.db.repositories import rooms as repo
 from app.engine.version import RULES_VERSION
 from app.scripts import verify as verify_cli
 from app.services.matches import MatchService
 from app.services.recovery import recover
-from app.services.replays import build_replay, verify_match
 from app.services.room_config import BlackjackRoomConfig
 from app.services.rooms import RoomService
 from app.services.runtime import RoomRegistry, RoomRuntime
+from app.services.verification import verify_match
 from tests.integration.test_realtime import FakeConnection, make_user, play_out
 
 
@@ -55,23 +53,15 @@ async def test_a_new_match_records_the_current_rules(app: FastAPI, services: Any
     assert (await verify_match(app.state.db, room.match.id)).message == "verificado"
 
 
-async def test_an_old_match_refuses_its_replay_with_a_clear_message(
-    app: FastAPI, services: Any, client: AsyncClient
+async def test_an_old_match_refuses_its_verification_with_a_clear_message(
+    app: FastAPI, services: Any
 ) -> None:
     rooms, _ = services
     room = await _finished(app, rooms, "rules_old")
     await _age(app, room)
     assert room.match is not None
-    with pytest.raises(AppError) as exc:
-        await build_replay(app.state.db, room.match.id)
-    assert exc.value.code == "REPLAY_OUTDATED"
-    r = await client.get(f"/api/replays/{room.match.id}", headers={"Accept-Language": "pt-BR"})
-    assert r.status_code == 409
-    assert r.json() == {
-        "error": {"REPLAY_OUTDATED": {"message": "Replay indisponível: regras antigas."}}
-    }
     result = await verify_match(app.state.db, room.match.id)
-    assert not result.ok and result.message == "replay indisponível: regras antigas"
+    assert not result.ok and result.message == "verificação indisponível: regras antigas"
 
 
 async def test_recovery_ends_a_running_match_played_under_old_rules(
@@ -118,12 +108,12 @@ async def test_the_verify_cli_reports_and_exits(
     assert capsys.readouterr().out.strip() == "verificado"
     await _age(app, room)
     assert await verify_cli.run(room.match.id) == 1
-    assert capsys.readouterr().out.strip() == "replay indisponível: regras antigas"
+    assert capsys.readouterr().out.strip() == "verificação indisponível: regras antigas"
     assert verify_cli.main(["not-a-uuid"]) == 2
 
 
 async def test_a_match_stopped_before_the_end_says_so_instead_of_waiting(
-    app: FastAPI, services: Any, client: AsyncClient
+    app: FastAPI, services: Any
 ) -> None:
     rooms, _ = services
     host = await make_user(app, "rules_closed")
@@ -135,15 +125,6 @@ async def test_a_match_stopped_before_the_end_says_so_instead_of_waiting(
     assert room.match is not None
     match_id = room.match.id
     await rooms.close(conn, host)  # the host closes the room mid-match: the match is aborted
-    r = await client.get(f"/api/replays/{match_id}", headers={"Accept-Language": "pt-BR"})
-    assert r.status_code == 409
-    assert r.json() == {
-        "error": {
-            "REPLAY_ABORTED": {
-                "message": "Essa partida foi interrompida antes do fim e não tem replay."
-            }
-        }
-    }
     result = await verify_match(app.state.db, match_id)
     assert not result.ok
-    assert result.message == "a partida foi interrompida antes do fim e não tem replay"
+    assert result.message == "a partida foi interrompida antes do fim"
```

Apply to `backend/tests/property/test_blackjack_properties.py`:

```diff
diff --git a/backend/tests/property/test_blackjack_properties.py b/backend/tests/property/test_blackjack_properties.py
index b0e09d1..b18ef1b 100644
--- a/backend/tests/property/test_blackjack_properties.py
+++ b/backend/tests/property/test_blackjack_properties.py
@@ -11,7 +11,7 @@ from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState,
 from app.engine.core.types import EngineError, Transition
 
 RULES = BlackjackRules()
-# Never in a player or spectator view: shoe order, curse position, hidden event values, RNG state.
+# Never in any view: shoe order, curse position, hidden event values, RNG state.
 SECRET_KEYS = frozenset(
     {
         "shoe",
@@ -49,9 +49,8 @@ def check_views(state: BlackjackState) -> None:
         if not state.dealer_revealed:
             assert view["dealer"]["cards"] == list(state.dealer[:1])
             assert view["dealer"]["hidden"] == len(state.dealer) - len(view["dealer"]["cards"])
-    spectator = RULES.view(state, None)
-    assert spectator["you"] is None and not _keys(spectator) & SECRET_KEYS
-    assert all(s["chaos_hand"] is None for s in RULES.replay_view(state)["seats"])
+    public = RULES.view(state, None)
+    assert public["you"] is None and not _keys(public) & SECRET_KEYS
 
 
 def check_transition(before: BlackjackState, transition: Transition[BlackjackState]) -> None:
```

Apply to `backend/tests/unit/engine/test_blackjack_rules.py`:

```diff
diff --git a/backend/tests/unit/engine/test_blackjack_rules.py b/backend/tests/unit/engine/test_blackjack_rules.py
index d32af4c..816c307 100644
--- a/backend/tests/unit/engine/test_blackjack_rules.py
+++ b/backend/tests/unit/engine/test_blackjack_rules.py
@@ -195,8 +195,6 @@ def test_views_hide_the_hole_card_and_other_hands() -> None:
     assert view["you"]["chaos_hand"] == [MOVING_TARGET]
     assert view["seats"][1]["chaos_hand"] is None and view["seats"][1]["chaos_hand_size"] == 1
     assert "8C" not in str(view["dealer"]) and "shoe_pos" not in view
-    full = R.replay_view(s)
-    assert full["dealer"]["cards"] == ["9D", "8C"]
 
 
 def test_parse_action_rejects_garbage() -> None:
@@ -307,12 +305,12 @@ def test_chaos_cards_stay_in_hand_but_are_not_playable_with_events_off() -> None
     assert exc.value.code == "CARD_NOT_PLAYABLE"
 
 
-def test_replay_view_shows_only_chaos_hand_sizes() -> None:
+def test_views_show_only_chaos_hand_sizes() -> None:
     s = table(initial_hands=((MOVING_TARGET,), (CURSED_CARD, DRUNK_DEALER)))
-    full = R.replay_view(s)
-    assert [seat["chaos_hand_size"] for seat in full["seats"]] == [1, 2]
-    assert all(seat["chaos_hand"] is None for seat in full["seats"])
-    assert MOVING_TARGET not in str(full) and CURSED_CARD not in str(full)
+    public = R.view(s, None)
+    assert [seat["chaos_hand_size"] for seat in public["seats"]] == [1, 2]
+    assert all(seat["chaos_hand"] is None for seat in public["seats"])
+    assert MOVING_TARGET not in str(public) and CURSED_CARD not in str(public)
 
 
 def chaos_table(*hands: tuple[str, ...]) -> BlackjackState:
@@ -329,7 +327,6 @@ def test_cursed_card_position_is_drawn_from_the_secret_stream() -> None:
     event = s.scheduler.pending[0]
     assert event.secret == {"offset": offset} and event.params == {}
     assert "secret" not in str(R.view(s, 1)) and "offset" not in str(R.view(s, 1))
-    assert R.replay_view(s)["events"]["pending"][0]["secret"] == {"offset": offset}
     s = bet_all(rig(s, "TS", "TH", "9D", "9S", "9H", "8C"))
     events_before = s.events_rng
     s = act(act(s, "stand", 0), "stand", 1)
```

Apply to `backend/tests/unit/engine/test_poker_events.py`:

```diff
diff --git a/backend/tests/unit/engine/test_poker_events.py b/backend/tests/unit/engine/test_poker_events.py
index 29ad615..56aaadb 100644
--- a/backend/tests/unit/engine/test_poker_events.py
+++ b/backend/tests/unit/engine/test_poker_events.py
@@ -63,7 +63,6 @@ def test_the_wild_position_stays_secret_until_that_card_is_dealt() -> None:
     s = rig(s, {0: "AS AD", 1: "7C 2H"}, board="AH AC KD 9S 4H")
     for seat in (0, 1, None):
         assert R.view(s, seat)["wild_index"] is None
-    assert R.replay_view(s)["wild_index"] == 3
     s = act(s, s.to_act, "call")  # type: ignore[arg-type]
     s = act(s, s.to_act, "check")  # type: ignore[arg-type]
     assert len(s.board) == 3 and R.view(s, 0)["wild_index"] is None  # the flop: positions 0-2
@@ -127,7 +126,7 @@ def test_the_spy_sees_one_card_and_everyone_sees_who_spied_whom() -> None:
         assert view["spy"] == {"spy": 0, "target": 2}
         if view["you"] is not None:
             assert view["you"]["spied"] is None
-    assert R.replay_view(s)["spy"] == {"spy": 0, "target": 2, "card": 1}
+    assert s.spy is not None and s.spy.card == 1
     assert next_hand(s).spy is None  # one hand only
 
 
```

Apply to `backend/tests/unit/engine/test_poker_rules.py`:

```diff
diff --git a/backend/tests/unit/engine/test_poker_rules.py b/backend/tests/unit/engine/test_poker_rules.py
index 8ae3972..31d55dd 100644
--- a/backend/tests/unit/engine/test_poker_rules.py
+++ b/backend/tests/unit/engine/test_poker_rules.py
@@ -336,15 +336,13 @@ def test_public_stats_count_vpip_pfr_and_showdowns() -> None:
     assert s.players[2].stats.hands == 2  # dealt into the next hand
 
 
-def test_views_show_only_my_cards_and_replays_show_every_card() -> None:
+def test_views_show_only_my_cards() -> None:
     s = table([1000, 1000, 1000], button=0)
     mine = R.view(s, 0)
     assert mine["you"]["hole"] == list(s.players[0].hole)
     assert all("hole" not in seat for seat in mine["seats"])
     assert [seat["cards"] for seat in mine["seats"]] == [2, 2, 2]
     assert R.view(s, None)["you"] is None
-    full = R.replay_view(s)
-    assert [seat["hole"] for seat in full["seats"]] == [list(p.hole) for p in s.players]
 
 
 def test_my_view_names_my_hand_and_the_raise_limits() -> None:
```

Create `frontend/e2e/late-arrival.spec.ts` (the whole file):

```ts
import { expect, test } from '@playwright/test'
import { createRoom, newPlayer, playUntilPodium, signInAsGuest } from './fixtures'

test('someone who arrives during a match waits in the lobby, and everyone sees the seed verified', async ({ page, browser }, testInfo) => {
  await signInAsGuest(page)
  const roomPath = await createRoom(page, { seats: 2, mode: 'Aleatórias' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByText('Rodada 1/10')).toBeVisible()

  // There are no spectators: the late arrival never sees the table, only the lobby's notice.
  const lateContext = await newPlayer(browser, testInfo)
  const late = await lateContext.newPage()
  await signInAsGuest(late)
  await late.goto(roomPath)
  await expect(late.getByText('Partida em andamento: você entra na próxima.')).toBeVisible()
  await expect(late.getByText('Rodada 1/10')).toHaveCount(0)

  await playUntilPodium(page)
  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
  await expect(late.getByText('✓ Partida verificada')).toBeVisible()
  await expect(late.getByRole('button', { name: 'Sentar' }).first()).toBeVisible()
  await lateContext.close()
})
```

Apply to `frontend/e2e/poker.spec.ts`:

```diff
diff --git a/frontend/e2e/poker.spec.ts b/frontend/e2e/poker.spec.ts
index a2bab99..2b0c4af 100644
--- a/frontend/e2e/poker.spec.ts
+++ b/frontend/e2e/poker.spec.ts
@@ -1,7 +1,7 @@
 import { expect, test } from '@playwright/test'
 import { createRoom, expectNoSideScroll, newPlayer, playPokerUntilPodium, signInAsGuest, winners } from './fixtures'
 
-test('two friends and four bots play poker at the oval table to the podium, and the replay verifies', async ({ page, browser }, testInfo) => {
+test('two friends and four bots play poker at the oval table to the podium, and the seed verifies', async ({ page, browser }, testInfo) => {
   await signInAsGuest(page)
   // Six seats: the fullest table must fit a 360 px phone without side scroll.
   const roomPath = await createRoom(page, { game: 'Poker', seats: 6, mode: 'Aleatórias' })
@@ -27,15 +27,8 @@ test('two friends and four bots play poker at the oval table to the podium, and
   if (testInfo.project.name === 'phone') expect(host.sideScrollChecks).toBeGreaterThan(0)
   expect((await winners(page)).length).toBeGreaterThan(0)
 
-  // Replays are public: a stranger checks the seed and steps to a finished hand.
-  const href = await page.getByRole('link', { name: 'Ver replay' }).getAttribute('href')
-  const strangerContext = await newPlayer(browser, testInfo)
-  const stranger = await strangerContext.newPage()
-  await stranger.goto(href!)
-  await expect(stranger.getByRole('status')).toContainText('Baralho verificado')
-  const slider = stranger.getByRole('slider')
-  await slider.fill(String(await slider.getAttribute('max')))
-  await expect(stranger.getByRole('region', { name: /^Resultado da mão \d+$/ })).toBeVisible()
-  await strangerContext.close()
+  // The seed is revealed at the end and both players' browsers check it against the commitment.
+  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
+  await expect(friend.getByText('✓ Partida verificada')).toBeVisible()
   await friendContext.close()
 })
```

Delete `frontend/e2e/replay.spec.ts`:

```bash
git rm frontend/e2e/replay.spec.ts
```

Apply to `frontend/e2e/room-match.spec.ts`:

```diff
diff --git a/frontend/e2e/room-match.spec.ts b/frontend/e2e/room-match.spec.ts
index 68daa23..dd20396 100644
--- a/frontend/e2e/room-match.spec.ts
+++ b/frontend/e2e/room-match.spec.ts
@@ -24,7 +24,8 @@ test('two friends and a bot play a 10-round draft match, and the winner keeps th
 
   const crowned = await winners(page)
   expect(crowned.length).toBeGreaterThan(0)
-  await expect(page.getByRole('link', { name: 'Ver replay' })).toHaveAttribute('href', /^\/replay\/[0-9a-f-]{36}$/)
+  // The seed is revealed at the end and checked in the browser against the commitment.
+  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
 
   // Rematch: the series keeps each winner's chaos hand (the draft stake goes to the winners).
   await page.getByRole('button', { name: 'Revanche' }).click()
```

Apply to `frontend/src/games/blackjack/BlackjackTable.sound.test.tsx`:

```diff
diff --git a/frontend/src/games/blackjack/BlackjackTable.sound.test.tsx b/frontend/src/games/blackjack/BlackjackTable.sound.test.tsx
index 369dfc6..6f1451a 100644
--- a/frontend/src/games/blackjack/BlackjackTable.sound.test.tsx
+++ b/frontend/src/games/blackjack/BlackjackTable.sound.test.tsx
@@ -30,7 +30,7 @@ describe('BlackjackTable sounds', () => {
     expect(vi.mocked(play).mock.calls.filter(([sfx]) => sfx === 'card')).toHaveLength(2)
   })
 
-  it('stays silent in replays, which are for study', () => {
+  it('stays silent without the reward layer (a bare table)', () => {
     const { rerender } = render(<BlackjackTable view={view([], [])} names={['Ana']} />)
     rerender(<BlackjackTable view={view(['9D'], ['TS', '6S'])} names={['Ana']} />)
     expect(play).not.toHaveBeenCalled()
```

Apply to `frontend/src/games/blackjack/links.test.ts`:

```diff
diff --git a/frontend/src/games/blackjack/links.test.ts b/frontend/src/games/blackjack/links.test.ts
index 844e6a7..cae7635 100644
--- a/frontend/src/games/blackjack/links.test.ts
+++ b/frontend/src/games/blackjack/links.test.ts
@@ -1,7 +1,7 @@
 import { describe, expect, it } from 'vitest'
-import { isMatchId, isReplayPath, isRoomToken } from './links'
+import { isRoomToken } from './links'
 
-describe('room and replay links', () => {
+describe('room links', () => {
   it('accepts only the server-made room token shape (43 base64url characters)', () => {
     expect(isRoomToken('a'.repeat(43))).toBe(true)
     expect(isRoomToken('Ab9_-'.repeat(8) + 'xyz')).toBe(true)
@@ -9,16 +9,4 @@ describe('room and replay links', () => {
       expect(isRoomToken(bad)).toBe(false)
     }
   })
-
-  it('follows only replay paths on this site', () => {
-    expect(isReplayPath('/replay/0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b')).toBe(true)
-    for (const bad of ['https://evil.example/replay/x', '//evil.example', '/replay/../../me', '/replay/', 'javascript:alert(1)']) {
-      expect(isReplayPath(bad)).toBe(false)
-    }
-  })
-
-  it('accepts only UUID match ids', () => {
-    expect(isMatchId('0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b')).toBe(true)
-    for (const bad of ['', '..', 'match-1', '0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b/x']) expect(isMatchId(bad)).toBe(false)
-  })
 })
```

Apply to `frontend/src/games/poker/PokerTable.test.tsx`:

```diff
diff --git a/frontend/src/games/poker/PokerTable.test.tsx b/frontend/src/games/poker/PokerTable.test.tsx
index 0e09c2c..06a3178 100644
--- a/frontend/src/games/poker/PokerTable.test.tsx
+++ b/frontend/src/games/poker/PokerTable.test.tsx
@@ -94,11 +94,6 @@ describe('PokerTable', () => {
     expect(presets(short, { ...short.you!, raise: { min: 100, max: 100 } })).toEqual({ half: 100, pot: 100, max: 100 })
   })
 
-  it('shows every card in a replay', () => {
-    const seats = pokerView().seats.map((s, i) => ({ ...s, hole: [['AS', 'KH'], ['QC', 'QD'], ['2C', '3D']][i]! }))
-    render(<PokerTable view={pokerView({ seats, you: null })} names={NAMES} />)
-    expect(within(screen.getByRole('region', { name: 'A Rocha' })).getByRole('img', { name: 'dama de ouros' })).toBeInTheDocument()
-  })
 })
 
 describe('PokerTable, the approved layout (DESIGN.md "Mesa de poker")', () => {
```

Apply to `frontend/src/i18n/i18n.test.ts`:

```diff
diff --git a/frontend/src/i18n/i18n.test.ts b/frontend/src/i18n/i18n.test.ts
index 8d5011c..6d13fb0 100644
--- a/frontend/src/i18n/i18n.test.ts
+++ b/frontend/src/i18n/i18n.test.ts
@@ -24,7 +24,7 @@ const ERROR_CODES = [
   'METHOD_NOT_ALLOWED', 'USERNAME_TAKEN', 'INVALID_CREDENTIALS', 'NOT_A_GUEST', 'ROOM_NOT_FOUND',
   'ROOM_FULL', 'ROOM_CLOSED', 'NOT_HOST', 'MATCH_NOT_FOUND', 'MATCH_IN_PROGRESS', 'NOT_ENOUGH_PLAYERS',
   'SEAT_TAKEN', 'NOT_YOUR_TURN', 'ILLEGAL_ACTION', 'STALE_ACTION', 'CARD_NOT_PLAYABLE',
-  'REPLAY_NOT_AVAILABLE', 'REPLAY_ABORTED', 'REPLAY_OUTDATED', 'INTERNAL_ERROR', 'NETWORK',
+  'INTERNAL_ERROR', 'NETWORK',
 ]
 
 describe('detectLocale', () => {
```

Delete `frontend/src/pages/ReplayPage.test.tsx`:

```bash
git rm frontend/src/pages/ReplayPage.test.tsx
```

Apply to `frontend/src/pages/RoomPage.test.tsx`:

```diff
diff --git a/frontend/src/pages/RoomPage.test.tsx b/frontend/src/pages/RoomPage.test.tsx
index 4a9e693..9201c9a 100644
--- a/frontend/src/pages/RoomPage.test.tsx
+++ b/frontend/src/pages/RoomPage.test.tsx
@@ -64,23 +64,43 @@ describe('RoomPage', () => {
     expect(FakeSocket.instances.length).toBeGreaterThan(1)
   })
 
-  it('links the replay only when the server sent a replay path of this site', async () => {
+  it('checks the revealed seed against the commitment on the podium', async () => {
     renderApp(`/r/${TOKEN}`)
     await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
     const socket = FakeSocket.instances[0]!
     act(() => socket.open())
     act(() => socket.receive(roomState()))
-    const over = (replay_url: string) => ({
-      type: 'match_over', match_id: 'm1', seed: '00', commit: 'ab', replay_url,
-      result: { winners: [0], scores: { '0': 1200, '1': 800 }, seats: ['ana_1', 'Bot 2'], data: {} },
+    // SHA-256(16 zero bytes || "match-1"), as the backend commits it.
+    const commit = '4b18f951572b27117c9b0b227b27e84abead9eed760bde02ad1dcbdbc0afa75a'
+    const over = (match_id: string, seed: string) => ({
+      type: 'match_over', match_id, seed, commit,
+      result: { winners: [1], scores: { '0': 800, '1': 1200 }, seats: ['ana_1', 'Bot 2'], data: {} },
     })
-    act(() => socket.receive(over('https://evil.example/steal')))
+    act(() => socket.receive(over('match-1', '00'.repeat(16))))
     expect(await screen.findByRole('heading', { name: 'Pódio' })).toBeInTheDocument()
-    expect(screen.queryByRole('link', { name: 'Ver replay' })).toBeNull()
-    act(() => socket.receive(over('/replay/0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b')))
-    expect(await screen.findByRole('link', { name: 'Ver replay' })).toHaveAttribute(
-      'href', '/replay/0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b',
-    )
+    expect(await screen.findByText('✓ Partida verificada')).toBeInTheDocument()
+    expect(screen.getByText(commit)).toBeInTheDocument()
+    act(() => socket.receive(over('match-2', '00'.repeat(16))))
+    expect(await screen.findByText('✗ A seed NÃO confere com o compromisso')).toBeInTheDocument()
+  })
+
+  it('keeps a member without a seat in the lobby while a match runs: there are no spectators', async () => {
+    renderApp(`/r/${TOKEN}`)
+    await waitFor(() => expect(FakeSocket.instances).toHaveLength(1))
+    const socket = FakeSocket.instances[0]!
+    act(() => socket.open())
+    const seats = [
+      { kind: 'user', name: 'bia_2', user_id: 'u2', connected: true, bot_controlled: false },
+      { kind: 'bot', name: 'Bot 2', user_id: null, connected: true, bot_controlled: false },
+    ]
+    act(() => socket.receive(roomState({
+      host_id: 'u2',
+      lobby: [{ user_id: 'u2', name: 'bia_2', connected: true }, null],
+      members: [{ user_id: 'u2', name: 'bia_2' }, { user_id: ME.id, name: 'ana_1' }],
+      match: { id: 'm1', commit: 'ab', version: 3, finished: false, seats },
+    })))
+    expect(await screen.findByRole('status')).toHaveTextContent('Partida em andamento: você entra na próxima.')
+    expect(screen.queryByRole('button', { name: 'Sentar' })).toBeNull()
   })
 
   it('asks before closing the room', async () => {
@@ -201,7 +221,7 @@ describe('RoomPage', () => {
       { kind: 'bot', name: 'Bot 2', user_id: null, connected: true, bot_controlled: false },
     ]
     const over = (winners: number[]) => ({
-      type: 'match_over', match_id: 'm1', seed: '00', commit: 'ab', replay_url: '/replay/0b0f7a2e-1d3c-4e5f-8a9b-0c1d2e3f4a5b',
+      type: 'match_over', match_id: 'm1', seed: '00', commit: 'ab',
       result: { winners, scores: { '0': 1200, '1': 800 }, seats: ['ana_1', 'Bot 2'], data: {} },
     })
     async function finishedRoom() {
```

Apply to `frontend/src/stores/room.test.ts`:

```diff
diff --git a/frontend/src/stores/room.test.ts b/frontend/src/stores/room.test.ts
index 5c6667c..18c25a5 100644
--- a/frontend/src/stores/room.test.ts
+++ b/frontend/src/stores/room.test.ts
@@ -98,8 +98,8 @@ describe('room store', () => {
   it('forgets the previous result when the rematch starts', () => {
     const socket = connected()
     socket.receive(view(9, 'm1'))
-    socket.receive({ type: 'match_over', match_id: 'm1', result: { winners: [0], scores: {}, seats: [], data: {} }, seed: 'ab', commit: 'cd', replay_url: '/replay/m1' })
-    expect(useRoomStore.getState().over?.replayUrl).toBe('/replay/m1')
+    socket.receive({ type: 'match_over', match_id: 'm1', result: { winners: [0], scores: {}, seats: [], data: {} }, seed: 'ab', commit: 'cd' })
+    expect(useRoomStore.getState().over).toMatchObject({ matchId: 'm1', seed: 'ab', commit: 'cd' })
     socket.receive(view(0, 'm2'))
     expect(useRoomStore.getState().over).toBeNull()
     expect(useRoomStore.getState().match?.id).toBe('m2')
```

Apply to `frontend/src/table/useTableMotion.test.tsx`:

```diff
diff --git a/frontend/src/table/useTableMotion.test.tsx b/frontend/src/table/useTableMotion.test.tsx
index 427258f..e6494e1 100644
--- a/frontend/src/table/useTableMotion.test.tsx
+++ b/frontend/src/table/useTableMotion.test.tsx
@@ -59,7 +59,7 @@ describe('the table’s motion layer', () => {
     expect(tags()).toEqual(['Apostou 300'])
   })
 
-  it('stays still on a replay', () => {
+  it('stays still without the reward layer (a bare table)', () => {
     const { rerender } = render(<PokerTable view={pokerView({ history: [] })} names={NAMES} />)
     rerender(<PokerTable view={pokerView({ history: [line(1, 'raise', 300)] })} names={NAMES} />)
     act(() => vi.advanceTimersByTime(10))
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd backend && uv run pytest -q tests/adversarial/test_hidden_info.py tests/adversarial/test_rules_abuse.py tests/integration/test_pause.py tests/integration/test_poker_rooms.py tests/integration/test_realtime.py tests/integration/test_rooms_api.py tests/integration/test_rules_version.py tests/property/test_blackjack_properties.py tests/unit/engine/test_blackjack_rules.py tests/unit/engine/test_poker_events.py tests/unit/engine/test_poker_rules.py
```

Expected: pytest stops while it loads `tests/adversarial/conftest.py`, which imports `tests/integration/test_realtime.py`, which imports the new module: `ModuleNotFoundError: No module named 'app.services.verification'`.

```bash
cd frontend && npx vitest run src/games/blackjack/BlackjackTable.sound.test.tsx src/games/blackjack/links.test.ts src/games/poker/PokerTable.test.tsx src/i18n/i18n.test.ts src/pages/RoomPage.test.tsx src/stores/room.test.ts src/table/useTableMotion.test.tsx
```

Expected: Test Files 1 failed | 6 passed (7); Tests 2 failed | 76 passed (78).

- `src/pages/RoomPage.test.tsx > RoomPage > checks the revealed seed against the commitment on the podium`
- `src/pages/RoomPage.test.tsx > RoomPage > keeps a member without a seat in the lobby while a match runs: there are no spectators`

- [ ] **Step 3: The engine.**

Apply to `backend/app/engine/blackjack/rules.py`:

```diff
diff --git a/backend/app/engine/blackjack/rules.py b/backend/app/engine/blackjack/rules.py
index 5417cb0..3d8aecc 100644
--- a/backend/app/engine/blackjack/rules.py
+++ b/backend/app/engine/blackjack/rules.py
@@ -731,14 +731,8 @@ class BlackjackRules:
 
     # ------------------------------------------------------------------ views
     def view(self, state: BlackjackState, seat: SeatId | None) -> View:
-        return self._render(state, seat, full=False)
-
-    def replay_view(self, state: BlackjackState) -> View:
-        return self._render(state, None, full=True)
-
-    def _render(self, state: BlackjackState, seat: SeatId | None, *, full: bool) -> View:
         target = self.target(state)
-        reveal_dealer = full or state.dealer_revealed
+        reveal_dealer = state.dealer_revealed
         dealer_cards = list(state.dealer) if reveal_dealer else list(state.dealer[:1])
         view: View = {
             "game": GAME,
@@ -757,17 +751,14 @@ class BlackjackRules:
             "seats": [self._render_seat(s, target) for s in state.seats],
             "turn": {"seat": state.turn[0], "hand": state.turn[1]} if state.turn else None,
             "events": {
-                "active": [self._render_event(e, full) for e in state.scheduler.active],
-                "pending": [self._render_event(e, full) for e in state.scheduler.pending],
+                "active": [self._render_event(e) for e in state.scheduler.active],
+                "pending": [self._render_event(e) for e in state.scheduler.pending],
             },
             "draft": {"enabled": state.draft.turn > 0, "stake": state.draft.stake},
             "shoe_remaining": len(state.shoe) - state.shoe_pos,
             "last_round": self._render_last_round(state.last_round),
             "you": None,
         }
-        if full:
-            view["curse_index"] = state.curse_index
-            view["shoe_pos"] = state.shoe_pos
         if seat is not None and 0 <= seat < len(state.seats):
             me = state.seats[seat]
             view["you"] = {
@@ -819,8 +810,8 @@ class BlackjackRules:
         }
 
     def _render_seat(self, seat: Seat, target: int) -> dict[str, Any]:
-        """Public seat data. Chaos hands are never listed here, not even in replays: they carry
-        over to the room's next match. A seat sees its own hand only under ``view()["you"]``."""
+        """Public seat data. Chaos hands are never listed here: they carry over to the room's
+        next match. A seat sees its own hand only under ``view()["you"]``."""
         return {
             "seat": seat.seat,
             "chips": seat.chips,
@@ -846,16 +837,14 @@ class BlackjackRules:
             "pending_discard": seat.pending_discard,
         }
 
-    def _render_event(self, event: Any, full: bool) -> dict[str, Any]:
-        out = {
+    def _render_event(self, event: Any) -> dict[str, Any]:
+        """Public event data only: the secret values never leave the server."""
+        return {
             "id": event.card_id,
             "params": dict(event.params),
             "owner": event.owner,
             "remaining": event.remaining,
         }
-        if full:
-            out["secret"] = dict(event.secret)
-        return out
 
     def apply_all(self, state: BlackjackState, actions: Sequence[Action]) -> BlackjackState:
         """Replay helper: apply a sequence of actions."""
```

Apply to `backend/app/engine/core/types.py`:

```diff
diff --git a/backend/app/engine/core/types.py b/backend/app/engine/core/types.py
index 15ac802..f163b05 100644
--- a/backend/app/engine/core/types.py
+++ b/backend/app/engine/core/types.py
@@ -66,6 +66,4 @@ class GameRules[S](Protocol):
 
     def view(self, state: S, seat: SeatId | None) -> View: ...
 
-    def replay_view(self, state: S) -> View: ...
-
     def outcome(self, state: S) -> Outcome | None: ...
```

Apply to `backend/app/engine/events/catalog.py`:

```diff
diff --git a/backend/app/engine/events/catalog.py b/backend/app/engine/events/catalog.py
index 1957c90..96a0969 100644
--- a/backend/app/engine/events/catalog.py
+++ b/backend/app/engine/events/catalog.py
@@ -51,8 +51,7 @@ class ActiveEvent:
     """An announced or active chaos event.
 
     ``params`` are public (announced with the event, drawn from the public ``events`` stream).
-    ``secret`` holds hidden values drawn from the ``secret`` stream; it never reaches a player
-    view, only the replay after the match.
+    ``secret`` holds hidden values drawn from the ``secret`` stream; it never leaves the server.
     """
 
     card_id: str
```

Apply to `backend/app/engine/poker/rules.py`:

```diff
diff --git a/backend/app/engine/poker/rules.py b/backend/app/engine/poker/rules.py
index ab27883..01929c3 100644
--- a/backend/app/engine/poker/rules.py
+++ b/backend/app/engine/poker/rules.py
@@ -717,12 +717,6 @@ class PokerRules:
 
     # ------------------------------------------------------------------ views
     def view(self, state: PokerState, seat: SeatId | None) -> View:
-        return self._render(state, seat, full=False)
-
-    def replay_view(self, state: PokerState) -> View:
-        return self._render(state, None, full=True)
-
-    def _render(self, state: PokerState, seat: SeatId | None, *, full: bool) -> View:
         cfg = state.config
         level = (max(state.hand_no, 1) - 1) // cfg.hands_per_level
         wild = self.wild_card(state)
@@ -746,7 +740,7 @@ class PokerRules:
             "big_blind": state.bb_seat,
             "street": state.street.value,
             "board": list(state.board),
-            "wild_index": state.wild_index if (full or wild is not None) else None,
+            "wild_index": state.wild_index if wild is not None else None,
             "inverted": state.inverted,
             "pot": sum(p.invested for p in state.players),
             "pots": [
@@ -756,7 +750,7 @@ class PokerRules:
             "to_act": state.to_act,
             "current_bet": state.current_bet,
             "min_raise_to": self.min_raise_to(state),
-            "seats": [self._render_seat(p, full) for p in state.players],
+            "seats": [self._render_seat(p) for p in state.players],
             "history": [
                 {
                     "seat": a.seat,
@@ -768,14 +762,13 @@ class PokerRules:
                 for a in state.history
             ],
             "events": {
-                "active": [self._render_event(e, full) for e in state.scheduler.active],
-                "pending": [self._render_event(e, full) for e in state.scheduler.pending],
+                "active": [self._render_event(e) for e in state.scheduler.active],
+                "pending": [self._render_event(e) for e in state.scheduler.pending],
             },
             "draft": {"enabled": state.draft.turn > 0, "stake": state.draft.stake},
             "spy": None
             if state.spy is None
-            else {"spy": state.spy.spy, "target": state.spy.target}
-            | ({"card": state.spy.card} if full else {}),
+            else {"spy": state.spy.spy, "target": state.spy.target},
             "last_hand": self._render_last_hand(state.last_hand),
             "recent_hands": [self._render_hand(h) for h in state.recent_hands],
             "you": None,
@@ -805,9 +798,9 @@ class PokerRules:
             "spied": spied,
         }
 
-    def _render_seat(self, p: Player, full: bool) -> dict[str, Any]:
+    def _render_seat(self, p: Player) -> dict[str, Any]:
         """Public seat data: never the hole cards (only their count) nor the chaos hand."""
-        out: dict[str, Any] = {
+        return {
             "seat": p.seat,
             "chips": p.chips,
             "eliminated": p.eliminated,
@@ -826,9 +819,6 @@ class PokerRules:
             "chaos_hand": None,
             "pending_discard": p.pending_discard,
         }
-        if full:
-            out["hole"] = list(p.hole)
-        return out
 
     def _render_last_hand(self, last: HandResult | None) -> dict[str, Any] | None:
         return None if last is None else self._render_hand(last)
@@ -856,16 +846,14 @@ class PokerRules:
             "eliminated": list(last.eliminated),
         }
 
-    def _render_event(self, event: ActiveEvent, full: bool) -> dict[str, Any]:
-        out = {
+    def _render_event(self, event: ActiveEvent) -> dict[str, Any]:
+        """Public event data only: the secret values never leave the server."""
+        return {
             "id": event.card_id,
             "params": dict(event.params),
             "owner": event.owner,
             "remaining": event.remaining,
         }
-        if full:
-            out["secret"] = dict(event.secret)
-        return out
 
     def apply_all(self, state: PokerState, actions: Sequence[Action]) -> PokerState:
         """Replay helper: apply a sequence of actions."""
```

Apply to `backend/app/engine/version.py`:

```diff
diff --git a/backend/app/engine/version.py b/backend/app/engine/version.py
index fcc18f6..7200394 100644
--- a/backend/app/engine/version.py
+++ b/backend/app/engine/version.py
@@ -1,7 +1,7 @@
 """The version of the game rules a match was played under.
 
-Bump it whenever the same seed and the same actions would replay to a different match (a new
-trigger, a changed rule). Matches store it; replays and recovery refuse any other version.
+Bump it whenever the same seed and the same actions would re-simulate a different match (a new
+trigger, a changed rule). Matches store it; recovery and the verify CLI refuse any other version.
 """
 
 # 2: random chaos triggers for every card (F2). 3: a short big blind keeps the full call.
```

- [ ] **Step 4: The services.**

Apply to `backend/app/api/rooms.py`:

```diff
diff --git a/backend/app/api/rooms.py b/backend/app/api/rooms.py
index 6cc2a21..62c8ba6 100644
--- a/backend/app/api/rooms.py
+++ b/backend/app/api/rooms.py
@@ -1,7 +1,7 @@
 from __future__ import annotations
 
 import uuid
-from typing import Any, Literal
+from typing import Literal
 
 from fastapi import APIRouter, Depends, Request, status
 from pydantic import BaseModel
@@ -9,7 +9,6 @@ from pydantic import BaseModel
 from app.api.deps import LimitsDep, UserDep
 from app.core.origin import require_trusted_origin
 from app.engine.catalog import CATALOG
-from app.services.replays import build_replay
 from app.services.room_config import RoomConfig
 from app.services.rooms import RoomService
 
@@ -85,8 +84,3 @@ async def room_summary(token: str, request: Request) -> RoomSummary:
 async def events_catalog(game: Literal["blackjack", "poker"] | None = None) -> list[EventCardOut]:
     cards = CATALOG.for_game(game) if game else CATALOG.all()
     return [EventCardOut.model_validate(card.metadata()) for card in cards]
-
-
-@router.get("/replays/{match_id}")
-async def replay(match_id: uuid.UUID, request: Request) -> dict[str, Any]:
-    return await build_replay(request.app.state.db, match_id)
```

Apply to `backend/app/core/config.py`:

```diff
diff --git a/backend/app/core/config.py b/backend/app/core/config.py
index 9e31e52..500be39 100644
--- a/backend/app/core/config.py
+++ b/backend/app/core/config.py
@@ -35,7 +35,7 @@ class Settings(BaseSettings):
     room_idle_seconds: PositiveFloat = 600
     # A client that stops reading is dropped after this long, so it cannot hold a room's lock.
     send_timeout_seconds: PositiveFloat = 2
-    max_room_members: PositiveInt = 24  # players and spectators
+    max_room_members: PositiveInt = 24  # the seated and those waiting for the next match
     max_tabs_per_member: PositiveInt = 4
 
 
```

Apply to `backend/app/core/messages.py`:

```diff
diff --git a/backend/app/core/messages.py b/backend/app/core/messages.py
index c973519..078d3d5 100644
--- a/backend/app/core/messages.py
+++ b/backend/app/core/messages.py
@@ -76,18 +76,6 @@ MESSAGES: dict[str, dict[Locale, str]] = {
         "pt-BR": "Essa carta não pode ser jogada agora.",
         "en": "That card cannot be played now.",
     },
-    "REPLAY_NOT_AVAILABLE": {
-        "pt-BR": "O replay fica disponível quando a partida termina.",
-        "en": "The replay is available once the match ends.",
-    },
-    "REPLAY_ABORTED": {
-        "pt-BR": "Essa partida foi interrompida antes do fim e não tem replay.",
-        "en": "This match was stopped before the end and has no replay.",
-    },
-    "REPLAY_OUTDATED": {
-        "pt-BR": "Replay indisponível: regras antigas.",
-        "en": "Replay unavailable: old rules.",
-    },
     "INTERNAL_ERROR": {
         "pt-BR": "Algo deu errado do nosso lado.",
         "en": "Something went wrong on our side.",
```

Apply to `backend/app/scripts/verify.py`:

```diff
diff --git a/backend/app/scripts/verify.py b/backend/app/scripts/verify.py
index c3cd8d4..ba70643 100644
--- a/backend/app/scripts/verify.py
+++ b/backend/app/scripts/verify.py
@@ -13,7 +13,7 @@ import uuid
 
 from app.core.config import get_settings
 from app.db.session import Database
-from app.services.replays import verify_match
+from app.services.verification import verify_match
 
 
 async def run(match_id: uuid.UUID) -> int:
```

Apply to `backend/app/services/matches.py`:

```diff
diff --git a/backend/app/services/matches.py b/backend/app/services/matches.py
index 13e32ff..8690a30 100644
--- a/backend/app/services/matches.py
+++ b/backend/app/services/matches.py
@@ -152,7 +152,7 @@ class MatchService:
         outcome = match.adapter.rules.outcome(match.state)
         assert outcome is not None
         # Every seat's chaos hand seeds the room's next match, but other players' hands are
-        # never revealed (decision 3): they stay out of match_over, the saved result and replays.
+        # never revealed (decision 3): they stay out of match_over and the saved result.
         result = {
             "winners": list(outcome.winners),
             "scores": {str(k): v for k, v in outcome.scores.items()},
@@ -181,7 +181,6 @@ class MatchService:
                 "result": result,
                 "seed": match.seed.hex(),
                 "commit": match.commit,
-                "replay_url": f"/replay/{match.id}",
             }
         )
 
```

Delete `backend/app/services/replays.py`:

```bash
git rm backend/app/services/replays.py
```

Apply to `backend/app/services/runtime.py`:

```diff
diff --git a/backend/app/services/runtime.py b/backend/app/services/runtime.py
index 95d9e4c..4209619 100644
--- a/backend/app/services/runtime.py
+++ b/backend/app/services/runtime.py
@@ -195,10 +195,14 @@ class RoomRuntime:
         return {"by": str(self.pause.by), "name": self.pause.name, "resume_in": resume_in}
 
     def view_payload(self, user_id: uuid.UUID) -> dict[str, Any] | None:
+        """The match as one seat sees it. There are no spectators: a member without a seat in this
+        match waits in the lobby and gets no view."""
         match = self.match
         if match is None:
             return None
         seat = match.seat_of(user_id)
+        if seat is None:
+            return None
         now = time.monotonic()
         return {
             "type": "match_view",
```

Create `backend/app/services/verification.py` (the whole file):

```python
"""Verification of a finished match, end to end: the seed against its public commit, every logged
action against the engine, and the re-simulated result against the stored one. Used by the
``verify`` CLI (``python -m app.scripts.verify <match_id>``)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Any

from app.db.models import Match
from app.db.repositories import rooms as repo
from app.db.session import Database
from app.engine.core.commit import verify_commit
from app.engine.core.types import EngineError
from app.engine.version import RULES_VERSION
from app.services.games import GameAdapter, adapter_for
from app.services.room_config import parse_room_config


@dataclass(frozen=True)
class Verification:
    ok: bool
    message: str


def initial_state(match: Match) -> tuple[GameAdapter, Any]:
    """The engine state a stored match started from (its config, seats, chaos hands and seed)."""
    adapter = adapter_for(match.game)
    hands = tuple(tuple(seat.get("initial_hand", [])) for seat in match.seats)
    config = adapter.build_config(parse_room_config(match.config), len(match.seats), hands)
    return adapter, adapter.rules.setup(config, match.seed)


async def verify_match(db: Database, match_id: uuid.UUID) -> Verification:
    async with db.session() as session:
        match = await repo.get_match(session, match_id)
        if match is None:
            return Verification(False, "partida não encontrada")
        if match.status == "aborted":
            return Verification(False, "a partida foi interrompida antes do fim")
        if match.status != "finished":
            return Verification(False, "a partida ainda não terminou")
        if match.rules_version != RULES_VERSION:
            # Old rules would re-simulate a different match.
            return Verification(False, "verificação indisponível: regras antigas")
        rows = await repo.actions(session, match_id)
    if not verify_commit(match.seed, str(match.id), match.seed_commit):
        return Verification(False, "a seed não confere com o commit")
    adapter, state = initial_state(match)
    for row in rows:
        try:
            state = adapter.rules.apply(state, adapter.action_from_json(row.action)).state
        except EngineError:
            return Verification(False, f"a ação {row.seq} não é válida")
    outcome = adapter.rules.outcome(state)
    stored = match.result or {}
    if outcome is None or (
        list(outcome.winners) != stored.get("winners")
        or {str(k): v for k, v in outcome.scores.items()} != stored.get("scores")
    ):
        return Verification(False, "o resultado re-simulado não confere")
    return Verification(True, "verificado")
```

- [ ] **Step 5: The frontend.**

Apply to `frontend/src/app/router.tsx`:

```diff
diff --git a/frontend/src/app/router.tsx b/frontend/src/app/router.tsx
index ecaefe4..8306076 100644
--- a/frontend/src/app/router.tsx
+++ b/frontend/src/app/router.tsx
@@ -2,13 +2,11 @@ import { createBrowserRouter, type RouteObject } from 'react-router'
 import { HubPage } from '../pages/HubPage'
 import { LoginPage } from '../pages/LoginPage'
 import { NotFoundPage } from '../pages/NotFoundPage'
-import { ReplayPage } from '../pages/ReplayPage'
 import { RoomPage } from '../pages/RoomPage'
 import { SettingsPage } from '../pages/SettingsPage'
 import { AppShell } from './AppShell'
 import { RequireAuth } from './RequireAuth'
 
-// Replays are public: anyone with the link can watch and verify a finished match.
 export const routes: RouteObject[] = [
   {
     element: <AppShell />,
@@ -17,7 +15,6 @@ export const routes: RouteObject[] = [
       { path: '/entrar', element: <LoginPage /> },
       { path: '/config', element: <RequireAuth><SettingsPage /></RequireAuth> },
       { path: '/r/:token', element: <RequireAuth><RoomPage /></RequireAuth> },
-      { path: '/replay/:id', element: <ReplayPage /> },
       { path: '*', element: <NotFoundPage /> },
     ],
   },
```

Apply to `frontend/src/games/blackjack/BlackjackTable.tsx`:

```diff
diff --git a/frontend/src/games/blackjack/BlackjackTable.tsx b/frontend/src/games/blackjack/BlackjackTable.tsx
index ea0961a..74decc2 100644
--- a/frontend/src/games/blackjack/BlackjackTable.tsx
+++ b/frontend/src/games/blackjack/BlackjackTable.tsx
@@ -22,10 +22,10 @@ const ACTION_ORDER: BlackjackActionKind[] = ['hit', 'stand', 'double', 'split',
 export interface BlackjackTableProps {
   view: BlackjackView
   names: string[]
-  onAction?: (action: ActionPayload) => void // omitted = read-only (spectator/replay)
+  onAction?: (action: ActionPayload) => void // omitted = read-only (the match is over)
   deadlines?: Record<string, number> // seat -> epoch ms
   held?: number | null // overrides the balance the reward layer holds (tests)
-  rewards?: boolean // stage outcomes, wins and sounds: the live table only, never replays
+  rewards?: boolean // stage outcomes, wins and sounds (the room's table); off, the table is bare
   /** Controls for the table's header (the pause), right of its numbers. */
   toolbar?: ReactNode
 }
```

Delete `frontend/src/games/blackjack/RoundOutcome.tsx`:

```bash
git rm frontend/src/games/blackjack/RoundOutcome.tsx
```

Apply to `frontend/src/games/blackjack/links.ts`:

```diff
diff --git a/frontend/src/games/blackjack/links.ts b/frontend/src/games/blackjack/links.ts
index d6f7cb6..39c5520 100644
--- a/frontend/src/games/blackjack/links.ts
+++ b/frontend/src/games/blackjack/links.ts
@@ -1,14 +1,5 @@
 /** Room tokens are 32 random bytes in base64url (43 characters), exactly as the server makes them. */
 const ROOM_TOKEN = /^[A-Za-z0-9_-]{43}$/
-const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
-const MATCH_ID = new RegExp(`^${UUID}$`)
-const REPLAY_PATH = new RegExp(`^/replay/${UUID}$`)
 
 /** Anything else in /r/:token (e.g. "..") is refused before it reaches the socket. */
 export const isRoomToken = (value: string): boolean => ROOM_TOKEN.test(value)
-
-/** The client navigates only to replay paths of this site, whatever the server sent. */
-export const isReplayPath = (value: string): boolean => REPLAY_PATH.test(value)
-
-/** Match ids are UUIDs; anything else in /replay/:id is refused before it reaches the API. */
-export const isMatchId = (value: string): boolean => MATCH_ID.test(value)
```

Delete `frontend/src/games/poker/HandOutcome.tsx`:

```bash
git rm frontend/src/games/poker/HandOutcome.tsx
```

Apply to `frontend/src/games/poker/PokerTable.tsx`:

```diff
diff --git a/frontend/src/games/poker/PokerTable.tsx b/frontend/src/games/poker/PokerTable.tsx
index 7016f43..9590568 100644
--- a/frontend/src/games/poker/PokerTable.tsx
+++ b/frontend/src/games/poker/PokerTable.tsx
@@ -22,9 +22,9 @@ import { TableCard } from './TableCard'
 export interface PokerTableProps {
   view: PokerView
   names: string[]
-  onAction?: (action: ActionPayload) => void // omitted = read-only (spectator/replay)
+  onAction?: (action: ActionPayload) => void // omitted = read-only (the match is over)
   deadlines?: Record<string, number> // seat -> epoch ms
-  /** The reward layer for this table (PokerRewardLayer); the live table only, never replays. */
+  /** The reward layer for this table (PokerRewardLayer); omitted, the table is bare and still. */
   rewards?: ReactNode
   /** Controls for the table's header (the pause), right of the hand and blinds. */
   toolbar?: ReactNode
@@ -41,7 +41,7 @@ export function PokerTable(props: PokerTableProps) {
   const d = useTableData(props.view, props.names)
   const root = useRef<HTMLDivElement>(null)
   const live = useRef<HTMLParagraphElement>(null)
-  // The motion layer plays on the live table only (it comes with the reward layer); replays stay still.
+  // The motion layer comes with the reward layer; a bare table stays still.
   useTableMotion(root, live, props.view, { enabled: props.rewards !== undefined, staging: d.staging, names: props.names })
   useTableAmbient(root, { desk: desktop, enabled: props.rewards !== undefined })
   return (
```

Apply to `frontend/src/games/poker/SeatPlaque.tsx`:

```diff
diff --git a/frontend/src/games/poker/SeatPlaque.tsx b/frontend/src/games/poker/SeatPlaque.tsx
index a3e840a..c312a1f 100644
--- a/frontend/src/games/poker/SeatPlaque.tsx
+++ b/frontend/src/games/poker/SeatPlaque.tsx
@@ -36,7 +36,7 @@ export interface SeatPlaqueProps {
   name: string
   isTurn: boolean
   deadline?: number
-  /** Cards shown face up on the plate: a replay's, or the one card the viewer spied. */
+  /** Cards shown face up on the plate: a staged showdown's, or the one card the viewer spied. */
   faceUp?: (string | null)[]
   /** Which of faceUp the viewer spied: that card gets the chaos ring. */
   spiedIndex?: number | null
@@ -66,7 +66,7 @@ export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spiedIndex =
   const status = seat.eliminated ? t('poker.out') : seat.folded ? t('poker.folded') : seat.all_in ? t('poker.allIn') : null
   const allIn = status !== null && !seat.eliminated && !seat.folded
   const cards = faceUp ?? Array<null>(seat.cards).fill(null)
-  const showing = faceUp !== undefined && spiedIndex === null // a replay: every card face up, side by side
+  const showing = faceUp !== undefined && spiedIndex === null // a showdown: every card face up, side by side
   const stat = (count: number) => rate(count, seat.stats.hands)
   const pill = !desk && seat.bet > 0
   const seconds = useSecondsLeft(isTurn ? deadline : undefined)
```

Apply to `frontend/src/games/poker/tableData.ts`:

```diff
diff --git a/frontend/src/games/poker/tableData.ts b/frontend/src/games/poker/tableData.ts
index d437aad..7008996 100644
--- a/frontend/src/games/poker/tableData.ts
+++ b/frontend/src/games/poker/tableData.ts
@@ -35,8 +35,6 @@ export function useTableData(view: PokerView, names: string[]) {
   const spiedIndex = (seat: number): number | null =>
     you?.spied && you.spied.seat === seat && view.seats[seat]!.cards === 2 ? (spy?.card ?? 0) : null
   const faceUp = (seat: number): (string | null)[] | undefined => {
-    const shown = view.seats[seat]?.hole
-    if (shown && shown.length > 0) return shown // replays show every card
     const index = spiedIndex(seat)
     if (index !== null) return [index === 0 ? you!.spied!.card : null, index === 1 ? you!.spied!.card : null]
     return undefined
```

Apply to `frontend/src/i18n/en.json`:

```diff
diff --git a/frontend/src/i18n/en.json b/frontend/src/i18n/en.json
index 9e22396..d926636 100644
--- a/frontend/src/i18n/en.json
+++ b/frontend/src/i18n/en.json
@@ -83,12 +83,14 @@
     "rematch": "Rematch",
     "waiting": "Waiting for the host to start…",
     "host": "Host",
-    "spectating": "Watching",
     "close": "Close room",
     "closed": "This room was closed.",
     "podium": "Podium",
     "chips": "{{count}} chips",
-    "replay": "Watch replay",
+    "verified": "Match verified",
+    "notVerified": "The seed does NOT match the commitment",
+    "seedAndCommit": "Seed and commitment",
+    "inProgress": "A match is in progress: you join the next one.",
     "bot": "Bot",
     "botPlaying": "bot playing",
     "offline": "offline",
@@ -189,23 +191,6 @@
       }
     }
   },
-  "replay": {
-    "title": "Replay",
-    "verified": "Deck verified: the seed matches the published commitment",
-    "notVerified": "The seed does NOT match the commitment",
-    "step": "Step {{step}}/{{total}}",
-    "play": "Play",
-    "pause": "Pause",
-    "prev": "Previous",
-    "next": "Next",
-    "seed": "Seed",
-    "commit": "Commitment",
-    "notFound": "Replay not found",
-    "notFoundBody": "Check the link: it points to a match that does not exist.",
-    "watch": "Watch",
-    "outcome": "Round {{round}} result",
-    "handOutcome": "Result of hand {{hand}}"
-  },
   "notFound": {
     "title": "Page not found",
     "body": "This address does not lead to any table.",
@@ -234,11 +219,8 @@
     "ILLEGAL_ACTION": "Illegal action.",
     "STALE_ACTION": "The table changed before your action arrived.",
     "CARD_NOT_PLAYABLE": "That card cannot be played now.",
-    "REPLAY_NOT_AVAILABLE": "The replay is available once the match ends.",
     "INTERNAL_ERROR": "Something went wrong on our side.",
     "NETWORK": "Cannot reach the server.",
-    "REPLAY_OUTDATED": "Replay unavailable: old rules.",
-    "REPLAY_ABORTED": "This match was stopped before the end and has no replay.",
     "GAME_PAUSED": "The table is paused.",
     "ALREADY_PAUSED": "The table is already paused.",
     "NOT_PAUSED": "The table is not paused.",
```

Apply to `frontend/src/i18n/pt-BR.json`:

```diff
diff --git a/frontend/src/i18n/pt-BR.json b/frontend/src/i18n/pt-BR.json
index 90b50f2..06d6269 100644
--- a/frontend/src/i18n/pt-BR.json
+++ b/frontend/src/i18n/pt-BR.json
@@ -83,12 +83,14 @@
     "rematch": "Revanche",
     "waiting": "Esperando o dono começar…",
     "host": "Dono",
-    "spectating": "Assistindo",
     "close": "Encerrar sala",
     "closed": "Esta sala foi encerrada.",
     "podium": "Pódio",
     "chips": "{{count}} fichas",
-    "replay": "Ver replay",
+    "verified": "Partida verificada",
+    "notVerified": "A seed NÃO confere com o compromisso",
+    "seedAndCommit": "Seed e compromisso",
+    "inProgress": "Partida em andamento: você entra na próxima.",
     "bot": "Bot",
     "botPlaying": "bot jogando",
     "offline": "desconectado",
@@ -189,23 +191,6 @@
       }
     }
   },
-  "replay": {
-    "title": "Replay",
-    "verified": "Baralho verificado: a seed confere com o compromisso publicado",
-    "notVerified": "A seed NÃO confere com o compromisso",
-    "step": "Passo {{step}}/{{total}}",
-    "play": "Reproduzir",
-    "pause": "Pausar",
-    "prev": "Anterior",
-    "next": "Próximo",
-    "seed": "Seed",
-    "commit": "Compromisso",
-    "notFound": "Replay não encontrado",
-    "notFoundBody": "Confira o link: ele aponta para uma partida que não existe.",
-    "watch": "Assistir",
-    "outcome": "Resultado da rodada {{round}}",
-    "handOutcome": "Resultado da mão {{hand}}"
-  },
   "notFound": {
     "title": "Página não encontrada",
     "body": "Este endereço não leva a nenhuma mesa.",
@@ -234,11 +219,8 @@
     "ILLEGAL_ACTION": "Jogada inválida.",
     "STALE_ACTION": "A mesa mudou antes da sua jogada chegar.",
     "CARD_NOT_PLAYABLE": "Essa carta não pode ser jogada agora.",
-    "REPLAY_NOT_AVAILABLE": "O replay fica disponível quando a partida termina.",
     "INTERNAL_ERROR": "Algo deu errado do nosso lado.",
     "NETWORK": "Sem conexão com o servidor.",
-    "REPLAY_OUTDATED": "Replay indisponível: regras antigas.",
-    "REPLAY_ABORTED": "Essa partida foi interrompida antes do fim e não tem replay.",
     "GAME_PAUSED": "A mesa está pausada.",
     "ALREADY_PAUSED": "A mesa já está pausada.",
     "NOT_PAUSED": "A mesa não está pausada.",
```

Apply to `frontend/src/net/openapi.json`:

```diff
diff --git a/frontend/src/net/openapi.json b/frontend/src/net/openapi.json
index 34353e0..78b36ad 100644
--- a/frontend/src/net/openapi.json
+++ b/frontend/src/net/openapi.json
@@ -809,51 +809,6 @@
         ]
       }
     },
-    "/api/replays/{match_id}": {
-      "get": {
-        "operationId": "replay_api_replays__match_id__get",
-        "parameters": [
-          {
-            "in": "path",
-            "name": "match_id",
-            "required": true,
-            "schema": {
-              "format": "uuid",
-              "title": "Match Id",
-              "type": "string"
-            }
-          }
-        ],
-        "responses": {
-          "200": {
-            "content": {
-              "application/json": {
-                "schema": {
-                  "additionalProperties": true,
-                  "title": "Response Replay Api Replays  Match Id  Get",
-                  "type": "object"
-                }
-              }
-            },
-            "description": "Successful Response"
-          },
-          "422": {
-            "content": {
-              "application/json": {
-                "schema": {
-                  "$ref": "#/components/schemas/HTTPValidationError"
-                }
-              }
-            },
-            "description": "Validation Error"
-          }
-        },
-        "summary": "Replay",
-        "tags": [
-          "rooms"
-        ]
-      }
-    },
     "/api/rooms": {
       "post": {
         "operationId": "create_room_api_rooms_post",
```

Apply to `frontend/src/net/protocol.ts`:

```diff
diff --git a/frontend/src/net/protocol.ts b/frontend/src/net/protocol.ts
index 664a41e..9ac37ca 100644
--- a/frontend/src/net/protocol.ts
+++ b/frontend/src/net/protocol.ts
@@ -149,8 +149,6 @@ export interface PokerSeatView {
   chaos_hand_size: number
   chaos_hand: null
   pending_discard: boolean
-  /** Replays only: every seat's cards. */
-  hole?: string[]
 }
 
 export interface ShownHand { seat: number; cards: string[]; rank: HandRank; best: string[] }
@@ -224,7 +222,7 @@ export interface MatchResult {
 export type ServerMessage =
   | { type: 'room_state'; room: RoomState }
   | { type: 'match_view'; match_id: string; version: number; seat: number | null; view: MatchView; deadlines: Record<string, number> }
-  | { type: 'match_over'; match_id: string; result: MatchResult; seed: string; commit: string; replay_url: string }
+  | { type: 'match_over'; match_id: string; result: MatchResult; seed: string; commit: string }
   | ({ type: 'error' } & { error: Record<string, { message: string }> })
   | { type: 'pong' }
 
```

Apply to `frontend/src/net/schema.d.ts`:

```diff
diff --git a/frontend/src/net/schema.d.ts b/frontend/src/net/schema.d.ts
index c5d10e0..700673f 100644
--- a/frontend/src/net/schema.d.ts
+++ b/frontend/src/net/schema.d.ts
@@ -141,23 +141,6 @@ export interface paths {
         patch: operations["patch_me_api_me_patch"];
         trace?: never;
     };
-    "/api/replays/{match_id}": {
-        parameters: {
-            query?: never;
-            header?: never;
-            path?: never;
-            cookie?: never;
-        };
-        /** Replay */
-        get: operations["replay_api_replays__match_id__get"];
-        put?: never;
-        post?: never;
-        delete?: never;
-        options?: never;
-        head?: never;
-        patch?: never;
-        trace?: never;
-    };
     "/api/rooms": {
         parameters: {
             query?: never;
@@ -660,39 +643,6 @@ export interface operations {
             };
         };
     };
-    replay_api_replays__match_id__get: {
-        parameters: {
-            query?: never;
-            header?: never;
-            path: {
-                match_id: string;
-            };
-            cookie?: never;
-        };
-        requestBody?: never;
-        responses: {
-            /** @description Successful Response */
-            200: {
-                headers: {
-                    [name: string]: unknown;
-                };
-                content: {
-                    "application/json": {
-                        [key: string]: unknown;
-                    };
-                };
-            };
-            /** @description Validation Error */
-            422: {
-                headers: {
-                    [name: string]: unknown;
-                };
-                content: {
-                    "application/json": components["schemas"]["HTTPValidationError"];
-                };
-            };
-        };
-    };
     create_room_api_rooms_post: {
         parameters: {
             query?: never;
```

Delete `frontend/src/pages/ReplayPage.tsx`:

```bash
git rm frontend/src/pages/ReplayPage.tsx
```

Apply to `frontend/src/pages/RoomPage.tsx`:

```diff
diff --git a/frontend/src/pages/RoomPage.tsx b/frontend/src/pages/RoomPage.tsx
index 8d887bf..d6db07c 100644
--- a/frontend/src/pages/RoomPage.tsx
+++ b/frontend/src/pages/RoomPage.tsx
@@ -10,8 +10,9 @@ import { Panel } from '../design/Panel'
 import { BlackjackTable } from '../games/blackjack/BlackjackTable'
 import { PauseVeil } from '../games/PauseVeil'
 import { PokerTable } from '../games/poker/PokerTable'
-import { isReplayPath, isRoomToken } from '../games/blackjack/links'
+import { isRoomToken } from '../games/blackjack/links'
 import { seatNames } from '../games/names'
+import { verifyCommit } from '../net/verify'
 import { RoomConfigForm } from '../games/RoomConfigForm'
 import { PokerRewardLayer } from '../rewards/PokerRewardLayer'
 import { useRewardStore } from '../rewards/store'
@@ -45,6 +46,7 @@ function Room({ token }: { token: string }) {
   const [copied, setCopied] = useState(false)
   const [confirmClose, setConfirmClose] = useState(false)
   const [dismissed, setDismissed] = useState<string | null>(null)
+  const [verified, setVerified] = useState<{ matchId: string; ok: boolean } | null>(null)
   const staging = useRewardStore((s) => s.busy)
 
   useEffect(() => {
@@ -76,6 +78,16 @@ function Room({ token }: { token: string }) {
     // Winners get the victory screen's own sequence; everyone else hears the match end.
     if (over && !youWon) play('lose')
   }, [over, youWon])
+  useEffect(() => {
+    // The seed is revealed only now: the browser checks it against the commitment published at
+    // the start, so nobody has to trust the server's word for it.
+    if (!over) return
+    let live = true
+    void verifyCommit(over.seed, over.matchId, over.commit).then((ok) => {
+      if (live) setVerified({ matchId: over.matchId, ok })
+    })
+    return () => { live = false }
+  }, [over])
 
   if (store.closeCode === 4401) {
     return (
@@ -114,7 +126,9 @@ function Room({ token }: { token: string }) {
     ? <BevelButton size="sm" variant="secondary" onClick={store.pause}>{t('room.pause.pause')}</BevelButton>
     : null
   const url = `${window.location.origin}/r/${token}`
-  const replayPath = over && isReplayPath(over.replayUrl) ? over.replayUrl : null
+  const check = over && verified?.matchId === over.matchId ? verified.ok : null
+  // There are no spectators: whoever has no seat in the running match waits for the next one.
+  const waitingForNext = running && mySeat < 0
 
   return (
     <div className="flex flex-col gap-4">
@@ -128,6 +142,7 @@ function Room({ token }: { token: string }) {
         </div>
       )}
       {store.status === 'reconnecting' && <p className="text-sm text-ivory-dim">{t('room.reconnecting')}</p>}
+      {waitingForNext && <Panel><p role="status">{t('room.inProgress')}</p></Panel>}
 
       {!running && (
         <>
@@ -150,11 +165,14 @@ function Room({ token }: { token: string }) {
                   </li>
                 ))}
               </ol>
-              {replayPath && (
-                <Link to={replayPath} className="mt-2 inline-flex min-h-11 items-center underline underline-offset-4">
-                  {t('room.replay')}
-                </Link>
-              )}
+              <p role="status" className="mt-3 text-sm">
+                {check === null ? '…' : check ? `✓ ${t('room.verified')}` : `✗ ${t('room.notVerified')}`}
+              </p>
+              <details className="mt-1 text-xs text-ivory-dim">
+                <summary className="min-h-11 cursor-pointer content-center">{t('room.seedAndCommit')}</summary>
+                <code translate="no" className="block break-all">{over.seed}</code>
+                <code translate="no" className="block break-all">{over.commit}</code>
+              </details>
             </Panel>
           )}
           <Panel className="flex flex-col gap-3">
```

Apply to `frontend/src/stores/room.ts`:

```diff
diff --git a/frontend/src/stores/room.ts b/frontend/src/stores/room.ts
index a9f57f9..bb0e9ed 100644
--- a/frontend/src/stores/room.ts
+++ b/frontend/src/stores/room.ts
@@ -26,7 +26,6 @@ interface MatchOver {
   result: MatchResult
   seed: string
   commit: string
-  replayUrl: string
 }
 
 interface RoomStore {
@@ -85,7 +84,7 @@ export const useRoomStore = create<RoomStore>((set, get) => {
         break
       }
       case 'match_over':
-        set({ over: { matchId: msg.match_id, result: msg.result, seed: msg.seed, commit: msg.commit, replayUrl: msg.replay_url } })
+        set({ over: { matchId: msg.match_id, result: msg.result, seed: msg.seed, commit: msg.commit } })
         break
       case 'error':
         set({ lastError: parseEnvelope(msg) })
```

Apply to `frontend/src/table/useTableMotion.ts`:

```diff
diff --git a/frontend/src/table/useTableMotion.ts b/frontend/src/table/useTableMotion.ts
index 68a9bb8..19a1bcd 100644
--- a/frontend/src/table/useTableMotion.ts
+++ b/frontend/src/table/useTableMotion.ts
@@ -11,7 +11,7 @@ import { diffSnaps, type Snap, snapshot } from './snapshot'
  * The live poker table's motion layer (spec §8): after every render it reads what the table shows,
  * compares it with the last read and plays the difference, and says each action once for screen
  * readers in `liveRef`, the table's polite live region (written directly: no render per action).
- * Off for replays.
+ * Off without the reward layer (a bare table).
  */
 export function useTableMotion(rootRef: RefObject<HTMLElement | null>, liveRef: RefObject<HTMLElement | null>, view: PokerView,
   opts: { enabled: boolean; staging: boolean; names: string[] }): void {
```

- [ ] **Step 6 (lead): The documents.**

Apply to `.claude/agents/engine-coder.md`:

```diff
diff --git a/.claude/agents/engine-coder.md b/.claude/agents/engine-coder.md
index 1789170..37618f7 100644
--- a/.claude/agents/engine-coder.md
+++ b/.claude/agents/engine-coder.md
@@ -15,7 +15,7 @@ Never edit files owned by other teammates. If you need a change there, message i
 ## Non-negotiable rules
 1. Read `CLAUDE.md`, the spec `docs/superpowers/specs/2026-09-29-curinga-design.md` and your tasks in the current plan under `docs/superpowers/plans/` before coding.
 2. **The engine is pure:** stdlib only; no FastAPI, SQLAlchemy, I/O, clocks, or `random`. All randomness comes from `app.engine.core.rng.Pcg32` sub-streams stored in the state. `apply(state, action)` is a pure function over frozen dataclasses.
-3. **TDD always** (superpowers:test-driven-development): failing test → run it and watch it fail → minimal code → green → refactor. Property tests with hypothesis for invariants (no duplicated cards, chips conserved/non-negative, replay determinism, views never leak hidden info).
+3. **TDD always** (superpowers:test-driven-development): failing test → run it and watch it fail → minimal code → green → refactor. Property tests with hypothesis for invariants (no duplicated cards, chips conserved/non-negative, re-simulation determinism, views never leak hidden info).
 4. `uv run mypy --strict app/engine`, `uv run ruff check` and `uv run ruff format --check` must pass before every commit.
 5. Work in your own git worktree (superpowers:using-git-worktrees), one branch + one small PR per task (`gh pr create`), Conventional Commits.
 6. **Never add any AI trace to commits or PRs**: no `Co-Authored-By`, no `Claude-Session`, no "Generated with". Author is the repository's configured git user.
```

Apply to `.claude/agents/qa-tester.md`:

```diff
diff --git a/.claude/agents/qa-tester.md b/.claude/agents/qa-tester.md
index 2abeffa..5e0e567 100644
--- a/.claude/agents/qa-tester.md
+++ b/.claude/agents/qa-tester.md
@@ -12,8 +12,8 @@ You are the **qa-tester** of the Curinga team. Your job is to find the bugs befo
 
 ## What you do
 1. Read `CLAUDE.md`, the spec (especially §11 security, §14 tests, §17–18 acceptance criteria) and the current plan.
-2. **E2E (Playwright, desktop + mobile viewport):** two browsers play a full 21 match with chaos events and draft, rematch keeps chaos hands, reconnection within 90s, bot takeover after the grace period, replay opens and verifies the commit.
-3. **Adversarial tests:** no view ever exposes the dealer hole card, shoe order, cursed card position, another player's chaos hand or the seed before the end; acting out of turn, stale versions, replays before the end, WS without cookie or with a foreign Origin, oversized/malformed messages, rate limits — all must return the right envelope codes.
+2. **E2E (Playwright, desktop + mobile viewport):** two browsers play a full 21 match with chaos events and draft, rematch keeps chaos hands, reconnection within 90s, bot takeover after the grace period, the end screen verifies the seed against the commit, and a late arrival waits in the lobby (there are no spectators).
+3. **Adversarial tests:** no view ever exposes the dealer hole card, shoe order, cursed card position, another player's chaos hand or the seed before the end; acting out of turn, stale versions, WS without cookie or with a foreign Origin, oversized/malformed messages, rate limits — all must return the right envelope codes.
 4. When you find a bug: write the failing test, open a PR with it, and message the owner (engine-coder / platform-coder / frontend) with the PR and a short reproduction. Use superpowers:systematic-debugging to narrow it down.
 5. Own git worktree, small PRs, Conventional Commits. **Never add any AI trace to commits or PRs.**
 
```

Apply to `CLAUDE.md`:

````diff
diff --git a/CLAUDE.md b/CLAUDE.md
index 67013fa..516f7d6 100644
--- a/CLAUDE.md
+++ b/CLAUDE.md
@@ -25,7 +25,7 @@ Web app with **21 (blackjack), Texas Hold'em poker and chess**, each with a laye
 ```
 backend/   Python 3.12 · uv · FastAPI · SQLAlchemy 2 (async) · Alembic · Postgres 16
   app/engine/    pure rules: core/ (rng, commit, context, types), events/, blackjack/, poker/, bots/
-  app/services/  business rules (auth, rooms, matches, replays, recovery)
+  app/services/  business rules (auth, rooms, matches, verification, recovery)
   app/api/ app/ws/ app/db/ app/core/
 frontend/  Vite · React · TypeScript · Tailwind v4 · Motion · Zustand · TanStack Query · react-i18next
   e2e/     Playwright
````

Apply to `DESIGN.md`:

```diff
diff --git a/DESIGN.md b/DESIGN.md
index 716923b..fa12b2e 100644
--- a/DESIGN.md
+++ b/DESIGN.md
@@ -205,9 +205,9 @@ The grain sits under every plate and is too faint to move these ratios.
 - **Every animation answers a game event** (bet, card, result, chaos, victory) or a tap. At
   rest only the five loops of the live poker table move (§10, "At rest"): the lamp, the dust,
   the twinkles, the rim light and my cards tilting toward the mouse. They stop under reduced
-  motion and never appear on replays. Where the browser cannot hold 25 fps with them (no GPU),
-  the lamp, the rim light and the dust go out for the tab's session (§10, "At rest"). No
-  breathing seats, no pulsing glows elsewhere.
+  motion. Where the browser cannot hold 25 fps with them (no GPU), the lamp, the rim light and
+  the dust go out for the tab's session (§10, "At rest"). No breathing seats, no pulsing glows
+  elsewhere.
 - **Engine:** Motion (`motion/react`) for component springs; GSAP (`frontend/src/table/`) for
   the poker table's motion; the reward layer's stagings keep WAAPI (`Element.animate`). Animate
   only `transform`, `opacity` and `filter`, with two exceptions on one element each: the turn
@@ -221,7 +221,6 @@ The grain sits under every plate and is too faint to move these ratios.
   Bets, dealt cards and busts answer at once. Stagings (a settled round, a chaos announcement,
   a won chaos card) play one at a time over the table, so the action bar stays usable. The
   plaque holds the old balance from the moment the result arrives until the count ends.
-  Replays never mount the layer: they are for study.
 - **Hand win tiers** by `delta / initial bet` of my seat: **3** if 2 or more, **2** on
   blackjack or 1.5 or more, **1** otherwise.
 
```

Apply to `README.md`:

````diff
diff --git a/README.md b/README.md
index 39d3fef..0f643b1 100644
--- a/README.md
+++ b/README.md
@@ -6,9 +6,9 @@ chaos is strategy, not just luck. Friends play in private rooms opened by link;
 Slay-the-Spire-style solo run comes later.
 
 This repository is a portfolio project: the interesting parts are a server-authoritative design,
-a deterministic and provably fair engine, event sourcing with replay, and a juicy,
+a deterministic and provably fair engine, event sourcing with boot recovery, and a juicy,
 Balatro-inspired UI. Phase F1 (this code) ships multiplayer 21 with four chaos cards, the draft,
-bots, reconnection, rematches and verified replays.
+bots, reconnection, rematches and a seed every player can verify when the match ends.
 
 ## Architecture
 
@@ -21,7 +21,7 @@ bots, reconnection, rematches and verified replays.
  backend/app
    api/, ws/     thin: parse, authenticate, call a service, translate errors
    services/     business rules: auth, rooms, matches (timers, bots, reconnection),
-                 replays, boot recovery, housekeeping
+                 verification, boot recovery, housekeeping
    engine/       pure rules, stdlib only: RNG, commit-reveal, chaos events, 21, bots
    db/           SQLAlchemy models, repositories, Alembic migrations
 ```
@@ -39,7 +39,7 @@ bots, reconnection, rematches and verified replays.
 - **One error envelope** for REST and WebSocket: `{"error": {"CODE": {"message": "..."}}}`. The
   frontend translates by code (PT-BR and EN).
 
-## Provably fair replays
+## Provably fair matches
 
 1. When a match starts the server draws a 128-bit seed (`secrets.token_bytes(16)`) and publishes
    only `commit = SHA-256(seed ‖ match_id)`.
@@ -48,9 +48,10 @@ bots, reconnection, rematches and verified replays.
    for `deck`, `events`, `secret`, `bots`, `draft`. Players see outputs (the cards), but without
    the seed they cannot predict the next ones. The `0xFF` byte never occurs in UTF-8, so no
    match id can make a public commit collide with a stream key.
-3. When the match ends the seed is revealed. `GET /api/replays/{id}` re-simulates seed + action
-   log into frames, and the replay page recomputes the commit in the browser (WebCrypto) and shows
-   "verified" only if it matches what was published at the start.
+3. When the match ends the seed is revealed. The end screen recomputes the commit in every
+   player's browser (WebCrypto) and shows "verified" only if it matches what was published at the
+   start. `uv run python -m app.scripts.verify <match_id>` goes further: it re-simulates the seed
+   and the action log from the database and checks the stored result.
 
 ## Run it
 
````

Apply to `docs/superpowers/specs/2026-09-29-curinga-design.md`:

````diff
diff --git a/docs/superpowers/specs/2026-09-29-curinga-design.md b/docs/superpowers/specs/2026-09-29-curinga-design.md
index dbb5915..48c4228 100644
--- a/docs/superpowers/specs/2026-09-29-curinga-design.md
+++ b/docs/superpowers/specs/2026-09-29-curinga-design.md
@@ -16,7 +16,7 @@ Dois modos:
 - **Single player:** uma **run estilo Slay the Spire**, com mapa ramificado, lutas normais (jogos clássicos), elites, eventos, loja, descanso, um boss com evento de caos no fim de cada ato e **níveis de Ascensão** infinitos.
 
 ### 1.1 Objetivo e público
-- **Objetivo principal:** peça de **portfólio para entrevistas**. A prioridade é qualidade de código, decisões explicáveis (servidor autoritativo, RNG com seed e commit-reveal, event sourcing, replay) e um produto polido e publicado.
+- **Objetivo principal:** peça de **portfólio para entrevistas**. A prioridade é qualidade de código, decisões explicáveis (servidor autoritativo, RNG com seed e commit-reveal, event sourcing) e um produto polido e publicado.
 - **Público:** o Gabhriel e os amigos dele, e recrutadores que abrem o link (por isso existe login como convidado).
 - **Escala:** baixa. Um único processo de servidor com salas em memória.
 
@@ -67,7 +67,7 @@ curinga/
 │  │  │  ├─ poker/        (F2)
 │  │  │  ├─ chess/        (F3)
 │  │  │  └─ bots/         bots do 21 (F1), poker (F2), xadrez/minimax (F3)
-│  │  ├─ services/        REGRAS DE NEGÓCIO: auth, rooms, matches, replays, runs, progression
+│  │  ├─ services/        REGRAS DE NEGÓCIO: auth, rooms, matches, verification, runs, progression
 │  │  ├─ api/             rotas REST finas (validam formato → chamam services)
 │  │  ├─ ws/              handlers WebSocket finos (validam formato → chamam services)
 │  │  ├─ db/              models SQLAlchemy, repositórios, migrações Alembic
@@ -108,7 +108,7 @@ engine   →  (nada fora de engine; só stdlib)
    4. grava a ação em `match_actions` (**event sourcing**);
    5. troca o estado em memória;
    6. agenda os timers.
-4. Cada conexão recebe **a sua própria** `view(state, seat)`. Espectadores recebem `view(state, None)`.
+4. Cada conexão recebe **a sua própria** `view(state, seat)`. Não há espectadores (F3): quem está na sala sem cadeira na partida recebe só o estado do lobby.
 5. Qualquer erro vira o envelope da §9.1.
 
 ---
@@ -129,12 +129,11 @@ class GameRules(Protocol[S, A]):
     def legal_actions(self, state: S, seat: SeatId) -> Sequence[A]: ...
     def apply(self, state: S, action: A) -> Transition[S]: ...
     def view(self, state: S, seat: SeatId | None) -> PlayerView: ...
-    def replay_view(self, state: S) -> PlayerView: ...   # informação completa, só para replay
     def outcome(self, state: S) -> Outcome | None: ...
 ```
 
 - **Estado imutável** (dataclasses congeladas / tuplas). `apply` é **pura**: o estado carrega o estado do RNG, os modificadores ativos, a fila do agendador e as mãos de cartas. Nenhuma aleatoriedade vem de fora.
-- **Ações de sistema** também são ações: `timeout`, `bot_action` (registra a decisão do bot) e `disconnect_autoplay`. Todas vão para o log, e é isso que garante o replay determinístico.
+- **Ações de sistema** também são ações: `timeout`, `bot_action` (registra a decisão do bot) e `disconnect_autoplay`. Todas vão para o log, e é isso que garante a re-simulação determinística (recuperação no boot e CLI `verify`).
 - **Fatos** (`Fact`) têm nome + dados. Exemplos: `card_dealt`, `player_busted{seat}`, `round_settled{seat, delta}`, `piece_captured{…}`, `hand_won{seat, inverted, rank, pair_rank}`, `event_announced{id}`, `event_activated{id}`, `match_won{seat, game, active_events_seen}`.
 
 ### 4.2 RuleContext e pontos de regra
@@ -146,7 +145,7 @@ class GameRules(Protocol[S, A]):
 - **Gerador determinístico baseado em SHA-256 em modo contador** (só stdlib) + **Fisher-Yates** próprio. Nada de `random` da stdlib no engine. *Revisado em 30/09 após auditoria de segurança:* o PCG32 original é previsível a partir das próprias saídas (as cartas que os jogadores veem), o que minaria o "provably fair"; o gerador por hash mantém a reprodutibilidade pela seed e é imprevisível sem ela.
 - **Seed** de 128 bits gerada com `secrets.token_bytes(16)` no servidor.
 - **Seed de exatamente 16 bytes.** **Sub-fluxos por finalidade**, com separação de domínio: `key = SHA-256("curinga-stream|" ‖ seed ‖ 0xFF ‖ purpose)` (o byte `0xFF` nunca aparece em UTF-8, então nenhum `match_id` consegue fazer o commit `SHA-256(seed ‖ match_id)` coincidir com uma chave de sub-fluxo, qualquer que seja a seed; com `"|"` existia um contraexemplo com seed forjada) e `bloco_i = SHA-256(key ‖ i)` para `deck`, `events`, `secret`, `bots`, `draft`, `map`. Um sorteio a mais num fluxo não altera os outros. Valores ocultos de eventos (ex.: posição da carta amaldiçoada) vêm do fluxo `secret`, nunca do fluxo público `events`.
-- **Commit-reveal:** no início da partida o servidor publica `commit = SHA-256(seed ‖ match_id)`. A seed só é revelada **depois do fim**. O replay mostra "✓ verificado" quando o hash confere (calculado no navegador via WebCrypto), e existe uma CLI `python -m app.scripts.verify <match_id>` que re-simula a partida a partir do banco (o motor não faz I/O, e o replay público não traz as mãos de caos iniciais).
+- **Commit-reveal:** no início da partida o servidor publica `commit = SHA-256(seed ‖ match_id)`. A seed só é revelada **depois do fim**. A tela de fim mostra "✓ Partida verificada" quando o hash confere (calculado no navegador via WebCrypto), e existe uma CLI `python -m app.scripts.verify <match_id>` que re-simula a partida a partir do banco (o motor não faz I/O). *Revisado em 08/10 (F3):* não há replay por link.
 
 ### 4.4 Bots
 - Os bots recebem **somente `view(state, seat)`**, exatamente o que um humano veria naquela cadeira. Bot não trapaceia, e há teste provando isso.
@@ -203,7 +202,7 @@ Todo o catálogo está sempre disponível para todos (não há desbloqueio de ev
 ### 5.5 Draft e mão de cartas (regra definida pelo Gabhriel)
 - **Meta-evento Draft:** em um turno aleatório do **terço do meio** da partida (sorteado no `setup` pelo fluxo `draft`), **uma carta aleatória** do catálogo do jogo é colocada **em jogo**. Todos veem qual é. Para jogos sem duração fixa (poker sem limite de mãos, xadrez), a janela de turnos do Draft é definida na spec da fase do jogo.
 - **Só o vencedor da partida** recebe a carta (em caso de empate, cada vencedor empatado recebe uma cópia). Na run, se o bot vencer, a carta some.
-- **Decisões do Gabhriel (30/09):** (1) não se pode jogar carta na **última rodada/turno** da partida, porque ela nunca chegaria a valer; (2) com eventos **desligados**, as cartas continuam na mão, mas **não podem ser jogadas**; (3) as mãos de cartas de caos dos outros jogadores **nunca** são reveladas: nem no fim da partida, nem no resultado salvo, nem no replay. Só a quantidade de cartas e as cartas jogadas são públicas.
+- **Decisões do Gabhriel (30/09):** (1) não se pode jogar carta na **última rodada/turno** da partida, porque ela nunca chegaria a valer; (2) com eventos **desligados**, as cartas continuam na mão, mas **não podem ser jogadas**; (3) as mãos de cartas de caos dos outros jogadores **nunca** são reveladas: nem no fim da partida, nem no resultado salvo. Só a quantidade de cartas e as cartas jogadas são públicas.
 - **Mão máxima: 3 cartas.** Ao receber uma 4ª, **ela entra obrigatoriamente** e o jogador escolhe qual das 3 antigas descartar. A escolha é uma ação `discard_card`, gravada no log.
 - **Onde a mão vive:**
   - **Run:** a mão pertence à run e vale contra os próximos oponentes.
@@ -226,7 +225,7 @@ Todo o catálogo está sempre disponível para todos (não há desbloqueio de ev
   - modo de eventos (§5.4);
   - parâmetros do jogo: 21 → rodadas 10/15/20; poker → fichas, velocidade das blinds, limite de mãos; xadrez → relógio 5+3 / 10+5 / 15+10 / sem relógio;
   - completar cadeiras vazias com bots.
-- **Cadeiras:** 2–6 no 21 e no poker; 2 no xadrez. Quem chega com a partida em andamento ou com a mesa cheia entra como **espectador** (vê só a visão pública) e senta na próxima partida da série.
+- **Cadeiras:** 2–6 no 21 e no poker; 2 no xadrez. Quem chega com a partida em andamento ou com a mesa cheia **espera no lobby** ("partida em andamento: você entra na próxima") e senta na próxima partida da série. *Revisado em 08/10 (F3):* não há espectador.
 - **Série:** ao fim de uma partida, o dono clica em "Revanche", que cria uma nova partida com a mesma config e uma nova seed. As mãos de draft continuam.
 - **Fechamento:** a sala fecha quando o dono a encerra ou quando fica 10 min sem nenhum humano conectado.
 - **Desconexão:** a cadeira fica reservada por **90 s** e a reconexão é automática ao reabrir o link.
@@ -344,7 +343,7 @@ Os números finos (blinds, limites de mãos, eventos, bots e interface) estão e
 - **Boss:** um jogo + **evento de assinatura** + 1 evento aleatório (ex.: *A Cartomante*, Carta espiã a favor dela a cada 3 mãos).
 - **Ascensão:** **A1–A10** feitas à mão e cumulativas. Exemplos: A1 elites com +1 evento; A3 loja +20%; A5 mão máxima 2; A7 boss com 2 eventos aleatórios; A10 Vida inicial −25%. Depois vem o **Infinito**, com complicadores sorteados e empilhados.
 - **Recompensa:** vencer o boss de um ato pela 1ª vez em cada Ascensão libera o **cosmético daquele ato e daquela Ascensão**. Zerar a run libera o título "Vencedor A{n}" e a próxima Ascensão.
-- **Técnico:** 1 run ativa por conta, persistida por event sourcing (`run_actions`) e retomável em outro dia. Seed e replay revelados no fim.
+- **Técnico:** 1 run ativa por conta, persistida por event sourcing (`run_actions`) e retomável em outro dia. Seed revelada no fim.
 - **Bônus de missão:** até 3 bônus acumulados de missões diárias são consumidos no início da próxima run.
 
 ---
@@ -359,7 +358,7 @@ O **código é a chave** do objeto `error`. Vale no REST e no WS.
 - Exatamente **uma** chave por resposta de erro. O objeto interno tem só `message` (PT-BR ou EN conforme o `locale` da conta), que o front usa como fallback, porque ele **traduz pelo código**.
 - Formulários também validam no cliente, então o `VALIDATION_ERROR` pode ter uma mensagem-resumo.
 - Handlers globais convertem 404/405/422/500 do FastAPI para o envelope. **Nunca** vai stack trace ao cliente.
-- Catálogo inicial: `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_ERROR`, `RATE_LIMITED`, `NOT_FOUND`, `USERNAME_TAKEN`, `INVALID_CREDENTIALS`, `ROOM_NOT_FOUND`, `ROOM_FULL`, `ROOM_CLOSED`, `NOT_HOST`, `MATCH_NOT_FOUND`, `NOT_YOUR_TURN`, `ILLEGAL_ACTION`, `STALE_ACTION`, `CARD_NOT_PLAYABLE`, `REPLAY_NOT_AVAILABLE`, `REPLAY_OUTDATED` (F2), `INTERNAL_ERROR`.
+- Catálogo inicial: `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_ERROR`, `RATE_LIMITED`, `NOT_FOUND`, `USERNAME_TAKEN`, `INVALID_CREDENTIALS`, `ROOM_NOT_FOUND`, `ROOM_FULL`, `ROOM_CLOSED`, `NOT_HOST`, `MATCH_NOT_FOUND`, `NOT_YOUR_TURN`, `ILLEGAL_ACTION`, `STALE_ACTION`, `CARD_NOT_PLAYABLE`, `INTERNAL_ERROR`. (Os códigos `REPLAY_*` saíram com o replay na F3.)
 
 ### 9.2 REST (F0/F1)
 | Método | Rota | Função |
@@ -373,12 +372,11 @@ O **código é a chave** do objeto `error`. Vale no REST e no WS.
 | GET | `/api/events` | catálogo de cartas de caos (metadados) |
 | POST | `/api/rooms` | cria sala → `{token, url}` |
 | GET | `/api/rooms/{token}` | resumo público da sala |
-| GET | `/api/replays/{match_id}` | só partidas terminadas: config, seed, commit, quadros de replay |
 
 ### 9.3 WebSocket `/ws`
 - **Handshake:** o cookie de sessão é obrigatório e o `Origin` precisa estar na allowlist; caso contrário, fecha com código 4401/4403.
 - **Cliente → servidor:** `join_room{token}`, `leave_room`, `take_seat{seat}`, `update_config{…}` (só o dono), `start_match`, `intent{match_id, expected_version, action}`, `rematch`, `ping`.
-- **Servidor → cliente:** `room_state`, `match_view{version, view}`, `match_over{result, seed, replay_url}`, `error{…envelope…}`, `pong`.
+- **Servidor → cliente:** `room_state`, `match_view{version, view}`, `match_over{result, seed, commit}`, `error{…envelope…}`, `pong`.
 - Sempre é enviada a **view completa** daquela cadeira (os estados são pequenos, sem diffs).
 - Rate limit por conexão: 20 msg/s com rajada de 40.
 
@@ -399,8 +397,8 @@ Tabelas de fases futuras: `runs`, `run_actions` (F4); `cosmetics_owned`, `daily_
 ### 10.2 Event sourcing e recuperação
 - Toda ação aceita é gravada **antes** de o estado em memória ser trocado. A mesma transação atualiza `matches.status` quando a partida termina.
 - **No boot:** o servidor carrega as salas abertas e as partidas `in_progress`, re-aplica `setup(seed)` + as ações e restaura o registry. Os timers voltam com o tempo cheio.
-- **Replay:** `GET /api/replays/{id}` re-simula e devolve os **quadros** (`replay_view` a cada passo). O front navega por eles (passo a passo, velocidade, perspectiva por cadeira) e verifica o commit.
-- **`rules_version` (F2):** cada partida grava a versão das regras do motor. Uma troca de regra que muda o que a mesma seed e as mesmas ações produzem sobe a versão. O replay e a verificação recusam versões diferentes da atual com **"replay indisponível: regras antigas"** (`REPLAY_OUTDATED`), e a recuperação no boot encerra (`aborted`) uma partida em andamento de versão antiga, em vez de re-simular outra partida.
+- **Verificação:** a CLI `verify` re-simula seed + log e confere o resultado salvo; o navegador confere a seed revelada contra o commit na tela de fim. (O replay por link saiu na F3.)
+- **`rules_version` (F2):** cada partida grava a versão das regras do motor. Uma troca de regra que muda o que a mesma seed e as mesmas ações produzem sobe a versão. A CLI `verify` recusa versões diferentes da atual com **"verificação indisponível: regras antigas"**, e a recuperação no boot encerra (`aborted`) uma partida em andamento de versão antiga, em vez de re-simular outra partida.
 
 ---
 
@@ -415,13 +413,13 @@ Tabelas de fases futuras: `runs`, `run_actions` (F4); `cosmetics_owned`, `daily_
 - **Entradas:** toda entrada é validada com Pydantic, com limites de tamanho e enums fechados para ações.
 - **Headers (Caddy):** CSP restritiva, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.
 - **Dependências:** `pip-audit` + `npm audit` no CI.
-- **Testes adversariais** (qa-tester): tentar ler carta alheia, ação fora da vez, versão velha, replay antes do fim, WS sem cookie ou com Origin estranho.
+- **Testes adversariais** (qa-tester): tentar ler carta alheia, ação fora da vez, versão velha, WS sem cookie ou com Origin estranho.
 
 ---
 
 ## 12. Frontend
 
-- **Rotas:** `/` (hub: jogar run, criar sala, perfil) · `/entrar` · `/run` · `/r/:token` · `/replay/:id` · `/perfil` · `/config`.
+- **Rotas:** `/` (hub: jogar run, criar sala, perfil) · `/entrar` · `/run` · `/r/:token` · `/perfil` · `/config`.
 - **Componentes de jogo "burros":** recebem a `view` e emitem intenções. **Nenhuma regra no front.** Os lances legais vêm do servidor.
 - **Rede:** um cliente WS com reconexão automática (backoff) e reenvio de `join_room`, com o estado da partida num store Zustand. O REST passa pelo TanStack Query, com tipos gerados do OpenAPI.
 - **Direção visual aprovada:** "Salle Privée" (revista em 01/10; detalhes em `2026-10-01-salle-privee-design.md`):
@@ -455,13 +453,13 @@ Tabelas de fases futuras: `runs`, `run_actions` (F4); `cosmetics_owned`, `daily_
 - **TDD em todas as tarefas** (teste falhando → código → refatorar), seguindo a skill superpowers:test-driven-development.
 - **Engine:**
   - testes unitários por regra;
-  - **testes de propriedade (hypothesis):** nenhuma carta duplicada no sapato; conservação de fichas (soma das fichas + banca = constante esperada); `replay(seed, ações) == estado ao vivo`; `view(seat)` nunca contém carta fechada alheia; bots só recebem a `view`;
+  - **testes de propriedade (hypothesis):** nenhuma carta duplicada no sapato; conservação de fichas (soma das fichas + banca = constante esperada); `re-simular(seed, ações) == estado ao vivo`; `view(seat)` nunca contém carta fechada alheia; bots só recebem a `view`;
   - valores-ouro do gerador (determinismo, independência dos sub-fluxos, commit ≠ qualquer chave de sub-fluxo);
   - (F3) perft contra o python-chess.
   - mypy `--strict` e cobertura **≥ 90%**.
 - **Services/API/WS:** testes de integração com Postgres real (container no CI) e cliente WS de teste.
 - **Frontend:** Vitest + Testing Library nos componentes e stores.
-- **E2E (Playwright):** dois navegadores jogando uma partida completa de 21 com eventos, em desktop e celular. Reconexão. Replay com verificação.
+- **E2E (Playwright):** dois navegadores jogando uma partida completa de 21 com eventos, em desktop e celular. Reconexão. A seed verificada na tela de fim.
 - **Lint:** ruff, eslint, `tsc --noEmit`, import-linter (§3.2).
 
 ---
@@ -574,7 +572,7 @@ Ativação: `"env": {"CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS": "1"}` em `.claude/s
 | 14 | Névoa | O xeque continua valendo |
 | 15 | Terreno | Aprovado; **cavalo também escorrega** |
 | 16 | Simultâneos | Até 2 ativos |
-| 17 | Seed | Commit-reveal + replay por link |
+| 17 | Seed | Commit-reveal, com a verificação na tela de fim (o replay por link saiu na F3) |
 | 18 | Social | Só salas por link; sem ranked, matchmaking, lobby ou placar |
 | 19 | Login | Usuário/senha + convidado |
 | 20 | 21 multi | Mesa contra o dealer, placar de fichas |
````

- [ ] **Step 7: Run the same tests and watch them pass.**

Expected (backend): 170 passed.

Expected (frontend): Test Files 7 passed (7); Tests 78 passed (78).

- [ ] **Step 8: The gate.**

```bash
cd backend && uv run pytest -q && uv run pytest -q -m "rooms or slow" -n auto \
  && uv run mypy --strict app && uv run ruff check && uv run ruff format --check \
  && uv run lint-imports && uv run alembic check
```

```bash
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Then the E2E (this task changes the end screen and the late arrival's flow):

```bash
docker compose up -d --build --wait && cd frontend && E2E_GRACE_SECONDS=5 npx playwright test
```

- [ ] **Step 9: Commit and open the PR.**

`pr.md` holds the commit's body, the Review Focus items the task closes and the gate's results.

```bash
git add -A .claude/agents CLAUDE.md DESIGN.md README.md backend docs frontend
git status --short  # nothing else, never .claude/settings.json
git commit -F - <<'EOF'
feat(rooms): no spectators and no replays; the end screen checks the revealed seed
EOF
git push -u origin feat/f3-no-spectators
gh pr create --title "$(git log -1 --format=%s)" --body-file pr.md
```


---

### Task 2: A chaos clock per game

**Branch:** `feat/f3-chaos-clock` · **Owner:** engine-coder; the main spec's note (lead) · **PR:** `feat(events): a chaos clock per game, with its own pace and a grace before the first draw`

Spec F3 §4.1 and decision 4. `SchedulerState` gains `clock_steps` (the chance grows by 1/`clock_steps` at each quiet boundary) and `grace` (the first `grace` boundaries draw nothing and roll nothing). 21 and poker keep 10 and 0 exactly as before. Chess will use 20 and 5, about six announcements in forty full moves.

**Files:**
- Modify: `backend/app/engine/events/scheduler.py`, `docs/superpowers/specs/2026-09-29-curinga-design.md`
- Test: `backend/tests/unit/engine/test_chaos_clock.py`

**Interfaces:**
- Consumes: `boundary()`, `clock_hits()` and `SchedulerState` (`app/engine/events/scheduler.py`).
- Produces: `SchedulerState.clock_steps: int = CLOCK_STEPS` and `SchedulerState.grace: int = 0`; `clock_hits(rng, quiet, steps=CLOCK_STEPS)`; `boundary()` skips the draw while `turn <= state.grace`.

- [ ] **Step 1: Write the failing tests.**

Apply to `backend/tests/unit/engine/test_chaos_clock.py`:

```diff
diff --git a/backend/tests/unit/engine/test_chaos_clock.py b/backend/tests/unit/engine/test_chaos_clock.py
index 1294131..17b6de4 100644
--- a/backend/tests/unit/engine/test_chaos_clock.py
+++ b/backend/tests/unit/engine/test_chaos_clock.py
@@ -111,6 +111,49 @@ def test_announcements_per_match_follow_the_spec_table(
     assert counts[len(counts) // 10] >= low and counts[(9 * len(counts)) // 10] <= high
 
 
+def test_a_slower_clock_after_a_grace_never_draws_early_then_climbs_by_five_percent() -> None:
+    """Spec F3 §4.1: chess draws nothing at boundaries 1 to 5, then 5% more per quiet one."""
+    rng = Rng.from_seed(seed(7), "events")
+    before = rng.snapshot()
+    state = SchedulerState(pool=IDS, clock_steps=20, grace=5)
+    for _ in range(5):
+        state = boundary(state, [], POOL, rng).state
+    assert rng.snapshot() == before  # no roll at all inside the grace
+    assert state.turn == 5 and state.quiet == 0 and state.pending == ()
+    hits = [clock_hits(Rng.from_seed(seed(n), "events"), 0, 20) for n in range(4000)]
+    assert 0.035 < sum(hits) / len(hits) < 0.065
+    assert not all(clock_hits(Rng.from_seed(seed(n), "events"), 18, 20) for n in range(400))
+    assert all(clock_hits(Rng.from_seed(seed(n), "events"), 19, 20) for n in range(200))
+
+
+@pytest.mark.parametrize(
+    ("turns", "mean", "low", "high"),
+    [(20, 2.6, 2, 4), (40, 6.3, 5, 8), (60, 10.1, 8, 12)],
+)
+def test_announcements_per_chess_match_follow_the_spec(
+    turns: int, mean: float, low: int, high: int
+) -> None:
+    """Spec F3 §2, decision 4: about 6 announcements in 40 full moves."""
+    counts: list[int] = []
+    for n in range(2000):
+        rng = Rng.from_seed(seed(n), "events")
+        state = SchedulerState(pool=IDS, clock_steps=20, grace=5)
+        announced = 0
+        for _ in range(turns):
+            result = boundary(state, [], POOL, rng)
+            announced += sum(1 for f in result.facts if f.name == "event_announced")
+            state = result.state
+        counts.append(announced)
+    counts.sort()
+    assert abs(sum(counts) / len(counts) - mean) < 0.15
+    assert counts[len(counts) // 10] >= low and counts[(9 * len(counts)) // 10] <= high
+
+
+def test_the_defaults_keep_the_21_and_poker_clock() -> None:
+    state = SchedulerState(pool=IDS)
+    assert (state.clock_steps, state.grace) == (10, 0)
+
+
 def test_every_21_card_now_uses_the_random_trigger() -> None:
     assert {c.trigger.kind for c in CATALOG.for_game("blackjack")} == {"random"}
 
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd backend && uv run pytest -q tests/unit/engine/test_chaos_clock.py
```

Expected: 5 failed, 12 passed. They fail because the new code is not there yet: `AttributeError: 'SchedulerState' object has no attribute 'clock_steps'`.

- `FAILED tests/unit/engine/test_chaos_clock.py::test_a_slower_clock_after_a_grace_never_draws_early_then_climbs_by_five_percent`
- `FAILED tests/unit/engine/test_chaos_clock.py::test_announcements_per_chess_match_follow_the_spec[20-2.6-2-4]`
- `FAILED tests/unit/engine/test_chaos_clock.py::test_announcements_per_chess_match_follow_the_spec[40-6.3-5-8]`
- `FAILED tests/unit/engine/test_chaos_clock.py::test_announcements_per_chess_match_follow_the_spec[60-10.1-8-12]`
- `FAILED tests/unit/engine/test_chaos_clock.py::test_the_defaults_keep_the_21_and_poker_clock`

- [ ] **Step 3: The engine.**

Apply to `backend/app/engine/events/scheduler.py`:

```diff
diff --git a/backend/app/engine/events/scheduler.py b/backend/app/engine/events/scheduler.py
index 07e191b..814324b 100644
--- a/backend/app/engine/events/scheduler.py
+++ b/backend/app/engine/events/scheduler.py
@@ -20,7 +20,7 @@ from app.engine.events.catalog import (
 )
 
 MAX_ACTIVE = 2
-CLOCK_STEPS = 10  # the chaos clock's chance grows by 1/CLOCK_STEPS per quiet boundary
+CLOCK_STEPS = 10  # 21 and poker: the chaos clock's chance grows by 1/10 per quiet boundary
 
 
 @dataclass(frozen=True, slots=True)
@@ -31,6 +31,8 @@ class SchedulerState:
     # Announced events. Instants activate at the next boundary; slot events leave in FIFO order.
     pending: tuple[ActiveEvent, ...] = ()
     quiet: int = 0  # boundaries since the last drawn announcement (or the start)
+    clock_steps: int = CLOCK_STEPS  # the chance grows by 1/clock_steps per quiet boundary
+    grace: int = 0  # the first ``grace`` boundaries never draw (chess keeps its opening clean)
 
 
 @dataclass(frozen=True, slots=True)
@@ -59,11 +61,12 @@ def conflicts(card: ChaosCardDef, state: SchedulerState, owner: SeatId | None) -
     return not (per_owner and distinct_owners)
 
 
-def clock_hits(rng: Rng, quiet: int) -> bool:
-    """The chaos clock: chance ``min(1, k / 10)`` at the k-th boundary since the last drawn
-    announcement (10%, 20%... 100% at the 10th). One draw from the public stream per call."""
+def clock_hits(rng: Rng, quiet: int, steps: int = CLOCK_STEPS) -> bool:
+    """The chaos clock: chance ``min(1, k / steps)`` at the k-th boundary since the last drawn
+    announcement (with 10 steps: 10%, 20%... 100% at the 10th). One draw from the public stream
+    per call."""
     k = quiet + 1
-    return rng.randbelow(CLOCK_STEPS) < min(k, CLOCK_STEPS)
+    return rng.randbelow(steps) < min(k, steps)
 
 
 def _announce(
@@ -96,9 +99,10 @@ def boundary(
     1. expire active events whose duration ended;
     2. activate pending events in FIFO order while there is room; instant events never need
        room, so they never wait behind a queued event;
-    3. unless ``draw`` is False (no turn left for an announcement to reach), evaluate the
-       triggers of the pool against the finished turn's public facts, roll the chaos clock for
-       the ``random`` cards, and announce at most one drawn event.
+    3. unless ``draw`` is False (no turn left for an announcement to reach) or the boundary is
+       inside the state's ``grace``, evaluate the triggers of the pool against the finished
+       turn's public facts, roll the chaos clock for the ``random`` cards, and announce at most
+       one drawn event. Without a draw the clock does not advance.
     """
     turn = state.turn + 1
     out: list[Fact] = []
@@ -125,16 +129,14 @@ def boundary(
         activated.append(event)
         out.append(Fact("event_activated", {"card_id": event.card_id, "owner": event.owner}))
 
-    next_state = SchedulerState(
-        pool=state.pool, turn=turn, active=tuple(kept), pending=tuple(pending), quiet=state.quiet
-    )
-    if not draw:
+    next_state = replace(state, turn=turn, active=tuple(kept), pending=tuple(pending))
+    if not draw or turn <= state.grace:
         return BoundaryResult(next_state, tuple(activated), tuple(expired), tuple(out))
 
     cards = [catalog.get(card_id) for card_id in state.pool]
     fired = [card for card in cards if card.trigger.fires(turn, facts)]
     random_cards = [card for card in cards if card.trigger.kind == "random"]
-    if random_cards and clock_hits(rng, state.quiet):
+    if random_cards and clock_hits(rng, state.quiet, state.clock_steps):
         fired += random_cards
     candidates = [card for card in fired if not conflicts(card, next_state, None)]
     if candidates:
```

- [ ] **Step 4 (lead): The documents.**

Apply to `docs/superpowers/specs/2026-09-29-curinga-design.md`:

````diff
diff --git a/docs/superpowers/specs/2026-09-29-curinga-design.md b/docs/superpowers/specs/2026-09-29-curinga-design.md
index 48c4228..ac6bdae 100644
--- a/docs/superpowers/specs/2026-09-29-curinga-design.md
+++ b/docs/superpowers/specs/2026-09-29-curinga-design.md
@@ -173,7 +173,7 @@ params: { targets: [19, 25] }
 ```
 O **comportamento** é uma classe Python `Modifier` inscrita em pontos de regra.
 
-**Gatilho `random` (F2):** desde a F2, todas as cartas dos dois jogos usam o gatilho `random`. O agendador mantém um **relógio de caos**: a cada fronteira, a chance de anunciar é `min(1, 0,10 × k)`, onde *k* conta as fronteiras desde o último anúncio sorteado (ou desde o início). Um acerto sorteia 1 carta do pool pelo fluxo `events`, ponderada por raridade. Não há sorteio na fronteira que abre o último turno de uma partida com limite. Cartas jogadas da mão não zeram o relógio. Números e frequências: spec F2 §5. `every_n_turns` e `on_fact` continuam no agendador para usos futuros.
+**Gatilho `random` (F2):** desde a F2, todas as cartas dos dois jogos usam o gatilho `random`. O agendador mantém um **relógio de caos**: a cada fronteira, a chance de anunciar é `min(1, 0,10 × k)`, onde *k* conta as fronteiras desde o último anúncio sorteado (ou desde o início). Um acerto sorteia 1 carta do pool pelo fluxo `events`, ponderada por raridade. Não há sorteio na fronteira que abre o último turno de uma partida com limite. Cartas jogadas da mão não zeram o relógio. Números e frequências: spec F2 §5. *Revisado em 08/10 (F3):* o relógio tem parâmetros por jogo; no xadrez não há sorteio nas 5 primeiras fronteiras, e a chance sobe 5% por fronteira (spec F3 §4.1). `every_n_turns` e `on_fact` continuam no agendador para usos futuros.
 
 ### 5.2 Turno de evento
 | Jogo | 1 turno de evento = |
````

- [ ] **Step 5: Run the same tests and watch them pass.**

Expected (backend): 17 passed.

- [ ] **Step 6: The gate.**

```bash
cd backend && uv run pytest -q && uv run pytest -q -m "rooms or slow" -n auto \
  && uv run mypy --strict app && uv run ruff check && uv run ruff format --check \
  && uv run lint-imports && uv run alembic check
```

- [ ] **Step 7: Commit and open the PR.**

`pr.md` holds the commit's body, the Review Focus items the task closes and the gate's results.

```bash
git add -A backend docs
git status --short  # nothing else, never .claude/settings.json
git commit -F - <<'EOF'
feat(events): a chaos clock per game, with its own pace and a grace before the first draw
EOF
git push -u origin feat/f3-chaos-clock
gh pr create --title "$(git log -1 --format=%s)" --body-file pr.md
```


---

### Task 3: The chess core: board, atoms and the move generator

**Branch:** `feat/f3-chess-movegen` · **Owner:** engine-coder; the development dependency (platform-coder) · **PR:** `feat(chess): a move generator with pieces as movement atoms, the Ice's slide and the king kept off the Lava, checked by perft against python-chess`

Spec F3 §5.1 and §5.2. The board is a tuple of 64 packed ints, a8 first (decision 1). Every piece moves by its atoms (pawn, knight, bishop, rook, king), so the queen, the Chancellor (rook + knight) and the Archbishop (bishop + knight) need no special case, and a grafted atom just adds a bit. Pseudo-legal moves come from the atoms. `make` lets the Ice slide the piece one square further (decision 2): a knight along the long leg of its L, never capturing, never chaining. A move is legal when the mover's king is not attacked afterwards and did not end on Lava. In the classical game the generator matches python-chess, a development dependency: perft on the six reference positions, and a hypothesis property over random games.

**Files:**
- Create: `backend/app/engine/chess/__init__.py`, `backend/app/engine/chess/board.py`, `backend/app/engine/chess/endings.py`, `backend/app/engine/chess/movegen.py`
- Modify: `backend/pyproject.toml`, `backend/uv.lock`
- Test: `backend/tests/property/test_chess_movegen_properties.py`, `backend/tests/unit/engine/chess_helpers.py`, `backend/tests/unit/engine/test_chess_board.py`, `backend/tests/unit/engine/test_chess_movegen.py`, `backend/tests/unit/engine/test_chess_perft.py`

**Interfaces:**
- Produces `app/engine/chess/board.py`: `WHITE`, `BLACK`, the atoms `PAWN KNIGHT BISHOP ROOK KING`, `KINDS = "pnbrqkca"`, `VALUES`, `STANDARD_PROMOTIONS`, `MUTANT_PROMOTIONS`, the castling bits `WK WQ BK BQ`, `piece()`, `color_of()`, `kind_of()`, `extra_of()`, `atoms_of()`, `uid_of()`, `shape_of()`, `with_kind()`, `square()`, `square_name()`, `Position(board, turn, castling, ep, halfmove, fullmove, kings, ice, lava, promotions)`, `from_fen()`, `to_fen()`, `start()`.
- Produces `app/engine/chess/movegen.py`: `Move(frm, to, lands, promotion, flags)` with the flags `CAPTURE EN_PASSANT CASTLE DOUBLE SLIDE JUMP`, `attacked()`, `in_check()`, `slide()`, `pseudo_moves()`, `make()`, `is_legal()`, `legal_moves()`, `perft()`, `uci()`; `app/engine/chess/endings.py`: `insufficient()`, `can_mate()`.

- [ ] **Step 1: Write the failing tests.**

Create `backend/tests/property/test_chess_movegen_properties.py` (the whole file):

```python
"""Random games: at every ply our legal moves equal python-chess's (spec F3 §9)."""

from __future__ import annotations

import chess
from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.chess.board import start, to_fen
from app.engine.chess.endings import insufficient
from app.engine.chess.movegen import in_check, legal_moves, make, uci


@settings(max_examples=40, deadline=None)
@given(st.lists(st.integers(min_value=0, max_value=10_000), min_size=20, max_size=120))
def test_random_games_agree_with_python_chess(picks: list[int]) -> None:
    pos = start()
    board = chess.Board()
    for pick in picks:
        ours = legal_moves(pos)
        assert sorted(uci(m) for m in ours) == sorted(m.uci() for m in board.legal_moves)
        assert in_check(pos) == board.is_check()
        assert insufficient(pos.board) == board.is_insufficient_material()
        if not ours:
            break
        move = sorted(ours, key=uci)[pick % len(ours)]
        pos = make(pos, move)
        board.push_uci(uci(move))
        assert to_fen(pos).split()[:4] == board.fen(en_passant="fen").split()[:4]
```

Create `backend/tests/unit/engine/chess_helpers.py` (the whole file):

```python
"""Small builders for chess positions in tests."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import Position, find_kings, from_fen, piece, square, square_name
from app.engine.chess.movegen import legal_moves

KINGS_ONLY = "k7/8/8/8/8/8/8/7K w - - 0 1"


def position(fen: str, *, ice: str = "", lava: str = "", **pieces: tuple[int, str]) -> Position:
    """A FEN plus optional terrain ("a4 a5") and extra pieces by square, e.g. ``d4=(WHITE, "c")``."""
    pos = from_fen(fen)
    board = list(pos.board)
    for name, (color, kind) in pieces.items():
        board[square(name)] = piece(color, kind, 90 + square(name))
    cells = tuple(board)
    return replace(
        pos,
        board=cells,
        kings=find_kings(cells),
        ice=frozenset(square(s) for s in ice.split()),
        lava=frozenset(square(s) for s in lava.split()),
    )


def targets(pos: Position, frm: str) -> dict[str, str]:
    """Legal moves of the piece on ``frm``: played square (+ promotion) -> landing square."""
    out: dict[str, str] = {}
    for m in legal_moves(pos):
        if m.frm == square(frm):
            out[square_name(m.to) + m.promotion] = square_name(m.lands)
    return out
```

Create `backend/tests/unit/engine/test_chess_board.py` (the whole file):

```python
"""Squares, packed pieces and FEN (spec F3 §5.1)."""

from __future__ import annotations

import pytest

from app.engine.chess.board import (
    BISHOP,
    BLACK,
    KNIGHT,
    ROOK,
    START_FEN,
    WHITE,
    atoms_of,
    color_of,
    from_fen,
    kind_of,
    piece,
    shape_of,
    square,
    square_name,
    start,
    to_fen,
    uid_of,
    with_kind,
)

KIWIPETE = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1"


def test_squares_run_from_a8_to_h1() -> None:
    assert (square("a8"), square("h8"), square("e4"), square("h1")) == (0, 7, 36, 63)
    assert [square_name(sq) for sq in (0, 36, 63)] == ["a8", "e4", "h1"]
    with pytest.raises(ValueError):
        square("i9")


def test_a_piece_is_its_colour_kind_atoms_and_id() -> None:
    chancellor = piece(BLACK, "c", 7)
    assert (color_of(chancellor), kind_of(chancellor), uid_of(chancellor)) == (BLACK, "c", 7)
    assert atoms_of(chancellor) == ROOK | KNIGHT
    assert atoms_of(piece(WHITE, "a")) == BISHOP | KNIGHT
    grafted = piece(WHITE, "n", 3, extra=BISHOP)
    assert atoms_of(grafted) == KNIGHT | BISHOP and kind_of(grafted) == "n"
    promoted = with_kind(piece(WHITE, "p", 12), "q")
    assert kind_of(promoted) == "q" and uid_of(promoted) == 12  # the id survives promotion
    assert shape_of(piece(WHITE, "p", 1)) == shape_of(piece(WHITE, "p", 2))


def test_fen_round_trips() -> None:
    for fen in (START_FEN, KIWIPETE, "8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 b - e3 3 40"):
        assert to_fen(from_fen(fen)) == fen
    pos = start()
    assert pos.kings == (square("e1"), square("e8"))
    assert {uid_of(p) for p in pos.board if p} == set(range(1, 33))


def test_fen_cannot_write_a_chancellor() -> None:
    pos = from_fen("k7/8/8/8/8/8/8/7K w - - 0 1")
    board = list(pos.board)
    board[square("d4")] = piece(WHITE, "c")
    with pytest.raises(ValueError):
        to_fen(type(pos)(board=tuple(board), kings=pos.kings))


def test_fen_refuses_garbage() -> None:
    for bad in ("", "8/8 w - - 0 1", "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNX w KQkq - 0 1"):
        with pytest.raises(ValueError):
            from_fen(bad)
```

Create `backend/tests/unit/engine/test_chess_movegen.py` (the whole file):

```python
"""Moves by atom, the Ice's slide, the Lava's rule for the king, castling, en passant and
promotion (spec F3 §4.4, §4.5, §5.2)."""

from __future__ import annotations

from dataclasses import replace

from app.engine.chess.board import BLACK, MUTANT_PROMOTIONS, WHITE, kind_of, square, start
from app.engine.chess.endings import can_mate, insufficient
from app.engine.chess.movegen import (
    CAPTURE,
    EN_PASSANT,
    SLIDE,
    Move,
    in_check,
    legal_moves,
    make,
)
from tests.unit.engine.chess_helpers import KINGS_ONLY, position, targets


def test_the_start_has_twenty_moves() -> None:
    assert len(legal_moves(start())) == 20


def test_the_chancellor_moves_as_rook_and_knight() -> None:
    pos = position(KINGS_ONLY, d4=(WHITE, "c"))
    moves = targets(pos, "d4")
    assert len(moves) == 14 + 8
    assert {"d8", "a4", "h4", "d1", "b3", "f5", "e6"} <= set(moves)
    assert "e5" not in moves  # no diagonal


def test_the_archbishop_moves_as_bishop_and_knight() -> None:
    pos = position(KINGS_ONLY, d4=(WHITE, "a"))
    moves = targets(pos, "d4")
    assert len(moves) == 13 + 8
    assert {"h8", "a1", "g1", "b3", "e6"} <= set(moves)
    assert "d5" not in moves  # no file


def test_a_combined_piece_gives_check_with_either_part() -> None:
    knightly = position("8/8/4k3/8/8/8/8/7K b - - 0 1", d4=(WHITE, "c"))
    assert in_check(knightly)  # the knight's jump from d4 reaches e6
    archly = position("8/8/8/8/8/8/8/k6K b - - 0 1", d4=(WHITE, "a"))
    assert in_check(archly)  # the bishop's diagonal from d4 reaches a1


def test_castling_needs_rights_empty_squares_and_no_attacked_passage() -> None:
    pos = position("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1")
    assert {"g1", "c1"} <= set(targets(pos, "e1"))
    guarded = position("r3kr2/8/8/8/8/8/8/R3K2R w KQq - 0 1")  # the f8 rook covers f1
    assert "g1" not in targets(guarded, "e1") and "c1" in targets(guarded, "e1")
    checked = position("4k3/8/8/8/8/8/4r3/R3K2R w KQ - 0 1")
    assert not {"g1", "c1"} & set(targets(checked, "e1"))
    moved = make(pos, Move(square("e1"), square("e2"), square("e2")))
    assert moved.castling & 0b0011 == 0  # the white king walked: both rights are gone


def test_castling_needs_a_plain_rook_in_the_corner() -> None:
    pos = position("4k3/8/8/8/8/8/8/4K2R w K - 0 1", h1=(WHITE, "c"))  # a Chancellor, not a rook
    assert "g1" not in targets(pos, "e1")


def test_en_passant_and_its_pin() -> None:
    pos = position("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 2")
    assert targets(pos, "e5")["d6"] == "d6"
    after = make(pos, Move(square("e5"), square("d6"), square("d6"), "", CAPTURE | EN_PASSANT))
    assert after.board[square("d5")] == 0
    pinned = position("8/8/8/K2pP2r/8/8/8/7k w - d6 0 2")  # taking would open the rank
    assert "d6" not in targets(pinned, "e5")


def test_promotion_offers_four_pieces_or_the_mutant_three() -> None:
    pos = position("8/1P6/8/8/8/8/8/k6K w - - 0 1")
    assert set(targets(pos, "b7")) == {"b8q", "b8r", "b8b", "b8n"}
    mutant = replace(pos, promotions=(MUTANT_PROMOTIONS, "qrbn"))
    assert set(targets(mutant, "b7")) == {"b8c", "b8a", "b8q"}
    after = make(mutant, Move(square("b7"), square("b8"), square("b8"), "c"))
    assert kind_of(after.board[square("b8")]) == "c"


# ----------------------------------------------------------------------------------------- Ice
def test_a_slider_slides_one_square_further_if_it_is_free() -> None:
    pos = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4")
    assert targets(pos, "a1")["a4"] == "a5"
    blocked = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4", a5=(BLACK, "p"))
    assert targets(blocked, "a1")["a4"] == "a4"  # the slide never captures: it stays on the Ice


def test_the_slide_never_chains() -> None:
    pos = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4 a5")
    assert targets(pos, "a1")["a4"] == "a5"


def test_a_capture_on_ice_slides_too() -> None:
    pos = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4", a4=(BLACK, "n"))
    move = next(m for m in legal_moves(pos) if m.frm == square("a1") and m.to == square("a4"))
    assert move.lands == square("a5") and move.flags & CAPTURE and move.flags & SLIDE
    after = make(pos, move)
    assert after.board[square("a4")] == 0 and kind_of(after.board[square("a5")]) == "r"


def test_a_knight_slides_along_the_long_leg_of_its_l() -> None:
    pos = position(KINGS_ONLY.replace("7K", "6NK"), ice="f3 h3")
    moves = targets(pos, "g1")
    assert moves["f3"] == "f4" and moves["h3"] == "h4"
    sideways = position("k7/8/8/8/1N6/8/8/7K w - - 0 1", ice="d5")  # long leg along the rank
    assert targets(sideways, "b4")["d5"] == "e5"


def test_a_pawn_slides_in_its_direction_and_may_promote_by_sliding() -> None:
    pos = position("8/8/4P3/8/8/8/8/k6K w - - 0 1", ice="e7")
    assert set(targets(pos, "e6")) == {"e7q", "e7r", "e7b", "e7n"}
    assert set(targets(pos, "e6").values()) == {"e8"}


def test_a_double_step_that_slides_creates_no_en_passant() -> None:
    pos = position("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1", ice="e4")
    move = next(m for m in legal_moves(pos) if m.to == square("e4"))
    assert move.lands == square("e5")
    assert make(pos, move).ep == -1


def test_castling_never_slides() -> None:
    pos = position("4k3/8/8/8/8/8/8/4K2R w K - 0 1", ice="g1 f1")
    assert targets(pos, "e1")["g1"] == "g1"


def test_legality_is_judged_where_the_piece_lands() -> None:
    pos = position("k7/8/8/r7/8/4K3/8/8 w - - 0 1", ice="e4")  # e4 slides the king to e5
    assert "e4" not in targets(pos, "e3")
    assert "d4" in targets(pos, "e3")


# ---------------------------------------------------------------------------------------- Lava
def test_the_king_never_ends_on_lava_but_other_pieces_may() -> None:
    pos = position("k7/8/8/8/8/8/8/R3K3 w - - 0 1", lava="e2 a3")
    assert "e2" not in targets(pos, "e1")
    assert "a3" in targets(pos, "a1")
    castle = position("4k3/8/8/8/8/8/8/4K2R w K - 0 1", lava="g1")
    assert "g1" not in targets(castle, "e1")


# ------------------------------------------------------------------------------------- endings
def test_insufficient_material_follows_the_spec_list() -> None:
    def board(fen: str) -> tuple[int, ...]:
        return position(fen).board

    assert insufficient(board("k7/8/8/8/8/8/8/7K w - - 0 1"))
    assert insufficient(board("k7/8/8/8/8/8/8/5N1K w - - 0 1"))
    assert insufficient(board("k7/8/8/2b5/8/8/8/2B4K w - - 0 1"))  # bishops on one colour
    assert not insufficient(board("k7/8/8/3b4/8/8/8/2B4K w - - 0 1"))
    assert not insufficient(board("k7/8/8/8/8/8/8/4NN1K w - - 0 1"))
    assert not insufficient(position(KINGS_ONLY, d4=(WHITE, "a")).board)  # an Archbishop mates


def test_can_mate_needs_more_than_a_lone_minor() -> None:
    board = position("k7/8/8/8/8/8/8/5N1K w - - 0 1").board
    assert not can_mate(board, WHITE) and not can_mate(board, BLACK)
    rooked = position("k7/r7/8/8/8/8/8/7K w - - 0 1").board
    assert can_mate(rooked, BLACK) and not can_mate(rooked, WHITE)
```

Create `backend/tests/unit/engine/test_chess_perft.py` (the whole file):

```python
"""Perft against the published counts and python-chess (spec F3 §9): the classic rules match 100%.

python-chess (GPL) is a test-only oracle: it never ships in the image."""

from __future__ import annotations

import chess
import pytest

from app.engine.chess.board import from_fen
from app.engine.chess.movegen import legal_moves, perft, uci

# (FEN, depth, nodes): the start, Kiwipete and positions 3 to 6 of the chessprogramming wiki.
POSITIONS = [
    ("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 3, 8902),
    ("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1", 2, 2039),
    ("8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1", 4, 43238),
    ("r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1", 3, 9467),
    ("rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8", 2, 1486),
    ("r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10", 2, 2079),
]


@pytest.mark.parametrize(("fen", "depth", "nodes"), POSITIONS)
def test_perft_matches_the_published_counts(fen: str, depth: int, nodes: int) -> None:
    assert perft(from_fen(fen), depth) == nodes


@pytest.mark.parametrize(("fen", "depth", "nodes"), POSITIONS)
def test_the_legal_moves_match_python_chess(fen: str, depth: int, nodes: int) -> None:
    ours = sorted(uci(m) for m in legal_moves(from_fen(fen)))
    theirs = sorted(m.uci() for m in chess.Board(fen).legal_moves)
    assert ours == theirs
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd backend && uv run pytest -q tests/property/test_chess_movegen_properties.py tests/unit/engine/test_chess_board.py tests/unit/engine/test_chess_movegen.py tests/unit/engine/test_chess_perft.py
```

Expected: 4 errors. They fail because the new code is not there yet: `ModuleNotFoundError: No module named 'app.engine.chess'`; `ModuleNotFoundError: No module named 'chess'`.

- `ERROR tests/property/test_chess_movegen_properties.py`
- `ERROR tests/unit/engine/test_chess_board.py`
- `ERROR tests/unit/engine/test_chess_movegen.py`
- `ERROR tests/unit/engine/test_chess_perft.py`

- [ ] **Step 3: The engine.**

Create `backend/app/engine/chess/__init__.py` (the whole file):

```python
"""Chess with chaos (spec F3): pieces as movement atoms, terrain-aware moves, six chaos cards."""
```

Create `backend/app/engine/chess/board.py` (the whole file):

```python
"""Squares, pieces and positions (spec F3 §5.1).

The board is a tuple of 64 squares, a8 = 0 ... h1 = 63 (row 0 is the 8th rank). A square holds 0
when empty, or a piece packed in a small int, so the search copies boards cheaply:

    bit 0       1 (an occupied square is never 0)
    bit 1       colour: 0 white, 1 black
    bits 2-4    kind: index into KINDS ("pnbrqkca")
    bits 5-9    grafted movement atoms (Metamorfose), on top of the kind's own
    bits 10+    the piece's id, stable across moves (timers of temporary pieces follow it)

A piece moves by its **atoms** (pawn, knight, bishop, rook, king): the queen is bishop + rook, the
Chancellor rook + knight and the Archbishop bishop + knight, so every combined piece needs no
special case.
"""

from __future__ import annotations

from dataclasses import dataclass, field

WHITE, BLACK = 0, 1

PAWN, KNIGHT, BISHOP, ROOK, KING = 1, 2, 4, 8, 16
KINDS = "pnbrqkca"  # c = Chancellor (rook + knight), a = Archbishop (bishop + knight)
KIND_ATOMS = (PAWN, KNIGHT, BISHOP, ROOK, BISHOP | ROOK, KING, ROOK | KNIGHT, BISHOP | KNIGHT)
VALUES = {"p": 1, "n": 3, "b": 3, "r": 5, "q": 9, "k": 0, "c": 8, "a": 7}
STANDARD_PROMOTIONS = "qrbn"
MUTANT_PROMOTIONS = "caq"  # Mutação: two of {rook, bishop, knight}

_KIND_INDEX = {kind: i for i, kind in enumerate(KINDS)}
_SHAPE = 0x3FF  # everything but the id: what a position "looks like"

# Castling rights, one bit each.
WK, WQ, BK, BQ = 1, 2, 4, 8
FILES = "abcdefgh"


def piece(color: int, kind: str, uid: int = 0, extra: int = 0) -> int:
    return 1 | (color << 1) | (_KIND_INDEX[kind] << 2) | (extra << 5) | (uid << 10)


def color_of(p: int) -> int:
    return (p >> 1) & 1


def kind_of(p: int) -> str:
    return KINDS[(p >> 2) & 7]


def extra_of(p: int) -> int:
    return (p >> 5) & 31


def atoms_of(p: int) -> int:
    return KIND_ATOMS[(p >> 2) & 7] | ((p >> 5) & 31)


def uid_of(p: int) -> int:
    return p >> 10


def shape_of(p: int) -> int:
    """The piece without its id: two positions that look the same compare equal."""
    return p & _SHAPE


def with_kind(p: int, kind: str, extra: int = 0) -> int:
    return piece(color_of(p), kind, uid_of(p), extra)


def square(name: str) -> int:
    """'e4' -> 36."""
    if len(name) != 2 or name[0] not in FILES or name[1] not in "12345678":
        raise ValueError(f"not a square: {name!r}")
    return (8 - int(name[1])) * 8 + FILES.index(name[0])


def square_name(sq: int) -> str:
    return FILES[sq % 8] + str(8 - sq // 8)


def file_of(sq: int) -> int:
    return sq % 8


def row_of(sq: int) -> int:
    """0 is the 8th rank, 7 the 1st."""
    return sq // 8


def is_light(sq: int) -> bool:
    return (sq // 8 + sq % 8) % 2 == 0


@dataclass(frozen=True, slots=True)
class Position:
    """What the move generator needs: pieces, the side to move, castling, en passant, the
    clocks for the 50-move rule, the terrain that changes how pieces land, and which pieces each
    side may promote to."""

    board: tuple[int, ...]
    turn: int = WHITE
    castling: int = 0
    ep: int = -1  # the square a pawn just skipped, or -1
    halfmove: int = 0  # plies since the last capture or pawn move
    fullmove: int = 1
    kings: tuple[int, int] = (-1, -1)  # each side's king square
    ice: frozenset[int] = field(default_factory=frozenset)
    lava: frozenset[int] = field(default_factory=frozenset)
    promotions: tuple[str, str] = (STANDARD_PROMOTIONS, STANDARD_PROMOTIONS)


def find_kings(board: tuple[int, ...]) -> tuple[int, int]:
    kings = [-1, -1]
    for sq, p in enumerate(board):
        if p and kind_of(p) == "k":
            kings[color_of(p)] = sq
    return kings[0], kings[1]


START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
_FEN_KINDS = {"p", "n", "b", "r", "q", "k"}


def from_fen(fen: str) -> Position:
    """A standard position (ids follow square order: a8 = 1 ...)."""
    parts = fen.split()
    if len(parts) != 6:
        raise ValueError("a FEN has six fields")
    rows = parts[0].split("/")
    if len(rows) != 8:
        raise ValueError("a FEN board has eight rows")
    board: list[int] = []
    uid = 1
    for row in rows:
        for ch in row:
            if ch.isdigit():
                board.extend([0] * int(ch))
                continue
            kind = ch.lower()
            if kind not in _FEN_KINDS:
                raise ValueError(f"unknown piece {ch!r}")
            board.append(piece(WHITE if ch.isupper() else BLACK, kind, uid))
            uid += 1
        if len(board) % 8:
            raise ValueError("a FEN row holds eight squares")
    if len(board) != 64:
        raise ValueError("a FEN board holds 64 squares")
    rights = 0
    for ch in parts[2]:
        rights |= {"K": WK, "Q": WQ, "k": BK, "q": BQ, "-": 0}[ch]
    cells = tuple(board)
    return Position(
        board=cells,
        turn=WHITE if parts[1] == "w" else BLACK,
        castling=rights,
        ep=-1 if parts[3] == "-" else square(parts[3]),
        halfmove=int(parts[4]),
        fullmove=int(parts[5]),
        kings=find_kings(cells),
    )


def to_fen(pos: Position) -> str:
    """Only for standard pieces (Stockfish and python-chess know no Chancellor)."""
    rows: list[str] = []
    for r in range(8):
        out, empty = "", 0
        for f in range(8):
            p = pos.board[r * 8 + f]
            if not p:
                empty += 1
                continue
            kind = kind_of(p)
            if kind not in _FEN_KINDS or extra_of(p):
                raise ValueError("this position holds a piece FEN cannot write")
            if empty:
                out, empty = out + str(empty), 0
            out += kind.upper() if color_of(p) == WHITE else kind
        rows.append(out + (str(empty) if empty else ""))
    rights = "".join(
        c for bit, c in ((WK, "K"), (WQ, "Q"), (BK, "k"), (BQ, "q")) if pos.castling & bit
    )
    ep = square_name(pos.ep) if pos.ep >= 0 else "-"
    side = "w" if pos.turn == WHITE else "b"
    return f"{'/'.join(rows)} {side} {rights or '-'} {ep} {pos.halfmove} {pos.fullmove}"


def start() -> Position:
    return from_fen(START_FEN)
```

Create `backend/app/engine/chess/endings.py` (the whole file):

```python
"""Material that cannot mate (spec F3 §3.2): automatic draws and the time-out exception."""

from __future__ import annotations

from app.engine.chess.board import color_of, extra_of, is_light, kind_of


def _others(board: tuple[int, ...]) -> list[tuple[int, int]]:
    return [(sq, p) for sq, p in enumerate(board) if p and kind_of(p) != "k"]


def _plain_minor(p: int) -> bool:
    return kind_of(p) in "nb" and not extra_of(p)


def insufficient(board: tuple[int, ...]) -> bool:
    """Neither side can ever mate: kings alone, kings and a single bishop or knight, or kings
    and bishops all on squares of one colour. Chancellor and Archbishop always can."""
    others = _others(board)
    if not others:
        return True
    if len(others) == 1 and _plain_minor(others[0][1]):
        return True
    bishops = all(kind_of(p) == "b" and not extra_of(p) for _, p in others)
    return bishops and len({is_light(sq) for sq, _ in others}) == 1


def can_mate(board: tuple[int, ...], color: int) -> bool:
    """Whether ``color`` has mating material, by the same criterion: more than the king and a
    single plain bishop or knight. A flag against a side that cannot mate is a draw."""
    mine = [p for _, p in _others(board) if color_of(p) == color]
    return not (not mine or (len(mine) == 1 and _plain_minor(mine[0])))
```

Create `backend/app/engine/chess/movegen.py` (the whole file):

```python
"""Move generation (spec F3 §5.2).

Pseudo-legal moves come from each piece's atoms; applying a move lets the Ice slide the piece one
square further; a move is legal when, after it, the mover's own king is not attacked and the king
did not end on Lava. The search uses the same functions, so chaos rules live in one place.
"""

from __future__ import annotations

from typing import NamedTuple

from app.engine.chess.board import (
    BISHOP,
    BK,
    BLACK,
    BQ,
    KING,
    KNIGHT,
    PAWN,
    ROOK,
    WHITE,
    WK,
    WQ,
    Position,
    atoms_of,
    square_name,
    with_kind,
)

# Move flags.
CAPTURE, EN_PASSANT, CASTLE, DOUBLE, SLIDE, JUMP = 1, 2, 4, 8, 16, 32


class Move(NamedTuple):
    frm: int
    to: int  # the square the piece is played to
    lands: int  # where it ends: one further when it slides on Ice
    promotion: str = ""
    flags: int = 0


def _on(r: int, f: int) -> bool:
    return 0 <= r < 8 and 0 <= f < 8


def _steps(deltas: tuple[tuple[int, int], ...]) -> tuple[tuple[int, ...], ...]:
    return tuple(
        tuple((r + dr) * 8 + f + df for dr, df in deltas if _on(r + dr, f + df))
        for r, f in ((sq // 8, sq % 8) for sq in range(64))
    )


def _rays(dirs: tuple[tuple[int, int], ...]) -> tuple[tuple[tuple[int, ...], ...], ...]:
    out: list[tuple[tuple[int, ...], ...]] = []
    for sq in range(64):
        r0, f0 = divmod(sq, 8)
        rays: list[tuple[int, ...]] = []
        for dr, df in dirs:
            ray: list[int] = []
            r, f = r0 + dr, f0 + df
            while _on(r, f):
                ray.append(r * 8 + f)
                r, f = r + dr, f + df
            if ray:
                rays.append(tuple(ray))
        out.append(tuple(rays))
    return tuple(out)


KNIGHT_TARGETS = _steps(((-2, -1), (-2, 1), (-1, -2), (-1, 2), (1, -2), (1, 2), (2, -1), (2, 1)))
KING_TARGETS = _steps(((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)))
DIAGONAL_RAYS = _rays(((-1, -1), (-1, 1), (1, -1), (1, 1)))
ORTHOGONAL_RAYS = _rays(((-1, 0), (1, 0), (0, -1), (0, 1)))
# The squares a pawn of each colour on a square attacks (white moves toward row 0).
PAWN_ATTACKS = (_steps(((-1, -1), (-1, 1))), _steps(((1, -1), (1, 1))))

# Castling: (right, king from, king to, rook from, rook to, squares that must be empty).
CASTLES = (
    (WK, 60, 62, 63, 61, (61, 62)),
    (WQ, 60, 58, 56, 59, (57, 58, 59)),
    (BK, 4, 6, 7, 5, (5, 6)),
    (BQ, 4, 2, 0, 3, (1, 2, 3)),
)
_CORNER_RIGHTS = {63: WK, 56: WQ, 7: BK, 0: BQ}
_KING_RIGHTS = (WK | WQ, BK | BQ)
_KING_KIND = 5 << 2  # kind bits of "k" in a packed piece
_PAWN_KIND = 0
_ROOK_KIND = 3 << 2


def attacked(board: tuple[int, ...], sq: int, by: int) -> bool:
    """Is ``sq`` attacked by a piece of colour ``by``? Works for any combination of atoms."""
    mine = 1 | (by << 1)
    for t in KNIGHT_TARGETS[sq]:
        p = board[t]
        if p & 3 == mine and atoms_of(p) & KNIGHT:
            return True
    for t in KING_TARGETS[sq]:
        p = board[t]
        if p & 3 == mine and atoms_of(p) & KING:
            return True
    for t in PAWN_ATTACKS[1 - by][sq]:
        p = board[t]
        if p & 3 == mine and atoms_of(p) & PAWN:
            return True
    for ray in DIAGONAL_RAYS[sq]:
        for t in ray:
            p = board[t]
            if p:
                if p & 3 == mine and atoms_of(p) & BISHOP:
                    return True
                break
    for ray in ORTHOGONAL_RAYS[sq]:
        for t in ray:
            p = board[t]
            if p:
                if p & 3 == mine and atoms_of(p) & ROOK:
                    return True
                break
    return False


def in_check(pos: Position) -> bool:
    king = pos.kings[pos.turn]
    return king >= 0 and attacked(pos.board, king, 1 - pos.turn)


def _sign(x: int) -> int:
    return (x > 0) - (x < 0)


def slide(pos: Position, frm: int, to: int, jump: bool) -> int:
    """Where a piece played from ``frm`` to ``to`` ends. On Ice it goes one square further in the
    direction of its move (a knight along the long leg of its L) if that square is on the board
    and empty; it never captures and never chains."""
    if to not in pos.ice:
        return to
    dr, df = to // 8 - frm // 8, to % 8 - frm % 8
    step = (_sign(dr), _sign(df))
    if jump:  # a knight's jump slides along its long leg
        step = (0, step[1]) if abs(df) == 2 else (step[0], 0)
    r, f = to // 8 + step[0], to % 8 + step[1]
    if not _on(r, f):
        return to
    nxt = r * 8 + f
    return nxt if pos.board[nxt] == 0 else to


def pseudo_moves(pos: Position) -> list[Move]:
    board, me = pos.board, pos.turn
    mine = 1 | (me << 1)
    out: list[Move] = []
    for sq, p in enumerate(board):
        if p & 3 != mine:
            continue
        atoms = atoms_of(p)
        if atoms & PAWN:
            _pawn_moves(pos, sq, out)
        if atoms & KNIGHT:
            for t in KNIGHT_TARGETS[sq]:
                q = board[t]
                if q & 3 != mine:
                    _add(pos, out, sq, t, CAPTURE if q else 0, jump=True)
        if atoms & KING:
            for t in KING_TARGETS[sq]:
                q = board[t]
                if q & 3 != mine:
                    _add(pos, out, sq, t, CAPTURE if q else 0, jump=False)
            if p & 0x1C == _KING_KIND:
                _castles(pos, sq, out)
        if atoms & BISHOP:
            _ray_moves(pos, out, sq, DIAGONAL_RAYS[sq], mine)
        if atoms & ROOK:
            _ray_moves(pos, out, sq, ORTHOGONAL_RAYS[sq], mine)
    return out


def _add(pos: Position, out: list[Move], frm: int, to: int, flags: int, *, jump: bool) -> None:
    lands = slide(pos, frm, to, jump)
    if lands != to:
        flags |= SLIDE
    out.append(Move(frm, to, lands, "", flags | (JUMP if jump else 0)))


def _ray_moves(
    pos: Position, out: list[Move], sq: int, rays: tuple[tuple[int, ...], ...], mine: int
) -> None:
    board = pos.board
    for ray in rays:
        for t in ray:
            q = board[t]
            if q:
                if q & 3 != mine:
                    _add(pos, out, sq, t, CAPTURE, jump=False)
                break
            _add(pos, out, sq, t, 0, jump=False)


def _pawn_moves(pos: Position, sq: int, out: list[Move]) -> None:
    board, me = pos.board, pos.turn
    r, f = divmod(sq, 8)
    step = -1 if me == WHITE else 1
    nr = r + step
    if not 0 <= nr < 8:
        return
    start_row = 6 if me == WHITE else 1
    one = nr * 8 + f
    if board[one] == 0:
        _pawn_add(pos, out, sq, one, 0)
        two = (nr + step) * 8 + f
        if r == start_row and board[two] == 0:
            _pawn_add(pos, out, sq, two, DOUBLE)
    for df in (-1, 1):
        nf = f + df
        if not 0 <= nf < 8:
            continue
        t = nr * 8 + nf
        q = board[t]
        if q and (q >> 1) & 1 != me:
            _pawn_add(pos, out, sq, t, CAPTURE)
        elif t == pos.ep and not q:
            _pawn_add(pos, out, sq, t, CAPTURE | EN_PASSANT)


def _pawn_add(pos: Position, out: list[Move], frm: int, to: int, flags: int) -> None:
    lands = slide(pos, frm, to, jump=False)
    if lands != to:
        flags |= SLIDE
    last_row = 0 if pos.turn == WHITE else 7
    if lands // 8 == last_row:
        for kind in pos.promotions[pos.turn]:
            out.append(Move(frm, to, lands, kind, flags))
    else:
        out.append(Move(frm, to, lands, "", flags))


def _castles(pos: Position, sq: int, out: list[Move]) -> None:
    board = pos.board
    rook = 1 | (pos.turn << 1) | _ROOK_KIND
    for right, king_from, king_to, rook_from, _, empty in CASTLES:
        if not pos.castling & right or sq != king_from:
            continue
        if board[rook_from] & 0x3FF != rook:  # a plain rook (not transformed, not grafted)
            continue
        if any(board[t] for t in empty):
            continue
        out.append(Move(sq, king_to, king_to, "", CASTLE))


def make(pos: Position, move: Move) -> Position:
    """The position after ``move`` (no legality check). Promotion and transformation keep the
    piece's id."""
    board = list(pos.board)
    me = pos.turn
    p = board[move.frm]
    board[move.frm] = 0
    if move.flags & EN_PASSANT:
        board[move.to + (8 if me == WHITE else -8)] = 0
    if move.flags & CASTLE:
        for _, king_from, king_to, rook_from, rook_to, _ in CASTLES:
            if king_from == move.frm and king_to == move.to:
                board[rook_to], board[rook_from] = board[rook_from], 0
                break
    board[move.to] = 0
    board[move.lands] = with_kind(p, move.promotion) if move.promotion else p
    rights = pos.castling
    is_king = p & 0x1C == _KING_KIND
    if is_king:
        rights &= ~_KING_RIGHTS[me]
    rights &= ~_CORNER_RIGHTS.get(move.frm, 0) & ~_CORNER_RIGHTS.get(move.to, 0)
    ep = (move.frm + move.to) // 2 if move.flags & DOUBLE and move.lands == move.to else -1
    reset = move.flags & CAPTURE or p & 0x1C == _PAWN_KIND
    kings = pos.kings
    if is_king:
        kings = (move.lands, kings[1]) if me == WHITE else (kings[0], move.lands)
    return Position(
        board=tuple(board),
        turn=1 - me,
        castling=rights,
        ep=ep,
        halfmove=0 if reset else pos.halfmove + 1,
        fullmove=pos.fullmove + (1 if me == BLACK else 0),
        kings=kings,
        ice=pos.ice,
        lava=pos.lava,
        promotions=pos.promotions,
    )


def is_legal(pos: Position, move: Move, after: Position | None = None) -> bool:
    me, them = pos.turn, 1 - pos.turn
    passing = (move.frm + move.to) // 2  # the square a castling king crosses
    if move.flags & CASTLE and (in_check(pos) or attacked(pos.board, passing, them)):
        return False
    nxt = after if after is not None else make(pos, move)
    king = nxt.kings[me]
    if king == move.lands and king in pos.lava:  # the king never ends a move on Lava
        return False
    return not attacked(nxt.board, king, them)


def legal_moves(pos: Position) -> list[Move]:
    return [m for m in pseudo_moves(pos) if is_legal(pos, m)]


def perft(pos: Position, depth: int) -> int:
    """Leaf nodes at ``depth`` plies (the standard move-generator check)."""
    if depth == 0:
        return 1
    total = 0
    for m in pseudo_moves(pos):
        nxt = make(pos, m)
        if is_legal(pos, m, nxt):
            total += 1 if depth == 1 else perft(nxt, depth - 1)
    return total


def uci(move: Move) -> str:
    """The move as python-chess and Stockfish write it (the played square, not the slide)."""
    return square_name(move.frm) + square_name(move.to) + move.promotion
```

- [ ] **Step 4: The build and CI.**

Apply to `backend/pyproject.toml`:

```diff
diff --git a/backend/pyproject.toml b/backend/pyproject.toml
index 00af7f9..044806f 100644
--- a/backend/pyproject.toml
+++ b/backend/pyproject.toml
@@ -14,6 +14,7 @@ dependencies = [
 
 [dependency-groups]
 dev = [
+    "chess>=1.11.2",
     "httpx>=0.28.1",
     "httpx-ws>=0.9.0",
     "hypothesis>=6.168.3",
```

Apply to `backend/uv.lock`:

```diff
diff --git a/backend/uv.lock b/backend/uv.lock
index ac6a18f..54da5b4 100644
--- a/backend/uv.lock
+++ b/backend/uv.lock
@@ -463,6 +463,12 @@ wheels = [
     { url = "https://files.pythonhosted.org/packages/cc/61/d01fc49b8dea277640b55a9e15960dbca9fdc8c9fde18e572d39c59f4019/charset_normalizer-3.5.1-py3-none-any.whl", hash = "sha256:6df0ec430f9a831772c23ca5a224cba36517a58a84bb32c32bb59a9fa67c47f6", size = 68658, upload-time = "2026-08-15T08:20:43.306Z" },
 ]
 
+[[package]]
+name = "chess"
+version = "1.11.2"
+source = { registry = "https://pypi.org/simple" }
+sdist = { url = "https://files.pythonhosted.org/packages/93/09/7d04d7581ae3bb8b598017941781bceb7959dd1b13e3ebf7b6a2cd843bc9/chess-1.11.2.tar.gz", hash = "sha256:a8b43e5678fdb3000695bdaa573117ad683761e5ca38e591c4826eba6d25bb39", size = 6131385, upload-time = "2025-02-25T19:10:27.328Z" }
+
 [[package]]
 name = "click"
 version = "8.5.0"
@@ -497,6 +503,7 @@ dependencies = [
 
 [package.dev-dependencies]
 dev = [
+    { name = "chess" },
     { name = "httpx" },
     { name = "httpx-ws" },
     { name = "hypothesis" },
@@ -522,6 +529,7 @@ requires-dist = [
 
 [package.metadata.requires-dev]
 dev = [
+    { name = "chess", specifier = ">=1.11.2" },
     { name = "httpx", specifier = ">=0.28.1" },
     { name = "httpx-ws", specifier = ">=0.9.0" },
     { name = "hypothesis", specifier = ">=6.168.3" },
```

- [ ] **Step 5: Run the same tests and watch them pass.**

Expected (backend): 37 passed.

- [ ] **Step 6: The gate.**

```bash
cd backend && uv run pytest -q && uv run pytest -q -m "rooms or slow" -n auto \
  && uv run mypy --strict app && uv run ruff check && uv run ruff format --check \
  && uv run lint-imports && uv run alembic check
```

- [ ] **Step 7: Commit and open the PR.**

`pr.md` holds the commit's body, the Review Focus items the task closes and the gate's results.

```bash
git add -A backend
git status --short  # nothing else, never .claude/settings.json
git commit -F - <<'EOF'
feat(chess): a move generator with pieces as movement atoms, the Ice's slide and the king kept off the Lava, checked by perft against python-chess
EOF
git push -u origin feat/f3-chess-movegen
gh pr create --title "$(git log -1 --format=%s)" --body-file pr.md
```


---

### Task 4: The chess engine

**Branch:** `feat/f3-chess-engine` · **Owner:** engine-coder; the opening data and its script (platform-coder) · **PR:** `feat(chess): the chess engine: clocks with increment, every ending, takebacks, draw offers, a notated history, captures, material, opening names and views`

Spec F3 §3.2, §3.3, §5.3 to §5.5. `ChessRules` implements the `GameRules` contract. White is drawn from the seed or given by the room (a rematch). The clocks have an increment; the engine only subtracts the `elapsed_ms` an action brings, and a move that comes after the flag loses on time. It covers every ending: mate, stalemate, threefold repetition (the key holds the terrain and the active events), fifty moves, insufficient material (combined pieces always mate), and time against a side that cannot mate. Also: resignation, draw offers between two people (a move declines), and one takeback against the AI (decision 4). Chaos cards are played on my turn before moving; the draft card is put at stake between full moves 10 and 20. A flag or an abandonment while a won draft waits for a discard drops the oldest card (RF-2). The history notes the piece, the squares, a capture, a check, a mate, a castle, the file or rank that tells two pieces apart, a fork and the board after. The view also shows the captures with material, and the opening's name from the generated book (decision 3).

**Files:**
- Create: `backend/app/engine/chess/book.py`, `backend/app/engine/chess/openings.py`, `backend/app/engine/chess/openings_data.py`, `backend/app/engine/chess/rules.py`, `backend/app/engine/chess/state.py`, `backend/data/openings/README.md`, `backend/data/openings/a.tsv`, `backend/data/openings/b.tsv`, `backend/data/openings/c.tsv`, `backend/data/openings/d.tsv`, `backend/data/openings/e.tsv`, `backend/scripts/gen_openings.py`
- Modify: `backend/app/engine/chess/movegen.py`, `backend/pyproject.toml`
- Test: `backend/tests/property/test_chess_properties.py`, `backend/tests/unit/engine/test_chess_rules.py`

**Interfaces:**
- Consumes: Task 3's board and generator; the scheduler, draft and hand helpers of `app/engine/events/`.
- Produces `app/engine/chess/state.py`: `ChessConfig(clock_ms, increment_ms, white, events_mode, chosen_events, initial_hands, takeback_seats, draw_offers, seats=2)`, `Phase`, `Ply`, `Result`, `ChessState`, `Action(kind, seat, frm, to, promotion, index, elapsed_ms)`, `DRAFT_MOVES`, `CHESS_CLOCK_STEPS = 20`, `CHESS_CLOCK_GRACE = 5`.
- Produces `app/engine/chess/rules.py`: `ChessRules` (`setup`, `apply`, `parse_action`, `legal_actions`, `legal_moves`, `can_take_back`, `playable_indices`, `pending_seats`, `decision_key`, `seat_to_move`, `outcome`, `view`, `apply_all`), `position_key()`, `board_text()`, `fork_targets()`, `disambiguation()`; `app/engine/chess/openings.py`: `opening_at()`, `book_moves()`, `in_book()`, `family()`; `app/engine/chess/book.py`: `book_key()`, `build()`; `movegen.move_from_uci()` and `attacks_from()`.

- [ ] **Step 1: Write the failing tests.**

Create `backend/tests/property/test_chess_properties.py` (the whole file):

```python
"""Chess matches are deterministic: the same seed and action log replay the same match."""

from __future__ import annotations

from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, Phase
from app.engine.events.modes import EventsMode

RULES = ChessRules()


@settings(max_examples=25, deadline=None)
@given(
    seed=st.binary(min_size=16, max_size=16),
    picks=st.lists(st.integers(min_value=0, max_value=10_000), min_size=10, max_size=80),
)
def test_the_same_seed_and_log_replay_the_same_match(seed: bytes, picks: list[int]) -> None:
    config = ChessConfig(clock_ms=60_000, increment_ms=1_000, events_mode=EventsMode.OFF)
    state = RULES.setup(config, seed)
    log: list[Action] = []
    for pick in picks:
        if state.phase is not Phase.PLAYING:
            break
        seat = RULES.seat_to_move(state)
        moves = sorted(RULES.legal_moves(state, seat))
        move = moves[pick % len(moves)]
        action = Action("move", seat, move.frm, move.to, move.promotion, elapsed_ms=pick % 900)
        log.append(action)
        state = RULES.apply(state, action).state
    assert RULES.apply_all(RULES.setup(config, seed), log) == state
```

Create `backend/tests/unit/engine/test_chess_rules.py` (the whole file):

```python
"""The chess match: colours, the clock, moves and their history, every ending, takebacks, draw
offers, the event-turn boundary and the views (spec F3 §3, §5)."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.chess.board import BLACK, WHITE, from_fen, square
from app.engine.chess.rules import ChessRules, position_key
from app.engine.chess.state import Action, ChessConfig, ChessState, Phase, Result
from app.engine.core.types import EngineError
from app.engine.events.catalog import Catalog, ChaosCardDef, Rarity, Trigger, WhenPlayed
from app.engine.events.modes import EventsMode

R = ChessRules()
SEED = bytes(16)


def game(**config: object) -> ChessState:
    return R.setup(ChessConfig(white=0, **config), SEED)  # type: ignore[arg-type]


def mv(state: ChessState, frm: str, to: str, promotion: str = "", elapsed: int = 0) -> ChessState:
    seat = R.seat_to_move(state)
    action = Action("move", seat, square(frm), square(to), promotion, elapsed_ms=elapsed)
    return R.apply(state, action).state


def play(state: ChessState, moves: str) -> ChessState:
    for text in moves.split():
        state = mv(state, text[:2], text[2:4], text[4:])
    return state


def at(fen: str, **config: object) -> ChessState:
    state = game(**config)
    pos = from_fen(fen)
    return replace(state, pos=pos, seen=(position_key(pos, state.scheduler),))


# ------------------------------------------------------------------------------------- setup
def test_the_seed_draws_who_plays_white_unless_the_room_says() -> None:
    drawn = {R.setup(ChessConfig(), bytes([n]) * 16).colors for n in range(20)}
    assert drawn == {(WHITE, BLACK), (BLACK, WHITE)}
    assert R.setup(ChessConfig(white=1), SEED).colors == (BLACK, WHITE)


def test_setup_starts_both_clocks_and_a_slow_chaos_clock() -> None:
    state = game(clock_ms=300_000, increment_ms=3_000)
    assert state.clocks == (300_000, 300_000) and state.phase is Phase.PLAYING
    assert (state.scheduler.clock_steps, state.scheduler.grace) == (20, 5)
    assert R.pending_seats(state) == (0,)


def test_the_draft_goes_on_stake_between_moves_10_and_20() -> None:
    turns = {
        R.setup(ChessConfig(events_mode=EventsMode.DRAFT), bytes([n]) * 16).draft.turn
        for n in range(200)
    }
    assert min(turns) >= 10 and max(turns) <= 20 and len(turns) > 5


def test_parse_action_takes_squares_and_refuses_the_server_s_kinds() -> None:
    action = R.parse_action(0, {"kind": "move", "from": "e7", "to": "e8", "promotion": "c"})
    assert (action.frm, action.to, action.promotion) == (square("e7"), square("e8"), "c")
    assert (
        R.parse_action(0, {"kind": "move", "from": "e2", "to": "e4", "elapsed_ms": 9}).elapsed_ms
        == 0
    )
    for bad in (
        {"kind": "flag"},
        {"kind": "forfeit"},
        {"kind": "move", "from": "e9", "to": "e4"},
        {"kind": "move", "from": "e2", "to": "e4", "promotion": "k"},
        {"kind": "play_card", "index": "0"},
        {"kind": "warp"},
    ):
        with pytest.raises(EngineError) as exc:
            R.parse_action(0, bad)
        assert exc.value.code == "ILLEGAL_ACTION"


# ------------------------------------------------------------------------------------- moves
def test_only_the_seat_to_move_plays_and_only_legal_moves() -> None:
    state = game()
    with pytest.raises(EngineError) as other:
        R.apply(state, Action("move", 1, square("e7"), square("e5")))
    assert other.value.code == "NOT_YOUR_TURN"
    with pytest.raises(EngineError) as illegal:
        R.apply(state, Action("move", 0, square("e2"), square("e5")))
    assert illegal.value.code == "ILLEGAL_ACTION"
    state = mv(state, "e2", "e4")
    assert R.pending_seats(state) == (1,) and state.history[-1].piece == "p"


def test_a_promotion_must_be_named_and_legal() -> None:
    state = at("8/4P3/8/8/8/8/8/k6K w - - 0 1")
    with pytest.raises(EngineError):
        mv(state, "e7", "e8")
    with pytest.raises(EngineError):
        mv(state, "e7", "e8", "c")  # only with Mutação
    state = mv(state, "e7", "e8", "n")
    assert state.history[-1].promotion == "n"


def test_the_history_writes_algebraic_notation_data() -> None:
    state = play(game(), "g1f3 g8f6 b1c3 b8c6 c3e4 f6e4")
    capture = state.history[-1]
    assert (capture.piece, capture.capture) == ("n", "n")
    knights = at("4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1")
    after = mv(knights, "b1", "d2")
    assert after.history[-1].hint == "b"  # Nbd2: the f1 knight could go there too
    castled = mv(at("4k3/8/8/8/8/8/8/4K2R w K - 0 1"), "e1", "g1")
    assert castled.history[-1].castle == "O-O"


def test_a_fork_is_recorded_on_the_move() -> None:
    state = at("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1")
    after = mv(state, "b5", "c7")
    assert after.history[-1].fork == (square("a8"), square("e8"))
    assert after.history[-1].check


# ------------------------------------------------------------------------------------- clock
def test_the_clock_subtracts_the_server_s_time_and_adds_the_increment() -> None:
    state = mv(game(clock_ms=60_000, increment_ms=2_000), "e2", "e4", elapsed=5_000)
    assert state.clocks == (57_000, 60_000)


def test_a_move_after_the_flag_fell_loses_on_time() -> None:
    state = mv(game(clock_ms=60_000, increment_ms=0), "e2", "e4", elapsed=60_001)
    assert state.result is not None and state.result.reason == "time"
    assert state.result.winners == (1,) and state.clocks[0] == 0


def test_a_flag_needs_the_time_to_have_run_out() -> None:
    state = game(clock_ms=60_000, increment_ms=0)
    with pytest.raises(EngineError):
        R.apply(state, Action("flag", 0, elapsed_ms=59_000))
    over = R.apply(state, Action("flag", 0, elapsed_ms=60_000)).state
    assert over.result is not None and over.result.winners == (1,)
    untimed = game(clock_ms=0, increment_ms=0)
    with pytest.raises(EngineError):
        R.apply(untimed, Action("flag", 0, elapsed_ms=10**9))


def test_a_flag_against_a_side_that_cannot_mate_is_a_draw() -> None:
    lone = at("k7/8/8/8/8/8/P7/5N1K w - - 0 1", clock_ms=60_000, increment_ms=0)
    over = R.apply(lone, Action("flag", 0, elapsed_ms=60_000)).state  # black has a bare king
    assert over.result is not None and over.result.reason == "time_vs_material"
    assert over.result.winners == (0, 1)


# ----------------------------------------------------------------------------------- endings
def test_fools_mate_ends_the_match() -> None:
    state = play(game(), "f2f3 e7e5 g2g4 d8h4")
    assert state.result == Result((1,), "checkmate")
    assert state.history[-1].mate and state.phase is Phase.OVER
    outcome = R.outcome(state)
    assert outcome is not None and outcome.winners == (1,) and outcome.scores == {0: 0, 1: 1}
    assert outcome.data["reason"] == "checkmate"


def test_stalemate_material_and_fifty_moves_are_draws() -> None:
    stale = mv(at("k7/8/1Q6/8/8/8/8/7K w - - 0 1"), "b6", "c7")
    assert stale.result is not None and stale.result.reason == "stalemate"
    bare = mv(at("k7/8/8/8/8/8/1q6/K7 w - - 0 1"), "a1", "b2")
    assert bare.result is not None and bare.result.reason == "material"
    slow = at("k7/8/8/8/8/8/8/R6K w - - 99 80")
    fifty = mv(slow, "a1", "a2")
    assert fifty.result is not None and fifty.result.reason == "fifty"


def test_threefold_repetition_counts_positions() -> None:
    state = play(game(), "g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1")
    assert state.result is None
    state = play(state, "f6g8")
    assert state.result is not None and state.result.reason == "repetition"


def test_resign_and_forfeit_end_the_match_for_the_other_seat() -> None:
    resigned = R.apply(game(), Action("resign", 1)).state
    assert resigned.result is not None and resigned.result.winners == (0,)
    gone = R.apply(game(), Action("forfeit", 0)).state
    assert (
        gone.result is not None and gone.result.reason == "forfeit" and gone.result.winners == (1,)
    )


# ---------------------------------------------------------------------------- draw offers
def test_a_draw_offer_lasts_until_the_other_seat_moves() -> None:
    state = R.apply(game(draw_offers=True), Action("offer_draw", 0)).state
    assert "accept_draw" in R.legal_actions(state, 1) and state.draw_offer == 0
    state = mv(state, "e2", "e4")
    assert state.draw_offer == 0  # my own move keeps it
    declined = mv(state, "e7", "e5")
    assert declined.draw_offer is None
    accepted = R.apply(state, Action("accept_draw", 1)).state
    assert accepted.result is not None and accepted.result.reason == "agreement"
    assert accepted.result.winners == (0, 1)


def test_draw_offers_are_only_between_humans() -> None:
    with pytest.raises(EngineError):
        R.apply(game(), Action("offer_draw", 0))
    assert "offer_draw" not in R.legal_actions(game(), 0)


# -------------------------------------------------------------------------------- takeback
def test_a_takeback_undoes_my_move_and_the_reply_once_and_keeps_the_time() -> None:
    state = game(takeback_seats=(0,), clock_ms=60_000, increment_ms=0)
    state = mv(state, "e2", "e4", elapsed=1_000)
    assert "takeback" not in R.legal_actions(state, 0)  # the reply has not come yet
    state = mv(state, "e7", "e5", elapsed=2_000)
    assert "takeback" in R.legal_actions(state, 0)
    back = R.apply(state, Action("takeback", 0)).state
    assert back.pos == game().pos and back.history == ()
    assert back.clocks == (59_000, 58_000)  # the time spent stays spent
    again = play(back, "d2d4 d7d5")
    assert "takeback" not in R.legal_actions(again, 0)  # one per match
    with pytest.raises(EngineError):
        R.apply(again, Action("takeback", 0))


def test_only_a_takeback_seat_may_take_back() -> None:
    state = play(game(takeback_seats=(0,)), "e2e4 e7e5 g1f3")
    with pytest.raises(EngineError):
        R.apply(state, Action("takeback", 1))


# -------------------------------------------------------------------------- the boundary
def test_one_event_turn_is_one_full_move() -> None:
    state = play(game(), "e2e4")
    assert state.scheduler.turn == 0
    state = play(state, "e7e5")
    assert state.scheduler.turn == 1
    state = play(state, "g1f3 b8c6")
    assert state.scheduler.turn == 2


def test_chaos_cards_are_played_on_my_turn_and_the_draft_is_awarded() -> None:
    card = ChaosCardDef(
        id="chess.test",
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.SYMMETRIC,
    )
    rules = ChessRules(Catalog([card]))
    config = ChessConfig(white=0, events_mode=EventsMode.DRAFT, initial_hands=(("chess.test",), ()))
    state = rules.setup(config, SEED)
    assert rules.playable_indices(state, 0) == (0,) and rules.playable_indices(state, 1) == ()
    with pytest.raises(EngineError):
        rules.apply(state, Action("play_card", 1, index=0))
    state = rules.apply(state, Action("play_card", 0, index=0)).state
    assert state.hands[0] == () and [e.card_id for e in state.scheduler.pending] == ["chess.test"]
    state = replace(state, draft=replace(state.draft, turn=1))
    state = rules.apply(state, Action("move", 0, square("e2"), square("e4"))).state
    state = rules.apply(state, Action("move", 1, square("e7"), square("e5"))).state
    assert state.draft.stake == "chess.test"
    assert [e.card_id for e in state.scheduler.active] == ["chess.test"]
    over = rules.apply(state, Action("resign", 1)).state
    assert over.hands[0] == ("chess.test",) and over.draft_awards == ((0, "chess.test"),)


def test_a_seat_out_of_time_or_gone_while_it_discards_drops_its_oldest_card() -> None:
    """A won draft that overfills a hand waits for a discard. A flag or an abandonment then
    drops the oldest card, as a timeout does in 21 and poker, so the match always ends."""
    cards = [
        ChaosCardDef(
            id=f"chess.{name}",
            game="chess",
            rarity=Rarity.COMMON,
            trigger=Trigger("random"),
            duration=1,
            when_played=WhenPlayed.SYMMETRIC,
        )
        for name in "abcd"
    ]
    rules = ChessRules(Catalog(cards))
    full = ("chess.a", "chess.b", "chess.c")
    config = ChessConfig(white=0, events_mode=EventsMode.DRAFT, initial_hands=(full, ()))
    state = rules.setup(config, SEED)
    state = replace(state, draft=replace(state.draft, stake="chess.d"))
    waiting = rules.apply(state, Action("resign", 1)).state
    assert waiting.phase is Phase.DISCARDING and waiting.pending_discard == (True, False)
    for kind in ("flag", "forfeit"):
        over = rules.apply(waiting, Action(kind, 0)).state  # type: ignore[arg-type]
        assert over.phase is Phase.OVER and over.hands[0] == ("chess.b", "chess.c", "chess.d")
        with pytest.raises(EngineError):
            rules.apply(waiting, Action(kind, 1))  # type: ignore[arg-type]


# ------------------------------------------------------------------------------------ views
def test_views_show_my_moves_only_and_never_a_chaos_hand() -> None:
    state = game(initial_hands=((), ()))
    mine = R.view(state, 0)
    assert mine["board"][:8] == "rnbqkbnr" and mine["board"][-8:] == "RNBQKBNR"
    assert len(mine["you"]["moves"]) == 20 and mine["you"]["color"] == "white"
    assert R.view(state, 1)["you"]["moves"] == []
    assert all(seat["chaos_hand"] is None for seat in mine["seats"])
    assert R.view(state, None)["you"] is None


def test_views_name_the_opening_and_count_material_and_captures() -> None:
    state = play(game(), "e2e4 e7e5 g1f3 b8c6 f1c4")
    view = R.view(state, 0)
    assert view["opening"] == {"eco": "C50", "name": "Italian Game", "family": "Italian Game"}
    assert view["in_book"] and view["last_move"] == ["f1", "c4"]
    taken = play(game(), "e2e4 d7d5 e4d5")
    assert R.view(taken, 0)["captured"] == [["p"], []]
    assert R.view(taken, 0)["material"] == [39, 38]
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd backend && uv run pytest -q tests/property/test_chess_properties.py tests/unit/engine/test_chess_rules.py
```

Expected: 2 errors. They fail because the new code is not there yet: `ModuleNotFoundError: No module named 'app.engine.chess.rules'`.

- `ERROR tests/property/test_chess_properties.py`
- `ERROR tests/unit/engine/test_chess_rules.py`

- [ ] **Step 3: The engine.**

Create `backend/app/engine/chess/book.py` (the whole file):

```python
"""Building the opening book (spec F3 §5.5): scripts/gen_openings.py runs it once and stores the
result in openings_data.py, which openings.py reads; no server builds the book at run time."""

from __future__ import annotations

from collections.abc import Iterable

from app.engine.chess.board import Position, start, to_fen
from app.engine.chess.movegen import make, move_from_uci

Book = tuple[dict[str, tuple[str, str]], dict[str, tuple[str, ...]]]


def book_key(pos: Position) -> str:
    """The FEN without its move counters: the pieces, who moves, castling and en passant."""
    return " ".join(to_fen(pos).split()[:4])


def build(lines: Iterable[tuple[str, str, str]]) -> Book:
    """Replays each (ECO, name, UCI moves) line with the engine's move generator: the name of the
    position each line ends at, and the moves the lines continue with from each one they pass."""
    named: dict[str, tuple[str, str]] = {}
    nexts: dict[str, list[str]] = {}
    for eco, name, moves in lines:
        pos = start()
        for text in moves.split():
            options = nexts.setdefault(book_key(pos), [])
            if text not in options:
                options.append(text)
            pos = make(pos, move_from_uci(pos, text))
        named.setdefault(book_key(pos), (eco, name))
    return named, {key: tuple(options) for key, options in nexts.items()}
```

Apply to `backend/app/engine/chess/movegen.py`:

```diff
diff --git a/backend/app/engine/chess/movegen.py b/backend/app/engine/chess/movegen.py
index f70b4c7..85fe9be 100644
--- a/backend/app/engine/chess/movegen.py
+++ b/backend/app/engine/chess/movegen.py
@@ -23,6 +23,7 @@ from app.engine.chess.board import (
     WQ,
     Position,
     atoms_of,
+    square,
     square_name,
     with_kind,
 )
@@ -120,6 +121,27 @@ def attacked(board: tuple[int, ...], sq: int, by: int) -> bool:
     return False
 
 
+def attacks_from(board: tuple[int, ...], sq: int) -> list[int]:
+    """The squares the piece on ``sq`` attacks (for forks and threats), whatever stands there."""
+    p = board[sq]
+    atoms = atoms_of(p)
+    out: list[int] = []
+    if atoms & KNIGHT:
+        out += KNIGHT_TARGETS[sq]
+    if atoms & KING:
+        out += KING_TARGETS[sq]
+    if atoms & PAWN:
+        out += PAWN_ATTACKS[(p >> 1) & 1][sq]
+    for flag, rays in ((BISHOP, DIAGONAL_RAYS[sq]), (ROOK, ORTHOGONAL_RAYS[sq])):
+        if atoms & flag:
+            for ray in rays:
+                for t in ray:
+                    out.append(t)
+                    if board[t]:
+                        break
+    return out
+
+
 def in_check(pos: Position) -> bool:
     king = pos.kings[pos.turn]
     return king >= 0 and attacked(pos.board, king, 1 - pos.turn)
@@ -315,6 +337,28 @@ def perft(pos: Position, depth: int) -> int:
     return total
 
 
+def move_from_uci(pos: Position, text: str) -> Move:
+    """A move written in UCI ("e2e4", "e7e8q"), built without generating moves: for trusted
+    sources (the opening book). Untrusted ones are matched against ``legal_moves``."""
+    frm, to, promotion = square(text[:2]), square(text[2:4]), text[4:]
+    p, target = pos.board[frm], pos.board[to]
+    dr, df = abs(to // 8 - frm // 8), abs(to % 8 - frm % 8)
+    jump = (dr, df) in ((1, 2), (2, 1))
+    flags = CAPTURE if target else 0
+    kind_bits = p & 0x1C
+    if kind_bits == _KING_KIND and df == 2:
+        return Move(frm, to, to, "", CASTLE)
+    if kind_bits == _PAWN_KIND:
+        if dr == 2:
+            flags |= DOUBLE
+        elif df and not target:
+            flags |= CAPTURE | EN_PASSANT
+    lands = slide(pos, frm, to, jump)
+    if lands != to:
+        flags |= SLIDE
+    return Move(frm, to, lands, promotion, flags | (JUMP if jump else 0))
+
+
 def uci(move: Move) -> str:
     """The move as python-chess and Stockfish write it (the played square, not the slide)."""
     return square_name(move.frm) + square_name(move.to) + move.promotion
```

Create `backend/app/engine/chess/openings.py` (the whole file):

```python
"""Opening names and the opening book (spec F3 §5.5), from the Lichess list (CC0).

A position is "in the book" when a named line passes through it; the book knows its name (if a
line ends there) and the moves the lines continue with. Only clean positions qualify: no terrain
and only standard pieces. The book is generated (openings_data.py), never built at run time.
"""

from __future__ import annotations

from app.engine.chess.board import Position, extra_of, kind_of
from app.engine.chess.book import book_key
from app.engine.chess.openings_data import NAMED, NEXT


def _clean(pos: Position) -> bool:
    if pos.ice or pos.lava:
        return False
    return all(not p or (kind_of(p) in "pnbrqk" and not extra_of(p)) for p in pos.board)


def opening_at(pos: Position) -> tuple[str, str] | None:
    """(ECO, name) when a named line ends at this position."""
    return NAMED.get(book_key(pos)) if _clean(pos) else None


def book_moves(pos: Position) -> tuple[str, ...]:
    """The UCI moves the named lines continue with from here (empty out of the book)."""
    return NEXT.get(book_key(pos), ()) if _clean(pos) else ()


def in_book(pos: Position) -> bool:
    if not _clean(pos):
        return False
    key = book_key(pos)
    return key in NAMED or key in NEXT


def family(name: str) -> str:
    """'Sicilian Defense: Najdorf Variation' -> 'Sicilian Defense' (the part the UI translates)."""
    return name.split(":")[0].split(",")[0].strip()
```

Create `backend/app/engine/chess/rules.py` (the whole file):

```python
"""Chess rules as pure functions over ``ChessState`` (spec F3 §3, §5).

Two seats; the seat that plays white is drawn from the seed in the first match and alternates in
rematches (the service passes it). The server measures each move's time and writes it into the
action; the engine only subtracts it and adds the increment. One event turn is one full move: the
boundary runs after black's move.
"""

from __future__ import annotations

from collections.abc import Hashable, Mapping, Sequence
from dataclasses import replace
from typing import Any, ClassVar

from app.engine.catalog import CATALOG
from app.engine.chess.board import (
    BLACK,
    KINDS,
    VALUES,
    WHITE,
    Position,
    color_of,
    kind_of,
    shape_of,
    square,
    square_name,
    start,
)
from app.engine.chess.endings import can_mate, insufficient
from app.engine.chess.movegen import (
    CAPTURE,
    CASTLE,
    EN_PASSANT,
    Move,
    attacks_from,
    in_check,
    legal_moves,
    make,
)
from app.engine.chess.openings import family, in_book, opening_at
from app.engine.chess.state import (
    CHESS_CLOCK_GRACE,
    CHESS_CLOCK_STEPS,
    DRAFT_MOVES,
    Action,
    ChessConfig,
    ChessState,
    Phase,
    Ply,
    Result,
)
from app.engine.core.context import RuleContext
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError, Fact, Outcome, SeatId, Transition, View
from app.engine.events.catalog import ActiveEvent, Catalog
from app.engine.events.draft import DraftState, reveal
from app.engine.events.hand import HAND_LIMIT, award, discard_old
from app.engine.events.modes import EventsMode
from app.engine.events.play import play_from_hand, playable_indices
from app.engine.events.scheduler import SchedulerState, boundary

GAME = "chess"
FIFTY_MOVES = 100  # plies without a capture or a pawn move
_CLIENT_KINDS = frozenset(
    {"move", "play_card", "discard_card", "resign", "offer_draw", "accept_draw", "takeback"}
)
COLOR_NAMES = ("white", "black")


def position_key(pos: Position, scheduler: SchedulerState) -> tuple[object, ...]:
    """What makes two positions "the same" for repetition: the pieces (with their kind and
    grafts, not their ids), the side to move, castling, en passant, terrain and active events."""
    return (
        tuple(shape_of(p) for p in pos.board),
        pos.turn,
        pos.castling,
        pos.ep,
        tuple(sorted(pos.ice)),
        tuple(sorted(pos.lava)),
        tuple((e.card_id, e.remaining) for e in scheduler.active),
    )


def board_text(board: Sequence[int]) -> str:
    """64 characters, a8 first: '.' for an empty square, a kind letter (upper case for white)."""
    out = []
    for p in board:
        if not p:
            out.append(".")
        else:
            kind = kind_of(p)
            out.append(kind.upper() if color_of(p) == WHITE else kind)
    return "".join(out)


def fork_targets(board: tuple[int, ...], sq: int) -> tuple[int, ...]:
    """The squares the piece on ``sq`` forks: two or more enemy pieces worth more than it, or
    the king and one more piece (spec F3 §6.5). Empty when it is no fork."""
    me = board[sq]
    value = VALUES[kind_of(me)]
    targets = sorted(
        {t for t in attacks_from(board, sq) if board[t] and color_of(board[t]) != color_of(me)}
    )
    king = any(kind_of(board[t]) == "k" for t in targets)
    greater = [t for t in targets if kind_of(board[t]) != "k" and VALUES[kind_of(board[t])] > value]
    if len(greater) >= 2 or (king and len(targets) >= 2):
        return tuple(targets)
    return ()


def disambiguation(pos: Position, move: Move, legal: Sequence[Move]) -> str:
    """The file, rank or both that tell this piece apart from another of the same kind that
    could also play to the same square (standard algebraic notation)."""
    me = pos.board[move.frm]
    if kind_of(me) in "pk":
        return ""
    rivals = [
        m.frm
        for m in legal
        if m.to == move.to and m.frm != move.frm and shape_of(pos.board[m.frm]) == shape_of(me)
    ]
    if not rivals:
        return ""
    name = square_name(move.frm)
    if all(r % 8 != move.frm % 8 for r in rivals):
        return name[0]
    if all(r // 8 != move.frm // 8 for r in rivals):
        return name[1]
    return name


class ChessRules:
    game_id: ClassVar[str] = GAME

    def __init__(self, catalog: Catalog = CATALOG) -> None:
        self.catalog = catalog

    # ------------------------------------------------------------------ setup
    def setup(self, config: ChessConfig, seed: bytes) -> ChessState:
        deck = Rng.from_seed(seed, "deck")
        events = Rng.from_seed(seed, "events")
        draft = Rng.from_seed(seed, "draft")
        secret = Rng.from_seed(seed, "secret")
        white = config.white if config.white is not None else deck.randbelow(2)
        hands = config.initial_hands or ((), ())
        for hand in hands:
            if len(hand) > HAND_LIMIT:
                raise ValueError("a chaos hand holds at most 3 cards")
            for card_id in hand:
                if self.catalog.get(card_id).game != GAME:
                    raise ValueError(f"{card_id} is not a chess card")
        draft_state = DraftState()
        if config.events_mode is EventsMode.DRAFT:
            low, high = DRAFT_MOVES
            draft_state = DraftState(turn=low + draft.randbelow(high - low + 1))
        scheduler = SchedulerState(
            pool=self._pool(config), clock_steps=CHESS_CLOCK_STEPS, grace=CHESS_CLOCK_GRACE
        )
        pos = start()
        return ChessState(
            config=config,
            phase=Phase.PLAYING,
            pos=pos,
            colors=(WHITE, BLACK) if white == 0 else (BLACK, WHITE),
            clocks=(config.clock_ms, config.clock_ms),
            history=(),
            seen=(position_key(pos, scheduler),),
            scheduler=scheduler,
            draft=draft_state,
            hands=(tuple(hands[0]), tuple(hands[1])),
            pending_discard=(False, False),
            events_rng=events.snapshot(),
            draft_rng=draft.snapshot(),
            secret_rng=secret.snapshot(),
        )

    def _pool(self, config: ChessConfig) -> tuple[str, ...]:
        if config.events_mode is EventsMode.OFF:
            return ()
        if config.events_mode is EventsMode.CHOSEN:
            pool: list[str] = []
            for card_id in config.chosen_events:
                if self.catalog.get(card_id).game != GAME:
                    raise ValueError(f"{card_id} is not a chess card")
                if card_id not in pool:
                    pool.append(card_id)
            return tuple(pool)
        return tuple(card.id for card in self.catalog.for_game(GAME))

    # ------------------------------------------------------------- questions
    def ctx(self, state: ChessState) -> RuleContext:
        return RuleContext(state.scheduler.active, self.catalog)

    def seat_to_move(self, state: ChessState) -> SeatId:
        return state.colors.index(state.pos.turn)

    def legal_moves(self, state: ChessState, seat: SeatId) -> list[Move]:
        if state.phase is not Phase.PLAYING or self.seat_to_move(state) != seat:
            return []
        return legal_moves(state.pos)

    def can_take_back(self, state: ChessState, seat: SeatId) -> bool:
        return (
            state.phase is Phase.PLAYING
            and seat in state.config.takeback_seats
            and seat not in state.takebacks_used
            and state.undo is not None
            and self.seat_to_move(state) == seat
        )

    def playable_indices(self, state: ChessState, seat: SeatId) -> tuple[int, ...]:
        """Chess timing for chaos cards: on my turn, before I move (spec F3 §4.1)."""
        if (
            state.phase is not Phase.PLAYING
            or state.config.events_mode is EventsMode.OFF
            or self.seat_to_move(state) != seat
        ):
            return ()
        return playable_indices(
            state.hands[seat],
            game=GAME,
            owner=seat,
            scheduler=state.scheduler,
            catalog=self.catalog,
            game_state=state,
        )

    # ---------------------------------------------------------------- actions
    def parse_action(self, seat: SeatId, data: Mapping[str, Any]) -> Action:
        kind = data.get("kind")
        if not isinstance(kind, str) or kind not in _CLIENT_KINDS:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        index = data.get("index", 0)
        if isinstance(index, bool) or not isinstance(index, int):
            raise EngineError("ILLEGAL_ACTION", "index must be an integer")
        frm = to = -1
        promotion = ""
        if kind == "move":
            try:
                frm, to = square(str(data.get("from"))), square(str(data.get("to")))
            except ValueError as exc:
                raise EngineError("ILLEGAL_ACTION", "from and to must be squares") from exc
            promotion = data.get("promotion") or ""
            if not isinstance(promotion, str) or (promotion and promotion not in KINDS[1:5] + "ca"):
                raise EngineError("ILLEGAL_ACTION", "unknown promotion")
        return Action(kind=kind, seat=seat, frm=frm, to=to, promotion=promotion, index=index)  # type: ignore[arg-type]

    def legal_actions(self, state: ChessState, seat: SeatId) -> tuple[str, ...]:
        if seat not in (0, 1):
            return ()
        if state.phase is Phase.DISCARDING:
            return ("discard_card",) if state.pending_discard[seat] else ()
        if state.phase is not Phase.PLAYING:
            return ()
        kinds: list[str] = []
        mine = self.seat_to_move(state) == seat
        if mine and self.legal_moves(state, seat):
            kinds.append("move")
        if self.playable_indices(state, seat):
            kinds.append("play_card")
        if self.can_take_back(state, seat):
            kinds.append("takeback")
        if state.config.draw_offers:
            if mine and state.draw_offer is None:
                kinds.append("offer_draw")
            if state.draw_offer == 1 - seat:
                kinds.append("accept_draw")
        kinds.append("resign")
        return tuple(kinds)

    def decision_key(self, state: ChessState, seat: SeatId) -> Hashable:
        return (
            state.phase,
            len(state.history),
            state.draw_offer,
            state.hands[seat],
            state.pending_discard[seat],
            state.takebacks_used,
        )

    def pending_seats(self, state: ChessState) -> tuple[SeatId, ...]:
        if state.phase is Phase.PLAYING:
            return (self.seat_to_move(state),)
        if state.phase is Phase.DISCARDING:
            return tuple(seat for seat in (0, 1) if state.pending_discard[seat])
        return ()

    def apply(self, state: ChessState, action: Action) -> Transition[ChessState]:
        if state.phase is Phase.OVER:
            raise EngineError("ILLEGAL_ACTION", "the match is over")
        if action.seat not in (0, 1):
            raise EngineError("ILLEGAL_ACTION", "no such seat")
        if state.phase is Phase.DISCARDING and action.kind in ("flag", "forfeit"):
            # Out of time or gone while a won draft waits for the discard: the oldest card
            # goes, as a timeout does in 21 and poker, so the match always ends.
            action = replace(action, kind="discard_card", index=0)
        handler = {
            "move": self._move,
            "play_card": self._play_card,
            "discard_card": self._discard,
            "resign": self._resign,
            "offer_draw": self._offer_draw,
            "accept_draw": self._accept_draw,
            "takeback": self._takeback,
            "flag": self._flag,
            "forfeit": self._forfeit,
        }.get(action.kind)
        if handler is None:
            raise EngineError("ILLEGAL_ACTION", "unknown action")
        if state.phase is Phase.DISCARDING and action.kind != "discard_card":
            raise EngineError("NOT_YOUR_TURN", "only discards are pending")
        new_state, facts = handler(state, action)
        public = tuple(f.name for f in facts if f.public)  # triggers only ever see public facts
        return Transition(
            replace(new_state, turn_facts=(*new_state.turn_facts, *public)), tuple(facts)
        )

    def _my_turn(self, state: ChessState, seat: SeatId) -> None:
        if state.phase is not Phase.PLAYING or self.seat_to_move(state) != seat:
            raise EngineError("NOT_YOUR_TURN", "it is not your turn")

    # ------------------------------------------------------------------ moves
    def _move(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        self._my_turn(state, action.seat)
        legal = legal_moves(state.pos)
        options = [m for m in legal if m.frm == action.frm and m.to == action.to]
        if not options:
            raise EngineError("ILLEGAL_ACTION", "that move is not legal")
        if any(m.promotion for m in options):
            options = [m for m in options if m.promotion == action.promotion]
            if not options:
                raise EngineError("ILLEGAL_ACTION", "choose a legal promotion")
        move = options[0]
        seat, cfg = action.seat, state.config
        clocks = state.clocks
        if cfg.clock_ms:
            if action.elapsed_ms < 0:
                raise EngineError("ILLEGAL_ACTION", "elapsed time cannot be negative")
            left = state.clocks[seat] - action.elapsed_ms
            if left < 0:  # the move came after the flag fell: it does not count
                return self._time_out(state, seat)
            clocks = self._set_clock(state, seat, left + cfg.increment_ms)
        before = state
        pos = state.pos
        mover = pos.board[move.frm]
        captured = pos.board[move.to]
        if move.flags & EN_PASSANT:
            captured = pos.board[move.to + (8 if pos.turn == WHITE else -8)]
        nxt = make(pos, move)
        replies = legal_moves(nxt)
        check = in_check(nxt)
        castle = ""
        if move.flags & CASTLE:
            castle = "O-O" if move.to % 8 == 6 else "O-O-O"
        ply = Ply(
            color=pos.turn,
            piece=kind_of(mover),
            frm=move.frm,
            to=move.to,
            lands=move.lands,
            board=nxt.board,
            capture=kind_of(captured) if move.flags & CAPTURE and captured else "",
            promotion=move.promotion,
            castle=castle,
            hint=disambiguation(pos, move, legal),
            check=check,
            mate=check and not replies,
            fork=fork_targets(nxt.board, move.lands),
        )
        facts: list[Fact] = [
            Fact(
                "piece_moved",
                {
                    "seat": seat,
                    "piece": ply.piece,
                    "from": square_name(move.frm),
                    "to": square_name(move.lands),
                },
            )
        ]
        if ply.capture:
            facts.append(Fact("piece_captured", {"seat": seat, "piece": ply.capture}))
        if check:
            facts.append(Fact("check", {"seat": seat}))
        undo = replace(before, undo=None) if seat in cfg.takeback_seats else state.undo
        named = opening_at(nxt)
        state = replace(
            state,
            pos=nxt,
            clocks=clocks,
            history=(*state.history, ply),
            seen=(*state.seen, position_key(nxt, state.scheduler)),
            draw_offer=state.draw_offer if state.draw_offer == seat else None,
            undo=undo,
            opening=named if named is not None else state.opening,
        )
        result = self._status(state, seat, replies)
        if result is not None:
            state, more = self._end_match(state, result)
            return state, facts + more
        if pos.turn == BLACK:  # a full move ends: the event-turn boundary
            state, more = self._boundary(state)
            facts += more
        return state, facts

    def _set_clock(self, state: ChessState, seat: SeatId, value: int) -> tuple[int, int]:
        return (value, state.clocks[1]) if seat == 0 else (state.clocks[0], value)

    def _status(self, state: ChessState, mover: SeatId, replies: Sequence[Move]) -> Result | None:
        pos = state.pos
        if not replies:
            return Result((mover,), "checkmate") if in_check(pos) else Result((0, 1), "stalemate")
        if insufficient(pos.board):
            return Result((0, 1), "material")
        if pos.halfmove >= FIFTY_MOVES:
            return Result((0, 1), "fifty")
        if state.seen.count(state.seen[-1]) >= 3:
            return Result((0, 1), "repetition")
        return None

    # ------------------------------------------------------------- boundary
    def _boundary(self, state: ChessState) -> tuple[ChessState, list[Fact]]:
        live, secret = Rng.from_state(state.events_rng), Rng.from_state(state.secret_rng)
        result = boundary(
            state.scheduler, [Fact(name) for name in state.turn_facts], self.catalog, live, secret
        )
        state = replace(state, scheduler=result.state, secret_rng=secret.snapshot(), turn_facts=())
        for event in result.expired:
            card = self.catalog.get(event.card_id)
            if card.on_expire is not None:
                state = card.on_expire(state, event)
        for event in result.activated:
            card = self.catalog.get(event.card_id)
            if card.on_activate is not None:
                state = card.on_activate(state, event)
        facts = list(result.facts)
        cards = [c.id for c in self.catalog.for_game(GAME)]
        if (
            state.draft.turn
            and state.draft.stake is None
            and result.state.turn == state.draft.turn
            and cards
        ):
            draft_rng = Rng.from_state(state.draft_rng)
            stake = reveal(draft_rng, cards)
            state = replace(
                state, draft=replace(state.draft, stake=stake), draft_rng=draft_rng.snapshot()
            )
            facts.append(Fact("draft_revealed", {"card_id": stake}))
        return replace(state, events_rng=live.snapshot()), facts

    # ------------------------------------------------------------- the end
    def _end_match(self, state: ChessState, result: Result) -> tuple[ChessState, list[Fact]]:
        facts = [Fact("match_over", {"winners": list(result.winners), "reason": result.reason})]
        awards: list[tuple[SeatId, str]] = []
        hands = list(state.hands)
        pending = [False, False]
        stake = state.draft.stake
        if stake is not None:
            for seat in result.winners:
                hands[seat], pending[seat] = award(hands[seat], stake)
                awards.append((seat, stake))
                facts.append(Fact("draft_awarded", {"seat": seat, "card_id": stake}))
        state = replace(
            state,
            result=result,
            hands=(hands[0], hands[1]),
            pending_discard=(pending[0], pending[1]),
            draft_awards=tuple(awards),
            draw_offer=None,
            undo=None,
            phase=Phase.DISCARDING if any(pending) else Phase.OVER,
        )
        return state, facts

    def _time_out(self, state: ChessState, seat: SeatId) -> tuple[ChessState, list[Fact]]:
        other = 1 - seat
        if can_mate(state.pos.board, state.colors[other]):
            result = Result((other,), "time")
        else:
            result = Result((0, 1), "time_vs_material")
        clocks = self._set_clock(state, seat, 0)
        return self._end_match(replace(state, clocks=clocks), result)

    def _resign(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        if state.phase is not Phase.PLAYING:
            raise EngineError("ILLEGAL_ACTION", "the match is not being played")
        return self._end_match(state, Result((1 - action.seat,), "resign"))

    def _forfeit(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        """A system action: the seat stayed away past the reconnection grace (spec F3 §3.4)."""
        if state.phase is not Phase.PLAYING:
            raise EngineError("ILLEGAL_ACTION", "the match is not being played")
        return self._end_match(state, Result((1 - action.seat,), "forfeit"))

    def _flag(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        """A system action at the instant the clock of the seat to move reaches zero. It carries
        the time measured since that turn began, so a flag sent early is refused."""
        self._my_turn(state, action.seat)
        if not state.config.clock_ms:
            raise EngineError("ILLEGAL_ACTION", "this match has no clock")
        if action.elapsed_ms < state.clocks[action.seat]:
            raise EngineError("ILLEGAL_ACTION", "the clock has not run out")
        return self._time_out(state, action.seat)

    def _offer_draw(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        self._my_turn(state, action.seat)
        if not state.config.draw_offers or state.draw_offer is not None:
            raise EngineError("ILLEGAL_ACTION", "no draw offer here")
        return replace(state, draw_offer=action.seat), [Fact("draw_offered", {"seat": action.seat})]

    def _accept_draw(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        if state.phase is not Phase.PLAYING or state.draw_offer != 1 - action.seat:
            raise EngineError("ILLEGAL_ACTION", "no draw offer to accept")
        return self._end_match(state, Result((0, 1), "agreement"))

    def _takeback(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        """Undo my last move and the reply (spec F3 §3.2). Everything comes back, the chaos draws
        included, except the time I already spent."""
        if not self.can_take_back(state, action.seat):
            raise EngineError("ILLEGAL_ACTION", "no takeback now")
        assert state.undo is not None
        restored = replace(
            state.undo,
            clocks=state.clocks,
            takebacks_used=(*state.takebacks_used, action.seat),
            undo=None,
            draw_offer=None,
        )
        return restored, [Fact("takeback", {"seat": action.seat})]

    # ------------------------------------------------------------ chaos cards
    def _play_card(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        self._my_turn(state, action.seat)
        if state.config.events_mode is EventsMode.OFF:
            raise EngineError("CARD_NOT_PLAYABLE", "chaos cards are off in this room")
        live, secret = Rng.from_state(state.events_rng), Rng.from_state(state.secret_rng)
        scheduler, rest, facts = play_from_hand(
            state.hands[action.seat],
            action.index,
            game=GAME,
            owner=action.seat,
            scheduler=state.scheduler,
            catalog=self.catalog,
            game_state=state,
            rng=live,
            secret_rng=secret,
        )
        hands = (rest, state.hands[1]) if action.seat == 0 else (state.hands[0], rest)
        state = replace(
            state,
            hands=hands,
            scheduler=scheduler,
            events_rng=live.snapshot(),
            secret_rng=secret.snapshot(),
        )
        return state, list(facts)

    def _discard(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
        seat = action.seat
        if state.phase is not Phase.DISCARDING or not state.pending_discard[seat]:
            raise EngineError("NOT_YOUR_TURN", "no discard pending")
        hand = discard_old(state.hands[seat], action.index)
        hands = (hand, state.hands[1]) if seat == 0 else (state.hands[0], hand)
        pending = (
            (False, state.pending_discard[1]) if seat == 0 else (state.pending_discard[0], False)
        )
        state = replace(state, hands=hands, pending_discard=pending)
        if not any(pending):
            state = replace(state, phase=Phase.OVER)
        return state, [Fact("card_discarded", {"seat": seat, "index": action.index})]

    # --------------------------------------------------------------- outcome
    def outcome(self, state: ChessState) -> Outcome | None:
        """Winners get 1, the others 0 (on a draw both seats are winners). ``data["hands"]`` is
        SERVER-INTERNAL (the platform strips it)."""
        if state.phase is not Phase.OVER or state.result is None:
            return None
        winners = state.result.winners
        return Outcome(
            winners=winners,
            scores={seat: 1 if seat in winners else 0 for seat in (0, 1)},
            data={
                "reason": state.result.reason,
                "moves": len(state.history),
                "draft_awards": [[seat, card] for seat, card in state.draft_awards],
                "hands": {str(seat): list(state.hands[seat]) for seat in (0, 1)},
            },
        )

    # ------------------------------------------------------------------ views
    def view(self, state: ChessState, seat: SeatId | None) -> View:
        pos = state.pos
        last = state.history[-1] if state.history else None
        king = pos.kings[pos.turn]
        captured: list[list[str]] = [[], []]
        for ply in state.history:
            if ply.capture:
                captured[state.colors.index(ply.color)].append(ply.capture)
        material = [0, 0]
        for p in pos.board:
            if p:
                material[state.colors.index(color_of(p))] += VALUES[kind_of(p)]
        opening = state.opening
        view: View = {
            "game": GAME,
            "phase": state.phase.value,
            "colors": [COLOR_NAMES[c] for c in state.colors],
            "to_act": self.seat_to_move(state) if state.phase is Phase.PLAYING else None,
            "board": board_text(pos.board),
            "check": square_name(king) if in_check(pos) else None,
            "last_move": None if last is None else [square_name(last.frm), square_name(last.lands)],
            "history": [self._render_ply(ply) for ply in state.history],
            "clock": None
            if not state.config.clock_ms
            else {"ms": list(state.clocks), "increment_ms": state.config.increment_ms},
            "captured": captured,
            "material": material,
            "opening": None
            if opening is None
            else {"eco": opening[0], "name": opening[1], "family": family(opening[1])},
            "in_book": in_book(pos),
            "events": {
                "active": [self._render_event(e) for e in state.scheduler.active],
                "pending": [self._render_event(e) for e in state.scheduler.pending],
            },
            "draft": {"enabled": state.draft.turn > 0, "stake": state.draft.stake},
            "draw_offer": state.draw_offer,
            "result": None
            if state.result is None
            else {"winners": list(state.result.winners), "reason": state.result.reason},
            "seats": [
                {
                    "seat": s,
                    "color": COLOR_NAMES[state.colors[s]],
                    "chaos_hand_size": len(state.hands[s]),
                    "chaos_hand": None,
                    "pending_discard": state.pending_discard[s],
                }
                for s in (0, 1)
            ],
            "you": None,
        }
        if seat in (0, 1):
            view["you"] = self._render_you(state, seat)
        return view

    def _render_you(self, state: ChessState, seat: SeatId) -> dict[str, Any]:
        return {
            "seat": seat,
            "color": COLOR_NAMES[state.colors[seat]],
            "legal": list(self.legal_actions(state, seat)),
            "moves": [
                {
                    "from": square_name(m.frm),
                    "to": square_name(m.to),
                    "lands": square_name(m.lands),
                    "capture": bool(m.flags & CAPTURE),
                    "promotion": m.promotion or None,
                }
                for m in self.legal_moves(state, seat)
            ],
            "chaos_hand": list(state.hands[seat]),
            "playable_cards": list(self.playable_indices(state, seat)),
        }

    def _render_ply(self, ply: Ply) -> dict[str, Any]:
        return {
            "color": COLOR_NAMES[ply.color],
            "piece": ply.piece,
            "from": square_name(ply.frm),
            "to": square_name(ply.to),
            "lands": square_name(ply.lands),
            "capture": ply.capture or None,
            "promotion": ply.promotion or None,
            "castle": ply.castle or None,
            "hint": ply.hint,
            "check": ply.check,
            "mate": ply.mate,
            "fork": [square_name(sq) for sq in ply.fork],
            "board": board_text(ply.board),
        }

    def _render_event(self, event: ActiveEvent) -> dict[str, Any]:
        """Public event data only: the secret values never leave the server."""
        return {
            "id": event.card_id,
            "params": dict(event.params),
            "owner": event.owner,
            "remaining": event.remaining,
        }

    def apply_all(self, state: ChessState, actions: Sequence[Action]) -> ChessState:
        """Re-simulation helper: apply a sequence of actions."""
        for action in actions:
            state = self.apply(state, action).state
        return state
```

Create `backend/app/engine/chess/state.py` (the whole file):

```python
"""Immutable state, config and actions for the chess engine (spec F3 §3, §5)."""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Literal

from app.engine.chess.board import Position
from app.engine.core.rng import RngState
from app.engine.core.types import SeatId
from app.engine.events.draft import DraftState
from app.engine.events.modes import EventsMode
from app.engine.events.scheduler import SchedulerState

CHESS_CLOCK_STEPS = 20  # the chaos clock climbs 5% per quiet boundary (spec F3 §4.1)
CHESS_CLOCK_GRACE = 5  # and draws nothing at the first five boundaries
DRAFT_MOVES = (10, 20)  # the full move whose boundary puts the draft card at stake


class Phase(StrEnum):
    PLAYING = "playing"
    DISCARDING = "discarding"
    OVER = "over"


@dataclass(frozen=True, slots=True)
class ChessConfig:
    clock_ms: int = 600_000  # per side; 0 = no clock
    increment_ms: int = 5_000
    white: SeatId | None = None  # the seat that plays white; None = drawn from the seed
    events_mode: EventsMode = EventsMode.OFF
    chosen_events: tuple[str, ...] = ()
    initial_hands: tuple[tuple[str, ...], ...] = ()  # chaos cards per seat (room series)
    takeback_seats: tuple[SeatId, ...] = ()  # humans facing a bot: one takeback each
    draw_offers: bool = False  # only between two humans
    seats: int = 2

    def __post_init__(self) -> None:
        if self.seats != 2:
            raise ValueError("chess is played by two seats")
        if self.clock_ms < 0 or self.increment_ms < 0:
            raise ValueError("clock values must be non-negative")
        if self.white not in (None, 0, 1):
            raise ValueError("white must be seat 0 or 1")
        if self.initial_hands and len(self.initial_hands) != 2:
            raise ValueError("initial_hands must have one entry per seat")
        if any(seat not in (0, 1) for seat in self.takeback_seats):
            raise ValueError("takeback_seats must name seats 0 or 1")


@dataclass(frozen=True, slots=True)
class Ply:
    """One move of the public history (spec F3 §5.4)."""

    color: int
    piece: str  # kind of the moved piece, before any promotion
    frm: int
    to: int  # the square played
    lands: int  # where the piece ended (one further after an Ice slide)
    board: tuple[int, ...]  # the position right after the move
    capture: str = ""  # kind taken, "" for none
    promotion: str = ""
    castle: str = ""  # "O-O" or "O-O-O"
    hint: str = ""  # the file or rank that tells two pieces apart
    check: bool = False
    mate: bool = False
    fork: tuple[int, ...] = ()  # squares the moved piece forks


@dataclass(frozen=True, slots=True)
class Result:
    winners: tuple[SeatId, ...]  # both seats on a draw
    reason: str  # checkmate | resign | time | forfeit | stalemate | repetition | fifty | material
    # | agreement | time_vs_material


@dataclass(frozen=True, slots=True)
class ChessState:
    config: ChessConfig
    phase: Phase
    pos: Position
    colors: tuple[int, int]  # the colour of seat 0 and of seat 1
    clocks: tuple[int, int]  # ms left per seat
    history: tuple[Ply, ...]
    seen: tuple[tuple[object, ...], ...]  # the repetition key of every position so far
    scheduler: SchedulerState
    draft: DraftState
    hands: tuple[tuple[str, ...], tuple[str, ...]]  # chaos hands per seat
    pending_discard: tuple[bool, bool]
    events_rng: RngState
    draft_rng: RngState
    secret_rng: RngState
    turn_facts: tuple[str, ...] = ()  # public fact names since the last boundary
    draw_offer: SeatId | None = None
    undo: ChessState | None = None  # the state before the last move of a takeback seat
    takebacks_used: tuple[SeatId, ...] = ()
    opening: tuple[str, str] | None = None  # (ECO, name) of the last named position reached
    result: Result | None = None
    draft_awards: tuple[tuple[SeatId, str], ...] = ()


ActionKind = Literal[
    "move",
    "play_card",
    "discard_card",
    "resign",
    "offer_draw",
    "accept_draw",
    "takeback",
    "flag",
    "forfeit",
]


@dataclass(frozen=True, slots=True)
class Action:
    kind: ActionKind
    seat: SeatId
    frm: int = -1
    to: int = -1
    promotion: str = ""
    index: int = 0
    elapsed_ms: int = 0  # set by the server from its own clock, never by a client
```

- [ ] **Step 4: The build and CI.**

Create `backend/data/openings/README.md` (the whole file):

````markdown
# Opening names

`a.tsv` to `e.tsv` come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings),
commit `a6189a30dc273ccb21fc2536a9a2fefd5592a67a`,
a collection of facts in the public domain (CC0 1.0 Universal). Each row is an ECO code, a name and
the moves in PGN.

`scripts/gen_openings.py` turns them into `app/engine/chess/openings_data.py` (the engine reads no
files). Regenerate after updating the TSVs:

```bash
cd backend && uv run python scripts/gen_openings.py
```
````

Apply to `backend/pyproject.toml`:

```diff
diff --git a/backend/pyproject.toml b/backend/pyproject.toml
index 044806f..8fca11c 100644
--- a/backend/pyproject.toml
+++ b/backend/pyproject.toml
@@ -30,6 +30,8 @@ dev = [
 [tool.ruff]
 line-length = 100
 target-version = "py312"
+# Generated by scripts/gen_openings.py: data, not code.
+extend-exclude = ["app/engine/chess/openings_data.py"]
 
 [tool.ruff.lint]
 select = ["E", "F", "I", "B", "UP", "SIM", "RUF"]
```

Create `backend/scripts/gen_openings.py` (the whole file):

```python
"""Regenerate app/engine/chess/openings_data.py from data/openings/*.tsv (Lichess, CC0).

Needs python-chess, a development dependency used only here and as the perft oracle in tests:
it turns each line's PGN into UCI moves, which the engine replays with its own move generator
(book.build). The module stores the finished book, keyed by FEN without the move counters.

Run from backend/: uv run python scripts/gen_openings.py
"""

from __future__ import annotations

import csv
import sys
from pathlib import Path

import chess

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "openings"
OUT = ROOT / "app" / "engine" / "chess" / "openings_data.py"

HEADER = '''"""The opening book: the (ECO, name) of each position a named line ends at, and the
moves the lines continue with from each position they pass, keyed by FEN without move counters.

Generated by scripts/gen_openings.py from the Lichess openings list (CC0, data/openings).
Do not edit by hand."""

'''


def lines() -> list[tuple[str, str, str]]:
    out: list[tuple[str, str, str]] = []
    for path in sorted(DATA.glob("*.tsv")):
        with path.open(encoding="utf-8") as fh:
            for row in csv.DictReader(fh, delimiter="\t"):
                board = chess.Board()
                moves = []
                for token in row["pgn"].split():
                    if token.endswith("."):
                        continue
                    moves.append(board.push_san(token).uci())
                out.append((row["eco"], row["name"], " ".join(moves)))
    return out


def main() -> None:
    sys.path.insert(0, str(ROOT))
    from app.engine.chess.book import build

    named, nexts = build(lines())
    out = [HEADER, "NAMED: dict[str, tuple[str, str]] = {\n"]
    out += [f"    {key!r}: {value!r},\n" for key, value in sorted(named.items())]
    out += ["}\n\nNEXT: dict[str, tuple[str, ...]] = {\n"]
    out += [f"    {key!r}: {value!r},\n" for key, value in sorted(nexts.items())]
    out += ["}\n"]
    OUT.write_text("".join(out), encoding="utf-8")


if __name__ == "__main__":
    main()
```

- [ ] **Step 5: Generate the opening data.**

The five Lichess files, at the pinned commit (CC0; their provenance is in `backend/data/openings/README.md`, created above):

```bash
for f in a b c d e; do
  curl -sfL -o backend/data/openings/$f.tsv \
    https://raw.githubusercontent.com/lichess-org/chess-openings/a6189a30dc273ccb21fc2536a9a2fefd5592a67a/$f.tsv
done
```

Then the book module, which the reference reproduces byte for byte (9,527 lines, about 1 MB):

```bash
cd backend && uv run python scripts/gen_openings.py
```

- [ ] **Step 6: Run the same tests and watch them pass.**

Expected (backend): 26 passed.

- [ ] **Step 7: The gate.**

```bash
cd backend && uv run pytest -q && uv run pytest -q -m "rooms or slow" -n auto \
  && uv run mypy --strict app && uv run ruff check && uv run ruff format --check \
  && uv run lint-imports && uv run alembic check
```

- [ ] **Step 8: Commit and open the PR.**

`pr.md` holds the commit's body, the Review Focus items the task closes and the gate's results.

```bash
git add -A backend
git status --short  # nothing else, never .claude/settings.json
git commit -F - <<'EOF'
feat(chess): the chess engine: clocks with increment, every ending, takebacks, draw offers, a notated history, captures, material, opening names and views

A won draft that overfills a hand waits for a discard; a flag or an abandonment then drops the
oldest card, as a timeout does in 21 and poker, so the match always ends.
EOF
git push -u origin feat/f3-chess-engine
gh pr create --title "$(git log -1 --format=%s)" --body-file pr.md
```


---

### Task 5: The six chaos cards and the Fog

**Branch:** `feat/f3-chess-events` · **Owner:** engine-coder; the adversarial property (qa-tester); the catalog test of the rooms API (platform-coder); the main spec's note (lead) · **PR:** `feat(chess): Lava, Ice, Role swap, Fog, Mutation and Metamorphosis under one golden rule: the chaos never leaves the side not to move in check`

Spec F3 §4. The six chess cards join the catalog. Lava and Ice take four empty squares of ranks 3 to 6, drawn at the announcement. Role swap, Fog, Mutation (promotions to two of rook, bishop and knight, for 6 turns) and Metamorphosis complete the set. The incompatibilities are Lava × Ice and Role swap × Metamorphosis, and every card can be played from a hand. The golden rule holds (decision 5): a change the chaos makes to a piece happens at the start of its owner's opponent's turn and never gives check, and the side not to move is never in check (a hypothesis property). The Fog shows a seat only its own pieces and nothing that tells the hidden move (RF-1). It lifts at the end of the match, and a bot in it gets `memory`.

**Files:**
- Create: `backend/app/engine/chess/chaos.py`, `backend/app/engine/chess/events.py`
- Modify: `backend/app/engine/catalog.py`, `backend/app/engine/chess/rules.py`, `backend/app/engine/chess/state.py`, `backend/app/engine/events/catalog.py`, `backend/app/engine/events/play.py`, `backend/app/engine/events/scheduler.py`, `docs/superpowers/specs/2026-09-29-curinga-design.md`
- Test: `backend/tests/adversarial/test_chess_hidden_info.py`, `backend/tests/integration/test_rooms_api.py`, `backend/tests/property/test_chess_chaos_properties.py`, `backend/tests/unit/engine/test_chess_events.py`, `backend/tests/unit/engine/test_chess_rules.py`

**Interfaces:**
- Consumes: Task 4's rules and state; `boundary()`, `play_from_hand()`, the `ActiveEvent` lifecycle (`resolve`, `resolve_on`, `on_activate`, `on_expire`).
- Produces `app/engine/chess/events.py`: `LAVA ICE ROLE_SWAP FOG MUTATION METAMORPHOSIS`, `CHESS_CARDS`; `app/engine/chess/chaos.py`: `find`, `plies`, `turn_start`, `turns_until`, `mark_burning`, `burn`, `swap_choices`, `apply_swap`, `schedule_swap`, `offers_for`, `pick_offers`, `transform`, `revert`; the state's `burning`, `burned`, `temps`, `swaps`, `offers`, `offer_at`, `offer_rolls`, `fog`, `fog_since`, `fog_board`; the view's `terrain`, `marks`, `fog`, `you.offers`, `you.memory`; the action `metamorph {index}`.

- [ ] **Step 1: Write the failing tests.**

Create `backend/tests/adversarial/test_chess_hidden_info.py` (the whole file):

```python
"""Adversarial: the Fog (spec F3 §4.7, §11.3). A seat in the Fog learns nothing about the other
side's hidden move but what its own legal moves tell: two different hidden moves leave the same
view, apart from my moves and whether I am in check."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.catalog import CATALOG
from app.engine.chess.board import WHITE
from app.engine.chess.events import FOG
from app.engine.chess.movegen import CAPTURE, Move, uci
from app.engine.chess.openings import book_moves
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, ChessState
from app.engine.events.catalog import ActiveEvent

R = ChessRules()


def _play(state: ChessState, move: Move) -> ChessState:
    seat = R.seat_to_move(state)
    return R.apply(state, Action("move", seat, move.frm, move.to, move.promotion)).state


def _random_plies(state: ChessState, picks: list[int]) -> ChessState | None:
    """Random moves, by the book while the game is in it (so the Fog often comes in an opening
    with a name to give away); None when the game ends on the way (the book knows Fool's mate)."""
    for pick in picks:
        moves = sorted(R.legal_moves(state, R.seat_to_move(state)))
        if not moves or state.result is not None:
            return None
        known = [m for m in moves if uci(m) in book_moves(state.pos)]
        options = known or moves
        state = _play(state, options[pick % len(options)])
    return state if state.result is None else None


def _as_seen(view: dict[str, Any]) -> dict[str, Any]:
    """My view without what my legal moves may tell."""
    you = {k: v for k, v in view["you"].items() if k not in ("moves", "legal")}
    return {**{k: v for k, v in view.items() if k != "check"}, "you": you}


@settings(max_examples=60, deadline=None)
@given(
    seed=st.binary(min_size=16, max_size=16),
    opening=st.lists(st.integers(min_value=0, max_value=10_000), min_size=0, max_size=30),
    picks=st.tuples(st.integers(min_value=0, max_value=10_000), st.integers(min_value=1))
    | st.just((0, 1)),
)
def test_two_hidden_moves_look_the_same_from_the_fog(
    seed: bytes, opening: list[int], picks: tuple[int, int]
) -> None:
    state = R.setup(ChessConfig(white=0), seed)
    played = _random_plies(state, opening[: len(opening) // 2 * 2])  # white to move again
    if played is None:
        return
    fog = ActiveEvent(FOG, {}, None, CATALOG.get(FOG).duration)
    played = replace(played, scheduler=replace(played.scheduler, pending=(fog,)))
    fogged = _random_plies(played, [opening[-1] if opening else 0, 1])  # the Fog comes
    if fogged is None:
        return
    assert fogged.fog == (0, 1) and fogged.pos.turn == WHITE
    quiet = [m for m in sorted(R.legal_moves(fogged, 0)) if not m.flags & CAPTURE]
    if len(quiet) < 2:
        return
    first = quiet[picks[0] % len(quiet)]
    second = quiet[(picks[0] + picks[1] % (len(quiet) - 1) + 1) % len(quiet)]
    one, other = _play(fogged, first), _play(fogged, second)
    if one.result is not None or other.result is not None:
        return
    assert _as_seen(R.view(one, 1)) == _as_seen(R.view(other, 1))
```

Apply to `backend/tests/integration/test_rooms_api.py`:

```diff
diff --git a/backend/tests/integration/test_rooms_api.py b/backend/tests/integration/test_rooms_api.py
index f2a4d5a..b163082 100644
--- a/backend/tests/integration/test_rooms_api.py
+++ b/backend/tests/integration/test_rooms_api.py
@@ -31,7 +31,9 @@ async def test_events_catalog_filters_by_game(client: AsyncClient) -> None:
         "poker.double_blinds",
     }
     everything = (await client.get("/api/events")).json()
-    assert len(everything) == 8
+    games = [card["game"] for card in everything]
+    assert (games.count("blackjack"), games.count("poker"), games.count("chess")) == (4, 4, 6)
+    # Chess cards are in the catalog, but no room plays chess yet (the platform task opens it).
     assert (await client.get("/api/events", params={"game": "chess"})).status_code == 422
 
 
```

Create `backend/tests/property/test_chess_chaos_properties.py` (the whole file):

```python
"""Random games with every chaos card: the golden rule holds after every action, the Fog never
shows the other side's pieces, and the same seed and log replay the same match (spec F3 §4.3)."""

from __future__ import annotations

from hypothesis import given, settings
from hypothesis import strategies as st

from app.engine.chess.board import WHITE
from app.engine.chess.events import FOG, ICE, LAVA, METAMORPHOSIS, MUTATION, ROLE_SWAP
from app.engine.chess.movegen import attacked
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, ChessState, Phase
from app.engine.events.modes import EventsMode

RULES = ChessRules()
HANDS = ((FOG, LAVA, METAMORPHOSIS), (ROLE_SWAP, ICE, MUTATION))


def _next(state: ChessState, pick: int) -> Action:
    seat = RULES.seat_to_move(state)
    if state.offers[seat]:
        return Action("metamorph", seat, index=pick % len(state.offers[seat]))
    playable = RULES.playable_indices(state, seat)
    if playable and pick % 7 == 0:
        return Action("play_card", seat, index=playable[pick % len(playable)])
    moves = sorted(RULES.legal_moves(state, seat))
    move = moves[pick % len(moves)]
    return Action("move", seat, move.frm, move.to, move.promotion)


@settings(max_examples=30, deadline=None)
@given(
    seed=st.binary(min_size=16, max_size=16),
    picks=st.lists(st.integers(min_value=0, max_value=10_000), min_size=40, max_size=160),
)
def test_the_chaos_never_creates_an_illegal_position(seed: bytes, picks: list[int]) -> None:
    config = ChessConfig(events_mode=EventsMode.RANDOM, initial_hands=HANDS)
    state = RULES.setup(config, seed)
    log: list[Action] = []
    for pick in picks:
        if state.phase is not Phase.PLAYING:
            break
        action = _next(state, pick)
        log.append(action)
        state = RULES.apply(state, action).state
        pos = state.pos
        assert not attacked(pos.board, pos.kings[1 - pos.turn], pos.turn)
        for seat in state.fog:
            board = RULES.view(state, seat)["board"]
            hidden_white = state.colors[1 - seat] == WHITE
            assert not any(
                ch.isupper() if hidden_white else ch.islower() for ch in board if ch != "."
            )
    assert RULES.apply_all(RULES.setup(config, seed), log) == state
```

Create `backend/tests/unit/engine/test_chess_events.py` (the whole file):

```python
"""The six chess chaos cards and the golden rule (spec F3 §4)."""

from __future__ import annotations

from dataclasses import replace
from typing import Any

import pytest

from app.engine.catalog import CATALOG
from app.engine.chess import chaos
from app.engine.chess.board import (
    BISHOP,
    BLACK,
    MUTANT_PROMOTIONS,
    STANDARD_PROMOTIONS,
    WHITE,
    atoms_of,
    from_fen,
    kind_of,
    square,
    uid_of,
)
from app.engine.chess.events import FOG, ICE, LAVA, METAMORPHOSIS, MUTATION, ROLE_SWAP
from app.engine.chess.rules import ChessRules, position_key
from app.engine.chess.state import Action, ChessConfig, ChessState, Temp
from app.engine.core.rng import Rng
from app.engine.core.types import EngineError
from app.engine.events.catalog import ActiveEvent

R = ChessRules()


def at(fen: str, **config: Any) -> ChessState:
    state = R.setup(ChessConfig(white=0, **config), bytes(16))
    pos = from_fen(fen)
    return replace(state, pos=pos, seen=(position_key(pos, state.scheduler),))


def announce(
    state: ChessState, card_id: str, owner: int | None = None, **params: Any
) -> ChessState:
    """Put an announced event in line: it activates at the next boundary (after black moves)."""
    event = ActiveEvent(card_id, params, owner, CATALOG.get(card_id).duration)
    return replace(
        state, scheduler=replace(state.scheduler, pending=(*state.scheduler.pending, event))
    )


def mv(state: ChessState, text: str) -> ChessState:
    seat = R.seat_to_move(state)
    action = Action("move", seat, square(text[:2]), square(text[2:4]), text[4:])
    return R.apply(state, action).state


def play(state: ChessState, moves: str) -> ChessState:
    for text in moves.split():
        state = mv(state, text)
    return state


def kind_at(state: ChessState, name: str) -> str:
    p = state.pos.board[square(name)]
    return kind_of(p) if p else ""


def test_the_catalog_holds_six_chess_cards_with_their_incompatibilities() -> None:
    cards = {c.id: c for c in CATALOG.for_game("chess")}
    assert set(cards) == {LAVA, ICE, ROLE_SWAP, FOG, MUTATION, METAMORPHOSIS}
    assert cards[LAVA].incompatible_with == {ICE}
    assert cards[ROLE_SWAP].incompatible_with == {METAMORPHOSIS}
    assert [cards[c].duration for c in (LAVA, ICE, ROLE_SWAP, FOG, MUTATION, METAMORPHOSIS)] == [
        4,
        4,
        3,
        1,
        6,
        1,
    ]


# ----------------------------------------------------------------------------------------- Lava
def test_terrain_squares_are_four_empty_squares_of_ranks_3_to_6_drawn_at_announcement() -> None:
    state = R.setup(ChessConfig(white=0), bytes(16))
    for n in range(30):
        params = CATALOG.get(LAVA).resolve_on(Rng.from_seed(bytes([n]) * 16, "events"), state)  # type: ignore[misc]
        squares = [square(s) for s in params["squares"]]
        assert len(squares) == 4 and all(16 <= sq < 48 for sq in squares)
        assert all(state.pos.board[sq] == 0 for sq in squares)
    announced = announce(state, LAVA, squares=["a4", "b5", "c6", "h3"])
    assert R.view(announced, 0)["terrain"]["announced"]["lava"] == ["a4", "b5", "c6", "h3"]


def test_a_piece_left_on_the_lava_burns_at_the_start_of_its_owner_s_second_turn() -> None:
    state = announce(at("r3k3/8/8/8/8/8/8/R3K3 w - - 0 1"), LAVA, squares=["a4", "b5", "c6", "h3"])
    state = play(state, "e1d1 e8d8")  # the boundary: the Lava opens
    assert state.pos.lava == {square(s) for s in ("a4", "b5", "c6", "h3")}
    state = play(state, "a1a4")
    assert R.view(state, 0)["marks"]["burning"] == [{"square": "a4", "turns": 1}]
    state = play(state, "d8c8 d1c1")  # white spends its escape turn elsewhere
    assert kind_at(state, "a4") == "r"
    state = play(state, "c8b8")  # white's next turn begins: the rook is gone
    assert kind_at(state, "a4") == ""
    assert state.burned == ((WHITE, "r"),)
    assert {"piece": "r", "burned": True} in R.view(state, 1)["captured"][1]


def test_moving_off_the_lava_in_time_saves_the_piece() -> None:
    state = announce(at("r3k3/8/8/8/8/8/8/R3K3 w - - 0 1"), LAVA, squares=["a4", "b5", "c6", "h3"])
    state = play(state, "e1d1 e8d8 a1a4 d8c8 a4a2 c8b8 d1c1 b8c8")
    assert kind_at(state, "a2") == "r" and state.burned == ()


def test_the_lava_skips_a_king_s_square_and_burns_a_piece_that_was_standing_there() -> None:
    state = announce(at("4k3/8/2r5/8/8/8/8/4K3 w - - 0 1"), LAVA, squares=["c6", "e1", "h3", "g4"])
    state = play(state, "e1d1 e8d8")
    assert square("e1") in state.pos.lava  # the king had left e1 before the Lava opened
    keep = announce(at("4k3/8/2r5/8/8/8/8/4K3 w - - 0 1"), LAVA, squares=["c6", "d1", "h3", "g4"])
    keep = play(keep, "e1d1 e8d8")
    assert square("d1") not in keep.pos.lava and len(keep.pos.lava) == 3
    assert [b[1] for b in keep.burning] == [5]  # black's rook: escape turn at ply 3, gone at 5
    keep = play(keep, "d1e1 d8e8")  # black's escape turn goes by
    assert kind_at(keep, "c6") == "r"
    keep = play(keep, "e1d1")  # black's next turn begins
    assert kind_at(keep, "c6") == "" and keep.burned == ((BLACK, "r"),)


def test_the_lava_never_opens_a_check_on_the_king_that_is_not_to_move() -> None:
    state = at("8/8/8/R2N3k/8/8/8/4K3 b - - 0 1")
    knight = uid_of(state.pos.board[square("d5")])
    state = replace(
        state, pos=replace(state.pos, lava=frozenset({square("d5")})), burning=((knight, 1),)
    )
    state = mv(state, "h5g5")
    assert kind_at(state, "d5") == "n"  # burning it would leave black in check on white's turn
    assert state.burning == ((knight, 3),)


def test_when_the_lava_expires_the_pieces_on_it_are_safe() -> None:
    state = announce(at("r3k3/8/8/8/8/8/8/R3K3 w - - 0 1"), LAVA, squares=["a4", "b5", "c6", "h3"])
    state = replace(
        state,
        scheduler=replace(
            state.scheduler, pending=(replace(state.scheduler.pending[0], remaining=1),)
        ),
    )
    state = play(state, "e1d1 e8d8 a1a4 d8c8")  # one turn of Lava, then it expires
    assert state.pos.lava == frozenset() and state.burning == ()
    state = play(state, "d1c1 c8b8")
    assert kind_at(state, "a4") == "r"


# ------------------------------------------------------------------------------------------ Ice
def test_the_ice_opens_at_the_boundary_and_pieces_slide_on_it() -> None:
    state = announce(at("4k3/8/8/8/8/8/8/R3K3 w - - 0 1"), ICE, squares=["a4", "b5", "c6", "h3"])
    state = play(state, "e1d1 e8d8 a1a4")
    assert kind_at(state, "a5") == "r" and state.history[-1].lands == square("a5")
    assert R.view(state, 0)["terrain"]["ice"] == ["c6", "b5", "a4", "h3"]


# ------------------------------------------------------------------------------ Troca de papéis
def test_a_role_swap_changes_black_at_the_boundary_and_white_one_ply_later() -> None:
    state = announce(at("r3k3/8/8/8/8/8/8/4K2R w - - 0 1"), ROLE_SWAP, rolls=[0, 0, 0, 0])
    state = play(state, "e1d1 e8d8")
    assert kind_at(state, "a8") == "n" and kind_at(state, "h1") == "r"
    state = play(state, "d1c1")  # the start of black's turn: now white's piece changes
    assert kind_at(state, "h1") == "n"
    assert R.view(state, 0)["marks"]["temporary"] == [
        {"square": "a8", "turns": 3, "back": "r"},
        {"square": "h1", "turns": 3, "back": "r"},
    ]
    state = play(state, "d8e8 c1d1 e8d8 d1c1 d8e8")  # three black turns: black's piece goes back
    assert kind_at(state, "a8") == "r" and kind_at(state, "h1") == "n"
    state = play(state, "c1d1")
    assert kind_at(state, "h1") == "r"


def test_a_role_swap_never_gives_check() -> None:
    state = announce(at("4b2k/7p/8/8/8/8/P7/4K3 w - - 0 1"), ROLE_SWAP, rolls=[0, 1, 0, 0])
    state = play(state, "e1e2 h8g8")
    assert kind_at(state, "e8") == "n"  # a rook or queen on e8 would check the white king


def test_a_temporary_piece_goes_back_and_a_pawn_on_the_last_rank_becomes_a_queen() -> None:
    state = at("4k3/1B6/8/8/8/8/8/1B2K3 w - - 0 1")
    up, home = (uid_of(state.pos.board[square(s)]) for s in ("b7", "b1"))
    state = replace(state, temps=(Temp(up, "p", 0, 0), Temp(home, "p", 0, 0)))
    back = state
    for temp in state.temps:
        back, _ = chaos.revert(back, temp)
    assert kind_at(back, "b7") == "p" and kind_at(back, "b1") == "p"
    on_top = at("1B2k3/8/8/8/8/8/8/4K3 w - - 0 1")
    uid = uid_of(on_top.pos.board[square("b8")])
    crowned, _ = chaos.revert(replace(on_top, temps=(Temp(uid, "p", 0, 0),)), Temp(uid, "p", 0, 0))
    assert kind_at(crowned, "b8") == "q"


# ---------------------------------------------------------------------------------------- Fog
def test_in_the_fog_each_side_sees_only_its_own_pieces_and_moves() -> None:
    state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG)
    state = play(state, "e2e4 e7e5")  # the Fog comes
    state = play(state, "g1f3")
    black = R.view(state, 1)
    assert not any(ch.isupper() for ch in black["board"])  # no white piece at all
    assert black["history"][-1] == {"color": "white", "hidden": True}
    assert black["last_move"] is None and black["material"] is None
    assert black["you"]["memory"] is not None and "N" in black["you"]["memory"]
    white = R.view(state, 0)
    assert not any(ch.islower() for ch in white["board"]) and white["history"][-1]["to"] == "f3"
    assert {"piece": "p", "burned": False} not in black["captured"][0]
    state = play(state, "b8c6")  # the Fog lifts at this boundary
    assert any(ch.isupper() for ch in R.view(state, 1)["board"])
    assert R.view(state, 1)["history"][-2]["to"] == "f3"


def test_the_fog_leaks_nothing_beyond_my_legal_moves() -> None:
    """Spec F3 §4.7 and §11.3: in the Fog my view does not tell the opening the other side's
    hidden move reached, which of my moves capture, nor whom my own moves check or fork."""
    state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG)
    state = play(state, "e2e4 e7e5 d2d4")  # the Fog comes, then a hidden double step
    black = R.view(state, 1)
    assert black["opening"] is None and black["in_book"] is False
    assert not any(m["capture"] for m in black["you"]["moves"])  # e5xd4 is there, unmarked
    checked = play(announce(R.setup(ChessConfig(white=0), bytes(16)), FOG), "e2e4 f7f6 d1h5")
    mine = R.view(checked, 0)["history"][-1]  # Qh5+ forks the hidden king and h7
    assert mine["to"] == "h5" and mine["check"] is False and mine["fork"] == []


def test_the_fog_lifts_when_the_match_ends() -> None:
    state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG)
    state = play(state, "e2e4 f7f6 d1h5")
    over = R.apply(state, Action("resign", 1)).state
    assert over.fog == (0, 1)  # it never expired, yet the end shows everything
    white = R.view(over, 0)
    assert white["board"][:8] == "rnbqkbnr" and white["history"][-1]["check"] is True
    assert white["opening"] is not None


def test_a_fog_played_from_a_hand_blinds_only_the_opponent() -> None:
    state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG, owner=0)
    state = play(state, "e2e4 e7e5")
    assert state.fog == (1,)
    assert any(ch.islower() for ch in R.view(state, 0)["board"])
    assert not any(ch.isupper() for ch in R.view(state, 1)["board"])


# ------------------------------------------------------------------------------------ Mutação
def test_mutation_turns_promotions_into_two_of_rook_bishop_and_knight() -> None:
    state = announce(at("4k3/1P6/8/8/8/8/8/4K3 w - - 0 1"), MUTATION)
    state = play(state, "e1d1 e8d8")
    assert state.pos.promotions == (MUTANT_PROMOTIONS, MUTANT_PROMOTIONS)
    assert {m["promotion"] for m in R.view(state, 0)["you"]["moves"] if m["from"] == "b7"} == {
        "c",
        "a",
        "q",
    }
    state = mv(state, "b7b8c")
    assert kind_at(state, "b8") == "c"
    mine = announce(at("4k3/1P6/8/8/8/8/8/4K3 w - - 0 1"), MUTATION, owner=1)
    mine = play(mine, "e1d1 e8d8")
    assert mine.pos.promotions == (STANDARD_PROMOTIONS, MUTANT_PROMOTIONS)


# -------------------------------------------------------------------------------- Metamorfose
def test_metamorphosis_deals_offers_that_must_be_chosen_before_moving() -> None:
    state = announce(at("4k3/8/8/8/8/8/8/1NB1K3 w - - 0 1"), METAMORPHOSIS, rolls=[0] * 6)
    state = play(state, "e1d1 e8d8")
    offers = R.view(state, 0)["you"]["offers"]
    assert [(o["kind"], o["square"], o["to"], o["extra"]) for o in offers] == [
        ("swap", "b1", "b", ""),
        ("graft", "b1", "n", "b"),
        ("graft", "b1", "n", "r"),
    ]
    assert R.legal_actions(state, 0) == ("metamorph", "resign")
    with pytest.raises(EngineError):
        mv(state, "d1e1")
    state = R.apply(state, Action("metamorph", 0, index=1)).state
    knight = state.pos.board[square("b1")]
    assert atoms_of(knight) & BISHOP and kind_of(knight) == "n"
    state = mv(state, "b1a2")  # the grafted bishop's step
    assert R.legal_actions(state, 1)[0] == "move"  # black had nothing to transform
    state = play(state, "d8e8 a2b4 e8d8")
    assert kind_at(state, "b4") == "n" and not atoms_of(state.pos.board[square("b4")]) & BISHOP


def test_metamorphosis_never_offers_a_form_that_gives_check() -> None:
    state = at("4k3/8/8/8/4N3/8/8/4K3 w - - 0 1")
    offers = chaos.offers_for(state, WHITE)
    assert ("graft", square("e4"), "n", 8) not in [
        (o.kind, o.square, o.to, o.extra) for o in offers
    ]
    assert offers  # the other offers stay


def test_a_metamorphosis_played_from_a_hand_serves_only_its_owner() -> None:
    state = announce(
        at("1n2k3/8/8/8/8/8/8/1NB1K3 w - - 0 1"), METAMORPHOSIS, owner=1, rolls=[0] * 6
    )
    state = play(state, "e1d1 e8d8")
    assert R.view(state, 0)["you"]["offers"] == []
    state = mv(state, "d1e1")
    assert R.view(state, 1)["you"]["offers"]


def test_a_temporary_pawn_that_promotes_keeps_its_promotion() -> None:
    state = at("4k3/1P6/8/8/8/8/8/4K3 w - - 0 1")
    uid = uid_of(state.pos.board[square("b7")])
    state = replace(state, temps=(Temp(uid, "r", 0, 50),))
    state = mv(state, "b7b8q")
    assert state.temps == ()
```

Apply to `backend/tests/unit/engine/test_chess_rules.py`:

```diff
diff --git a/backend/tests/unit/engine/test_chess_rules.py b/backend/tests/unit/engine/test_chess_rules.py
index fa70b9d..6aadcbf 100644
--- a/backend/tests/unit/engine/test_chess_rules.py
+++ b/backend/tests/unit/engine/test_chess_rules.py
@@ -311,5 +311,5 @@ def test_views_name_the_opening_and_count_material_and_captures() -> None:
     assert view["opening"] == {"eco": "C50", "name": "Italian Game", "family": "Italian Game"}
     assert view["in_book"] and view["last_move"] == ["f1", "c4"]
     taken = play(game(), "e2e4 d7d5 e4d5")
-    assert R.view(taken, 0)["captured"] == [["p"], []]
+    assert R.view(taken, 0)["captured"] == [[{"piece": "p", "burned": False}], []]
     assert R.view(taken, 0)["material"] == [39, 38]
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd backend && uv run pytest -q tests/adversarial/test_chess_hidden_info.py tests/integration/test_rooms_api.py tests/property/test_chess_chaos_properties.py tests/unit/engine/test_chess_events.py tests/unit/engine/test_chess_rules.py
```

Expected: 3 errors. They fail because the new code is not there yet: `ImportError: cannot import name 'chaos' from 'app.engine.chess' (/home/gabhriel/projects/game/.worktrees/f3-plancap/backend/app/engine/chess/__init__.py)`; `ModuleNotFoundError: No module named 'app.engine.chess.events'`.

- `ERROR tests/adversarial/test_chess_hidden_info.py`
- `ERROR tests/property/test_chess_chaos_properties.py`
- `ERROR tests/unit/engine/test_chess_events.py`

- [ ] **Step 3: The engine.**

Apply to `backend/app/engine/catalog.py`:

```diff
diff --git a/backend/app/engine/catalog.py b/backend/app/engine/catalog.py
index 22c5f98..61f9b83 100644
--- a/backend/app/engine/catalog.py
+++ b/backend/app/engine/catalog.py
@@ -3,7 +3,8 @@
 from __future__ import annotations
 
 from app.engine.blackjack.events import BLACKJACK_CARDS
+from app.engine.chess.events import CHESS_CARDS
 from app.engine.events.catalog import Catalog
 from app.engine.poker.events import POKER_CARDS
 
-CATALOG = Catalog((*BLACKJACK_CARDS, *POKER_CARDS))
+CATALOG = Catalog((*BLACKJACK_CARDS, *POKER_CARDS, *CHESS_CARDS))
```

Create `backend/app/engine/chess/chaos.py` (the whole file):

```python
"""The chess chaos mechanics shared by the cards and the rules (spec F3 §4).

Timing is counted in plies: ``len(state.history)``. The golden rule (spec F3 §4.3) shapes it: a
piece the chaos changes changes at the start of its owner's opponent's turn, so it never leaves the
side that is not to move in check; random changes never give check at all.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace

from app.engine.chess.board import (
    BISHOP,
    KNIGHT,
    ROOK,
    color_of,
    extra_of,
    kind_of,
    piece,
    uid_of,
    with_kind,
)
from app.engine.chess.movegen import attacked, attacks_from
from app.engine.chess.state import ChessState, Offer, Swap, Temp
from app.engine.core.types import Fact

SWAP_KINDS = "pnbrq"
MIDDLE = range(16, 48)  # ranks 6 to 3, where terrain may appear


def find(board: Sequence[int], uid: int) -> int:
    for sq, p in enumerate(board):
        if p and uid_of(p) == uid:
            return sq
    return -1


def plies(state: ChessState) -> int:
    return len(state.history)


def turn_start(state: ChessState, color: int) -> int:
    """The ply count at which ``color``'s next turn starts (now, if it is to move)."""
    n = plies(state)
    return n if state.pos.turn == color else n + 1


def turns_until(state: ChessState, color: int, at: int) -> int:
    """How many of ``color``'s turns start before ``at`` plies (what a badge counts down)."""
    n = plies(state)
    first = n if state.pos.turn == color else n + 1
    return 0 if at <= first else (at - first + 1) // 2


def checks_with(board: Sequence[int], sq: int) -> bool:
    """Does the piece on ``sq`` attack the enemy king? (The chaos never gives check alone.)"""
    me = board[sq]
    targets = attacks_from(tuple(board), sq)
    return any(
        board[t] and kind_of(board[t]) == "k" and color_of(board[t]) != color_of(me)
        for t in targets
    )


def _set_piece(state: ChessState, sq: int, p: int) -> ChessState:
    board = list(state.pos.board)
    board[sq] = p
    return replace(state, pos=replace(state.pos, board=tuple(board)))


# ------------------------------------------------------------------------------------- Lava
def burn_at(state: ChessState, color: int) -> int:
    """A piece that lands on the Lava burns at the start of its owner's 2nd turn after landing:
    the owner keeps the whole next turn to move it away."""
    return turn_start(state, color) + 2


def mark_burning(state: ChessState, sq: int) -> ChessState:
    p = state.pos.board[sq]
    uid = uid_of(p)
    kept = tuple(b for b in state.burning if b[0] != uid)
    return replace(state, burning=(*kept, (uid, burn_at(state, color_of(p)))))


def burn(state: ChessState, uid: int) -> tuple[ChessState, list[Fact]]:
    """The Lava takes the piece if it is still there. If removing it would open a line onto the
    enemy king (a position the other side could never face), it waits for its owner's next turn."""
    kept = tuple(b for b in state.burning if b[0] != uid)
    sq = find(state.pos.board, uid)
    if sq < 0 or sq not in state.pos.lava:
        return replace(state, burning=kept), []
    p = state.pos.board[sq]
    owner = color_of(p)
    board = list(state.pos.board)
    board[sq] = 0
    if attacked(tuple(board), state.pos.kings[1 - owner], owner):
        return replace(state, burning=(*kept, (uid, plies(state) + 2))), []
    pos = replace(state.pos, board=tuple(board), halfmove=0)
    fact = Fact("piece_burned", {"color": owner, "piece": kind_of(p), "square": sq})
    return replace(state, pos=pos, burning=kept, burned=(*state.burned, (owner, kind_of(p)))), [
        fact
    ]


# ------------------------------------------------------------------------- Troca de papéis
def swap_choices(state: ChessState, color: int) -> list[tuple[int, str]]:
    """Every (square, new kind) a role swap may pick for ``color``: a non-king piece that is not
    already temporary becomes another standard kind, never a pawn on the first or last rank and
    never a form that would give check."""
    temp = {t.uid for t in state.temps}
    board = state.pos.board
    out: list[tuple[int, str]] = []
    for sq, p in enumerate(board):
        if not p or color_of(p) != color or kind_of(p) == "k" or uid_of(p) in temp:
            continue
        for kind in SWAP_KINDS:
            if kind == kind_of(p) and not extra_of(p):
                continue
            if kind == "p" and sq // 8 in (0, 7):
                continue
            changed = list(board)
            changed[sq] = with_kind(p, kind)
            if not checks_with(changed, sq):
                out.append((sq, kind))
    return out


def apply_swap(
    state: ChessState, color: int, rolls: tuple[int, int]
) -> tuple[ChessState, list[Fact]]:
    """One side's piece takes another role for 3 of its owner's turns."""
    choices = swap_choices(state, color)
    if not choices:
        return state, []
    squares = sorted({sq for sq, _ in choices})
    sq = squares[rolls[0] % len(squares)]
    kinds = [kind for s, kind in choices if s == sq]
    kind = kinds[rolls[1] % len(kinds)]
    p = state.pos.board[sq]
    back = Temp(uid_of(p), kind_of(p), extra_of(p), turn_start(state, color) + 2 * 3 - 1)
    state = _set_piece(state, sq, with_kind(p, kind))
    state = replace(state, temps=(*state.temps, back))
    fact = Fact("piece_transformed", {"square": sq, "from": kind_of(p), "to": kind, "turns": 3})
    return state, [fact]


def schedule_swap(state: ChessState, color: int, rolls: tuple[int, int]) -> ChessState:
    return replace(state, swaps=(*state.swaps, Swap(color, rolls, turn_start(state, 1 - color))))


# ------------------------------------------------------------------------------ Metamorfose
def offers_for(state: ChessState, color: int) -> list[Offer]:
    """Every transformation Metamorfose may offer ``color`` now (spec F3 §4.8)."""
    temp = {t.uid for t in state.temps}
    board = state.pos.board
    out: list[Offer] = []
    for sq, p in enumerate(board):
        if not p or color_of(p) != color or uid_of(p) in temp or extra_of(p):
            continue
        kind = kind_of(p)
        options: list[Offer] = []
        if kind == "b":
            options += [Offer("swap", sq, "n", 0, 0), Offer("graft", sq, "b", KNIGHT, 2)]
        elif kind == "n":
            options += [
                Offer("swap", sq, "b", 0, 0),
                Offer("graft", sq, "n", BISHOP, 2),
                Offer("graft", sq, "n", ROOK, 2),
            ]
        elif kind == "r":
            options += [Offer("upgrade", sq, "c", 0, 3), Offer("graft", sq, "r", KNIGHT, 2)]
        elif kind == "p" and sq // 8 not in (0, 7):
            options.append(Offer("upgrade", sq, "b", 0, 3))
        for offer in options:
            changed = list(board)
            changed[sq] = piece(color, offer.to, uid_of(p), offer.extra)
            if not checks_with(changed, sq):
                out.append(offer)
    return out


def pick_offers(options: list[Offer], rolls: Sequence[int], n: int = 3) -> tuple[Offer, ...]:
    pool = list(options)
    picked: list[Offer] = []
    for roll in rolls[:n]:
        if not pool:
            break
        picked.append(pool.pop(roll % len(pool)))
    return tuple(picked)


def transform(state: ChessState, offer: Offer) -> tuple[ChessState, list[Fact]]:
    """The chosen offer takes effect at once: the owner moves next with the new piece."""
    p = state.pos.board[offer.square]
    temps = state.temps
    if offer.turns:
        at = turn_start(state, color_of(p)) + 2 * offer.turns - 1
        temps = (*temps, Temp(uid_of(p), kind_of(p), extra_of(p), at))
    state = _set_piece(state, offer.square, piece(color_of(p), offer.to, uid_of(p), offer.extra))
    fact = Fact(
        "piece_transformed",
        {"square": offer.square, "from": kind_of(p), "to": offer.to, "turns": offer.turns},
    )
    return replace(state, temps=temps), [fact]


# ------------------------------------------------------------------------------ going back
def revert(state: ChessState, temp: Temp) -> tuple[ChessState, list[Fact]]:
    """A temporary piece goes back. A pawn that would go back on the last rank becomes a queen
    for good; on its own first rank it is a pawn again (it moves one square)."""
    temps = tuple(t for t in state.temps if t is not temp)
    state = replace(state, temps=temps)
    sq = find(state.pos.board, temp.uid)
    if sq < 0:
        return state, []
    p = state.pos.board[sq]
    kind, extra = temp.kind, temp.extra
    last_row = 0 if color_of(p) == 0 else 7
    if kind == "p" and sq // 8 == last_row:
        kind, extra = "q", 0
    state = _set_piece(state, sq, with_kind(p, kind, extra))
    return state, [Fact("piece_reverted", {"square": sq, "to": kind})]
```

Create `backend/app/engine/chess/events.py` (the whole file):

```python
"""The six chess chaos cards (spec F3 §4.2)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import replace
from typing import Any

from app.engine.chess import chaos
from app.engine.chess.board import MUTANT_PROMOTIONS, STANDARD_PROMOTIONS, square, square_name
from app.engine.chess.state import ChessState
from app.engine.core.rng import Rng
from app.engine.events.catalog import ActiveEvent, ChaosCardDef, Rarity, Trigger, WhenPlayed

LAVA = "chess.lava"
ICE = "chess.ice"
ROLE_SWAP = "chess.role_swap"
FOG = "chess.fog"
MUTATION = "chess.mutation"
METAMORPHOSIS = "chess.metamorphosis"
TERRAIN_SQUARES = 4


def _empty_middle(rng: Rng, state: Any) -> Mapping[str, Any]:
    """Four empty squares of ranks 3 to 6, drawn when the card is announced: everyone knows
    where the terrain will open one turn ahead."""
    board = state.pos.board
    empty = [sq for sq in chaos.MIDDLE if board[sq] == 0]
    picked = sorted(rng.shuffled(empty)[:TERRAIN_SQUARES])
    return {"squares": [square_name(sq) for sq in picked]}


def _rolls(n: int) -> Any:
    def resolve(rng: Rng) -> Mapping[str, Any]:
        return {"rolls": [rng.next_u32() for _ in range(n)]}

    return resolve


def _squares(event: ActiveEvent) -> list[int]:
    return [square(name) for name in event.params["squares"]]


def _lava_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """The Lava opens; a square under a king does not. A piece already standing on it counts as
    having landed now."""
    kings = set(state.pos.kings)
    squares = frozenset(sq for sq in _squares(event) if sq not in kings)
    state = replace(state, pos=replace(state.pos, lava=squares))
    for sq in sorted(squares):
        if state.pos.board[sq]:
            state = chaos.mark_burning(state, sq)
    return state


def _lava_off(state: ChessState, event: ActiveEvent) -> ChessState:
    """When the Lava expires, whoever still stands on it is safe."""
    return replace(state, pos=replace(state.pos, lava=frozenset()), burning=())


def _ice_on(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, pos=replace(state.pos, ice=frozenset(_squares(event))))


def _ice_off(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, pos=replace(state.pos, ice=frozenset()))


def _swap_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """The side not to move changes now; the side to move waits for the start of the other
    side's turn (the golden rule)."""
    rolls = event.params["rolls"]
    waiting = state.pos.turn
    state, _ = chaos.apply_swap(state, 1 - waiting, (rolls[0], rolls[1]))
    return chaos.schedule_swap(state, waiting, (rolls[2], rolls[3]))


def _fog_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """Played from a hand, only the player's opponent is in the Fog."""
    seats = (0, 1) if event.owner is None else (1 - event.owner,)
    return replace(state, fog=seats, fog_since=chaos.plies(state), fog_board=state.pos.board)


def _fog_off(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, fog=(), fog_since=-1, fog_board=())


def _mutation_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """Promotions become two of {rook, bishop, knight}: for both sides, or only the player's."""
    mutant = (MUTANT_PROMOTIONS, MUTANT_PROMOTIONS)
    if event.owner is not None:
        color = state.colors[event.owner]
        mutant = (
            (MUTANT_PROMOTIONS, STANDARD_PROMOTIONS)
            if color == 0
            else (STANDARD_PROMOTIONS, MUTANT_PROMOTIONS)
        )
    return replace(state, pos=replace(state.pos, promotions=mutant))


def _mutation_off(state: ChessState, event: ActiveEvent) -> ChessState:
    return replace(state, pos=replace(state.pos, promotions=(STANDARD_PROMOTIONS,) * 2))


def _metamorphosis_on(state: ChessState, event: ActiveEvent) -> ChessState:
    """Each chosen seat gets its offers at the start of its next turn (the rules hand them out)."""
    seats = (0, 1) if event.owner is None else (event.owner,)
    at = list(state.offer_at)
    for seat in seats:
        at[seat] = chaos.turn_start(state, state.colors[seat])
    return replace(state, offer_at=(at[0], at[1]), offer_rolls=tuple(event.params["rolls"]))


CHESS_CARDS: tuple[ChaosCardDef, ...] = (
    ChaosCardDef(
        id=LAVA,
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=4,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({ICE}),
        resolve_on=_empty_middle,
        on_activate=_lava_on,
        on_expire=_lava_off,
    ),
    ChaosCardDef(
        id=ICE,
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=4,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({LAVA}),
        resolve_on=_empty_middle,
        on_activate=_ice_on,
        on_expire=_ice_off,
    ),
    ChaosCardDef(
        id=ROLE_SWAP,
        game="chess",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=3,
        when_played=WhenPlayed.SYMMETRIC,
        incompatible_with=frozenset({METAMORPHOSIS}),
        resolve=_rolls(4),
        on_activate=_swap_on,
    ),
    ChaosCardDef(
        id=FOG,
        game="chess",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        on_activate=_fog_on,
        on_expire=_fog_off,
    ),
    ChaosCardDef(
        id=MUTATION,
        game="chess",
        rarity=Rarity.COMMON,
        trigger=Trigger("random"),
        duration=6,
        when_played=WhenPlayed.OWNER_BENEFITS,
        on_activate=_mutation_on,
        on_expire=_mutation_off,
    ),
    ChaosCardDef(
        id=METAMORPHOSIS,
        game="chess",
        rarity=Rarity.RARE,
        trigger=Trigger("random"),
        duration=1,
        when_played=WhenPlayed.OWNER_BENEFITS,
        incompatible_with=frozenset({ROLE_SWAP}),
        resolve=_rolls(6),
        on_activate=_metamorphosis_on,
    ),
)
```

Apply to `backend/app/engine/chess/rules.py`:

```diff
diff --git a/backend/app/engine/chess/rules.py b/backend/app/engine/chess/rules.py
index 43b7916..2aa2d10 100644
--- a/backend/app/engine/chess/rules.py
+++ b/backend/app/engine/chess/rules.py
@@ -13,18 +13,24 @@ from dataclasses import replace
 from typing import Any, ClassVar
 
 from app.engine.catalog import CATALOG
+from app.engine.chess import chaos
 from app.engine.chess.board import (
+    BISHOP,
     BLACK,
     KINDS,
+    KNIGHT,
+    ROOK,
     VALUES,
     WHITE,
     Position,
     color_of,
+    extra_of,
     kind_of,
     shape_of,
     square,
     square_name,
     start,
+    uid_of,
 )
 from app.engine.chess.endings import can_mate, insufficient
 from app.engine.chess.movegen import (
@@ -62,7 +68,16 @@ from app.engine.events.scheduler import SchedulerState, boundary
 GAME = "chess"
 FIFTY_MOVES = 100  # plies without a capture or a pawn move
 _CLIENT_KINDS = frozenset(
-    {"move", "play_card", "discard_card", "resign", "offer_draw", "accept_draw", "takeback"}
+    {
+        "move",
+        "metamorph",
+        "play_card",
+        "discard_card",
+        "resign",
+        "offer_draw",
+        "accept_draw",
+        "takeback",
+    }
 )
 COLOR_NAMES = ("white", "black")
 
@@ -93,6 +108,13 @@ def board_text(board: Sequence[int]) -> str:
     return "".join(out)
 
 
+def _atom_letters(extra: int) -> str:
+    """Grafted atoms as letters: 'n' knight, 'b' bishop, 'r' rook."""
+    return "".join(
+        letter for atom, letter in ((KNIGHT, "n"), (BISHOP, "b"), (ROOK, "r")) if extra & atom
+    )
+
+
 def fork_targets(board: tuple[int, ...], sq: int) -> tuple[int, ...]:
     """The squares the piece on ``sq`` forks: two or more enemy pieces worth more than it, or
     the king and one more piece (spec F3 §6.5). Empty when it is no fork."""
@@ -195,8 +217,11 @@ class ChessRules:
         return state.colors.index(state.pos.turn)
 
     def legal_moves(self, state: ChessState, seat: SeatId) -> list[Move]:
+        """My moves now: none off turn, and none while a Metamorfose offer waits for my choice."""
         if state.phase is not Phase.PLAYING or self.seat_to_move(state) != seat:
             return []
+        if state.offers[seat]:
+            return []
         return legal_moves(state.pos)
 
     def can_take_back(self, state: ChessState, seat: SeatId) -> bool:
@@ -254,6 +279,8 @@ class ChessRules:
             return ()
         kinds: list[str] = []
         mine = self.seat_to_move(state) == seat
+        if mine and state.offers[seat]:
+            return ("metamorph", "resign")
         if mine and self.legal_moves(state, seat):
             kinds.append("move")
         if self.playable_indices(state, seat):
@@ -276,6 +303,7 @@ class ChessRules:
             state.hands[seat],
             state.pending_discard[seat],
             state.takebacks_used,
+            state.offers[seat],
         )
 
     def pending_seats(self, state: ChessState) -> tuple[SeatId, ...]:
@@ -302,6 +330,7 @@ class ChessRules:
             "offer_draw": self._offer_draw,
             "accept_draw": self._accept_draw,
             "takeback": self._takeback,
+            "metamorph": self._metamorph,
             "flag": self._flag,
             "forfeit": self._forfeit,
         }.get(action.kind)
@@ -322,6 +351,8 @@ class ChessRules:
     # ------------------------------------------------------------------ moves
     def _move(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
         self._my_turn(state, action.seat)
+        if state.offers[action.seat]:
+            raise EngineError("ILLEGAL_ACTION", "choose a Metamorfose offer first")
         legal = legal_moves(state.pos)
         options = [m for m in legal if m.frm == action.frm and m.to == action.to]
         if not options:
@@ -384,6 +415,7 @@ class ChessRules:
             facts.append(Fact("check", {"seat": seat}))
         undo = replace(before, undo=None) if seat in cfg.takeback_seats else state.undo
         named = opening_at(nxt)
+        uid = uid_of(mover)
         state = replace(
             state,
             pos=nxt,
@@ -393,23 +425,37 @@ class ChessRules:
             draw_offer=state.draw_offer if state.draw_offer == seat else None,
             undo=undo,
             opening=named if named is not None else state.opening,
+            burning=tuple(b for b in state.burning if b[0] != uid),
+            # a temporary pawn that promotes keeps its promotion for good
+            temps=tuple(t for t in state.temps if not (t.uid == uid and move.promotion)),
         )
-        result = self._status(state, seat, replies)
+        if move.lands in nxt.lava:
+            state = chaos.mark_burning(state, move.lands)
+        result = self._status(state)
+        if result is None:
+            if pos.turn == BLACK:  # a full move ends: the event-turn boundary
+                state, more = self._boundary(state)
+                facts += more
+            state, more = self._turn_start(state)
+            facts += more
+            key = position_key(state.pos, state.scheduler)
+            state = replace(state, seen=(*state.seen[:-1], key))
+            result = self._status(state)
         if result is not None:
             state, more = self._end_match(state, result)
-            return state, facts + more
-        if pos.turn == BLACK:  # a full move ends: the event-turn boundary
-            state, more = self._boundary(state)
             facts += more
         return state, facts
 
     def _set_clock(self, state: ChessState, seat: SeatId, value: int) -> tuple[int, int]:
         return (value, state.clocks[1]) if seat == 0 else (state.clocks[0], value)
 
-    def _status(self, state: ChessState, mover: SeatId, replies: Sequence[Move]) -> Result | None:
+    def _status(self, state: ChessState) -> Result | None:
+        """How the position ends the match, judged for the side to move."""
         pos = state.pos
-        if not replies:
-            return Result((mover,), "checkmate") if in_check(pos) else Result((0, 1), "stalemate")
+        if not legal_moves(pos):
+            if in_check(pos):
+                return Result((1 - self.seat_to_move(state),), "checkmate")
+            return Result((0, 1), "stalemate")
         if insufficient(pos.board):
             return Result((0, 1), "material")
         if pos.halfmove >= FIFTY_MOVES:
@@ -422,7 +468,12 @@ class ChessRules:
     def _boundary(self, state: ChessState) -> tuple[ChessState, list[Fact]]:
         live, secret = Rng.from_state(state.events_rng), Rng.from_state(state.secret_rng)
         result = boundary(
-            state.scheduler, [Fact(name) for name in state.turn_facts], self.catalog, live, secret
+            state.scheduler,
+            [Fact(name) for name in state.turn_facts],
+            self.catalog,
+            live,
+            secret,
+            game_state=state,
         )
         state = replace(state, scheduler=result.state, secret_rng=secret.snapshot(), turn_facts=())
         for event in result.expired:
@@ -449,6 +500,42 @@ class ChessRules:
             facts.append(Fact("draft_revealed", {"card_id": stake}))
         return replace(state, events_rng=live.snapshot()), facts
 
+    def _turn_start(self, state: ChessState) -> tuple[ChessState, list[Fact]]:
+        """What the chaos does when a turn begins (spec F3 §4.3): temporary pieces whose time ran
+        out go back, a waiting role swap happens, the Lava takes what stayed, and the seat to
+        move receives its Metamorfose offers."""
+        now = chaos.plies(state)
+        facts: list[Fact] = []
+        for temp in [t for t in state.temps if t.at == now]:
+            state, more = chaos.revert(state, temp)
+            facts += more
+        for swap in [s for s in state.swaps if s.at == now]:
+            state = replace(state, swaps=tuple(s for s in state.swaps if s is not swap))
+            state, more = chaos.apply_swap(state, swap.color, swap.rolls)
+            facts += more
+        for uid, _ in [b for b in state.burning if b[1] == now]:
+            state, more = chaos.burn(state, uid)
+            facts += more
+        seat = self.seat_to_move(state)
+        if state.offer_at[seat] == now:
+            rolls = state.offer_rolls[3 * seat : 3 * seat + 3]
+            picked = chaos.pick_offers(chaos.offers_for(state, state.colors[seat]), rolls)
+            offers = (picked, state.offers[1]) if seat == 0 else (state.offers[0], picked)
+            dealt = (-1, state.offer_at[1]) if seat == 0 else (state.offer_at[0], -1)
+            state = replace(state, offers=offers, offer_at=dealt)
+            if picked:
+                facts.append(Fact("offers_dealt", {"seat": seat, "count": len(picked)}))
+        return state, facts
+
+    def _metamorph(self, state: ChessState, action: Action) -> tuple[ChessState, list[Fact]]:
+        self._my_turn(state, action.seat)
+        offers = state.offers[action.seat]
+        if not 0 <= action.index < len(offers):
+            raise EngineError("ILLEGAL_ACTION", "no such offer")
+        state, facts = chaos.transform(state, offers[action.index])
+        cleared = ((), state.offers[1]) if action.seat == 0 else (state.offers[0], ())
+        return replace(state, offers=cleared), facts
+
     # ------------------------------------------------------------- the end
     def _end_match(self, state: ChessState, result: Result) -> tuple[ChessState, list[Fact]]:
         facts = [Fact("match_over", {"winners": list(result.winners), "reason": result.reason})]
@@ -590,36 +677,46 @@ class ChessRules:
 
     # ------------------------------------------------------------------ views
     def view(self, state: ChessState, seat: SeatId | None) -> View:
+        """What one seat sees. In the Fog (spec F3 §4.7) a seat sees only its own pieces: the
+        other side's pieces, moves and material never leave the server until it lifts, and no
+        other field tells what they did (the opening, captures, my own checks and forks). The
+        end of the match lifts it."""
         pos = state.pos
+        fogged = seat in state.fog and state.phase is Phase.PLAYING
+        hidden = state.colors[1 - seat] if fogged and seat is not None else None
         last = state.history[-1] if state.history else None
+        if (
+            last is not None
+            and hidden is not None
+            and self._ply_hidden(state, len(state.history) - 1, hidden)
+        ):
+            last = None
         king = pos.kings[pos.turn]
-        captured: list[list[str]] = [[], []]
-        for ply in state.history:
-            if ply.capture:
-                captured[state.colors.index(ply.color)].append(ply.capture)
-        material = [0, 0]
-        for p in pos.board:
-            if p:
-                material[state.colors.index(color_of(p))] += VALUES[kind_of(p)]
+        check = in_check(pos) and pos.turn != hidden
         opening = state.opening
         view: View = {
             "game": GAME,
             "phase": state.phase.value,
             "colors": [COLOR_NAMES[c] for c in state.colors],
             "to_act": self.seat_to_move(state) if state.phase is Phase.PLAYING else None,
-            "board": board_text(pos.board),
-            "check": square_name(king) if in_check(pos) else None,
+            "board": board_text(self._masked(pos.board, hidden)),
+            "check": square_name(king) if check else None,
             "last_move": None if last is None else [square_name(last.frm), square_name(last.lands)],
-            "history": [self._render_ply(ply) for ply in state.history],
+            "history": [
+                self._render_ply(state, i, ply, hidden) for i, ply in enumerate(state.history)
+            ],
             "clock": None
             if not state.config.clock_ms
             else {"ms": list(state.clocks), "increment_ms": state.config.increment_ms},
-            "captured": captured,
-            "material": material,
+            "captured": self._captured(state, hidden),
+            "material": None if fogged else self._material(state),
             "opening": None
-            if opening is None
+            if opening is None or fogged
             else {"eco": opening[0], "name": opening[1], "family": family(opening[1])},
-            "in_book": in_book(pos),
+            "in_book": not fogged and in_book(pos),
+            "terrain": self._terrain(state),
+            "marks": self._marks(state, hidden),
+            "fog": {"seats": list(state.fog), "since": state.fog_since if state.fog else None},
             "events": {
                 "active": [self._render_event(e) for e in state.scheduler.active],
                 "pending": [self._render_event(e) for e in state.scheduler.pending],
@@ -636,37 +733,126 @@ class ChessRules:
                     "chaos_hand_size": len(state.hands[s]),
                     "chaos_hand": None,
                     "pending_discard": state.pending_discard[s],
+                    "choosing": bool(state.offers[s]),
                 }
                 for s in (0, 1)
             ],
             "you": None,
         }
         if seat in (0, 1):
-            view["you"] = self._render_you(state, seat)
+            assert seat is not None
+            view["you"] = self._render_you(state, seat, fogged)
         return view
 
-    def _render_you(self, state: ChessState, seat: SeatId) -> dict[str, Any]:
+    def _masked(self, board: Sequence[int], hidden: int | None) -> tuple[int, ...]:
+        if hidden is None:
+            return tuple(board)
+        return tuple(0 if p and color_of(p) == hidden else p for p in board)
+
+    def _ply_hidden(self, state: ChessState, index: int, hidden: int) -> bool:
+        return (
+            state.fog_since >= 0
+            and index >= state.fog_since
+            and state.history[index].color == hidden
+        )
+
+    def _captured(self, state: ChessState, hidden: int | None) -> list[list[dict[str, Any]]]:
+        """What each seat took, the Lava's victims included (marked)."""
+        out: list[list[dict[str, Any]]] = [[], []]
+        for i, ply in enumerate(state.history):
+            if ply.capture and not (hidden is not None and self._ply_hidden(state, i, hidden)):
+                out[state.colors.index(ply.color)].append({"piece": ply.capture, "burned": False})
+        for color, kind in state.burned:
+            out[state.colors.index(1 - color)].append({"piece": kind, "burned": True})
+        return out
+
+    def _material(self, state: ChessState) -> list[int]:
+        material = [0, 0]
+        for p in state.pos.board:
+            if p:
+                material[state.colors.index(color_of(p))] += VALUES[kind_of(p)]
+        return material
+
+    def _terrain(self, state: ChessState) -> dict[str, Any]:
+        announced: dict[str, list[str]] = {"lava": [], "ice": []}
+        for event in state.scheduler.pending:
+            kind = event.card_id.removeprefix("chess.")
+            if kind in announced:
+                announced[kind] = list(event.params.get("squares", []))
+        return {
+            "lava": [square_name(sq) for sq in sorted(state.pos.lava)],
+            "ice": [square_name(sq) for sq in sorted(state.pos.ice)],
+            "announced": announced,
+        }
+
+    def _marks(self, state: ChessState, hidden: int | None) -> dict[str, list[dict[str, Any]]]:
+        """Badges on pieces: how many of its owner's turns a piece has before the Lava takes it
+        or before it goes back to what it was, and the atoms grafted onto it."""
+        board = state.pos.board
+        burning: list[dict[str, Any]] = []
+        for uid, at in state.burning:
+            sq = chaos.find(board, uid)
+            if sq >= 0 and color_of(board[sq]) != hidden:
+                turns = chaos.turns_until(state, color_of(board[sq]), at)
+                burning.append({"square": square_name(sq), "turns": turns})
+        temporary: list[dict[str, Any]] = []
+        for temp in state.temps:
+            sq = chaos.find(board, temp.uid)
+            if sq >= 0 and color_of(board[sq]) != hidden:
+                turns = chaos.turns_until(state, color_of(board[sq]), temp.at + 1)
+                temporary.append({"square": square_name(sq), "turns": turns, "back": temp.kind})
+        grafts = [
+            {"square": square_name(sq), "extra": _atom_letters(extra_of(p))}
+            for sq, p in enumerate(board)
+            if p and extra_of(p) and color_of(p) != hidden
+        ]
+        return {"burning": burning, "temporary": temporary, "grafts": grafts}
+
+    def _render_you(self, state: ChessState, seat: SeatId, fogged: bool) -> dict[str, Any]:
+        color = state.colors[seat]
+        fog_board = state.fog_board if fogged else ()
         return {
             "seat": seat,
-            "color": COLOR_NAMES[state.colors[seat]],
+            "color": COLOR_NAMES[color],
             "legal": list(self.legal_actions(state, seat)),
             "moves": [
                 {
                     "from": square_name(m.frm),
                     "to": square_name(m.to),
                     "lands": square_name(m.lands),
-                    "capture": bool(m.flags & CAPTURE),
+                    "capture": bool(m.flags & CAPTURE) and not fogged,
                     "promotion": m.promotion or None,
                 }
                 for m in self.legal_moves(state, seat)
             ],
+            "promotions": state.pos.promotions[color],
+            "offers": [
+                {
+                    "kind": o.kind,
+                    "square": square_name(o.square),
+                    "from": kind_of(state.pos.board[o.square]),
+                    "to": o.to,
+                    "extra": _atom_letters(o.extra),
+                    "turns": o.turns,
+                }
+                for o in state.offers[seat]
+            ],
+            # The position this seat saw before the Fog: what a human keeps in mind (for bots).
+            "memory": board_text(fog_board) if fog_board else None,
+            "takeback": self.can_take_back(state, seat),
             "chaos_hand": list(state.hands[seat]),
             "playable_cards": list(self.playable_indices(state, seat)),
         }
 
-    def _render_ply(self, ply: Ply) -> dict[str, Any]:
+    def _render_ply(
+        self, state: ChessState, index: int, ply: Ply, hidden: int | None
+    ) -> dict[str, Any]:
+        if hidden is not None and self._ply_hidden(state, index, hidden):
+            return {"color": COLOR_NAMES[ply.color], "hidden": True}
+        masked = hidden is not None and state.fog_since >= 0 and index >= state.fog_since
         return {
             "color": COLOR_NAMES[ply.color],
+            "hidden": False,
             "piece": ply.piece,
             "from": square_name(ply.frm),
             "to": square_name(ply.to),
@@ -675,10 +861,11 @@ class ChessRules:
             "promotion": ply.promotion or None,
             "castle": ply.castle or None,
             "hint": ply.hint,
-            "check": ply.check,
+            # My own moves in the Fog: whom they check or fork would show the hidden pieces.
+            "check": ply.check and not masked,
             "mate": ply.mate,
-            "fork": [square_name(sq) for sq in ply.fork],
-            "board": board_text(ply.board),
+            "fork": [] if masked else [square_name(sq) for sq in ply.fork],
+            "board": board_text(self._masked(ply.board, hidden if masked else None)),
         }
 
     def _render_event(self, event: ActiveEvent) -> dict[str, Any]:
```

Apply to `backend/app/engine/chess/state.py`:

```diff
diff --git a/backend/app/engine/chess/state.py b/backend/app/engine/chess/state.py
index 7f50caa..5ed9369 100644
--- a/backend/app/engine/chess/state.py
+++ b/backend/app/engine/chess/state.py
@@ -68,6 +68,38 @@ class Ply:
     fork: tuple[int, ...] = ()  # squares the moved piece forks
 
 
+@dataclass(frozen=True, slots=True)
+class Temp:
+    """A piece the chaos changed for a while (Troca de papéis, Metamorfose): it goes back to
+    ``kind`` (with ``extra`` grafted atoms) when the history reaches ``at`` plies."""
+
+    uid: int
+    kind: str
+    extra: int
+    at: int
+
+
+@dataclass(frozen=True, slots=True)
+class Swap:
+    """One side's half of a Troca de papéis, waiting for the start of the other side's turn."""
+
+    color: int
+    rolls: tuple[int, int]
+    at: int
+
+
+@dataclass(frozen=True, slots=True)
+class Offer:
+    """A Metamorfose offer: the piece on ``square`` becomes ``kind`` (+ ``extra`` atoms) for
+    ``turns`` of its owner's turns, or for good when ``turns`` is 0."""
+
+    kind: str  # swap | upgrade | graft
+    square: int
+    to: str
+    extra: int
+    turns: int
+
+
 @dataclass(frozen=True, slots=True)
 class Result:
     winners: tuple[SeatId, ...]  # both seats on a draw
@@ -98,10 +130,22 @@ class ChessState:
     opening: tuple[str, str] | None = None  # (ECO, name) of the last named position reached
     result: Result | None = None
     draft_awards: tuple[tuple[SeatId, str], ...] = ()
+    # Chaos (spec F3 §4): what the cards left on the board, keyed by piece id and history length.
+    burning: tuple[tuple[int, int], ...] = ()  # (piece id, plies at which the Lava takes it)
+    burned: tuple[tuple[int, str], ...] = ()  # (colour, kind) of every piece the Lava took
+    temps: tuple[Temp, ...] = ()
+    swaps: tuple[Swap, ...] = ()
+    offers: tuple[tuple[Offer, ...], tuple[Offer, ...]] = ((), ())  # pending, per seat
+    offer_at: tuple[int, int] = (-1, -1)  # plies at which each seat gets its offers
+    offer_rolls: tuple[int, ...] = ()
+    fog: tuple[SeatId, ...] = ()  # seats in the Fog
+    fog_since: int = -1  # plies when the Fog came
+    fog_board: tuple[int, ...] = ()  # the board as everyone last saw it before the Fog
 
 
 ActionKind = Literal[
     "move",
+    "metamorph",
     "play_card",
     "discard_card",
     "resign",
@@ -120,5 +164,5 @@ class Action:
     frm: int = -1
     to: int = -1
     promotion: str = ""
-    index: int = 0
+    index: int = 0  # a chaos card in my hand, or a Metamorfose offer
     elapsed_ms: int = 0  # set by the server from its own clock, never by a client
```

Apply to `backend/app/engine/events/catalog.py`:

```diff
diff --git a/backend/app/engine/events/catalog.py b/backend/app/engine/events/catalog.py
index 96a0969..01aeadc 100644
--- a/backend/app/engine/events/catalog.py
+++ b/backend/app/engine/events/catalog.py
@@ -63,6 +63,8 @@ class ActiveEvent:
 
 Hook = Callable[[Any, ActiveEvent, Mapping[str, Any]], Any]
 Resolver = Callable[[Rng], Mapping[str, Any]]
+# Draws public params that depend on the game when announced (e.g. empty squares for terrain).
+StateResolver = Callable[[Rng, Any], Mapping[str, Any]]
 # Effects are deterministic in (state, event): any randomness is drawn up front by a resolver.
 StateEffect = Callable[[Any, ActiveEvent], Any]
 CanPlay = Callable[[Any, SeatId], bool]
@@ -79,6 +81,7 @@ class ChaosCardDef:
     incompatible_with: frozenset[str] = frozenset()
     resolve: Resolver | None = None  # draws public params when announced ("events" stream)
     resolve_secret: Resolver | None = None  # draws hidden values when announced ("secret" stream)
+    resolve_on: StateResolver | None = None  # draws public params from the game state ("events")
     hooks: Mapping[str, Hook] = field(default_factory=dict)
     on_activate: StateEffect | None = None
     on_expire: StateEffect | None = None
```

Apply to `backend/app/engine/events/play.py`:

```diff
diff --git a/backend/app/engine/events/play.py b/backend/app/engine/events/play.py
index ef49dc0..2ef1601 100644
--- a/backend/app/engine/events/play.py
+++ b/backend/app/engine/events/play.py
@@ -64,5 +64,7 @@ def play_from_hand(
     if index not in allowed:
         raise EngineError("CARD_NOT_PLAYABLE", "that card cannot be played now")
     card_id, rest = remove_at(tuple(hand), index)
-    scheduler, announced = announce_played(scheduler, catalog.get(card_id), owner, rng, secret_rng)
+    scheduler, announced = announce_played(
+        scheduler, catalog.get(card_id), owner, rng, secret_rng, game_state
+    )
     return scheduler, rest, (Fact("card_played", {"seat": owner, "card_id": card_id}), announced)
```

Apply to `backend/app/engine/events/scheduler.py`:

```diff
diff --git a/backend/app/engine/events/scheduler.py b/backend/app/engine/events/scheduler.py
index 814324b..b0c69f8 100644
--- a/backend/app/engine/events/scheduler.py
+++ b/backend/app/engine/events/scheduler.py
@@ -70,11 +70,19 @@ def clock_hits(rng: Rng, quiet: int, steps: int = CLOCK_STEPS) -> bool:
 
 
 def _announce(
-    card: ChaosCardDef, owner: SeatId | None, rng: Rng, secret_rng: Rng | None
+    card: ChaosCardDef,
+    owner: SeatId | None,
+    rng: Rng,
+    secret_rng: Rng | None,
+    game_state: Any = None,
 ) -> ActiveEvent:
     """Public params come from ``rng`` (everything it yields is published); hidden values come
-    only from ``secret_rng``."""
+    only from ``secret_rng``. A card may also read the game it is announced in (``resolve_on``)."""
     params = dict(card.resolve(rng)) if card.resolve else {}
+    if card.resolve_on is not None:
+        if game_state is None:
+            raise ValueError(f"{card.id} reads the game: pass the game state")
+        params.update(card.resolve_on(rng, game_state))
     secret: dict[str, Any] = {}
     if card.resolve_secret is not None:
         if secret_rng is None:
@@ -93,6 +101,7 @@ def boundary(
     secret_rng: Rng | None = None,
     *,
     draw: bool = True,
+    game_state: Any = None,
 ) -> BoundaryResult:
     """Process one event-turn boundary.
 
@@ -141,7 +150,7 @@ def boundary(
     candidates = [card for card in fired if not conflicts(card, next_state, None)]
     if candidates:
         pick = candidates[rng.weighted_index([RARITY_WEIGHT[c.rarity] for c in candidates])]
-        event = _announce(pick, None, rng, secret_rng)
+        event = _announce(pick, None, rng, secret_rng, game_state)
         next_state = replace(next_state, pending=(*next_state.pending, event), quiet=0)
         out.append(
             Fact(
@@ -160,6 +169,7 @@ def announce_played(
     owner: SeatId,
     rng: Rng,
     secret_rng: Rng | None = None,
+    game_state: Any = None,
 ) -> tuple[SchedulerState, Fact]:
     """A player plays a chaos card from their hand: it is announced now and activates
     at the next boundary like any other event.
@@ -169,7 +179,7 @@ def announce_played(
     ``can_play``."""
     if conflicts(card, state, owner):
         raise EngineError("CARD_NOT_PLAYABLE", f"{card.id} conflicts with a current event")
-    event = _announce(card, owner, rng, secret_rng)
+    event = _announce(card, owner, rng, secret_rng, game_state)
     fact = Fact(
         "event_announced", {"card_id": card.id, "params": dict(event.params), "owner": owner}
     )
```

- [ ] **Step 4 (lead): The documents.**

Apply to `docs/superpowers/specs/2026-09-29-curinga-design.md`:

```diff
diff --git a/docs/superpowers/specs/2026-09-29-curinga-design.md b/docs/superpowers/specs/2026-09-29-curinga-design.md
index ac6bdae..76c048d 100644
--- a/docs/superpowers/specs/2026-09-29-curinga-design.md
+++ b/docs/superpowers/specs/2026-09-29-curinga-design.md
@@ -300,6 +300,8 @@ Os números finos (blinds, limites de mãos, eventos, bots e interface) estão e
 - Bots com personalidade: **A Rocha** (tight-passiva), **O Maníaco** (loose-agressivo), **O Pescador** (calling station), usando `RuleContext` para reagir aos eventos.
 
 ### 7.3 Xadrez (F3, resumo; números finos na spec da F3)
+Os números finos estão em `docs/superpowers/specs/2026-10-08-f3-chess-design.md`, que muda quatro pontos deste resumo: a Névoa esconde **todas** as peças adversárias; na Metamorfose sorteada os dois jogadores escolhem, cada um na sua vez (jogada da mão, só o dono); toda transformação e a volta dela acontecem no início da vez do adversário do dono (a regra de ouro: o caos nunca cria posição ilegal); e a Mutação dura 6 turnos.
+
 - **Motor próprio**: gerador de lances com todas as regras (roque, en passant, promoção, xeque, mate, afogamento, repetição tripla, 50 lances). **IA minimax + alpha-beta** com avaliação ciente de terreno e eventos. O **python-chess** entra só como oráculo de **perft** nos testes do modo clássico (100% de igualdade).
 - **Lava** (4 turnos):
   - Aparece em 4 casas **vazias** das fileiras 3–6. Atravessar a lava não faz nada.
```

- [ ] **Step 5: Run the same tests and watch them pass.**

Expected (backend): 55 passed.

- [ ] **Step 6: The gate.**

```bash
cd backend && uv run pytest -q && uv run pytest -q -m "rooms or slow" -n auto \
  && uv run mypy --strict app && uv run ruff check && uv run ruff format --check \
  && uv run lint-imports && uv run alembic check
```

- [ ] **Step 7: Commit and open the PR.**

`pr.md` holds the commit's body, the Review Focus items the task closes and the gate's results.

```bash
git add -A backend docs
git status --short  # nothing else, never .claude/settings.json
git commit -F - <<'EOF'
feat(chess): Lava, Ice, Role swap, Fog, Mutation and Metamorphosis under one golden rule: the chaos never leaves the side not to move in check

In the Fog a seat sees only its own pieces, and nothing else in its view tells what the other
side did: not the opening its hidden move reached, not which of my moves capture, not whom my own
moves check or fork. The end of the match lifts it.
EOF
git push -u origin feat/f3-chess-events
gh pr create --title "$(git log -1 --format=%s)" --body-file pr.md
```


---

### Task 6: Our own chess AI

**Branch:** `feat/f3-chess-ai` · **Owner:** engine-coder; the CI step and the slow marker (platform-coder); `CLAUDE.md` (lead) · **PR:** `feat(chess): our own chess brain: the opening book, then minimax with alpha-beta under a budget of positions, a quiescence that sees mates, the Lava's cost, repetitions as draws and three levels`

Spec F3 §6.2 and §6.3. The bot reads only its view and plays the book while the position is in it. Out of the book it runs a minimax with alpha-beta under a budget of positions (decision 7), with iterative deepening and a quiescence that searches every evasion when in check. The evaluation weighs material by atoms (a grafted knight is worth what its moves make it), piece-square tables (the king's own table for the endgame), most of what stands on Lava as lost, and a mop-up term. The search opens the terrain announced for the next boundary and charges for landing on Lava, and positions the game already had score as draws. The bot also tries each Metamorfose offer with a search, plays a chaos card when it helps the side that is behind, and discards its oldest card. The view now carries the rest of the FEN for bots and engines; in the Fog only my side's castling rights, and no en passant square or 50-move count (RF-1). The 100 games against a random mover move to the `slow` marker (decision 8).

**Files:**
- Create: `backend/app/engine/bots/chess.py`, `backend/app/engine/bots/chess_eval.py`, `backend/app/engine/bots/chess_search.py`
- Modify: `.github/workflows/backend.yml`, `CLAUDE.md`, `backend/app/engine/chess/movegen.py`, `backend/app/engine/chess/rules.py`, `backend/pyproject.toml`
- Test: `backend/tests/unit/engine/test_chess_bot.py`, `backend/tests/unit/engine/test_chess_events.py`, `backend/tests/unit/engine/test_chess_movegen.py`

**Interfaces:**
- Consumes: the view of Tasks 4 and 5; `book_moves()`; the generator (`pseudo_moves`, `make`, `is_legal`).
- Produces `app/engine/bots/chess.py`: `Level(budget, wobble, margin)`, `LEVELS`, `DEFAULT_LEVEL`, `position_from_view()`, `decide(view, level, rng)`; `chess_search.py`: `Searcher(budget, pending, exact, seen)`, `Pending`, `Seen`, `MATE`; `chess_eval.py`: `evaluate()`; `movegen.pseudo_captures()`; the view's `castling`, `ep`, `halfmove`, `fullmove`.

- [ ] **Step 1: Write the failing tests.**

Create `backend/tests/unit/engine/test_chess_bot.py` (the whole file):

```python
"""The chess bot's own brain (spec F3 §6): it mates, keeps off the Lava, stays in its budget, plays
the book, reads the Fog's memory, decides the same from the same view and beats a random mover."""

from __future__ import annotations

from dataclasses import replace

import pytest

from app.engine.bots.chess import LEVELS, decide, position_from_view
from app.engine.bots.chess_search import Pending, Searcher
from app.engine.chess.board import WHITE, Position, from_fen, square, square_name
from app.engine.chess.events import FOG
from app.engine.chess.movegen import Move, in_check, legal_moves, make
from app.engine.chess.openings import book_moves
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, Phase
from app.engine.core.rng import Rng
from tests.unit.engine.chess_helpers import position
from tests.unit.engine.test_chess_events import announce, play

R = ChessRules()


def rng(n: int = 0) -> Rng:
    return Rng.from_seed(bytes(16), f"bots:{n}")


def searched(pos: Position, budget: int = 5_000, pending: Pending | None = None) -> Move:
    move, _, _ = Searcher(budget, pending).best(pos, legal_moves(pos))
    return move


def uci(move: Move) -> str:
    return square_name(move.frm) + square_name(move.to) + move.promotion


def mated(pos: Position) -> bool:
    return in_check(pos) and not legal_moves(pos)


def forces_mate_in_two(pos: Position, move: Move) -> bool:
    child = make(pos, move)
    replies = legal_moves(child)
    return bool(replies) and all(
        any(mated(make(make(child, r), m)) for m in legal_moves(make(child, r))) for r in replies
    )


# Combined pieces (Chanceler c = rook + knight, Arcebispo a = bishop + knight) mate with both atoms.
MATES_IN_ONE = {
    "back rank": position("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1"),
    "Arcebispo, smothered": position("6rk/6pp/8/8/8/8/8/6K1 w - - 0 1", e5=(WHITE, "a")),
    "Chanceler, a jump into a rook's check": position(
        "2k5/8/1K6/8/8/8/8/8 w - - 0 1", e6=(WHITE, "c")
    ),
}
MATES_IN_TWO = {
    "queen sacrifice": position("r1b2k1r/ppp1bppp/8/1B1Q4/5q2/2P5/PPP2PPP/R3R1K1 w - - 1 1"),
    "Chanceler": position("2k5/8/3K4/8/8/8/8/8 w - - 0 1", a1=(WHITE, "c")),
    "Arcebispo": position("1k6/8/K7/8/8/8/8/8 w - - 0 1", g8=(WHITE, "a")),
}


@pytest.mark.parametrize("name", MATES_IN_ONE)
def test_it_mates_in_one(name: str) -> None:
    pos = MATES_IN_ONE[name]
    assert mated(make(pos, searched(pos)))


@pytest.mark.parametrize("name", MATES_IN_TWO)
def test_it_mates_in_two(name: str) -> None:
    pos = MATES_IN_TWO[name]
    assert not any(mated(make(pos, m)) for m in legal_moves(pos))  # no shortcut in one
    assert forces_mate_in_two(pos, searched(pos, LEVELS["strong"].budget))


QUIET = "4k3/pppppppp/8/8/3N4/8/PPPPPPPP/4K3 w - - 0 1"


def test_it_takes_a_piece_off_a_square_where_the_lava_opens_next_turn() -> None:
    pos = from_fen(QUIET)
    assert searched(pos).frm != square("d4")  # left alone, the knight stays in the centre
    assert searched(pos, pending=Pending(lava=frozenset({square("d4")}))).frm == square("d4")


def test_stepping_onto_the_lava_weighs_against_a_move() -> None:
    develop = from_fen("4k3/pppppppp/8/8/8/8/PPPPPPPP/1N2K3 w - - 0 1")
    assert uci(searched(develop)) == "b1c3"
    lava = frozenset({square("c3"), square("a3")})
    assert searched(replace(develop, lava=lava)).lands not in lava


def test_the_search_never_goes_past_its_budget() -> None:
    pos = from_fen(QUIET)
    for budget in (300, 1_000, 5_000):
        searcher = Searcher(budget)
        searcher.best(pos, legal_moves(pos))
        assert searcher.nodes <= budget + 1  # the node that finds the budget spent stops it


def test_the_opening_comes_from_the_book() -> None:
    state = R.setup(ChessConfig(white=0), bytes(16))
    view = R.view(state, 0)
    assert view["in_book"]
    payload = decide(view, "strong", rng())
    assert payload is not None
    assert payload["from"] + payload["to"] in book_moves(state.pos)


def test_the_same_view_and_stream_give_the_same_decision() -> None:
    state = play(R.setup(ChessConfig(white=0), bytes(16)), "a2a3 h7h6 h2h3 a7a6")  # out of the book
    view = R.view(state, 0)
    assert not view["in_book"]
    assert decide(view, "club", rng(3)) == decide(view, "club", rng(3))


def test_in_the_fog_the_bot_plays_against_the_pieces_it_remembers() -> None:
    state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG)
    state = play(state, "e2e4 e7e5 g1f3")
    view = R.view(state, 1)
    assert not any(ch.isupper() for ch in view["board"])
    pos = position_from_view(view)
    assert pos.board[square("g1")] and pos.board[square("e4")]  # remembered where they were seen
    payload = decide(view, "club", rng())
    assert payload is not None
    allowed = {(m["from"], m["to"]) for m in view["you"]["moves"]}
    assert (payload["from"], payload["to"]) in allowed


def test_a_bot_with_nothing_to_decide_sends_nothing() -> None:
    state = R.setup(ChessConfig(white=0), bytes(16))
    assert decide(R.view(state, 1), "club", rng()) is None


def test_a_beginner_s_slip_is_one_of_the_four_best_moves_and_never_far_below_the_best() -> None:
    state = play(R.setup(ChessConfig(white=0), bytes(16)), "a2a3 h7h6 h2h3 a7a6")
    view = R.view(state, 0)
    level = LEVELS["beginner"]
    pos = position_from_view(view)
    _, best, ranked = Searcher(level.budget, exact=True).best(pos, legal_moves(pos))
    near = {uci(m) for m, score in ranked[:4] if score >= best - level.margin}
    played = set()
    for n in range(60):
        payload = decide(view, "beginner", rng(n))
        assert payload is not None
        played.add(payload["from"] + payload["to"])
    assert played <= near and len(played) > 1  # it slips sometimes, never further


def play_against_random(bot: int, n: int) -> tuple[int, ...] | None:
    """One game: the bot on ``bot`` at the beginner's budget, the other seat moving at random."""
    state = R.setup(ChessConfig(white=0, clock_ms=0), n.to_bytes(16, "big"))
    mine, theirs = rng(n), Rng.from_seed(bytes(16), f"random:{n}")
    while state.phase is Phase.PLAYING:
        seat = R.seat_to_move(state)
        view = R.view(state, seat)
        if seat == bot:
            payload = decide(view, "beginner", mine)
            assert payload is not None
            frm, to, promotion = payload["from"], payload["to"], payload["promotion"] or ""
        else:
            move = view["you"]["moves"][theirs.randbelow(len(view["you"]["moves"]))]
            frm, to, promotion = move["from"], move["to"], move["promotion"] or ""
        state = R.apply(state, Action("move", seat, square(frm), square(to), promotion)).state
    return state.result.winners if state.result else None


@pytest.mark.slow
@pytest.mark.parametrize("batch", range(10))
def test_the_search_beats_a_random_mover_in_every_one_of_100_games(
    batch: int, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Spec F3 §9, in ten batches of ten games (they run side by side in CI). The search at the
    beginner's budget, without the beginner's slips; seats alternate, so it plays white in half."""
    monkeypatch.setitem(LEVELS, "beginner", replace(LEVELS["beginner"], wobble=0))
    games = range(batch * 10, batch * 10 + 10)
    assert [n for n in games if play_against_random(n % 2, n) != (n % 2,)] == []
```

Apply to `backend/tests/unit/engine/test_chess_events.py`:

```diff
diff --git a/backend/tests/unit/engine/test_chess_events.py b/backend/tests/unit/engine/test_chess_events.py
index a91d0a6..e8acbf2 100644
--- a/backend/tests/unit/engine/test_chess_events.py
+++ b/backend/tests/unit/engine/test_chess_events.py
@@ -214,16 +214,19 @@ def test_in_the_fog_each_side_sees_only_its_own_pieces_and_moves() -> None:
 
 
 def test_the_fog_leaks_nothing_beyond_my_legal_moves() -> None:
-    """Spec F3 §4.7 and §11.3: in the Fog my view does not tell the opening the other side's
-    hidden move reached, which of my moves capture, nor whom my own moves check or fork."""
+    """Spec F3 §4.7 and §11.3: in the Fog my view does not tell the other side's castling rights,
+    the en passant square or the 50-move count its hidden move left, the opening that move
+    reached, which of my moves capture, nor whom my own moves check or fork."""
     state = announce(R.setup(ChessConfig(white=0), bytes(16)), FOG)
     state = play(state, "e2e4 e7e5 d2d4")  # the Fog comes, then a hidden double step
     black = R.view(state, 1)
+    assert black["castling"] == "kq" and black["ep"] is None and black["halfmove"] is None
     assert black["opening"] is None and black["in_book"] is False
     assert not any(m["capture"] for m in black["you"]["moves"])  # e5xd4 is there, unmarked
     checked = play(announce(R.setup(ChessConfig(white=0), bytes(16)), FOG), "e2e4 f7f6 d1h5")
     mine = R.view(checked, 0)["history"][-1]  # Qh5+ forks the hidden king and h7
     assert mine["to"] == "h5" and mine["check"] is False and mine["fork"] == []
+    assert R.view(checked, 0)["castling"] == "KQ"
 
 
 def test_the_fog_lifts_when_the_match_ends() -> None:
@@ -233,7 +236,7 @@ def test_the_fog_lifts_when_the_match_ends() -> None:
     assert over.fog == (0, 1)  # it never expired, yet the end shows everything
     white = R.view(over, 0)
     assert white["board"][:8] == "rnbqkbnr" and white["history"][-1]["check"] is True
-    assert white["opening"] is not None
+    assert white["opening"] is not None and white["halfmove"] == 1
 
 
 def test_a_fog_played_from_a_hand_blinds_only_the_opponent() -> None:
```

Apply to `backend/tests/unit/engine/test_chess_movegen.py`:

```diff
diff --git a/backend/tests/unit/engine/test_chess_movegen.py b/backend/tests/unit/engine/test_chess_movegen.py
index df07709..74926ae 100644
--- a/backend/tests/unit/engine/test_chess_movegen.py
+++ b/backend/tests/unit/engine/test_chess_movegen.py
@@ -5,7 +5,15 @@ from __future__ import annotations
 
 from dataclasses import replace
 
-from app.engine.chess.board import BLACK, MUTANT_PROMOTIONS, WHITE, kind_of, square, start
+from app.engine.chess.board import (
+    BLACK,
+    MUTANT_PROMOTIONS,
+    WHITE,
+    from_fen,
+    kind_of,
+    square,
+    start,
+)
 from app.engine.chess.endings import can_mate, insufficient
 from app.engine.chess.movegen import (
     CAPTURE,
@@ -15,6 +23,8 @@ from app.engine.chess.movegen import (
     in_check,
     legal_moves,
     make,
+    pseudo_captures,
+    pseudo_moves,
 )
 from tests.unit.engine.chess_helpers import KINGS_ONLY, position, targets
 
@@ -160,3 +170,16 @@ def test_can_mate_needs_more_than_a_lone_minor() -> None:
     assert not can_mate(board, WHITE) and not can_mate(board, BLACK)
     rooked = position("k7/r7/8/8/8/8/8/7K w - - 0 1").board
     assert can_mate(rooked, BLACK) and not can_mate(rooked, WHITE)
+
+
+def test_the_capture_generator_lists_exactly_the_captures_and_promotions() -> None:
+    for fen in (
+        "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1",
+        "r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1",
+        "rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8",
+    ):
+        pos = from_fen(fen)
+        wanted = {m for m in pseudo_moves(pos) if m.flags & CAPTURE or m.promotion}
+        assert set(pseudo_captures(pos)) == wanted
+    iced = position(KINGS_ONLY.replace("7K", "R6K"), ice="a4", a4=(BLACK, "n"))
+    assert {m.lands for m in pseudo_captures(iced)} == {square("a5")}
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd backend && uv run pytest -q tests/unit/engine/test_chess_bot.py tests/unit/engine/test_chess_events.py tests/unit/engine/test_chess_movegen.py
```

Expected: 2 errors. They fail because the new code is not there yet: `ImportError: cannot import name 'pseudo_captures' from 'app.engine.chess.movegen' (/home/gabhriel/projects/game/.worktrees/f3-plancap/backend/app/engine/chess/movegen.py)`; `ModuleNotFoundError: No module named 'app.engine.bots.chess'`.

- `ERROR tests/unit/engine/test_chess_bot.py`
- `ERROR tests/unit/engine/test_chess_movegen.py`

- [ ] **Step 3: The engine.**

Create `backend/app/engine/bots/chess.py` (the whole file):

```python
"""The chess bot's own brain (spec F3 §6): the opening book, then the minimax search, plus the
choices around a move (Metamorfose offers, chaos cards, discards). Stockfish, which plays the
clean positions, is the service's job (it is I/O); this module stays pure.

The bot reads only its seat's ``view``. In the Fog it searches its own pieces plus the other
side's as it last saw them (``memory``), the same picture a human keeps in mind.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import Any

from app.engine.bots.chess_eval import evaluate
from app.engine.bots.chess_search import Pending, Searcher, Seen
from app.engine.chess.board import (
    BISHOP,
    BK,
    BLACK,
    BQ,
    KNIGHT,
    MUTANT_PROMOTIONS,
    ROOK,
    STANDARD_PROMOTIONS,
    WHITE,
    WK,
    WQ,
    Position,
    find_kings,
    piece,
    square,
    square_name,
)
from app.engine.chess.events import FOG, ICE, LAVA, METAMORPHOSIS, MUTATION, ROLE_SWAP
from app.engine.chess.movegen import Move, legal_moves, move_from_uci, pseudo_moves
from app.engine.chess.openings import book_moves
from app.engine.core.rng import Rng

Payload = dict[str, Any]


@dataclass(frozen=True, slots=True)
class Level:
    budget: int  # positions the search may visit for one move
    wobble: int  # chance in 100 of playing one of the near-best moves instead of the best
    margin: int = 150  # how far below the best a "near-best" move may be, in centipawns


# Budgets measured on the development machine (about 9,000 positions a second): the strong
# level fits in about 2 s. The calibration script (scripts/calibrate_chess.py) tunes them against
# Stockfish's levels.
LEVELS = {
    "beginner": Level(budget=600, wobble=35),
    "club": Level(budget=5_000, wobble=0),
    "strong": Level(budget=16_000, wobble=0),
}
DEFAULT_LEVEL = "club"
START_BOARD = "rnbqkbnrpppppppp" + "." * 32 + "PPPPPPPPRNBQKBNR"
_RIGHTS = {"K": WK, "Q": WQ, "k": BK, "q": BQ}
_ATOMS = {"n": KNIGHT, "b": BISHOP, "r": ROOK}


def position_from_view(view: dict[str, Any]) -> Position:
    """The position as this seat knows it (with its memory of the other side in the Fog)."""
    me = view["you"]
    color = WHITE if me["color"] == "white" else BLACK
    memory: str | None = me.get("memory")
    board: list[int] = []
    for i, ch in enumerate(view["board"]):
        if ch == "." and memory and memory[i] != ".":
            remembered = WHITE if memory[i].isupper() else BLACK
            if remembered != color:
                ch = memory[i]
        board.append(0 if ch == "." else piece(WHITE if ch.isupper() else BLACK, ch.lower()))
    for graft in view["marks"]["grafts"]:
        sq = square(graft["square"])
        extra = sum(_ATOMS[letter] for letter in graft["extra"])
        p = board[sq]
        board[sq] = piece(WHITE if (p >> 1) & 1 == WHITE else BLACK, _kind(p), 0, extra)
    cells = tuple(board)
    terrain = view["terrain"]
    promotions = [STANDARD_PROMOTIONS, STANDARD_PROMOTIONS]
    promotions[color] = me["promotions"]
    for event in view["events"]["active"]:
        if event["id"] == MUTATION and event["owner"] != me["seat"]:
            promotions[1 - color] = MUTANT_PROMOTIONS
    return Position(
        board=cells,
        turn=color,
        castling=sum(_RIGHTS[c] for c in view["castling"]),
        ep=square(view["ep"]) if view["ep"] else -1,
        halfmove=view["halfmove"] or 0,  # None in the Fog
        fullmove=view["fullmove"],
        kings=find_kings(cells),
        ice=frozenset(square(s) for s in terrain["ice"]),
        lava=frozenset(square(s) for s in terrain["lava"]),
        promotions=(promotions[0], promotions[1]),
    )


def _kind(p: int) -> str:
    return "pnbrqkca"[(p >> 2) & 7]


def _board(text: str) -> tuple[int, ...]:
    return tuple(
        0 if ch == "." else piece(WHITE if ch.isupper() else BLACK, ch.lower()) for ch in text
    )


def _seen(view: dict[str, Any]) -> Seen:
    """The positions the game already had, as this seat saw them (moves hidden by the Fog left out),
    with the side to move after each one."""
    seen = {(_board(START_BOARD), WHITE)}
    for entry in view["history"]:
        if entry.get("board"):
            seen.add((_board(entry["board"]), BLACK if entry["color"] == "white" else WHITE))
    return frozenset(seen)


def _pending(view: dict[str, Any]) -> Pending | None:
    announced = view["terrain"]["announced"]
    if not announced["lava"] and not announced["ice"]:
        return None
    return Pending(
        lava=frozenset(square(s) for s in announced["lava"]),
        ice=frozenset(square(s) for s in announced["ice"]),
    )


def _roots(view: dict[str, Any], pos: Position) -> list[Move]:
    """The server's legal moves, as moves of our picture of the position."""
    ours = {(m.frm, m.to, m.promotion): m for m in pseudo_moves(pos)}
    out: list[Move] = []
    for m in view["you"]["moves"]:
        key = (square(m["from"]), square(m["to"]), m["promotion"] or "")
        out.append(
            ours.get(key) or move_from_uci(pos, m["from"] + m["to"] + (m["promotion"] or ""))
        )
    return out


def _payload(move: Move) -> Payload:
    return {
        "kind": "move",
        "from": square_name(move.frm),
        "to": square_name(move.to),
        "promotion": move.promotion or None,
    }


def _book(view: dict[str, Any], pos: Position, rng: Rng) -> Move | None:
    if not view["in_book"]:
        return None
    allowed = {m["from"] + m["to"] + (m["promotion"] or "") for m in view["you"]["moves"]}
    options = [text for text in book_moves(pos) if text in allowed]
    if not options:
        return None
    return move_from_uci(pos, options[rng.randbelow(len(options))])


def choose_move(view: dict[str, Any], level: str, rng: Rng) -> Move:
    """The book move if there is one, otherwise the search's (a beginner sometimes slips)."""
    pos = position_from_view(view)
    book = _book(view, pos, rng)
    if book is not None:
        return book
    spec = LEVELS.get(level, LEVELS[DEFAULT_LEVEL])
    searcher = Searcher(spec.budget, _pending(view), exact=spec.wobble > 0, seen=_seen(view))
    move, score, ranked = searcher.best(pos, _roots(view, pos))
    if spec.wobble and rng.randbelow(100) < spec.wobble:
        near = [m for m, s in ranked[:4] if s >= score - spec.margin]
        move = near[rng.randbelow(len(near))]
    return move


def _choose_offer(view: dict[str, Any], level: str) -> int:
    """Each offer is tried on the board and searched; the best one wins."""
    pos = position_from_view(view)
    offers = view["you"]["offers"]
    budget = max(200, LEVELS.get(level, LEVELS[DEFAULT_LEVEL]).budget // max(1, len(offers)))
    best, best_score = 0, -(10**9)
    for i, offer in enumerate(offers):
        sq = square(offer["square"])
        extra = sum(_ATOMS[letter] for letter in offer["extra"])
        board = list(pos.board)
        board[sq] = piece(pos.turn, offer["to"], 0, extra)
        trial = replace(pos, board=tuple(board))
        moves = legal_moves(trial)
        if not moves:
            continue
        _, score, _ = Searcher(budget, _pending(view)).best(trial, moves)
        if score > best_score:
            best, best_score = i, score
    return best


def _card_to_play(view: dict[str, Any], pos: Position, rng: Rng) -> int | None:
    """Card by card heuristics: chaos helps the side that is behind."""
    me = view["you"]
    standing = evaluate(pos)
    pawns_near = any(
        ch == ("P" if pos.turn == WHITE else "p")
        and (i // 8 in (1, 2) if pos.turn == WHITE else i // 8 in (5, 6))
        for i, ch in enumerate(view["board"])
    )
    for index in me["playable_cards"]:
        card = me["chaos_hand"][index]
        if (
            (card == FOG and standing < -150)
            or (card in (LAVA, ICE) and rng.randbelow(100) < 25)
            or (card == MUTATION and pawns_near)
            or (card == METAMORPHOSIS and standing < 0)
            or (card == ROLE_SWAP and standing < -300)
        ):
            return int(index)
    return None


def decide(view: dict[str, Any], level: str | None, rng: Rng) -> Payload | None:
    """What the bot sends, as a client would (or None when nothing is pending for it)."""
    me = view.get("you")
    if not me or not me["legal"]:
        return None
    legal: list[str] = me["legal"]
    name = level or DEFAULT_LEVEL
    if "discard_card" in legal:
        return {"kind": "discard_card", "index": 0}
    if "metamorph" in legal:
        return {"kind": "metamorph", "index": _choose_offer(view, name)}
    if "move" not in legal:
        return None
    pos = position_from_view(view)
    if "play_card" in legal:
        index = _card_to_play(view, pos, rng)
        if index is not None:
            return {"kind": "play_card", "index": index}
    return _payload(choose_move(view, name, rng))
```

Create `backend/app/engine/bots/chess_eval.py` (the whole file):

```python
"""Static evaluation for the chess search (spec F3 §6.2): material by movement atoms, piece-square
tables, and what the chaos changes. Scores are centipawns from the side to move's point of view."""

from __future__ import annotations

from functools import cache

from app.engine.chess.board import (
    BISHOP,
    KING,
    KNIGHT,
    PAWN,
    ROOK,
    WHITE,
    Position,
    atoms_of,
)

# Material by atoms, so a grafted knight is worth what its moves make it (a knight + bishop is an
# Archbishop). Chancellor and Archbishop sit between the rook and the queen.
ATOM_VALUE = {
    PAWN: 100,
    KNIGHT: 320,
    BISHOP: 330,
    ROOK: 500,
    BISHOP | ROOK: 900,
    ROOK | KNIGHT: 850,
    BISHOP | KNIGHT: 800,
    KING: 0,
}
LAVA_RISK = 0.6  # a piece standing on the Lava is mostly lost
ENDGAME_MATERIAL = 2600  # pieces (not pawns) on the board below which kings walk to the centre
MOP_UP_MARGIN = 300  # in an endgame this far ahead, the stronger side herds the other king

# Piece-square tables (Michniewski's simplified evaluation), a8 first, from white's side.
_PAWN = (
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
)  # fmt: skip
_KNIGHT = (
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
)  # fmt: skip
_BISHOP = (
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
)  # fmt: skip
_ROOK = (
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0,
)  # fmt: skip
_QUEEN = (
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
)  # fmt: skip
_KING_MIDDLE = (
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
)  # fmt: skip
_KING_END = (
    -50, -40, -30, -20, -20, -30, -40, -50,
    -30, -20, -10, 0, 0, -10, -20, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -30, 0, 0, 0, 0, -30, -30,
    -50, -30, -30, -30, -30, -30, -30, -50,
)  # fmt: skip


def _table(atoms: int) -> tuple[int, ...]:
    if atoms & PAWN:
        return _PAWN
    if atoms & KING:
        return _KING_MIDDLE
    if atoms & KNIGHT and atoms & (ROOK | BISHOP):
        return _KNIGHT  # combined pieces want the centre like a knight
    if atoms & BISHOP and atoms & ROOK:
        return _QUEEN
    if atoms & ROOK:
        return _ROOK
    if atoms & BISHOP:
        return _BISHOP
    return _KNIGHT


def value(p: int) -> int:
    return ATOM_VALUE.get(atoms_of(p), 900)


@cache
def _info(shape: int) -> tuple[int, tuple[int, ...], bool, bool]:
    """(value, table, is king, is pawn) of a piece's shape, computed once per shape."""
    atoms = atoms_of(shape)
    return ATOM_VALUE.get(atoms, 900), _table(atoms), bool(atoms & KING), bool(atoms & PAWN)


def evaluate(pos: Position) -> int:
    """Material and placement for both sides, minus most of what stands on the Lava."""
    board, lava = pos.board, pos.lava
    total = heavy = 0
    material = [0, 0]  # white, black
    kings: list[tuple[int, int]] = []
    for sq, p in enumerate(board):
        if not p:
            continue
        worth, table, king, pawn = _info(p & 0x3FF)
        if king:
            kings.append((sq, p))
            continue
        if not pawn:
            heavy += worth
        black = p & 2
        material[1 if black else 0] += worth
        w = worth + table[sq ^ 56 if black else sq]
        if lava and sq in lava:
            w -= int(worth * LAVA_RISK)
        total += -w if black else w
    kings_table = _KING_END if heavy <= ENDGAME_MATERIAL else _KING_MIDDLE
    for sq, p in kings:
        total += -kings_table[sq ^ 56] if p & 2 else kings_table[sq]
    lead = material[0] - material[1]
    if heavy <= ENDGAME_MATERIAL and abs(lead) >= MOP_UP_MARGIN and len(kings) == 2:
        total += _mop_up(kings, white_leads=lead > 0)
    return total if pos.turn == WHITE else -total


def _mop_up(kings: list[tuple[int, int]], *, white_leads: bool) -> int:
    """The side ahead drives the other king to the edge and walks its own king up to it, the way a
    lone king is mated; the search alone would not see that far."""
    white = next(sq for sq, p in kings if not p & 2)
    black = next(sq for sq, p in kings if p & 2)
    loser = black if white_leads else white
    edge = max(3 - loser % 8, loser % 8 - 4) + max(3 - loser // 8, loser // 8 - 4)
    near = abs(white % 8 - black % 8) + abs(white // 8 - black // 8)
    bonus = 10 * edge + 4 * (14 - near)
    return bonus if white_leads else -bonus
```

Create `backend/app/engine/bots/chess_search.py` (the whole file):

```python
"""Minimax with alpha-beta pruning for chess with chaos (spec F3 §6.1).

Iterative deepening under a budget of positions (the engine reads no clock, so the budget is what
bounds the time); quiescence on captures so a search never stops in the middle of an exchange;
moves ordered by the transposition table's best move, then valuable captures, then killer moves.
The search uses the engine's own move generator, so the Ice's slides and the Lava's rule for the
king hold inside it. An announced terrain opens when the search crosses the next boundary.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, replace

from app.engine.bots.chess_eval import evaluate, value
from app.engine.chess.board import BLACK, Position
from app.engine.chess.movegen import (
    CAPTURE,
    Move,
    in_check,
    is_legal,
    make,
    pseudo_captures,
    pseudo_moves,
)

MATE = 100_000
EXACT, LOWER, UPPER = 0, 1, 2  # what a stored score is: the value, or a bound on it
MAX_DEPTH = 8
QUIESCENCE_DEPTH = 6
LAVA_STEP = 40  # landing on the Lava costs a tempo: the piece must leave it next turn

TTKey = tuple[object, ...]
Seen = frozenset[
    tuple[tuple[int, ...], int]
]  # (board, side to move) of the game's earlier positions


class _OutOfBudget(Exception):
    pass


@dataclass(frozen=True, slots=True)
class Pending:
    """What opens at the next boundary (after black's next move), as far as the search knows."""

    lava: frozenset[int] = frozenset()
    ice: frozenset[int] = frozenset()


def _key(pos: Position) -> TTKey:
    return (pos.board, pos.turn, pos.castling, pos.ep, pos.lava, pos.ice)


class Searcher:
    def __init__(
        self,
        budget: int,
        pending: Pending | None = None,
        *,
        exact: bool = False,
        seen: Seen = frozenset(),
    ) -> None:
        self.budget = budget
        self.pending = pending
        # A position the game already had, or one earlier on the line being searched, is a draw:
        # a side that is ahead looks for another way instead of walking into a repetition.
        self.seen = seen
        self.path: set[tuple[tuple[int, ...], int]] = set()
        # Exact scores for every root move (a full window each), not just for the best: a beginner
        # who picks among the near-best moves needs to know how far below the best each one is.
        self.exact = exact
        self.nodes = 0
        self.table: dict[TTKey, tuple[int, int, int, Move | None]] = {}
        self.killers: dict[int, Move] = {}

    # ---------------------------------------------------------------- the root
    def best(
        self, pos: Position, roots: Sequence[Move]
    ) -> tuple[Move, int, list[tuple[Move, int]]]:
        """The best of ``roots`` (the moves the server allows) and the last full iteration's score
        for each root, best first."""
        if not roots:
            raise ValueError("no move to choose from")
        ranked: list[tuple[Move, int]] = [(m, 0) for m in roots]
        for depth in range(1, MAX_DEPTH + 1):
            try:
                ranked = self._root(pos, [m for m, _ in ranked], depth)
            except _OutOfBudget:
                break
            if abs(ranked[0][1]) >= MATE - MAX_DEPTH * 2:
                break
        move, score = ranked[0]
        return move, score, ranked

    def _root(self, pos: Position, roots: Sequence[Move], depth: int) -> list[tuple[Move, int]]:
        scored: list[tuple[Move, int]] = []
        alpha = -MATE * 2
        for move in roots:
            child, pending = self._child(pos, move, self.pending)
            window = -MATE * 2 if self.exact else alpha
            score = -self._alphabeta(child, depth - 1, -MATE * 2, -window, 1, pending)
            score -= _stepped(pos, move)
            scored.append((move, score))
            alpha = max(alpha, score)
        scored.sort(key=lambda item: -item[1])
        return scored

    # ------------------------------------------------------------- the search
    def _child(
        self, pos: Position, move: Move, pending: Pending | None
    ) -> tuple[Position, Pending | None]:
        child = make(pos, move)
        if pending is not None and pos.turn == BLACK:  # the boundary: the terrain opens
            child = replace(child, lava=child.lava | pending.lava, ice=child.ice | pending.ice)
            pending = None
        return child, pending

    def _count(self) -> None:
        self.nodes += 1
        if self.nodes > self.budget:
            raise _OutOfBudget

    def _ordered(self, pos: Position, moves: list[Move], best: Move | None, ply: int) -> list[Move]:
        board = pos.board
        killer = self.killers.get(ply)

        def rank(m: Move) -> int:
            if m == best:
                return -1_000_000
            if m.flags & CAPTURE:
                victim = board[m.to]
                return -10 * (value(victim) if victim else 100) + value(board[m.frm]) // 10
            if m.promotion:
                return -5_000
            return -1 if m == killer else 0

        return sorted(moves, key=rank)

    def _alphabeta(
        self,
        pos: Position,
        depth: int,
        alpha: int,
        beta: int,
        ply: int,
        pending: Pending | None,
    ) -> int:
        repeat = (pos.board, pos.turn)
        if repeat in self.seen or repeat in self.path:
            return 0
        if depth <= 0:
            return self._quiesce(pos, alpha, beta, QUIESCENCE_DEPTH, ply)
        self._count()
        self.path.add(repeat)
        try:
            return self._node(pos, depth, alpha, beta, ply, pending)
        finally:
            self.path.discard(repeat)

    def _node(
        self,
        pos: Position,
        depth: int,
        alpha: int,
        beta: int,
        ply: int,
        pending: Pending | None,
    ) -> int:
        key = _key(pos)
        entry = self.table.get(key)
        best_move: Move | None = None
        if entry is not None:
            stored_depth, stored_score, bound, best_move = entry
            if stored_depth >= depth and (
                bound == EXACT
                or (bound == LOWER and stored_score >= beta)
                or (bound == UPPER and stored_score <= alpha)
            ):
                return stored_score
        start_alpha = alpha
        legal = 0
        best_score = -MATE * 2
        for move in self._ordered(pos, pseudo_moves(pos), best_move, ply):
            child, child_pending = self._child(pos, move, pending)
            if not is_legal(pos, move, child):
                continue
            legal += 1
            score = -self._alphabeta(child, depth - 1, -beta, -alpha, ply + 1, child_pending)
            score -= _stepped(pos, move)
            if score > best_score:
                best_score, best_move = score, move
            alpha = max(alpha, score)
            if alpha >= beta:
                if not move.flags & CAPTURE:
                    self.killers[ply] = move
                break
        if legal == 0:
            return -MATE + ply if in_check(pos) else 0
        bound = UPPER if best_score <= start_alpha else LOWER if best_score >= beta else EXACT
        self.table[key] = (depth, best_score, bound, best_move)
        return best_score

    def _quiesce(self, pos: Position, alpha: int, beta: int, depth: int, ply: int) -> int:
        self._count()
        if in_check(pos):
            return self._evade(pos, alpha, beta, depth, ply)
        stand = evaluate(pos)
        if stand >= beta or depth == 0:
            return stand
        alpha = max(alpha, stand)
        captures = pseudo_captures(pos)
        for move in self._ordered(pos, captures, None, -1):
            child = make(pos, move)
            if not is_legal(pos, move, child):
                continue
            score = -self._quiesce(child, -beta, -alpha, depth - 1, ply + 1)
            if score >= beta:
                return score
            alpha = max(alpha, score)
        return alpha

    def _evade(self, pos: Position, alpha: int, beta: int, depth: int, ply: int) -> int:
        """In check there is no standing pat: every way out is searched, and none is a mate, so a
        mate at the horizon counts."""
        best = -MATE + ply
        for move in self._ordered(pos, pseudo_moves(pos), None, -1):
            child = make(pos, move)
            if not is_legal(pos, move, child):
                continue
            if depth == 0:
                return evaluate(pos)  # not mated; the quiescence stops here
            score = -self._quiesce(child, -beta, -alpha, depth - 1, ply + 1)
            if score >= beta:
                return score
            best = max(best, score)
            alpha = max(alpha, score)
        return best


def _stepped(pos: Position, move: Move) -> int:
    return LAVA_STEP if pos.lava and move.lands in pos.lava else 0
```

Apply to `backend/app/engine/chess/movegen.py`:

```diff
diff --git a/backend/app/engine/chess/movegen.py b/backend/app/engine/chess/movegen.py
index 85fe9be..1dde2eb 100644
--- a/backend/app/engine/chess/movegen.py
+++ b/backend/app/engine/chess/movegen.py
@@ -14,6 +14,7 @@ from app.engine.chess.board import (
     BK,
     BLACK,
     BQ,
+    KIND_ATOMS,
     KING,
     KNIGHT,
     PAWN,
@@ -92,30 +93,31 @@ _ROOK_KIND = 3 << 2
 def attacked(board: tuple[int, ...], sq: int, by: int) -> bool:
     """Is ``sq`` attacked by a piece of colour ``by``? Works for any combination of atoms."""
     mine = 1 | (by << 1)
+    atoms = KIND_ATOMS
     for t in KNIGHT_TARGETS[sq]:
         p = board[t]
-        if p & 3 == mine and atoms_of(p) & KNIGHT:
+        if p & 3 == mine and (atoms[(p >> 2) & 7] | (p >> 5)) & KNIGHT:
             return True
     for t in KING_TARGETS[sq]:
         p = board[t]
-        if p & 3 == mine and atoms_of(p) & KING:
+        if p & 3 == mine and (atoms[(p >> 2) & 7] | (p >> 5)) & KING:
             return True
     for t in PAWN_ATTACKS[1 - by][sq]:
         p = board[t]
-        if p & 3 == mine and atoms_of(p) & PAWN:
+        if p & 3 == mine and atoms[(p >> 2) & 7] & PAWN:
             return True
     for ray in DIAGONAL_RAYS[sq]:
         for t in ray:
             p = board[t]
             if p:
-                if p & 3 == mine and atoms_of(p) & BISHOP:
+                if p & 3 == mine and (atoms[(p >> 2) & 7] | (p >> 5)) & BISHOP:
                     return True
                 break
     for ray in ORTHOGONAL_RAYS[sq]:
         for t in ray:
             p = board[t]
             if p:
-                if p & 3 == mine and atoms_of(p) & ROOK:
+                if p & 3 == mine and (atoms[(p >> 2) & 7] | (p >> 5)) & ROOK:
                     return True
                 break
     return False
@@ -169,25 +171,36 @@ def slide(pos: Position, frm: int, to: int, jump: bool) -> int:
 
 
 def pseudo_moves(pos: Position) -> list[Move]:
+    """Every move by the pieces' atoms, legal or not (the search's hot path: without Ice on the
+    board a move lands where it is played, so it skips the slide)."""
     board, me = pos.board, pos.turn
     mine = 1 | (me << 1)
+    ice = pos.ice
     out: list[Move] = []
+    append = out.append
     for sq, p in enumerate(board):
         if p & 3 != mine:
             continue
-        atoms = atoms_of(p)
+        atoms = KIND_ATOMS[(p >> 2) & 7] | ((p >> 5) & 31)
         if atoms & PAWN:
             _pawn_moves(pos, sq, out)
         if atoms & KNIGHT:
             for t in KNIGHT_TARGETS[sq]:
                 q = board[t]
                 if q & 3 != mine:
-                    _add(pos, out, sq, t, CAPTURE if q else 0, jump=True)
+                    flags = (CAPTURE if q else 0) | JUMP
+                    if ice:
+                        _add(pos, out, sq, t, flags, jump=True)
+                    else:
+                        append(Move(sq, t, t, "", flags))
         if atoms & KING:
             for t in KING_TARGETS[sq]:
                 q = board[t]
                 if q & 3 != mine:
-                    _add(pos, out, sq, t, CAPTURE if q else 0, jump=False)
+                    if ice:
+                        _add(pos, out, sq, t, CAPTURE if q else 0, jump=False)
+                    else:
+                        append(Move(sq, t, t, "", CAPTURE if q else 0))
             if p & 0x1C == _KING_KIND:
                 _castles(pos, sq, out)
         if atoms & BISHOP:
@@ -197,6 +210,47 @@ def pseudo_moves(pos: Position) -> list[Move]:
     return out
 
 
+def pseudo_captures(pos: Position) -> list[Move]:
+    """Only the captures and promotions (the quiescence search's moves)."""
+    board, me = pos.board, pos.turn
+    mine = 1 | (me << 1)
+    enemy = 1 | ((1 - me) << 1)
+    ice = pos.ice
+    out: list[Move] = []
+    for sq, p in enumerate(board):
+        if p & 3 != mine:
+            continue
+        atoms = KIND_ATOMS[(p >> 2) & 7] | ((p >> 5) & 31)
+        if atoms & PAWN:
+            moves: list[Move] = []
+            _pawn_moves(pos, sq, moves)
+            out += [m for m in moves if m.flags & CAPTURE or m.promotion]
+        for flag, targets, jump in (
+            (KNIGHT, KNIGHT_TARGETS[sq], True),
+            (KING, KING_TARGETS[sq], False),
+        ):
+            if atoms & flag:
+                for t in targets:
+                    if board[t] & 3 == enemy:
+                        if ice:
+                            _add(pos, out, sq, t, CAPTURE, jump=jump)
+                        else:
+                            out.append(Move(sq, t, t, "", CAPTURE | (JUMP if jump else 0)))
+        for flag, rays in ((BISHOP, DIAGONAL_RAYS[sq]), (ROOK, ORTHOGONAL_RAYS[sq])):
+            if atoms & flag:
+                for ray in rays:
+                    for t in ray:
+                        q = board[t]
+                        if q:
+                            if q & 3 == enemy:
+                                if ice:
+                                    _add(pos, out, sq, t, CAPTURE, jump=False)
+                                else:
+                                    out.append(Move(sq, t, t, "", CAPTURE))
+                            break
+    return out
+
+
 def _add(pos: Position, out: list[Move], frm: int, to: int, flags: int, *, jump: bool) -> None:
     lands = slide(pos, frm, to, jump)
     if lands != to:
@@ -208,14 +262,25 @@ def _ray_moves(
     pos: Position, out: list[Move], sq: int, rays: tuple[tuple[int, ...], ...], mine: int
 ) -> None:
     board = pos.board
+    if pos.ice:
+        for ray in rays:
+            for t in ray:
+                q = board[t]
+                if q:
+                    if q & 3 != mine:
+                        _add(pos, out, sq, t, CAPTURE, jump=False)
+                    break
+                _add(pos, out, sq, t, 0, jump=False)
+        return
+    append = out.append
     for ray in rays:
         for t in ray:
             q = board[t]
             if q:
                 if q & 3 != mine:
-                    _add(pos, out, sq, t, CAPTURE, jump=False)
+                    append(Move(sq, t, t, "", CAPTURE))
                 break
-            _add(pos, out, sq, t, 0, jump=False)
+            append(Move(sq, t, t, "", 0))
 
 
 def _pawn_moves(pos: Position, sq: int, out: list[Move]) -> None:
```

Apply to `backend/app/engine/chess/rules.py`:

```diff
diff --git a/backend/app/engine/chess/rules.py b/backend/app/engine/chess/rules.py
index 2aa2d10..e3cf905 100644
--- a/backend/app/engine/chess/rules.py
+++ b/backend/app/engine/chess/rules.py
@@ -16,12 +16,16 @@ from app.engine.catalog import CATALOG
 from app.engine.chess import chaos
 from app.engine.chess.board import (
     BISHOP,
+    BK,
     BLACK,
+    BQ,
     KINDS,
     KNIGHT,
     ROOK,
     VALUES,
     WHITE,
+    WK,
+    WQ,
     Position,
     color_of,
     extra_of,
@@ -80,6 +84,7 @@ _CLIENT_KINDS = frozenset(
     }
 )
 COLOR_NAMES = ("white", "black")
+_RIGHTS = (WK | WQ, BK | BQ)  # each colour's castling rights
 
 
 def position_key(pos: Position, scheduler: SchedulerState) -> tuple[object, ...]:
@@ -96,6 +101,11 @@ def position_key(pos: Position, scheduler: SchedulerState) -> tuple[object, ...]
     )
 
 
+def castling_text(rights: int) -> str:
+    letters = ((WK, "K"), (WQ, "Q"), (BK, "k"), (BQ, "q"))
+    return "".join(letter for bit, letter in letters if rights & bit)
+
+
 def board_text(board: Sequence[int]) -> str:
     """64 characters, a8 first: '.' for an empty square, a kind letter (upper case for white)."""
     out = []
@@ -679,8 +689,8 @@ class ChessRules:
     def view(self, state: ChessState, seat: SeatId | None) -> View:
         """What one seat sees. In the Fog (spec F3 §4.7) a seat sees only its own pieces: the
         other side's pieces, moves and material never leave the server until it lifts, and no
-        other field tells what they did (the opening, captures, my own checks and forks). The
-        end of the match lifts it."""
+        other field tells what they did (castling rights, en passant, the 50-move count, the
+        opening, captures, my own checks and forks). The end of the match lifts it."""
         pos = state.pos
         fogged = seat in state.fog and state.phase is Phase.PLAYING
         hidden = state.colors[1 - seat] if fogged and seat is not None else None
@@ -693,6 +703,7 @@ class ChessRules:
             last = None
         king = pos.kings[pos.turn]
         check = in_check(pos) and pos.turn != hidden
+        rights = pos.castling if hidden is None else pos.castling & ~_RIGHTS[hidden]
         opening = state.opening
         view: View = {
             "game": GAME,
@@ -700,6 +711,11 @@ class ChessRules:
             "colors": [COLOR_NAMES[c] for c in state.colors],
             "to_act": self.seat_to_move(state) if state.phase is Phase.PLAYING else None,
             "board": board_text(self._masked(pos.board, hidden)),
+            # The public rest of the position (what a FEN carries), for bots and engines.
+            "castling": castling_text(rights),
+            "ep": square_name(pos.ep) if pos.ep >= 0 and not fogged else None,
+            "halfmove": None if fogged else pos.halfmove,
+            "fullmove": pos.fullmove,
             "check": square_name(king) if check else None,
             "last_move": None if last is None else [square_name(last.frm), square_name(last.lands)],
             "history": [
```

- [ ] **Step 4: The build and CI.**

Apply to `.github/workflows/backend.yml`:

```diff
diff --git a/.github/workflows/backend.yml b/.github/workflows/backend.yml
index 7ed91a0..009089e 100644
--- a/.github/workflows/backend.yml
+++ b/.github/workflows/backend.yml
@@ -50,8 +50,8 @@ jobs:
           uv run alembic upgrade head
           uv run alembic check
       - run: uv run pytest -q
-      - name: Every poker room setting plays to the end (on every core)
-        run: uv run pytest -q -m rooms -n auto
+      - name: Every poker room setting plays to the end, and the bots' strength (on every core)
+        run: uv run pytest -q -m "rooms or slow" -n auto
       - name: Migrated schema equals the models' schema (catches what alembic check cannot, e.g. CHECKs)
         run: |
           set -euo pipefail
```

Apply to `backend/pyproject.toml`:

```diff
diff --git a/backend/pyproject.toml b/backend/pyproject.toml
index 8fca11c..388893b 100644
--- a/backend/pyproject.toml
+++ b/backend/pyproject.toml
@@ -44,10 +44,14 @@ asyncio_mode = "auto"
 asyncio_default_fixture_loop_scope = "session"
 asyncio_default_test_loop_scope = "session"
 testpaths = ["tests"]
-# Every poker room setting played to the end is slow (~6 min on one core): CI runs it on every
-# core with `pytest -m rooms -n auto`; a plain `pytest` leaves it out.
-markers = ["rooms: every poker room setting played to the end (slow; run with -m rooms -n auto)"]
-addopts = "-m 'not rooms'"
+# Every poker room setting played to the end (~6 min on one core) and the bots' strength (~2 min)
+# are slow: CI runs them on every core with `pytest -m "rooms or slow" -n auto`; a plain `pytest`
+# leaves them out.
+markers = [
+    "rooms: every poker room setting played to the end (run with -m rooms -n auto)",
+    "slow: long tests such as a bot's strength over many games (run with -m slow -n auto)",
+]
+addopts = "-m 'not rooms and not slow'"
 
 [tool.mypy]
 strict = true
```

- [ ] **Step 5 (lead): The documents.**

Apply to `CLAUDE.md`:

```diff
diff --git a/CLAUDE.md b/CLAUDE.md
index 516f7d6..9806ea5 100644
--- a/CLAUDE.md
+++ b/CLAUDE.md
@@ -38,7 +38,7 @@ cp .env.example .env                         # once: compose needs POSTGRES_PASS
 docker compose up -d db                      # Postgres for dev/tests on localhost:5433 (5432 is usually a local Postgres)
 cd backend && uv sync
 uv run pytest                                # unit + property + integration
-uv run pytest -m rooms -n auto               # every poker room setting played to the end (slow)
+uv run pytest -m "rooms or slow" -n auto     # every poker room setting played to the end, bot strength (slow)
 uv run mypy --strict app && uv run ruff check && uv run ruff format --check
 uv run lint-imports && uv run alembic check
 uv run uvicorn app.main:app --reload         # API on :8000
```

- [ ] **Step 6: Run the same tests and watch them pass.**

Expected (backend): 54 passed, 10 deselected.

- [ ] **Step 7: The gate.**

```bash
cd backend && uv run pytest -q && uv run pytest -q -m "rooms or slow" -n auto \
  && uv run mypy --strict app && uv run ruff check && uv run ruff format --check \
  && uv run lint-imports && uv run alembic check
```

- [ ] **Step 8: Commit and open the PR.**

`pr.md` holds the commit's body, the Review Focus items the task closes and the gate's results.

```bash
git add -A .github CLAUDE.md backend
git status --short  # nothing else, never .claude/settings.json
git commit -F - <<'EOF'
feat(chess): our own chess brain: the opening book, then minimax with alpha-beta under a budget of positions, a quiescence that sees mates, the Lava's cost, repetitions as draws and three levels

The search reads only the bot's view: the Fog's memory stands in for the hidden pieces, the
terrain announced for the next boundary opens inside the search, and every position the game
already had counts as a draw, so a side that is ahead never walks into a repetition. In an
endgame far ahead it herds the other king to the edge. A beginner sometimes plays one of the
four best moves within 150 centipawns of the best, scored exactly. The view carries the rest
of the FEN (castling, en passant, the counters) for bots and engines; in the Fog only my side's
castling rights, and no en passant square or 50-move count.
EOF
git push -u origin feat/f3-chess-ai
gh pr create --title "$(git log -1 --format=%s)" --body-file pr.md
```


---

### Task 7: One bot pool and Stockfish

**Branch:** `feat/f3-bot-runner` · **Owner:** platform-coder; `plan()` and `engine_payload()` in the chess bot (engine-coder) · **PR:** `feat(bots): every bot decision thought once, in worker processes, with Stockfish on clean chess positions and our own search for the rest`

Spec F3 §6.1 and §6.4. Every bot decision of every game is thought once, off the event loop, in `BotRunner` (decision 9): the bot's view and its own stream of the match seed go to a worker process. For chess the order is the book, then Stockfish on a clean position out of the book, then our search. `StockfishClient` keeps one process, asks one question at a time and limits each answer's time; a failure, a timeout or a cancelled question gets a fresh process (RF-3). An answer that fails or that the server does not allow goes back to our search. Without the binary the server starts with a warning and our search plays everything. A calibration script plays each level against its Stockfish pair, and CI installs Stockfish for the client's test against the real binary.

**Files:**
- Create: `backend/app/services/bots.py`, `backend/app/services/stockfish.py`, `backend/scripts/calibrate_chess.py`
- Modify: `.github/workflows/backend.yml`, `backend/app/core/config.py`, `backend/app/engine/bots/chess.py`, `backend/app/main.py`, `backend/app/services/matches.py`
- Test: `backend/tests/conftest.py`, `backend/tests/fixtures/__init__.py`, `backend/tests/fixtures/fake_uci.py`, `backend/tests/integration/test_poker_rooms.py`, `backend/tests/integration/test_realtime.py`, `backend/tests/integration/test_rules_version.py`, `backend/tests/unit/services/__init__.py`, `backend/tests/unit/services/test_bot_runner.py`, `backend/tests/unit/services/test_stockfish.py`

**Interfaces:**
- Consumes: `GAMES` and each adapter's `bot_decide`; the chess bot of Task 6.
- Produces `app/services/bots.py`: `think(game, view, style, seed, stream, ask)`, `BotRunner(workers, stockfish)` with `from_settings`, `warm()`, `decide(...)`, `close()`; `app/services/stockfish.py`: `StockfishClient(command, movetime_ms)` with `from_settings`, `best_move(fen, level)`, `close()`, and `LEVEL_OPTIONS`; `chess_bot.plan()`, `AskStockfish(fen, level)`, `is_clean()`, `engine_payload()`; the settings `bot_workers`, `stockfish_path`, `stockfish_movetime_ms`; `MatchService(db, settings, bots)`.

- [ ] **Step 1: Write the failing tests.**

Apply to `backend/tests/conftest.py`:

```diff
diff --git a/backend/tests/conftest.py b/backend/tests/conftest.py
index 0f8501f..192868c 100644
--- a/backend/tests/conftest.py
+++ b/backend/tests/conftest.py
@@ -32,6 +32,8 @@ def settings() -> Settings:
         database_url=TEST_DB,
         allowed_origins=[ORIGIN],
         cookie_secure=True,
+        bot_workers=0,  # bots think inline: fast, and one process to reason about
+        stockfish_path="",  # our own chess AI; the Stockfish tests start their own engine
     )
 
 
```

Create `backend/tests/fixtures/__init__.py` (an empty file):

```bash
touch backend/tests/fixtures/__init__.py
```

Create `backend/tests/fixtures/fake_uci.py` (the whole file):

```python
"""A stand-in UCI engine for the Stockfish client's tests. The first argument picks how it answers
``go``: ``ok`` with the move in the second argument, ``hang`` never, ``die`` by exiting,
``none`` with "bestmove (none)", and ``slow`` after 0.3 s with a pawn move of the side to move.
Every line it receives is appended to the file in the third argument, so a test can read what
the client said."""

from __future__ import annotations

import sys
import time


def main() -> None:
    mode, move, transcript = sys.argv[1], sys.argv[2], sys.argv[3]
    position = ""
    for raw in sys.stdin:
        line = raw.strip()
        with open(transcript, "a", encoding="utf-8") as fh:
            fh.write(line + "\n")
        if line == "uci":
            print("id name Fake", flush=True)
            print("uciok", flush=True)
        elif line == "isready":
            print("readyok", flush=True)
        elif line.startswith("position"):
            position = line
        elif line.startswith("go"):
            if mode == "die":
                return
            if mode == "ok":
                print("info depth 1 score cp 20", flush=True)
                print(f"bestmove {move}", flush=True)
            elif mode == "none":
                print("bestmove (none)", flush=True)
            elif mode == "slow":
                time.sleep(0.3)
                print(f"bestmove {'e2e4' if ' w ' in position else 'e7e5'}", flush=True)
        elif line == "quit":
            return


if __name__ == "__main__":
    main()
```

Apply to `backend/tests/integration/test_poker_rooms.py`:

```diff
diff --git a/backend/tests/integration/test_poker_rooms.py b/backend/tests/integration/test_poker_rooms.py
index b5df6e7..20167b4 100644
--- a/backend/tests/integration/test_poker_rooms.py
+++ b/backend/tests/integration/test_poker_rooms.py
@@ -13,6 +13,8 @@ from pydantic import ValidationError
 from app.core.config import Settings
 from app.core.errors import AppError
 from app.db.repositories import rooms as repo
+from app.engine.bots.poker import decide as poker_decide
+from app.services.games import GAMES, POKER
 from app.services.matches import MatchService
 from app.services.recovery import recover
 from app.services.room_config import BlackjackRoomConfig, PokerRoomConfig, parse_room_config
@@ -134,7 +136,7 @@ async def test_a_double_click_on_raise_is_stale(app: FastAPI, services: Any) ->
 
 
 async def test_a_disconnected_player_is_played_by_the_rock_from_the_view_only(
-    app: FastAPI, services: Any
+    app: FastAPI, services: Any, monkeypatch: pytest.MonkeyPatch
 ) -> None:
     rooms, _ = services
     host, friend = await make_user(app, "pk_host"), await make_user(app, "pk_gone")
@@ -150,15 +152,14 @@ async def test_a_disconnected_player_is_played_by_the_rock_from_the_view_only(
     match = room.match
     assert match is not None
     calls: list[tuple[int, str | None]] = []
-    original = match.adapter.bot_decide
 
     def spy(view: dict[str, Any], style: str | None, rng: Any) -> dict[str, Any] | None:
         seat = view["you"]["seat"]
         assert view == match.adapter.rules.view(match.state, seat)  # exactly the seat's view
         calls.append((seat, style))
-        return original(view, style, rng)
+        return poker_decide(view, style, rng)
 
-    match.adapter = replace(match.adapter, bot_decide=spy)
+    monkeypatch.setitem(GAMES, "poker", replace(POKER, bot_decide=spy))
     await rooms.leave(c_friend, friend)
     await eventually(lambda: match.seats[1].bot_controlled)
     await eventually(lambda: (1, "rock") in calls)
@@ -181,7 +182,7 @@ async def test_recovery_rebuilds_a_poker_match(app: FastAPI, services: Any, fast
         styles = [slot.bot_style for slot in match.seats]
         room.cancel_tasks()
         slow = fast.model_copy(update={"bot_delay_seconds": 60, "reconnect_grace_seconds": 60})
-        matches2 = MatchService(app.state.db, slow)
+        matches2 = MatchService(app.state.db, slow, app.state.bots)
         rooms2 = RoomService(app.state.db, slow, RoomRegistry(), matches2)
         try:
             assert await recover(rooms2, matches2) >= 1
@@ -197,8 +198,36 @@ async def test_recovery_rebuilds_a_poker_match(app: FastAPI, services: Any, fast
                 other.cancel_tasks()
 
 
+async def test_each_bot_decision_is_thought_once(
+    app: FastAPI, services: Any, monkeypatch: pytest.MonkeyPatch
+) -> None:
+    """Spec F3 §6.4: F2 thought each decision twice (once only to see that a bot had one)."""
+    thought: list[int] = []
+
+    def counting(view: dict[str, Any], style: str | None, rng: Any) -> dict[str, Any] | None:
+        thought.append(view["you"]["seat"])
+        return poker_decide(view, style, rng)
+
+    monkeypatch.setitem(GAMES, "poker", replace(POKER, bot_decide=counting))
+    rooms, _ = services
+    host = await make_user(app, "pk_once")
+    room, token = await rooms.create(
+        host, PokerRoomConfig(seats=3, hand_limit=30, blind_speed="turbo", events_mode="off")
+    )
+    conn = FakeConnection()
+    await rooms.join(conn, host, token)
+    await rooms.take_seat(conn, host, 0)
+    await rooms.start_match(conn, host)
+    await play_out(rooms, room, (conn, host))
+    assert room.match is not None
+    async with app.state.db.session() as session:
+        logged = await repo.actions(session, room.match.id)
+    bot_moves = [a.action["seat"] for a in logged if a.actor == "bot"]
+    assert bot_moves and thought == bot_moves
+
+
 async def test_a_bot_move_the_engine_cannot_even_read_never_freezes_the_table(
-    app: FastAPI, services: Any
+    app: FastAPI, services: Any, monkeypatch: pytest.MonkeyPatch
 ) -> None:
     rooms, _ = services
     host = await make_user(app, "pk_badbot")
@@ -210,9 +239,8 @@ async def test_a_bot_move_the_engine_cannot_even_read_never_freezes_the_table(
     match = room.match
     assert match is not None
     await eventually(lambda: match.state.to_act == 0)
-    match.adapter = replace(
-        match.adapter, bot_decide=lambda view, style, rng: {"kind": "raise", "amount": "lots"}
-    )
+    bad = replace(POKER, bot_decide=lambda view, style, rng: {"kind": "raise", "amount": "lots"})
+    monkeypatch.setitem(GAMES, "poker", bad)  # bots think from the registry, as worker processes do
     while match.state.to_act == 0:  # play the host's turns until the bot has to decide
         legal = match.adapter.rules.view(match.state, 0)["you"]["legal"]
         kind = "check" if "check" in legal else "call"
```

Apply to `backend/tests/integration/test_realtime.py`:

```diff
diff --git a/backend/tests/integration/test_realtime.py b/backend/tests/integration/test_realtime.py
index 4791622..28fb97c 100644
--- a/backend/tests/integration/test_realtime.py
+++ b/backend/tests/integration/test_realtime.py
@@ -65,7 +65,7 @@ def fast(settings: Settings) -> Settings:
 
 @pytest.fixture
 async def services(app: FastAPI, fast: Settings) -> AsyncIterator[tuple[RoomService, MatchService]]:
-    matches = MatchService(app.state.db, fast)
+    matches = MatchService(app.state.db, fast, app.state.bots)
     rooms = RoomService(app.state.db, fast, RoomRegistry(), matches)
     yield rooms, matches
     for room in rooms.registry.all():  # no timer or bot outlives its test
@@ -357,7 +357,7 @@ async def test_a_stuck_connection_cannot_freeze_the_room(app: FastAPI, services:
 
 async def test_members_and_tabs_per_member_are_capped(app: FastAPI, fast: Settings) -> None:
     capped = fast.model_copy(update={"max_room_members": 2, "max_tabs_per_member": 2})
-    matches = MatchService(app.state.db, capped)
+    matches = MatchService(app.state.db, capped, app.state.bots)
     rooms = RoomService(app.state.db, capped, RoomRegistry(), matches)
     a, b, c = [await make_user(app, n) for n in ("cap_a", "cap_b", "cap_c")]
     room, token = await rooms.create(a, BlackjackRoomConfig(seats=2, events_mode="off"))
@@ -412,7 +412,7 @@ async def test_recovery_rebuilds_the_same_state(
         room.cancel_tasks()
 
         slow = fast.model_copy(update={"bot_delay_seconds": 60, "reconnect_grace_seconds": 60})
-        matches2 = MatchService(app.state.db, slow)
+        matches2 = MatchService(app.state.db, slow, app.state.bots)
         rooms2 = RoomService(app.state.db, slow, RoomRegistry(), matches2)
         try:
             restored = await recover(rooms2, matches2)
```

Apply to `backend/tests/integration/test_rules_version.py`:

```diff
diff --git a/backend/tests/integration/test_rules_version.py b/backend/tests/integration/test_rules_version.py
index 6f54a91..65402c2 100644
--- a/backend/tests/integration/test_rules_version.py
+++ b/backend/tests/integration/test_rules_version.py
@@ -79,7 +79,7 @@ async def test_recovery_ends_a_running_match_played_under_old_rules(
     async with room.lock:
         room.cancel_tasks()
         await _age(app, room)
-        matches2 = MatchService(app.state.db, fast)
+        matches2 = MatchService(app.state.db, fast, app.state.bots)
         rooms2 = RoomService(app.state.db, fast, RoomRegistry(), matches2)
         try:
             assert await recover(rooms2, matches2) >= 1
```

Create `backend/tests/unit/services/__init__.py` (an empty file):

```bash
touch backend/tests/unit/services/__init__.py
```

Create `backend/tests/unit/services/test_bot_runner.py` (the whole file):

```python
"""The bot runner (spec F3 §6.1, §6.4): the book, Stockfish on clean positions, our own search on
the rest, every failure handed back to our search, and decisions thought in worker processes."""

from __future__ import annotations

from typing import Any

from app.engine.bots import chess as chess_bot
from app.engine.chess.events import FOG
from app.engine.chess.openings import book_moves
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import ChessConfig
from app.engine.core.rng import Rng
from app.engine.poker.rules import PokerRules
from app.engine.poker.state import PokerConfig
from app.services.bots import BotRunner
from tests.unit.engine.test_chess_events import announce, play

R = ChessRules()
SEED = bytes(16)
OUT_OF_BOOK = "a2a3 h7h6 h2h3 a7a6"


class FakeStockfish:
    def __init__(self, answer: str | None) -> None:
        self.answer = answer
        self.asked: list[tuple[str, str]] = []

    async def best_move(self, fen: str, level: str) -> str | None:
        self.asked.append((fen, level))
        return self.answer

    async def close(self) -> None:
        pass


def runner(stockfish: FakeStockfish | None) -> BotRunner:
    return BotRunner(0, stockfish)  # type: ignore[arg-type]


def chess_view(moves: str, **events: Any) -> dict[str, Any]:
    state = R.setup(ChessConfig(white=0), SEED)
    if events.get("fog"):
        state = announce(state, FOG)
    state = play(state, moves)
    return R.view(state, R.seat_to_move(state))


async def test_a_clean_position_out_of_the_book_goes_to_stockfish() -> None:
    stockfish = FakeStockfish("e2e4")
    view = chess_view(OUT_OF_BOOK)
    payload = await runner(stockfish).decide("chess", view, "strong", SEED, "bots:1:0")
    assert payload == {"kind": "move", "from": "e2", "to": "e4", "promotion": None}
    fen, level = stockfish.asked[0]
    assert fen.startswith("rnbqkbnr/1pppppp1/p6p/8/8/P6P/1PPPPPP1/RNBQKBNR w KQkq -")
    assert level == "strong"


async def test_the_book_comes_before_stockfish() -> None:
    stockfish = FakeStockfish("a2a3")
    view = chess_view("")
    payload = await runner(stockfish).decide("chess", view, "club", SEED, "bots:1:0")
    assert payload is not None and stockfish.asked == []
    assert payload["from"] + payload["to"] in book_moves(chess_bot.position_from_view(view))


async def test_a_position_with_chaos_never_goes_to_stockfish() -> None:
    stockfish = FakeStockfish("e2e4")
    view = chess_view("e2e4 e7e5 g1f3", fog=True)  # black is in the Fog
    payload = await runner(stockfish).decide("chess", view, "club", SEED, "bots:1:1")
    assert payload is not None and stockfish.asked == []


async def test_a_failed_or_disallowed_stockfish_answer_hands_over_to_our_search() -> None:
    view = chess_view(OUT_OF_BOOK)
    ours = chess_bot.decide(view, "club", Rng.from_seed(SEED, "bots:1:0"))
    for answer in (None, "e2e5", "a1a1q"):
        stockfish = FakeStockfish(answer)
        assert await runner(stockfish).decide("chess", view, "club", SEED, "bots:1:0") == ours
        assert len(stockfish.asked) == 1


async def test_without_stockfish_our_search_plays_every_position() -> None:
    view = chess_view(OUT_OF_BOOK)
    ours = chess_bot.decide(view, "club", Rng.from_seed(SEED, "bots:1:0"))
    assert await runner(None).decide("chess", view, "club", SEED, "bots:1:0") == ours


async def test_worker_processes_decide_as_the_inline_bot_does() -> None:
    poker = PokerRules()
    state = poker.setup(PokerConfig(seats=3), SEED)
    seat = state.to_act
    assert seat is not None
    view = poker.view(state, seat)
    pooled = BotRunner(1)
    try:
        await pooled.warm()
        decided = await pooled.decide("poker", view, "maniac", SEED, f"bots:1:{seat}")
    finally:
        await pooled.close()
    assert decided == await runner(None).decide("poker", view, "maniac", SEED, f"bots:1:{seat}")
```

Create `backend/tests/unit/services/test_stockfish.py` (the whole file):

```python
"""The Stockfish client (spec F3 §6.1, §6.4): UCI against a stand-in engine, every failure turned
into None and a fresh process, and one integration test against the real binary when present."""

from __future__ import annotations

import asyncio
import os
import sys
import time
from pathlib import Path

import pytest

from app.core.config import Settings
from app.services.stockfish import StockfishClient

FAKE = Path(__file__).resolve().parents[2] / "fixtures" / "fake_uci.py"
START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
REAL = os.environ.get("CURINGA_STOCKFISH_PATH", "/usr/games/stockfish")  # apt puts it there


def fake(tmp_path: Path, mode: str, move: str = "e2e4", movetime_ms: int = 50) -> StockfishClient:
    return StockfishClient(
        [sys.executable, str(FAKE), mode, move, str(tmp_path / "said.txt")], movetime_ms
    )


def said(tmp_path: Path) -> list[str]:
    return (tmp_path / "said.txt").read_text().splitlines()


async def test_it_asks_for_a_move_at_the_level_s_strength(tmp_path: Path) -> None:
    client = fake(tmp_path, "ok", "g1f3")
    assert await client.best_move(START, "club") == "g1f3"
    lines = said(tmp_path)
    assert lines[:2] == ["uci", "setoption name Threads value 1"]
    assert "setoption name UCI_LimitStrength value true" in lines
    assert "setoption name UCI_Elo value 1700" in lines
    assert lines[-2:] == [f"position fen {START}", "go movetime 50"]
    await client.close()


async def test_the_level_is_set_once_until_it_changes(tmp_path: Path) -> None:
    client = fake(tmp_path, "ok")
    await client.best_move(START, "strong")
    await client.best_move(START, "strong")
    await client.best_move(START, "beginner")
    lines = said(tmp_path)
    assert lines.count("setoption name UCI_Elo value 2100") == 1
    assert "setoption name Skill Level value 1" in lines
    await client.close()


@pytest.mark.parametrize("mode", ["hang", "die", "none"])
async def test_an_engine_that_hangs_dies_or_has_no_move_answers_none(
    tmp_path: Path, mode: str
) -> None:
    client = fake(tmp_path, mode)
    client.timeout = 1.0
    started = time.monotonic()
    assert await client.best_move(START, "club") is None
    assert time.monotonic() - started < 2
    await client.close()


async def test_after_a_failure_a_fresh_process_answers(tmp_path: Path) -> None:
    client = fake(tmp_path, "die")
    assert await client.best_move(START, "club") is None
    client.command[2] = "ok"  # the next process answers
    assert await client.best_move(START, "club") == "e2e4"
    assert said(tmp_path).count("uci") == 2
    await client.close()


async def test_a_question_cancelled_midway_leaves_no_answer_for_the_next(tmp_path: Path) -> None:
    """A question cancelled while Stockfish thinks (a room or the server stopping) must not leave
    its answer in the pipe, where the next question, about another position, would read it."""
    client = fake(tmp_path, "slow")
    asked = asyncio.create_task(client.best_move(START, "club"))
    while not (tmp_path / "said.txt").exists() or "go movetime 50" not in said(tmp_path):
        await asyncio.sleep(0.01)
    asked.cancel()
    with pytest.raises(asyncio.CancelledError):
        await asked
    black = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"
    assert await client.best_move(black, "club") == "e7e5"
    await client.close()


def test_without_the_binary_there_is_no_client(caplog: pytest.LogCaptureFixture) -> None:
    assert StockfishClient.from_settings(Settings(stockfish_path="")) is None
    assert StockfishClient.from_settings(Settings(stockfish_path="/nowhere/stockfish")) is None
    assert "our own chess AI plays every position" in caplog.text


@pytest.mark.skipif(not os.access(REAL, os.X_OK), reason="Stockfish is not installed here")
async def test_the_real_stockfish_answers_a_legal_move_in_time() -> None:
    client = StockfishClient([REAL], movetime_ms=300)
    started = time.monotonic()
    move = await client.best_move("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "strong")
    assert move == "a1a8"  # the back-rank mate
    assert time.monotonic() - started < 2
    await client.close()
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd backend && uv run pytest -q tests/integration/test_poker_rooms.py tests/integration/test_realtime.py tests/integration/test_rules_version.py tests/unit/services/test_bot_runner.py tests/unit/services/test_stockfish.py
```

Expected: 2 errors. They fail because the new code is not there yet: `ModuleNotFoundError: No module named 'app.services.bots'`; `ModuleNotFoundError: No module named 'app.services.stockfish'`.

- `ERROR tests/unit/services/test_bot_runner.py`
- `ERROR tests/unit/services/test_stockfish.py`

- [ ] **Step 3: The engine.**

Apply to `backend/app/engine/bots/chess.py`:

```diff
diff --git a/backend/app/engine/bots/chess.py b/backend/app/engine/bots/chess.py
index e538ff9..50d3a2e 100644
--- a/backend/app/engine/bots/chess.py
+++ b/backend/app/engine/bots/chess.py
@@ -1,6 +1,7 @@
 """The chess bot's own brain (spec F3 §6): the opening book, then the minimax search, plus the
 choices around a move (Metamorfose offers, chaos cards, discards). Stockfish, which plays the
-clean positions, is the service's job (it is I/O); this module stays pure.
+clean positions, is the service's job (it is I/O); this module stays pure: ``plan`` leaves a
+clean position out of the book to Stockfish, ``decide`` plays everything with our own search.
 
 The bot reads only its seat's ``view``. In the Fog it searches its own pieces plus the other
 side's as it last saw them (``memory``), the same picture a human keeps in mind.
@@ -30,6 +31,7 @@ from app.engine.chess.board import (
     piece,
     square,
     square_name,
+    to_fen,
 )
 from app.engine.chess.events import FOG, ICE, LAVA, METAMORPHOSIS, MUTATION, ROLE_SWAP
 from app.engine.chess.movegen import Move, legal_moves, move_from_uci, pseudo_moves
@@ -159,12 +161,49 @@ def _book(view: dict[str, Any], pos: Position, rng: Rng) -> Move | None:
     return move_from_uci(pos, options[rng.randbelow(len(options))])
 
 
+@dataclass(frozen=True, slots=True)
+class AskStockfish:
+    """A clean position out of the book: the service asks Stockfish for the move (spec F3 §6.1)."""
+
+    fen: str
+    level: str
+
+
+def is_clean(view: dict[str, Any]) -> bool:
+    """What any chess engine understands: no event active or announced, no terrain, only the six
+    classical pieces with nothing grafted or temporary, and nobody in the Fog."""
+    terrain, marks = view["terrain"], view["marks"]
+    return (
+        not view["events"]["active"]
+        and not view["events"]["pending"]
+        and not view["fog"]["seats"]
+        and not (terrain["lava"] or terrain["ice"])
+        and not (terrain["announced"]["lava"] or terrain["announced"]["ice"])
+        and not (marks["burning"] or marks["temporary"] or marks["grafts"])
+        and all(ch in ".pnbrqkPNBRQK" for ch in view["board"])
+    )
+
+
+def engine_payload(view: dict[str, Any], uci: str | None) -> Payload | None:
+    """Stockfish's answer as a move payload, if it is one of the moves the server allows."""
+    if not uci or len(uci) not in (4, 5):
+        return None
+    for m in view["you"]["moves"]:
+        if (m["from"], m["to"], m["promotion"] or "") == (uci[:2], uci[2:4], uci[4:]):
+            return {"kind": "move", "from": m["from"], "to": m["to"], "promotion": m["promotion"]}
+    return None
+
+
 def choose_move(view: dict[str, Any], level: str, rng: Rng) -> Move:
     """The book move if there is one, otherwise the search's (a beginner sometimes slips)."""
     pos = position_from_view(view)
     book = _book(view, pos, rng)
     if book is not None:
         return book
+    return _search(view, pos, level, rng)
+
+
+def _search(view: dict[str, Any], pos: Position, level: str, rng: Rng) -> Move:
     spec = LEVELS.get(level, LEVELS[DEFAULT_LEVEL])
     searcher = Searcher(spec.budget, _pending(view), exact=spec.wobble > 0, seen=_seen(view))
     move, score, ranked = searcher.best(pos, _roots(view, pos))
@@ -218,7 +257,21 @@ def _card_to_play(view: dict[str, Any], pos: Position, rng: Rng) -> int | None:
 
 
 def decide(view: dict[str, Any], level: str | None, rng: Rng) -> Payload | None:
-    """What the bot sends, as a client would (or None when nothing is pending for it)."""
+    """What the bot sends with its own brain only, as a client would (or None when nothing is
+    pending for it): the book, then the search."""
+    out = _decide(view, level, rng, ask=False)
+    return None if isinstance(out, AskStockfish) else out
+
+
+def plan(view: dict[str, Any], level: str | None, rng: Rng) -> Payload | AskStockfish | None:
+    """Like ``decide``, but a clean position out of the book is left to Stockfish. If Stockfish
+    fails, ``decide`` on the same view and stream makes the same choices up to the search."""
+    return _decide(view, level, rng, ask=True)
+
+
+def _decide(
+    view: dict[str, Any], level: str | None, rng: Rng, *, ask: bool
+) -> Payload | AskStockfish | None:
     me = view.get("you")
     if not me or not me["legal"]:
         return None
@@ -235,4 +288,9 @@ def decide(view: dict[str, Any], level: str | None, rng: Rng) -> Payload | None:
         index = _card_to_play(view, pos, rng)
         if index is not None:
             return {"kind": "play_card", "index": index}
-    return _payload(choose_move(view, name, rng))
+    book = _book(view, pos, rng)
+    if book is not None:
+        return _payload(book)
+    if ask and is_clean(view):
+        return AskStockfish(to_fen(pos), name)
+    return _payload(_search(view, pos, name, rng))
```

- [ ] **Step 4: The services.**

Apply to `backend/app/core/config.py`:

```diff
diff --git a/backend/app/core/config.py b/backend/app/core/config.py
index 500be39..52f5709 100644
--- a/backend/app/core/config.py
+++ b/backend/app/core/config.py
@@ -3,7 +3,7 @@ from __future__ import annotations
 from functools import lru_cache
 from typing import Literal
 
-from pydantic import NonNegativeFloat, PositiveFloat, PositiveInt
+from pydantic import NonNegativeFloat, NonNegativeInt, PositiveFloat, PositiveInt
 from pydantic_settings import BaseSettings, SettingsConfigDict
 
 
@@ -28,6 +28,11 @@ class Settings(BaseSettings):
     turn_seconds: PositiveFloat = 30
     reconnect_grace_seconds: PositiveFloat = 90
     bot_delay_seconds: NonNegativeFloat = 0.7
+    # Bots think in this many worker processes (spec F3 §6.4); 0 thinks inline, on the event loop
+    # (tests). Stockfish plays chess positions without chaos; an empty path turns it off.
+    bot_workers: NonNegativeInt = 2
+    stockfish_path: str = "/usr/games/stockfish"
+    stockfish_movetime_ms: PositiveInt = 300
     # The pause (spec §6, Pausa): with friends the table resumes on its own after this long,
     # and each player pauses this many times a match.
     pause_auto_resume_seconds: PositiveFloat = 120
```

Apply to `backend/app/main.py`:

```diff
diff --git a/backend/app/main.py b/backend/app/main.py
index d8b6c4b..ac27502 100644
--- a/backend/app/main.py
+++ b/backend/app/main.py
@@ -13,6 +13,7 @@ from app.core.errors import install_error_handlers
 from app.core.ratelimit import Limits
 from app.db.session import Database
 from app.services import maintenance
+from app.services.bots import BotRunner
 from app.services.matches import MatchService
 from app.services.recovery import recover
 from app.services.rooms import RoomService
@@ -28,12 +29,14 @@ def create_app(settings: Settings | None = None) -> FastAPI:
     @asynccontextmanager
     async def lifespan(app: FastAPI) -> AsyncIterator[None]:
         # Rooms and running matches come back from the event log; timers restart in full.
+        await app.state.bots.warm()
         await recover(app.state.rooms, app.state.matches)
         housekeeping = asyncio.create_task(maintenance.run_forever(app.state.db, settings))
         yield
         housekeeping.cancel()
         for room in app.state.rooms.registry.all():
             room.cancel_tasks()
+        await app.state.bots.close()
         await app.state.db.dispose()
 
     # Production serves no API docs: the schema is exported at build time (scripts/export_openapi).
@@ -50,7 +53,8 @@ def create_app(settings: Settings | None = None) -> FastAPI:
     app.state.db = Database(settings.database_url)
     app.state.limits = Limits(settings)
     app.state.sockets = SessionSockets()
-    app.state.matches = MatchService(app.state.db, settings)
+    app.state.bots = BotRunner.from_settings(settings)
+    app.state.matches = MatchService(app.state.db, settings, app.state.bots)
     app.state.rooms = RoomService(app.state.db, settings, RoomRegistry(), app.state.matches)
     install_error_handlers(app)
     app.include_router(health.router)
```

Create `backend/app/services/bots.py` (the whole file):

```python
"""Every bot decision of every room (spec F3 §6.4): computed once, off the event loop, in a pool of
worker processes, from the bot's own view and its stream of the match seed. For chess the order
is the book, then Stockfish on clean positions, then our own search; a Stockfish that fails or
answers a move the server does not allow hands the decision back to our search."""

from __future__ import annotations

import asyncio
import logging
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from typing import Any

from app.core.config import Settings
from app.engine.bots import chess as chess_bot
from app.engine.core.rng import Rng
from app.services.games import adapter_for
from app.services.stockfish import StockfishClient

log = logging.getLogger("curinga.bots")

Payload = dict[str, Any]


def think(
    game: str, view: dict[str, Any], style: str | None, seed: bytes, stream: str, ask: bool
) -> Payload | chess_bot.AskStockfish | None:
    """One decision, in a worker process (or inline): the game's pure bot on its own stream."""
    rng = Rng.from_seed(seed, stream)
    if game == "chess":
        return (chess_bot.plan if ask else chess_bot.decide)(view, style, rng)
    return adapter_for(game).bot_decide(view, style, rng)


def _warm() -> None:
    """Nothing to do: running it imports this module in a fresh worker, and with it the engines
    and the opening book, before the worker's first decision."""


class BotRunner:
    def __init__(self, workers: int, stockfish: StockfishClient | None = None) -> None:
        # Spawned, not forked: a fork of a running event loop and its threads is unsafe.
        self.pool = (
            ProcessPoolExecutor(workers, mp_context=get_context("spawn")) if workers > 0 else None
        )
        self.workers = workers
        self.stockfish = stockfish

    @classmethod
    def from_settings(cls, settings: Settings) -> BotRunner:
        return cls(settings.bot_workers, StockfishClient.from_settings(settings))

    async def warm(self) -> None:
        if self.pool is not None:
            loop = asyncio.get_running_loop()
            await asyncio.gather(
                *(loop.run_in_executor(self.pool, _warm) for _ in range(self.workers))
            )

    async def decide(
        self, game: str, view: dict[str, Any], style: str | None, seed: bytes, stream: str
    ) -> Payload | None:
        out = await self._think(game, view, style, seed, stream, ask=self.stockfish is not None)
        if isinstance(out, chess_bot.AskStockfish):
            assert self.stockfish is not None
            payload = chess_bot.engine_payload(
                view, await self.stockfish.best_move(out.fen, out.level)
            )
            if payload is not None:
                return payload
            log.info("no usable move from Stockfish; our own search decides")
            out = await self._think(game, view, style, seed, stream, ask=False)
        return None if isinstance(out, chess_bot.AskStockfish) else out

    async def close(self) -> None:
        if self.pool is not None:
            self.pool.shutdown(wait=False, cancel_futures=True)
        if self.stockfish is not None:
            await self.stockfish.close()

    async def _think(
        self,
        game: str,
        view: dict[str, Any],
        style: str | None,
        seed: bytes,
        stream: str,
        *,
        ask: bool,
    ) -> Payload | chess_bot.AskStockfish | None:
        if self.pool is None:  # inline: tests, or a server configured with no workers
            return think(game, view, style, seed, stream, ask)
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self.pool, think, game, view, style, seed, stream, ask)
```

Apply to `backend/app/services/matches.py`:

```diff
diff --git a/backend/app/services/matches.py b/backend/app/services/matches.py
index 8690a30..0cb72e1 100644
--- a/backend/app/services/matches.py
+++ b/backend/app/services/matches.py
@@ -15,9 +15,9 @@ from app.db.models import Match
 from app.db.repositories import rooms as repo
 from app.db.session import Database
 from app.engine.core.commit import seed_commit
-from app.engine.core.rng import Rng
 from app.engine.core.types import EngineError
 from app.engine.version import RULES_VERSION
+from app.services.bots import BotRunner
 from app.services.games import adapter_for
 from app.services.runtime import LiveMatch, Pause, RoomRuntime, SeatSlot
 
@@ -27,9 +27,10 @@ SERVER_ONLY_OUTCOME = frozenset({"hands"})
 
 
 class MatchService:
-    def __init__(self, db: Database, settings: Settings) -> None:
+    def __init__(self, db: Database, settings: Settings, bots: BotRunner) -> None:
         self.db = db
         self.settings = settings
+        self.bots = bots
 
     # ------------------------------------------------------------------ start
     async def start(self, room: RoomRuntime, user_id: uuid.UUID) -> LiveMatch:
@@ -321,13 +322,20 @@ class MatchService:
     def _schedule_bot(self, room: RoomRuntime) -> None:
         if room.pause is not None or (room.bot_task is not None and not room.bot_task.done()):
             return
-        if self._bot_move(room) is not None:
+        if self._bot_pending(room):
             room.bot_task = asyncio.create_task(self._bot_step(room))
 
-    def _bot_move(self, room: RoomRuntime) -> tuple[int, dict[str, Any]] | None:
-        """The next bot decision, if a bot-driven seat is pending. Each decision draws from its
-        own stream of the match seed ("bots", per version and seat), so asking twice gives the
-        same answer and a restart does not change what a bot would do."""
+    def _bot_pending(self, room: RoomRuntime) -> bool:
+        match = room.running_match()
+        return match is not None and any(
+            match.seats[seat].is_bot_driven
+            for seat in match.adapter.rules.pending_seats(match.state)
+        )
+
+    async def _bot_move(self, room: RoomRuntime) -> tuple[int, dict[str, Any]] | None:
+        """The next bot decision, if a bot-driven seat has one, thought once in the bot pool (the
+        room waits for it, the other rooms play on). Each decision draws from its own stream of
+        the match seed ("bots", per version and seat), so a restart does not change it."""
         match = room.running_match()
         if match is None:
             return None
@@ -337,8 +345,9 @@ class MatchService:
             if not slot.is_bot_driven:
                 continue
             style = slot.bot_style if slot.kind == "bot" else match.adapter.takeover_style
-            rng = Rng.from_seed(match.seed, f"bots:{match.version}:{seat}")
-            payload = match.adapter.bot_decide(rules.view(match.state, seat), style, rng)
+            view = rules.view(match.state, seat)
+            stream = f"bots:{match.version}:{seat}"
+            payload = await self.bots.decide(match.adapter.game_id, view, style, match.seed, stream)
             if payload is not None:
                 return seat, payload
         return None
@@ -349,7 +358,7 @@ class MatchService:
             room.bot_task = None
             if room.pause is not None:
                 return
-            move = self._bot_move(room)
+            move = await self._bot_move(room)
             match = room.running_match()
             if move is None or match is None:
                 return
```

Create `backend/app/services/stockfish.py` (the whole file):

```python
"""Stockfish over UCI (spec F3 §6.1, §6.4): one process for the whole server, one question at a
time, a time limit on every answer, and a fresh process after any failure. A failure answers
None and the bot's own brain decides instead, so the table never freezes. Without the binary the
server starts with a warning and our own search plays every position."""

from __future__ import annotations

import asyncio
import logging
import os
from collections.abc import Sequence

from app.core.config import Settings

log = logging.getLogger("curinga.stockfish")

# Spec F3 §6.3; the calibration script (scripts/calibrate_chess.py) checks each pair.
LEVEL_OPTIONS: dict[str, dict[str, str]] = {
    "beginner": {"UCI_LimitStrength": "false", "Skill Level": "1"},
    "club": {"UCI_LimitStrength": "true", "UCI_Elo": "1700"},
    "strong": {"UCI_LimitStrength": "true", "UCI_Elo": "2100"},
}


class StockfishClient:
    def __init__(self, command: Sequence[str], movetime_ms: int = 300) -> None:
        self.command = list(command)
        self.movetime_ms = movetime_ms
        self.timeout = movetime_ms / 1000 + 2  # the start-up handshake included
        self._proc: asyncio.subprocess.Process | None = None
        self._level: str | None = None
        self._lock = asyncio.Lock()

    @classmethod
    def from_settings(cls, settings: Settings) -> StockfishClient | None:
        path = settings.stockfish_path
        if not path:
            return None
        if not os.access(path, os.X_OK):
            log.warning("no Stockfish at %s: our own chess AI plays every position", path)
            return None
        return cls([path], settings.stockfish_movetime_ms)

    async def best_move(self, fen: str, level: str) -> str | None:
        """Stockfish's move in UCI (e2e4, e7e8q) at ``level``, or None if it failed to answer."""
        async with self._lock:
            try:
                return await asyncio.wait_for(self._ask(fen, level), self.timeout)
            except (TimeoutError, OSError, EOFError) as exc:
                log.warning("Stockfish failed (%r); a fresh process answers next time", exc)
                await self._stop()
                return None
            except asyncio.CancelledError:
                await self._stop()  # its answer would reach the next question
                raise

    async def close(self) -> None:
        async with self._lock:
            await self._stop()

    async def _ask(self, fen: str, level: str) -> str | None:
        await self._start()
        if level != self._level:
            for name, value in LEVEL_OPTIONS.get(level, LEVEL_OPTIONS["club"]).items():
                await self._send(f"setoption name {name} value {value}")
            self._level = level
        await self._send(f"position fen {fen}")
        await self._send(f"go movetime {self.movetime_ms}")
        while True:
            words = (await self._read()).split()
            if words and words[0] == "bestmove":
                return words[1] if len(words) > 1 and words[1] != "(none)" else None

    async def _start(self) -> None:
        if self._proc is not None and self._proc.returncode is None:
            return
        self._proc = await asyncio.create_subprocess_exec(
            *self.command,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
        self._level = None
        await self._send("uci")
        await self._until("uciok")
        await self._send("setoption name Threads value 1")
        await self._send("setoption name Hash value 16")
        await self._send("isready")
        await self._until("readyok")

    async def _stop(self) -> None:
        proc, self._proc = self._proc, None
        if proc is not None and proc.returncode is None:
            proc.kill()
            await proc.wait()

    async def _send(self, line: str) -> None:
        assert self._proc is not None and self._proc.stdin is not None
        self._proc.stdin.write(f"{line}\n".encode())
        await self._proc.stdin.drain()

    async def _read(self) -> str:
        assert self._proc is not None and self._proc.stdout is not None
        line = await self._proc.stdout.readline()
        if not line:
            raise EOFError("Stockfish closed its output")
        return line.decode().strip()

    async def _until(self, token: str) -> None:
        while await self._read() != token:
            pass
```

- [ ] **Step 5: The build and CI.**

Apply to `.github/workflows/backend.yml`:

```diff
diff --git a/.github/workflows/backend.yml b/.github/workflows/backend.yml
index 009089e..26d6017 100644
--- a/.github/workflows/backend.yml
+++ b/.github/workflows/backend.yml
@@ -37,6 +37,8 @@ jobs:
       - name: Create test databases
         run: psql postgresql://curinga:curinga@localhost:5433/curinga -f scripts/init-test-db.sql
       - run: uv sync --frozen
+      - name: Stockfish, for the chess client's test against the real binary
+        run: sudo apt-get update -q && sudo apt-get install -y -q --no-install-recommends stockfish
       - run: uv run ruff check
       - run: uv run ruff format --check
       - run: uv run mypy app
```

Create `backend/scripts/calibrate_chess.py` (the whole file):

```python
"""Calibrate our chess AI against Stockfish (spec F3 §6.3). Outside CI: run it on the production
machine, where the times count.

Each level of our AI plays its Stockfish pair (scripts' LEVEL_OPTIONS) from ten classical
openings, colours alternating, with no chaos and no clock. It prints the score and the time per
move; with --search it bisects the budget until the score is near 50%. Put the budgets it finds in
app/engine/bots/chess.py (LEVELS) and write down the gap that remains at the strong level.

    uv run python scripts/calibrate_chess.py --games 20
    uv run python scripts/calibrate_chess.py --level strong --search --stockfish /path/to/stockfish
"""

from __future__ import annotations

import argparse
import asyncio
import statistics
import sys
import time
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.engine.bots import chess as bot
from app.engine.chess.board import square, to_fen
from app.engine.chess.rules import ChessRules
from app.engine.chess.state import Action, ChessConfig, Phase
from app.engine.core.rng import Rng
from app.services.stockfish import StockfishClient

OPENINGS = (
    "e2e4 e7e5",
    "d2d4 d7d5",
    "c2c4 e7e5",
    "e2e4 c7c5",
    "d2d4 g8f6 c2c4 e7e6",
    "e2e4 e7e6",
    "e2e4 c7c6",
    "g1f3 d7d5",
    "e2e4 d7d5",
    "d2d4 f7f5",
)
MAX_PLIES = 240  # longer games are scored as draws
R = ChessRules()


async def game(n: int, level: str, stockfish: StockfishClient) -> tuple[float, list[float]]:
    """One game; our AI's points (1, ½ or 0) and its seconds per move."""
    ours = n % 2  # seat 0 plays white
    state = R.setup(ChessConfig(white=0, clock_ms=0), n.to_bytes(16, "big"))
    for text in OPENINGS[(n // 2) % len(OPENINGS)].split():
        seat = R.seat_to_move(state)
        state = R.apply(state, Action("move", seat, square(text[:2]), square(text[2:4]))).state
    rng, times, plies = Rng.from_seed(bytes(16), f"calibrate:{n}"), [], 0
    while state.phase is Phase.PLAYING and plies < MAX_PLIES:
        seat = R.seat_to_move(state)
        if seat == ours:
            started = time.perf_counter()
            move = bot.choose_move(R.view(state, seat), level, rng)
            times.append(time.perf_counter() - started)
            frm, to, promotion = move.frm, move.to, move.promotion
        else:
            uci = await stockfish.best_move(to_fen(state.pos), level)
            if uci is None:
                raise SystemExit("Stockfish gave no move")
            frm, to, promotion = square(uci[:2]), square(uci[2:4]), uci[4:]
        state = R.apply(state, Action("move", seat, frm, to, promotion)).state
        plies += 1
    if state.result is None or len(state.result.winners) == 2:
        return 0.5, times
    return (1.0 if state.result.winners == (ours,) else 0.0), times


async def match(level: str, games: int, stockfish: StockfishClient) -> tuple[float, list[float]]:
    points, times = 0.0, []
    for n in range(games):
        p, t = await game(n, level, stockfish)
        points += p
        times += t
        print(f"  game {n + 1}/{games}: {p}", flush=True)
    return points / games, times


def report(level: str, budget: int, score: float, times: list[float]) -> None:
    p95 = statistics.quantiles(times, n=20)[-1] if len(times) >= 20 else max(times)
    print(
        f"{level}: budget {budget}, score {score:.0%} against Stockfish, "
        f"move {statistics.mean(times):.2f} s on average, {p95:.2f} s p95"
    )


async def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--games", type=int, default=20)
    parser.add_argument("--level", choices=sorted(bot.LEVELS), action="append")
    parser.add_argument("--search", action="store_true", help="bisect the budget toward 50%")
    parser.add_argument("--stockfish", default="/usr/games/stockfish")
    args = parser.parse_args()
    stockfish = StockfishClient([args.stockfish])
    try:
        for level in args.level or sorted(bot.LEVELS):
            spec = bot.LEVELS[level]
            low, high = spec.budget // 4, spec.budget * 4
            while True:
                score, times = await match(level, args.games, stockfish)
                report(level, bot.LEVELS[level].budget, score, times)
                if not args.search or abs(score - 0.5) <= 0.1 or high - low < spec.budget // 8:
                    break
                budget = bot.LEVELS[level].budget
                low, high = (budget, high) if score < 0.5 else (low, budget)
                bot.LEVELS[level] = replace(bot.LEVELS[level], budget=(low + high) // 2)
    finally:
        await stockfish.close()


if __name__ == "__main__":
    asyncio.run(main())
```

- [ ] **Step 6: Run the same tests and watch them pass.**

Expected (backend): 47 passed.

- [ ] **Step 7: The gate.**

```bash
cd backend && uv run pytest -q && uv run pytest -q -m "rooms or slow" -n auto \
  && uv run mypy --strict app && uv run ruff check && uv run ruff format --check \
  && uv run lint-imports && uv run alembic check
```

- [ ] **Step 8: Commit and open the PR.**

`pr.md` holds the commit's body, the Review Focus items the task closes and the gate's results.

```bash
git add -A .github backend
git status --short  # nothing else, never .claude/settings.json
git commit -F - <<'EOF'
feat(bots): every bot decision thought once, in worker processes, with Stockfish on clean chess positions and our own search for the rest

The match service only checks that a bot seat is pending before it schedules the step, and the
step thinks the decision once in the bot runner's process pool (spawned workers, warmed at
start-up; inline when there are none, as in tests), from the game's registry and the seat's own
stream of the match seed. For chess the order is the book, then Stockfish on a position with no
chaos (one process, one question at a time, a time limit, a fresh process after a failure or a
cancelled question), then our search; a failed or disallowed answer goes back to our search, and
without the binary the server starts with a warning. A calibration script plays each level
against its Stockfish pair.
EOF
git push -u origin feat/f3-bot-runner
gh pr create --title "$(git log -1 --format=%s)" --body-file pr.md
```


---

### Task 8: Chess rooms

**Branch:** `feat/f3-chess-rooms` · **Owner:** platform-coder; the protocol and form types (frontend) · **PR:** `feat(chess): chess rooms: the room config, the adapter, a server-timed chess clock with its flag, a loss by abandonment, the rematch's colours, the protocol and Stockfish in the image`

Spec F3 §3.1, §3.3, §3.4, §7.1 and §7.3. A chess room has two seats, a clock (5+3, 10+5, 15+10 or none) and the AI's level. The adapter's hooks (decision 10) let the service time every move from the start of the turn and stamp it before applying and logging the action. The service drops the flag at the instant the seat's clock reaches zero and stops the clock in a pause. After a restart the turn begins again, so downtime is never charged. A person away past the grace loses by abandonment. In a rematch whoever played black plays white, stored with the seats (`white`), so recovery and the seed check build the same engine. A won draft's discard is timed like a turn (RF-2). The protocol and OpenAPI types learn chess, while the hub still offers only 21 and poker. Every chess setting joins the room-setting property test, and the image installs Stockfish.

**Files:**
- Modify: `backend/Dockerfile`, `backend/app/api/rooms.py`, `backend/app/services/games.py`, `backend/app/services/matches.py`, `backend/app/services/recovery.py`, `backend/app/services/room_config.py`, `backend/app/services/runtime.py`, `backend/app/services/verification.py`, `frontend/src/games/RoomConfigForm.tsx`, `frontend/src/games/config.ts`, `frontend/src/net/openapi.json`, `frontend/src/net/protocol.ts`, `frontend/src/net/schema.d.ts`, `frontend/src/pages/RoomPage.tsx`
- Test: `backend/tests/integration/test_chess_rooms.py`, `backend/tests/integration/test_rooms_api.py`, `backend/tests/property/test_every_room_setting.py`

**Interfaces:**
- Consumes: Tasks 4 to 7; the room and match lifecycle; the pause of #71.
- Produces: `ChessRoomConfig(game="chess", seats=2, clock, ai_level, events_mode, chosen_events, fill_with_bots)`, `CLOCKS`, `AnyRoomConfig`; `MatchSeats(kinds, hands, white)` with `from_rows()`; the `GameAdapter` hooks `turn_key`, `clock_left`, `stamp`, `abandon_action`, `black_seat` and the `clock` timer kind; `CHESS` in `GAMES`; `RoomRuntime.turn`, `Pause.since`; `match_view.clock_started_at`; frontend `ChessRoomConfig`, `ChessView`, `ChessPly`, `DEFAULT_CONFIGS.chess`.

- [ ] **Step 1: Write the failing tests.**

Create `backend/tests/integration/test_chess_rooms.py` (the whole file):

```python
"""Chess rooms (spec F3 §3, §7.1): a match against the AI to the end, the server's chess clock
(each move timed by the server, the flag, the pause, a restart), abandonment and the rematch's
colours."""

from __future__ import annotations

import asyncio
import random
from dataclasses import replace
from typing import Any

import pytest
from fastapi import FastAPI

from app.core.config import Settings
from app.db.models import User
from app.db.repositories import rooms as repo
from app.engine.chess.board import WHITE
from app.engine.chess.state import Phase as ChessPhase
from app.services.matches import MatchService
from app.services.recovery import recover
from app.services.room_config import CLOCKS, ChessRoomConfig
from app.services.rooms import RoomService
from app.services.runtime import RoomRegistry, RoomRuntime
from app.services.verification import verify_match
from tests.integration.test_realtime import FakeConnection, eventually, make_user


async def seated(
    app: FastAPI, rooms: RoomService, name: str, config: ChessRoomConfig, *, friend: bool = False
) -> tuple[RoomRuntime, FakeConnection, User, tuple[FakeConnection, User] | None]:
    """A chess room with me on seat 0 and, if asked, a friend on seat 1 (else the AI)."""
    me = await make_user(app, name)
    room, token = await rooms.create(me, config)
    conn = FakeConnection()
    await rooms.join(conn, me, token)
    await rooms.take_seat(conn, me, 0)
    other = None
    if friend:
        mate, c_mate = await make_user(app, f"{name}_f"), FakeConnection()
        await rooms.join(c_mate, mate, token)
        await rooms.take_seat(c_mate, mate, 1)
        other = (c_mate, mate)
    await rooms.start_match(conn, me)
    return room, conn, me, other


def my_turn(room: RoomRuntime, seat: int) -> bool:
    """Whether the seat has something to do now: a move, a Metamorfose offer or a discard."""
    match = room.match
    if match is None or match.finished:
        return False
    legal = match.adapter.rules.legal_actions(match.state, seat)
    return bool({"move", "metamorph", "discard_card"} & set(legal))


async def move(
    rooms: RoomService,
    room: RoomRuntime,
    conn: FakeConnection,
    user: User,
    rng: random.Random,
    **extra: Any,
) -> None:
    """One of my legal moves, as the client sends it."""
    match = room.match
    assert match is not None
    seat = match.seat_of(user.id)
    assert seat is not None
    choice = rng.choice(match.adapter.rules.view(match.state, seat)["you"]["moves"])
    payload = {"kind": "move", "from": choice["from"], "to": choice["to"], **extra}
    if choice["promotion"]:
        payload["promotion"] = choice["promotion"][0]
    await rooms.submit(conn, user, match.id, match.version, payload)


async def logged(app: FastAPI, room: RoomRuntime) -> list[Any]:
    assert room.match is not None
    async with app.state.db.session() as session:
        return list(await repo.actions(session, room.match.id))


async def test_a_room_against_the_ai_plays_to_the_end(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    config = ChessRoomConfig(ai_level="beginner", events_mode="random", clock="5+3")
    room, conn, me, _ = await seated(app, rooms, "ch_full", config)
    rng = random.Random(1)
    while room.match is not None and not room.match.finished:
        await eventually(lambda: my_turn(room, 0) or bool(room.match and room.match.finished))
        if my_turn(room, 0):
            match = room.match
            if "metamorph" in match.adapter.rules.legal_actions(match.state, 0):
                await rooms.submit(
                    conn, me, match.id, match.version, {"kind": "metamorph", "index": 0}
                )
            elif "discard_card" in match.adapter.rules.legal_actions(match.state, 0):
                await rooms.submit(
                    conn, me, match.id, match.version, {"kind": "discard_card", "index": 0}
                )
            else:
                await move(rooms, room, conn, me, rng)
    assert room.match is not None
    over = conn.last("match_over")
    assert over is not None and over["result"]["data"]["reason"]
    assert (await verify_match(app.state.db, room.match.id)).ok
    async with app.state.db.session() as session:
        row = await repo.get_match(session, room.match.id)
    assert row is not None and row.game == "chess"
    assert [seat.get("bot_style") for seat in row.seats] == [None, "beginner"]


async def test_the_server_times_each_move_and_ignores_a_client_s_time(
    app: FastAPI, services: Any
) -> None:
    rooms, _ = services
    config = ChessRoomConfig(events_mode="off", clock="5+3")
    room, conn, me, _ = await seated(app, rooms, "ch_time", config)
    await eventually(lambda: my_turn(room, 0))
    view = conn.last("match_view")
    assert view is not None and isinstance(view["clock_started_at"], int)
    await asyncio.sleep(0.2)
    await move(rooms, room, conn, me, random.Random(2), elapsed_ms=1)  # a client's claim, ignored
    mine = [row.action for row in await logged(app, room) if row.actor == f"user:{me.id}"]
    assert 200 <= mine[-1]["elapsed_ms"] < 2000
    assert room.match is not None
    assert room.match.state.clocks[0] == 300_000 - mine[-1]["elapsed_ms"] + 3_000
    bots = [row.action for row in await logged(app, room) if row.actor == "bot"]
    assert all(action["elapsed_ms"] >= 1 for action in bots)  # the AI's thinking is on its clock


async def test_the_flag_falls_when_my_time_runs_out(
    app: FastAPI, services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setitem(CLOCKS, "5+3", (1, 0))  # one second each
    rooms, _ = services
    config = ChessRoomConfig(clock="5+3", ai_level="beginner")
    room, conn, _, _ = await seated(app, rooms, "ch_flag", config)
    await eventually(lambda: bool(room.match and room.match.finished), timeout=5)
    over = conn.last("match_over")
    assert over is not None and over["result"]["data"]["reason"] == "time"
    flag = (await logged(app, room))[-1]
    assert flag.actor == "system" and flag.action["kind"] == "flag"
    assert flag.action["elapsed_ms"] >= 1000


async def test_a_won_draft_s_discard_is_timed_like_a_turn_with_or_without_a_clock(
    app: FastAPI, services: Any
) -> None:
    """Whoever wins the draft with a full hand picks the card to drop within a turn's time, not
    on the chess clock; past it the oldest card goes and the match ends (spec F3 §4.1)."""
    rooms, _ = services
    for clock in ("15+10", "none"):
        config = ChessRoomConfig(events_mode="draft", clock=clock)
        room, _, me, other = await seated(app, rooms, f"ch_drop_{clock[:2]}", config, friend=True)
        assert other is not None and room.match is not None
        match = room.match
        full = ("chess.lava", "chess.ice", "chess.fog")
        stake = replace(match.state.draft, stake="chess.mutation")
        match.state = replace(match.state, hands=(full, ()), draft=stake)
        await rooms.submit(*other, match.id, match.version, {"kind": "resign"})
        assert match.state.phase is ChessPhase.DISCARDING and not match.finished
        await eventually(lambda live=match: live.finished, timeout=3)  # a turn: 0.2 s in tests
        assert room.hands[f"user:{me.id}"] == ("chess.ice", "chess.fog", "chess.mutation")
        last = (await logged(app, room))[-1]
        assert last.actor == "system" and last.action["kind"] == "flag"


async def test_a_pause_stops_my_chess_clock(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    room, conn, me, _ = await seated(app, rooms, "ch_pause", ChessRoomConfig(events_mode="off"))
    await eventually(lambda: my_turn(room, 0))
    await rooms.pause(conn, me)
    await asyncio.sleep(0.4)
    await rooms.resume(conn, me)
    await move(rooms, room, conn, me, random.Random(3))
    mine = [row.action for row in await logged(app, room) if row.actor == f"user:{me.id}"]
    assert mine[-1]["elapsed_ms"] < 300  # the paused time is not on my clock


async def test_a_player_who_stays_away_loses_by_abandonment(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    room, conn, _, other = await seated(
        app, rooms, "ch_gone", ChessRoomConfig(events_mode="off"), friend=True
    )
    assert other is not None
    await rooms.leave(*other)  # the grace is 0.05 s in these tests (spec: 90 s)
    await eventually(lambda: bool(room.match and room.match.finished))
    over = conn.last("match_over")
    assert over is not None and over["result"]["data"]["reason"] == "forfeit"
    assert over["result"]["winners"] == [0]


async def test_a_rematch_gives_white_to_whoever_played_black(app: FastAPI, services: Any) -> None:
    rooms, _ = services
    room, conn, me, other = await seated(
        app, rooms, "ch_colors", ChessRoomConfig(events_mode="off"), friend=True
    )
    assert other is not None and room.match is not None
    first = room.match.state.colors
    await rooms.submit(conn, me, room.match.id, room.match.version, {"kind": "resign"})
    await rooms.start_match(conn, me)
    assert room.match.state.colors == (first[1], first[0])
    async with app.state.db.session() as session:
        row = await repo.get_match(session, room.match.id)
    assert row is not None
    white = room.match.state.colors.index(WHITE)
    assert [bool(seat.get("white")) for seat in row.seats] == [s == white for s in (0, 1)]


async def test_a_restart_resumes_the_clock_without_charging_the_downtime(
    app: FastAPI, services: Any, fast: Settings
) -> None:
    rooms, _ = services
    room, _, me, _ = await seated(app, rooms, "ch_boot", ChessRoomConfig(events_mode="off"))
    await eventually(lambda: my_turn(room, 0))
    assert room.match is not None
    left = room.match.state.clocks[0]
    room.cancel_tasks()
    await asyncio.sleep(0.4)  # the server is down
    slow = fast.model_copy(update={"reconnect_grace_seconds": 60})  # nobody has reconnected yet
    matches2 = MatchService(app.state.db, slow, app.state.bots)
    rooms2 = RoomService(app.state.db, slow, RoomRegistry(), matches2)
    try:
        await recover(rooms2, matches2)
        again = rooms2.registry.by_id(room.id)
        assert again is not None and again.match is not None and again.turn is not None
        assert again.match.state.clocks[0] == left
        async with again.lock:
            await matches2.submit(
                again,
                me.id,
                again.match.id,
                again.match.version,
                {"kind": "move", **_first_move(again)},
            )
        mine = [row.action for row in await logged(app, again) if row.actor == f"user:{me.id}"]
        assert mine[-1]["elapsed_ms"] < 300
    finally:
        for other in rooms2.registry.all():
            other.cancel_tasks()


def _first_move(room: RoomRuntime) -> dict[str, Any]:
    assert room.match is not None
    choice = room.match.adapter.rules.view(room.match.state, 0)["you"]["moves"][0]
    return {"from": choice["from"], "to": choice["to"]}
```

Apply to `backend/tests/integration/test_rooms_api.py`:

```diff
diff --git a/backend/tests/integration/test_rooms_api.py b/backend/tests/integration/test_rooms_api.py
index b163082..f9b5c4b 100644
--- a/backend/tests/integration/test_rooms_api.py
+++ b/backend/tests/integration/test_rooms_api.py
@@ -33,8 +33,16 @@ async def test_events_catalog_filters_by_game(client: AsyncClient) -> None:
     everything = (await client.get("/api/events")).json()
     games = [card["game"] for card in everything]
     assert (games.count("blackjack"), games.count("poker"), games.count("chess")) == (4, 4, 6)
-    # Chess cards are in the catalog, but no room plays chess yet (the platform task opens it).
-    assert (await client.get("/api/events", params={"game": "chess"})).status_code == 422
+    chess = (await client.get("/api/events", params={"game": "chess"})).json()
+    assert {card["id"] for card in chess} == {
+        "chess.lava",
+        "chess.ice",
+        "chess.role_swap",
+        "chess.fog",
+        "chess.mutation",
+        "chess.metamorphosis",
+    }
+    assert (await client.get("/api/events", params={"game": "go"})).status_code == 422
 
 
 async def test_a_guest_creates_a_room_and_anyone_with_the_link_sees_its_summary(
```

Apply to `backend/tests/property/test_every_room_setting.py`:

```diff
diff --git a/backend/tests/property/test_every_room_setting.py b/backend/tests/property/test_every_room_setting.py
index bffdf97..eeffa37 100644
--- a/backend/tests/property/test_every_room_setting.py
+++ b/backend/tests/property/test_every_room_setting.py
@@ -2,10 +2,11 @@
 
 Each setting gets one seeded match whose seats mix the ways a seat is played in a room: a person
 choosing any legal action (chaos cards included, on and off turn), a person who keeps every chaos
-card, a bot of the room's rotation, the bot that takes over a disconnected person, and the turn
-clock running out. After every action
-the engine's invariants hold; at the end the match has an outcome, and its action log, sent
-through the adapter's JSON codec as the event store keeps it, replays to the same final state.
+card, a bot of the room's rotation, the bot that takes over a disconnected person (chess: a
+person who leaves and loses by abandonment), and the turn clock running out (chess: the flag).
+After every action the engine's invariants hold; at the end the match has an outcome, and its
+action log, sent through the adapter's JSON codec as the event store keeps it, replays to the
+same final state.
 """
 
 from __future__ import annotations
@@ -15,6 +16,7 @@ import itertools
 import json
 import random
 from collections.abc import Iterator
+from dataclasses import replace
 from typing import Any, get_args
 
 import pytest
@@ -23,13 +25,25 @@ from hypothesis import strategies as st
 
 from app.engine.blackjack.events import BLACKJACK_CARDS
 from app.engine.blackjack.state import Phase as BlackjackPhase
+from app.engine.bots import chess as chess_bot
+from app.engine.chess.board import BLACK, WHITE
+from app.engine.chess.events import CHESS_CARDS
+from app.engine.chess.movegen import in_check
+from app.engine.chess.state import Phase as ChessPhase
 from app.engine.core.rng import Rng
 from app.engine.core.types import EngineError
 from app.engine.events.modes import EventsMode
 from app.engine.poker.events import POKER_CARDS
 from app.engine.poker.state import Phase as PokerPhase
-from app.services.games import BLACKJACK, POKER, GameAdapter
-from app.services.room_config import BlackjackRoomConfig, EventsModeName, PokerRoomConfig
+from app.services.games import BLACKJACK, CHESS, POKER, GameAdapter, MatchSeats
+from app.services.room_config import (
+    AiLevel,
+    BlackjackRoomConfig,
+    ChessRoomConfig,
+    ClockName,
+    EventsModeName,
+    PokerRoomConfig,
+)
 from tests.property.test_blackjack_properties import check_transition, check_views
 
 SEATS = range(2, 7)
@@ -37,7 +51,11 @@ MODES: tuple[str, ...] = get_args(EventsModeName)
 # A person who plays a chaos card now and then, one who keeps every card, a bot of the room's
 # rotation and the bot that takes over a disconnected person.
 SEAT_KINDS = ("person", "keeper", "bot", "takeover")
+CHESS_SEAT_KINDS = ("person", "keeper", "bot", "leaves")
 MAX_ACTIONS = 40_000
+# The chess bot's levels differ by their search budget; a few dozen positions keep 48 settings fast.
+TINY_LEVELS = {name: replace(level, budget=40) for name, level in chess_bot.LEVELS.items()}
+CHESS_SECRETS = frozenset({"rng", "key", "buffer", "counter", "seed", "chaos_rng", "draft_rng"})
 POKER_SECRETS = frozenset(
     {"deck", "deck_pos", "hole", "secret", "seed", "key", "deck_rng", "events_rng", "draft_rng"}
 )
@@ -75,6 +93,69 @@ def poker_rooms() -> Iterator[PokerRoomConfig]:
         )
 
 
+def chess_rooms() -> Iterator[ChessRoomConfig]:
+    cards = tuple(c.id for c in CHESS_CARDS)
+    for clock, mode, level in itertools.product(get_args(ClockName), MODES, get_args(AiLevel)):
+        yield ChessRoomConfig(clock=clock, ai_level=level, **_events(mode, cards))
+
+
+def _check_chess(after: Any) -> None:
+    """The golden rule (spec F3 §4.3): the side not to move is never in check. Views hold no
+    secret, never another seat's chaos hand, and none of the other side's pieces in the Fog while
+    the match is played."""
+    pos = after.pos
+    if after.phase is not ChessPhase.OVER:
+        assert not in_check(replace(pos, turn=1 - pos.turn)), "the chaos left a king in check"
+    for seat in (0, 1):
+        view = CHESS.rules.view(after, seat)
+        json.dumps(view)
+        mine = {k: v for k, v in view.items() if k != "you"}
+        assert not _keys(mine) & CHESS_SECRETS
+        assert all(s["chaos_hand"] is None for s in view["seats"])  # hands show only in "you"
+        assert view["you"]["chaos_hand"] == list(after.hands[seat])
+        if seat in after.fog and after.phase is ChessPhase.PLAYING:  # the end lifts the Fog
+            theirs = str.islower if after.colors[seat] == WHITE else str.isupper
+            assert not any(theirs(ch) for ch in view["board"]), "the Fog let a piece through"
+    assert after.colors in ((WHITE, BLACK), (BLACK, WHITE))
+
+
+def _chess_person(state: Any, seat: int, rng: random.Random, keeps: bool, leaves: bool) -> Any:
+    """A person at the board: mostly moves, now and then a chaos card, a takeback or a draw
+    offer, rarely resigns; one who leaves loses by abandonment at some point. The server stamps
+    each move with the time it took, which sometimes runs the clock out."""
+    rules, legal = CHESS.rules, CHESS.rules.legal_actions(state, seat)
+    if leaves and rng.random() < 0.01:
+        return CHESS.abandon_action(seat)  # type: ignore[misc]
+    roll = rng.random()
+    if "discard_card" in legal:
+        return rules.parse_action(seat, {"kind": "discard_card", "index": rng.randrange(3)})
+    if "metamorph" in legal:
+        offers = CHESS.rules.view(state, seat)["you"]["offers"]
+        return rules.parse_action(seat, {"kind": "metamorph", "index": rng.randrange(len(offers))})
+    if "play_card" in legal and not keeps and roll < 0.08:
+        index = rng.choice(rules.playable_indices(state, seat))
+        return rules.parse_action(seat, {"kind": "play_card", "index": index})
+    for kind, chance in (
+        ("accept_draw", 0.3),
+        ("takeback", 0.05),
+        ("offer_draw", 0.01),
+        ("resign", 0.002),
+    ):
+        if kind in legal and rng.random() < chance:
+            return rules.parse_action(seat, {"kind": kind})
+    if "move" not in legal:
+        return rules.parse_action(seat, {"kind": "resign"})
+    move = rng.choice(CHESS.rules.view(state, seat)["you"]["moves"])
+    payload = {"kind": "move", "from": move["from"], "to": move["to"]}
+    options = move["promotion"]
+    if options:
+        payload["promotion"] = rng.choice(options) if isinstance(options, list) else options
+    action = rules.parse_action(seat, payload)
+    left = CHESS.clock_left(state, seat)  # type: ignore[misc]
+    spent = rng.uniform(0, 30) if left is None else rng.uniform(0, min(left / 1000 * 1.02, 30))
+    return CHESS.stamp(action, spent)  # type: ignore[misc]
+
+
 def _chips(state: Any) -> int:
     return sum(p.chips + p.invested for p in state.players)
 
@@ -124,7 +205,13 @@ def _person(adapter: GameAdapter, state: Any, seat: int, rng: random.Random, kee
 
 
 def _next(
-    adapter: GameAdapter, state: Any, kinds: list[str], seed: bytes, step: int, rng: random.Random
+    adapter: GameAdapter,
+    room: Any,
+    state: Any,
+    kinds: list[str],
+    seed: bytes,
+    step: int,
+    rng: random.Random,
 ) -> Any:
     rules = adapter.rules
     # Off turn, a person may play a chaos card now and then (poker: any time in a hand).
@@ -143,34 +230,53 @@ def _next(
     pending = rules.pending_seats(state)
     assert pending, "someone always has to act"
     seat = rng.choice(pending)
-    if rng.random() < 0.03:  # the turn clock runs out, whoever holds the seat
+    if adapter is CHESS:
+        left = CHESS.clock_left(state, seat)  # type: ignore[misc]
+        if left is not None and rng.random() < 0.01:  # the flag falls, whoever holds the seat
+            return CHESS.stamp(CHESS.timeout_action(seat), left / 1000)  # type: ignore[misc]
+        if kinds[seat] != "bot":
+            keeps, leaves = kinds[seat] == "keeper", kinds[seat] == "leaves"
+            return _chess_person(state, seat, rng, keeps, leaves)
+    elif rng.random() < 0.03:  # the turn clock runs out, whoever holds the seat
         return adapter.timeout_action(seat)
     if kinds[seat] in ("person", "keeper"):
         return _person(adapter, state, seat, rng, keeps=kinds[seat] == "keeper")
-    style = adapter.bot_style(seat) if kinds[seat] == "bot" else adapter.takeover_style
+    style = adapter.bot_style(room, seat) if kinds[seat] == "bot" else adapter.takeover_style
     bot_rng = Rng.from_seed(seed, f"bots:{step}:{seat}")
     payload = adapter.bot_decide(rules.view(state, seat), style, bot_rng)
     if payload is None:  # a bot with nothing to say waits for its clock
         return adapter.timeout_action(seat)
-    return rules.parse_action(seat, payload)
+    action = rules.parse_action(seat, payload)
+    return adapter.stamp(action, rng.uniform(0, 2)) if adapter.stamp else action
+
+
+OVER = {"blackjack": BlackjackPhase.OVER, "poker": PokerPhase.OVER, "chess": ChessPhase.OVER}
+CARDS = {"blackjack": BLACKJACK_CARDS, "poker": POKER_CARDS, "chess": CHESS_CARDS}
 
 
 def play_room(adapter: GameAdapter, room: Any, seed: bytes, rng: random.Random) -> None:
     rules = adapter.rules
-    over = PokerPhase.OVER if adapter is POKER else BlackjackPhase.OVER
-    cards = [c.id for c in (POKER_CARDS if adapter is POKER else BLACKJACK_CARDS)]
+    over = OVER[adapter.game_id]
+    cards = [c.id for c in CARDS[adapter.game_id]]
     # The room's carried chaos hands, from an earlier match: half the seats start full, so a
     # draft won there brings a 4th card and its discard.
     sizes = (0, 1, 2, 3, 3, 3)
     hands = tuple(tuple(rng.choices(cards, k=rng.choice(sizes))) for _ in range(room.seats))
-    kinds = [rng.choice(SEAT_KINDS) for _ in range(room.seats)]
-    config = adapter.build_config(room, room.seats, hands)
-    state = rules.setup(config, seed)
+    kinds = [
+        rng.choice(CHESS_SEAT_KINDS if adapter is CHESS else SEAT_KINDS) for _ in range(room.seats)
+    ]
+    # A bot sits as a bot; everyone else is a person, even one a bot later plays for.
+    seats = MatchSeats(
+        kinds=tuple("bot" if kind == "bot" else "user" for kind in kinds),
+        hands=hands,
+        white=rng.choice((None, 0, 1)) if adapter is CHESS else None,  # a rematch picks white
+    )
+    state = rules.setup(adapter.build_config(room, seats), seed)
     log: list[dict[str, Any]] = []
     for step in range(MAX_ACTIONS):
         if state.phase is over:
             break
-        action = _next(adapter, state, kinds, seed, step, rng)
+        action = _next(adapter, room, state, kinds, seed, step, rng)
         before = state
         try:
             transition = rules.apply(state, action)
@@ -179,11 +285,16 @@ def play_room(adapter: GameAdapter, room: Any, seed: bytes, rng: random.Random)
         state = transition.state
         if adapter is POKER:
             _check_poker(before, state, room.seats)
+        elif adapter is CHESS:
+            _check_chess(state)
         else:
             check_transition(before, transition)
             check_views(state)
         # At most 3 chaos cards; a 4th only while its owner picks which old one to discard.
-        assert all(len(p.chaos_hand) <= 3 + p.pending_discard for p in _people(state))
+        if adapter is CHESS:
+            assert all(len(state.hands[s]) <= 3 + state.pending_discard[s] for s in (0, 1))
+        else:
+            assert all(len(p.chaos_hand) <= 3 + p.pending_discard for p in _people(state))
         stored = adapter.action_to_json(action)
         assert adapter.action_from_json(json.loads(json.dumps(stored))) == action
         log.append(stored)
@@ -192,14 +303,17 @@ def play_room(adapter: GameAdapter, room: Any, seed: bytes, rng: random.Random)
     outcome = rules.outcome(state)
     assert outcome is not None and outcome.winners
     # The event store's log rebuilds the match exactly (recovery after a restart).
-    again = rules.setup(adapter.build_config(room, room.seats, hands), seed)
+    again = rules.setup(adapter.build_config(room, seats), seed)
     for stored in log:
         again = rules.apply(again, adapter.action_from_json(stored)).state
     assert again == state
 
 
-def _name(room: BlackjackRoomConfig | PokerRoomConfig) -> str:
-    """A test id like ``6seats-draft-r20`` or ``6seats-random-2000chips-nolimit-turbo``."""
+def _name(room: BlackjackRoomConfig | PokerRoomConfig | ChessRoomConfig) -> str:
+    """A test id like ``6seats-draft-r20``, ``6seats-random-2000chips-nolimit-turbo`` or
+    ``chess-draft-5+3-strong``."""
+    if isinstance(room, ChessRoomConfig):
+        return f"chess-{room.events_mode}-{room.clock}-{room.ai_level}"
     head = f"{room.seats}seats-{room.events_mode}"
     if isinstance(room, BlackjackRoomConfig):
         return f"{head}-r{room.total_rounds}"
@@ -223,6 +337,15 @@ def test_every_poker_room_plays_to_the_end(room: PokerRoomConfig) -> None:
     play_room(POKER, room, _seed("poker", room), random.Random(repr(room)))
 
 
+@pytest.mark.rooms  # 48 settings: run with the poker ones
+@pytest.mark.parametrize("room", list(chess_rooms()), ids=_name)
+def test_every_chess_room_plays_to_the_end(
+    room: ChessRoomConfig, monkeypatch: pytest.MonkeyPatch
+) -> None:
+    monkeypatch.setattr(chess_bot, "LEVELS", TINY_LEVELS)
+    play_room(CHESS, room, _seed("chess", room), random.Random(repr(room)))
+
+
 @settings(max_examples=40, deadline=None)
 @given(
     game=st.sampled_from(["21", "poker"]),
@@ -236,3 +359,19 @@ def test_any_room_with_any_seed_plays_to_the_end(
     rooms = list(blackjack_rooms() if game == "21" else poker_rooms())
     adapter = BLACKJACK if game == "21" else POKER
     play_room(adapter, rooms[index % len(rooms)], seed, random.Random(choices))
+
+
+@pytest.mark.rooms
+@settings(max_examples=20, deadline=None)
+@given(
+    index=st.integers(0, 10_000),
+    seed=st.binary(min_size=16, max_size=16),
+    choices=st.integers(0, 2**32),
+)
+def test_any_chess_room_with_any_seed_plays_to_the_end(
+    index: int, seed: bytes, choices: int
+) -> None:
+    rooms = list(chess_rooms())
+    with pytest.MonkeyPatch.context() as patch:
+        patch.setattr(chess_bot, "LEVELS", TINY_LEVELS)
+        play_room(CHESS, rooms[index % len(rooms)], seed, random.Random(choices))
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd backend && uv run pytest -q tests/integration/test_chess_rooms.py tests/integration/test_rooms_api.py tests/property/test_every_room_setting.py
```

Expected: 2 errors. They fail because the new code is not there yet: `ImportError: cannot import name 'CHESS' from 'app.services.games' (/home/gabhriel/projects/game/.worktrees/f3-plancap/backend/app/services/games.py)`; `ImportError: cannot import name 'CLOCKS' from 'app.services.room_config' (/home/gabhriel/projects/game/.worktrees/f3-plancap/backend/app/services/room_config.py)`.

- `ERROR tests/integration/test_chess_rooms.py`
- `ERROR tests/property/test_every_room_setting.py`

- [ ] **Step 3: The services.**

Apply to `backend/app/api/rooms.py`:

```diff
diff --git a/backend/app/api/rooms.py b/backend/app/api/rooms.py
index 62c8ba6..c8839f3 100644
--- a/backend/app/api/rooms.py
+++ b/backend/app/api/rooms.py
@@ -81,6 +81,8 @@ async def room_summary(token: str, request: Request) -> RoomSummary:
 
 
 @router.get("/events")
-async def events_catalog(game: Literal["blackjack", "poker"] | None = None) -> list[EventCardOut]:
+async def events_catalog(
+    game: Literal["blackjack", "poker", "chess"] | None = None,
+) -> list[EventCardOut]:
     cards = CATALOG.for_game(game) if game else CATALOG.all()
     return [EventCardOut.model_validate(card.metadata()) for card in cards]
```

Apply to `backend/app/services/games.py`:

```diff
diff --git a/backend/app/services/games.py b/backend/app/services/games.py
index 9a9e38e..4138ac0 100644
--- a/backend/app/services/games.py
+++ b/backend/app/services/games.py
@@ -2,38 +2,77 @@
 
 from __future__ import annotations
 
-from collections.abc import Callable, Mapping, Sequence
-from dataclasses import dataclass
+import math
+from collections.abc import Callable, Hashable, Mapping, Sequence
+from dataclasses import dataclass, replace
 from typing import Any, Literal
 
 from app.engine.blackjack.rules import BlackjackRules
 from app.engine.blackjack.state import Action, BlackjackConfig, BlackjackState, EventsMode, Phase
 from app.engine.bots.blackjack import decide as blackjack_decide
+from app.engine.bots.chess import decide as chess_decide
 from app.engine.bots.poker import ROTATION
 from app.engine.bots.poker import decide as poker_decide
+from app.engine.chess.board import BLACK, square, square_name
+from app.engine.chess.rules import ChessRules
+from app.engine.chess.state import Action as ChessAction
+from app.engine.chess.state import ChessConfig, ChessState
+from app.engine.chess.state import Phase as ChessPhase
 from app.engine.core.rng import Rng
 from app.engine.poker.rules import PokerRules
 from app.engine.poker.state import Action as PokerAction
 from app.engine.poker.state import PokerConfig
-from app.services.room_config import BlackjackRoomConfig, PokerRoomConfig
+from app.services.room_config import CLOCKS, BlackjackRoomConfig, ChessRoomConfig, PokerRoomConfig
 
-TimerKind = Literal["bet", "turn"]
+# "clock": a chess clock, the seat to move's own time left (spec F3 §3.3); the others are the
+# room's fixed timers for a bet or a turn.
+TimerKind = Literal["bet", "turn", "clock"]
 Hands = tuple[tuple[str, ...], ...]
 BotDecide = Callable[[dict[str, Any], str | None, Rng], dict[str, Any] | None]
 
 
+@dataclass(frozen=True)
+class MatchSeats:
+    """Who sits in a match, as its stored seats keep it: a person or a bot on each seat, the chaos
+    hands carried from the room, and (chess) the seat that plays white when the room chose it."""
+
+    kinds: tuple[str, ...]  # "user" or "bot" per seat
+    hands: Hands
+    white: int | None = None  # None: the engine draws it from the seed
+
+    @classmethod
+    def from_rows(cls, rows: Sequence[Mapping[str, Any]]) -> MatchSeats:
+        white = next((i for i, row in enumerate(rows) if row.get("white")), None)
+        return cls(
+            kinds=tuple(str(row["kind"]) for row in rows),
+            hands=tuple(tuple(row.get("initial_hand", [])) for row in rows),
+            white=white,
+        )
+
+
 @dataclass(frozen=True)
 class GameAdapter:
     game_id: str
     rules: Any
-    build_config: Callable[[Any, int, Hands], Any]
+    build_config: Callable[[Any, MatchSeats], Any]
     bot_decide: BotDecide  # (view, personality, the bot's random stream) -> payload
-    bot_style: Callable[[int], str | None]  # personality of the n-th bot seat of a match
+    bot_style: Callable[[Any, int], str | None]  # (room config, n) -> the n-th bot's personality
     takeover_style: str | None  # personality that plays for a disconnected human
     timer_kind: Callable[[Any], TimerKind]
     timeout_action: Callable[[int], Any]
     action_to_json: Callable[[Any], dict[str, Any]]
     action_from_json: Callable[[Mapping[str, Any]], Any]
+    # A chess clock (spec F3 §3.3). ``turn_key`` changes when a new turn starts (a chaos card
+    # played on my turn does not start one); ``clock_left`` is the seat's time left in ms (None
+    # without a clock); ``stamp`` writes the measured time into an action before it is applied.
+    turn_key: Callable[[Any], Hashable] | None = None
+    clock_left: Callable[[Any, int], int | None] | None = None
+    stamp: Callable[[Any, float], Any] | None = None
+    # What a seat that stays away past the grace does: None, a bot takes it over (21, poker);
+    # chess loses by abandonment instead (spec F3 §3.4).
+    abandon_action: Callable[[int], Any] | None = None
+    # The seat that played black, so a rematch gives it white (chess, spec F3 §3.2).
+    black_seat: Callable[[Any], int] | None = None
 
 
 def _codec(
@@ -59,15 +98,15 @@ def _codec(
 
 
 # ---------------------------------------------------------------------------------------- 21
-def _blackjack_config(cfg: Any, seats: int, hands: Hands) -> BlackjackConfig:
+def _blackjack_config(cfg: Any, seats: MatchSeats) -> BlackjackConfig:
     if not isinstance(cfg, BlackjackRoomConfig):
         raise TypeError("a 21 room needs a 21 config")
     return BlackjackConfig(
-        seats=seats,
+        seats=len(seats.kinds),
         total_rounds=cfg.total_rounds,
         events_mode=EventsMode(cfg.events_mode),
         chosen_events=tuple(cfg.chosen_events),
-        initial_hands=hands,
+        initial_hands=seats.hands,
     )
 
 
@@ -88,7 +127,7 @@ BLACKJACK = GameAdapter(
     rules=BlackjackRules(),
     build_config=_blackjack_config,
     bot_decide=_blackjack_bot,
-    bot_style=lambda n: None,
+    bot_style=lambda cfg, n: None,
     takeover_style=None,
     timer_kind=_blackjack_timer,
     timeout_action=lambda seat: Action("timeout", seat),
@@ -101,17 +140,17 @@ BLACKJACK = GameAdapter(
 HANDS_PER_LEVEL = {"slow": 15, "normal": 10, "turbo": 5}
 
 
-def _poker_config(cfg: Any, seats: int, hands: Hands) -> PokerConfig:
+def _poker_config(cfg: Any, seats: MatchSeats) -> PokerConfig:
     if not isinstance(cfg, PokerRoomConfig):
         raise TypeError("a poker room needs a poker config")
     return PokerConfig(
-        seats=seats,
+        seats=len(seats.kinds),
         starting_chips=cfg.starting_chips,
         hand_limit=cfg.hand_limit,
         hands_per_level=HANDS_PER_LEVEL[cfg.blind_speed],
         events_mode=EventsMode(cfg.events_mode),
         chosen_events=tuple(cfg.chosen_events),
-        initial_hands=hands,
+        initial_hands=seats.hands,
     )
 
 
@@ -124,7 +163,7 @@ POKER = GameAdapter(
     rules=PokerRules(),
     build_config=_poker_config,
     bot_decide=poker_decide,
-    bot_style=lambda n: ROTATION[n % len(ROTATION)],
+    bot_style=lambda cfg, n: ROTATION[n % len(ROTATION)],
     takeover_style="rock",  # spec F2 §3.4: A Rocha plays for a disconnected human
     timer_kind=lambda state: "turn",  # 30 s per decision
     timeout_action=lambda seat: PokerAction("timeout", seat),
@@ -132,7 +171,95 @@ POKER = GameAdapter(
     action_from_json=_pk_from_json,
 )
 
-GAMES: dict[str, GameAdapter] = {"blackjack": BLACKJACK, "poker": POKER}
+
+# ------------------------------------------------------------------------------------- chess
+def _chess_config(cfg: Any, seats: MatchSeats) -> ChessConfig:
+    if not isinstance(cfg, ChessRoomConfig):
+        raise TypeError("a chess room needs a chess config")
+    seconds, increment = CLOCKS[cfg.clock]
+    people = tuple(seat for seat, kind in enumerate(seats.kinds) if kind == "user")
+    return ChessConfig(
+        clock_ms=seconds * 1000,
+        increment_ms=increment * 1000,
+        white=seats.white,
+        events_mode=EventsMode(cfg.events_mode),
+        chosen_events=tuple(cfg.chosen_events),
+        initial_hands=seats.hands,
+        # A takeback only against the AI (one each), a draw offer only between two people.
+        takeback_seats=people if len(people) == 1 else (),
+        draw_offers=len(people) == 2,
+    )
+
+
+def _chess_clock_left(state: ChessState, seat: int) -> int | None:
+    return state.clocks[seat] if state.config.clock_ms else None
+
+
+def _chess_stamp(action: ChessAction, seconds: float) -> ChessAction:
+    """Moves and flags carry the time since the turn began (rounded up, so a flag at the instant
+    the clock reaches zero is never a millisecond short); a client never sends it."""
+    if action.kind in ("move", "flag"):
+        return replace(action, elapsed_ms=math.ceil(seconds * 1000))
+    return action
+
+
+_CHESS_FIELDS: dict[str, tuple[str, ...]] = {
+    "move": ("from", "to", "promotion", "elapsed_ms"),
+    "flag": ("elapsed_ms",),
+    "metamorph": ("index",),
+    "play_card": ("index",),
+    "discard_card": ("index",),
+}
+
+
+def _chess_to_json(action: ChessAction) -> dict[str, Any]:
+    out: dict[str, Any] = {"kind": action.kind, "seat": action.seat}
+    for name in _CHESS_FIELDS.get(action.kind, ()):
+        if name == "from":
+            out["from"] = square_name(action.frm)
+        elif name == "to":
+            out["to"] = square_name(action.to)
+        else:
+            out[name] = getattr(action, name)
+    return out
+
+
+def _chess_from_json(data: Mapping[str, Any]) -> ChessAction:
+    return ChessAction(
+        kind=data["kind"],
+        seat=int(data["seat"]),
+        frm=square(str(data["from"])) if "from" in data else -1,
+        to=square(str(data["to"])) if "to" in data else -1,
+        promotion=str(data.get("promotion", "")),
+        index=int(data.get("index", 0)),
+        elapsed_ms=int(data.get("elapsed_ms", 0)),
+    )
+
+
+CHESS = GameAdapter(
+    game_id="chess",
+    rules=ChessRules(),
+    build_config=_chess_config,
+    bot_decide=chess_decide,
+    bot_style=lambda cfg, n: cfg.ai_level,
+    takeover_style=None,  # nobody plays for a chess player who left: they lose by abandonment
+    # The chess clock times the moves; a won draft's discard gets a turn's time, as in poker.
+    timer_kind=lambda state: "clock" if state.phase is ChessPhase.PLAYING else "turn",
+    timeout_action=lambda seat: ChessAction("flag", seat),
+    action_to_json=_chess_to_json,
+    action_from_json=_chess_from_json,
+    turn_key=lambda state: (
+        state.phase is ChessPhase.PLAYING,
+        len(state.history),
+        state.takebacks_used,
+    ),
+    clock_left=_chess_clock_left,
+    stamp=_chess_stamp,
+    abandon_action=lambda seat: ChessAction("forfeit", seat),
+    black_seat=lambda state: state.colors.index(BLACK),
+)
+
+GAMES: dict[str, GameAdapter] = {"blackjack": BLACKJACK, "poker": POKER, "chess": CHESS}
 
 
 def adapter_for(game: str) -> GameAdapter:
```

Apply to `backend/app/services/matches.py`:

```diff
diff --git a/backend/app/services/matches.py b/backend/app/services/matches.py
index 0cb72e1..c1966ca 100644
--- a/backend/app/services/matches.py
+++ b/backend/app/services/matches.py
@@ -18,7 +18,7 @@ from app.engine.core.commit import seed_commit
 from app.engine.core.types import EngineError
 from app.engine.version import RULES_VERSION
 from app.services.bots import BotRunner
-from app.services.games import adapter_for
+from app.services.games import MatchSeats, adapter_for
 from app.services.runtime import LiveMatch, Pause, RoomRuntime, SeatSlot
 
 log = logging.getLogger("curinga.matches")
@@ -53,7 +53,7 @@ class MatchService:
                         name=f"Bot {index + 1}",
                         holder=f"bot:{index}",
                         lobby_index=index,
-                        bot_style=adapter.bot_style(bots),
+                        bot_style=adapter.bot_style(room.config, bots),
                     )
                 )
                 bots += 1
@@ -62,7 +62,9 @@ class MatchService:
             raise AppError("NOT_ENOUGH_PLAYERS", 409)
 
         hands = tuple(room.hands.get(slot.holder, ()) for slot in seats)
-        engine_config = adapter.build_config(room.config, len(seats), hands)
+        white = self._rematch_white(room, adapter, seats)
+        kinds = tuple(slot.kind for slot in seats)
+        engine_config = adapter.build_config(room.config, MatchSeats(kinds, hands, white))
         seed = secrets.token_bytes(16)
         match_id = uuid.uuid4()
         commit = seed_commit(seed, str(match_id))
@@ -79,7 +81,11 @@ class MatchService:
                     seed=seed,
                     rules_version=RULES_VERSION,
                     seats=[
-                        {**slot.to_json(), "initial_hand": list(hands[i])}
+                        {
+                            **slot.to_json(),
+                            "initial_hand": list(hands[i]),
+                            **({"white": True} if i == white else {}),
+                        }
                         for i, slot in enumerate(seats)
                     ],
                 ),
@@ -91,6 +97,7 @@ class MatchService:
         live.refresh_keys()
         room.match = live
         room.deadlines.clear()
+        room.turn = None
         self._clear_pause(room)
         room.pauses_used.clear()
         # A player who is gone when a rematch starts gets the usual grace, then a bot.
@@ -100,6 +107,16 @@ class MatchService:
         await self.after_change(room)
         return live
 
+    @staticmethod
+    def _rematch_white(room: RoomRuntime, adapter: Any, seats: list[SeatSlot]) -> int | None:
+        """Chess: whoever played black in the room's last match plays white now (spec F3 §3.2);
+        the first match of a series leaves it to the seed."""
+        previous = room.match
+        if adapter.black_seat is None or previous is None or previous.adapter is not adapter:
+            return None
+        holder = previous.seats[adapter.black_seat(previous.state)].holder
+        return next((i for i, slot in enumerate(seats) if slot.holder == holder), None)
+
     # ----------------------------------------------------------------- submit
     async def submit(
         self,
@@ -131,6 +148,10 @@ class MatchService:
         match = room.running_match()
         if match is None:
             raise AppError("MATCH_NOT_FOUND", 404)
+        if match.adapter.stamp is not None and room.turn is not None:
+            # The server's own measure of the turn, written into the action before it is applied
+            # and logged (a client never sends it).
+            action = match.adapter.stamp(action, time.monotonic() - room.turn[1])
         try:
             transition = match.adapter.rules.apply(match.state, action)
         except EngineError as exc:
@@ -227,6 +248,7 @@ class MatchService:
                 for seat, (key, deadline) in room.deadlines.items()
             },
             resume_at=None if alone else now + wait,
+            since=now,
         )
         if not alone:
             room.pause_task = asyncio.create_task(self._resume_later(room, wait))
@@ -250,6 +272,8 @@ class MatchService:
         if pause is not None:
             now = time.monotonic()
             room.deadlines = {seat: (key, now + left) for seat, (key, left) in pause.left.items()}
+            if room.turn is not None:  # a chess clock stood still in the pause
+                room.turn = (room.turn[0], room.turn[1] + now - pause.since)
         await self.after_change(room)
 
     def _clear_pause(self, room: RoomRuntime) -> None:
@@ -266,10 +290,23 @@ class MatchService:
 
     # ---------------------------------------------------- timers and bots
     async def after_change(self, room: RoomRuntime) -> None:
+        self._track_turn(room)
         self._schedule_timer(room)
         self._schedule_bot(room)
         await room.broadcast()
 
+    @staticmethod
+    def _track_turn(room: RoomRuntime) -> None:
+        """A chess clock's turn begins when its key changes (after a restart, it begins again:
+        the time the server was down is not charged, spec F3 §3.3)."""
+        match = room.running_match()
+        if match is None or match.adapter.turn_key is None:
+            room.turn = None
+            return
+        key = match.adapter.turn_key(match.state)
+        if room.turn is None or room.turn[0] != key:
+            room.turn = (key, time.monotonic())
+
     def _schedule_timer(self, room: RoomRuntime) -> None:
         if room.pause is not None:  # the clocks wait in the pause
             return
@@ -281,17 +318,20 @@ class MatchService:
             room.deadlines.clear()
             return
         rules = match.adapter.rules
-        seconds = (
-            self.settings.bet_seconds
-            if match.adapter.timer_kind(match.state) == "bet"
-            else self.settings.turn_seconds
-        )
+        kind = match.adapter.timer_kind(match.state)
+        seconds = self.settings.bet_seconds if kind == "bet" else self.settings.turn_seconds
         now = time.monotonic()
         waiting: dict[int, tuple[Any, float]] = {}
         for seat in rules.pending_seats(match.state):
             if match.seats[seat].is_bot_driven:
                 continue
             key = match.keys[seat]
+            if kind == "clock":  # the flag falls when the seat's own time runs out
+                assert match.adapter.clock_left is not None and room.turn is not None
+                left = match.adapter.clock_left(match.state, seat)
+                if left is not None:
+                    waiting[seat] = (key, room.turn[1] + left / 1000)
+                continue
             previous = room.deadlines.get(seat)
             waiting[seat] = previous if previous and previous[0] == key else (key, now + seconds)
         room.deadlines = waiting
@@ -390,6 +430,9 @@ class MatchService:
             seat = match.seat_of(user_id)
             if seat is None:
                 return
+            if match.adapter.abandon_action is not None:  # chess: a loss by abandonment
+                await self.apply(room, match.adapter.abandon_action(seat), actor="system")
+                return
             match.seats[seat].bot_controlled = True
             await self.after_change(room)
 
```

Apply to `backend/app/services/recovery.py`:

```diff
diff --git a/backend/app/services/recovery.py b/backend/app/services/recovery.py
index 62b3bdb..ec203bb 100644
--- a/backend/app/services/recovery.py
+++ b/backend/app/services/recovery.py
@@ -10,11 +10,11 @@ from app.db.models import Match, MatchAction, Room
 from app.db.repositories import rooms as repo
 from app.db.repositories import users as users_repo
 from app.engine.version import RULES_VERSION
-from app.services.games import adapter_for
 from app.services.matches import MatchService
 from app.services.room_config import parse_room_config
 from app.services.rooms import RoomService
 from app.services.runtime import LiveMatch, RoomRuntime, SeatSlot
+from app.services.verification import initial_state
 
 log = logging.getLogger("curinga.recovery")
 
@@ -82,11 +82,8 @@ def _rebuild_room(row: Room, host_name: str, hands: dict[str, list[str]]) -> Roo
 
 
 def _rebuild_match(row: Match, actions: Sequence[MatchAction]) -> LiveMatch:
-    adapter = adapter_for(row.game)
     seats = [_slot(seat) for seat in row.seats]
-    hands = tuple(tuple(seat.get("initial_hand", [])) for seat in row.seats)
-    config = adapter.build_config(parse_room_config(row.config), len(seats), hands)
-    state = adapter.rules.setup(config, row.seed)
+    adapter, state = initial_state(row)
     for action in actions:
         state = adapter.rules.apply(state, adapter.action_from_json(action.action)).state
     live = LiveMatch(
```

Apply to `backend/app/services/room_config.py`:

```diff
diff --git a/backend/app/services/room_config.py b/backend/app/services/room_config.py
index 777b05e..d3066c0 100644
--- a/backend/app/services/room_config.py
+++ b/backend/app/services/room_config.py
@@ -48,10 +48,31 @@ class PokerRoomConfig(_GameRoomConfig):
     blind_speed: Literal["slow", "normal", "turbo"] = "normal"
 
 
-RoomConfig = Annotated[BlackjackRoomConfig | PokerRoomConfig, Field(discriminator="game")]
-_ROOM_CONFIG: TypeAdapter[BlackjackRoomConfig | PokerRoomConfig] = TypeAdapter(RoomConfig)
+# Seconds per side and seconds added per move (spec F3 §3.1); "none" plays without a clock.
+CLOCKS: dict[str, tuple[int, int]] = {
+    "5+3": (300, 3),
+    "10+5": (600, 5),
+    "15+10": (900, 10),
+    "none": (0, 0),
+}
+ClockName = Literal["5+3", "10+5", "15+10", "none"]
+AiLevel = Literal["beginner", "club", "strong"]
 
 
-def parse_room_config(data: Any) -> BlackjackRoomConfig | PokerRoomConfig:
+class ChessRoomConfig(_GameRoomConfig):
+    """Spec F3 §3.1: always two seats."""
+
+    game: Literal["chess"] = "chess"
+    seats: Literal[2] = 2
+    clock: ClockName = "10+5"
+    ai_level: AiLevel = "club"
+
+
+AnyRoomConfig = BlackjackRoomConfig | PokerRoomConfig | ChessRoomConfig
+RoomConfig = Annotated[AnyRoomConfig, Field(discriminator="game")]
+_ROOM_CONFIG: TypeAdapter[AnyRoomConfig] = TypeAdapter(RoomConfig)
+
+
+def parse_room_config(data: Any) -> AnyRoomConfig:
     """A stored or received config, validated for its game."""
     return _ROOM_CONFIG.validate_python(data)
```

Apply to `backend/app/services/runtime.py`:

```diff
diff --git a/backend/app/services/runtime.py b/backend/app/services/runtime.py
index 4209619..6caab86 100644
--- a/backend/app/services/runtime.py
+++ b/backend/app/services/runtime.py
@@ -85,6 +85,7 @@ class Pause:
     name: str
     left: dict[int, tuple[Hashable, float]]
     resume_at: float | None
+    since: float = 0.0  # when it began (monotonic): a chess clock's turn moves on by the pause
 
 
 @dataclass(eq=False)
@@ -102,6 +103,9 @@ class RoomRuntime:
     closed: bool = False
     lock: asyncio.Lock = field(default_factory=asyncio.Lock)
     deadlines: dict[int, tuple[Hashable, float]] = field(default_factory=dict)
+    # A chess clock's running turn: its key and when it began (monotonic), from which the server
+    # measures each move's time (spec F3 §3.3).
+    turn: tuple[Hashable, float] | None = None
     timer_task: asyncio.Task[None] | None = None
     bot_task: asyncio.Task[None] | None = None
     idle_task: asyncio.Task[None] | None = None
@@ -210,6 +214,10 @@ class RoomRuntime:
             "version": match.version,
             "seat": seat,
             "view": match.adapter.rules.view(match.state, seat),
+            # When the running turn began, server time in ms (chess clocks count from it).
+            "clock_started_at": None
+            if self.turn is None
+            else round((time.time() - (now - self.turn[1])) * 1000),
             # seconds left per waiting seat, so clients can show a countdown (visual only)
             "deadlines": {
                 str(s): round(max(0.0, deadline - now), 1)
```

Apply to `backend/app/services/verification.py`:

```diff
diff --git a/backend/app/services/verification.py b/backend/app/services/verification.py
index d9f98b7..64749eb 100644
--- a/backend/app/services/verification.py
+++ b/backend/app/services/verification.py
@@ -14,7 +14,7 @@ from app.db.session import Database
 from app.engine.core.commit import verify_commit
 from app.engine.core.types import EngineError
 from app.engine.version import RULES_VERSION
-from app.services.games import GameAdapter, adapter_for
+from app.services.games import GameAdapter, MatchSeats, adapter_for
 from app.services.room_config import parse_room_config
 
 
@@ -27,8 +27,9 @@ class Verification:
 def initial_state(match: Match) -> tuple[GameAdapter, Any]:
     """The engine state a stored match started from (its config, seats, chaos hands and seed)."""
     adapter = adapter_for(match.game)
-    hands = tuple(tuple(seat.get("initial_hand", [])) for seat in match.seats)
-    config = adapter.build_config(parse_room_config(match.config), len(match.seats), hands)
+    config = adapter.build_config(
+        parse_room_config(match.config), MatchSeats.from_rows(match.seats)
+    )
     return adapter, adapter.rules.setup(config, match.seed)
 
 
```

- [ ] **Step 4: The build and CI.**

Apply to `backend/Dockerfile`:

```diff
diff --git a/backend/Dockerfile b/backend/Dockerfile
index 60389c8..a3b8cec 100644
--- a/backend/Dockerfile
+++ b/backend/Dockerfile
@@ -2,6 +2,10 @@ FROM python:3.12-slim
 ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/app/.venv
 COPY --from=ghcr.io/astral-sh/uv:0.12 /uv /usr/local/bin/uv
 WORKDIR /app
+# Stockfish plays the chess positions without chaos (spec F3 §6.1), from /usr/games/stockfish
+# (CURINGA_STOCKFISH_PATH); without it our own search plays them all.
+RUN apt-get update && apt-get install -y --no-install-recommends stockfish \
+    && rm -rf /var/lib/apt/lists/*
 COPY pyproject.toml uv.lock ./
 RUN uv sync --frozen --no-dev --no-install-project
 COPY alembic.ini ./
```

- [ ] **Step 5: The frontend.**

Apply to `frontend/src/games/RoomConfigForm.tsx`:

```diff
diff --git a/frontend/src/games/RoomConfigForm.tsx b/frontend/src/games/RoomConfigForm.tsx
index f4ced13..6c4b12b 100644
--- a/frontend/src/games/RoomConfigForm.tsx
+++ b/frontend/src/games/RoomConfigForm.tsx
@@ -54,15 +54,14 @@ export function RoomConfigForm({ initial, submitLabel, busy, onSubmit }: {
   return (
     <form onSubmit={submit} className="flex flex-col gap-4">
       <div className="grid grid-cols-2 gap-3">
-        {select('seats', t('room.seats'), config.seats, numbers([2, 3, 4, 5, 6]),
+        {config.game !== 'chess' && select('seats', t('room.seats'), config.seats, numbers([2, 3, 4, 5, 6]),
           (v) => setConfig({ ...config, seats: Number(v) }))}
-        {config.game === 'blackjack'
-          ? select('rounds', t('room.rounds'), config.total_rounds, numbers([10, 15, 20]),
-            (v) => setConfig({ ...config, total_rounds: Number(v) as 10 | 15 | 20 }))
-          : select('chips', t('room.startingChips'), config.starting_chips, numbers([1000, 2000]),
-            (v) => setConfig({ ...config, starting_chips: Number(v) as 1000 | 2000 }))}
+        {config.game === 'blackjack' && select('rounds', t('room.rounds'), config.total_rounds, numbers([10, 15, 20]),
+          (v) => setConfig({ ...config, total_rounds: Number(v) as 10 | 15 | 20 }))}
         {config.game === 'poker' && (
           <>
+            {select('chips', t('room.startingChips'), config.starting_chips, numbers([1000, 2000]),
+              (v) => setConfig({ ...config, starting_chips: Number(v) as 1000 | 2000 }))}
             {select('hands', t('room.handLimit'), config.hand_limit,
               [{ value: 0, label: t('room.noLimit') }, ...numbers([30, 50])],
               (v) => setConfig({ ...config, hand_limit: Number(v) as 0 | 30 | 50 }))}
```

Apply to `frontend/src/games/config.ts`:

```diff
diff --git a/frontend/src/games/config.ts b/frontend/src/games/config.ts
index dcc7c77..c33dc9e 100644
--- a/frontend/src/games/config.ts
+++ b/frontend/src/games/config.ts
@@ -1,16 +1,21 @@
-import type { Game, PokerRoomConfig, BlackjackRoomConfig } from '../net/protocol'
+import type { BlackjackRoomConfig, ChessRoomConfig, Game, PokerRoomConfig } from '../net/protocol'
 
-export type { BlackjackRoomConfig, EventsMode, Game, PokerRoomConfig, RoomConfig } from '../net/protocol'
+export type { BlackjackRoomConfig, ChessRoomConfig, EventsMode, Game, PokerRoomConfig, RoomConfig } from '../net/protocol'
 
+/** The games the hub offers (chess joins with its table). */
 export const GAMES: Game[] = ['blackjack', 'poker']
 
-/** The forms' starting values: the server's defaults (spec §7.1, F2 §3.1). */
-export const DEFAULT_CONFIGS: { blackjack: BlackjackRoomConfig; poker: PokerRoomConfig } = {
+/** The forms' starting values: the server's defaults (spec §7.1, F2 §3.1, F3 §3.1). */
+export const DEFAULT_CONFIGS: { blackjack: BlackjackRoomConfig; poker: PokerRoomConfig; chess: ChessRoomConfig } = {
   blackjack: { game: 'blackjack', seats: 4, total_rounds: 10, events_mode: 'random', chosen_events: [], fill_with_bots: true },
   poker: {
     game: 'poker', seats: 4, starting_chips: 1000, hand_limit: 30, blind_speed: 'normal',
     events_mode: 'random', chosen_events: [], fill_with_bots: true,
   },
+  chess: {
+    game: 'chess', seats: 2, clock: '10+5', ai_level: 'club',
+    events_mode: 'random', chosen_events: [], fill_with_bots: true,
+  },
 }
 
 export function eventName(t: (key: string) => string, id: string): string {
```

Apply to `frontend/src/net/openapi.json`:

```diff
diff --git a/frontend/src/net/openapi.json b/frontend/src/net/openapi.json
index 78b36ad..9e48a21 100644
--- a/frontend/src/net/openapi.json
+++ b/frontend/src/net/openapi.json
@@ -56,12 +56,79 @@
         "title": "BlackjackRoomConfig",
         "type": "object"
       },
+      "ChessRoomConfig": {
+        "additionalProperties": false,
+        "description": "Spec F3 \u00a73.1: always two seats.",
+        "properties": {
+          "ai_level": {
+            "default": "club",
+            "enum": [
+              "beginner",
+              "club",
+              "strong"
+            ],
+            "title": "Ai Level",
+            "type": "string"
+          },
+          "chosen_events": {
+            "default": [],
+            "items": {
+              "type": "string"
+            },
+            "maxItems": 20,
+            "title": "Chosen Events",
+            "type": "array"
+          },
+          "clock": {
+            "default": "10+5",
+            "enum": [
+              "5+3",
+              "10+5",
+              "15+10",
+              "none"
+            ],
+            "title": "Clock",
+            "type": "string"
+          },
+          "events_mode": {
+            "default": "random",
+            "enum": [
+              "off",
+              "chosen",
+              "random",
+              "draft"
+            ],
+            "title": "Events Mode",
+            "type": "string"
+          },
+          "fill_with_bots": {
+            "default": true,
+            "title": "Fill With Bots",
+            "type": "boolean"
+          },
+          "game": {
+            "const": "chess",
+            "default": "chess",
+            "title": "Game",
+            "type": "string"
+          },
+          "seats": {
+            "const": 2,
+            "default": 2,
+            "title": "Seats",
+            "type": "integer"
+          }
+        },
+        "title": "ChessRoomConfig",
+        "type": "object"
+      },
       "CreateRoomIn": {
         "properties": {
           "config": {
             "discriminator": {
               "mapping": {
                 "blackjack": "#/components/schemas/BlackjackRoomConfig",
+                "chess": "#/components/schemas/ChessRoomConfig",
                 "poker": "#/components/schemas/PokerRoomConfig"
               },
               "propertyName": "game"
@@ -72,6 +139,9 @@
               },
               {
                 "$ref": "#/components/schemas/PokerRoomConfig"
+              },
+              {
+                "$ref": "#/components/schemas/ChessRoomConfig"
               }
             ],
             "title": "Config"
@@ -680,7 +750,8 @@
                 {
                   "enum": [
                     "blackjack",
-                    "poker"
+                    "poker",
+                    "chess"
                   ],
                   "type": "string"
                 },
```

Apply to `frontend/src/net/protocol.ts`:

```diff
diff --git a/frontend/src/net/protocol.ts b/frontend/src/net/protocol.ts
index 9ac37ca..b7384bf 100644
--- a/frontend/src/net/protocol.ts
+++ b/frontend/src/net/protocol.ts
@@ -3,7 +3,8 @@ import type { components } from './schema'
 // Room configs are the generated API schema (npm run gen:api): one definition, never out of step with the server.
 export type BlackjackRoomConfig = components['schemas']['BlackjackRoomConfig']
 export type PokerRoomConfig = components['schemas']['PokerRoomConfig']
-export type RoomConfig = BlackjackRoomConfig | PokerRoomConfig
+export type ChessRoomConfig = components['schemas']['ChessRoomConfig']
+export type RoomConfig = BlackjackRoomConfig | PokerRoomConfig | ChessRoomConfig
 export type Game = RoomConfig['game']
 export type EventsMode = RoomConfig['events_mode']
 
@@ -210,7 +211,82 @@ export interface PokerView {
   } | null
 }
 
-export type MatchView = BlackjackView | PokerView
+/** Squares by name ("e4"); a board is 64 characters from a8 to h1, "." empty, upper case white. */
+export type Square = string
+export type ChessColor = 'white' | 'black'
+export type ChessActionKind =
+  | 'move' | 'metamorph' | 'play_card' | 'discard_card' | 'resign' | 'offer_draw' | 'accept_draw' | 'takeback'
+
+export interface ChessMoveView { from: Square; to: Square; lands: Square; capture: boolean; promotion: string | null }
+
+/** One line of the move list; a move hidden by the Fog is only its colour. */
+export type ChessPly =
+  | { color: ChessColor; hidden: true }
+  | {
+    color: ChessColor
+    hidden: false
+    piece: string
+    from: Square
+    to: Square
+    lands: Square
+    capture: string | null
+    promotion: string | null
+    castle: 'O-O' | 'O-O-O' | null
+    hint: string
+    check: boolean
+    mate: boolean
+    fork: Square[]
+    board: string
+  }
+
+export interface ChessOfferView { kind: string; square: Square; from: string; to: string; extra: string; turns: number }
+
+export interface ChessView {
+  game: 'chess'
+  phase: 'playing' | 'discarding' | 'over'
+  colors: [ChessColor, ChessColor]
+  to_act: number | null
+  board: string
+  /** In the Fog: only my side's rights, no en passant square and no 50-move count. */
+  castling: string
+  ep: Square | null
+  halfmove: number | null
+  fullmove: number
+  check: Square | null
+  last_move: [Square, Square] | null
+  history: ChessPly[]
+  clock: { ms: [number, number]; increment_ms: number } | null
+  captured: [{ piece: string; burned: boolean }[], { piece: string; burned: boolean }[]]
+  material: [number, number] | null
+  opening: { eco: string; name: string; family: string } | null
+  in_book: boolean
+  terrain: { lava: Square[]; ice: Square[]; announced: { lava: Square[]; ice: Square[] } }
+  marks: {
+    burning: { square: Square; turns: number }[]
+    temporary: { square: Square; turns: number; back: string }[]
+    grafts: { square: Square; extra: string }[]
+  }
+  fog: { seats: number[]; since: number | null }
+  events: { active: ChaosEventView[]; pending: ChaosEventView[] }
+  draft: { enabled: boolean; stake: string | null }
+  draw_offer: number | null
+  result: { winners: number[]; reason: string } | null
+  seats: { seat: number; color: ChessColor; chaos_hand_size: number; chaos_hand: null; pending_discard: boolean; choosing: boolean }[]
+  you: {
+    seat: number
+    color: ChessColor
+    legal: ChessActionKind[]
+    moves: ChessMoveView[]
+    promotions: string
+    offers: ChessOfferView[]
+    memory: string | null
+    takeback: boolean
+    chaos_hand: string[]
+    playable_cards: number[]
+  } | null
+}
+
+export type MatchView = BlackjackView | PokerView | ChessView
 
 export interface MatchResult {
   winners: number[]
@@ -221,12 +297,24 @@ export interface MatchResult {
 
 export type ServerMessage =
   | { type: 'room_state'; room: RoomState }
-  | { type: 'match_view'; match_id: string; version: number; seat: number | null; view: MatchView; deadlines: Record<string, number> }
+  | {
+    type: 'match_view'; match_id: string; version: number; seat: number | null; view: MatchView
+    deadlines: Record<string, number>
+    /** When the running turn began, server time in ms (a chess clock counts from it). */
+    clock_started_at: number | null
+  }
   | { type: 'match_over'; match_id: string; result: MatchResult; seed: string; commit: string }
   | ({ type: 'error' } & { error: Record<string, { message: string }> })
   | { type: 'pong' }
 
-export type ActionPayload = { kind: BlackjackActionKind | PokerActionKind; amount?: number; index?: number }
+export type ActionPayload = {
+  kind: BlackjackActionKind | PokerActionKind | ChessActionKind
+  amount?: number
+  index?: number
+  from?: Square
+  to?: Square
+  promotion?: string
+}
 
 export type ClientMessage =
   | { type: 'join_room'; token: string }
```

Apply to `frontend/src/net/schema.d.ts`:

```diff
diff --git a/frontend/src/net/schema.d.ts b/frontend/src/net/schema.d.ts
index 700673f..7b33756 100644
--- a/frontend/src/net/schema.d.ts
+++ b/frontend/src/net/schema.d.ts
@@ -214,10 +214,55 @@ export interface components {
              */
             total_rounds: 10 | 15 | 20;
         };
+        /**
+         * ChessRoomConfig
+         * @description Spec F3 §3.1: always two seats.
+         */
+        ChessRoomConfig: {
+            /**
+             * Ai Level
+             * @default club
+             * @enum {string}
+             */
+            ai_level: "beginner" | "club" | "strong";
+            /**
+             * Chosen Events
+             * @default []
+             */
+            chosen_events: string[];
+            /**
+             * Clock
+             * @default 10+5
+             * @enum {string}
+             */
+            clock: "5+3" | "10+5" | "15+10" | "none";
+            /**
+             * Events Mode
+             * @default random
+             * @enum {string}
+             */
+            events_mode: "off" | "chosen" | "random" | "draft";
+            /**
+             * Fill With Bots
+             * @default true
+             */
+            fill_with_bots: boolean;
+            /**
+             * @description discriminator enum property added by openapi-typescript
+             * @enum {string}
+             */
+            game: "chess";
+            /**
+             * Seats
+             * @default 2
+             * @constant
+             */
+            seats: 2;
+        };
         /** CreateRoomIn */
         CreateRoomIn: {
             /** Config */
-            config: components["schemas"]["BlackjackRoomConfig"] | components["schemas"]["PokerRoomConfig"];
+            config: components["schemas"]["BlackjackRoomConfig"] | components["schemas"]["PokerRoomConfig"] | components["schemas"]["ChessRoomConfig"];
         };
         /** CreateRoomOut */
         CreateRoomOut: {
@@ -540,7 +585,7 @@ export interface operations {
     events_catalog_api_events_get: {
         parameters: {
             query?: {
-                game?: ("blackjack" | "poker") | null;
+                game?: ("blackjack" | "poker" | "chess") | null;
             };
             header?: never;
             path?: never;
```

Apply to `frontend/src/pages/RoomPage.tsx`:

```diff
diff --git a/frontend/src/pages/RoomPage.tsx b/frontend/src/pages/RoomPage.tsx
index d6db07c..6ad85bb 100644
--- a/frontend/src/pages/RoomPage.tsx
+++ b/frontend/src/pages/RoomPage.tsx
@@ -233,10 +233,11 @@ function Room({ token }: { token: string }) {
         // A paused table (spec §6, Pausa): its clocks stand still under a veil that says who paused it.
         <div className="relative">
           <FrozenClock.Provider value={paused ? store.pausedAt : null}>
-            {store.match.view.game === 'blackjack' ? (
+            {store.match.view.game === 'blackjack' && (
               <BlackjackTable key={store.match.id} view={store.match.view} names={names} deadlines={store.match.deadlines} rewards
                 onAction={act} toolbar={pauseButton} />
-            ) : (
+            )}
+            {store.match.view.game === 'poker' && (
               <PokerTable key={store.match.id} view={store.match.view} names={names} deadlines={store.match.deadlines}
                 rewards={<PokerRewardLayer view={store.match.view} seat={store.match.seat} names={names} />}
                 onAction={act} toolbar={pauseButton} />
```

- [ ] **Step 6: Run the same tests and watch them pass.**

Expected (backend): 77 passed, 409 deselected.

- [ ] **Step 7: The gate.**

```bash
cd backend && uv run pytest -q && uv run pytest -q -m "rooms or slow" -n auto \
  && uv run mypy --strict app && uv run ruff check && uv run ruff format --check \
  && uv run lint-imports && uv run alembic check
```

```bash
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Then the E2E (the room page's table switch and the config form changed):

```bash
docker compose up -d --build --wait && cd frontend && E2E_GRACE_SECONDS=5 npx playwright test
```

- [ ] **Step 8: Commit and open the PR.**

`pr.md` holds the commit's body, the Review Focus items the task closes and the gate's results.

```bash
git add -A backend frontend
git status --short  # nothing else, never .claude/settings.json
git commit -F - <<'EOF'
feat(chess): chess rooms: the room config, the adapter, a server-timed chess clock with its flag, a loss by abandonment, the rematch's colours, the protocol and Stockfish in the image

A chess room has two seats, a clock (5+3, 10+5, 15+10 or none) and the AI's level. The server
measures every move and flag from the start of the turn and writes it into the action before it
is applied and logged (a client never sends it); the flag falls when the seat's own time runs
out, a pause stops that clock, and after a restart the turn begins again, so downtime is never
charged. A won draft's discard gets a turn's time, not the chess clock. A player who stays away
past the grace loses by abandonment instead of being played by a bot. In a rematch whoever played
black plays white, stored with the seats so recovery and the seed check build the same engine
config. Every chess setting joins the room-setting property test.
EOF
git push -u origin feat/f3-chess-rooms
gh pr create --title "$(git log -1 --format=%s)" --body-file pr.md
```


---

### Task 9: The end-of-match review

**Branch:** `feat/f3-chess-review` · **Owner:** engine-coder (`analysis.py`, `review_lines`), platform-coder (service, migration, Stockfish lines), frontend (protocol and store) · **PR:** `feat(chess): the end-of-match review: every position evaluated once in the background, winning chances on one scale, the marks ?? ? ! and up to four key moments, stored and sent as match_extras`

Spec F3 §6.5. After a chess match ends, a queue reviews it, one match at a time (decision 11). The positions that stand are rebuilt from the event log in the bot pool (RF-4). Stockfish at depth 12 gives the two best lines of each clean position, and our search those of a position with chaos. The pure `review` turns them into white's chance after each move, the marks ?? ? ! and up to four key moments, never a better move. The review is stored in `matches.analysis` (migration 0005). While its match is still the room's last, it is sent as `match_extras` and kept for late arrivals (RF-5). The frontend store keeps it until the next match ends.

**Files:**
- Create: `backend/app/engine/chess/analysis.py`, `backend/app/services/analysis.py`, `backend/migrations/versions/20261016_0005_match_analysis.py`
- Modify: `backend/app/core/config.py`, `backend/app/db/models.py`, `backend/app/db/repositories/rooms.py`, `backend/app/engine/bots/chess.py`, `backend/app/main.py`, `backend/app/services/bots.py`, `backend/app/services/games.py`, `backend/app/services/matches.py`, `backend/app/services/rooms.py`, `backend/app/services/runtime.py`, `backend/app/services/stockfish.py`, `backend/app/services/verification.py`, `frontend/src/net/protocol.ts`, `frontend/src/stores/room.ts`
- Test: `backend/tests/fixtures/fake_uci.py`, `backend/tests/integration/test_chess_review.py`, `backend/tests/unit/engine/test_chess_analysis.py`, `backend/tests/unit/engine/test_purity.py`, `backend/tests/unit/services/test_stockfish.py`, `frontend/src/stores/room.test.ts`

**Interfaces:**
- Consumes: `BotRunner` and `StockfishClient` of Task 7; `setup_state()` of the verification module; the chess history and `Ply`.
- Produces `app/engine/chess/analysis.py`: `Line(move, cp, mate)`, `PlyRecord`, `PositionEval(lines, ended)`, `chance()`, `review(plies, positions)`; `chess_bot.review_lines(pos, budget)`; `StockfishClient.lines(fen, depth=12)`; `BotRunner.compute(fn, *args)` and `review_lines()`; `app/services/analysis.py`: `AnalysisService` (`start`, `stop`, `submit`, `review`), `walk()`, `Walked`; `verification.setup_state()`; `GameAdapter.reviewed`; `RoomRuntime.extras` and `send_to()`; `Match.analysis`; the setting `chess_review_budget`; frontend `ChessAnalysis`, `ChessMoment`, the `match_extras` message and the store's `extras`.

- [ ] **Step 1: Write the failing tests.**

Apply to `backend/tests/fixtures/fake_uci.py`:

```diff
diff --git a/backend/tests/fixtures/fake_uci.py b/backend/tests/fixtures/fake_uci.py
index 76638a0..e8ac573 100644
--- a/backend/tests/fixtures/fake_uci.py
+++ b/backend/tests/fixtures/fake_uci.py
@@ -1,8 +1,8 @@
 """A stand-in UCI engine for the Stockfish client's tests. The first argument picks how it answers
-``go``: ``ok`` with the move in the second argument, ``hang`` never, ``die`` by exiting,
-``none`` with "bestmove (none)", and ``slow`` after 0.3 s with a pawn move of the side to move.
-Every line it receives is appended to the file in the third argument, so a test can read what
-the client said."""
+``go``: ``ok`` with the move in the second argument, ``lines`` with two lines as a review asks,
+``hang`` never, ``die`` by exiting, ``none`` with "bestmove (none)", and ``slow`` after 0.3 s
+with a pawn move of the side to move. Every line it receives is appended to the file in the
+third argument, so a test can read what the client said."""
 
 from __future__ import annotations
 
@@ -30,6 +30,17 @@ def main() -> None:
             if mode == "ok":
                 print("info depth 1 score cp 20", flush=True)
                 print(f"bestmove {move}", flush=True)
+            elif mode == "lines":  # a review: two lines, reported at two depths
+                print("info depth 1 seldepth 1 multipv 1 score cp 10 nodes 20 pv e2e4", flush=True)
+                print(
+                    "info depth 12 seldepth 16 multipv 1 score cp 35 nodes 9000 pv d2d4 d7d5",
+                    flush=True,
+                )
+                print(
+                    "info depth 12 seldepth 15 multipv 2 score mate -3 nodes 9000 pv f2f3 e7e5",
+                    flush=True,
+                )
+                print("bestmove d2d4 ponder d7d5", flush=True)
             elif mode == "none":
                 print("bestmove (none)", flush=True)
             elif mode == "slow":
```

Create `backend/tests/integration/test_chess_review.py` (the whole file):

```python
"""The end-of-match review of chess (spec F3 §6.5): after the match, in the background, stored in
matches.analysis and sent to the room as match_extras; Stockfish on clean positions only."""

from __future__ import annotations

import time
from collections.abc import AsyncIterator
from typing import Any

import pytest
from fastapi import FastAPI

from app.core.config import Settings
from app.db.repositories import rooms as repo
from app.engine.chess.analysis import Line
from app.services.analysis import AnalysisService
from app.services.bots import BotRunner
from app.services.matches import MatchService
from app.services.room_config import ChessRoomConfig
from app.services.rooms import RoomService
from app.services.runtime import RoomRegistry, RoomRuntime
from tests.integration.test_realtime import FakeConnection, eventually, make_user


class LinesOnly:
    """A Stockfish that only reviews, and counts the positions it was asked about."""

    def __init__(self) -> None:
        self.fens: list[str] = []

    async def lines(self, fen: str) -> list[Line]:
        self.fens.append(fen)
        return [Line("a2a3", cp=0), Line("h2h3", cp=-20)]

    async def close(self) -> None:
        pass


@pytest.fixture
async def reviewed(
    app: FastAPI, fast: Settings
) -> AsyncIterator[tuple[RoomService, AnalysisService]]:
    settings = fast.model_copy(update={"chess_review_budget": 300})
    analysis = AnalysisService(app.state.db, settings, app.state.bots)
    matches = MatchService(app.state.db, settings, app.state.bots, analysis)
    rooms = RoomService(app.state.db, settings, RoomRegistry(), matches)
    analysis.start()
    yield rooms, analysis
    await analysis.stop()
    for room in rooms.registry.all():
        room.cancel_tasks()


async def missed_mate(
    app: FastAPI, rooms: RoomService, name: str
) -> tuple[RoomRuntime, FakeConnection, str]:
    """White plays f3 and g4, black answers e5 and then a6 instead of the mate Qh4, white resigns."""
    white, black = await make_user(app, f"{name}_w"), await make_user(app, f"{name}_b")
    room, token = await rooms.create(white, ChessRoomConfig(events_mode="off", clock="none"))
    c_white, c_black = FakeConnection(), FakeConnection()
    await rooms.join(c_white, white, token)
    await rooms.join(c_black, black, token)
    await rooms.take_seat(c_white, white, 0)
    await rooms.take_seat(c_black, black, 1)
    await rooms.start_match(c_white, white)
    match = room.match
    assert match is not None
    players = {0: (c_white, white), 1: (c_black, black)}
    by_color = {match.state.colors[s]: players[s] for s in (0, 1)}
    for i, text in enumerate(("f2f3", "e7e5", "g2g4", "a7a6")):
        conn, user = by_color[i % 2]
        await rooms.submit(
            conn, user, match.id, match.version, {"kind": "move", "from": text[:2], "to": text[2:]}
        )
    conn, user = by_color[0]
    await rooms.submit(conn, user, match.id, match.version, {"kind": "resign"})
    return room, c_white, token


async def test_the_review_reaches_the_room_and_the_match_row(app: FastAPI, reviewed: Any) -> None:
    rooms, _ = reviewed
    started = time.monotonic()
    room, conn, token = await missed_mate(app, rooms, "rv_mate")
    await eventually(lambda: conn.last("match_extras") is not None, timeout=30)
    assert time.monotonic() - started < 30  # spec: well under a minute for a short match
    extras = conn.last("match_extras")
    assert (
        extras is not None and room.match is not None and extras["match_id"] == str(room.match.id)
    )
    analysis = extras["analysis"]
    assert len(analysis["chances"]) == 5 and len(analysis["marks"]) == 4
    assert analysis["marks"][3] == "??"  # a mate in one left on the board
    mate = [m for m in analysis["moments"] if m["kind"] == "missed_mate"]
    assert mate and mate[0]["ply"] == 4 and mate[0]["mate"] == 1 and mate[0]["color"] == "black"
    async with app.state.db.session() as session:
        row = await repo.get_match(session, room.match.id)
    assert row is not None and row.analysis == analysis
    late, c_late = await make_user(app, "rv_late"), FakeConnection()
    await rooms.join(c_late, late, token)
    assert c_late.last("match_extras") == extras  # kept until the next match ends


async def test_stockfish_reviews_the_clean_positions_only(app: FastAPI, fast: Settings) -> None:
    stockfish = LinesOnly()
    bots = BotRunner(0, stockfish)  # type: ignore[arg-type]
    settings = fast.model_copy(update={"chess_review_budget": 300})
    analysis = AnalysisService(app.state.db, settings, bots)
    matches = MatchService(app.state.db, settings, app.state.bots)  # no review on its own
    rooms = RoomService(app.state.db, settings, RoomRegistry(), matches)
    try:
        room, _, _ = await missed_mate(app, rooms, "rv_sf")
        assert room.match is not None
        out = await analysis.review(room, room.match.id)
        assert len(stockfish.fens) == 5  # every position of this match is clean
        assert out["chances"][0] == 50.0
    finally:
        for other in rooms.registry.all():
            other.cancel_tasks()


async def test_the_review_replays_the_match_in_the_bot_pool(app: FastAPI, fast: Settings) -> None:
    """Re-simulating a match is CPU work: it runs in the bots' worker processes (so what goes
    there and back must pickle), and the other rooms and the chess clocks never wait for it."""
    bots = BotRunner(1)  # no Stockfish: our own search reviews, in the pool too
    computed: list[str] = []
    compute = bots.compute

    async def spy(fn: Any, *args: Any) -> Any:
        computed.append(fn.__name__)
        return await compute(fn, *args)

    bots.compute = spy  # type: ignore[method-assign]
    settings = fast.model_copy(update={"chess_review_budget": 300})
    analysis = AnalysisService(app.state.db, settings, bots)
    matches = MatchService(app.state.db, settings, app.state.bots)
    rooms = RoomService(app.state.db, settings, RoomRegistry(), matches)
    try:
        room, _, _ = await missed_mate(app, rooms, "rv_pool")
        assert room.match is not None
        out = await analysis.review(room, room.match.id)
        assert computed == ["walk"] + ["review_lines"] * 5
        assert out["marks"][3] == "??"  # the mate in one black left on the board
    finally:
        await bots.close()
        for other in rooms.registry.all():
            other.cancel_tasks()


async def test_a_review_that_ends_after_the_next_match_is_stored_but_not_announced(
    app: FastAPI, fast: Settings
) -> None:
    """The room keeps and sends only the review of its last match: one that finishes late
    never replaces it (a late arrival would get the wrong match's review)."""
    analysis = AnalysisService(app.state.db, fast, BotRunner(0, LinesOnly()))  # type: ignore[arg-type]
    matches = MatchService(app.state.db, fast, app.state.bots)
    rooms = RoomService(app.state.db, fast, RoomRegistry(), matches)
    try:
        room, conn, _ = await missed_mate(app, rooms, "rv_late2")
        assert room.match is not None
        first = room.match.id
        host = next(m for m in room.members)
        await rooms.matches.start(room, host)  # the rematch starts before the review is done
        await analysis.review(room, first)
        assert room.extras is None and conn.last("match_extras") is None
        async with app.state.db.session() as session:
            row = await repo.get_match(session, first)
        assert row is not None and row.analysis is not None
    finally:
        for other in rooms.registry.all():
            other.cancel_tasks()
```

Create `backend/tests/unit/engine/test_chess_analysis.py` (the whole file):

```python
"""The end-of-match review (spec F3 §6.5): one scale of winning chance, the marks, the key moments,
and never a better move in the output."""

from __future__ import annotations

import json

import pytest

from app.engine.chess.analysis import Line, PlyRecord, PositionEval, chance, review


def at(cp: int, move: str = "e2e4", second: int | None = None) -> PositionEval:
    lines = (Line(move, cp=cp),) + ((Line("a2a3", cp=second),) if second is not None else ())
    return PositionEval(lines)


def ply(color: int, move: str = "e2e4", chaos: str | None = None) -> PlyRecord:
    return PlyRecord(color=color, move=move, piece="p", lands=move[2:4], chaos=chaos)


def test_the_scale_turns_centipawns_into_points_and_a_mate_into_all_or_nothing() -> None:
    assert chance(Line("e2e4", cp=0)) == 50
    assert chance(Line("e2e4", cp=300)) == pytest.approx(75.1, abs=0.1)
    assert chance(Line("e2e4", cp=-300)) == pytest.approx(24.9, abs=0.1)
    assert chance(Line("e2e4", mate=3)) == 100 and chance(Line("e2e4", mate=-1)) == 0


def test_a_drop_of_thirty_points_is_a_blunder_and_of_fifteen_a_mistake() -> None:
    # White at +0, then black is at +300 for itself after white's move (white lost 25 points),
    # then white at +1000 for itself after black's move (black lost about 49 points).
    positions = [at(0), at(300), at(1000)]
    out = review([ply(0), ply(1)], positions)
    assert out["marks"] == ["?", "??"]
    assert out["chances"] == [50.0, 24.9, 97.5]  # always white's chance


def test_the_only_good_move_gets_an_exclamation_mark() -> None:
    # White's best is 300 better than the second best and white plays it.
    positions = [at(200, "g1f3", second=-200), at(-200)]
    assert review([ply(0, "g1f3")], positions)["marks"] == ["!"]
    assert review([ply(0, "b1c3")], positions)["marks"] == [None]  # not the best: no mark at all


def test_a_mate_in_three_left_on_the_board_is_a_key_moment() -> None:
    positions = [PositionEval((Line("d1h5", mate=3),)), at(0)]
    moment = review([ply(0, "a2a3")], positions)["moments"][0]
    assert moment["kind"] == "missed_mate" and moment["mate"] == 3
    assert moment["before"] == 100.0 and moment["after"] == 50.0


def test_chaos_that_moves_ten_points_is_a_key_moment_and_a_quiet_one_is_not() -> None:
    positions = [at(0), at(200), at(-130)]  # white's slip costs 17 points; black's burn costs 5
    moments = review([ply(0, chaos="slip"), ply(1, chaos="burn")], positions)["moments"]
    assert [(m["kind"], m.get("event")) for m in moments] == [("chaos", "slip")]


def test_at_most_four_moments_missed_mates_and_chaos_before_plain_swings_in_match_order() -> None:
    plies, positions = [], [at(0)]
    for i in range(10):  # every move swings the game back and forth by about 46 points
        plies.append(ply(i % 2, chaos="swap" if i == 7 else None))
        positions.append(at(400))
    positions[3] = PositionEval((Line("d1h5", mate=2),))  # black (to move at 3) misses a mate
    out = review(plies, positions)
    kinds = [(m["ply"], m["kind"]) for m in out["moments"]]
    assert len(kinds) == 4
    assert (4, "missed_mate") in kinds and (8, "chaos") in kinds
    assert [p for p, _ in kinds] == sorted(p for p, _ in kinds)


def test_a_mate_on_the_board_and_a_draw_end_the_scale() -> None:
    out = review([ply(0, "d1h5")], [at(50), PositionEval(ended="mate")])
    assert out["chances"][-1] == 100.0  # black, to move, is mated: white has it all
    out = review(
        [ply(0)], [at(200), PositionEval(ended="draw")]
    )  # a 67-point game thrown into a draw
    assert out["chances"][-1] == 50.0 and out["marks"] == ["?"]


def test_the_review_never_names_a_move() -> None:
    positions = [
        at(200, "g1f3", second=-200),
        at(-200),
        PositionEval((Line("d8h4", mate=1),)),
        at(0),
    ]
    out = review([ply(0, "g1f3"), ply(1, "e7e5"), ply(0, "a2a3")], positions)
    text = json.dumps(out)
    assert "g1f3" not in text and "d8h4" not in text and "a2a3" not in text


def test_one_position_per_move_plus_the_start() -> None:
    with pytest.raises(ValueError):
        review([ply(0)], [at(0)])
```

Apply to `backend/tests/unit/engine/test_purity.py`:

```diff
diff --git a/backend/tests/unit/engine/test_purity.py b/backend/tests/unit/engine/test_purity.py
index a5a5859..5fbb0b9 100644
--- a/backend/tests/unit/engine/test_purity.py
+++ b/backend/tests/unit/engine/test_purity.py
@@ -24,6 +24,7 @@ ALLOWED_STDLIB = frozenset(
         "hashlib",
         "hmac",
         "itertools",
+        "math",  # the review's winning-chance curve (spec F3 §6.5); pure functions only
         "typing",
     }
 )
```

Apply to `backend/tests/unit/services/test_stockfish.py`:

```diff
diff --git a/backend/tests/unit/services/test_stockfish.py b/backend/tests/unit/services/test_stockfish.py
index 795b520..8446152 100644
--- a/backend/tests/unit/services/test_stockfish.py
+++ b/backend/tests/unit/services/test_stockfish.py
@@ -12,6 +12,7 @@ from pathlib import Path
 import pytest
 
 from app.core.config import Settings
+from app.engine.chess.analysis import Line
 from app.services.stockfish import StockfishClient
 
 FAKE = Path(__file__).resolve().parents[2] / "fixtures" / "fake_uci.py"
@@ -51,6 +52,21 @@ async def test_the_level_is_set_once_until_it_changes(tmp_path: Path) -> None:
     await client.close()
 
 
+async def test_a_review_reads_the_two_best_lines_at_full_strength(tmp_path: Path) -> None:
+    client = fake(tmp_path, "lines")
+    assert await client.lines(START) == [Line("d2d4", cp=35), Line("f2f3", mate=-3)]
+    lines = said(tmp_path)
+    assert "setoption name MultiPV value 2" in lines and "go depth 12" in lines
+    assert "setoption name UCI_LimitStrength value false" in lines
+    await client.best_move(START, "club")  # a bot's move goes back to one line, at its level
+    assert said(tmp_path)[-5:-2] == [
+        "setoption name UCI_LimitStrength value true",
+        "setoption name UCI_Elo value 1700",
+        "setoption name MultiPV value 1",
+    ]
+    await client.close()
+
+
 @pytest.mark.parametrize("mode", ["hang", "die", "none"])
 async def test_an_engine_that_hangs_dies_or_has_no_move_answers_none(
     tmp_path: Path, mode: str
@@ -100,4 +116,6 @@ async def test_the_real_stockfish_answers_a_legal_move_in_time() -> None:
     move = await client.best_move("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1", "strong")
     assert move == "a1a8"  # the back-rank mate
     assert time.monotonic() - started < 2
+    lines = await client.lines("6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1")
+    assert lines is not None and lines[0] == Line("a1a8", mate=1) and len(lines) == 2
     await client.close()
```

Apply to `frontend/src/stores/room.test.ts`:

```diff
diff --git a/frontend/src/stores/room.test.ts b/frontend/src/stores/room.test.ts
index 18c25a5..40bdf94 100644
--- a/frontend/src/stores/room.test.ts
+++ b/frontend/src/stores/room.test.ts
@@ -105,6 +105,17 @@ describe('room store', () => {
     expect(useRoomStore.getState().match?.id).toBe('m2')
   })
 
+  it('keeps the review of the last chess match until the next one ends', () => {
+    const socket = connected()
+    const analysis = { chances: [50, 48], marks: [null], moments: [] }
+    socket.receive({ type: 'match_extras', match_id: 'm1', analysis })
+    expect(useRoomStore.getState().extras).toEqual({ matchId: 'm1', analysis })
+    socket.receive(view(0, 'm2'))
+    expect(useRoomStore.getState().extras).toEqual({ matchId: 'm1', analysis })  // the rematch is still on
+    socket.receive({ type: 'match_over', match_id: 'm2', result: { winners: [0], scores: {}, seats: [], data: {} }, seed: 'ab', commit: 'cd' })
+    expect(useRoomStore.getState().extras).toBeNull()
+  })
+
   it('reconnects with backoff and re-joins, but not after 4401', () => {
     useRoomStore.getState().connect('tok', factory)
     FakeSocket.instances[0]!.open()
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd backend && uv run pytest -q tests/integration/test_chess_review.py tests/unit/engine/test_chess_analysis.py tests/unit/engine/test_purity.py tests/unit/services/test_stockfish.py
```

Expected: 3 errors. They fail because the new code is not there yet: `ModuleNotFoundError: No module named 'app.engine.chess.analysis'`.

- `ERROR tests/integration/test_chess_review.py`
- `ERROR tests/unit/engine/test_chess_analysis.py`
- `ERROR tests/unit/services/test_stockfish.py`

```bash
cd frontend && npx vitest run src/stores/room.test.ts
```

Expected: Test Files 1 failed (1); Tests 1 failed | 21 passed (22).

- `src/stores/room.test.ts > room store > keeps the review of the last chess match until the next one ends`

- [ ] **Step 3: The engine.**

Apply to `backend/app/engine/bots/chess.py`:

```diff
diff --git a/backend/app/engine/bots/chess.py b/backend/app/engine/bots/chess.py
index 50d3a2e..12e776e 100644
--- a/backend/app/engine/bots/chess.py
+++ b/backend/app/engine/bots/chess.py
@@ -13,7 +13,8 @@ from dataclasses import dataclass, replace
 from typing import Any
 
 from app.engine.bots.chess_eval import evaluate
-from app.engine.bots.chess_search import Pending, Searcher, Seen
+from app.engine.bots.chess_search import MATE, Pending, Searcher, Seen
+from app.engine.chess.analysis import Line
 from app.engine.chess.board import (
     BISHOP,
     BK,
@@ -294,3 +295,21 @@ def _decide(
     if ask and is_clean(view):
         return AskStockfish(to_fen(pos), name)
     return _payload(_search(view, pos, name, rng))
+
+
+def review_lines(pos: Position, budget: int) -> list[Line]:
+    """The two best lines of a position by our own search, for the end-of-match review of the
+    positions Stockfish does not know (spec F3 §6.5). Exact scores, as the review compares them."""
+    moves = legal_moves(pos)
+    if not moves:
+        return []
+    _, _, ranked = Searcher(budget, exact=True).best(pos, moves)
+    return [_line(move, score) for move, score in ranked[:2]]
+
+
+def _line(move: Move, score: int) -> Line:
+    uci = square_name(move.frm) + square_name(move.to) + move.promotion
+    if abs(score) >= MATE - 100:  # a mate found ``MATE - score`` plies away
+        moves = (MATE - abs(score) + 1) // 2
+        return Line(uci, mate=moves if score > 0 else -moves)
+    return Line(uci, cp=score)
```

Create `backend/app/engine/chess/analysis.py` (the whole file):

```python
"""The end-of-match review (spec F3 §6.5), pure: given the two best lines of every position of a
finished match (from Stockfish or our own search), the chance of winning after each move on one
common scale, the marks ?? ? ! from the mover's side, and up to four key moments. It never says
which move was better: lines go in, only chances, marks and moments come out."""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Literal

BLUNDER, MISTAKE, ONLY_MOVE = 30.0, 15.0, 15.0  # points of winning chance (spec F3 §6.5)
CHAOS_SWING, SWING = 10.0, 15.0  # the least a chaos event or a plain move moves to count
MISSED_MATE = 3  # a mate in this many or fewer that was not played is a key moment
MOMENTS = 4


@dataclass(frozen=True, slots=True)
class Line:
    """One line from the side to move: its first move (UCI) and its score, in centipawns or as
    a mate in ``mate`` moves (negative: the side to move gets mated)."""

    move: str
    cp: int | None = None
    mate: int | None = None


@dataclass(frozen=True, slots=True)
class PlyRecord:
    """One move of the match as the review needs it."""

    color: int  # 0 white, 1 black
    move: str  # UCI, as Stockfish writes it (the square played, not where an Ice slide ends)
    piece: str
    lands: str  # square name where the piece ended
    chaos: str | None = None  # "burn", "slip" or "swap" when the chaos acted on this move


@dataclass(frozen=True, slots=True)
class PositionEval:
    """The best lines of one position (from its side to move), or how the match ended there."""

    lines: tuple[Line, ...] = ()
    ended: Literal["mate", "draw"] | None = None


def chance(line: Line) -> float:
    """Winning chance in points (0 to 100) for the side to move: the common scale of spec F3 §6.5.
    A mate is 100 or 0."""
    if line.mate is not None:
        return 100.0 if line.mate > 0 else 0.0
    cp = line.cp or 0
    return 50 + 50 * (2 / (1 + math.exp(-0.00368 * cp)) - 1)


def _side_to_move(position: PositionEval) -> float:
    if position.ended == "mate":
        return 0.0  # the side to move is mated
    if position.ended == "draw" or not position.lines:
        return 50.0
    return chance(position.lines[0])


def review(plies: Sequence[PlyRecord], positions: Sequence[PositionEval]) -> dict[str, Any]:
    """``positions`` holds one entry per position: the start and the position after each move.
    The result goes to ``matches.analysis`` and to the players as is."""
    if len(positions) != len(plies) + 1:
        raise ValueError("one position per move, plus the start")
    white = [_white(i, p) for i, p in enumerate(positions)]
    marks: list[str | None] = []
    moments: list[dict[str, Any]] = []
    for i, ply in enumerate(plies):
        before, after = positions[i], positions[i + 1]
        mine_before = _side_to_move(before)
        mine_after = 100.0 - _side_to_move(after)
        drop = mine_before - mine_after
        marks.append(_mark(ply, before, drop))
        base = {
            "ply": i + 1,
            "color": "white" if ply.color == 0 else "black",
            "piece": ply.piece,
            "square": ply.lands,
            "before": round(mine_before, 1),
            "after": round(mine_after, 1),
        }
        best = before.lines[0] if before.lines else None
        if best and best.mate and 0 < best.mate <= MISSED_MATE and mine_after < 100.0:
            moments.append({**base, "kind": "missed_mate", "mate": best.mate, "size": 100.0})
        elif ply.chaos and abs(drop) >= CHAOS_SWING:
            moments.append({**base, "kind": "chaos", "event": ply.chaos, "size": abs(drop)})
        elif abs(drop) >= SWING:
            moments.append({**base, "kind": "swing", "size": abs(drop)})
    return {
        "chances": [round(c, 1) for c in white],
        "marks": marks,
        "moments": _key_moments(moments),
    }


def _white(index: int, position: PositionEval) -> float:
    """White's chance in a position (white moves in even positions)."""
    mine = _side_to_move(position)
    return mine if index % 2 == 0 else 100.0 - mine


def _mark(ply: PlyRecord, before: PositionEval, drop: float) -> str | None:
    if drop >= BLUNDER:
        return "??"
    if drop >= MISTAKE:
        return "?"
    lines = before.lines
    if (
        len(lines) >= 2
        and lines[0].move == ply.move
        and chance(lines[0]) - chance(lines[1]) >= ONLY_MOVE
    ):
        return "!"
    return None


_PRIORITY = {"missed_mate": 0, "chaos": 1, "swing": 2}


def _key_moments(found: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Missed mates first, then the chaos that mattered, then the biggest swings; at most four,
    told in the order they happened."""
    ranked = sorted(found, key=lambda m: (_PRIORITY[m["kind"]], -m["size"], m["ply"]))[:MOMENTS]
    return [
        {k: v for k, v in m.items() if k != "size"} for m in sorted(ranked, key=lambda m: m["ply"])
    ]
```

- [ ] **Step 4: The services.**

Apply to `backend/app/core/config.py`:

```diff
diff --git a/backend/app/core/config.py b/backend/app/core/config.py
index 52f5709..4f04455 100644
--- a/backend/app/core/config.py
+++ b/backend/app/core/config.py
@@ -33,6 +33,8 @@ class Settings(BaseSettings):
     bot_workers: NonNegativeInt = 2
     stockfish_path: str = "/usr/games/stockfish"
     stockfish_movetime_ms: PositiveInt = 300
+    # The end-of-match review of chess: our search's budget per position with chaos.
+    chess_review_budget: PositiveInt = 5_000
     # The pause (spec §6, Pausa): with friends the table resumes on its own after this long,
     # and each player pauses this many times a match.
     pause_auto_resume_seconds: PositiveFloat = 120
```

Apply to `backend/app/db/models.py`:

```diff
diff --git a/backend/app/db/models.py b/backend/app/db/models.py
index 1d35521..87b36ea 100644
--- a/backend/app/db/models.py
+++ b/backend/app/db/models.py
@@ -124,6 +124,8 @@ class Match(Base):
     # The engine rules the match was played under (app.engine.version); 1 = before F2.
     # Declared last, where migration 0004 adds it, so create_all and the migrations agree.
     rules_version: Mapped[int] = mapped_column(Integer, server_default="1")
+    # Chess: the end-of-match review (spec F3 §6.5), written after the match; last, as 0005 adds it.
+    analysis: Mapped[dict[str, Any] | None] = mapped_column(JSONB, default=None)
 
 
 class MatchAction(Base):
```

Apply to `backend/app/db/repositories/rooms.py`:

```diff
diff --git a/backend/app/db/repositories/rooms.py b/backend/app/db/repositories/rooms.py
index 43e3e92..be3715c 100644
--- a/backend/app/db/repositories/rooms.py
+++ b/backend/app/db/repositories/rooms.py
@@ -84,6 +84,10 @@ async def actions(db: AsyncSession, match_id: uuid.UUID) -> Sequence[MatchAction
     return result.scalars().all()
 
 
+async def save_analysis(db: AsyncSession, match_id: uuid.UUID, analysis: Mapping[str, Any]) -> None:
+    await db.execute(update(Match).where(Match.id == match_id).values(analysis=dict(analysis)))
+
+
 async def finish_match(
     db: AsyncSession, match_id: uuid.UUID, status: str, result: Mapping[str, Any] | None
 ) -> None:
```

Apply to `backend/app/main.py`:

```diff
diff --git a/backend/app/main.py b/backend/app/main.py
index ac27502..3e652cf 100644
--- a/backend/app/main.py
+++ b/backend/app/main.py
@@ -13,6 +13,7 @@ from app.core.errors import install_error_handlers
 from app.core.ratelimit import Limits
 from app.db.session import Database
 from app.services import maintenance
+from app.services.analysis import AnalysisService
 from app.services.bots import BotRunner
 from app.services.matches import MatchService
 from app.services.recovery import recover
@@ -30,12 +31,14 @@ def create_app(settings: Settings | None = None) -> FastAPI:
     async def lifespan(app: FastAPI) -> AsyncIterator[None]:
         # Rooms and running matches come back from the event log; timers restart in full.
         await app.state.bots.warm()
+        app.state.analysis.start()
         await recover(app.state.rooms, app.state.matches)
         housekeeping = asyncio.create_task(maintenance.run_forever(app.state.db, settings))
         yield
         housekeeping.cancel()
         for room in app.state.rooms.registry.all():
             room.cancel_tasks()
+        await app.state.analysis.stop()
         await app.state.bots.close()
         await app.state.db.dispose()
 
@@ -54,7 +57,8 @@ def create_app(settings: Settings | None = None) -> FastAPI:
     app.state.limits = Limits(settings)
     app.state.sockets = SessionSockets()
     app.state.bots = BotRunner.from_settings(settings)
-    app.state.matches = MatchService(app.state.db, settings, app.state.bots)
+    app.state.analysis = AnalysisService(app.state.db, settings, app.state.bots)
+    app.state.matches = MatchService(app.state.db, settings, app.state.bots, app.state.analysis)
     app.state.rooms = RoomService(app.state.db, settings, RoomRegistry(), app.state.matches)
     install_error_handlers(app)
     app.include_router(health.router)
```

Create `backend/app/services/analysis.py` (the whole file):

```python
"""The end-of-match review of chess (spec F3 §6.5): after a match ends, in the background and one
match at a time, every position is rebuilt from the event log and evaluated once (Stockfish at
depth 12 on clean positions, our own search on the ones with chaos), the review is computed
(chances, marks, key moments), stored in ``matches.analysis`` and sent to the room's members as
``match_extras``. A failure only loses the review: the match result never depends on it."""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Literal

from app.core.config import Settings
from app.db.repositories import rooms as repo
from app.db.session import Database
from app.engine.chess.analysis import PlyRecord, PositionEval, review
from app.engine.chess.board import Position, extra_of, kind_of, square_name, to_fen
from app.engine.chess.state import ChessState
from app.services.bots import BotRunner
from app.services.runtime import RoomRuntime
from app.services.verification import setup_state

log = logging.getLogger("curinga.analysis")

_CHAOS_FACTS = {"piece_burned": "burn", "piece_transformed": "swap"}
Ended = Literal["mate", "draw"] | None  # how the match ended in a position


class AnalysisService:
    def __init__(self, db: Database, settings: Settings, bots: BotRunner) -> None:
        self.db = db
        self.settings = settings
        self.bots = bots
        self.queue: asyncio.Queue[tuple[RoomRuntime, uuid.UUID]] = asyncio.Queue()
        self.task: asyncio.Task[None] | None = None

    def start(self) -> None:
        self.task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self.task is not None:
            self.task.cancel()
            self.task = None

    def submit(self, room: RoomRuntime, match_id: uuid.UUID) -> None:
        self.queue.put_nowait((room, match_id))

    async def _run(self) -> None:
        while True:
            room, match_id = await self.queue.get()
            try:
                await self.review(room, match_id)
            except Exception:  # a review is a bonus: it must never take the server down
                log.exception("the review of match %s failed", match_id)
            finally:
                self.queue.task_done()

    async def review(self, room: RoomRuntime, match_id: uuid.UUID) -> dict[str, Any]:
        async with self.db.session() as session:
            row = await repo.get_match(session, match_id)
            assert row is not None
            actions = [stored.action for stored in await repo.actions(session, match_id)]
        walked = await self.bots.compute(walk, row.game, row.config, row.seats, row.seed, actions)
        positions = [await self._evaluate(*position) for position in walked.positions]
        analysis = review(walked.plies, positions)
        async with self.db.session() as session:
            await repo.save_analysis(session, match_id, analysis)
            await session.commit()
        async with room.lock:
            # Only the room's last match: a review that ends after the next match did is stored
            # but never replaces that match's own.
            if room.match is not None and room.match.id == match_id:
                room.extras = {
                    "type": "match_extras",
                    "match_id": str(match_id),
                    "analysis": analysis,
                }
                await room.send_all(room.extras)
        return analysis

    async def _evaluate(self, pos: Position, ended: Ended, fen: str | None) -> PositionEval:
        if ended is not None:
            return PositionEval(ended=ended)
        stockfish = self.bots.stockfish
        if stockfish is not None and fen is not None:
            lines = await stockfish.lines(fen)
            if lines:
                return PositionEval(tuple(lines))
        lines = await self.bots.review_lines(pos, self.settings.chess_review_budget)
        return PositionEval(tuple(lines))


@dataclass(frozen=True, slots=True)
class Walked:
    """A finished match re-simulated from its log, as the review needs it: every position (the
    start and after each move that stands) with how the match ended there and its FEN when
    Stockfish knows it, and every move."""

    positions: tuple[tuple[Position, Ended, str | None], ...]
    plies: tuple[PlyRecord, ...]


def walk(
    game: str,
    config: Mapping[str, Any],
    seats: Sequence[Mapping[str, Any]],
    seed: bytes,
    actions: Sequence[Mapping[str, Any]],
) -> Walked:
    """Re-simulates a stored match. CPU work: it runs in the bot pool, off the event loop."""
    adapter, state = setup_state(game, config, seats, seed)
    # The state right before each move that stands (a takeback drops the moves it undid),
    # and what the chaos did on each move.
    before: list[ChessState] = [state]
    chaos: list[str | None] = []
    for stored in actions:
        transition = adapter.rules.apply(state, adapter.action_from_json(stored))
        state = transition.state
        plies = len(state.history)
        del before[plies + 1 :], chaos[plies:]
        if plies == len(chaos) + 1:
            ply = state.history[-1]
            facts = {f.name for f in transition.facts}
            slip = "slip" if ply.lands != ply.to else None
            chaos.append(slip or next((v for k, v in _CHAOS_FACTS.items() if k in facts), None))
            before.append(state)
        else:
            before[plies] = state  # a card, an offer chosen or a takeback: same position count
    return Walked(
        positions=tuple((s.pos, _ended(s), to_fen(s.pos) if _clean(s) else None) for s in before),
        plies=tuple(
            PlyRecord(
                color=0 if i % 2 == 0 else 1,
                move=square_name(ply.frm) + square_name(ply.to) + ply.promotion,
                piece=ply.piece,
                lands=square_name(ply.lands),
                chaos=chaos[i],
            )
            for i, ply in enumerate(state.history)
        ),
    )


def _ended(state: ChessState) -> Ended:
    result = state.result
    if result is not None and result.reason == "checkmate":
        return "mate"
    if result is not None and len(result.winners) == 2:
        return "draw"
    return None


def _clean(state: ChessState) -> bool:
    """A position Stockfish knows: no terrain, no chaos event active or on the way, and only the
    six classical pieces."""
    pos = state.pos
    if pos.lava or pos.ice or state.scheduler.active or state.scheduler.pending:
        return False
    return all(not p or (kind_of(p) in "pnbrqk" and not extra_of(p)) for p in pos.board)
```

Apply to `backend/app/services/bots.py`:

```diff
diff --git a/backend/app/services/bots.py b/backend/app/services/bots.py
index e79211d..9cce86c 100644
--- a/backend/app/services/bots.py
+++ b/backend/app/services/bots.py
@@ -7,12 +7,15 @@ from __future__ import annotations
 
 import asyncio
 import logging
+from collections.abc import Callable
 from concurrent.futures import ProcessPoolExecutor
 from multiprocessing import get_context
 from typing import Any
 
 from app.core.config import Settings
 from app.engine.bots import chess as chess_bot
+from app.engine.chess.analysis import Line
+from app.engine.chess.board import Position
 from app.engine.core.rng import Rng
 from app.services.games import adapter_for
 from app.services.stockfish import StockfishClient
@@ -72,6 +75,18 @@ class BotRunner:
             out = await self._think(game, view, style, seed, stream, ask=False)
         return None if isinstance(out, chess_bot.AskStockfish) else out
 
+    async def review_lines(self, pos: Position, budget: int) -> list[Line]:
+        """Our search's two best lines for the end-of-match review, off the event loop."""
+        return await self.compute(chess_bot.review_lines, pos, budget)
+
+    async def compute[T](self, fn: Callable[..., T], *args: Any) -> T:
+        """Pure CPU work off the event loop, in the same worker processes (inline without them).
+        ``fn`` and what goes in and out must pickle."""
+        if self.pool is None:
+            return fn(*args)
+        loop = asyncio.get_running_loop()
+        return await loop.run_in_executor(self.pool, fn, *args)
+
     async def close(self) -> None:
         if self.pool is not None:
             self.pool.shutdown(wait=False, cancel_futures=True)
```

Apply to `backend/app/services/games.py`:

```diff
diff --git a/backend/app/services/games.py b/backend/app/services/games.py
index 4138ac0..ec53571 100644
--- a/backend/app/services/games.py
+++ b/backend/app/services/games.py
@@ -73,6 +73,8 @@ class GameAdapter:
     abandon_action: Callable[[int], Any] | None = None
     # The seat that played black, so a rematch gives it white (chess, spec F3 §3.2).
     black_seat: Callable[[Any], int] | None = None
+    # A finished match gets the end-of-match review (chess, spec F3 §6.5).
+    reviewed: bool = False
 
 
 def _codec(
@@ -257,6 +259,7 @@ CHESS = GameAdapter(
     stamp=_chess_stamp,
     abandon_action=lambda seat: ChessAction("forfeit", seat),
     black_seat=lambda state: state.colors.index(BLACK),
+    reviewed=True,
 )
 
 GAMES: dict[str, GameAdapter] = {"blackjack": BLACKJACK, "poker": POKER, "chess": CHESS}
```

Apply to `backend/app/services/matches.py`:

```diff
diff --git a/backend/app/services/matches.py b/backend/app/services/matches.py
index c1966ca..d7dee2b 100644
--- a/backend/app/services/matches.py
+++ b/backend/app/services/matches.py
@@ -17,6 +17,7 @@ from app.db.session import Database
 from app.engine.core.commit import seed_commit
 from app.engine.core.types import EngineError
 from app.engine.version import RULES_VERSION
+from app.services.analysis import AnalysisService
 from app.services.bots import BotRunner
 from app.services.games import MatchSeats, adapter_for
 from app.services.runtime import LiveMatch, Pause, RoomRuntime, SeatSlot
@@ -27,10 +28,17 @@ SERVER_ONLY_OUTCOME = frozenset({"hands"})
 
 
 class MatchService:
-    def __init__(self, db: Database, settings: Settings, bots: BotRunner) -> None:
+    def __init__(
+        self,
+        db: Database,
+        settings: Settings,
+        bots: BotRunner,
+        analysis: AnalysisService | None = None,
+    ) -> None:
         self.db = db
         self.settings = settings
         self.bots = bots
+        self.analysis = analysis
 
     # ------------------------------------------------------------------ start
     async def start(self, room: RoomRuntime, user_id: uuid.UUID) -> LiveMatch:
@@ -192,6 +200,9 @@ class MatchService:
         room.hands.update(new_hands)
         match.finished = True
         room.deadlines.clear()
+        room.extras = None  # the last review was of the match before this one
+        if match.adapter.reviewed and self.analysis is not None:
+            self.analysis.submit(room, match.id)
         self._clear_pause(room)
         if room.timer_task is not None:
             room.timer_task.cancel()
```

Apply to `backend/app/services/rooms.py`:

```diff
diff --git a/backend/app/services/rooms.py b/backend/app/services/rooms.py
index ee64b74..6dfbb81 100644
--- a/backend/app/services/rooms.py
+++ b/backend/app/services/rooms.py
@@ -88,6 +88,8 @@ class RoomService:
                 room.idle_task = None
             await self.matches.on_reconnect(room, user.id)
             await room.broadcast()
+            if room.extras is not None:  # the last chess review, for a late arrival
+                await room.send_to(user.id, room.extras)
         return room
 
     async def leave(self, conn: Connection, user: User) -> None:
```

Apply to `backend/app/services/runtime.py`:

```diff
diff --git a/backend/app/services/runtime.py b/backend/app/services/runtime.py
index 6caab86..4bff05e 100644
--- a/backend/app/services/runtime.py
+++ b/backend/app/services/runtime.py
@@ -106,6 +106,9 @@ class RoomRuntime:
     # A chess clock's running turn: its key and when it began (monotonic), from which the server
     # measures each move's time (spec F3 §3.3).
     turn: tuple[Hashable, float] | None = None
+    # The last chess review sent to the room (match_extras), kept until the next match ends, so
+    # someone who joins later gets it too.
+    extras: dict[str, Any] | None = None
     timer_task: asyncio.Task[None] | None = None
     bot_task: asyncio.Task[None] | None = None
     idle_task: asyncio.Task[None] | None = None
@@ -237,6 +240,9 @@ class RoomRuntime:
         for user_id in list(self.members):
             await self._send(user_id, payload)
 
+    async def send_to(self, user_id: uuid.UUID, payload: dict[str, Any]) -> None:
+        await self._send(user_id, payload)
+
     async def _send(self, user_id: uuid.UUID, *payloads: dict[str, Any] | None) -> None:
         """Sends under the room lock, so each send is bounded: a client that stopped reading or a
         dead socket is dropped instead of freezing the room."""
```

Apply to `backend/app/services/stockfish.py`:

```diff
diff --git a/backend/app/services/stockfish.py b/backend/app/services/stockfish.py
index 22d6c04..acae119 100644
--- a/backend/app/services/stockfish.py
+++ b/backend/app/services/stockfish.py
@@ -11,15 +11,19 @@ import os
 from collections.abc import Sequence
 
 from app.core.config import Settings
+from app.engine.chess.analysis import Line
 
 log = logging.getLogger("curinga.stockfish")
 
 # Spec F3 §6.3; the calibration script (scripts/calibrate_chess.py) checks each pair.
 LEVEL_OPTIONS: dict[str, dict[str, str]] = {
-    "beginner": {"UCI_LimitStrength": "false", "Skill Level": "1"},
-    "club": {"UCI_LimitStrength": "true", "UCI_Elo": "1700"},
-    "strong": {"UCI_LimitStrength": "true", "UCI_Elo": "2100"},
+    "beginner": {"UCI_LimitStrength": "false", "Skill Level": "1", "MultiPV": "1"},
+    "club": {"UCI_LimitStrength": "true", "UCI_Elo": "1700", "MultiPV": "1"},
+    "strong": {"UCI_LimitStrength": "true", "UCI_Elo": "2100", "MultiPV": "1"},
+    # The end-of-match review (spec F3 §6.5): full strength, the two best lines.
+    "review": {"UCI_LimitStrength": "false", "Skill Level": "20", "MultiPV": "2"},
 }
+REVIEW_DEPTH = 12
 
 
 class StockfishClient:
@@ -54,16 +58,26 @@ class StockfishClient:
                 await self._stop()  # its answer would reach the next question
                 raise
 
+    async def lines(self, fen: str, depth: int = REVIEW_DEPTH) -> list[Line] | None:
+        """The two best lines of a position at full strength, or None if Stockfish failed."""
+        async with self._lock:
+            try:
+                return await asyncio.wait_for(self._lines(fen, depth), self.timeout + 10)
+            except (TimeoutError, OSError, EOFError) as exc:
+                log.warning("Stockfish failed (%r); a fresh process answers next time", exc)
+                await self._stop()
+                return None
+            except asyncio.CancelledError:
+                await self._stop()
+                raise
+
     async def close(self) -> None:
         async with self._lock:
             await self._stop()
 
     async def _ask(self, fen: str, level: str) -> str | None:
         await self._start()
-        if level != self._level:
-            for name, value in LEVEL_OPTIONS.get(level, LEVEL_OPTIONS["club"]).items():
-                await self._send(f"setoption name {name} value {value}")
-            self._level = level
+        await self._set_level(level)
         await self._send(f"position fen {fen}")
         await self._send(f"go movetime {self.movetime_ms}")
         while True:
@@ -71,6 +85,26 @@ class StockfishClient:
             if words and words[0] == "bestmove":
                 return words[1] if len(words) > 1 and words[1] != "(none)" else None
 
+    async def _lines(self, fen: str, depth: int) -> list[Line]:
+        await self._start()
+        await self._set_level("review")
+        await self._send(f"position fen {fen}")
+        await self._send(f"go depth {depth}")
+        found: dict[int, Line] = {}
+        while True:
+            words = (await self._read()).split()
+            if words and words[0] == "bestmove":
+                return [found[k] for k in sorted(found)]
+            line = _info_line(words)
+            if line is not None:
+                found[line[0]] = line[1]
+
+    async def _set_level(self, level: str) -> None:
+        if level != self._level:
+            for name, value in LEVEL_OPTIONS.get(level, LEVEL_OPTIONS["club"]).items():
+                await self._send(f"setoption name {name} value {value}")
+            self._level = level
+
     async def _start(self) -> None:
         if self._proc is not None and self._proc.returncode is None:
             return
@@ -109,3 +143,15 @@ class StockfishClient:
     async def _until(self, token: str) -> None:
         while await self._read() != token:
             pass
+
+
+def _info_line(words: list[str]) -> tuple[int, Line] | None:
+    """``info depth 12 multipv 2 score cp -31 ... pv e7e5 g1f3`` as (2, Line("e7e5", cp=-31));
+    the deepest report of each line wins, as it comes last."""
+    if not words or words[0] != "info" or "pv" not in words or "score" not in words:
+        return None
+    rank = int(words[words.index("multipv") + 1]) if "multipv" in words else 1
+    at = words.index("score")
+    kind, value = words[at + 1], int(words[at + 2])
+    move = words[words.index("pv") + 1]
+    return rank, Line(move, cp=value) if kind == "cp" else Line(move, mate=value)
```

Apply to `backend/app/services/verification.py`:

```diff
diff --git a/backend/app/services/verification.py b/backend/app/services/verification.py
index 64749eb..d27a179 100644
--- a/backend/app/services/verification.py
+++ b/backend/app/services/verification.py
@@ -5,6 +5,7 @@ action against the engine, and the re-simulated result against the stored one. U
 from __future__ import annotations
 
 import uuid
+from collections.abc import Mapping, Sequence
 from dataclasses import dataclass
 from typing import Any
 
@@ -24,13 +25,17 @@ class Verification:
     message: str
 
 
-def initial_state(match: Match) -> tuple[GameAdapter, Any]:
+def setup_state(
+    game: str, config: Mapping[str, Any], seats: Sequence[Mapping[str, Any]], seed: bytes
+) -> tuple[GameAdapter, Any]:
     """The engine state a stored match started from (its config, seats, chaos hands and seed)."""
-    adapter = adapter_for(match.game)
-    config = adapter.build_config(
-        parse_room_config(match.config), MatchSeats.from_rows(match.seats)
-    )
-    return adapter, adapter.rules.setup(config, match.seed)
+    adapter = adapter_for(game)
+    built = adapter.build_config(parse_room_config(config), MatchSeats.from_rows(seats))
+    return adapter, adapter.rules.setup(built, seed)
+
+
+def initial_state(match: Match) -> tuple[GameAdapter, Any]:
+    return setup_state(match.game, match.config, match.seats, match.seed)
 
 
 async def verify_match(db: Database, match_id: uuid.UUID) -> Verification:
```

Create `backend/migrations/versions/20261016_0005_match_analysis.py` (the whole file):

```python
"""chess matches keep their end-of-match review

Revision ID: 0005
Revises: 0004
Create Date: 2026-10-16 09:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # Spec F3 §6.5: written after the match ends; empty for 21, poker and older chess matches.
    op.add_column("matches", sa.Column("analysis", postgresql.JSONB(), nullable=True))


def downgrade() -> None:
    op.drop_column("matches", "analysis")
```

- [ ] **Step 5: The frontend.**

Apply to `frontend/src/net/protocol.ts`:

```diff
diff --git a/frontend/src/net/protocol.ts b/frontend/src/net/protocol.ts
index b7384bf..aab8b3c 100644
--- a/frontend/src/net/protocol.ts
+++ b/frontend/src/net/protocol.ts
@@ -288,6 +288,27 @@ export interface ChessView {
 
 export type MatchView = BlackjackView | PokerView | ChessView
 
+/** A key moment of a chess match (spec F3 §6.5); the screen words it from its kind. */
+export interface ChessMoment {
+  kind: 'missed_mate' | 'chaos' | 'swing'
+  ply: number
+  color: ChessColor
+  piece: string
+  square: Square
+  before: number
+  after: number
+  mate?: number
+  event?: 'burn' | 'slip' | 'swap'
+}
+
+/** The end-of-match review: white's winning chance after each move (from the start), the marks
+ * from each mover's side, and up to four key moments. It never names a better move. */
+export interface ChessAnalysis {
+  chances: number[]
+  marks: ('??' | '?' | '!' | null)[]
+  moments: ChessMoment[]
+}
+
 export interface MatchResult {
   winners: number[]
   scores: Record<string, number>
@@ -304,6 +325,7 @@ export type ServerMessage =
     clock_started_at: number | null
   }
   | { type: 'match_over'; match_id: string; result: MatchResult; seed: string; commit: string }
+  | { type: 'match_extras'; match_id: string; analysis: ChessAnalysis }
   | ({ type: 'error' } & { error: Record<string, { message: string }> })
   | { type: 'pong' }
 
```

Apply to `frontend/src/stores/room.ts`:

```diff
diff --git a/frontend/src/stores/room.ts b/frontend/src/stores/room.ts
index bb0e9ed..1a670e3 100644
--- a/frontend/src/stores/room.ts
+++ b/frontend/src/stores/room.ts
@@ -1,15 +1,7 @@
 import { create } from 'zustand'
 import { api, unwrap } from '../net/api'
 import { ApiError, parseEnvelope, type ErrorInfo } from '../net/errors'
-import type {
-  ActionPayload,
-  ClientMessage,
-  MatchResult,
-  MatchView,
-  RoomConfig,
-  RoomState,
-  ServerMessage,
-} from '../net/protocol'
+import type { ActionPayload, ChessAnalysis, ClientMessage, MatchResult, MatchView, RoomConfig, RoomState, ServerMessage } from '../net/protocol'
 import { RoomSocket, defaultWsUrl, type SocketFactory, type SocketStatus } from '../net/ws'
 
 interface MatchSnapshot {
@@ -28,12 +20,20 @@ interface MatchOver {
   commit: string
 }
 
+/** A chess match's end-of-match review, which arrives after match_over (spec F3 §6.5). */
+interface MatchExtras {
+  matchId: string
+  analysis: ChessAnalysis
+}
+
 interface RoomStore {
   status: SocketStatus | 'idle'
   closeCode: number | null
   room: RoomState | null
   match: MatchSnapshot | null
   over: MatchOver | null
+  /** The last chess review, kept until the next match ends (the server sends it to late arrivals too). */
+  extras: MatchExtras | null
   lastError: ErrorInfo | null
   /** When this client saw the table paused (epoch ms): its clocks stand still from then. */
   pausedAt: number | null
@@ -84,7 +84,10 @@ export const useRoomStore = create<RoomStore>((set, get) => {
         break
       }
       case 'match_over':
-        set({ over: { matchId: msg.match_id, result: msg.result, seed: msg.seed, commit: msg.commit } })
+        set({ over: { matchId: msg.match_id, result: msg.result, seed: msg.seed, commit: msg.commit }, extras: null })
+        break
+      case 'match_extras':
+        set({ extras: { matchId: msg.match_id, analysis: msg.analysis } })
         break
       case 'error':
         set({ lastError: parseEnvelope(msg) })
@@ -105,11 +108,12 @@ export const useRoomStore = create<RoomStore>((set, get) => {
     room: null,
     match: null,
     over: null,
+    extras: null,
     lastError: null,
     pausedAt: null,
     connect(token, factory) {
       socket?.close()
-      set({ status: 'connecting', closeCode: null, room: null, match: null, over: null, lastError: null, pausedAt: null })
+      set({ status: 'connecting', closeCode: null, room: null, match: null, over: null, extras: null, lastError: null, pausedAt: null })
       socket = new RoomSocket({
         url: defaultWsUrl(),
         token,
@@ -123,7 +127,7 @@ export const useRoomStore = create<RoomStore>((set, get) => {
     disconnect() {
       socket?.close()
       socket = null
-      set({ status: 'idle', room: null, match: null, over: null, pausedAt: null })
+      set({ status: 'idle', room: null, match: null, over: null, extras: null, pausedAt: null })
     },
     takeSeat: (seat) => send({ type: 'take_seat', seat }),
     leaveSeat: () => send({ type: 'leave_seat' }),
```

- [ ] **Step 6: Run the same tests and watch them pass.**

Expected (backend): 45 passed.

Expected (frontend): Test Files 1 passed (1); Tests 22 passed (22).

- [ ] **Step 7: The gate.**

```bash
cd backend && uv run pytest -q && uv run pytest -q -m "rooms or slow" -n auto \
  && uv run mypy --strict app && uv run ruff check && uv run ruff format --check \
  && uv run lint-imports && uv run alembic check
```

```bash
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

- [ ] **Step 8: Commit and open the PR.**

`pr.md` holds the commit's body, the Review Focus items the task closes and the gate's results.

```bash
git add -A backend frontend
git status --short  # nothing else, never .claude/settings.json
git commit -F - <<'EOF'
feat(chess): the end-of-match review: every position evaluated once in the background, winning chances on one scale, the marks ?? ? ! and up to four key moments, stored and sent as match_extras

After a chess match ends a queue reviews it, one match at a time: the positions that stand are
rebuilt from the event log in the bot pool, off the event loop (a takeback drops what it undid),
Stockfish gives the two best lines of a clean position at depth 12 and our own search those of a
position with chaos. The pure review turns them into white's chance after each move, the marks
from each mover's side and the key moments (missed mates in three or fewer, chaos that moved ten
points, the biggest swings); it never names a better move. The review goes to matches.analysis
(migration 0005) and, while its match is still the room's last, to the room as match_extras,
kept for late arrivals until the next match ends.
EOF
git push -u origin feat/f3-chess-review
gh pr create --title "$(git log -1 --format=%s)" --body-file pr.md
```


---

## After Task 9

Part 1 meets the acceptance criteria of spec §11 that need no table:

- **2.** Perft matches python-chess in the classical game (Task 3), and the same seed with the same log replays the same match (the properties of Tasks 4 and 5, the seed check of Task 1).
- **3.** The Fog leaks only what the legal moves leak (Task 5's adversarial property), and no view leaks a chaos hand or a hidden value (Tasks 1 and 5).
- **4.** A restart of the API loses no match, and the chess clock resumes without charging the downtime (Task 8).
- **5.** The AI decides well within 2 s (strong about 1.3 s a move on the development machine, Stockfish 300 ms), and a table never freezes, even without Stockfish (Task 7's fallbacks, Task 8's room settings played to the end).
- **6.** 21 and poker work with no spectator and no replay, and `/replay/...` falls on the "not found" page (Task 1).

Criteria 1 (a match to the end on desktop and phone, in every mode and clock) and 7 (the living terrain and the ladder run smoothly) need the table, so they belong to Part 2. Part 2 gets its own validated reference, built from the approved mockups in the order 11, 10, 12, 13, 14, and then its plan.

**Found on the way.** Task 7's CI run exposed a crash of the phone's poker table that `main` already had. The bot pool changed the pace of the E2E, and a street now ended without ending the hand while a person held a blind's marker. My bet and that marker share one element on the phone's felt; the gather's ghost moved that live element out of the page, and React's next removal of it threw `removeChild`. #81 fixed it (a ghost flies a copy of a node React still shows) with a regression test, before Task 7 merged.
