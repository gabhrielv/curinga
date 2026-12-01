# The Wave 1 Cards on the 21 Table (Tasks 1–10)

> **For agentic workers:** REQUIRED SUB-SKILL: inline execution (superpowers:executing-plans). One session implements every task. **No subagents** (owner, CLAUDE.md): every code review and security review is an inline self-review, left on the PR as a comment that says so. Steps use checkbox (`- [ ]`) syntax for tracking. Use the skills that fit your role (`.claude/agents/<role>.md`):
> - TDD, verification before completion and systematic debugging;
> - for motion, `game-feel` and the `gsap-*` skills;
> - for the finish, `impeccable` (detect, then a self-review against the mockup).

**Goal:** The 21's six new chaos cards (wave 1 spec §4.2) play in every 21 room, each staged on the phone's engine table the way the owner chose in the grill and approved in the mockup on 01/12/2026:
- a third printed arc on the felt, where a new rule burns in mint;
- Rodada de gala: the champagne bucket, the warmer lamp, my circle's second ring and the win paid in two stacks;
- Bandeira branca: the silk flag, the ivory Render plate, two casino shortcuts and the surrender staged for me and for a bot;
- Divisão livre: the brass blade, the dashed cut line, up to four hands of mine with a small circle each, the spark between two different cards;
- Carta virada: the hole card open with a mint rim, or frosted glass for my eyes only, and the peek mirror;
- Regra dos cinco: five dots in my circle, the five-card fan and its stamp;
- Curinga: the art deco joker whose index clicks to what it counts, its mint trail and the shoe's bell.

The desktop's DOM 21 gets the new actions and faces, functionally. Then the six cards join `CATALOG`, `RULES_VERSION` goes to 8, and the room's "Escolhidas a dedo" list shows ten boxes.

