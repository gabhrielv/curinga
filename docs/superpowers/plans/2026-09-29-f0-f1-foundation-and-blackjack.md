# Curinga F0 + F1 (Foundation + 21 multiplayer) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans for your own tasks (you are a teammate in an agent team; the lead coordinates). Steps use checkbox (`- [ ]`) syntax for tracking. Use the skills that make sense for your role (see your `.claude/agents/<role>.md`).

**Goal:** A deployed-ready monorepo where friends create a private 21 room by link, play a full match with chaos cards, the draft and bots, reconnect, rematch, and replay it with a verified seed.

**Architecture:** Server-authoritative. Pure deterministic Python engine (`backend/app/engine`, reducer + rule-point modifiers + event scheduler + SHA-256 counter-mode RNG sub-streams) driven by FastAPI services (`backend/app/services`) that event-source every action into Postgres, broadcast per-seat views over one WebSocket, and rebuild rooms on boot. React client renders views and sends intents.

**Tech Stack:** Python 3.12, uv, FastAPI 0.142, SQLAlchemy 2.1 async + asyncpg, Alembic, Pydantic 2, argon2-cffi, pytest + hypothesis + httpx-ws, mypy strict, ruff, import-linter · Vite 8, React 19, TypeScript 6, Tailwind 4, Motion, Zustand, TanStack Query, react-router 8, react-i18next, openapi-fetch, Vitest 5, oxlint, Playwright · Postgres 16, Caddy 2, Docker Compose, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-09-29-curinga-design.md` (§17 F0 and §18 F1 are the acceptance criteria).

**Reference implementation:** `/home/gabhriel/projects/curinga-prototype/` (outside the repo). The lead built and validated it before this plan: backend 42 engine tests + 27 integration tests green, mypy strict, ruff, import-linter (2 contracts kept), `alembic check` clean; frontend 16 tests, `tsc -b`, oxlint and `vite build` green; `docker compose up --build` served the app on https://localhost and created a guest + room end-to-end. **Every file listed in a task exists there with its final content.** Update 2026-09-30 (lead): the reference now also has the guest-cleanup job (`app/services/maintenance.py` + `tests/integration/test_maintenance.py`), per-seat turn `deadlines` in every `match_view` (server) and a visual countdown (client), the RF-1…RF-4 tests inside `test_realtime.py` (all green), adversarial tests (`tests/adversarial/`), a Playwright smoke test (`frontend/e2e/`, `playwright.config.ts`) and `.github/workflows/e2e.yml`. Reference totals: backend 73 tests, frontend 17 tests, E2E 2/2 (desktop + phone). Port it into the repo through TDD: copy the task's tests first, run them and watch them fail, copy the implementation, run them green, then improve where your judgment or the reviewers ask. Do not copy files belonging to a later task.

## Global Constraints

- Python `>=3.12`; Node 22; Postgres 16 on **host port 5433** (`127.0.0.1:5433`; 5432 is taken by a local Postgres on the dev machine).
- Test DB URL: `postgresql+asyncpg://curinga:curinga@localhost:5433/curinga_test` (env `CURINGA_TEST_DATABASE_URL`); migrations check DB `curinga_migrations`.
- Error envelope, REST and WS: `{"error": {"<CODE>": {"message": "..."}}}` — exactly one key; codes in `backend/app/core/messages.py`.
- Business rules only in `backend/app/services`; `app/engine` is stdlib-only (import-linter contract); layers `app.main → app.api | app.ws → app.services → app.db`.
- Session cookie `curinga_session`: httpOnly, Secure, SameSite=Lax, 30 days sliding; argon2id; 256-bit tokens stored as SHA-256.
- Seeds: 128-bit, commit `SHA-256(seed ‖ match_id)` published at start, seed revealed only after the match ends.
- Max 2 active chaos events; announced one event-turn ahead; chaos hand max 3 (4th always enters, discard an older one).
- Timers: bet 20 s, turn 30 s, reconnect grace 90 s, bot delay 0.7 s, idle room close 600 s (all in `Settings`).
- UI languages PT-BR (default) + EN; mobile-first; chaos neon (#3cffd0 / #5200ff) only for chaos events; gold/black only for boss/victory.
- **No AI trace in commits, PRs or review comments.** One branch + one PR per task, Conventional Commits, CI green before merge (the lead merges).

## Review Focus

The spec implies these inputs but the prototype's tests do not pin them. Each one gets a test in the owning task (marked **[RF-n]**):

1. **[RF-1] Double click on an action** (two identical intents with the same `expected_version`): the second must be rejected with `STALE_ACTION`, never applied twice. → Task 9.
2. **[RF-2] Same user in two tabs** of one room: closing one tab must not start the disconnect grace or a bot takeover while the other tab is still connected. → Task 9.
3. **[RF-3] Reconnect mid-match**: re-joining must immediately deliver the current `room_state` and the seat's `match_view` (not wait for the next action). → Task 9.
4. **[RF-4] Host closes the room during a match**: the match is marked `aborted`, every member receives a `room_state` with `closed: true`, and further intents get `ROOM_NOT_FOUND`. → Task 9.
5. **[RF-5] 360 px wide phone**: the whole 21 flow (bet, act, chaos hand, discard) is usable without horizontal scrolling. → Task 20.

---

## Task 0 (lead): Repository bootstrap

- [ ] Create the private repo and push `main`: `gh repo create gabhrielv/curinga --private --source . --push`.
- [ ] Try to protect `main` requiring the `backend` and `frontend` checks (`gh api -X PUT repos/gabhrielv/curinga/branches/main/protection ...`). Private repos on a free plan reject this with HTTP 403; if so, the lead only merges PRs whose `gh pr checks` are all green.
- [ ] Create the shared task list (Tasks 1–20) with owners and dependencies; spawn the team.

---

## Task 1 (platform-coder): Backend skeleton, error envelope, health, CI

**Files (copy from the reference):**
- Create: `backend/pyproject.toml` (all runtime + dev deps and the ruff/pytest/mypy/import-linter config), `backend/uv.lock` (`uv lock`), `backend/app/__init__.py`, `backend/app/core/{__init__,config,messages,errors,ratelimit}.py`, `backend/app/db/{__init__,base,session}.py`, `backend/app/api/__init__.py`, `backend/app/api/health.py`, `backend/app/api/deps.py` (**only** `get_settings_dep`, `get_db`, `DbDep`, `SettingsDep` for now), `backend/app/main.py` (**only** the health router for now), `backend/scripts/init-test-db.sql`, `docker-compose.yml` (**only** the `db` service + `pgdata` volume), `.github/workflows/backend.yml`
- Test: `backend/tests/{__init__,conftest}.py`, `backend/tests/integration/{__init__,test_errors}.py`

**Interfaces:**
- Produces: `Settings` (`app.core.config`), `AppError(code, status, message=None)`, `error_body(code, message)`, `install_error_handlers(app)`, `message_for(code, locale)`, `pick_locale(accept_language, user_locale)`, `RateLimiter.hit(key)` + `login_limiter`/`signup_limiter`/`room_limiter`, `Database(url).session()`, `create_app(settings)`, fixtures `settings`, `app`, `client`, `clean_db`, constant `ORIGIN`.

- [ ] **Step 1:** `docker compose up -d db` (fresh volume creates `curinga_test` and `curinga_migrations` via `init-test-db.sql`).
- [ ] **Step 2:** Copy the tests. `test_errors.py::test_422_names_fields` uses `/api/auth/register` (Task 3); in this task replace its body with a route registered inside the test:
  ```python
  async def test_422_names_fields(app, client: AsyncClient) -> None:  # type: ignore[no-untyped-def]
      from pydantic import BaseModel

      class Body(BaseModel):
          username: str
          password: str

      @app.post("/api/echo")
      async def echo(body: Body) -> dict[str, str]:
          return {"ok": "yes"}

      r = await client.post("/api/echo", json={})
      message = r.json()["error"]["VALIDATION_ERROR"]["message"]
      assert r.status_code == 422 and "username" in message and "password" in message
  ```
- [ ] **Step 3:** `cd backend && uv sync && uv run pytest tests/integration/test_errors.py -q` → FAIL (no app).
- [ ] **Step 4:** Copy the implementation files listed above (trimmed `deps.py`/`main.py`).
- [ ] **Step 5:** `uv run pytest -q && uv run mypy app && uv run ruff check && uv run ruff format --check && uv run lint-imports` → all green.
- [ ] **Step 6:** Commit `feat(backend): app skeleton with error envelope and health check`, open the PR, notify both reviewers.

## Task 2 (platform-coder): Users/sessions models and first migration

**Files:** `backend/app/db/models.py` (**only** `User`, the `uq_users_username_lower` index and `UserSession`), `backend/alembic.ini`, `backend/migrations/{env.py,script.py.mako}`, `backend/migrations/versions/20260929_0001_users_and_sessions.py`
**Depends on:** Task 1.

- [ ] **Step 1:** Write the failing check: `CURINGA_DATABASE_URL=postgresql+asyncpg://curinga:curinga@localhost:5433/curinga_migrations uv run alembic upgrade head` → FAIL (no alembic setup).
- [ ] **Step 2:** Copy the files; run `alembic upgrade head` then `alembic check` → "No new upgrade operations detected."
- [ ] **Step 3:** `uv run pytest -q` still green (conftest uses `create_all`).
- [ ] **Step 4:** Commit `feat(db): users and sessions with first migration`, PR.

## Task 3 (platform-coder): Accounts — register, login, logout, guest, upgrade, profile

**Files:** `backend/app/core/{security,origin}.py`, `backend/app/db/repositories/{__init__,users}.py`, `backend/app/services/{__init__,auth}.py`, `backend/app/api/{deps,schemas,auth,me}.py` (full `deps.py`), `backend/app/main.py` (+ auth and me routers)
**Test:** `backend/tests/integration/test_auth.py`; restore the original `test_422_names_fields` (via `/api/auth/register`).
**Depends on:** Task 2.

**Interfaces:**
- Produces: `SESSION_COOKIE`, `hash_password`, `verify_password`, `new_token`, `token_hash`, `require_trusted_origin`, `is_trusted_origin(origin, allowed)`, `AuthService(db, settings)` with `register/login/logout/create_guest/upgrade_guest/authenticate/update_profile`, deps `UserDep`, `AuthDep`, `set_session_cookie`, `clear_session_cookie`, `client_ip`, `me_out(user) -> MeOut`.

- [ ] **Step 1:** Copy `test_auth.py`; run → FAIL.
- [ ] **Step 2:** Copy the implementation; run the whole suite → 13 tests green (8 auth + 5 errors).
- [ ] **Step 3:** Self-audit with the `security-review` skill (cookie flags, timing-equalized login, guest upgrade name hijack, rate limits). Commit `feat(auth): accounts, sessions, guest play and profile`, PR.

## Task 4 (engine-coder): Engine core — RNG, commit-reveal, types, rule context, catalog

**Files:** `backend/app/engine/{__init__,catalog}.py` → **not yet** (catalog.py needs 21 cards; Task 6). Create: `backend/app/engine/__init__.py`, `backend/app/engine/core/{__init__,rng,commit,types,context}.py`, `backend/app/engine/events/{__init__,catalog}.py`
**Test:** `backend/tests/unit/__init__.py`, `backend/tests/unit/engine/{__init__,test_rng,test_commit,test_catalog_context}.py`
**Depends on:** Task 1 (pyproject/dev tools).

**Interfaces:**
- Produces (RNG revised 2026-09-30 after the security audit: SHA-256 counter mode, class `Rng`, 16-byte seeds, domain-separated sub-streams incl. `secret`; same method names): `Rng.from_seed(seed: bytes, purpose: str)`, `.from_state(RngState)`, `.snapshot() -> RngState`, `.next_u32()`, `.randbelow(n)`, `.shuffled(seq) -> list`, `.weighted_index(weights)`; `seed_commit(seed, match_id) -> str`, `verify_commit(seed, match_id, commit)`; `Fact(name, data)`, `Transition[S](state, facts)`, `Outcome(winners, scores, data)`, `EngineError(code, detail)`, `GameRules[S]` protocol (`setup, parse_action, legal_actions, decision_key, pending_seats, apply, view, replay_view, outcome`); `RuleContext(active, catalog).transform(point, value, **info)`; `Rarity`, `RARITY_WEIGHT`, `WhenPlayed`, `Trigger(kind, n, fact).fires(turn, facts)`, `ActiveEvent(card_id, params, owner, remaining, secret)`, `ChaosCardDef(...)`, `Catalog(cards).get/has/for_game/all`, `CatalogError`.

- [ ] **Step 1:** Copy the three test files; `uv run pytest tests/unit -q` → FAIL (imports).
- [ ] **Step 2:** Copy the implementation; → green. `test_rng::test_matches_pcg32_reference_vector` must pass exactly (official pcg32 vector `0xa15c02b7 …`).
- [ ] **Step 3:** `uv run mypy app/engine && uv run lint-imports` green. Commit `feat(engine): deterministic hash-based RNG, commit-reveal and rule context`, PR.

## Task 5 (engine-coder): Event scheduler, draft and chaos hand

**Files:** `backend/app/engine/events/{scheduler,draft,hand}.py`
**Test:** `backend/tests/unit/engine/{test_scheduler,test_draft_hand}.py`
**Depends on:** Task 4.

**Interfaces:**
- Produces: `MAX_ACTIVE = 2`, `SchedulerState(pool, turn, active, pending)`, `boundary(state, facts, catalog, rng) -> BoundaryResult(state, activated, expired, facts)`, `announce_played(state, card, owner, rng) -> (state, Fact)` (raises `CARD_NOT_PLAYABLE`); `DraftState(turn, stake)`, `plan_turn(rng, total_turns)` (middle third), `reveal(rng, card_ids)`; `HAND_LIMIT = 3`, `award(hand, card) -> (hand, must_discard)`, `discard_old(hand, index)` (newest protected), `remove_at(hand, index) -> (card, hand)`.

- [ ] **Step 1:** Copy tests → FAIL. **Step 2:** Copy implementation → green (10 tests). **Step 3:** mypy/ruff green. Commit `feat(engine): chaos event scheduler, draft and chaos hand`, PR.

## Task 6 (engine-coder): 21 engine with the four chaos cards and the draft

**Files:** `backend/app/engine/blackjack/{__init__,cards,state,events,rules}.py`, `backend/app/engine/catalog.py`
**Test:** `backend/tests/unit/engine/test_blackjack_rules.py`, `backend/tests/property/{__init__,test_blackjack_properties}.py`
**Depends on:** Task 5.

**Interfaces:**
- Produces: `hand_total(cards, target) -> (total, soft)`, `new_shoe(decks)`, `points(card)`; `BlackjackConfig(seats, total_rounds, starting_chips=1000, min_bet=10, max_bet=500, decks=6, reshuffle_at=0.75, events_mode, chosen_events, initial_hands)`, `EventsMode`, `Phase` (`betting|playing|round_end(internal)|discarding|over`), `PlayerHand`, `Seat`, `RoundResult`, `BlackjackState`, `Action(kind, seat, amount=0, index=0)`; card ids `blackjack.moving_target|cursed_card|drunk_dealer|bust_insurance`; `CATALOG`; `BlackjackRules` implementing `GameRules` plus `target(state)`, `dealer_threshold(state)`, `playable_indices(state, seat)`, `apply_all(state, actions)`.

- [ ] **Step 1:** Copy both test files → FAIL.
- [ ] **Step 2:** Copy implementation → 19 deterministic rules tests + the hypothesis property test (60 random matches per mode: finish, chips ≥ 0, hands ≤ 3, replay equality, outcome present) green.
- [ ] **Step 3:** Commit `feat(blackjack): 21 engine with chaos cards and draft`, PR.

## Task 7 (engine-coder): 21 bots from the seat view only

**Files:** `backend/app/engine/bots/{__init__,blackjack_strategy,blackjack}.py`
**Test:** `backend/tests/unit/engine/test_bot.py`
**Depends on:** Task 6.

**Interfaces:**
- Produces: `dealer_outcomes(upcard, threshold, target)`, `stand_ev`, `hit_ev`, `double_ev`, `best_ev` (infinite-deck EV, cached per target/threshold); `decide(view: dict) -> dict | None` returning a client-shaped action payload.

- [ ] **Step 1:** Copy the test → FAIL. **Step 2:** Copy implementation → green (classic basic-strategy spots; 40 full 4-bot matches with only legal actions).
- [ ] **Step 3:** Commit `feat(bots): expected-value 21 bot that reacts to chaos rules`, PR.

## Task 8 (platform-coder): Rooms, matches and the event log in the database

**Files:** `backend/app/db/models.py` (+ `Room`, `RoomHand`, `Match`, `MatchAction`, `LargeBinary` import), `backend/migrations/versions/20260929_0002_rooms_and_matches.py`, `backend/app/db/repositories/rooms.py`, `backend/app/db/repositories/users.py` (`delete_stale_guests` with `CursorResult`)
**Depends on:** Task 3.

- [ ] **Step 1:** `alembic check` against `curinga_migrations` after adding the models without the migration → FAIL (new operations detected).
- [ ] **Step 2:** Copy migration 0002 → `alembic upgrade head && alembic check` clean; `uv run pytest -q` green.
- [ ] **Step 3:** Commit `feat(db): rooms, matches and match action log`, PR.

## Task 9 (platform-coder): Realtime services — rooms, matches, timers, bots, disconnects

**Files:** `backend/app/core/config.py` (timer settings), `backend/app/services/{room_config,games,runtime,matches,rooms}.py`
**Test:** `backend/tests/integration/test_realtime.py` (the first three tests: full match with bot takeover + replay, stale/spectator, bet timeout) **plus the Review Focus tests below**.
**Depends on:** Tasks 7 and 8.

**Interfaces:**
- Consumes: `BlackjackRules`, `decide`, `seed_commit`, repositories.
- Produces: `BlackjackRoomConfig`/`RoomConfig`; `GameAdapter` + `adapter_for(game)`; `Connection` protocol (`send_json`), `SeatSlot`, `LiveMatch`, `RoomRuntime` (`state_payload`, `view_payload`, `broadcast`, `send_all`), `RoomRegistry`; `MatchService(db, settings)` (`start`, `submit`, `apply`, `abort`, `after_change`, `on_disconnect`, `on_reconnect`); `RoomService(db, settings, registry, matches)` (`create`, `find`, `join`, `leave`, `take_seat`, `leave_seat`, `update_config`, `start_match`, `submit`, `close`).

- [ ] **Step 1:** Copy the three realtime tests and add these (all must FAIL first):
  ```python
  async def test_rf1_double_click_is_stale(app, services) -> None:  # type: ignore[no-untyped-def]
      rooms, _ = services
      host = await make_user(app, "rf1_host")
      room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
      conn = FakeConnection()
      await rooms.join(conn, host, token)
      await rooms.take_seat(conn, host, 0)
      await rooms.start_match(conn, host)
      match = room.match
      assert match is not None
      version = match.version
      await rooms.submit(conn, host, match.id, version, {"kind": "bet", "amount": 10})
      with pytest.raises(AppError) as exc:
          await rooms.submit(conn, host, match.id, version, {"kind": "bet", "amount": 10})
      assert exc.value.code == "STALE_ACTION"


  async def test_rf2_second_tab_keeps_the_seat_human(app, services) -> None:  # type: ignore[no-untyped-def]
      rooms, _ = services
      host = await make_user(app, "rf2_host")
      room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
      tab1, tab2 = FakeConnection(), FakeConnection()
      await rooms.join(tab1, host, token)
      await rooms.join(tab2, host, token)
      await rooms.take_seat(tab1, host, 0)
      await rooms.start_match(tab1, host)
      await rooms.leave(tab1, host)
      await asyncio.sleep(0.2)  # longer than the 0.05 s grace used by `fast`
      assert room.match is not None and room.match.seats[0].bot_controlled is False
      assert host.id not in room.disconnect_tasks


  async def test_rf3_rejoin_gets_state_and_view_immediately(app, services) -> None:  # type: ignore[no-untyped-def]
      rooms, _ = services
      host = await make_user(app, "rf3_host")
      _room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
      first = FakeConnection()
      await rooms.join(first, host, token)
      await rooms.take_seat(first, host, 0)
      await rooms.start_match(first, host)
      await rooms.leave(first, host)
      again = FakeConnection()
      await rooms.join(again, host, token)
      assert again.last("room_state") is not None
      view = again.last("match_view")
      assert view is not None and view["seat"] == 0


  async def test_rf4_host_closing_aborts_the_match(app, services) -> None:  # type: ignore[no-untyped-def]
      rooms, _ = services
      host, guest = await make_user(app, "rf4_host"), await make_user(app, "rf4_guest")
      room, token = await rooms.create(host, BlackjackRoomConfig(seats=2, events_mode="off"))
      ch, cg = FakeConnection(), FakeConnection()
      await rooms.join(ch, host, token)
      await rooms.join(cg, guest, token)
      await rooms.take_seat(ch, host, 0)
      await rooms.take_seat(cg, guest, 1)
      await rooms.start_match(ch, host)
      match = room.match
      assert match is not None
      with pytest.raises(AppError) as not_host:
          await rooms.close(cg, guest)
      assert not_host.value.code == "NOT_HOST"
      await rooms.close(ch, host)
      assert cg.last("room_state")["room"]["closed"] is True  # type: ignore[index]
      async with app.state.db.session() as session:
          from app.db.repositories import rooms as repo
          row = await repo.get_match(session, match.id)
          assert row is not None and row.status == "aborted"
      with pytest.raises(AppError) as gone:
          await rooms.submit(cg, guest, match.id, match.version, {"kind": "bet", "amount": 10})
      assert gone.value.code == "ROOM_NOT_FOUND"
  ```
- [ ] **Step 2:** Copy the implementation → all realtime tests green (RF-1…RF-4 verified green against the reference). `RoomRuntime.view_payload` also carries `deadlines: {seat: seconds_left}` for the waiting human seats, and `MatchService.after_change` schedules timers **before** broadcasting so those deadlines are fresh — assert it with the reference's `set(view["deadlines"]) == {"0", "1"}` line in the first realtime test.
- [ ] **Step 3:** Commit `feat(realtime): rooms, event-sourced matches, timers, bots and reconnection`, PR (reviewers: check locking, task cancellation and that no view leaks hidden info).

## Task 10 (platform-coder): Replays, boot recovery and the rooms REST API

**Files:** `backend/app/services/{replays,recovery}.py`, `backend/app/api/rooms.py`, `backend/app/main.py` (services on `app.state`, recovery in lifespan, rooms + ws routers — ws router arrives in Task 11, so include it there), `backend/app/scripts/{__init__,export_openapi}.py`
**Also:** `backend/app/services/maintenance.py` (daily guest cleanup started in the lifespan) with `backend/tests/integration/test_maintenance.py`.
**Test:** `test_realtime.py::test_recovery_rebuilds_the_same_state`; `test_maintenance.py`; `test_ws.py::test_events_catalog` and the REST half of `test_ws_join_room_and_errors` (create room → `GET /api/rooms/{token}` → 200 with `seats_total`) as a new `backend/tests/integration/test_rooms_api.py`.
**Depends on:** Task 9.

- [ ] **Step 1:** Tests → FAIL. **Step 2:** Copy implementation → green. **Step 3:** `uv run python -m app.scripts.export_openapi > /dev/null` works. Commit `feat(api): rooms REST, replays with seed verification and boot recovery`, PR.

## Task 11 (platform-coder): WebSocket endpoint and protocol

**Files:** `backend/app/ws/{__init__,protocol,endpoint}.py`, `backend/app/main.py` (+ `endpoint.router`)
**Test:** `backend/tests/integration/test_ws.py`
**Depends on:** Task 10.

**Interfaces:**
- Produces the wire protocol (spec §9.3): client `join_room|leave_room|take_seat|leave_seat|update_config|start_match|intent|close_room|ping`; server `room_state|match_view|match_over|error|pong`; close codes 4401 (no session) / 4403 (foreign Origin); 4 KB message cap; token bucket 20 msg/s, burst 40.

- [ ] **Step 1:** Copy `test_ws.py` → FAIL. **Step 2:** Copy implementation → green (27 backend integration+unit tests plus Task 9 RF tests). **Step 3:** Commit `feat(ws): authenticated WebSocket protocol for rooms and matches`, PR.

## Task 12 (platform-coder): Full stack with Docker Compose and Caddy

**Files:** `backend/Dockerfile`, `backend/.dockerignore`, `Caddyfile`, `docker-compose.yml` (full: `db`, `api`, `web`), `.env.example` (`POSTGRES_PASSWORD=`, `SITE_ADDRESS=localhost`), `README.md` (English: what it is, architecture diagram in text, how to run, how to test, the provably-fair replay explanation)
**Depends on:** Task 11 and Task 13 (`frontend/Dockerfile`).

- [ ] **Step 1:** Failing check: `docker compose up -d --build && curl -sk https://localhost/api/health` → fails (no api/web services).
- [ ] **Step 2:** Copy the files; the check returns `{"status":"ok"}`; `curl -skI https://localhost/` shows CSP, HSTS and nosniff headers; creating a guest and a room through `https://localhost` returns 201.
- [ ] **Step 3:** `docker compose down`. Commit `feat(infra): compose stack with Caddy HTTPS and security headers`, PR.

## Task 13 (frontend): Frontend scaffold, tooling, i18n and typed API client

**Files:** `frontend/{package.json,package-lock.json,index.html,vite.config.ts,tsconfig.json,tsconfig.app.json,tsconfig.node.json,.oxlintrc.json,.gitignore,.dockerignore,Dockerfile}`, `frontend/public/favicon.svg`, `frontend/src/i18n/{index.ts,pt-BR.json,en.json}`, `frontend/src/net/{api,errors,verify}.ts`, `frontend/src/net/{openapi.json,schema.d.ts}` (generated; regenerate with `npm run gen:api` once Task 11 is merged), `frontend/src/test/setup.ts`, `.github/workflows/frontend.yml`
**Test:** `frontend/src/net/{errors,verify}.test.ts`
**Depends on:** nothing (the reference `schema.d.ts` already covers the F1 API).

- [ ] **Step 1:** Copy config + `package.json`/lock, `npm ci`, copy the two tests → `npm test` FAIL.
- [ ] **Step 2:** Copy the implementation → `npm run lint && npm run typecheck && npm test && npm run build` green. Note: `openapi-typescript` needs TypeScript 5, so it runs through `npx` inside `gen:api` and is not a dependency.
- [ ] **Step 3:** Commit `feat(frontend): scaffold with i18n, typed API client and error envelope`, PR.

## Task 14 (frontend): DESIGN.md, tokens and base components

**Files:** `DESIGN.md`, `frontend/src/index.css`, `frontend/src/design/{cx.ts,cards.ts,BevelButton.tsx,Panel.tsx,PlayingCard.tsx,SwirlBackground.tsx,CrtOverlay.tsx,effects.ts}`, `frontend/src/audio/sfx.ts`
**Test:** create `frontend/src/design/components.test.tsx`:
```tsx
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BevelButton } from './BevelButton'
import { CrtOverlay } from './CrtOverlay'
import { PlayingCard } from './PlayingCard'

describe('design components', () => {
  it('renders cards with accessible names and face-down backs', () => {
    render(<><PlayingCard card="TH" /><PlayingCard card={null} /></>)
    expect(screen.getByRole('img', { name: '10 of hearts' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'face-down card' })).toBeInTheDocument()
  })
  it('keeps touch targets at least 44px (min-h-11 min-w-11)', () => {
    render(<BevelButton>Pedir</BevelButton>)
    expect(screen.getByRole('button', { name: 'Pedir' }).className).toMatch(/min-h-11/)
  })
  it('only renders the CRT overlay when enabled', () => {
    const { rerender } = render(<CrtOverlay enabled={false} />)
    expect(screen.queryByTestId('crt-overlay')).toBeNull()
    rerender(<CrtOverlay enabled />)
    expect(screen.getByTestId('crt-overlay')).toBeInTheDocument()
  })
})
```
**Depends on:** Task 13.

- [ ] **Step 1:** Write `DESIGN.md` with the stitch-design-taste skill, using exactly the approved tokens from spec §12 and `index.css` `@theme` (colors, Pixelify Sans + Inter, hard shadows, bevel buttons, swirl, CRT, neon only for chaos, gold/black only for boss/victory, motion rules, reduced motion, mobile rules). Consult design-md references `nintendo-2001`, `lamborghini`, `theverge` for the borrowed parts.
- [ ] **Step 2:** Test → FAIL; copy the components → green.
- [ ] **Step 3:** Polish with frontend-design / high-end-visual-design / design-taste-frontend (keep tests green; no generic look). Optional: a Curinga logo with brandkit.
- [ ] **Step 4:** Commit `feat(design): Balatro-inspired design system and base components`, PR.

## Task 15 (frontend): App shell, auth pages, hub and settings

**Files:** `frontend/src/main.tsx`, `frontend/src/app/{AppShell,RequireAuth,router}.tsx`, `frontend/src/app/session.ts`, `frontend/src/pages/{LoginPage,HubPage,SettingsPage}.tsx`, `frontend/src/games/blackjack/{config.ts,RoomConfigForm.tsx}`
**Test:** `frontend/src/pages/LoginPage.test.tsx`
**Depends on:** Task 14. (RoomPage/ReplayPage routes arrive in Tasks 17/18: until then keep those two routes out of `router.tsx`.)

- [ ] **Step 1:** Test → FAIL. **Step 2:** Copy → green. **Step 3:** Run it for real (`run` skill): `docker compose up -d db`, backend `uvicorn`, `npm run dev`, then sign up, play as guest, change language — on desktop and a 360 px viewport (playwright-cli). Commit `feat(frontend): auth, hub and settings pages`, PR.

## Task 16 (frontend): Realtime client and room store

**Files:** `frontend/src/net/{protocol,ws}.ts`, `frontend/src/stores/room.ts`, `frontend/src/test/fakeSocket.ts`
**Test:** `frontend/src/stores/room.test.ts`
**Depends on:** Task 13.

- [ ] **Step 1:** Test → FAIL. **Step 2:** Copy → green (join on open, ordered views, intents carry the last version, envelope errors, reconnect with backoff, stop on 4401). Commit `feat(frontend): WebSocket client with reconnection and room store`, PR.

## Task 17 (frontend): Room page and the 21 table

**Files:** `frontend/src/pages/RoomPage.tsx`, `frontend/src/games/blackjack/{BlackjackTable,ChaosBanner}.tsx`, `frontend/src/app/router.tsx` (+ `/r/:token`)
**Test:** `frontend/src/games/blackjack/BlackjackTable.test.tsx`
**Depends on:** Tasks 15 and 16.

- [ ] **Step 1:** Test → FAIL. **Step 2:** Copy → green (legal actions only, face-down hole card, neon chaos banner with parameters and owner, bet limits, discard only older cards, and the `role="timer"` countdown fed by the store's `deadlines` — seat → epoch ms computed from the server's seconds-left).
- [ ] **Step 3:** Play a real match against bots on desktop and phone sizes; polish layout and motion with the design skills; audit with web-design-guidelines. Commit `feat(blackjack-ui): room lobby, 21 table, chaos banner and podium`, PR.

## Task 18 (frontend): Replay page with in-browser seed verification

**Files:** `frontend/src/pages/ReplayPage.tsx`, `frontend/src/app/router.tsx` (+ `/replay/:id`)
**Test:** create `frontend/src/pages/ReplayPage.test.tsx`:
```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReplayPage } from './ReplayPage'

const frame = (round: number) => ({
  seq: round, actor: null, action: null,
  view: {
    game: 'blackjack', phase: 'betting', round, total_rounds: 10, target: 21, dealer_threshold: 17, min_bet: 10, max_bet: 500,
    dealer: { cards: [], hidden: 0, total: null }, seats: [], turn: null, events: { active: [], pending: [] },
    draft: { enabled: false, stake: null }, shoe_remaining: 312, last_round: null, you: null,
  },
})

function renderReplay(commit: string) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    match_id: 'match-1', seats: [], seed: '00'.repeat(16), commit, frames: [frame(1), frame(2)],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })))
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/replay/match-1']}>
        <Routes><Route path="/replay/:id" element={<ReplayPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ReplayPage', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('verifies the commitment and steps through frames', async () => {
    renderReplay('4b18f951572b27117c9b0b227b27e84abead9eed760bde02ad1dcbdbc0afa75a') // SHA-256(16 zero bytes || 'match-1')
    expect(await screen.findByRole('status')).toHaveTextContent('Baralho verificado')
    expect(screen.getByText('Rodada 1/10')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Próximo' }))
    expect(screen.getByText('Rodada 2/10')).toBeInTheDocument()
  })

  it('flags a commitment that does not match', async () => {
    renderReplay('0'.repeat(64))
    expect(await screen.findByRole('status')).toHaveTextContent('NÃO confere')
  })
})
```
**Depends on:** Task 17.

- [ ] **Step 1:** Test → FAIL. **Step 2:** Copy → green. Commit `feat(replay): replay viewer with in-browser commit verification`, PR.

## Task 19 (qa-tester): Adversarial backend tests

**Files:** `backend/tests/adversarial/{__init__,test_hidden_info,test_ws_abuse,test_rules_abuse}.py`
**Depends on:** Task 11.
**Starting point:** the reference has `tests/adversarial/test_hidden_information.py` and `test_abuse.py` (5 tests, green); port them first, then extend with everything below.

Write these as failing-first where they expose a bug; otherwise they lock in behavior:
- [ ] **Hidden info:** play matches with `FakeConnection`s (see `test_realtime.py`) and assert that no `match_view` sent to seat *i* before the dealer reveal contains the dealer hole card; no payload before `match_over` contains the seed hex, `shoe_pos`, `curse_index`, `secret`, or another seat's chaos hand; `GET /api/replays/{id}` before the end → `REPLAY_NOT_AVAILABLE`.
- [ ] **WS abuse (httpx-ws):** no cookie → 4401; foreign Origin → 4403; >4 KB message, non-JSON, unknown `type`, extra fields, negative `expected_version`, `seat: 99` → `VALIDATION_ERROR`; 100 messages in a burst → at least one `RATE_LIMITED`; `join_room` with 1 000 random tokens → always `ROOM_NOT_FOUND`.
- [ ] **Rules abuse:** intent for another match id, acting in another seat's turn, spectator intents, bet above the stack or `True`/strings as amounts, playing a card not in hand, discarding the newest card → correct codes, state unchanged (version not incremented).
- [ ] Commit `test(adversarial): hidden information, websocket abuse and rule abuse`, PR; report any failure to the owner with the PR link.

## Task 20 (qa-tester): End-to-end tests (desktop + phone)

**Files:** `frontend/playwright.config.ts` (projects: `desktop` 1280×800 and `phone` 360×740; `baseURL: https://localhost`, `ignoreHTTPSErrors: true`), `frontend/e2e/{fixtures.ts,room-match.spec.ts,reconnect.spec.ts,replay.spec.ts}`, `.github/workflows/e2e.yml` (compose up → `npx playwright install --with-deps chromium` → `npx playwright test` → upload report)
**Depends on:** Tasks 12, 17 and 18.
**Starting point:** the reference `playwright.config.ts`, `e2e/smoke.spec.ts` (guest → room → start with bots → bet; green on desktop + phone) and `.github/workflows/e2e.yml`. Locally the Playwright CDN download may time out: run with `PW_CHANNEL=chrome` to use the installed Google Chrome.

- [ ] **room-match:** two browser contexts (host + friend as guests) + 1 bot, draft mode, 10 rounds: both bet and act until the podium; rematch keeps each winner's chaos hand. **[RF-5]** on the `phone` project assert `document.documentElement.scrollWidth <= 360` at the betting, playing and discard steps.
- [ ] **reconnect:** friend closes the page mid-round and reopens it within the grace period → same seat, current view; the backend runs with `CURINGA_RECONNECT_GRACE_SECONDS=5` in CI and a second scenario waits past it → seat marked `bot playing`, match continues.
- [ ] **replay:** after the match, open the replay link → "Baralho verificado" and stepping works.
- [ ] Commit `test(e2e): full 21 match, reconnection and replay on desktop and phone`, PR.

---

## Merge order and parallelism

```
platform: 1 → 2 → 3 → 8 → 9 → 10 → 11 → 12
engine:   (after 1) 4 → 5 → 6 → 7 ─────┘ (9 needs 7)
frontend: 13 → 14 → 15 ─┐
          13 → 16 ──────┴→ 17 → 18
qa:       19 after 11 · 20 after 12, 17, 18 (start writing specs early against the reference stack)
reviewers: every PR, as soon as it opens
```
