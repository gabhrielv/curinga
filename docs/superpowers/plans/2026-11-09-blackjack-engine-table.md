# The 21 on the Engine Table, Phone Only (Tasks 1–9)

> **For agentic workers:** REQUIRED SUB-SKILL: inline execution (superpowers:executing-plans), as the owner chose for the poker's part 2 (27/10/2026). One session implements every task, and one fresh review covers the whole range at the end. Steps use checkbox (`- [ ]`) syntax for tracking. Use the skills that fit your role (your `.claude/agents/<role>.md` lists them):
> - TDD, verification before completion and systematic debugging;
> - for motion, `game-feel` and the `gsap-*` skills;
> - for the finish review, `impeccable`.

**Goal:** On the phone, the 21 room plays on the approved engine table, "Os círculos impressos", taken from the `21-motor` mockup:
- the poker's WebGL kit, seen straight from above;
- the rule printed on the felt, which burns and reprints in mint when an event changes it;
- the crupiê's box, plate, dial and shoe;
- the others turned at the screen's sides;
- my big hand, my circle and the chip tray;
- every action and chaos event staged as matter and light;
- my wins on the new ladder.

The desktop keeps today's `BlackjackTable.tsx` until after F7, and so does a phone without WebGL 2.

**Architecture:**
- The poker's engine code that is not about poker moves to a shared kit, `frontend/src/games/kit/`, with no change to the poker. That covers the renderer, the art, the meshes, the world's objects, the chip piles, the effects and the sound.
- The 21's look enters the kit as options that the poker leaves off.
- The 21's table is a new scene under `frontend/src/games/blackjack/{scene,hud}`, split the way the poker's is:
  - the kit's renderer draws a `Frame`;
  - a `BlackjackScene` owns the world, its timelines and its sound;
  - a `TableController` turns each server view into staging.
- The scene never decides a rule. React draws only the DOM layer over the canvas: the cartouche, the corner, the bar, the pick panel, the key targets and the live region.
- One engine task comes first. It covers the spec's two rule changes and the split curse fix, the four view fields the staging needs, and a real server view for every path the table stages. Every scene test runs on those views.

**Tech Stack:** WebGL 2 (our own engine, no 3D library), GSAP 3, React 19, TypeScript, Vitest, Playwright 1.63 · Python 3.12, pytest, mypy strict for Task 1.

**Spec:** `docs/superpowers/specs/2026-11-09-blackjack-engine-table-design.md` (all of it), plus `DESIGN.md` §6 ("Matter and light") and §12 ("Mesa de 21 (celular)").

The approved look and behaviour is the local mockup `.superpowers/brainstorm/21-motor/`, published as https://claude.ai/artifact/CdebbqcsGWPgc125iG2zuS. Scenes open with `?scene=<name>` (the list is in `scenes21.js`). The folder is ignored by git and exists only in the main checkout, so read it there; worktrees do not have it. Its engine files are copies of `../poker-motor/`'s, so `diff ../poker-motor/render.js render.js` (and the same for `art.js`, `mesh.js` and `scene.js`) shows exactly what the 21 changed in the kit.

Mapping:

