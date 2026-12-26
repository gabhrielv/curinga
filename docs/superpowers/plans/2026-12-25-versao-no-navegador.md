# O Curinga só no navegador: plano

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task, inline (no subagents: owner's rule). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the whole single-player game on GitHub Pages, at no cost, saved in the player's browser, from the code the server runs.

**Architecture:** the services stop calling SQLAlchemy and ask a `Unit` (storage port) instead: Postgres on the server, a document in memory written to IndexedDB in the browser. A web worker runs Pyodide with `app/engine`, `app/services` and a thin `app/local`, and the page talks to it through the two interfaces `net/` already has (`fetch` and `SocketFactory`).

**Tech Stack:** Python 3.12 on the server and Pyodide 314 (Python 3.14) in the browser; React, Vite; IndexedDB; Stockfish 19 (WASM, lite, single-threaded); GitHub Actions and Pages.

**Spec:** `docs/superpowers/specs/2026-12-25-versao-no-navegador-design.md`

## Global Constraints

- One PR per task, Conventional Commits, no AI trace in git (CLAUDE.md, rule 1). TDD.
- The server's behaviour, messages and database do not change in any task. No migration.
- `app/local` imports the stdlib, `app.engine`, `app.services`, `app.core.app_error` and `app.core.messages`. Loading it must not import `fastapi`, `starlette`, `sqlalchemy`, `pydantic`, `pydantic_settings` or `asyncpg`.
- One player a browser: no account, no name, no save file. At the table they are "Você" ("You" in English).
- What the page was shown is already saved: a commit reaches IndexedDB before any message goes out.
- Site: `https://gabhrielv.github.io/curinga/`, so base `/curinga/`. Pyodide and Stockfish come from the site itself. No custom headers: nothing may need `SharedArrayBuffer`.
- A chess move above 4 s on the owner's phone is too slow (spec §2).
- Interface texts in pt-BR and en, no em dashes. Performance work beyond the 4 s stays for F6.

## Decisions of 2026-12-25 (the owner)

- Built now; on the air only once the run's numbers and the shop's lower price are on `main`.
- Published only by hand (`workflow_dispatch`), never by a merge.
- iPhone and iPad: a warning in Settings that a week without playing may erase the save. No save file, no home screen app.
- Nobody plays this on a computer: no notice, no layout and no check of its own there. Everything is made for and checked on the phone.
- The owner measures the phone when they can: Task 4 does not close without it. A move above 4 s adds a step there: the levels think less on a phone.

## Review Focus

1. The tab is closed in the middle of a write: the save opens at the step before or after it, never half of each. (Task 4)
2. The save is of a newer version than the page (an old tab, or a cached page): it is left as it is, and the page asks to be reloaded. (Task 5)
3. IndexedDB refuses to open or to write (private window, full disk): the game plays on and says it is not saving. (Tasks 4 and 5)
4. The worker dies or Python fails to load (bad network): the page says so and offers to try again, instead of waiting forever. (Task 4)
5. The page is opened by a deep link (`/curinga/run`, `/curinga/r/<token>`) or reloaded there. (Task 7)

---

### Task 1: The storage port

**Files:**
- Create: `backend/app/core/app_error.py` (`AppError` and `error_body`, moved; `core/errors.py` re-exports them)
- Create: `backend/app/services/store.py` (the protocols and rows)
- Create: `backend/app/db/store.py` (`SqlStore`, over `Database` and the repositories)
- Modify: `backend/app/services/{matches,rooms,runs,runtime,host,analysis,recovery,verification,run_verification}.py`, `backend/app/main.py`
- Test: `backend/tests/integration/test_store_contract.py`

**Interfaces:**
- Produces:
```python
class Player(Protocol):      # what the services need of an account
    id: uuid.UUID
    username: str

class Store(Protocol):
    def unit(self) -> AbstractAsyncContextManager[Unit]: ...   # nothing is kept without commit()

class Unit(Protocol):
    async def commit(self) -> None: ...
    async def add_room(self, *, id, token_hash, host_id, game, config) -> None: ...
    async def open_rooms(self) -> Sequence[RoomRow]: ...
    async def close_room(self, room_id) -> None: ...
    async def update_room_config(self, room_id, config) -> None: ...
    async def room_hands(self, room_id) -> dict[str, list[str]]: ...
    async def save_room_hands(self, room_id, hands) -> None: ...
    async def username_of(self, user_id) -> str | None: ...
    async def add_match(self, *, id, room_id, run_id, game, config, seed_commit, seed, rules_version, seats) -> None: ...
    async def get_match(self, match_id) -> MatchRecord | None: ...
    async def in_progress_match(self, room_id) -> MatchRecord | None: ...
    async def add_action(self, match_id, seq, actor, action) -> None: ...
    async def actions(self, match_id) -> Sequence[Mapping[str, Any]]: ...   # in order, the actions alone
    async def finish_match(self, match_id, status, result) -> None: ...
    async def save_analysis(self, match_id, analysis) -> None: ...
    async def add_run(self, *, id, user_id, creditor, ascension, infinite, seed, commit, run_version, state) -> bool: ...
    async def active_run(self, user_id) -> RunRecord | None: ...
    async def add_step(self, run_id, seq, action, match_id, *, status, state, result, run_version) -> bool: ...
    async def fight_in_play(self, run_id) -> MatchRecord | None: ...
    async def is_settled(self, match_id) -> bool: ...
    async def progress(self, user_id) -> ProgressRecord: ...
    async def save_progress(self, user_id, progress: ProgressRecord) -> None: ...
```
  `RoomRow`, `MatchRecord`, `RunRecord`, `ProgressRecord` are frozen dataclasses with the columns the services read today. `MatchHost.over(unit, match, outcome)` takes the `Unit`.
- Consumes: the repositories, unchanged.

- [ ] **Step 1:** Write the contract tests, parametrized over a `store` fixture (only `SqlStore` for now): `test_nothing_is_kept_without_a_commit`, `test_a_match_and_its_actions_come_back_in_order`, `test_a_second_active_run_is_refused` (`add_run` gives `False`), `test_a_step_out_of_turn_is_refused` (`add_step(seq=3)` on version 1 gives `False` and changes nothing), `test_a_finished_run_takes_no_step`, `test_a_fight_settles_once`, `test_progress_begins_empty_and_is_kept`, `test_the_last_match_in_play_is_the_one_found`, `test_hands_are_replaced_by_holder`.
- [ ] **Step 2:** `uv run pytest tests/integration/test_store_contract.py`: FAIL, no module `app.services.store`.
- [ ] **Step 3:** Implement `SqlStore`. `progress` keeps today's row lock (`with_for_update`).
- [ ] **Step 4:** Move the services to the port, one file at a time, running that file's tests after each. The services import `sqlalchemy` and `app.db` nowhere, checked by a new import-linter contract with `app.services.auth`, `app.services.maintenance` and the two verification CLIs' loaders as the only exceptions.
- [ ] **Step 5:** `uv run pytest -m "not slow and not rooms"`, `-m "rooms or slow"`, `mypy --strict app`, `ruff`, `lint-imports`, `alembic check`: all pass, with no test of behaviour changed.
- [ ] **Step 6:** Commit: `refactor(services): what is stored goes through a port`.

### Task 2: The services without pydantic

**Files:**
- Modify: `backend/app/services/{games,runtime,rooms,matches,runs,host,bots,stockfish}.py` (types of `Settings` and room configs under `TYPE_CHECKING`; `CLOCKS` moves to `games.py`)
- Create: `backend/app/local/__init__.py`, `backend/app/local/config.py`
- Test: `backend/tests/unit/local/test_local_config.py`, `backend/tests/unit/local/test_imports.py`

**Interfaces:**
- Produces: `parse_config(data: Mapping[str, Any]) -> LocalConfig` (raises `AppError("VALIDATION_ERROR", 422)`), with the attributes of the pydantic configs and `model_dump(mode="json")`; `LocalSettings`, a frozen dataclass with the names and defaults the services read: `bet_seconds, turn_seconds, bot_delay_seconds, reconnect_grace_seconds, room_idle_seconds, max_room_members, max_tabs_per_member, send_timeout_seconds, pauses_per_player, pause_auto_resume_seconds, chess_review_budget, stockfish_movetime_ms`.

- [ ] **Step 1:** Tests: for every option of the three games (the lists of `test_every_room_setting.py`), `parse_config(d).model_dump(mode="json") == parse_room_config(d).model_dump(mode="json")`; each invalid case of `test_room_config.py` is refused by both; `LocalSettings()` equals `Settings()` in every shared field; and, in a fresh interpreter, `import app.local.config, app.services.runs, app.services.rooms, app.services.matches, app.services.bots` leaves none of the forbidden modules (Global Constraints) in `sys.modules`.
- [ ] **Step 2:** Run: FAIL, no module `app.local`.
- [ ] **Step 3:** Implement. `BotRunner` imports `ProcessPoolExecutor` only when it has workers, since Pyodide has no processes.
- [ ] **Step 4:** Run the four checks of Task 1, step 5: pass.
- [ ] **Step 5:** Commit: `refactor(services): they load without pydantic nor the web framework`.

### Task 3: `app/local`, the server in one object

**Files:**
- Create: `backend/app/local/store.py` (`MemoryStore`), `backend/app/local/game.py` (`LocalGame`)
- Modify: `backend/tests/integration/test_store_contract.py` (the fixture gains `MemoryStore`), `backend/pyproject.toml` (import-linter contract for `app.local`)
- Test: `backend/tests/integration/test_local_equals_server.py`, `backend/tests/unit/local/test_local_game.py`

**Interfaces:**
- Produces:
```python
class MemoryStore:            # a Store
    def __init__(self, saved: str | None, save: Callable[[str], Awaitable[None]]) -> None: ...
    # commit() awaits save(document) before it returns; an error there leaves memory as committed

class LocalGame:
    def __init__(self, saved: str | None, save, send: Callable[[int, str], None],
                 stockfish: StockfishLike | None = None) -> None: ...
    async def start(self) -> None: ...                       # recovery, as the server's boot
    async def request(self, method: str, path: str, body: str | None) -> tuple[int, str]: ...
    async def open(self, conn: int) -> None: ...
    async def receive(self, conn: int, text: str) -> None: ...
    async def close(self, conn: int) -> None: ...
```
  The document: `{"save_version": 1, "run_version": …, "rules_version": …, "player": {…}, "rooms": …, "matches": …, "runs": …, "progress": …}`. Finished rooms, matches and runs but the last of each leave it at a commit, so it does not grow for ever.
- Consumes: `Store` (Task 1), `parse_config`, `LocalSettings` (Task 2).

- [ ] **Step 1:** Add `MemoryStore` to the contract's fixture; add `test_the_document_opens_again_as_it_was` and `test_a_save_that_fails_does_not_stop_the_game`. Run: FAIL.
- [ ] **Step 2:** Implement `MemoryStore`: a unit works on a copy and `commit()` swaps it in. Run: PASS for both stores.
- [ ] **Step 3:** Write `test_local_equals_server.py`: with `secrets.token_bytes`, `uuid.uuid4` and the clocks fixed, the same script (guest, begin a run, three fights by bots at 21, poker and chess, a shop, a rest, abandon; then a room of each game against bots, played to the end) goes through the FastAPI app's test client and through `LocalGame`; the two lists of responses and messages are equal but for `username` and `is_guest`. Run: FAIL, no `LocalGame`.
- [ ] **Step 4:** Implement `LocalGame`: routes `GET/PATCH /api/me`, `POST /api/rooms`, `GET /api/rooms/{token}`, `GET /api/events`, `GET /api/runs/current`, `POST /api/runs`, `POST /api/runs/current/abandon`, `GET /api/runs/progress`; the messages of `app/ws/protocol.py`; the same envelope for errors. Any other path is a 404 `NOT_FOUND`. `me` has `is_guest: false`.
- [ ] **Step 5:** Tests of its own: a malformed message, an unknown one and an unexpected error give the envelope and the game goes on; two connections of the same player both see the match; a saved room match of older rules ends as `aborted` and the room comes back.
- [ ] **Step 6:** The four checks; commit: `feat(local): the whole game in one object, with no server`.

### Task 4: The worker and the save

**Files:**
- Create: `frontend/src/local/{worker.ts,host.ts,save.ts,transport.ts}`, `frontend/scripts/pack-python.mjs`
- Modify: `frontend/src/net/api.ts`, `frontend/src/net/ws.ts`, `frontend/vite.config.ts`, `frontend/package.json` (`pyodide`, pinned; script `build:local`)
- Test: `frontend/src/local/{save,transport}.test.ts`, `frontend/scripts/pack-python.test.mjs`, `frontend/e2e/local/save.spec.ts`

**Interfaces:**
- Produces: `localFetch(request: Request): Promise<Response>`; `localSocket(url: string): SocketLike`; `localStatus`, a zustand store `{ phase: 'loading' | 'ready' | 'failed' | 'elsewhere' | 'outdated', saving: boolean, retry(): void }`; `openSave(): Promise<{ read(): Promise<string | null>, write(doc: string): Promise<void> }>`.
- Consumes: `LocalGame` (Task 3).

- [ ] **Step 1:** `pack-python.mjs` writes `public/local/app.tar.gz` with `app/{engine,services,local}` and the two `app/core` files, and fails if a packed file imports a forbidden module. Test it on a temporary folder with a good and a bad file.
- [ ] **Step 2:** Tests of `save` with a fake IndexedDB: a write is one transaction and replaces the last; `read` after a failed write gives the one before; an IndexedDB that will not open gives `saving: false` and the game plays on.
- [ ] **Step 3:** Tests of `transport` with a fake worker: a request gets its own answer when two are in flight; the socket opens, sends and closes as `RoomSocket` expects; a dead worker answers with a `NETWORK` error and `phase: 'failed'`; `retry()` starts a new one.
- [ ] **Step 4:** Implement. `import.meta.env.VITE_LOCAL` picks the transport, and the server's build contains nothing of `src/local`: a test looks for `pyodide` in `dist/`.
- [ ] **Step 5:** E2E over the built files: begin a run, play to the middle of a 21 fight, reload: the same cards and debt are there. Kill the page during a move (`page.close()`), open: the move is there or is not, and the fight goes on.
- [ ] **Step 6:** The times measured on the owner's phone are written in the spec (§2), and no move is above 4 s.
- [ ] **Step 7:** Lint, typecheck, tests, both builds; commit: `feat(local): the game runs in a worker and is saved in the browser`.

### Task 5: The screens

**Files:**
- Modify: `frontend/src/app/{router,RequireAuth,ChunkBoundary}.tsx`, `frontend/src/pages/{HubPage,SettingsPage,RoomPage,RunPage}.tsx`, `frontend/src/run/AccountOffer.tsx`, the proofs of the seed (rooms and run), `frontend/src/i18n/{pt-BR,en}.json`
- Create: `frontend/src/local/LocalGate.tsx`
- Test: `frontend/src/local/LocalGate.test.tsx`, the pages' tests with `VITE_LOCAL` on, `frontend/e2e/local/screens.spec.ts`

**Interfaces:**
- Consumes: `localStatus` (Task 4). Produces: `LocalGate`, around the routes; `LOCAL: boolean` in `src/local/flag.ts`.

- [ ] **Step 1:** Tests, with `LOCAL` on: the hub greets with no name, and shows before Python is ready; no login, account offer, invite or seed proof anywhere; creating a match starts it against the AI at once; Settings has language, motion, volume and "O jogo fica salvo neste navegador. Limpar os dados do site apaga tudo.", and on an iPhone or iPad also "O iPhone pode apagar o jogo salvo depois de uma semana sem jogar.".
- [ ] **Step 2:** Tests of `LocalGate`: `elsewhere` says "O jogo está aberto em outra aba" with a button *Jogar nesta aba*; `outdated` says "Há uma versão nova do jogo" with *Recarregar*; `failed` offers *Tentar de novo*; `saving: false` shows a line that the game is not being saved.
- [ ] **Step 3:** Tests of `ChunkBoundary` with `LOCAL` on: the first failure reloads the page once (marked in `sessionStorage`, cleared when a table loads); a second one shows the way out with a button.
- [ ] **Step 4:** Implement. One tab at a time by `navigator.locks` (`curinga`, with `steal` for *Jogar nesta aba*); `navigator.storage.persist()` when the first run or match begins; a `save_version`, `run_version` or `rules_version` above the page's is `outdated`, and nothing is written.
- [ ] **Step 5:** E2E on the phone's size: the first visit to a finished fight of each game; the second tab; a missing file. Photos of each new screen at 390x844 and 390x633, looked at.
- [ ] **Step 6:** Gates; commit: `feat(local): the screens of the game with no server`.

### Task 6: Stockfish in the browser

**Files:**
- Create: `frontend/src/local/stockfish.ts`, `frontend/scripts/fetch-stockfish.mjs`, `frontend/public/local/STOCKFISH.md` (licence and source)
- Modify: `backend/app/local/game.py` (the `StockfishLike` seam), `README.md`
- Test: `frontend/src/local/stockfish.test.ts`, `backend/tests/unit/local/test_local_stockfish.py`

**Interfaces:**
- Produces: `StockfishLike` with `best_move(fen: str, elo: int) -> str | None` and `lines(fen: str) -> list[Line]`, as `StockfishClient` has.

- [ ] **Step 1:** Tests: the same UCI options and limits as the server's client (`UCI_LimitStrength`, `UCI_Elo`, the same time a move); no answer in 5 s, or a file that does not load, gives `None` and our own search plays.
- [ ] **Step 2:** Implement, with the lite single-threaded build, loaded on the first chess match only. The script takes the pinned version from npm and checks its SHA-256.
- [ ] **Step 3:** Play ten games of `casual` against `beginner` in Chrome: the result is within the server's margin (`calibrate_chess.py`).
- [ ] **Step 4:** Gates; commit: `feat(local): Stockfish plays the normal chess in the browser too`.

### Task 7: On the air

**Files:**
- Create: `.github/workflows/pages.yml`
- Modify: `frontend/vite.config.ts` (`base` from `VITE_BASE`), `frontend/src/app/router.tsx` (`basename`), `frontend/src/games/chess/cards/deck.ts`, `frontend/src/run/art.ts`, `frontend/src/audio/sfx.ts`, `frontend/index.html` (the policy, in the local build), `README.md`
- Test: `frontend/src/app/base.test.ts`, `frontend/e2e/local/site.spec.ts`

- [ ] **Step 1:** Tests: with base `/curinga/`, a figure, an art and a sound have it in front; no string in `src/` starts a file's address with `/` outside the helper `asset(path: string): string`.
- [ ] **Step 2:** E2E over `dist` served under `/curinga/` by a plain file server with a `404.html`: a deep link to `/curinga/run`, a reload in a room, no 404 but the deep link's own, no console error, and nothing asked of another site.
- [ ] **Step 3:** Implement. The workflow runs by hand only (`workflow_dispatch`), on `main`, and refuses a commit whose `frontend`, `backend` or `e2e` is not green; builds with `VITE_LOCAL=1 VITE_BASE=/curinga/`; copies `index.html` to `404.html`; runs the local E2E; publishes. Its actions are pinned by hash, with `pages: write` and `id-token: write` in the publishing job alone.
- [ ] **Step 4:** The owner turns Pages on for the repository (Settings, Pages, Source: GitHub Actions).
- [ ] **Step 5:** The owner said go on 2026-12-26, without waiting for the numbers and the shop: it is published, and again as each update reaches a green `main`. After the first publication: open the site on the owner's phone, play a fight of each game, close and come back; then publish again with a run open, and go on with it.
- [ ] **Step 6:** Commit: `feat(local): the game on GitHub Pages`.
