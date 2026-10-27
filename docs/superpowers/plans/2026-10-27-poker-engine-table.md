# Poker, Part 2: The Engine Table (Tasks 1–8)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Use the skills that make sense for your role (your `.claude/agents/<role>.md` lists them): TDD, verification before completion, systematic debugging; for motion, `game-feel` and the `gsap-*` skills; for the finish review, `impeccable`.

**Goal:** The poker room plays on the approved engine table, "O poço de luz", taken from the `poker-motor` mockup:
- one WebGL canvas, with a lamp over real felt, cards and clay chips;
- every action and chaos card staged as matter and light;
- my wins on the new ladder;
- desktop and phone, with or without a GPU.

The oval table leaves.

**Architecture:** The mockup's code is ported to TypeScript under `frontend/src/games/poker/{render,scene,hud}`, split the way the chess table is (#89–#92):
- a **renderer** that only draws a `Frame`;
- a **scene** that owns the world, its timelines and its sound;
- a **`TableController`** that turns each server view into staging. The scene never decides a rule.

React draws only the DOM layer over the canvas: the cartouche, the balance, the action plates, the choice panel, the key targets and the live region.

One small engine task comes first. It adds the two view fields the staging needs, plus a real server view for every path the table stages. Every scene test runs on those views.

**Tech Stack:** WebGL 2 (our own engine, no 3D library), GSAP 3, React 19, TypeScript, Vitest, Playwright 1.63 · Python 3.12, pytest, mypy strict for Task 1.

**Spec:** `docs/superpowers/specs/2026-10-02-f2-poker-design.md`, revision of 20/10/2026:
- decisions 9 to 13, 19 and 20;
- §7 (all of it);
- §9, the "Mesa do motor" and "E2E" lines;
- §10, deliveries 4 to 7;
- §11, criterion 8.

Also `DESIGN.md` §6 ("Matter and light") and §10.

The approved look and behaviour is the local mockup `.superpowers/brainstorm/poker-motor/`, published as https://claude.ai/artifact/7fnGCTfNvyK915aqk3A8Uf. The folder is ignored by git and exists only in the main checkout, so read it there; worktrees do not have it.

Mapping:

| Spec delivery | Tasks |
|---|---|
| 4 | Task 2 |
| 5 | Tasks 3, 4 and 5 |
| 6 | Tasks 6 and 7 |
| 7 | Task 8 |

Task 1 is the engine preparation that Part 1's final review asked for.

## Global Constraints

- **No AI trace in git, ever.** No `Co-Authored-By`, no `Claude-Session`, no "Generated with Claude Code" in commits, PR titles or bodies, or review comments. The commit author is the repo's git user. Never `git commit -a`: the local `.claude/settings.json` is modified on purpose and stays out of every commit.
- **One branch and one PR per task, in this order.**
  - Owners commit only their own files, in the order the task lists them.
  - TDD and Conventional Commits.
  - A code review and a security review are left as PR comments. Once CI is green, merge with `gh pr merge --squash` **without** `--delete-branch`.
  - Update a branch by merging `origin/main` into it; never force-push.
  - Every bug found on the way gets a test that fails without its fix. Prove it by running the test against the code with the fix removed.
- **The gate of every task is CI's**, run before every push.
  - Backend, from `backend/`: `uv run pytest -q`, `uv run pytest -m "rooms or slow" -n auto`, `uv run mypy --strict app`, `uv run ruff check`, `uv run ruff format --check`, `uv run lint-imports`, `uv run alembic check`, `uv run pip-audit --strict`.
  - Frontend, from `frontend/`: `npm run lint && npm run typecheck && npm test && npm run build && npm audit --audit-level=high`.
  - E2E, from Task 6 on: `npx playwright test` against the dev servers, once in software and once with `PW_GPU=1` (this machine's GPU).
  - Read the full diff as a reviewer before pushing.
- **Screenshots for every UI task (2 to 7).**
  - Take the dev fixture player (decision 9) at 1440 × 900, 1280 × 720 and 390 × 844 (`isMobile`).
  - Attach each one next to the mockup's same scene, plus a frame of each effect the task adds, taken at its moment.
  - Fix what they show before review.
- **File ownership** (`.claude/agents/*.md`):
  - `engine-coder` writes `backend/app/engine/**`, `backend/tests/unit/engine/**`, `backend/tests/property/**` and, for this plan, `backend/scripts/**`. The generated `frontend/src/games/poker/fixtures/views.json` belongs with its script.
  - `frontend` writes `frontend/**` except `frontend/e2e/**`. That includes `playwright.config.ts` and `frontend/scripts/**`.
  - `qa-tester` writes `frontend/e2e/**` and `backend/tests/adversarial/**`.
- **Server-authoritative:**
  - The scene evaluates no hand and decides no rule.
    - Hand names come from `shown[].rank`, made cards from `shown[].best`, and the wild's value from `shown[].wild_as` (Task 1).
    - What I may do comes from `you.legal`, `you.needs`, `you.raise`, `you.to_call` and `you.wild_choices`.
  - The engine table never shows `you.hand_rank` (spec §7.11). Hidden cards stay face down unless the view gives their faces.
- **Port, don't redesign** (decision 1). Every look and timing comes from the mockup. Where the mockup and the spec disagree, the spec wins.
- **Numbers from the spec (§7):**
  - camera 3/4 orthographic, at 45° on the desktop and 62° on the phone;
  - the desktop oval: `a = 5.5`, `b = 3.1`, exponent 2;
  - the phone table: a superellipse with `a = 3.0` and exponent 5, its `b` worked out from the screen (at least 5.6), the leather on the screen's sides;
  - chips of 1, 5, 25, 100 and 500 (yellow clay);
  - chip piles on a hexagonal grid, at most 7 columns (9 in the pot), and past that the columns grow taller;
  - the chaos fan has 3 places; the 4th card on stacks on the 3rd;
  - the lamp's lean takes 0.5 s;
  - the showdown push-in is 5% on the desktop and 1.5% on the phone;
  - shadow map 2048 (1024 in light mode).
- **Reference sizes:** desktop 1280 × 720, 1440 × 900 and 1920 × 1080; phone 390 × 844 and 412 × 915. The E2E also checks 360 × 740 for side scroll.
- **Light (decision 10):** no screen flash, ever. Bloom is only a short edge glint, and nothing whites out the screen.
- **Reduced motion** (`prefers-reduced-motion` or the app setting):
  - no shake, zoom, chip fountain or gold leaf;
  - numbers and names land at once;
  - every staging still ends with the table equal to the view.

## Implementation decisions

1. **The port.** Each mockup module goes to one place. Production code is TypeScript (strict) with no globals: the mockup's `W`, `G`, `UI` and `V` become fields of `PokerScene` and `TableController`.

   | Mockup | Production (`frontend/src/games/poker/`) | Task |
   |---|---|---|
   | `gl.js` (math, GL helpers) | `render/math.ts`, `render/gl.ts` | 2 |
   | `mesh.js` | `render/mesh.ts` | 2 |
   | `art.js` | `render/art.ts` | 2 |
   | `render.js` | `render/shaders.ts`, `render/frame.ts`, `render/Renderer.ts` | 2 |
   | `scene.js`: `W`, `layoutWorld`, `fitCamera`, piles, `buildFrame` | `scene/world.ts`, `scene/layout.ts`, `scene/piles.ts`, `scene/frame.ts`, `scene/fit.ts`, `scene/PokerScene.ts` | 3 |
   | `scene.js`: particles, leaves, stamps, shake, lamp | `scene/effects.ts` | 4 |
   | `stage.js`: the hand and the chaos | `scene/stage.ts`, `scene/chaos.ts` | 4 |
   | `stage.js`: `ladder`, `victory`, `defeat` | `scene/ladder.ts`, `scene/ceremony.ts` | 5 |
   | `audio.js` | `audio.ts` | 4 |
   | `game.js`: HUD, bar, choice, card sheet | `PokerTable.tsx`, `hud/*` | 6 |
   | `game.js`: `onDown`, `onMove`, `onUp` | `scene/gestures.ts` | 7 |
   | `poker.js`, the rules and bots of `game.js`, `scenes.js` | not ported: the server plays the match, and scenes come from fixtures | — |

   What the port leaves behind:
   - the announced-chaos leftovers (`announce`, `clearAnnounced`, the "Próxima mão" line);
   - every local rule and hand evaluation;
   - the client's 20 s choice timer (the server's deadline counts);
   - `Math.random`: scene jitter uses `mulberry32` seeded by hand number and seat, so a re-render places the same chips the same way;
   - the 500 mother-of-pearl plaque (decision 19);
   - the scene bar, "Nova partida" and the debug toggles.