**Architecture:**
- One engine task first: the view fields the table needs to stage the cards without deciding a rule (the joker's value, the five-card stand, who sees the hole card, the refund of a surrender, the win multiplier of the round) and a server view for every path the table stages.
- Two kit tasks: the card atlas grows from 8 × 8 to 12 × 8 cells (ten chaos faces, the joker by value, the frosted back), then the new meshes and materials. The poker's frames stay identical.
- The 21 scene grows the way the mockup's diff grew (`diff -r .superpowers/brainstorm/21-motor-antes-onda1 .superpowers/brainstorm/21-motor`): the felt first, then the cards in three groups.
- The desktop gets its functional pass, then the flip makes the cards live. **The flip is last**, so no room draws a card a table cannot stage.

**Tech Stack:** WebGL 2 (our own engine), GSAP 3, React 19, TypeScript, Vitest, Playwright · Python 3.12, pytest, mypy strict for Tasks 1 and 10.

**Spec:** `docs/superpowers/specs/2026-11-24-chaos-cards-wave-1-design.md` §4 and §7 to §9; `docs/superpowers/specs/2026-11-09-blackjack-engine-table-design.md`; `DESIGN.md` §12, the block "The wave 1 cards" and the third arc.

The approved look is the local mockup `.superpowers/brainstorm/21-motor/`, published as https://claude.ai/artifact/M7vRxBtNWWpGWU797HZEyS. Its scenes open with `?scene=<name>`: `C-gala`, `L-gala`, `C-flag`, `C-flagMe`, `C-flagBot`, `C-free`, `C-free4`, `C-faceup`, `C-faceupMine`, `C-five`, `C-joker` and `C-twoNew`. The approved table before the wave is `.superpowers/brainstorm/21-motor-antes-onda1/`, so `diff` between the two folders shows exactly what each card added. Both folders are ignored by git and exist only in the main checkout.

## Decisions (mine, the owner pre-approved the plan on 01/12/2026)

1. **The scene still decides no rule.** What only the server knows becomes a view field (Task 1): the value each joker counts now, whether a hand stood on five cards, whether the hole card is open for everyone or for me, a surrender's refund, and the round's win multiplier. The scene reads the active events only to choose a look (which objects stand, what the felt prints).
2. **The upgrades wait for F4.** Rooms never deal upgraded cards (wave 1 spec §3), so the gold filet, the "+", the upgrade's text and the two-plate choice panel are not built here. The F4 plan builds them from the mockup's group "Melhoradas" (`U-hand`, `U-moving`, `U-drunk`). The views do not say an event is upgraded yet; F4 adds it.
3. **The desktop is functional only.** The DOM table (`BlackjackTable.tsx`) gets a Render button, the joker's face with its value, the words for a surrender and a five-card win, up to four hands, and the open hole card. It has no mockup, as the grill decided for the desktop (the engine desktop comes after F7).
4. **"Escolhidas a dedo" lists ten boxes**, as the list it already draws from the catalog (wave 1 spec §7: ten still fit; later waves redesign the choice).
5. **One `RULES_VERSION` bump per game's flip.** The 21's flip takes it to 8. The poker's and the chess's flips, in their own table plans, bump it again.
6. **Five dots only in my circle.** The grill said "by every circle", but on this table only my place has a printed circle; the others' fives show on their tags ("5 cartas · 19").
7. **The surrender's chips move at the surrender**, as the mockup stages them, with the refund from the view. At settlement a surrendered hand plays no rung, and the balance ends equal to the view.

## Global Constraints

- **No AI trace in git, ever.** No `Co-Authored-By`, no `Claude-Session`, no "Generated with Claude Code" in commits, PR titles or bodies, or review comments. The commit author is the repo's git user. Never `git commit -a`: the local `.claude/settings.json` is modified on purpose and stays out of every commit, as do `.github/hooks/`, `.impeccable/` and `PRODUCT.md`.
- **One branch and one PR per task, in this order.**
  - TDD and Conventional Commits.
  - The code review and the security review are inline self-reviews, left as one PR comment with the verdict. Once CI is green, merge with `gh pr merge --squash` **without** `--delete-branch`.
  - Update a branch by merging `origin/main` into it; never force-push.
  - Every bug found on the way gets a test that fails without its fix.
- **The gate of every task is CI's**, run before every push.
  - Backend, from `backend/`: `uv run pytest -q`, `uv run pytest -m "rooms or slow" -n auto`, `uv run mypy --strict app`, `uv run ruff check`, `uv run ruff format --check`, `uv run lint-imports`, `uv run alembic check`.
  - Frontend, from `frontend/`: `npm run lint && npm run typecheck && npm test && npm run build` and `node scripts/npm-audit.mjs`.
  - E2E for the UI tasks: `npx playwright test` against the dev servers (`E2E_BASE_URL=http://localhost:5173`), and `PW_GPU=1 npx playwright test e2e/blackjack*.spec.ts` on this machine's GPU.
  - Read the full diff as a reviewer before pushing.
- **Never two Playwright runs at once** on this machine (E2E, screenshot scripts, frame-time script).
- **Screenshots for every UI task (4 to 8)**, from the dev fixture player at 390 × 633 first (the owner's browser), then 390 × 844, each next to the mockup's same scene; a frame of each new effect at its moment. Fix what they show before review.
- **File ownership** (`.claude/agents/*.md`): `engine-coder` writes `backend/app/engine/**`, `backend/tests/unit/engine/**`, `backend/tests/property/**` and `backend/scripts/**` (with the generated `frontend/src/games/blackjack/fixtures/views.json`); `frontend` writes `frontend/**` but `frontend/e2e/**` and `frontend/playwright.config.ts`; `platform-coder` writes `backend/tests/integration/**`; `qa-tester` writes `frontend/e2e/**`, `frontend/playwright.config.ts` and `backend/tests/adversarial/**`. One session plays every role, committing each role's files in the order the task lists them.
- **Port, don't redesign.** Every look and timing comes from the mockup and `DESIGN.md` §12. Where the mockup and the spec disagree, the spec wins.
- **The poker stays identical.** Tasks 2 and 3 touch the kit. Each compares the poker before and after: every poker unit test, `PW_GPU=1 npx playwright test e2e/poker*.spec.ts`, and a pixel diff of `/dev/poker` frames at 1440 × 900 and 390 × 844 (at most 0.1% of pixels off by more than 2 levels).
- **Light and rest:** no screen flash, no big glow, halo or aura; nothing new loops at rest (the flag hangs still, the bell swings only when it rings); no card rests on another card; every target is at least 44 px.
- **Reduced motion:** objects appear and leave in place, no wave, swing or blade flight, the fan and the plates land at once, the joker's index shows its value; every staging still ends with the table equal to the view.
- **Words** come from i18n (pt-BR and en). The cards' names, rules and upgrade texts already exist (`events.blackjack.<card>.name`, `.desc`, `.up`, from the engine plan's Task 15); the table's words go under `blackjack.table.*`.

## The card ids

| Card | id | Rarity | Lasts |
|---|---|---|---|
| Rodada de gala | `blackjack.gala_round` | common | 1 |
| Bandeira branca | `blackjack.white_flag` | common | 3 |
| Divisão livre | `blackjack.free_split` | common | 2 |
| Carta virada | `blackjack.face_up` | rare | 1 |
| Regra dos cinco | `blackjack.five_card_rule` | rare | 2 |
| Curinga | `blackjack.joker` | legendary | 1 |

The chaos faces keep the atlas order of `CHAOS_IDS` in `blackjack/scene/model.ts`: today's four, then these six in this order.

## Review Focus

Failure modes the spec implies that no main test would catch. Each names the test that pins it.

1. **A surrender, a five-card stand or a joker's new value arrive inside a round's last view** (the dealer plays in the same action). The staging must still end equal to the view. → Task 6: `stages my surrender and the settlement from one view`; Task 5: `a five-card hand that ends the round still fans and stamps`.
2. **Four hands of mine and six seats on a 390 × 633 screen.** The row of waiting hands must not touch the others' columns, the pill or the bar. → Task 7: the fit test with four hands of four cards at 390 × 633.
3. **The hole card shown only to me must never be drawn face up**, and a spectator or another seat must never get its face in their atlas cell. → Task 8: `the frosted hole card keeps its face out of other seats' frames`; Task 1: the adversarial test of `hole_shown`.
4. **A free split of the hand in play in the middle** (hand 2 of 3) must keep every pile with its hand. → Task 7: `a split of a middle hand keeps each hand's chips in its own circle`.
5. **The flip changes replay.** Old matches recorded under version 7 must still be refused by recovery and verify with the version error, and new ones replay. → Task 10: the version test, and the determinism property with the new `CATALOG`.

---

### Task 1: The view fields and a server view for every new path

Branch `feat/blackjack-wave1-views`. Owners, in commit order: `engine-coder`, `qa-tester`, `frontend`.

What a person gets: nothing visible; the table tasks get the fields and the fixtures.

**Files:**
- `engine-coder`:
  - `backend/app/engine/blackjack/rules.py` (`view`, `_render_seat`, `_render_last_round`), `backend/app/engine/blackjack/cards.py` (`joker_values`), `backend/app/engine/blackjack/state.py` (`RoundResult.win_multiplier`);
  - `backend/scripts/blackjack_view_fixtures.py` and the regenerated `frontend/src/games/blackjack/fixtures/views.json`;
  - tests in `backend/tests/unit/engine/test_blackjack_wave1.py` and `backend/tests/unit/engine/test_blackjack_view_fixtures.py`.
- `qa-tester`: `backend/tests/adversarial/test_hidden_info.py`.
- `frontend`: `frontend/src/net/protocol.ts`, and the typed `HandView`, `HandOutcomeView` and `BlackjackView` literals the new fields break.

**Interfaces:**
- `joker_values(cards: Sequence[str], target: int) -> list[int]` in `cards.py`: one value per joker in `cards`, in order, each 1 to 11, so that `sum(points of the rest, aces as hand_total counts them) + sum(values) == hand_total(cards, target)[0]`. The first joker takes as much as fits; with the hand bust even at 1, every joker reads 1.
- Seat hands (`_render_seat`) gain:
  - `joker_values: list[int]` (empty without a joker);
  - `five_card: bool`: the hand stood on its 5th card at or under the target under `blackjack.five_card_pays`;
  - `refund: int`: `bet // 2` once `surrendered`, else 0.
- `last_round` gains `win_multiplier: int` (1, or 2 under gala), and its hands gain `joker_values` and `refund`. The outcomes `"surrender"` and `"five_card"` already exist.
- `dealer.hole_shown: "all" | "you" | None`: `"all"` when `ALL_SEATS` is in `blackjack.hole_visible`; `"you"` when only the viewing seat is; else `None` (always `None` for a spectator unless `"all"`).
- Fixture scenarios (built on `BlackjackRules(WAVE1_CATALOG)`, each named in `SCENARIOS` with its line):
  - `gala_activation`, `gala_win` (my 20 against 18, +2 × bet), `gala_blackjack` (3:1);
  - `flag_activation`, `flag_me` (I surrender a 16 against a ten), `flag_bot` (a bot surrenders), `flag_and_five` (two rules share the third arc);
  - `free_activation`, `free_split_differ` (my K-7 splits), `free_split_four` (8-8, then 8-8 again, then once more: four hands, played to the end), `free_split_middle` (hand 2 of 3 splits);
  - `face_up_all`, `face_up_mine`, `face_up_other` (another seat played it: my view hides it);
  - `five_activation`, `five_cards` (2-3-4-2-5 stands and wins), `five_cards_ends_round` (my five is the round's last action);
  - `joker_activation`, `joker_dealt` (a joker and a 5 at the deal, then a 9: values 11, then 7), `joker_bot` (a bot's joker), `joker_natural` (joker and a ten).
- `protocol.ts`: `Outcome` adds `'surrender' | 'five_card'`; `BlackjackActionKind` adds `'surrender'`; `HandView` adds `surrendered`, `joker_values`, `five_card`, `refund`; `HandOutcomeView` adds `joker_values`, `refund`; `LastRound` adds `win_multiplier`; `dealer` adds `hole_shown`; `you` adds `card_choices` if missing.

- [ ] **Step 1: Write the failing engine tests** in `test_blackjack_wave1.py`:
  - `test_joker_values_fill_to_the_total`: `["**", "5C"]` at 21 gives `[11]`; `["**", "5C", "9H"]` gives `[7]`; `["**", "KH", "QH"]` gives `[1]`; `["**", "AH", "9C"]` gives the value that makes 21 with the ace as `hand_total` counts it.
  - `test_view_says_the_joker_value_per_hand`, `test_view_marks_a_five_card_stand`, `test_view_gives_a_surrender_refund` (bet 15 refunds 7), `test_last_round_carries_the_win_multiplier` (gala 2, else 1).
  - `test_hole_shown_all_you_and_none`: drawn Carta virada gives `"all"` to every seat and a spectator; played by seat 2 gives `"you"` to seat 2 and `None` to the others.
- [ ] **Step 2: Write the failing fixture test:** every new scenario exists in `views.json`, and the committed file equals the generated one.
- [ ] **Step 3: Write the failing adversarial test** `test_face_up_from_a_hand_never_reaches_another_seat`: for every seat but the owner, `dealer.cards` has one card, `hidden == 1` and `hole_shown is None`, before the dealer plays.
- [ ] **Step 4: Run** them. Expected: FAIL.
- [ ] **Step 5: Implement** the interfaces; run `uv run python scripts/blackjack_view_fixtures.py`.
- [ ] **Step 6: Frontend types:** the protocol fields and the literals; `npm run typecheck && npm test`.
- [ ] **Step 7: Run** the backend gate. The determinism property and today's fixtures must not change.
- [ ] **Step 8: Commit** `feat(blackjack): the view fields and fixtures for the wave 1 cards on the table`.

### Task 2: The kit's card atlas grows: ten chaos faces, the joker by value, the frosted back

Branch `feat/kit-wave1-atlas`. Owner: `frontend`.

What a person gets: nothing visible yet in the 21; the poker stays identical.

**Files:** `frontend/src/games/kit/render/art.ts`, `frontend/src/games/kit/render/shaders.ts`, `frontend/src/games/kit/render/Renderer.ts`; tests `kit/render/art.test.ts`, `kit/render/Renderer.test.ts`.

**Interfaces:**
- `ATLAS` becomes `{ cw: 320, ch: 448, cols: 12, rows: 8 }`; the shader's `vec2(8., 8.)` card grid follows `ATLAS` (one uniform or a constant written from it). Cells 0–54 keep their meaning; the game's chaos faces take 55–64 (up to ten); `jokerCell(v: number): number` gives the joker of value 1–11 at 65–75 (the 21 only paints them, `paintArt({ jokers: true })`); 76–95 stay free (F4's upgraded back takes one).
- `ChaosFigure` adds `'coupe' | 'flag' | 'blade' | 'mirror' | 'fan' | 'jester'`, painted as the mockup's `chaosFace` draws them (`art.js`, the six `CHAOS21X` faces).
- The joker's face (`joker21Face` and `jester` in the mockup): chaos-ink stock, the value in mint as the jumbo index with a gold C under it, half the deco jester in gold frames.
- **The frosted back:** on a face-down card under `topDown`, `burn > 0` mixes in the mockup's glass (dark green, frost, the face's ink in mint showing through, sampled from the card's own cell). The poker never sets `topDown`, so its cards are untouched.

- [ ] **Step 1: Write the failing tests:** `jokerCell(1) === 65`, `jokerCell(11) === 75`; ten chaos ids map to 55–64 and an eleventh throws; the atlas canvas is 12 × 320 wide; the frosted branch exists only under `topDown` (the shader source test the kit already has for `topDown`'s other branches).
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement**, porting the mockup's `art.js` diff and `render.js`'s frosted branch.
- [ ] **Step 4: Prove the poker identical** (the constraint's three checks).
- [ ] **Step 5: Run** the frontend gate.
- [ ] **Step 6: Commit** `feat(kit): a 12 x 8 card atlas with ten chaos faces, the joker by value and the frosted back`.

### Task 3: The kit's new objects: the bucket, the flag, the blade, the mirror, the bell

Branch `feat/kit-wave1-objects`. Owner: `frontend`.

**Files:** `frontend/src/games/kit/render/mesh.ts`, `frontend/src/games/kit/render/shaders.ts`, `frontend/src/games/kit/render/Renderer.ts`; tests `kit/render/mesh.test.ts`, `kit/render/Renderer.test.ts`.

**Interfaces:**
- `MAT` adds `silk: 28`, `mirror: 29`, `crushed: 34`, with their shader branches from the mockup's `render.js` (silk uses both faces' normals so the cloth never renders grey from below; the mirror is the room's reflection with a mint tint; crushed ice).
- Meshes, ported from the mockup's `mesh.js`: `bucketMesh()` (brass lathe, crushed ice disc, ring handles, the bottle with its foil), `flagStaffMesh()`, `flagClothMesh(phase)` for six phases, `bladeMesh()`, `mirrorMesh()`, `bellMesh()`. The renderer registers them as `bucket`, `flagStaff`, `flagCloth0`–`flagCloth5`, `blade`, `mirror` and `bell`. No `twoSided` duplicate triangles (they z-fight).

- [ ] **Step 1: Write the failing tests:** each mesh builds with finite positions and normals and a bounding box of the mockup's size (± 5%); the six cloth phases share a vertex count; the renderer registers every name.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Prove the poker identical.**
- [ ] **Step 5: Run** the frontend gate.
- [ ] **Step 6: Commit** `feat(kit): the champagne bucket, the white flag, the blade, the peek mirror and the bell`.

### Task 4: The felt's third arc, my circle's marks and the six cards' words

Branch `feat/blackjack-third-arc`. Owner: `frontend`.

What a person gets: on the phone, the felt keeps room for a third arc; an event's rule burns into it in mint; Gala reprints the first arc; my circle shows the gala ring, the cut line, the small circles and the five dots; the cartouche and the pill name the six cards.

**Files:**
- `frontend/src/games/blackjack/scene/layout.ts`: `extraY = mintY + lerp2(20, 27)`, the others' zone from `extraY + lerp2(8, 28)`, the third `Arc` (`r` 7.2, `size` `lerp2(0.16, 0.2)`), the object spots (`bucket`, `mirror`, `bell`, `flag`, `blade`), `mini` (three spots, `miniR` 0.2), `row`, `turnMini`;
- `scene/print.ts`: `printLines` returns three lines; `paintPrint` draws three arcs (an empty line draws nothing) and my circle's marks;
- `scene/model.ts`: `EVENT` and `CHAOS_IDS` add the six ids; `TableModel.rules: { gala: boolean; surrender: boolean; freeSplit: boolean; five: boolean; faceUp: 'all' | 'you' | null; joker: boolean }` and `TableModel.marks: { extraHands: number; fiveLit: number }`;
- `scene/place.ts` (`layoutWorld`: three more piles for the small circles, after the second pile), `scene/BlackjackScene.ts` (`setPrint` with three lines and the marks), `scene/chaos.ts` (`boundary` reprints for gala, flag, free and five);
- `blackjack/words.ts`, `frontend/src/i18n/pt-BR.json`, `frontend/src/i18n/en.json`: the print lines and the cartouche's short lines;
- tests: `scene/layout.test.ts`, `scene/print.test.ts`, `scene/fit.test.ts`, `words.test.ts`.

**Interfaces:**
- `printLines(target, threshold, drunk, rules, words): [PrintLine, PrintLine, PrintLine]`. The third line, per active rule: gala "VITÓRIA PAGA 2 PARA 1" / "VITÓRIA 2 PARA 1", flag "RENDIÇÃO: METADE DE VOLTA" / "RENDIÇÃO", free split "DIVIDE QUAISQUER DUAS · ATÉ 4 MÃOS" / "DIVISÃO LIVRE", five "5 CARTAS SEM ESTOURAR VENCEM" / "5 CARTAS VENCEM": one rule takes its long line, two their short lines joined by " · " (the engine allows at most two active). Gala turns the first line mint: "BLACKJACK PAGA 3 PARA 1", or "19 EM DUAS PAGA 3 PARA 1" at 19; at 25 the first line stays "ALVO 25 · SEM BLACKJACK".
- `paintPrint(lines, c, words, rules, marks)`: the gala's mint ring (`ring + 0.09`, line 0.03), the dashed line (0.07 on, 0.06 off, 0.025 wide), a double mint ring per extra hand at `mini[k]`, five dots (lit or ringed) at `PI/2 + (k − 2)·0.34` and `ring − 0.17` from my circle's centre.
- A change of `marks` alone repaints the print with no burn; a new small circle burns in (0.9 s); a change of `rules` burns as today.

- [ ] **Step 1: Write the failing tests:** the layout's values at 390 × 633 and 390 × 844 (third arc's lowest point 244 / 363 px, zone top 248 / 387, stage top 262 / 401); `printLines` for each rule, for two rules, and for gala at 21, 19 and 25; the fit test with six seats at 390 × 633 still has nothing touching; every new word exists in both languages.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Screenshots** of `flag_and_five` and `gala_activation` beside the mockup's `C-twoNew` and `C-gala`.
- [ ] **Step 5: Run** the frontend gate and the E2E.
- [ ] **Step 6: Commit** `feat(blackjack): the felt's third arc and my circle's chaos marks`.

### Task 5: Rodada de gala and Regra dos cinco

Branch `feat/blackjack-gala-five`. Owner: `frontend`.

What a person gets: Gala's bucket, lamp and two-stack pay; the five dots lighting card by card, the fan and the "5 cartas" stamp.

**Files:** `scene/chaos.ts` (the objects enter and leave at the boundary), `scene/BlackjackScene.ts` (`objects` state: bucket, flag, flagLift, flagWave, blade, bladeAt, mirror, bell, bellSwing; the lamp's tint), `scene/build.ts` (`waveObjects` draws, mint light under each at 0.26), `scene/ladder.ts` (`payAndCollect`'s second stack when `last_round.win_multiplier > 1`), `scene/place.ts` (`myPoses`' fan when my one hand has `five_card`), `scene/stage.ts` (the five-card staging after a hit), `scene/labels.ts` (plates and tags "5 cartas · 19"); tests `scene/ladder.test.ts`, `scene/sync.test.ts`, `scene/snap.test.ts`.

**Interfaces:**
- Gala starts: the bucket grows (0.7 s, `back.out`), a snap and a sparkle, a mint burst; the lamp tints toward (1.0, 0.8, 0.5); it ends shrinking (0.5 s) and the lamp returns to (1.0, 0.86, 0.66).
- The pay: `second = floor(pay / 2)` of the rung's chips (a visual split of the view's delta, not a rule) flies from the bank 0.55 s after the first, on a 1.2 times higher arc, with mint sparks and a clack.
- Five: each card dealt to my hand in play repaints the dots; a hand whose `five_card` turns true fans (0.45 s), shines mint card by card (0.07 s apart, rising ticks), and "5 cartas" lands (0.7, hold 1.1 s, ripple) with a chord. A bot's five says "5 cartas · 19" on its tag.

- [ ] **Step 1: Write the failing tests:** `gala_win` stages two pays and the balance ends at the view's chips; `gala_activation` brings the bucket and the lamp's tint, and the next boundary takes them away; `five_cards` fans and stamps; `five_cards_ends_round` still fans and stamps, then settles (Review Focus 1); reduced motion lands every step at once.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Screenshots** beside `C-gala`, `L-gala` and `C-five`.
- [ ] **Step 5: Run** the frontend gate and the E2E.
- [ ] **Step 6: Commit** `feat(blackjack): Rodada de gala and Regra dos cinco on the table`.

### Task 6: Bandeira branca

Branch `feat/blackjack-white-flag`. Owner: `frontend`.

What a person gets: the flag by my circle, the ivory Render plate, the tap on the flag and the casino line as shortcuts, my surrender and a bot's staged.

**Files:** `scene/chaos.ts` (the flag enters waving and leaves), `scene/build.ts` (the flag's staff and cloth frame), `scene/stage.ts` (`surrender(place, hand)`), `scene/sync.ts` (a hand's `surrendered` turning true stages it; the pill steps left while the flag stands), `scene/ladder.ts` (a `"surrender"` outcome plays no rung), `scene/gestures.ts` (`SignalKind` adds `'surrender'`: a tap within 30 px of the flag, and the line from my circle over 50 px across and under 18 px up or down, with the label "Render"), `hud/Bar.tsx` and `hud/bj.css` (the ivory plate, shown only while `surrender` is legal), `BlackjackEngineTable.tsx` (sends `{ kind: 'surrender' }`), `scene/labels.ts` (`myLines`: "Aposta 100" / "Rendeu"); i18n; tests `scene/gestures.test.ts`, `scene/sync.test.ts`, `BlackjackEngineTable.test.tsx`.

**Interfaces:**
- My surrender: the flag lifts (35% larger, 0.3 s, `back.out`) and waves 1.8 s; my cards turn down (0.32 s), slide to the box's near corner (`box left + 0.45`, `box bottom + 0.32`) at 0.9 and fade; `bet − refund` flies to the bank, `refund` to my balance, which counts up; "Rendeu" lands quietly (0.55, hold 0.9 s); the cartouche's line says "Rendeu: {{refund}} de volta".
- A bot's: tag "Rende", its cards to the middle stage (0.4 s), hold 0.45 s, then down to the same corner; tag "Rendeu · {{refund}} de volta"; two chips to its medallion, two to the bank.
- My balance shows my chips less the bets still in play; a surrendered hand holds nothing once its chips have moved.

- [ ] **Step 1: Write the failing tests:** the Render plate shows only while legal and sends `surrender`; the flag tap and the line send it only while legal (a line that began before it was legal does not count); `flag_me` and `flag_bot` stage as above and end equal to the view; `stages my surrender and the settlement from one view` (Review Focus 1); the pill's right edge is 86 px while the flag stands.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Screenshots** beside `C-flag`, `C-flagMe` and `C-flagBot`.
- [ ] **Step 5: Run** the frontend gate and the E2E.
- [ ] **Step 6: Commit** `feat(blackjack): Bandeira branca on the table`.

### Task 7: Divisão livre, up to four hands

Branch `feat/blackjack-free-split`. Owner: `frontend`.

What a person gets: the blade, the cut line, a split of any two cards with a spark when they differ, up to four hands of mine with a small circle each, and a bot's free split.

**Files:** `scene/chaos.ts` (the blade leaves the shoe and lies down), `scene/build.ts` (the blade at rest or in flight), `scene/stage.ts` (`split` of hand `h` into `h` and `h + 1`; the blade parts the cards; the small circle burns in and the stack slides into it), `scene/place.ts` (`manyPoses` and `rowSlots` for three or four hands; plates `Mão N · 18` at 0.6; each hand keeps its pile), `scene/sync.ts` (the split hand is the one at the old `turn.hand`; the next hand slides down as the finished one rises), `scene/labels.ts` (`myLines`: "Mão 2 de 4 · 15"; a bot's tag "Divide livre"), `hud/` (the pill above the small circles, `turnMini`); tests `scene/fit.test.ts`, `scene/sync.test.ts`, `scene/snap.test.ts`, `scene/bets.test.ts`.

**Interfaces:**
- The blade's flight: home → the gap between the two cards (0.42 s, lifting 0.25, turning across), a shove and a clack; when the two ranks differ, a mint spark burst; home again after 0.5 s (0.45 s).
- My hands: one hand is today's; two lie as today's split; three or four use `manyPoses`. The small circles burn away at the sweep.

- [ ] **Step 1: Write the failing tests:** `free_split_differ` sparks, `free_split_four` ends with four hands in their places and four piles; `a split of a middle hand keeps each hand's chips in its own circle` (Review Focus 4, `free_split_middle`); the fit test with four hands of four cards at 390 × 633 touches nothing (Review Focus 2); the balance line names the hand in play.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Screenshots** beside `C-free` and `C-free4`.
- [ ] **Step 5: Run** the frontend gate and the E2E.
- [ ] **Step 6: Commit** `feat(blackjack): Divisão livre on the table, up to four hands`.

### Task 8: Carta virada and Curinga

Branch `feat/blackjack-face-up-joker`. Owner: `frontend`.

What a person gets: the hole card open with a mint rim, or frosted for my eyes only; the peek mirror; the joker with its trail, its bell and its clicking index.

**Files:** `scene/model.ts` (`rules.faceUp` from `dealer.hole_shown`; a hand's joker values), `scene/place.ts` (`dealerPose`: the hole card face up for `'all'`; `cardOf`: the joker's cell from its value), `scene/stage.ts` (the deal: the open hole card shines, the frosted one bursts and the cartouche says "Só você vê a carta escondida"; no peek bend for `'all'`; on the dealer's turn the glass clears, then the card turns; the joker leaves the shoe slower and higher with a mint trail and the bell; `jokerSync` clicks the index 0.06 s a step after each card), `scene/chaos.ts` (the mirror and the bell enter and leave), `scene/build.ts` (mirror, bell and its swing); i18n; tests `scene/sync.test.ts`, `scene/snap.test.ts`, `scene/build.test.ts` (new if missing).

**Interfaces:**
- The frosted hole card is a face-down card whose cell is its face's, with `burn` 1 and `mint` 0.8 under `topDown`. It exists only in my own frame, when `hole_shown === 'you'`.
- The joker's index starts at 11 at the deal and steps to each new `joker_values` entry; a snap shows the value at once.

- [ ] **Step 1: Write the failing tests:** `face_up_all` lays the hole card face up with mint and no peek; `face_up_mine` lays it face down, frosted, with its face cell; `face_up_other` lays an ordinary back; `the frosted hole card keeps its face out of other seats' frames` (Review Focus 3: a frame built for another seat's view holds no cell of the hole card's face); `joker_dealt` shows 11 at the deal, then clicks down to 7 one step at a time after the 9; `joker_natural` signs as a blackjack.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Screenshots** beside `C-faceup`, `C-faceupMine` and `C-joker`.
- [ ] **Step 5: Run** the frontend gate and the E2E.
- [ ] **Step 6: Commit** `feat(blackjack): Carta virada and the Curinga on the table`.

### Task 9: The desktop's DOM 21 plays the six cards

Branch `feat/blackjack-dom-wave1`. Owner: `frontend`.

What a person gets: on the desktop (and a phone without WebGL 2), the Render button, the joker's face with its value, the words for a surrender and a five-card win, up to four hands, and the open hole card.

**Files:** `frontend/src/games/blackjack/BlackjackTable.tsx` (`ACTION_ORDER` adds `surrender`; four hands wrap), `frontend/src/design/PlayingCard.tsx` (the `**` code draws a joker face: chaos ink, the value from a new `jokerValue` prop in mint), `frontend/src/rewards/reveal.ts` and `frontend/src/rewards/detect.ts` (a `five_card` outcome counts as a win; a `surrender` as neither a win nor a loss sound), i18n (`blackjack.surrender`, `blackjack.outcome.surrender`, `blackjack.outcome.five_card`); tests `BlackjackTable.test.tsx`, `design/PlayingCard.test.tsx`, `rewards/*.test.ts`.

- [ ] **Step 1: Write the failing tests:** the Render button shows only with `surrender` legal and sends it; a `**` card renders with its value and an accessible name ("Curinga, vale 7"); a surrendered hand reads "Rendeu"; a five-card hand reads "5 cartas"; four hands render.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the frontend gate and `npx playwright test e2e/blackjack*.spec.ts` (the desktop project).
- [ ] **Step 5: Commit** `feat(blackjack): the desktop table plays the wave 1 cards`.

### Task 10: The flip: the six cards in every 21 room, RULES_VERSION 8

Branch `feat/blackjack-wave1-live`. Owners, in commit order: `engine-coder`, `platform-coder`, `frontend`, `qa-tester`.

What a person gets: the six cards drawn and dealt in every 21 room, ten boxes in "Escolhidas a dedo", and the bots playing and answering them.

**Files:**
- `engine-coder`: `backend/app/engine/catalog.py` (`CATALOG` adds `*WAVE1_BLACKJACK_CARDS`), `backend/app/engine/version.py` (`RULES_VERSION = 8`, its comment line "8: the 21's wave 1 cards join the rooms' catalog"), `backend/tests/property/test_every_room_setting.py` (each new card chosen alone, and the six together, played to the end with bots), the fixtures regenerated if the pool changed them;
- `platform-coder`: `backend/tests/integration/test_rules_version.py` (`== 8`), and the catalog API test (ten 21 cards);
- `frontend`: `games/RoomConfigForm.test.tsx` (ten boxes for the 21), the dev fixture player's list;
- `qa-tester`: `frontend/e2e/blackjack-wave1.spec.ts` (new).

**Interfaces:** none new. Version 7 matches are refused by recovery and verify as every bump does.

- [ ] **Step 1: Write the failing tests:** the version, the catalog's ten 21 ids with 5 common, 4 rare and 1 legendary between `CATALOG`'s 21 cards; each room setting; ten boxes.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement the flip.**
- [ ] **Step 4: Write the E2E** (`blackjack-wave1.spec.ts`):
  - on a routed WebSocket with the engine's fixtures (the 21 plan's decision 12), on the phone table (`PW_GPU`): I play Rodada de gala from the hand and the table sends `play_card`; under Bandeira branca, Render sends `surrender`; under Divisão livre, a K-7 Dividir sends `split`;
  - on the real stack, desktop and phone: a 21 room in chosen mode with the six new cards plays to the end with bots, no console error, no side scroll at 360 × 740.
- [ ] **Step 5: Run** the full gate, the slow rooms marker and the whole E2E.
- [ ] **Step 6: Commit** `feat(blackjack): the wave 1 cards in every 21 room (rules version 8)`.

---

## After this plan

1. The owner plays the 21 with the six cards on the phone.
2. The poker's table plan: its grill and mockups first (wave 1 spec §5), then its flip (`RULES_VERSION` 9).
3. The chess's table plan, the same way.
4. The F4 plan, which also builds the upgraded cards' look from the mockup's "Melhoradas" group.
