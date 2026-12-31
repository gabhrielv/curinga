# Curinga

Web app with **21 (blackjack), Texas Hold'em poker and chess**, each with a layer of **chaos cards** (cards in each player's hand: in chess, personal ones act at once on their player's turn, and board ones, which the table may also draw, are announced one turn ahead, the wall aside; in poker and 21, cards played on their own turn at the decision they affect, that act at once and only for whoever plays them, except a few collective ones: the inverted hand, the drunk dealer, the cursed card, the moving limit). Multiplayer = private rooms by link; single player = Slay-the-Spire-style run. Portfolio project.

- Spec (source of truth): `docs/superpowers/specs/2026-09-29-curinga-design.md`
- Plans: `docs/superpowers/plans/`
- Design system: `DESIGN.md`

## Hard rules

1. **No AI trace in git, ever.** No `Co-Authored-By`, no `Claude-Session`, no "Generated with Claude Code" in commits, PR titles/bodies or review comments. Commit author is the repo's git user.
2. **Business rules live in `backend/app/services`.** `app/api` (REST) and `app/ws` (WebSocket) stay thin: parse, authenticate, call a service, translate errors.
3. **Error envelope** (REST and WS), code as the key:
   ```json
   { "error": { "ILLEGAL_ACTION": { "message": "..." } } }
   ```
   Codes live in `backend/app/core/messages.py`; the frontend translates by code.
4. **Engine purity:** `backend/app/engine` imports only the stdlib and itself. No I/O, clocks, or `random`; randomness comes from the engine's SHA-256 counter-mode `Rng` sub-streams stored in the state. Enforced by import-linter.
5. **Server-authoritative:** the client only sends intents; hidden information leaves the server only via the engine's `view()`; seeds are revealed only after a match ends (commit-reveal).
6. **TDD** for every change. Small PRs, one per task, Conventional Commits (`feat(blackjack): ...`).
7. File ownership per teammate is defined in `.claude/agents/*.md` — do not edit files you do not own.
8. **No subagents.** One session does all the work inline: implementation, code review, security review and merge. Do not spawn agents (the Agent tool, teammates, `/orchestrate`, reviewer agents): they cost too many tokens. Where a plan or a skill asks for a fresh reviewer or an agent per task, do that pass yourself and say it was a self-review. `.claude/agents/*.md` stay as each role's checklist and file map. Only the owner asking for an agent in that very message lifts this.

## Layout

```
backend/   Python 3.12 · uv · FastAPI · SQLAlchemy 2 (async) · Alembic · Postgres 16
  app/engine/    pure rules: core/ (rng, commit, context, types), events/, blackjack/, poker/, bots/
  app/services/  business rules (auth, rooms, matches, verification, recovery)
  app/api/ app/ws/ app/db/ app/core/
frontend/  Vite · React · TypeScript · Tailwind v4 · Motion · Zustand · TanStack Query · react-i18next
  e2e/     Playwright
```

## Commands

```bash
cp .env.example .env                         # once: compose needs POSTGRES_PASSWORD and APP_DB_PASSWORD
docker compose up -d db                      # Postgres for dev/tests on localhost:5433 (5432 is usually a local Postgres)
cd backend && uv sync
uv run pytest                                # unit + property + integration
uv run pytest -m "rooms or slow" -n auto     # every poker room setting played to the end, bot strength (slow)
uv run pytest -m numbers -n auto             # each deal, price and Ascensão of the solo run weighed (an hour of processor, not in CI): when one of its numbers changes
uv run python scripts/run_odds.py --look gravedigger  # while setting a line of app/engine/run/difficulty.py: a quick look at that fight (chess: 6 minutes), saved nowhere
uv run python scripts/run_odds.py --only gravedigger  # after editing an act's or a boss's line (app/engine/run/difficulty.py): that fight alone, played again (chess: slow, needs Stockfish)
uv run python scripts/calibrate_chess.py beginner   # after editing a chess level's line (app/engine/bots/chess_levels.py): how strong it plays now
uv run mypy --strict app && uv run ruff check && uv run ruff format --check
uv run lint-imports && uv run alembic check
uv run uvicorn app.main:app --reload         # API on :8000
uv run python -m app.scripts.verify <id>  # re-simulate a finished match or solo run and check its seed
uv run python -m app.scripts.stage_run <username> <scene>  # begins an account's solo run at a moment (shop, boss, debt...), to see or test a screen

cd frontend && npm ci
npm run dev                                  # Vite on :5173 (proxies /api and /ws to :8000)
npm run lint && npm run typecheck && npm test && npm run build
node scripts/npm-audit.mjs                   # CI's audit: high and critical fail, but for a dated allowlist
npm run gen:api                              # regenerate TS types from the backend OpenAPI
npx playwright test                          # E2E against https://localhost (E2E_BASE_URL=http://localhost:5173 for the dev servers)
E2E_STAGE="<command>" npx playwright test e2e/run.spec.ts  # the solo run against servers of one's own: how to run stage_run there
npm run build:local && npm run e2e:local     # the game with no server (GitHub Pages): built, and played on Chrome and WebKit (npx playwright install webkit)
PW_GPU=1 npx playwright test e2e/chess.spec.ts  # the chess table in 3D on this machine's GPU (Linux + Vulkan; without it, the flat board)

docker compose up --build                    # full stack on https://localhost
```

CI on a pull request runs only the side it changes (backend or frontend; the Python that the browser's game carries runs
both). The E2E, `-m "rooms or slow"` and the rest run on `main` after the merge: run them here before pushing what touches
them, or on the branch with `gh workflow run e2e.yml --ref <branch>` (and `backend.yml`), and look at `main`'s runs after
merging. The site on GitHub Pages follows `main`: `pages.yml` publishes each commit on which all three workflows passed.