2. **The renderer–scene boundary is `Frame`** (`render/frame.ts`): everything one frame draws.
   - card draws `{ code, pose, bend, alpha, mint, light, faceUp }`;
   - chip draws `{ den, pose }`;
   - object draws `{ kind, pose }` (table, box, burn pile, discs, hourglass and sand, plates, medallions, glass, ice, ashtray, cigarette, loupe);
   - particles, stamps;
   - `lamp { x, z, i, col, fromBelow }`;
   - `fx { trauma, punch, zoom, dim, spot, sat, expo, bloom }`.

   The renderer knows no game and the scene has no GL. Tests drive the scene through `scene/harness.ts`, a stand-in renderer that has only the camera math.
3. **GPU and light mode.** `frontend/src/games/gpu.ts` is shared with chess:
   - `openWebGl2(canvas, attrs)` first asks with `failIfMajorPerformanceCaveat: true`, then without.
   - `software` is true on that fallback, or when `WEBGL_debug_renderer_info` names SwiftShader, llvmpipe, softpipe, Software or Basic Render. Headless Chromium's SwiftShader passes the caveat check.
   - Poker in software runs in **light mode**:
     - no MSAA, bloom, haze, smoke or dust;
     - particles capped at a quarter;
     - shadow map 1024;
     - frames drawn only while something moves, at most 30 per second;
     - always at the screen's own density.
   - The poker table also goes light for the rest of the match after 180 frames in a row slower than 1/22 s (the mockup's rule).
   - Chess in software takes its flat board, as it already meant to.
4. **Losing the WebGL context** (Review Focus 1).
   - On `webglcontextlost` the renderer calls `preventDefault` and stops drawing.
   - On `webglcontextrestored` it rebuilds programs, meshes, textures (from the art canvases it keeps) and framebuffers at the current size, then draws the world as it stands. A loss never touches the world.
5. **No WebGL 2 at all** (Review Focus 4): a veil over the table says "Este navegador não consegue desenhar a mesa (WebGL 2 desligado)", with a "Recarregar" button. There is no flat table (spec §12). The match carries on at the server, so my turns time out.
6. **The controller** (`scene/sync.ts`):
   - It plays views in order. Finished hands come from `detectPoker(prev, next, seat)` (`rewards/pokerDetect.ts` stays): `dealt`, `runOut`, `before`, `rank` and `banner` for each one.
   - **A finished hand's last action is not in any history.** The seat that was `to_act` in the hand's last view made it:
     - a fold when the hand has no showdown (its cards are tossed away);
     - otherwise a call or a check.

     Then come, in order: the bets gathered, the run-out of `last.board` past `dealt`, the shown hands one by one in `shown[]` order, the pots paid by `shares`, the eliminations, and then the new hand (button, blinds, deal).
   - **Backlog:** with more than 2 views waiting, or more than one finished hand in a single view, it snaps to the newest view with no staging. The live region says the newest hand's result.
   - **My turn waits at most 1.5 s** (Review Focus 3). When a queued view gives me the decision (`to_act` or `choosing` is me), everything before it plays at 4× speed, and whatever still runs at 1.5 s finishes at once.
   - **A tap on the table** while staging, when the decision is not mine and no choice is open, finishes the staging at once (the mockup's `V.skip`).
   - `staging(busy)` goes to `useRewardStore.setBusy`, so the room's victory screen waits for the ceremony on the table.
7. **One choice panel** (Part 1 carry-over b). `hud/ChoicePanel.tsx` serves three choices, with card faces for the board cards and a monogram and name for the seats:
   - the Coringa on my turn (`you.needs[i].card`, board cards);
   - the preflop Coringa (`you.wild_choices`);
   - the Espiã (`you.needs[i].target`, seats).

   It is mint, and the matching objects on the table pulse in mint and take a tap through the key targets (decision 8). It counts down the server's deadline for my decision. `ChaosHand.tsx` and `WildChoice.tsx` leave in Task 6.
8. **Key targets.** `hud/KeyTargets.tsx` puts focusable, labelled, transparent buttons over whatever on the canvas can be tapped now: the board cards in a Coringa choice, the seats in an Espiã choice, and my chaos cards. Positions come from `PokerScene.screenRect(target)` after each layout. Keyboard and screen-reader players use them, and so does the E2E. The chess table's `KeySquares.tsx` works the same way.
9. **The dev fixture player.** `/dev/poker` is a route registered only when `import.meta.env.DEV`, so it is absent from the production build.
   - It picks a fixture scenario and steps through its views on the real table, at a chosen size, with light, reduced motion and phone as toggles.
   - In Task 2 it shows a hand-built frame, from Task 3 a snapped view, from Task 4 the staging.
   - It is used for the screenshots, the frame-time script and the finish review.
10. **Sound.** `games/poker/audio.ts` ports `audio.js` on top of `audio/sfx.ts` (`audioContext`, `currentVolume`, `sample`), so the settings volume and the unlock on first gesture apply. The recorded samples are already in `frontend/public/sfx/`.
11. **Words.** Every word the scene draws or says comes from i18n keys under `poker.table.*` (pt-BR and en), passed in as a `Words` object like chess's. The scene code has no Portuguese literals.
12. **E2E choices without a seed hook** (Part 1 carry-over c). A test-only seed would weaken commit-reveal, so there is none. Task 8 covers the spec's E2E line with two tests, each on desktop and phone, in software and on the GPU:
    - **(a)** The real stack plays a match with chaos on to the podium, playing every card it is dealt (as today).
    - **(b)** The Coringa and Espiã choices run in the real browser against a routed WebSocket (`page.routeWebSocket`). It sends the engine's own fixture views and checks the intent the table sends.

## Review Focus

The spec implies these failure modes, but no main test exercises them. Each one names the test that pins it, in the task that owns the code.

1. **A phone drops the WebGL context** (background tab, screen lock, memory pressure). The table must come back drawn with the current hand, not a black canvas. → Task 2, `rebuilds every GPU object after the context comes back`; Task 6, E2E `the table draws again after the browser drops its WebGL context`.
2. **A tab that slept or reconnected gets many views at once.** It must show the current hand at once, with my bar live. → Task 4, `snaps a backlog to the newest view`; Task 6, E2E `after a reconnection mid-hand the table shows the current hand and my bar works`.
3. **My turn arrives behind a long staging** (bots act every 0.1 s in CI). The bar must be live within 1.5 s of the view that asks me. → Task 4, `gives me the decision within 1.5 s of the view that asks me`.
4. **A browser with no WebGL 2** must say so, with a reload, never a blank page. → Task 6, `says the table cannot be drawn without WebGL 2`.
5. **Long names and seven-digit stacks at 360 px.** Plates shrink their text, nothing touches, nothing scrolls sideways. → Task 3, the fit test's `long names` and `large stacks` cases; Task 6, E2E at 360 × 740.

---

### Task 1: The view fields the table needs, and a server view for every path it stages

Branch `feat/poker-views-for-the-engine-table`. Owners, in commit order: `engine-coder`, `qa-tester`, `frontend`.

What a person gets: nothing visible; the oval table keeps working. The table tasks get real views for every path they stage.

**Files:**
- `engine-coder`:
  - `backend/app/engine/poker/hands.py`: `HandValue` gains `wild_as: str | None`;
  - `backend/app/engine/poker/state.py`: `ShownHand` gains `wild_as: str | None = None`;
  - `backend/app/engine/poker/rules.py`: `_showdown` fills `wild_as`, `_render_hand` renders `shown[].wild_as`, `_render_you` renders `you.spied.index`;
  - `backend/scripts/poker_view_fixtures.py`: the scenarios below, and `frontend/src/games/poker/fixtures/views.json` regenerated;
  - tests: `backend/tests/unit/engine/test_poker_hands.py`, `test_poker_rules.py`, `test_poker_view_fixtures.py`, and `backend/tests/property/test_poker_properties.py`.
- `qa-tester`: `backend/tests/adversarial/test_poker_hidden_info.py`.
- `frontend`: `frontend/src/net/protocol.ts` (`ShownHand.wild_as`, `you.spied.index`).

**Interfaces:**
- Produces:
  - `shown[].wild_as: string | null`: the card the seat's wild stood for in its best five. It is null when the seat has no wild or its best five does not use the wild. It uses the same evaluation as the showdown, the inverted order included.
    - Its rank is always meaningful.
    - Its suit is meaningful only when the hand needs one (a flush or a straight flush). Otherwise the evaluator tries the rarest suit, so the table must not draw that suit as a real card.
  - `you.spied: { seat: number; card: string; index: number } | null`, where `index` is the position of `card` in the target's hole (2 or 3 cards).
  - Each new scenario in `views.json`.

- [ ] **Step 1: Write the failing engine tests**
  - `test_best_five_says_what_the_wild_stands_for`:
    - `best_five(["AS", "AH", "AD", "KC", "2S", "9H", "7C"], wild="2S")` is four of a kind, and `wild_as[0] == "A"`;
    - `best_five(["2H", "7H", "9H", "JH", "3S", "KD", "4C"], wild="3S")` is a flush, and `wild_as == "AH"`.
  - `test_best_five_has_no_wild_value_without_a_wild`: with `wild=None`, `wild_as is None`.
  - `test_the_shown_hand_carries_its_wilds_value`: a showdown where seat 1's wild is on the board; `last_hand.shown` for seat 1 has `wild_as` equal to the evaluator's answer and `wild` equal to the board card.
  - `test_the_spy_sees_which_hole_card_it_saw`: after an Espiã, the spy's `you.spied` is `{seat, card, index}` with `hole[index] == card` in the engine state.
- [ ] **Step 2: Run them and see them fail**
  Run: `uv run pytest tests/unit/engine/test_poker_hands.py tests/unit/engine/test_poker_rules.py -q -k "wild_stands or wild_value or wilds_value or spy_sees"`.
  Expected: FAIL (`HandValue` has no `wild_as`; `spied` has no `index`).
- [ ] **Step 3: Implement**
  `wild_as` is the first substitute, in `_substitutes` order, whose key equals the hand's key for the chosen five.
- [ ] **Step 4: The adversarial test (`qa-tester`)**
  `test_only_the_spy_receives_the_spied_index`: for every seat that is not the spy, the view has no `spied`, and no `index` anywhere in it.
- [ ] **Step 5: The fixture scenarios.** Add a helper `deal(seats: int, me: int, holes: Sequence[str], deck: str, stacks: Sequence[int] | None = None) -> Game` that pins the hole cards, the deck and the stacks without searching seeds. Then add these scenarios:
  - `fold_to_me`: everyone folds to my preflop raise;
  - one per hand rank, where I win at the river against one caller: `showdown_high_card`, `showdown_pair`, `showdown_two_pair`, `showdown_three_of_a_kind`, `showdown_straight`, `showdown_flush`, `showdown_full_house`, `showdown_four_of_a_kind`, `showdown_straight_flush`, `showdown_five_of_a_kind` (my Coringa);
  - `showdown_lost`: I lose at the showdown;
  - `split_pot`: two seats tie, with an odd chip;
  - `all_in_runout`: two players all in preflop, and the board runs out;
  - `side_pots`: three players all in with different stacks; two pots with different winners;
  - `knockout_doubled`: I call an all-in, double my stack and knock the seat out;
  - `three_cards_showdown`: a Três cartas seat shows its 3 cards;
  - `inverted_showdown`: a showdown under the Mão invertida;
  - `blinds_up`: the hand where the blind level rises;
  - `six_seats`: a six-seat hand to the river, every seat betting;
  - `two_seats`: a heads-up hand;
  - `match_won`: the hand that ends the match with my win;
  - `match_lost`: the hand that knocks me out;
  - `spectator`: the `six_seats` hand seen with no seat.
- [ ] **Step 6: Write the fixture tests**
  `test_every_path_the_engine_table_stages_has_a_scenario` asserts each scenario's point:
  - each `showdown_<rank>`: my seat is in `last_hand.shown` with that rank and among the winners;
  - `side_pots`: two pots with different winners;
  - `match_won`: `phase == "over"` and I hold every chip;
  - `spectator`: `you` is null in every view;
  - `three_cards_showdown`: a shown hand with 3 cards;
  - `knockout_doubled`: my seat's delta is at least my stack before the hand, and `eliminated` is not empty.

  Also fix the assertion at `test_poker_view_fixtures.py:41`, which cannot fail: compare the scenario names read from the file on disk with `fixtures.SCENARIOS`. Remove `"events_rng"` from the secret-key set in `test_poker_properties.py`, since poker has no such stream.
- [ ] **Step 7: Regenerate and check.** Run `uv run python -m scripts.poker_view_fixtures`, then `uv run python -m scripts.poker_view_fixtures --check`. Expected: no difference.
- [ ] **Step 8: `frontend` adds the two fields** to `protocol.ts`. Run `npm run typecheck && npm test`. Expected: green, the oval table untouched.
- [ ] **Step 9: Gate, push, PR**
  Title: `feat(poker): the views say what each wild stood for and which card was spied; a fixture for every staged path`.

### Task 2: The render engine

Branch `feat/poker-renderer`. Owner: `frontend`.

What a person gets: nothing in the room yet. `/dev/poker` (dev builds) draws the whole table from a hand-built frame, in full and in light mode.

**Files:**
- Create in `frontend/src/games/poker/render/`: `math.ts`, `gl.ts`, `mesh.ts`, `art.ts`, `shaders.ts`, `frame.ts`, `Renderer.ts`, each with its `*.test.ts` where noted below.
- Create `frontend/src/games/gpu.ts` and `gpu.test.ts`.
- Modify `frontend/src/games/chess/render/Renderer.ts` and its test: open the context with `openWebGl2`, and throw `'software'` when it is software, so `ChessTable` takes the flat board.
- Create `frontend/src/games/poker/dev/DevPoker.tsx`, registered in `frontend/src/app/router.tsx` only under `import.meta.env.DEV`.
- Create `frontend/scripts/poker-frame-time.mjs`.

**Interfaces:**
- Produces:
  - `openWebGl2(canvas: HTMLCanvasElement, attrs?: WebGLContextAttributes): { gl: WebGL2RenderingContext; software: boolean } | null`;
  - `isSoftwareRenderer(name: string): boolean`.
  - `type Vec2 = [number, number]; type Vec3 = [number, number, number]; type Quat = [number, number, number, number]; interface Pose { p: Vec3; q: Quat; s: number }`.
  - `interface TableShape { a: number; b: number; exp: number }`.
  - `Frame` and its parts, as in decision 2.
  - `class PokerRenderer`:
    - `constructor(canvas: HTMLCanvasElement)`, throwing `'webgl2'` when `openWebGl2` returns null;
    - `readonly software: boolean`, `light: boolean`;
    - `init(onProgress?: (p: number) => void): Promise<void>`;
    - `resize(w: number, h: number, dpr: number): void`;
    - `setTable(shape: TableShape): void`;
    - `camera: { cx: number; cy: number; scale: number; elev: number; roll: number }`;
    - `frame(f: Frame): void`;
    - `toScreen(p: Vec3): Vec3` (px, py, depth);
    - `toWorld(px: number, py: number, h?: number): Vec2`;
    - `stampTexture(text: string): { aspect: number }`;
    - `dispose(): void`.
  - `cardCell(code: string): number` for the 52 cards, `'joker'`, `'back'` and the four chaos card ids.
  - `MAT` (the material ids).
  - The mesh builders, each returning `MeshData { pos: Float32Array; nrm: Float32Array; uv: Float32Array; mat: Float32Array; idx: Uint32Array }`.

- [ ] **Step 1: Write the failing tests**
  - `gpu.test.ts`:
    - `falls back to a software context and says so`;
    - `names SwiftShader, llvmpipe, softpipe and Basic Render as software`;
    - `returns null without WebGL 2`.
  - `Renderer.test.ts`, with a fake GL that counts live objects by kind (as `chess/render/Renderer.test.ts` does):
    - `frees every GPU object it made on dispose`: all counts are 0;
    - `light mode draws no bloom, haze or MSAA and uses a 1024 shadow map`;
    - `rebuilds every GPU object after the context comes back`: after `webglcontextlost` and `webglcontextrestored` on the canvas, the live counts equal those after `init()`, and a `frame()` during the loss draws nothing and does not throw;
    - `maps a world point to the screen and back`: `toWorld(toScreen([x, 0, z]))` is within 1e-6 of `[x, z]` at 45° and at 62°.
  - `mesh.test.ts`:
    - `builds the table with unit normals and indices in range`: for `tableMesh({ a: 5.5, b: 3.1, exp: 2 })` and `tableMesh({ a: 3.0, b: 7.58, exp: 5 })`, every normal has length 1 ± 1e-3 and every index is below the vertex count;
    - `a card has thickness and a chip has its radius`.
  - `art.test.ts`: `every card, the joker, the back and the four chaos cards have their own cell in the atlas`.
  - `chess/render/Renderer.test.ts`: `takes the flat board on a software renderer`.
- [ ] **Step 2: Run them and see them fail**
  Run: `npx vitest run src/games/gpu.test.ts src/games/poker/render src/games/chess/render/Renderer.test.ts`.
  Expected: FAIL (the modules do not exist).
- [ ] **Step 3: Port** `gl.js`, `mesh.js`, `art.js` and `render.js` per decisions 1 to 4.
  - The mockup's lens, cigar, plaque and nacre meshes are dropped.
  - The art paints the 500 as a yellow clay chip.
  - The slow-frame rule of decision 3 lives in `Renderer.frame()`, which counts frames slower than 1/22 s.
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: The dev page and the frame time.**
  - `DevPoker` draws a hand-built `Frame` holding every object: six seats with cards, chips of every value, the board, the pot, the box, the burn pile, the discs, the hourglass, the glass, the ashtray, three active chaos cards, a stamp and gold leaf.
  - It renders at the reference sizes, in full and light mode.
  - `node scripts/poker-frame-time.mjs --gpu --size 1440x900` opens it in headless Chrome with `PW_GPU`'s flags and prints the median and 95th-percentile frame times over 600 frames. Expected on this machine: median ≤ 16.7 ms.
  - Without `--gpu` it runs in software light mode. Record its numbers in the PR.
- [ ] **Step 6: Gate, screenshots, push, PR**
  Title: `feat(poker): the WebGL engine of the poker table, with a light mode for software and context loss`.

### Task 3: The world: layout, chip piles, the fit, and a table that matches a view

Branch `feat/poker-world`. Owner: `frontend`.

What a person gets: `/dev/poker` draws any fixture view exactly, at rest, at every size and seat count.

**Files:**
- Create in `frontend/src/games/poker/scene/`: `world.ts`, `layout.ts`, `piles.ts`, `fit.ts`, `frame.ts`, `PokerScene.ts`, `harness.ts`, with `layout.test.ts`, `piles.test.ts`, `fit.test.ts` and `snap.test.ts`.
- Modify `DevPoker.tsx`: pick a scenario and a view, and draw it snapped.

**Interfaces:**
- Consumes `PokerRenderer`, `Frame` and `TableShape` (Task 2).
- Produces:
  - `type Den = 1 | 5 | 25 | 100 | 500`.
  - `createWorld(o: { phone: boolean; reduced: boolean; light: boolean }): World`.
  - `seatOrder(view: PokerView): number[]`: drawn place → seat. Place 0 is me at the bottom (or seat 0 for a spectator), then clockwise. It moves here from `seating.ts`.
  - `layoutWorld(w: World, seats: number, stage: { w: number; h: number }): void`:
    - it fills `w.geo[place]` with sign, cards, bet, betAlong, stack, hg, disc and blind;
    - and `w.fixed` with `board(k)`, `pot`, `box`, `burn`, `chaosFan(k)`, `chaosHand(j)`, and on the desktop `glass` and `ashtray`;
    - the phone uses the mockup's `PHONE_SLOTS` (2 + 1 + 2).
  - `fitCamera(w: World, cam: PokerRenderer['camera'], stage: { w: number; h: number }, hud: Insets): void`.
  - `breakdown(amount: number): Record<Den, number>`.
  - `pileItems(amount: number, base: Vec2, style: 'stack' | 'bet' | 'pot', seed: number, along?: Vec2): { den: Den; pose: Pose }[]`.
  - `footprints(w: World, cam): Footprint[]` (on screen, each column with the felt it hides behind it).
  - `touching(f: Footprint[]): [Footprint, Footprint][]`.
  - `freeSpot(w: World, cands: Vec2[], halfW: number, y?: number): Vec2 | null`.
  - `buildFrame(w: World, t: number): Frame`.
  - `type RendererLike = Pick<PokerRenderer, 'camera' | 'light' | 'resize' | 'setTable' | 'frame' | 'toScreen' | 'toWorld' | 'stampTexture' | 'dispose'>`.
  - `interface Insets { top: number; right: number; bottom: number; left: number }`.
  - `interface Footprint { id: string; cx: number; cy: number; rx: number; ry: number }`: a screen-space ellipse, the felt a column hides behind it included.
  - `class PokerScene`:
    - `constructor(o: { canvas: HTMLCanvasElement; renderer?: RendererLike; phone: boolean; reduced: boolean })`;
    - `readonly world: World`;
    - `snap(view: PokerView, names: string[]): void`;
    - `resize(w: number, h: number, dpr: number, hud: Insets): void`;
    - `screenRect(t: { kind: 'board'; k: number } | { kind: 'seat'; seat: number } | { kind: 'chaos'; j: number }): DOMRect | null`;
    - `dispose(): void`.
  - `harness.ts`:
    - `makeScene(o?: { phone?: boolean; size?: [number, number]; reduced?: boolean }): PokerScene`, over a stand-in renderer;
    - `SCENARIOS`, from `fixtures/views.json`;
    - `tableOf(scene): TableSnapshot`;
    - `expected(view): TableSnapshot`;
    - where `TableSnapshot = { seats: { seat: number; cards: (string | null)[]; bet: number; discs: ('D' | 'SB' | 'BB')[]; wild: string | null; chaosBacks: number }[]; board: string[]; inverted: boolean; pot: number; fan: number }`.

- [ ] **Step 1: Write the failing tests**
  - `layout.test.ts`:
    - `places me at the bottom and the others clockwise, a spectator from seat 0`;
    - `uses 2 + 1 + 2 seats on the phone`;
    - `the phone table runs edge to edge`: the leather's outer edge is within 1 px of each side at 390 and 412 wide.
  - `piles.test.ts`:
    - `breaks every amount into chips that add up to it`, for 0 to 5000 and for 99 999 and 1 234 567;
    - `keeps 7 columns (9 in the pot) and then grows taller, never one column inside another`.
  - `fit.test.ts`: `nothing touches anything on screen with the table full`.
    - Sizes: the five reference sizes.
    - Seat counts: 2 to 6.
    - Stacks: normal (1 500) and large (99 999 stacks, 25 000 bets, a 250 000 pot).
    - Names: short, and `long names` ("Maria Eduarda Albuquerque").
    - The full table: every seat in the hand with its cards (3 where Três cartas allows), bet, discs, the hourglass at each seat in turn, the board of 5, the pot, the shown hands open, five active chaos cards in the fan, and two chaos backs on each plate.
    - `touching()` is empty, and each plate's text fits its plate after shrinking.
  - `snap.test.ts`: `draws exactly what each fixture view says`. For every view of every scenario, `tableOf(scene)` equals `expected(view)`:
    - the cards per seat (none once folded);
    - my faces;
    - the board (turned over under `inverted`);
    - the bet and pot chips adding up to `bet` and `pot`;
    - the discs on `button`, `small_blind` and `big_blind`;
    - each seat's wild marked on its board card;
    - the fan holding `events.active`;
    - each plate's chaos backs equal to `chaos_hand_size`;
    - the spied card's face only in the spy's view, at `you.spied.index`.
  - `snap.test.ts`: `an eliminated seat shows no chaos cards` (Part 1 cleanup).
- [ ] **Step 2: Run them and see them fail.**
  Run: `npx vitest run src/games/poker/scene`.
  Expected: FAIL (the modules do not exist).
- [ ] **Step 3: Port** `scene.js`'s world, `layoutWorld`, `fitCamera`, `breakdown`, `pileItems`, the obstacles and `freeSpot` (from `stage.js`), `buildFrame` and `particleList`. Then write `snap`: it places every object straight from the view, as the controller's starting point.
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Gate, screenshots** (`six_seats`, `side_pots` and `three_cards_showdown` at each reference size), **push, PR**
  Title: `feat(poker): the engine table's world, its layout for two to six seats and the fit test`.

### Task 4: The hand in motion: staging, chaos objects, sound and the controller

Branch `feat/poker-staging`. Owner: `frontend`.

What a person gets: `/dev/poker` plays any scenario as the room will. Each action, street, showdown and chaos card is staged as the mockup stages it, with sound.

**Files:**
- Create in `frontend/src/games/poker/scene/`: `effects.ts`, `stage.ts`, `chaos.ts`, `sync.ts`, with `sync.test.ts`.
- Create `frontend/src/games/poker/audio.ts`.
- Modify `harness.ts`: `playAll()` finishes every timeline.
- Modify `DevPoker.tsx`: step forward and play.
- Add the words: `pt-BR.json` and `en.json` under `poker.table.*`.

**Interfaces:**
- Consumes `PokerScene` and the harness (Task 3), and `detectPoker` (`rewards/pokerDetect.ts`).
- Produces:
  - `interface Words`:
    - `act(kind: string, amount: number): string`, the plate word ("Aumenta 180");
    - `wildOn(card: string): string`, the plate word for a wild ("Curinga 7♦");
    - `hand(rank: HandRank): string`, a hand's name on a plate or in brass;
    - `card(id: string): string`, a chaos card's name (also dropped in brass on the phone);
    - `allIn: string`;
    - `live(e: LiveEvent): string`, the live region's sentence, where `LiveEvent` is one of:
      - `{ kind: 'act'; seat: number; action: string; amount: number }`;
      - `{ kind: 'street'; street: Street; cards: string[] }`;
      - `{ kind: 'won'; seats: number[]; amount: number; rank: HandRank | null }`;
      - `{ kind: 'chaos'; card: string; by: number }`;
      - `{ kind: 'spy'; spy: number; target: number }`.

    Task 5 adds the ladder's and the ceremonies' words.
  - `interface ControllerOpts`:
    - `scene: PokerScene`, `words: Words`, `seat: number | null`, `reduced: boolean`;
    - `staging(busy: boolean): void`;
    - `onBalance(from: number, to: number, ms: number): void`;
    - `onLive(text: string): void`.
  - `class TableController`:
    - `constructor(o: ControllerOpts)`;
    - `apply(view: PokerView, deadlines: Record<string, number>): void`;
    - `setPaused(at: number | null): void`;
    - `skip(): void`;
    - `dispose(): void`;
    - `readonly busy: boolean`;
    - `readonly myDecision: boolean`.
  - `audio.ts`: `pokerSound(name: PokerSound, k?: number): void`, where `PokerSound` is the mockup's list (card slam, coin, riser, arpeggio, heartbeat, gong, flame, lens, hourglass, warn, bell, click, sample kinds).

- [ ] **Step 1: Write the failing tests** (`sync.test.ts`, with GSAP on fake timers, every view of a scenario applied in order):
  - `ends every scenario with the table equal to its last view`;
  - `a card folded in one hand and dealt again in the next is drawn at its new seat, whole` (spec §9). The same card object comes back visible, with alpha 1, at its new pose;
  - `snaps a backlog to the newest view`: four views applied at once run no timeline, the table equals the last one, and `onLive` gets the newest hand's result;
  - `gives me the decision within 1.5 s of the view that asks me`: `six_seats` with the bots' actions queued before my turn; 1.5 s later `myDecision` is true;
  - `a tap while the decision is not mine finishes the staging at once`;
  - `a hand that ended with a fold tosses away the cards of the seat that was to act`;
  - `the board runs out card by card after an all-in`;
  - `played chaos cards land in the fan beside the pot, the fourth on the third`;
  - `my Coringa burns in mint; another's flashes and its plate names the card`;
  - `the spied card slides beside its partner and opens only for the spy`;
  - `Três cartas deals the third card while the two make room`;
  - `Mão invertida turns the board over and the lamp lights from below`;
  - `nothing touches anything at the end of each step of every scenario`, with `touching()` empty (spec §9, "durante cada cena");
  - `reduced motion: no shake, zoom or flying chips, and the table still ends equal to the view`;
  - `while paused the hourglass and every timeline stand still`.
- [ ] **Step 2: Run them and see them fail.**
  Run: `npx vitest run src/games/poker/scene/sync.test.ts`.
  Expected: FAIL (`TableController` does not exist).
- [ ] **Step 3: Port** `stage.js`'s hand and chaos staging and `scene.js`'s effects, per decision 6.
  - The hourglass counts down `deadlines[seat]`. On the phone it shows only on my turn; on the desktop it stands on the rail beside the acting plate.
  - Bets land with a thud, a ring and dust, scaled by the bet.
  - The all-in brings a push-in, a low rise, "All-in" in brass and a hit-stop (spec §7.7).
  - The flop arrives face down and turns in place, card by card. The turn and the river turn with weight.
  - A bot's plate engraves its action for a moment. At the showdown it engraves the hand's name, which stays until the next hand.
  - On the phone, a played chaos card's name also drops in brass in the free band in the middle.
  - At the end of the hand, the active chaos cards leave the way a fold does (§7.5).
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Gate, screenshots** (a frame of each chaos card, an all-in and a run-out), **push, PR**
  Title: `feat(poker): the engine table stages every action, street, showdown and chaos card from the server's views`.

### Task 5: The ladder of my wins and the ends of the match

Branch `feat/poker-ladder`. Owner: `frontend`.

What a person gets: in `/dev/poker`, every win plays its hand's signature with the pot's volume, and the match ends with the victory or the defeat on the table (spec §7.6 to §7.8).

**Files:**
- Create in `frontend/src/games/poker/scene/`: `ladder.ts`, `ceremony.ts`, `ladder.test.ts`.
- Modify `sync.ts` (calls them), the words, and the harness (a `ladderLog` of signature steps).

**Interfaces:**
- Consumes `detectPoker`'s hand events (`rank`, `banner`, `before`, `delta`) and `rungForHand` (`rewards/pokerDetect.ts`).
- Produces:
  - `ladder(s: PokerScene, h: { last: LastHand; seat: number; rank: HandRank | null; potBB: number; banner: Banner | null; streak: number; before: number; delta: number }): gsap.core.Timeline`;
  - `volume(potBB: number): number`, from 0 to 1, monotonic;
  - `victory(s: PokerScene, w: Words): gsap.core.Timeline`;
  - `defeat(s: PokerScene, place: number, w: Words): gsap.core.Timeline`.

- [ ] **Step 1: Write the failing tests** (`ladder.test.ts`, on the `showdown_*`, `fold_to_me`, `knockout_doubled`, `match_won` and `match_lost` fixtures):
  - `each hand plays its signature and lights only the cards of the hand`. The `ladderLog` signature per rank:
    - no showdown: `pot`;
    - `high_card`: `light`;
    - `pair`: one `arc`;
    - `two_pair`: two `arc`;
    - `three_of_a_kind`: three `hit`;
    - `straight`: `run` over five, in order;
    - `flush`: `suitBurn`;
    - `full_house` and `four_of_a_kind`: `sheen`, `hit`, `leaf`;
    - `straight_flush` and `five_of_a_kind`: `dark`, `spot`, `run` twice, `leafRain`.

    The lit cards equal `shown[mine].best`; the wild counts as `wild_as`.
  - `no card passes over another while the hand lights up`: sampled at 20 points, no pair of cards overlaps on screen more than it did at the start;
  - `the pot runs first, then the balance counts up, then the hand's name lands where the pot stood`;
  - `the volume grows with the pot in big blinds`: `volume(1) < volume(10) < volume(100) <= 1`, and the chips and leaf flown grow with it;
  - `a win with none of its cards on screen still finishes` (spec §9);
  - `doubling, a knockout and a streak add their layers`: "Dobrou!", "Eliminou X", and from the 2nd win in a row the arpeggio, more leaf and the push-in;
  - `gold leaf never rests on a card and leaves at the felt's edge or in front of a plate`;
  - `the victory and the defeat end the match on the table`:
    - `match_won` plays the spotlight, "Vitória" letter by letter, the leaf rain and the gong, and the button, blinds and hourglass leave;
    - `match_lost` cools the lamp, drains the colour and drops "Fora em 2º";
    - `staging(false)` comes after both;
  - `reduced motion skips the fountain, the leaf and the zoom but still says the result`.
- [ ] **Step 2: Run them and see them fail.**
  Run: `npx vitest run src/games/poker/scene/ladder.test.ts`.
  Expected: FAIL (`ladder` does not exist).
- [ ] **Step 3: Port** `stage.js`'s `ladder`, `suitBurn`, `leafShower`, `victory` and `defeat`, and the showdown suspense: the push-in, the riser, the hands turning one by one, two heartbeats before the last card when my hand is alive, then a pause.
  - The "+N" of a win lands on the free felt right of the table on the desktop, and beside the balance on the phone (`onBalance` carries it to the HUD).
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Gate, screenshots** (each rank's signature at its peak, a streak, the victory and the defeat), **push, PR**
  Title: `feat(poker): the ladder of my wins and the match's end on the engine table`.

### Task 6: The engine table in the room; the oval table leaves

Branch `feat/poker-engine-table`. Owners, in commit order: `frontend`, `qa-tester`.

What a person gets: poker rooms play on the engine table on the desktop and the phone, from the action plates. The oval table and its motion layer are gone.

**Files:**
- `frontend`:
  - rewrite `frontend/src/games/poker/PokerTable.tsx`;
  - create in `frontend/src/games/poker/hud/`: `Hud.tsx` (cartouche, balance with rolling count, "N seguidas", pot and blinds, "Sua vez" with the seconds), `ActionPlates.tsx` (from `ActionBar.tsx`, keeping `raise.ts`), `ChoicePanel.tsx`, `ChaosCardSheet.tsx` ("Jogar a carta" / "Guardar"), `KeyTargets.tsx`, `SrTable.tsx` (the screen-reader table) and `poker.css`;
  - modify `frontend/src/pages/RoomPage.tsx`:
    - the poker table loads lazily behind `ChunkBoundary`, with a loading veil (the bake progress);
    - `PokerRewardLayer` leaves;
    - it passes `pausedAt`, `refused` and `reconnecting`, as for chess;
  - modify `frontend/playwright.config.ts`: without `PW_GPU`, `--use-angle=swiftshader --enable-unsafe-swiftshader` instead of `--disable-3d-apis`. First confirm that the CI browser gets a WebGL 2 context with those flags; chess goes flat through Task 2's detection;
  - move `Denomination` and `DENOMINATIONS` to `design/chipArt.ts`;
  - `rewards/store.ts` drops `reveal`, `stepReveal` and `PokerReveal`;
  - delete what only the oval table used, with their tests. Delete each one only if nothing else imports it after the rewrite:
    - in `games/poker/`: `DeskTable`, `FeltPieces`, `Board`, `TableCard`, `SeatPlaque`, `seating`, `tableData`, `ActionBar`, `ChaosHand`, `WildChoice`, `fixtures.ts`;
    - in `rewards/`: `PokerRewardLayer`, `handLines`;
    - in `table/`: `useTableMotion`, `plan`, `runner`, `snapshot`, `fx`, `flip`, `geometry`, `FeltAmbient`, `ambient`, `slowFrames`, `actions`, `pile`.

    `npm run lint` and `grep -rn "table/" src` confirm that nothing is left behind;
  - add the words.
- `qa-tester`: rewrite `frontend/e2e/poker-table.spec.ts`; update `poker.spec.ts` and every other spec that reads the oval's DOM.

**Interfaces:**
- Consumes `PokerScene`, `TableController` (Tasks 3 to 5) and `openWebGl2` (Task 2).
- Produces `PokerTableProps`:
  - `view: PokerView`, `names: string[]`;
  - `deadlines?: Record<string, number>`;
  - `onAction?: (a: ActionPayload) => void`;
  - `toolbar?: ReactNode`;
  - `pausedAt?: number | null`;
  - `refused?: ErrorInfo | null`;
  - `reconnecting?: boolean`.

  The intents it sends:
  - `{ kind: 'fold' | 'check' | 'call' | 'all_in' }`;
  - `{ kind: 'raise', amount }`;
  - `{ kind: 'play_card', index, card? , target? }`;
  - `{ kind: 'choose_wild', card }`.

- [ ] **Step 1: Write the failing tests** (`PokerTable.test.tsx`, with `scene/PokerScene` and `scene/sync` mocked):
  - `the cartouche says each state in the spec's words`:
    - events on, nothing active: "Cada jogador tem suas cartas de caos e pode jogá-las na sua vez";
    - cards active: their names and owners ("Coringa (você, A Rocha)");
    - events off: "Caos desligado · Poker clássico".
  - `never names my hand before the result`;
  - `the plates offer Desistir, Passar or Pagar X, ½ pote, Pote, All-in, the slider and Aumentar; all in, the bar says All-in without a size or Aumentar`;
  - `a chaos card asks Jogar a carta or Guardar`;
  - `one choice panel serves the Coringa, the preflop Coringa and the Espiã, counting down the server's deadline`. It sends `play_card` with `card`, `choose_wild` with `card`, and `play_card` with `target`;
  - `says the table cannot be drawn without WebGL 2, with a reload button`;
  - `the victory screen waits for the ceremony on the table` (`useRewardStore.busy`);
  - `pausing stops the hourglass` (`setPaused` is called with `pausedAt`).
- [ ] **Step 2: Run them and see them fail.**
  Run: `npx vitest run src/games/poker/PokerTable.test.tsx`.
  Expected: FAIL (the old table renders none of it).
- [ ] **Step 3: Build the table.**
  - The desktop is the mockup's composition.
  - The phone, below `(max-width: 699px), (max-aspect-ratio: 3/4)`, is the table edge to edge, as spec §7.10 lays it out:
    - the cartouche on the felt at the top;
    - the opponents 2 + 1 + 2;
    - my big cards standing at the bottom, with the balance on the left and the plates at the foot.
  - Measure the HUD's insets for `fitCamera` the way `ChessTable` does.
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: The E2E (`qa-tester`)**, in `poker-table.spec.ts`:
  - `the desktop table fills the screen with its plates on it and nothing to scroll`, at 1280 × 720, 1440 × 900 and 1920 × 1080;
  - `the phone table runs edge to edge, my cards and plates on screen, no side scroll`, at 360 × 740, 390 × 844 and 412 × 915;
  - `the table draws again after the browser drops its WebGL context`: `WEBGL_lose_context.loseContext()` and then `restoreContext()`; a screenshot pixel at the felt's centre is felt green again;
  - `after a reconnection mid-hand the table shows the current hand and my bar works`.

  Then update `poker.spec.ts` to choose through `ChoicePanel` and `KeyTargets`. Run the whole suite in software and with `PW_GPU=1`.
- [ ] **Step 6: Gate, screenshots, push, PR**
  Title: `feat(poker): poker plays on the engine table; the oval table leaves`.

### Task 7: Table gestures

Branch `feat/poker-gestures`. Owners, in commit order: `frontend`, `qa-tester`.

What a person gets (spec §7.4):
- drag the chips up onto the felt to raise;
- throw the cards to the middle to fold;
- double tap the felt to check;
- hold my cards to lift them toward the lamp.

**Files:**
- `frontend`: create `frontend/src/games/poker/scene/gestures.ts` and `gestures.test.ts`; modify `PokerTable.tsx` and the words.
- `qa-tester`: create `frontend/e2e/poker-gestures.spec.ts`.

**Interfaces:**
- Produces `attachGestures(o: { canvas: HTMLCanvasElement; balance: HTMLElement; scene: PokerScene; ctl: TableController; view: () => PokerView | null; send: (a: ActionPayload) => void; words: Words; label: (text: string | null, x?: number, y?: number) => void; toast: (text: string) => void }): () => void`. It returns the detach function.
- The rules, ported from the mockup's `onDown`, `onMove` and `onUp`. Distances are in world units: screen pixels divided by `camera.scale`.
  - **Raise:** the drag starts on the balance plaque (my chips are the HUD balance, §7.3). With `d = (y0 - y) / scale` and `u = clamp((d - 0.4) / 3.2, 0, 1)`:
    - the size is `lerp(min, max, u²)` rounded to the small blind and clamped to `you.raise`;
    - it is armed past `d > 0.6`;
    - releasing it armed sends `raise` (or `all_in` at the max, as the plates do).
  - **Fold:** my cards dragged up past 1.4 are armed. Released with `to_call > 0`, that is a fold. With nothing to pay, the toast says "Passar é grátis: toque duas vezes na mesa" and the cards go back.
  - **Check:** two taps on the felt within 320 ms send `check` when `to_call == 0`. Otherwise the toast says "Para continuar, pague X".
  - **Hold:** my cards lift 0.12 and bend toward the lamp while held.
  - A gesture acts only on my decision, with the action in `you.legal`, nothing paused and no panel open.

- [ ] **Step 1: Write the failing tests** (`gestures.test.ts`, with synthetic pointer events on the harness):
  - `a drag up from my balance raises to the size it shows, in small blinds`;
  - `a short drag does nothing`;
  - `throwing my cards to the middle folds when there is something to pay`;
  - `throwing them with nothing to pay says passing is free and puts them back`;
  - `a double tap on the felt checks, or says what to pay`;
  - `no gesture acts off my turn, while paused or while a choice is open`;
  - `no raise gesture when raising is not legal`.
- [ ] **Step 2: Run them and see them fail.**
  Run: `npx vitest run src/games/poker/scene/gestures.test.ts`.
  Expected: FAIL (`attachGestures` does not exist).
- [ ] **Step 3: Port** `onDown`, `onMove` and `onUp` per the rules above.
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: The E2E (`qa-tester`):** `I raise by dragging my chips and fold by throwing my cards`, on the desktop (mouse) and the phone (touch), in software and with `PW_GPU=1`.
- [ ] **Step 6: Gate, push, PR**
  Title: `feat(poker): table gestures to raise, fold, check and lift my cards`.

### Task 8: The E2E with chaos, the acceptance rounds and the docs

Branch `test/poker-engine-table-e2e`. Owners, in commit order: `qa-tester`, `frontend` (fixes found), the lead (docs).

What a person gets: the spec's E2E line and criterion 8 are proved, the owner has played it, and the docs match what shipped.

**Files:**
- `qa-tester`:
  - `frontend/e2e/poker.spec.ts`;
  - create `frontend/e2e/poker-choices.spec.ts`;
  - `frontend/e2e/fixtures.ts`: `routeMatch(page, scenario, opts)` routes the room's WebSocket and sends `room_state`, then each fixture view as `match_view` when the table sends the step's intent.
- The lead: `DESIGN.md` §10 (only where the build differs from it); `docs/superpowers/specs/2026-10-02-f2-poker-design.md` §11, marking criterion 8 met; `CLAUDE.md`'s first paragraph (poker chaos is personal and unannounced, and the 21 and chess still announce).

- [ ] **Step 1: Write the E2E**
  - `two friends and four bots play poker on the engine table to the podium, and the seed verifies`;
  - `a match with chaos on plays every card it is dealt to the podium`, recording the plays as an annotation, as today;
  - `I choose my Coringa's card on the table`: `wild_on_the_flop`, a tap on the board card's key target, and the table sends `play_card` with that `card`;
  - `I choose my preflop Coringa's card when the flop comes`: `wild_preflop_mine`, and the table sends `choose_wild`;
  - `I choose whom to spy`: `spy_multiway`, and the table sends `play_card` with `target`, then shows the spied card at `you.spied.index`.
- [ ] **Step 2: Run them** on desktop and phone, `npx playwright test` and `PW_GPU=1 npx playwright test`. Expected: all green in both.
- [ ] **Step 3: Criterion 8.** Run `node scripts/poker-frame-time.mjs --gpu --size 1440x900` on the `six_seats` showdown in the dev player. Expected on this machine's Ice Lake iGPU: median frame ≤ 16.7 ms. Record the software numbers next to it.
- [ ] **Step 4: The finish review.**
  - Screenshots from the dev player of every scene the mockup's scene bar has, at the three sizes, next to the mockup's.
  - A fresh `impeccable-finish-reviewer` gets them with spec §7, `DESIGN.md` §10 and the direction contract.
  - Apply its material fixes, each bug with its test, and send the recapture back for a verdict.
- [ ] **Step 5: The owner's rounds.** The owner plays on the desktop and on their phone. Every bug they find gets a regression test that fails first, checked with the fix removed, then the fix.
- [ ] **Step 6: The docs** (the lead), then gate, push, PR
  Title: `test(poker): the engine table end to end with chaos, on desktop and phone, GPU and software`.

## Not in this plan

- The chess match end in the new kit (the shatter wave, brass letters and gold leaf of `DESIGN.md` §11): production chess still crumbles to sand.
- The 21 on the engine table.
- The platform PR due before real users: a bot crash freezing a room, an unreadable stored room aborting the boot, and a leftover bot task in the integration fixture.
- The owner's open question about how often bots play the Mão invertida.
