# Curinga

**21 (blackjack), Texas Hold'em and chess with a layer of chaos cards** that bend the rules
mid-match. Chaos is strategy, not just luck: the cards are dealt to each player's hand and played
**on their own turn**, at the decision they affect; in chess, the ones that change the board for
both sides are **announced one turn ahead**. Friends play in private rooms opened by link; alone, you play a
Slay-the-Spire-style run in debt to the house, through fights of the three games and three bosses.

This repository is a portfolio project: the interesting parts are a server-authoritative design,
a deterministic and provably fair engine, event sourcing with boot recovery, and a juicy,
Balatro-inspired UI. It ships multiplayer 21, poker and chess with their chaos cards, a solo run
saved at every decision, bots, reconnection, rematches and a seed every player can verify when the match ends.

## Architecture

```
 browser (React)  ──HTTPS──▶  Caddy  ──/api/*──▶  FastAPI  ──▶  Postgres
   views + intents  ◀─wss /ws─  (TLS,      ──/ws────▶  (one process,     (users, rooms,
                                headers,               rooms in memory)    matches, the
                                static SPA)                                 action log)

 backend/app
   api/, ws/     thin: parse, authenticate, call a service, translate errors
   services/     business rules: auth, rooms, matches (timers, bots, reconnection),
                 verification, boot recovery, housekeeping
   engine/       pure rules, stdlib only: RNG, commit-reveal, chaos cards, 21, poker, chess, bots
   db/           SQLAlchemy models, repositories, Alembic migrations
```

- **Server-authoritative.** Clients only send intents (`{"kind": "hit"}` plus the version they
  saw). The server checks seat, turn and version, asks the engine whether the action is legal,
  writes it to the log, then swaps the state. Each connection receives only its own seat's
  `view()`; hidden cards, the shoe and secret event values never leave the server.
- **Pure engine.** `app/engine` is a set of reducers over frozen dataclasses with no I/O, clock or
  `random`; import-linter and an AST check enforce it. Chaos cards that change a table's rules are
  modifiers on named rule points (`blackjack.target`, `blackjack.dealer_stand_threshold`, ...); in
  chess, each card is one file that describes itself, and nothing else in the engine names it.
- **Event sourcing.** Every accepted action is stored before the in-memory state changes. On boot
  the server rebuilds open rooms and running matches by re-applying the log to the seed.
- **One error envelope** for REST and WebSocket: `{"error": {"CODE": {"message": "..."}}}`. The
  frontend translates by code (PT-BR and EN).

## Provably fair matches

1. When a match starts the server draws a 128-bit seed (`secrets.token_bytes(16)`) and publishes
   only `commit = SHA-256(seed ‖ match_id)`.
2. Every random draw comes from SHA-256 in counter mode, in independent sub-streams:
   `key = SHA-256("curinga-stream|" ‖ seed ‖ 0xFF ‖ purpose)` and `block_i = SHA-256(key ‖ i)`
   for `deck`, `events`, `secret`, `bots`, `draft`. Players see outputs (the cards), but without
   the seed they cannot predict the next ones. The `0xFF` byte never occurs in UTF-8, so no
   match id can make a public commit collide with a stream key.
3. When the match ends the seed is revealed. The end screen recomputes the commit in every
   player's browser (WebCrypto) and shows "verified" only if it matches what was published at the
   start. `uv run python -m app.scripts.verify <id>` goes further, for a match or a solo run: it re-simulates the seed
   and the action log from the database and checks the stored result.

## The game with no server

The same game is also built as a static site, for friends to play the solo run and matches against the AI for free on
GitHub Pages: `app/engine`, `app/services` and `app/local` (Python) run inside the page, in a Web Worker with
[Pyodide](https://pyodide.org), and every decision is saved in IndexedDB before the screen shows it. Tests play the same
seeds and actions through the server and through the browser's game and compare every message.

```bash
cd frontend
npm run build:local && npm run e2e:local        # dist-local, served as GitHub Pages serves it
gh workflow run pages.yml                       # publishes main, by hand, once everything passed on it
```

## Run it

Requirements: Docker with Compose, Node 22 and [uv](https://docs.astral.sh/uv/) for development.

```bash
cp .env.example .env              # set real passwords anywhere but your own machine
docker compose up -d --build      # db + api (migrated) + web (Caddy) on https://localhost
```

Caddy issues a local certificate for `localhost`; accept it in the browser (or trust Caddy's
local CA). Set `SITE_ADDRESS` to a real hostname for automatic HTTPS on a server.

Development servers:

```bash
docker compose up -d db                         # Postgres on 127.0.0.1:5433
cd backend && uv sync && uv run uvicorn app.main:app --reload   # API on :8000
cd frontend && npm ci && npm run dev            # Vite on :5173, proxies /api and /ws
```

## Test it

```bash
cd backend
uv run pytest                                   # unit, property (hypothesis) and integration
uv run mypy --strict app && uv run ruff check && uv run ruff format --check
uv run lint-imports && uv run alembic check

cd frontend
npm run lint && npm run typecheck && npm test && npm run build
```

Integration tests need the compose database (`docker compose up -d db`) and refuse any database
whose name does not end in `_test`.

## Security notes

- Passwords hashed with argon2id off the event loop; 256-bit session tokens stored as SHA-256;
  `httpOnly`, `Secure`, `SameSite=Lax` cookies; an Origin check on every unsafe request and on
  the WebSocket handshake; rate limits on login, sign-up, guests, rooms and WebSocket messages.
- Caddy sends a strict CSP (no inline scripts or styles), HSTS, `nosniff`, COOP and a referrer
  policy; it caps API bodies at 64 KB and keeps room tokens and cookies out of its access log.
- The API runs as an unprivileged user in a read-only container with no capabilities, reachable
  only through Caddy, and talks to Postgres as a role that is not a superuser.

The full design lives in `docs/superpowers/specs/2026-09-29-curinga-design.md`.

## Credits

Normal chess is played by [Stockfish](https://github.com/official-stockfish/Stockfish) (GPL-3.0), a program of its own that
this repository does not include: the server installs it, and the site's build downloads
[Stockfish.js](https://github.com/nmrugg/stockfish.js) and publishes it unchanged, with its licence, next to the game.

Card and chip sounds: [Casino Audio](https://kenney.nl/assets/casino-audio) by Kenney (CC0), in
`frontend/public/sfx` with its license.