| Spec delivery (§8) | Tasks |
|---|---|
| 1 | Task 1 |
| 2 | Tasks 2 and 3 |
| 3 | Task 4 |
| 4 | Task 5 |
| 5 | Task 6 |
| 6 | Task 7 |
| 7 | Task 8 |
| 8 | Task 9 |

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
  - E2E, from Task 7 on: `npx playwright test` (the 21 still on today's table in both projects) and `PW_GPU=1 npx playwright test` against the dev servers, on this machine's GPU.
  - Read the full diff as a reviewer before pushing.
- **No tests in the no-GPU mode** (owner, 27/10/2026), as for the poker. CI keeps `--disable-3d-apis`, so there the phone has no WebGL 2 and plays the 21 on today's table (spec §5.1). The engine table's E2E specs skip without `PW_GPU`.
- **Never two Playwright runs at once** on this machine. That covers the E2E, the screenshot scripts and the frame-time script.
- **Screenshots for every UI task (3 to 8).**
  - Take them from the dev fixture player (decision 9) at 390 × 633, 390 × 844 and 412 × 915 (`isMobile`, device scale 3).
  - Attach each one next to the mockup's same scene at the same size, plus a frame of each effect the task adds, taken at its moment.
  - Fix what they show before review.
  - **390 × 633 is the owner's own browser:** check it first.
- **File ownership** (`.claude/agents/*.md`):
  - `engine-coder` writes `backend/app/engine/**`, `backend/tests/unit/engine/**`, `backend/tests/property/**` and, for this plan, `backend/scripts/**`. The generated `frontend/src/games/blackjack/fixtures/views.json` belongs with its script.
  - `frontend` writes `frontend/**` except `frontend/e2e/**` and `frontend/playwright.config.ts`. That includes `frontend/scripts/**`.
  - `platform-coder` writes `backend/tests/integration/**`. Task 1 touches one line there.
  - `qa-tester` writes `frontend/e2e/**`, `frontend/playwright.config.ts` and `backend/tests/adversarial/**`.
- **Server-authoritative:**
  - The scene evaluates no hand and decides no rule.
  - Totals come from `hands[].total` and `soft`. A soft hand reads "18/8", where 8 = total − 10: that is the mockup's label (`bj.js` `label`), not the DOM table's `18*`, and the slash drops when the total is the target (21 reads "21", not "21/11"). Outcomes come from `last_round`, the peek from `dealer.peeked`, the cursed card from `cursed_at`, and the printed rule from `target`, `dealer_threshold` and the active events.
  - What I may do comes from `you.legal`, `you.bet_limits` and `you.playable_cards`.
  - The dealer's hole card stays face down until the view gives its face.
- **Port, don't redesign.** Every look and timing comes from the mockup. Where the mockup and the spec disagree, the spec wins. One example: the mockup peeks only under an Ace or a ten; the table peeks when `dealer.peeked` says so.
- **The poker stays identical.** Tasks 2 and 3 touch code the poker runs. Each one compares the poker before and after:
  - every poker unit test;
  - `PW_GPU=1 npx playwright test e2e/poker*.spec.ts`;
  - a pixel diff of `/dev/poker` frames at 1440 × 900 and 390 × 844, with at most 0.1% of pixels off by more than 2 levels.
- **Reference sizes** (spec §5.2): 390 × 633, 390 × 844 and 412 × 915. The E2E also checks 360 × 740 for side scroll.
- **Light:** no screen flash, ever. Bloom is only a short edge glint, and nothing whites out, which from straight above means capping the lamp on flat faces (Task 3).
- **Reduced motion** (`prefers-reduced-motion` or the app setting):
  - no shake, zoom, chip rain or gold leaf;
  - numbers and names land at once;
  - the felt print swaps instead of burning;
  - every staging still ends with the table equal to the view.

## Implementation decisions

1. **The port.** Each mockup module goes to one place. Production code is TypeScript (strict) with no globals: the mockup's `W`, `G`, `T` and `UI` become fields of `BlackjackScene` and `TableController`.

   | Mockup (`21-motor/`) | Production | Task |
   |---|---|---|
   | `gl.js`, `mesh.js`, `art.js`, `render.js` (the poker's, already ported) | `games/kit/render/*`, moved from `games/poker/render/` | 2 |
   | `scene.js` (world objects, piles, flyers, particles, stamps, leaves, shake) | `games/kit/scene/{world,piles,effects}.ts`, moved from `games/poker/scene/` | 2 |
   | `audio.js` | `games/kit/audio.ts`, moved from `games/poker/audio.ts` | 2 |
   | the 21's diff to `render.js`, `art.js` and `scene.js` | options in `games/kit/render/*` and `kit/scene/effects.ts` | 3 |
   | `table21.js`: `compose` | `blackjack/scene/layout.ts` | 4 |
   | `table21.js`: `printFelt`, `arcPoints`, and `bj.js`'s `printLines` (the wording only) | `blackjack/scene/print.ts` | 4 |
   | `table21.js`: `plate`, `dial`, `drawLabels` | `blackjack/scene/labels.ts` | 4 |
   | `table21.js`: the poses, `cardItem`, `flyerItems`, `buildFrame` | `blackjack/scene/place.ts`, `blackjack/scene/build.ts` | 4 |
   | `play21.js`: deal, peek, turns, double, split, bust, insurance, dealer, settle, sweep | `blackjack/scene/stage.ts` | 5 |
   | `play21.js`: boundary, reprint, events, dial, cards to the cartouche, bot plays, Draft | `blackjack/scene/chaos.ts` | 5 |
   | `play21.js`: `myWin`, `myLose`, `myPush`, `curseToll`, `bothHands`, `streakLayer` | `blackjack/scene/ladder.ts` | 6 |
   | `play21.js`: `endMatch`, `awardStake` | `blackjack/scene/ceremony.ts` | 6 |
   | `play21.js`: the HUD, the bar, the pick panel, bet tray taps, Repetir, Limpar | `blackjack/BlackjackEngineTable.tsx`, `blackjack/hud/*` | 7 |
   | `play21.js`: `onDown`, `onMove`, `onUp` (the table's signals) | `blackjack/scene/gestures.ts` | 8 |
   | `bj.js` (rules, bots), `scenes21.js`, the pause sheet | not ported: the server plays the match, and the fixtures replace the scenes | — |

   What the port leaves behind:
   - every local rule (`BJ.total`, `settle`, `rules`, `botDecide`, `botBet`);
   - `Math.random`: scene jitter uses `mulberry32` seeded by round and seat, so a re-render places the same chips and the same askew cards the same way;
   - the comp page, `stage.js` and `poker.js`, which the 21 mockup carries but does not run;
   - the mockup's rack mesh and half-moon table (`TABLE_HALF`), which are unused.
2. **The kit is a move, then options.**
   - Task 2 is a pure move with renames: `PokerRenderer` becomes `TableRenderer`, and the type `PokerSound` becomes `TableSound` (`audio.ts` keeps exporting `sound` and `sample`), with the poker importing them.
   - What the kit needs from the poker moves with it:
     - `pileAt`, the only thing the effects took from the poker's fit, goes from `poker/scene/fit.ts` into `kit/scene/piles.ts`;
     - `touching` and `Footprint` go into `kit/scene/fit.ts`;
     - `RendererLike` (`poker/scene/PokerScene.ts`) goes into `kit/scene/standin.ts`.
   - The art's chaos faces become a per-game parameter: `paintArt` takes the game's chaos ids and texts, and the poker passes its own `CHAOS_CARDS`.
   - An ESLint `no-restricted-imports` rule keeps `games/kit/**` from importing `games/poker/**` or `games/blackjack/**`.
   - Task 3 adds the 21's options. Each one is off by default, so the poker's frames stay the same:
     - `renderer.topDown` (the `uSpecK` cap, the brass hue clamp, the capped card and chip highlights, the lower card reflection, the squared dimming, the gold tint over 0.45);
     - `renderer.setPrint(canvas, rect, burn)` with `renderer.printMix`;
     - a negative card `burn` for the cursed scorch;
     - the art's `cardStyle: 'jumbo'`;
     - the SEGURO token, in a chip-atlas cell of its own (the mockup painted it over the poker's SB disc, which must not change), and the four `CHAOS21` faces;
     - the smoke's `mint` term. It already reads zero for the poker's smoke, so it needs no flag.
3. **Camera and world.**
   - The camera is orthographic at 90°, with `specK` 0.35.
   - The table is `{ a: 3.0, exp: 5 }`, its `b` = max(5.6, h / u / 2 − 0.5), where u is the screen's px per world unit.
   - The 21 fills the kit's `World` the way the mockup fills `W`: its own `geo` (my place first, then the others' places, then my second pile), `fixed`, and piles. The poker's layout, fit and seats stay in `games/poker`.
   - Height reads as size: `build.ts` scales a card or a flying chip by its height, as the mockup's `cardItem` and `flyerItems` overrides do.
4. **Seats round the U** (spec §5.3).
   - I sit at the foot. The others follow the play order after me: the left column bottom to top, then the right column top to bottom.
   - **Slots by count:**
     - 5 others: 3 left + 2 right;
     - 4 others: 2 + 2;
     - 3 others: 2 + 1;
     - 2 others: 1 + 1;
     - 1 other: 1 left.
   - Each place keeps the full table's height, from the top of the zone.
   - On a screen where 3 do not fit on the left, the first left seat sits beside the crupiê's box, and the box starts at x 146 px (mockup `besideBox`). With 6 seats this happens at every reference size; three fit under the arcs only from about 390 × 902.
   - The rule is only for a column of 3. Two or fewer on the left always sit under the arcs (they fit at 390 × 633), and the box keeps x 56.
5. **Which table** (spec §5.1). `RoomPage` renders `BlackjackEngineTable` when `useMedia(PHONE)` and `hasWebGL2()`; otherwise it renders `BlackjackTable`.
   - `PHONE` is the poker's query, moved to `design/phone.ts` so both tables import it.
   - `hasWebGL2()` probes once (a throwaway canvas, then `loseContext`) and caches the answer.
   - Turning the device swaps tables. The new one snaps to the current view and stages nothing old.
   - A WebGL context lost mid-match comes back as in the poker (kit `Renderer`, Review Focus 1). It never swaps tables.
6. **The controller** (`blackjack/scene/sync.ts`). It plays views in order and stages each difference:

   | From → to | Staging |
   |---|---|
   | `betting` → `playing` | the deal, card by card in play order; then the peek if `dealer.peeked` |
   | `playing`, a seat's hand changed | that seat's action: a hit, a double (the card sideways), a split, a bust, the insurance (the last card back to the shoe), or a stand. On a bot's turn each card it takes shows large on the middle stage (0.62 s, 0.8 s on a bust) and then goes to its column; a bot that stands shows nothing there; a bot that splits plays both hands side by side on the stage, then they go back to its column. |
   | `playing` → next `betting` (a new `last_round`) | 1. the last seat's last action, from its hand in the old view against `last_round`; 2. the hole card turning; 3. the dealer's draws from `last_round.dealer.cards`; 4. the others' results on their plates; 5. my ladder; 6. the curse toll; 7. the sweep; 8. the boundary; 9. bets open |
   | `betting` → next `betting` (a new `last_round`) | the round ended at the deal. That happens on the dealer's natural, and also when every hand stands at the deal (naturals, or two tens at target 19), and the engine plays the dealer in the same action. Stage the deal from `last_round`, the peek if `peeked`, the hole card turning (fast if `natural`), the dealer's draws, the settlement and the sweep |
   | the boundary (inside the rows above, or alone) | expired events leave and their print burns back to gold; new active events enter with their objects and the print burns to mint; `events.pending` updates the "Na próxima" pill; `insurance_uses` going up flies SEGURO tokens from the shoe; a new `draft.stake` stands in the crupiê's box |
   | `discarding` / `over` | the ceremony (Task 6), the stake flying to its winner (`draft_awards`), the discard fan (Task 7) |

   - **Backlog:** with more than 2 views waiting, or more than one `last_round` change in one view, it snaps to the newest view with no staging. The live region says the newest result.
   - **The bots' pace.** The server sends a bot view about every 0.7 s, but a bot's card holds about 1.3 s on the stage. So while a view waits, the stage hold shortens: the card flies straight to the column, and the stage stays only for the newest card. A row of bot actions then never builds a backlog that snaps.
   - **My turn waits at most 1.5 s, except for the deal and the peek.** When a queued view gives me a turn (`turn.seat` is me), everything before it plays at 4× speed. Whatever still runs at 1.5 s finishes at once.
     - The deal and the peek are the exception. They always play in full, at 4× at most, because in a 2-seat room I act first every round, and the cap would otherwise cut the peek.
   - **The bet and the discard do not cut the round's end.** In the 21 the view that settles a round also opens the next bet, and `discard_card` arrives with the match's last settlement. So for `bet` and `discard_card` these play in full, the way the poker holds the end of a hand I played (`poker/scene/sync.ts`, `holding`):
     - the dealer, the results and my rung;
     - the toll, the sweep and the boundary;
     - the ceremony.

     They fit in the 20 s window, and decision 8 sends the circle anyway. Only a backlog snaps.
   - **A tap on the table** while staging, when the decision is not mine and no panel is open, finishes the staging at once.
   - **Busy:** `staging(busy)` goes to `useRewardStore.setBusy`, so the room's victory screen waits for the ceremony.
   - **My streak** counts rounds in a row where my `last_round` delta was positive. A push neither adds nor resets; a loss resets. The controller keeps it across views, and a snap recomputes it from `last_round` only from then on.
7. **The felt print** (`print.ts`) is a pure function from `(target, threshold, drunk: 'hit_to_18' | 'stand_on_15' | null)` to two lines with their ink, drawn into a canvas the size of the print rect. Its wording is in i18n.
   - A change at a boundary calls `setPrint(canvas, rect, true)` and runs `printMix` 0 → 1 at the mockup's pace.
   - A snap, or reduced motion, calls `setPrint(canvas, rect, false)`.
8. **Bets.**
   - The chips in my circle are local until **Apostar N** sends `bet {amount}`. While they sit there, the balance shows my chips less the circle.
   - **Limpar**, or dragging the pile off the circle, returns them.
   - **Repetir** tosses chips up to `min(last_round` bet of mine, chips)` into the circle. It still waits for Apostar.
   - Turning the phone with chips in the circle sends them back to the balance. The other table starts its bet from zero (Review Focus 4).
   - A chip that would pass my chips does not leave the tray, and the cartouche's second line says "Saldo curto para essa ficha".
   - **The bet deadline** (spec §5.5): at `deadline − 1.5 s`, if the circle holds at least `bet_limits.min`, the table sends it.
     - The deadline is already on the phone's own clock: the server sends the seconds left, and `stores/room.ts` adds them to `Date.now()` on arrival. So no clock offset applies.
     - While the room is paused (`pausedAt` set), nothing is sent. On resume the new deadlines count again.
9. **The dev fixture player.** `/dev/blackjack` is a route registered only under `import.meta.env.DEV`, like `/dev/poker`.
   - It picks a fixture scenario and steps through its views on the real table. Size, reduced motion and the 390 × 633 frame are toggles.
   - It shows a hand-built frame in Task 3, a snapped view from Task 4, and the staging from Task 5.
   - It is used for the screenshots and the finish review.
10. **Sound** is the kit's `sound` and `sample`, unchanged. The mockup's `audio.js` is the poker's, and every `SFX.*` the 21 calls already exists there: knock, whoosh, ping, tick, chord, fanfare, streak, gong, cool, thud, clack, click, coin, stamp, bell, lens, sparkle, swell, leaf, flame and warn, plus the recorded card and chip samples.
11. **Words.** Every word the scene draws or says comes from i18n keys under `blackjack.table.*` (pt-BR and en), passed in as a `Words` object. The scene code has no Portuguese literals. The box and plate say "Crupiê"; rules and events say "dealer" (spec decision 3).
12. **E2E for the chaos hand without a seed hook.** A first match never has chaos cards in hand: they come only from a Draft won earlier in the room's series. So Task 9 covers the chaos hand on a routed WebSocket (`page.routeWebSocket`), as the poker's choices test does: it sends the engine's own fixture views and checks the intents the table sends. The real-stack E2E plays a whole match in `draft` mode.

## Review Focus

The spec implies these failure modes, but no main test exercises them. Each one names the test that pins it.

1. **A phone drops the WebGL context** (background tab, screen lock). The table must come back drawn, with the current round. → Task 2 keeps the poker's `rebuilds every GPU object after the context comes back`. Task 9 adds the E2E `the 21 table draws again after the browser drops its WebGL context`.
2. **A round ends in one view.** The dealer's whole play, every settlement and the boundary arrive at once, and the staging must still end equal to the view. → Task 5: `stages the dealer and the settlement from last_round and ends equal to the next round's view`.
3. **My turn arrives behind a long staging** (bots act every 0.1 s in CI), while the round's end must still play in full before the next bet. → Task 5: `gives me my turn within 1.5 s of the view that asks me, except for the deal and the peek` and `the round's end plays in full before the next bet, and a backlog still snaps`.
4. **Turning the phone mid-round.** The other table takes over at the current view, with no double staging and no lost bet in flight. → Task 7: `swaps tables when the phone turns, and the new one shows the current round`.
5. **A short phone with six seats, long names and a seven-digit balance.** Nothing touches and nothing scrolls sideways. → Task 4: the fit test at 390 × 633 with the full table. Task 9: E2E at 360 × 740.
6. **Chips in the circle when the bet time runs out.** → Task 7: `sends the bet in the circle 1.5 s before the bet deadline, nothing under the minimum, and nothing while paused`.

---

### Task 1: The rule changes, the view fields, and a server view for every path the table stages

Branch `feat/blackjack-rules-7-and-views`. Owners, in commit order: `engine-coder`, `platform-coder`, `qa-tester`, `frontend`.

What a person gets:
- a bet over 500 (only the stack limits it);
- no Dobrar or Dividir after the Seguro;
- a split cursed card still costs its toll;
- today's table keeps working.

The table tasks get real views for every path they stage.

**Files:**
- `engine-coder`:
  - `backend/app/engine/blackjack/state.py`: `BlackjackConfig.max_bet` leaves; `PlayerHand` gains `drew: bool = False`;
  - `backend/app/engine/blackjack/rules.py`:
    - the bet limit is the stack;
    - `_hit` and `_double` set `drew`;
    - `_split` keeps `cursed_at` on the hand that keeps the cursed card (index 0 of that hand);
    - `legal_actions` and the action checks refuse `double` and `split` once `drew`;
    - `view()` drops `max_bet`; `you.bet_limits.max` is the seat's chips;
    - hands render `cursed_at`;
    - `last_round` hands render `doubled`, `cursed_at` and `toll`;
    - `dealer` and `last_round.dealer` render `peeked`;
  - `backend/app/engine/blackjack/state.py`: `HandOutcome` gains `doubled`, `cursed_at` and `toll`; `RoundResult` gains `dealer_peeked`;
  - `backend/app/engine/version.py`: `RULES_VERSION = 7`, with its comment line;
  - `backend/scripts/blackjack_view_fixtures.py`, new, writing `frontend/src/games/blackjack/fixtures/views.json`;
  - tests in `backend/tests/unit/engine/test_blackjack_rules.py`, `backend/tests/unit/engine/test_blackjack_view_fixtures.py` (new), `backend/tests/property/test_blackjack_properties.py` and `backend/tests/property/test_every_room_setting.py`.
- `platform-coder`: `backend/tests/integration/test_rules_version.py:52`, from `== 6` to `== 7`, as every past bump did.
- `qa-tester`: `backend/tests/adversarial/test_hidden_info.py`.
- `frontend`:
  - `frontend/src/net/protocol.ts`: `max_bet` leaves `BlackjackView`; add `cursed_at`, `doubled`, `toll`, `peeked`;
  - `frontend/src/rewards/fixtures.ts` and `frontend/src/games/blackjack/BlackjackTable.tsx`: the cursed card burns at `cursed_at`, not at the last card;
  - the typed `BlackjackView` and `HandView` literals that the new fields break: `games/blackjack/BlackjackTable.test.tsx`, `games/blackjack/BlackjackTable.sound.test.tsx`, `pages/RoomPage.test.tsx` and `rewards/detect.test.ts`.

**Interfaces:**
- Produces:
  - `seats[].hands[].cursed_at: number | null` and `last_round.seats[].hands[].cursed_at: number | null`: the index in `cards` of the cursed card, public once dealt.
  - `last_round.seats[].hands[].doubled: boolean`.
  - `last_round.seats[].hands[].toll: number`: the extra bet the cursed card took from that hand (0, or the hand's bet), before the seat's delta is clamped to its chips.
  - `dealer.peeked: boolean` and `last_round.dealer.peeked: boolean`.
    - It is true from the deal on, when the upcard can make a natural with the round's target: an upcard worth v (an Ace is 11) with 2 ≤ target − v ≤ 11. With target 25 it is never true, because there is no natural.
    - It says nothing about whether the hole card makes the natural.
  - `you.bet_limits: { min: number; max: number }`, where `max` is the seat's chips.
  - Each scenario in `views.json`.

- [ ] **Step 1: Write the failing engine tests**
  - `test_a_bet_can_pass_500_up_to_the_stack`: with 1000 chips a bet of 600 is taken; 1001 is `ILLEGAL_ACTION`.
  - `test_insurance_does_not_give_back_double_or_split`:
    - a hand of 8-8 hits, busts with insurance pending, and uses it;
    - it is back to 2 cards and `legal_actions` has neither `double` nor `split`;
    - `apply` of `double` raises `ILLEGAL_ACTION`.
    - A voluntary use on a 3-card hand (no bust) does the same.
  - `test_the_view_says_where_the_cursed_card_is`: a hand dealt the cursed card as its 3rd has `cursed_at == 2` in `seats` and, after settlement, in `last_round`.
  - `test_last_round_says_which_hands_doubled`.
  - `test_the_dealer_peeks_only_when_its_upcard_can_make_a_natural`, parametrized:
    - target 21: A and every ten peek; 2–9 do not;
    - target 19: 8, 9, ten and A peek; 2–7 do not;
    - target 25: nothing peeks.
  - `test_a_split_cursed_card_keeps_its_toll`:
    - a cursed 8 at index 0 of an 8-8, then a split, leaves `cursed_at == 0` on the hand that kept it, and `None` on the other;
    - at settlement that hand's `toll` equals its bet.
  - `test_last_round_says_the_curse_toll`.
  - `test_a_split_hand_can_still_double` (a guard: it passes before the change too): an 8-8 splits, and each hand, given its second card, still has `double` in `legal_actions`.
- [ ] **Step 2: Run them and see them fail**
  Run: `uv run pytest tests/unit/engine/test_blackjack_rules.py -q -k "pass_500 or give_back or cursed_card_is or which_hands_doubled or peeks_only or split_cursed or curse_toll"`.
  Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `drew` is set only in `_hit` and `_double`: a card I ask for. A split hand's second card is dealt, not drawn, so it does not set `drew`. The insurance's removal keeps it.
  - Split hands start with `drew = False`. They can still double, and they still never split again, because of the one-split rule. `test_a_split_hand_can_still_double` pins this (nothing on `main` does).
- [ ] **Step 4: The adversarial tests (`qa-tester`)**
  - `test_cursed_at_appears_only_once_the_card_is_dealt`: before the cursed card leaves the shoe, no view has a non-null `cursed_at`, and nothing in any view says where it sits in the shoe.
  - `test_peeked_depends_only_on_the_upcard_and_the_target`. A natural settles inside the last bettor's action, so no view shows a natural deal before settlement. The test does two things:
    - two playing-phase deals with the same upcard and different hole cards (neither a natural) give the same `dealer` in every seat's view;
    - over random seeds and targets, `peeked` equals a function of `(dealer.cards[0], target)` alone.
- [ ] **Step 5: The fixture scenarios.** `blackjack_view_fixtures.py` needs pinned states.
  - Add a helper `deal(seats: int, me: int, shoe: str, bets: Sequence[int], chips: Sequence[int] | None = None, events: Sequence[ActiveEvent] = (), pending: Sequence[ActiveEvent] = (), hands: Sequence[Sequence[str]] = ()) -> Game`:
    - it pins the shoe order, the stacks and my chaos hand;
    - it builds the scheduler's `active` and `pending` directly, as `test_hidden_info.py` does;
    - the bots play their `decide()`, and every view of my seat is recorded.
  - The scenarios (I am seat 2 of 6 unless noted):
    - **my actions:** `hit_stand_win`, `double_win`, `split_both_win`, `split_one_each`, `bust`, `push`, `lose`, `blackjack`, `twenty_one_in_three`;
    - **the dealer:** `dealer_bust`, `peek_no_natural` (upcard A), `dealer_natural`, `all_resolved_at_deal` (every hand stands at the deal with no dealer natural, so the round ends inside the last bet);
    - **streaks:** `streak_3` and `streak_5`, my 3rd and 5th wins in a row;
    - **the others:** `others_hit_double_bust_split` (in one round);
    - **insurance:** `insurance_on_bust` (`bust_pending`, then use), `insurance_voluntary`;
    - **events:** `moving_19`, `moving_25`, `drunk_18`, `drunk_15` (each with its activation boundary and its expiry), `cursed_to_me` (the toll at settlement), `cursed_to_dealer` (nothing public changes), `cursed_split`, `insurance_granted`;
    - **two at once:** `two_active_one_queued`;
    - **played cards:** `play_card_me` (from my chaos hand while betting), `play_card_bot`;
    - **the Draft:** `draft_revealed`, `draft_won_fourth_card` (`discarding`, then my discard);
    - **the match:** `match_won`, `match_lost`, `eliminated_me`;
    - **seats and bets:** `two_seats` (me and one bot), `four_seats`, `bet_over_500`;
    - **events off:** `events_off`.
- [ ] **Step 6: Write the fixture tests**
  `test_every_path_the_21_table_stages_has_a_scenario` asserts each scenario's point. Examples:
  - `double_win`: my last-round hand has `doubled` and a positive delta;
  - `dealer_natural`: `last_round.dealer.natural` and `peeked`;
  - `cursed_to_me`: my hand's `cursed_at` is not null and my delta includes the toll;
  - `two_active_one_queued`: 2 in `events.active` and 1 in `pending`;
  - `draft_won_fourth_card`: `phase == "discarding"` and my `pending_discard`;
  - `bet_over_500`: my bet is above 500;
  - `cursed_split`: after the split, the hand that kept the cursed card has `cursed_at == 0` and, in `last_round`, a `toll` equal to its bet;
  - `all_resolved_at_deal`: two betting views in a row, the second with a new `last_round` whose `dealer.natural` is false.

  Also compare the scenario names on disk with the script's `SCENARIOS`.
- [ ] **Step 7: Regenerate and check.** Run `uv run python -m scripts.blackjack_view_fixtures`, then `uv run python -m scripts.blackjack_view_fixtures --check`. Expected: no difference.
- [ ] **Step 8: `test_every_room_setting.py`** keeps playing the 21 in the four event modes. Its bots bet 5% through `bot_decide`, but its person seat's random bet becomes `randint(min_bet, chips)`, which bets over 500 with no further change. Check it does, and the settings still play to the end.
- [ ] **Step 9: `frontend`** updates `protocol.ts`, the reward fixtures and `BlackjackTable.tsx`, and adds a test that the cursed card burns at `cursed_at`. Run `npm run typecheck && npm test`. Expected: green, today's table unchanged otherwise. Its bet presets now reach the whole stack.
- [ ] **Step 10: Gate, push, PR**
  Title: `feat(blackjack): bets up to the stack, no double or split after the bust insurance, and the views the engine table stages (rules_version 7)`.

### Task 2: The kit: the poker's engine code moves to a shared place, the poker unchanged

Branch `refactor/table-kit`. Owner: `frontend`.

What a person gets: nothing changes; the poker plays and looks the same.

**Files:**
- Move (`git mv`, so the diff shows renames) into `frontend/src/games/kit/`:
  - `poker/render/{math,gl,mesh,art,shaders,frame,Renderer}.ts` and their tests → `kit/render/`;
  - `poker/scene/{world,piles,effects}.ts` and `piles.test.ts` → `kit/scene/`;
  - `poker/audio.ts` → `kit/audio.ts`.
- Rename `PokerRenderer` → `TableRenderer` and the type `PokerSound` → `TableSound`.
- Move `pileAt` from `poker/scene/fit.ts` to `kit/scene/piles.ts`, and `touching` and `Footprint` to `kit/scene/fit.ts`.
- Move `RendererLike` (`poker/scene/PokerScene.ts`) and the camera-math stand-in renderer out of `poker/scene/harness.ts` into `kit/scene/standin.ts`.
- Make the art's chaos faces a parameter: `paintArt` takes the game's chaos ids and texts, and the poker passes its `CHAOS_CARDS`.
- Add an ESLint `no-restricted-imports` rule: nothing in `games/kit/**` imports `games/poker/**` or `games/blackjack/**`.
- Give `DevPoker` a frozen clock for the capture: `?t=<seconds>` sets `w.time`, stops the loop after one frame and forces light mode off.
- Modify every poker import and `frontend/src/app/router.tsx`'s dev route if needed.
- Move `PHONE` to `frontend/src/design/phone.ts`.
- Create `frontend/scripts/kit-pixel-diff.mjs`. It captures `/dev/poker?t=2` frames after `document.fonts.ready` and compares them with a saved baseline.

**Interfaces:**
- Produces `games/kit/*`: the same exports as before, under the new names.
- Consumes: none.

- [ ] **Step 1: Baseline.** First add only the frozen clock to `DevPoker`, then run `node scripts/kit-pixel-diff.mjs --save` twice on that code and check that the two captures are identical. A capture that moves on its own is not a gate. It saves `/dev/poker` frames of three scenarios (`six_seats`, `showdown_flush`, `match_won`) at 1440 × 900 and 390 × 844, all in the scratchpad, not the repo.
- [ ] **Step 2: Move, rename and update the imports.** Make no other change besides the chaos-faces parameter and the lint rule.
- [ ] **Step 3: Check.**
  - `npm run lint && npm run typecheck && npm test`: every poker test passes untouched, except for import paths.
  - `node scripts/kit-pixel-diff.mjs --check` is within the Global Constraints' tolerance.
  - `PW_GPU=1 npx playwright test e2e/poker-table.spec.ts e2e/poker.spec.ts` passes.
- [ ] **Step 4: Gate, push, PR**
  Title: `refactor(table): the engine kit the poker and the 21 share moves to games/kit, the poker unchanged`.

### Task 3: The 21's look in the kit

Branch `feat/kit-top-down`. Owner: `frontend`.

What a person gets: nothing in the room yet. `/dev/blackjack` (dev builds) draws a hand-built 21 frame from straight above, with the printed felt, jumbo cards, a scorched card and the brass token, and the poker still looks the same.

**Files:**
- Modify `frontend/src/games/kit/render/{shaders,Renderer,art,frame}.ts` and `kit/scene/effects.ts`, plus tests.
- Create `frontend/src/games/blackjack/dev/DevBlackjack.tsx`, registered in `router.tsx` only under `import.meta.env.DEV`.

**Interfaces:**
- Produces:
  - `TableRenderer`:
    - `topDown: boolean` (default false);
    - `setPrint(canvas: HTMLCanvasElement, rect: [x: number, z: number, w: number, h: number], burn: boolean): void`;
    - `printMix: number`;
  - `paintArt(texts, { cardStyle: 'classic' | 'jumbo'; chaos: ChaosFaces })`, the Task 2 `paintArt` with the card style as a new option (classic by default);
  - `cardCell` for the jumbo faces and the four 21 chaos ids (`blackjack.moving_target`, `blackjack.cursed_card`, `blackjack.drunk_dealer`, `blackjack.bust_insurance`);
  - a `token` object kind (`'seguro'`), drawn from a chip-atlas cell of its own;
  - `CardDraw.burn < 0`, the scorch, whose depth is −burn.
- Consumes the kit (Task 2).

- [ ] **Step 1: Write the failing tests**
  - `Renderer.test.ts`:
    - `the print keeps the old texture while it burns, and frees both on dispose`;
    - `a print set without burn frees the old one at once`;
    - `the top-down switch only changes uniforms` (the program count is the same with it on and off).
  - `art.test.ts`:
    - `the jumbo deck has its own cell for each card, the four 21 chaos cards and the SEGURO token`;
    - `the classic deck is unchanged`. Vitest runs on jsdom, which has no 2D canvas, so the test records the drawing calls on a fake 2D context and compares the classic deck's calls with a fixture. The GPU pixel diff covers the pixels.
    - `the SEGURO token leaves the SB disc's cell as it was`.
- [ ] **Step 2: Run them and see them fail.**
  Run: `npx vitest run src/games/kit`.
- [ ] **Step 3: Port the 21's diff** (decision 2), every change behind `topDown`, `setPrint` or a negative `burn`. Start from `diff ../poker-motor/render.js render.js` in the mockup folder.
- [ ] **Step 4: Run them and see them pass.** `kit-pixel-diff --check` still passes.
- [ ] **Step 5: The dev page.** `DevBlackjack` draws a hand-built frame at the reference sizes:
  - the felt print;
  - the crupiê's two cards, one face down;
  - five turned seats;
  - my three jumbo cards with one scorched;
  - chips of every value;
  - the shoe, the glass and the token.
- [ ] **Step 6: Gate, screenshots** (next to the mockup's `deal` scene), **push, PR**
  Title: `feat(table): the kit seen from straight above: a printed felt that burns and reprints, jumbo cards, the cursed scorch and the bust insurance token`.

### Task 4: The 21's world: layout, print, plates, the fit, and a table that matches a view

Branch `feat/blackjack-world`. Owner: `frontend`.

What a person gets: `/dev/blackjack` draws any fixture view exactly, at rest, at every reference size and seat count.

**Files:**
- Create in `frontend/src/games/blackjack/scene/`:
  - `layout.ts`, `print.ts`, `labels.ts`, `model.ts`, `place.ts`, `build.ts`, `fit.ts`, `BlackjackScene.ts`, `harness.ts`;
  - the tests `layout.test.ts`, `print.test.ts`, `fit.test.ts` and `snap.test.ts`.
- Modify `DevBlackjack.tsx`: pick a scenario and a view, and draw it snapped.

**Interfaces:**
- Consumes the kit (Tasks 2 and 3) and the fixtures (Task 1).
- Produces:
  - `compose(size: { w: number; h: number }, seats: number, me: number): Layout`. The mockup's `T.c` holds the px-to-world helpers, the crupiê, the box, the shoe, the glass, the bank, my place, my circle, the others' places by slot, the stage, the stamp spot, the tray, the balance, the token, the fan, the stack, the stake, `besideBox`, `turnBottom` and `toastTop`.
  - `seatSlots(others: number): { left: number; right: number }` and `slotOf(seat: number, me: number, seats: number): { side: -1 | 1; k: number }` (decision 4).
  - `printLines(target: number, threshold: number, drunk: DrunkVariant | null, words: PrintWords): [PrintLine, PrintLine]`, where `PrintLine = { text: string; ink: 'gold' | 'mint' }`; and `paintPrint(lines, size): HTMLCanvasElement`.
  - `class BlackjackScene`:
    - `constructor(o: { renderer: TableRenderer; words: Words; reduced: boolean })`;
    - `resize(w, h, dpr)`;
    - `snap(view: BlackjackView, seat: number | null)`;
    - `screenRect(target: KeyTarget): DOMRect | null`;
    - `frame(dt)`;
    - `dispose()`.
  - `KeyTarget = { kind: 'tray'; den: 5 | 25 | 100 | 500 } | { kind: 'circle' } | { kind: 'myCards'; hand: number } | { kind: 'chaos'; index: number }`.
  - `footprints(scene): Footprint[]` for the 21, using the kit's `touching()`.

- [ ] **Step 1: Write the failing tests**
  - `layout.test.ts`:
    - `places the others round the U after me` for each seat count from 2 to 6 and each of my seats;
    - `the first left seat sits beside the box when three do not fit`: with 6 seats it does at all three reference sizes, and three fit under the arcs only from about 390 × 902 (check `not at 390 × 960`);
    - `two or fewer on the left sit under the arcs at 390 × 633, and the box keeps x 56`;
    - `the lerp between 633 and 844 is monotone` (every y grows or stays).
  - `print.test.ts`:
    - target 21 / 17 is gold "BLACKJACK PAGA 3 PARA 2" and "O DEALER PARA EM 17";
    - 19 / 15 is mint "19 EM DUAS PAGA 3 PARA 2" and "O DEALER PARA EM 15";
    - 25 / 21 is mint "ALVO 25 · SEM BLACKJACK";
    - drunk 18 is mint "O DEALER PEDE ATÉ 18" with the first line gold;
    - drunk 15 with moving 19 has both lines mint;
    - the arc text shrinks to fit at 390 px.
  - `fit.test.ts`: nothing touches at 390 × 633, 390 × 844 and 412 × 915. The cases are:
    - 6 seats with 5-card hands;
    - a bot's split at rest;
    - my split;
    - long names (`"Maximiliano Fernandes"`);
    - a balance of `1.234.567`;
    - two active events and one queued;
    - the fan of 3 and the Draft stake.
  - `snap.test.ts`, for every fixture view:
    - the cards drawn equal the view's, face up or down as the view says;
    - the plates say the view's totals;
    - the hole card is face down while `dealer.hidden` is 1;
    - the cursed card is scorched at `cursed_at`;
    - the print matches `printLines` of the view.
- [ ] **Step 2: Run them and see them fail.**
  Run: `npx vitest run src/games/blackjack/scene`.
- [ ] **Step 3: Port** `table21.js` per decisions 1, 3 and 4.
  - The plates are drawn as in the mockup: the crupiê's plate and dial, the others' name tags with the status line and chaos backs, and my "Aposta / Você tem" lines.
  - Height reads as size (decision 3).
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Gate, screenshots** (every seat count at 390 × 633 and 390 × 844, next to the mockup's same layout), **push, PR**
  Title: `feat(blackjack): the 21's world on the engine kit: the printed felt, the crupiê, the turned seats, my hand, the fit`.

### Task 5: The round in motion: staging, chaos objects, sound and the controller

Branch `feat/blackjack-staging`. Owner: `frontend`.

What a person gets: `/dev/blackjack` plays any scenario as the room will, with sound. That covers the deal, the peek, each turn on its stage, the double sideways, the split, the bust, the insurance, the dealer, the settlement and each chaos event as an object.

**Files:**
- Create in `frontend/src/games/blackjack/scene/`: `stage.ts`, `chaos.ts`, `sync.ts`, `sync.test.ts`.
- Modify `harness.ts` (`playAll()` finishes every timeline) and `DevBlackjack.tsx` (step forward and play).
- Add the words to `pt-BR.json` and `en.json` under `blackjack.table.*`.

**Interfaces:**
- Consumes `BlackjackScene` and the harness (Task 4), and the kit's effects and `tableSound`.
- Produces:
  - `interface Words`:
    - `act(kind: 'hit' | 'stand' | 'double' | 'split' | 'bust' | 'insurance', total: number): string`: the plate's word, for example "Pede · 21";
    - `hands(a: number, b: number): string`;
    - `result(delta: number, chips: number, blackjack: boolean): string`;
    - `card(id: string, params: Record<string, unknown>): string`;
    - `short(id, params)`, `tiny(id, params)`, `next(id, params, by: string | null, queued: number)`;
    - `toll(n: number)`;
    - `peek: string`;
    - `live(e: LiveEvent): string`.
  - `interface ControllerOpts`:
    - `scene`, `words`, `seat: number | null`, `reduced: boolean`;
    - `staging(busy: boolean)`;
    - `onBalance(from: number, to: number, ms: number)`;
    - `onLive(text: string)`;
    - `onCartouche(state: CartoucheState)`;
    - `cartoucheRect(): DOMRect | null`. A played card flies to it.
  - `class TableController`:
    - `apply(view, deadlines)`, `setPaused(at)`, `skip()`, `dispose()`;
    - `readonly busy`, `readonly myDecision`, `readonly streak`.

- [ ] **Step 1: Write the failing tests** (`sync.test.ts`, with GSAP on fake timers, every view of a scenario applied in order):
  - `ends every scenario with the table equal to its last view`;
  - `stages the dealer and the settlement from last_round and ends equal to the next round's view` (Review Focus 2);
  - `snaps a backlog to the newest view`;
  - `gives me my turn within 1.5 s of the view that asks me, except for the deal and the peek` (Review Focus 3);
  - `the deal and the peek play in full even when I act first`, in `two_seats`;
  - `a row of bot actions shortens the stage hold and never snaps`, with bot views 0.7 s apart;
  - `the round's end plays in full before the next bet, and a backlog still snaps`: the dealer, the results, my rung, the toll, the sweep and the boundary all play at full speed in the view that opens the bet;
  - `stages a round that ended at the deal`, on `dealer_natural` and on `all_resolved_at_deal`;
  - `a tap while the decision is not mine finishes the staging at once`;
  - `peeks only when the view says so, and turns the hole card fast on the dealer's natural`;
  - `each card a bot takes shows on the middle stage, then goes to its column`, `a bot that stands shows nothing on the stage`, and `a bot that splits plays both hands side by side on the stage`;
  - `the double's card lies sideways`;
  - `the insurance sends the last card back to the shoe and the token goes`, and `the SEGURO tokens fly from the shoe to every seat that gained a use`;
  - `the cursed card scorches when dealt to a seat, the shoe smokes while the event lasts, and a cursed card dealt to the crupiê shows nothing`;
  - `a split keeps the scorch on the hand that kept the cursed card`;
  - `the moving target turns the dial a number at a time and reprints both lines`;
  - `the drunk dealer's cards land askew and the glass stands by the shoe`;
  - `two active events read as one cartouche, and the pill names who played and how many wait`;
  - `a card played by a bot shows on the stage with its plate, then flies to the cartouche`;
  - `the Draft's card stands in the crupiê's box`;
  - `no light on the felt marks whose turn it is` (spec decision 13): the frame has no turn pool;
  - `nothing touches anything at the end of each step of every scenario`;
  - `reduced motion: no shake, zoom or flying chips, the print swaps, and the table still ends equal to the view`;
  - `while paused every timeline stands still`.
- [ ] **Step 2: Run them and see them fail.**
  Run: `npx vitest run src/games/blackjack/scene/sync.test.ts`.
- [ ] **Step 3: Port** `play21.js`'s staging and chaos per decisions 6, 7 and 10.
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Gate, screenshots** (a frame of each chaos event, the peek, a double, a split and the dealer's natural), **push, PR**
  Title: `feat(blackjack): the engine table stages every deal, turn, dealer play, settlement and chaos event from the server's views`.

### Task 6: The ladder of my wins and the end of the match

Branch `feat/blackjack-ladder`. Owner: `frontend`.

What a person gets: in `/dev/blackjack`, every result plays its rung (spec §5.8), and the match ends on the table.

**Files:**
- Create in `frontend/src/games/blackjack/scene/`: `ladder.ts`, `ceremony.ts`, `ladder.test.ts`.
- Modify `sync.ts` (calls them), the words, and the harness (a `ladderLog` of the rung's steps).

**Interfaces:**
- Consumes the controller (Task 5).
- Produces:
  - `playMine(scene, result: MyRound, o): Promise<void>`, where `MyRound` is built from `last_round` for my seat: each hand's outcome, cards, `doubled`, `cursed_at` and delta, plus the streak.
  - `victory(scene, o)` and `defeat(scene, o)`.

- [ ] **Step 1: Write the failing tests** (`ladder.test.ts`, on the fixtures):
  - one per rung: `lose`, `push`, `hit_stand_win` (common), `dealer_bust`, `double_win`, `twenty_one_in_three`, `blackjack`, `split_both_win` ("As duas!"), `streak_3`, `streak_5`. Each checks its `ladderLog` steps in order, as the spec's table lists them;
  - `the first rung that fits wins`, in the mockup's order (`play21.js` `myWin`): blackjack, then double, then 21 in three or more, then the common win (with or without the crupiê's bust). A doubled 21 in three cards plays the double rung;
  - `the chips pay into my circle, then run to the balance, and onBalance counts up to the view's chips`;
  - `the curse toll floats one chip to the bank and the cartouche says it`, with N from `last_round` `toll`;
  - `a push neither adds to the streak nor resets it`;
  - `match_won rains gold leaf and the stake flies to me`; `match_lost cools the lamp`;
  - `reduced motion: no leaf, rain or zoom, and the balance lands at once`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Port** `myWin`, `myLose`, `myPush`, `curseToll`, `bothHands`, `streakLayer`, `endMatch` and `awardStake`, with the mockup's timings.
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Gate, screenshots** (the moment of each rung, next to the mockup's `L-*` scenes), **push, PR**
  Title: `feat(blackjack): the ladder of my wins and the end of the match on the engine table`.

### Task 7: The engine table in the room, on the phone

Branch `feat/blackjack-engine-table`. Owners, in commit order: `frontend`, `qa-tester`.

What a person gets: on the phone, the 21 room plays on the engine table. That covers the chip tray, Repetir, Limpar, Apostar N, the bar, the Seguro, my chaos cards in a fan, the Draft and the 4th-card discard. The desktop and a phone without WebGL 2 keep today's table.

**Files:**
- Create `frontend/src/games/blackjack/BlackjackEngineTable.tsx` and `BlackjackEngineTable.test.tsx`.
- Create in `frontend/src/games/blackjack/hud/`:
  - `Cartouche.tsx`, the cartouche, the "Na próxima" pill and the messages;
  - `Corner.tsx`;
  - `Bar.tsx`, in its bet, play, insure and wait modes;
  - `PickPanel.tsx`;
  - `KeyTargets.tsx`;
  - `bj.css`.
- Create `frontend/src/design/webgl.ts` (`hasWebGL2`).
- Modify `frontend/src/pages/RoomPage.tsx` to choose the table, load the engine table with `lazy` (like `PokerTable` and `ChessTable`, so the kit and GSAP stay out of the room's main chunk), and pass `kit` to `VictoryScreen` when the engine table played. Update its test.
- `qa-tester`: `room-match.spec.ts`, `late-arrival.spec.ts`, `pause.spec.ts`, `reconnect.spec.ts` and `playUntilPodium` (`fixtures.ts`) drive the DOM 21 on both projects. With a GPU the phone now gets the engine table, so under `PW_GPU` they skip on `phone`, with a comment that CI still runs them there on today's table. Task 9 plays the engine table end to end on the phone.

**Interfaces:**
- Consumes the controller (Tasks 5 and 6) and `PHONE` (Task 2).
- Produces:
  - `BlackjackEngineTable` with the poker table's room props: `view`, `names`, `deadlines`, `onAction`, `toolbar` (the room's pause button, in the corner), `chaos` (the room's events mode, for "Caos desligado"), `pausedAt`, `veil`, `refused` and `reconnecting`. RoomPage's own 21 pause veil (`RoomPage.tsx`, the `paused && game === 'blackjack'` block) stays with the DOM table only.
  - `hasWebGL2(): boolean`.

- [ ] **Step 1: Write the failing tests** (`BlackjackEngineTable.test.tsx` with the stand-in renderer; `RoomPage.test.tsx`):
  - **Choosing the table:**
    - `RoomPage plays the 21 on the engine table on a phone with WebGL 2, and on today's table on the desktop or without WebGL 2`;
    - `swaps tables when the phone turns, and the new one shows the current round; chips in the circle go back to the balance` (Review Focus 4);
    - `the engine table loads lazily, and the podium runs in kit mode after it`;
    - `with events off the cartouche says Caos desligado · 21 clássico`;
    - `while paused the table stands still under the veil`.
  - **Betting:**
    - `a tap on a tray chip adds it to the circle and takes it off the shown balance`;
    - `a chip over my chips stays and the cartouche says so`;
    - `Apostar is lit only from the minimum and sends bet with the circle's amount, 600 included`;
    - `Limpar shows while the circle has chips and empties it; Repetir shows while it is empty and refills last round's bet`;
    - `dragging the pile off the circle takes the bet back`;
    - `sends the bet in the circle 1.5 s before the bet deadline, nothing under the minimum, and nothing while paused` (Review Focus 6).
  - **Playing:**
    - `the bar shows only what you.legal allows`: Dividir and Seguro show only when legal; Dobrar shows only on two cards and dims when not legal; `bust_pending` shows Usar seguro and Deixar;
    - `the insure mode counts the server's 30 s and never sends accept_bust on its own`;
    - `a soft hand reads 18/8, and a soft total equal to the target reads 21`;
    - `the turn pill counts my seconds and sits over my cards`;
    - `the round corner says Rodada N de M and holds the room's pause`.
  - **My chaos cards:**
    - `my chaos cards fan out while bets are open; a tap lifts one to the stage with Guardar and Jogar; Jogar sends play_card`;
    - `a card outside playable_cards opens without Jogar and says why`: the last round, events off, or not now;
    - `in discarding the fan turns face up, the new card cannot be picked, and Descartar sends discard_card`.
  - **Keys and staging:**
    - `key targets sit over the tray, the circle, my cards and my chaos cards, and a key press acts like a tap`;
    - `staging holds the room's victory screen until the ceremony ends`.
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Build** the HUD from the mockup's `index.html` (DOM and CSS) and `play21.js`'s `updateBar` and `updateHud`, on the server's view and decision 8.
  - The cartouche shows two active events joined ("Bêbado 18 + Alvo 19") (spec decision 15).
  - The cartouche says "Caos desligado · 21 clássico" with events off.
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: E2E.**
  - `npx playwright test` without `PW_GPU`: the 21 specs pass on both projects, still on today's table.
  - `PW_GPU=1 npx playwright test`: the DOM 21 specs skip on `phone` (the `qa-tester` change), and everything else passes.
- [ ] **Step 6: Gate, screenshots** (each bar mode, the fan, the pick panel, the discard, at the three sizes), **push, PR**
  Title: `feat(blackjack): the 21 plays on the engine table on the phone; the desktop keeps its table`.

### Task 8: Table signals

Branch `feat/blackjack-gestures`. Owner: `frontend`.

What a person gets:
- two quick taps on the felt = Pedir;
- a sideways swipe over my hand = Parar;
- dragging my pile = Dobrar, or Dividir when dropped on my pair.

Each gesture shows a label of what it will do.

**Files:**
- Create `frontend/src/games/blackjack/scene/gestures.ts` and `gestures.test.ts`.
- Modify `BlackjackEngineTable.tsx` (pointer events, the drag label).

**Interfaces:**
- Consumes `BlackjackScene.hit*` and the controller.
- Produces `attachGestures(canvas, scene, o: { legal(): string[]; act(kind): void; label(text: string | null, x, y): void }): () => void`.

- [ ] **Step 1: Write the failing tests** (`gestures.test.ts`, with synthetic pointer events and the mockup's thresholds):
  - a double tap counts with two taps within 340 ms and 44 px, each shorter than 320 ms and 14 px;
  - a swipe counts past 55 px sideways and under 45 px up or down, starting on my cards;
  - a drag counts past 40 px:
    - dropped on my pair, it is a split when `split` is legal;
    - dropped elsewhere, it is a double when `double` is legal;
  - nothing fires off my turn, or for an action that is not in `legal`;
  - the drag's label reads "Dobrar", "Dividir" or "Dividir ou dobrar".
- [ ] **Step 2: Run them and see them fail.**
- [ ] **Step 3: Port** `onDown`, `onMove` and `onUp`. The tray and the undo drag stay in Task 7.
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Gate, push, PR**
  Title: `feat(blackjack): casino signals on the engine table to hit, stand, double and split`.

### Task 9: The E2E, the acceptance rounds and the docs

Branch `test/blackjack-engine-table`. Owners: `qa-tester` (E2E), then the lead (finish review, owner rounds, docs).

What a person gets: the 21 on the phone, checked end to end on this machine's GPU and played by the owner.

**Files:**
- Create `frontend/e2e/blackjack-table.spec.ts` (skips without `PW_GPU`) and `frontend/e2e/blackjack-chaos-hand.spec.ts` (routed WebSocket, skips without `PW_GPU`).
- Modify `DESIGN.md` §12: its status goes from approved to shipped, with what differs from the mockup.
- Modify the spec's §9, the acceptance criteria, as met.

- [ ] **Step 1: The E2E** (`phone` project, `PW_GPU=1`):
  - **A whole match:**
    - a 21 room with 2 bots in `draft` mode plays to the podium on the engine table, through a new helper `playUntilPodiumOnTheEngineTable`. It uses the bar's buttons and the key targets, since the canvas has no DOM to click;
    - it bets 600 once, using Limpar before;
    - it hits with the double tap at least once and stands with the swipe at least once;
    - it uses the Seguro when the view offers it.
  - **The chaos hand,** on a routed WebSocket with the fixture views:
    - the fan opens, a card is lifted and played (`play_card {index}`);
    - in `discarding`, an old card is discarded (`discard_card {index}`).
  - **Robustness:**
    - `the 21 table draws again after the browser drops its WebGL context` (`WEBGL_lose_context`);
    - `turning the phone swaps the table and the round goes on`;
    - at 360 × 740 there is no side scroll.
- [ ] **Step 2: The finish review.** Spawn a fresh `impeccable-finish-reviewer` with:
  - the spec, DESIGN.md §12 and the contract;
  - the mockup's scenes next to the table's frames at 390 × 633 and 390 × 844.

  Apply its material fixes in this task's branch and send the recapture back for a verdict pass.
- [ ] **Step 3: The owner's rounds.** Serve the dev build on the LAN (`npm run dev -- --host`), so the owner can play on the phone, and apply what they ask.
- [ ] **Step 4: The docs.** Update DESIGN.md §12 and the spec's §9, and note what goes to F6 (fps) and F7.
- [ ] **Step 5: Gate, push, PR**
  Title: `test(blackjack): the engine table end to end on the phone, with chaos`.

## Not in this plan

- **The 21's engine table on the desktop:** after F7 (spec decision 1).
- **Desktop and no-GPU tests:** no tests in the no-GPU software mode, and no desktop screenshots of the 21 (the desktop table does not change).
- **Performance:** the 60 fps and the rest of performance belong to F6.
- **What the owner left out:** everything in spec decision 12 (the cut card and shuffle scene, the discard tray, the bank's chip tray, a counter, vibration, a "2×" button).
