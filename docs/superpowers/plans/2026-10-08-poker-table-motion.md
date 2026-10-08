# Poker Table Motion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Use the skills that make sense for your role (your `.claude/agents/<role>.md` lists them): TDD, verification before completion, systematic debugging, and for UI work the taste and design skills.

**Goal:** On the desktop the poker table fills the screen (layout A, "Palco"), every table action gets its own physical motion with recorded sounds, the felt has five subtle loops at rest, and the F2 win ladder plays over the new table.

**Architecture:** React keeps drawing the final state. After each render, a motion layer (`frontend/src/table/`) reads the table through data hooks, diffs that read against the previous one, and turns the difference plus the new public actions into a pure, timed list of steps. It then plays them with GSAP in the page's clipping fx layer. Nodes React removed (folded cards, gathered bets) replay as ghosts from where they were. A small engine change marks timed-out actions in the public history and keeps the last three finished hands, so the client can say "Tempo esgotado" and stage every hand it missed.

**Tech Stack:** Python 3.12, pytest + hypothesis, mypy strict, ruff, import-linter · React 19, TypeScript, Tailwind 4, Motion, **GSAP 3.15** (core, MotionPathPlugin, Physics2DPlugin), Zustand, react-i18next, Vitest, oxlint, Playwright · Web Audio with Kenney's Casino Audio (CC0) as MP3.

**Spec:** `docs/superpowers/specs/2026-10-07-poker-table-motion-design.md` (approved 08/10/2026, PR #52; §15 holds the acceptance criteria). Base: `docs/superpowers/specs/2026-10-02-f2-poker-design.md` §7 and `DESIGN.md` §5, §6, §7, §9, §10. The approved mockups are local, outside git: `.superpowers/brainstorm/875615-1791411375/content/` (`mesa-movimento.html`, `efeitos-mesa.html`, `vitorias-mesa.html`).

**Validated reference.** Every code block below was run before this plan was written, in a copy of `main` at `6aa9172` with one commit per task. That copy is the local branch `ref/table-motion`, in the worktree `.worktrees/ref-table-motion`. After Task 10:

- the backend passes 486 tests plus ruff, `ruff format --check`, `mypy --strict` and import-linter;
- the frontend passes 297 Vitest tests plus `typecheck`, `lint` and `build`;
- the Playwright specs `poker-table.spec.ts` (desktop) and `poker.spec.ts` (desktop and phone, six seats to the podium, replay verified) pass against the reference build;
- Task 10's performance probe gives the numbers of decision 15.

Each intermediate commit passes the frontend gate on its own. Applying this document's blocks in order to a clean `6aa9172` reproduces every task's commit exactly; only the MP3 takes and `package-lock.json` come from the commands of Task 3. Copy each block exactly and follow TDD: write the tests, watch them fail for the stated reason, add the implementation, watch them pass. Every diff applies with `git apply` from the repository root. When a block says "the whole file", replace or create the whole file.

## Global Constraints

- **No AI trace in git, ever.** No `Co-Authored-By`, no `Claude-Session`, no "Generated with Claude Code" in commits, PR titles or bodies, or review comments. The commit author is the repo's git user. Never `git commit -a`: the local `.claude/settings.json` is modified on purpose and stays out of every commit.
- TDD for every change. One branch and one PR per task, in this order. Conventional Commits. Each PR gets a code review and a security review left as PR comments, then `gh pr merge --squash` **without** `--delete-branch` once CI is green. Update a branch by merging `origin/main` into it (never force-push).
- File ownership (`.claude/agents/*.md`): `engine-coder` writes `backend/app/engine/**` and `backend/tests/{unit/engine,property}/**`; `frontend` writes `frontend/**` except `frontend/e2e/**`, plus `DESIGN.md`; `qa-tester` writes `frontend/e2e/**` and `backend/tests/adversarial/**`. Steps marked **(lead)** are small edits outside the task owner's area (`README.md`, the F2 spec) that the lead applies on the same branch.
- Engine purity: `backend/app/engine` imports only the stdlib and itself. Server-authoritative: `recent_hands` carries exactly what `last_hand` carries (only cards someone showed), and `timed_out` is set by the server's timeout only, never parsed from a client intent. `RULES_VERSION` stays 4.
- Content Security Policy `style-src 'self'`: no inline `style="..."` in served HTML. Styles set from script (React's `style` prop, `el.style`, GSAP) are fine.
- Reduced motion (the OS setting or the profile's): nothing flies, shakes, zooms or loops. Cards and amounts appear in place, the action pills appear without moving, sounds stay. Replays never get the motion layer or the loops.
- Animate only `transform`, `opacity` and `filter`, with the one exception named in decision 11. At most 60 particles at once on the desktop and 30 on a phone (`many()` halves them below 1024 px). The dust canvas is desktop only.
- Sounds: Kenney's Casino Audio 1.1 (CC0) converted to MP3 in `frontend/public/sfx/`, with `LICENSE-kenney.txt` next to them and a credit in `README.md`. Every other sound stays synthesized.
- UI copy in PT-BR (default) and EN, PT-BR without em dashes. Mobile-first: nothing scrolls sideways at 360 px. Mint `#3cffd0` and ultraviolet `#5200ff` only for chaos; black and ceremony gold only for victory.
- Local services: Postgres on `127.0.0.1:5433` (`docker compose up -d db`); the API on `:8000` (`uv run uvicorn app.main:app`), Vite on `:5173`.

## Implementation decisions

The spec leaves these open, or the validated reference showed they had to differ from spec §8. Each one is applied in the task named.

1. **The motion reads the DOM, not the history (Tasks 5–7).** Spec §8 named `diff.ts` (`tableDiff` over the history) and `ghosts.ts` (a position cache). Instead, after each render `snapshot(root)` reads the table's data hooks, and `diffSnaps(prev, next)` returns what changed: a new hand, cards dealt, gone, turned or moved, chips added to a bet, bets gathered, the pile grown, the dealer disc moved. Who did what still comes from `view.history` (`newActions`), for the pills, the knocks and the force of a bet. React already draws the target, so the snapshot gets each node and its place for free on both layouts. A node React removed is still in the previous snapshot and replays as its own ghost, so no position cache is needed. The hooks are `data-card-key` (`<hand>:<place>-<i>`, for example `12:seat-3-1`, `12:me-0`, `12:board-2`), `data-face`, `data-place`, `data-bet-key`, `data-amount`, `data-chip`, `data-hand` and `data-reward` (`table`, `stage`, `oval`, `board`, `pile`, `pot`, `deck`, `dealer`, `balance`, `my-seat`).
2. **`plan()` and `TableMotion` instead of `player.ts` (Tasks 5–7).** `plan(changes, acts, ctx)` is pure and returns timed `Step`s, so the choreography's timing is unit-tested without a DOM; `TableMotion` performs them. Time is kept by the existing setTimeout `Timeline` of `rewards/effects.ts`: fake timers drive the tests and a skip is one `cancel()`. GSAP only tweens. Spec §8 said the homemade timeline would become a GSAP timeline; it stays, for the tests.
3. **The ladder keeps WAAPI (Task 8).** Spec §8 said `rewards/ladder.ts` and `rewards/effects.ts` would move to GSAP. Task 8 changes only where the ladder plays (`ladderSpots`): the approved F2 effects stay as they are, and a rewrite would change nothing visible.
4. **Faces by angle, without a global tick (Task 3).** Spec §8 named `faces.ts` with a GSAP tick. Instead, `TableCard` draws both faces and the class `tc-down` picks the visible one; `flip()` swaps the class when its own tween passes edge-on. The back never depends on `backface-visibility`, as spec decision 7 requires.
5. **Catching up (Task 7, spec §4.3).** Action steps start as soon as their view arrives and may overlap. Steps that rebuild the table (`collect`, `gather`, `flop`, `street`, `deal`, `pile`) are *structural*. When a new structural batch arrives while the previous one still has more than 1 s to go, the rest of the previous one is dropped, and everything it hid shows at once.
6. **The ladder's hero cards are clones (Task 8).** Spec §6 said "the real cards, no clones". The real card fades out for the flight while a clone of its `outerHTML` flies, then the real card comes back. Moving React-owned nodes out of their parent would break reconciliation.
7. **A view that finishes a hand belongs to the staging (Task 7).** The motion layer skips the view that finishes a hand, and `PokerRewardLayer` stages it. Its detection runs in `useLayoutEffect`, so the next hand never flashes for one frame. The next hand's deal plays when the table returns to the live hand.
8. **GSAP ships in the main bundle (Task 3).** Spec §8 said "only in the room's chunk", but the app has no route-level code splitting, and adding it is out of scope. GSAP with both plugins adds about 39 kB gzip.
9. **`last_hand` stays (Task 2).** It equals the last item of `recent_hands` until every client stages from `recent_hands`. `pokerDetect` stages each hand of `recent_hands` it has not staged yet, by number.
10. **Only the server marks a timeout (Task 2).** `Action.timed_out` is set only by `_timeout_action`, and `parse_action` never reads it. A client cannot mark its own fold as a timeout.
11. **`flareRing` tweens `box-shadow` (Task 6).** The gold ring of one plate flares for 0.7 s when its bet or raise lands. It is the one exception to "transform, opacity and filter only" (spec §11), on one element.
12. **The motion and the loops follow the layout (Tasks 7 and 9).** Crossing the 64rem breakpoint swaps `DeskTable` and `PhoneTable`, and with them the table's root. The motion layer then starts over from the new root's first read, without flying anything for the swap. The twinkles restart on the new root. Found while writing the Review Focus (RF-1).
13. **Tests get 15 s (Task 3).** A staged poker hand is a long run of fake-timer steps; on a busy machine it outgrows Vitest's 5 s default (`vite.config.ts`, `testTimeout: 15_000`).
14. **The test stub for `matchMedia` matches only `DESKTOP` (Tasks 4–10).** A stub that matches every query also matches `prefers-reduced-motion` and silently turns the motion off. The tests' `desktop()` helper matches `(min-width: 64rem)` only.
15. **Performance, measured (Tasks 9 and 10, spec §11).** The reference was measured with Task 10's probe: a production build at 1440 × 900, headless Chrome on an Intel UHD (ICL GT1), a low-end integrated GPU. The first version missed the budget at rest, because the dust canvas was resized on every frame (a forced layout and a new bitmap each time) and the rim light animated a registered `--rim-angle` (a style change and a repaint of the whole ring per frame). Task 9 therefore sizes the canvas with a `ResizeObserver` and turns the rim's conic gradient with `rotate` under a still mask. After that, the table at rest runs at 60 fps. A raise runs at 33–57 fps, with 0 to 2 long tasks of about 50–60 ms per four raises, so the "no long task" goal is met within noise. The remaining cost is the GPU compositing the raise's own effects, not the main thread, and the spec's 60 fps during a raise is not reached on this GPU. Two traps when measuring: the dev server is several times slower (React's dev `jsxDEV` dominates the profile), and headless Chrome without the GPU flags draws in software.

## Review Focus

The spec implies these inputs but does not spell them out. Each one now has a test in the task that owns the code; the motion-layer tests sit in Task 7, the last task that touches `useTableMotion.test.tsx`.

1. **[RF-1] The window crosses the desktop breakpoint mid-hand** (a tablet turned, a window resized): nothing flies for the change, and the next action moves the table now shown; the twinkles move to the new table. → Task 7, `starts over when the window crosses the desktop breakpoint…`; Task 9, `follows the table to its new root when the window crosses the desktop breakpoint`.
2. **[RF-2] The table falls more than a second behind** (bots every 0.7 s, a tab back from the background): the street still playing shows at once and the new one plays. → Task 7, `catches up when it falls more than a second behind…`.
3. **[RF-3] The table goes away mid-deal** (leaving the room, the match ending): no ghost, chip or pill stays on the page and no timer fires into a dead table. → Task 7, `leaves nothing behind when the table goes away mid-deal`.
4. **[RF-4] A spectator** (no seat of mine): the table still moves, from the seat that acted, never from "my balance". → Task 7, `moves a spectator's table too, from the seat that acted`.
5. **[RF-5] Joining or rejoining mid-hand** (a reconnect, a refresh): the first render plays nothing and hides nothing. → Task 7, `plays nothing on its first render…`.

## Tasks

| # | Branch | Owner | PR title |
|---|---|---|---|
| 1 | `docs/poker-table-motion-spec` (PR #52, merged) | lead | docs(spec): poker table that fills the desktop, physical motion for every action and the win ladder on the new table |
| 2 | `feat/table-motion-engine` | engine-coder, then qa-tester (adversarial) and frontend (protocol) | feat(poker): mark timed-out actions in the public history and keep the last three finished hands |
| 3 | `feat/table-motion-base` | frontend; README credit (lead) | feat(table): GSAP motion primitives, recorded card and chip sounds, two-faced table cards and the desktop geometry |
| 4 | `feat/table-motion-layout` | frontend | feat(poker-ui): the desktop table fills the screen: my cards on the felt, bets as chip stacks, the pot as a pile and one action bar |
| 5 | `feat/table-motion-core` | frontend | feat(table): the motion layer reads the table after every render and tells each action over its seat and to screen readers |
| 6 | `feat/table-motion-actions` | frontend | feat(table): chips arc onto their stacks, raises slam their amount, folds fly to the middle, checks knock and the turn drains a ring |
| 7 | `feat/table-motion-streets` | frontend | feat(table): streets gather into the pot, the flop fans out, the river waits, new hands are collected, shuffled and dealt, and every finished hand is staged |
| 8 | `feat/table-motion-ladder` | frontend | feat(rewards): the win ladder plays over the desktop table: the cards fly above the board, the amount pops where the pot was |
| 9 | `feat/table-motion-ambient` | frontend | feat(table): the felt at rest: a drifting lamp, dust in its light, twinkles on the chips, a light along the rim and my cards tilting toward the mouse |
| 10 | `feat/table-motion-phone` | frontend; qa-tester (E2E); F2 spec note (lead) | feat(table): the phone pass (360 px, half the particles, pills on screen), an E2E that the desktop table fills the screen, and DESIGN.md for the moving table |

Every task starts the same way: create the branch's worktree from the latest `origin/main` (superpowers:using-git-worktrees), then `cd frontend && npm ci` (and for Task 2 `docker compose up -d db` and `cd backend && uv sync`). Every task ends with the same gate before the PR (the backend line for Task 2 only, which is the only task that touches the backend):

```bash
cd backend && uv run pytest -q && uv run mypy --strict app && uv run ruff check && uv run ruff format --check && uv run lint-imports
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Tests that use the desktop table stub `matchMedia` like this (decision 14):

```ts
const desktop = () => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === DESKTOP, addEventListener: () => {}, removeEventListener: () => {} })))
```


---

### Task 2: Timed-out actions and the last three finished hands

**Branch:** `feat/table-motion-engine` · **Owner:** engine-coder, then qa-tester (adversarial) and frontend (protocol) · **PR:** `feat(poker): mark timed-out actions in the public history and keep the last three finished hands`

Spec §9. The public history says which fold or check the server played because a clock ran out (it lights the red "Tempo esgotado" pill), and the view keeps the last three finished hands, oldest first, so a client stages every hand even when two finish in one update. No rule changes; `RULES_VERSION` stays 4.

**Files:**
- Modify: `backend/app/engine/poker/rules.py`, `backend/app/engine/poker/state.py`, `frontend/src/games/poker/fixtures.ts`, `frontend/src/net/protocol.ts`
- Test: `backend/tests/adversarial/test_poker_hidden_info.py`, `backend/tests/unit/engine/test_poker_rules.py`

**Interfaces:**
- Consumes: the F2 poker engine (`PokerRules`, `PokerState`, `PublicAction`, `HandResult`, `_timeout_action`, `view()`).
- Produces: `RECENT_HANDS = 3`; `PublicAction.timed_out: bool = False`; `Action.timed_out: bool = False` (server only); `PokerState.recent_hands: tuple[HandResult, ...]`; in the view, `history[i]["timed_out"]` and `"recent_hands"` (rendered like `last_hand`). Frontend: `PokerView["history"][i].timed_out: boolean`, `PokerView.recent_hands: LastHand[]`, and the `pokerView()` fixture with `recent_hands: []`.

- [ ] **Step 1: Write the failing tests.**

Apply to `backend/tests/adversarial/test_poker_hidden_info.py`:

```diff
diff --git a/backend/tests/adversarial/test_poker_hidden_info.py b/backend/tests/adversarial/test_poker_hidden_info.py
index 76fdec2..e692720 100644
--- a/backend/tests/adversarial/test_poker_hidden_info.py
+++ b/backend/tests/adversarial/test_poker_hidden_info.py
@@ -61,11 +61,11 @@ def _check_view(state: PokerState, seat: int | None) -> None:
     if view["spy"] is not None:
         assert set(view["spy"]) == {"spy", "target"}
     # By value, not by key name: the live table shows no card but the board dealt so far...
-    live = {k: v for k, v in view.items() if k not in ("you", "last_hand")}
+    live = {k: v for k, v in view.items() if k not in ("you", "last_hand", "recent_hands")}
     assert _cards(live) <= set(state.board)
-    # ...the last hand shows only its board and the hands that reached the showdown...
-    last = view["last_hand"]
-    if last is not None:
+    # ...each finished hand shows only its board and the hands that reached the showdown...
+    finished = [view["last_hand"], *view["recent_hands"]]
+    for last in (h for h in finished if h is not None):
         assert _cards(last) <= set(last["board"]) | {
             c for shown in last["shown"] for c in shown["cards"]
         }
```

Apply to `backend/tests/unit/engine/test_poker_rules.py`:

```diff
diff --git a/backend/tests/unit/engine/test_poker_rules.py b/backend/tests/unit/engine/test_poker_rules.py
index 3508b3c..f282efb 100644
--- a/backend/tests/unit/engine/test_poker_rules.py
+++ b/backend/tests/unit/engine/test_poker_rules.py
@@ -245,6 +245,43 @@ def test_timeouts_check_when_they_can_and_fold_otherwise() -> None:
     assert s.street is Street.FLOP and not s.players[bb].folded
 
 
+def test_a_timeout_marks_its_line_of_the_public_history() -> None:
+    s = table([1000, 1000, 1000], button=0)
+    s = R.apply(s, Action("timeout", 0)).state  # facing the big blind: a fold
+    assert (s.history[-1].seat, s.history[-1].kind, s.history[-1].timed_out) == (0, "fold", True)
+    s = act(s, 1, "call")
+    assert s.history[-1].timed_out is False
+    view = R.view(s, None)
+    assert [line["timed_out"] for line in view["history"]] == [False, False, True, False]
+
+
+def test_a_timeout_that_checks_is_marked_too() -> None:
+    s = table([1000, 1000, 1000], button=0)
+    s = act(s, 0, "call")
+    s = act(s, 1, "call")
+    bb = s.bb_seat
+    assert bb is not None
+    s = R.apply(s, Action("timeout", bb)).state  # nothing to call: a check
+    assert (s.history[-1].seat, s.history[-1].kind, s.history[-1].timed_out) == (bb, "check", True)
+
+
+def test_a_client_cannot_mark_its_own_action_as_a_timeout() -> None:
+    assert R.parse_action(0, {"kind": "fold", "timed_out": True}).timed_out is False
+
+
+def test_the_last_three_finished_hands_stay_public_oldest_first() -> None:
+    s = table([1000, 1000], button=0)
+    finished = []
+    for _ in range(4):
+        finished.append(s.hand_no)
+        s = act(s, s.to_act, "fold")  # type: ignore[arg-type]
+    assert [h.hand_no for h in s.recent_hands] == finished[-3:]
+    assert s.recent_hands[-1] is s.last_hand
+    view = R.view(s, 0)
+    assert [h["hand"] for h in view["recent_hands"]] == finished[-3:]
+    assert view["recent_hands"][-1] == view["last_hand"]
+
+
 def test_acting_out_of_turn_or_checking_a_bet_is_refused() -> None:
     s = table([1000, 1000, 1000], button=0)
     with pytest.raises(EngineError) as turn:
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd backend && uv run pytest tests/unit/engine/test_poker_rules.py tests/adversarial/test_poker_hidden_info.py -q
```

Expected: 5 failed, 31 passed: the adversarial view test (it now reads `recent_hands`) and the four new engine tests (`test_a_timeout_marks_its_line_of_the_public_history`, `test_a_timeout_that_checks_is_marked_too`, `test_a_client_cannot_mark_its_own_action_as_a_timeout`, `test_the_last_three_finished_hands_stay_public_oldest_first`).

- [ ] **Step 3: Change `backend/app/engine/poker/rules.py`.**

Apply to `backend/app/engine/poker/rules.py`:

```diff
diff --git a/backend/app/engine/poker/rules.py b/backend/app/engine/poker/rules.py
index 5859b21..013033a 100644
--- a/backend/app/engine/poker/rules.py
+++ b/backend/app/engine/poker/rules.py
@@ -26,7 +26,9 @@ from app.engine.poker.pots import side_pots, split, uncalled
 from app.engine.poker.state import (
     BOARD_SIZE,
     NEXT_STREET,
+    RECENT_HANDS,
     Action,
+    ActionKind,
     HandResult,
     Phase,
     Player,
@@ -242,7 +244,8 @@ class PokerRules:
     def _timeout_action(self, state: PokerState, seat: SeatId) -> Action:
         me = state.players[seat]
         if state.phase is Phase.BETTING and state.to_act == seat:
-            return Action("check" if state.current_bet == me.bet else "fold", seat)
+            kind: ActionKind = "check" if state.current_bet == me.bet else "fold"
+            return Action(kind, seat, timed_out=True)
         if state.phase is Phase.DISCARDING and me.pending_discard:
             return Action("discard_card", seat, index=0)
         raise EngineError("NOT_YOUR_TURN", "nothing is pending for this seat")
@@ -255,7 +258,8 @@ class PokerRules:
 
     def _fold(self, state: PokerState, action: Action) -> tuple[PokerState, list[Fact]]:
         me = self._actor(state, action.seat)
-        state = self._log(self._set(state, replace(me, folded=True)), me.seat, "fold")
+        state = self._set(state, replace(me, folded=True))
+        state = self._log(state, me.seat, "fold", timed_out=action.timed_out)
         return self._advance(
             state, me.seat, Fact("poker_action", {"seat": me.seat, "kind": "fold"})
         )
@@ -264,7 +268,8 @@ class PokerRules:
         me = self._actor(state, action.seat)
         if state.current_bet > me.bet:
             raise EngineError("ILLEGAL_ACTION", "there is a bet to call")
-        state = self._log(self._set(state, replace(me, acted=True)), me.seat, "check")
+        state = self._set(state, replace(me, acted=True))
+        state = self._log(state, me.seat, "check", timed_out=action.timed_out)
         return self._advance(
             state, me.seat, Fact("poker_action", {"seat": me.seat, "kind": "check"})
         )
@@ -345,8 +350,10 @@ class PokerRules:
         )
         return self._set(state, me)
 
-    def _log(self, state: PokerState, seat: SeatId, kind: str) -> PokerState:
-        line = PublicAction(seat, kind, state.players[seat].bet, state.street)
+    def _log(
+        self, state: PokerState, seat: SeatId, kind: str, timed_out: bool = False
+    ) -> PokerState:
+        line = PublicAction(seat, kind, state.players[seat].bet, state.street, timed_out)
         return replace(state, history=(*state.history, line))
 
     def _needs_action(self, state: PokerState, me: Player) -> bool:
@@ -481,20 +488,22 @@ class PokerRules:
             p.chips - start for p, start in zip(players, state.hand_start_chips, strict=True)
         )
         wild = state.wild_index if self.wild_card(state) is not None else None
+        result = HandResult(
+            hand_no=state.hand_no,
+            board=state.board,
+            wild_index=wild,
+            inverted=state.inverted,
+            shown=shown,
+            pots=pots,
+            deltas=deltas,
+            eliminated=tuple(out),
+        )
         state = replace(
             state,
             players=tuple(players),
             to_act=None,
-            last_hand=HandResult(
-                hand_no=state.hand_no,
-                board=state.board,
-                wild_index=wild,
-                inverted=state.inverted,
-                shown=shown,
-                pots=pots,
-                deltas=deltas,
-                eliminated=tuple(out),
-            ),
+            last_hand=result,
+            recent_hands=(*state.recent_hands, result)[-RECENT_HANDS:],
         )
         facts.append(Fact("hand_over", {"hand": state.hand_no, "deltas": list(deltas)}))
         alive = sum(1 for p in state.players if not p.eliminated)
@@ -748,7 +757,13 @@ class PokerRules:
             "min_raise_to": self.min_raise_to(state),
             "seats": [self._render_seat(p, full) for p in state.players],
             "history": [
-                {"seat": a.seat, "kind": a.kind, "amount": a.amount, "street": a.street.value}
+                {
+                    "seat": a.seat,
+                    "kind": a.kind,
+                    "amount": a.amount,
+                    "street": a.street.value,
+                    "timed_out": a.timed_out,
+                }
                 for a in state.history
             ],
             "events": {
@@ -761,6 +776,7 @@ class PokerRules:
             else {"spy": state.spy.spy, "target": state.spy.target}
             | ({"card": state.spy.card} if full else {}),
             "last_hand": self._render_last_hand(state.last_hand),
+            "recent_hands": [self._render_hand(h) for h in state.recent_hands],
             "you": None,
         }
         if seat is not None and 0 <= seat < len(state.players):
@@ -814,8 +830,9 @@ class PokerRules:
         return out
 
     def _render_last_hand(self, last: HandResult | None) -> dict[str, Any] | None:
-        if last is None:
-            return None
+        return None if last is None else self._render_hand(last)
+
+    def _render_hand(self, last: HandResult) -> dict[str, Any]:
         return {
             "hand": last.hand_no,
             "board": list(last.board),
```

- [ ] **Step 4: Change `backend/app/engine/poker/state.py`.**

Apply to `backend/app/engine/poker/state.py`:

```diff
diff --git a/backend/app/engine/poker/state.py b/backend/app/engine/poker/state.py
index 3caeb88..d4ae968 100644
--- a/backend/app/engine/poker/state.py
+++ b/backend/app/engine/poker/state.py
@@ -29,6 +29,7 @@ BLIND_LEVELS: tuple[tuple[int, int], ...] = (
     (1000, 2000),
 )
 MAX_HAND_LIMIT = 500
+RECENT_HANDS = 3  # finished hands kept public, so a client stages every one of them
 
 
 def blinds_at(level: int) -> tuple[int, int]:
@@ -124,6 +125,7 @@ class PublicAction:
     kind: str  # small_blind | big_blind | fold | check | call | raise | all_in
     amount: int  # the seat's total bet for the street after the action
     street: Street
+    timed_out: bool = False  # the server played it because the seat's clock ran out
 
 
 @dataclass(frozen=True, slots=True)
@@ -192,6 +194,7 @@ class PokerState:
     spy: SpyMark | None = None
     hand_facts: tuple[str, ...] = ()  # public fact names since the last boundary
     last_hand: HandResult | None = None
+    recent_hands: tuple[HandResult, ...] = ()  # the last RECENT_HANDS results, oldest first
     draft_awards: tuple[tuple[SeatId, str], ...] = ()
 
 
@@ -206,3 +209,4 @@ class Action:
     seat: SeatId
     amount: int = 0  # raise: the seat's total bet for the street
     index: int = 0  # play_card / discard_card
+    timed_out: bool = False  # set by the server's timeout only; parse_action never reads it
```

- [ ] **Step 5: Change `frontend/src/games/poker/fixtures.ts`.**

Apply to `frontend/src/games/poker/fixtures.ts`:

```diff
diff --git a/frontend/src/games/poker/fixtures.ts b/frontend/src/games/poker/fixtures.ts
index d2e2057..160f3b2 100644
--- a/frontend/src/games/poker/fixtures.ts
+++ b/frontend/src/games/poker/fixtures.ts
@@ -14,7 +14,7 @@ export function pokerView(over: Partial<PokerView> = {}): PokerView {
     button: 1, small_blind: 2, big_blind: 0, street: 'flop', board: ['KS', '7D', 'QH'], wild_index: null, inverted: false,
     pot: 240, pots: [{ amount: 240, eligible: [0, 1, 2] }], to_act: 0, current_bet: 80, min_raise_to: 160,
     seats: [pokerSeat(0, { bet: 0, chips: 1020 }), pokerSeat(1, { bet: 80 }), pokerSeat(2, { folded: true, in_hand: false, cards: 0 })],
-    history: [], events: { active: [], pending: [] }, draft: { enabled: false, stake: null }, spy: null, last_hand: null,
+    history: [], events: { active: [], pending: [] }, draft: { enabled: false, stake: null }, spy: null, last_hand: null, recent_hands: [],
     you: {
       seat: 0, hole: ['AS', 'KH'], hand_rank: 'pair', chaos_hand: [], legal: ['fold', 'call', 'raise', 'all_in'],
       playable_cards: [], to_call: 80, raise: { min: 160, max: 1020 }, spied: null,
```

- [ ] **Step 6: Change `frontend/src/net/protocol.ts`.**

Apply to `frontend/src/net/protocol.ts`:

```diff
diff --git a/frontend/src/net/protocol.ts b/frontend/src/net/protocol.ts
index 90573be..515957a 100644
--- a/frontend/src/net/protocol.ts
+++ b/frontend/src/net/protocol.ts
@@ -188,11 +188,14 @@ export interface PokerView {
   current_bet: number
   min_raise_to: number
   seats: PokerSeatView[]
-  history: { seat: number; kind: string; amount: number; street: Street }[]
+  /** This hand's public actions; `timed_out` marks the ones the server played when a clock ran out. */
+  history: { seat: number; kind: string; amount: number; street: Street; timed_out: boolean }[]
   events: { active: ChaosEventView[]; pending: ChaosEventView[] }
   draft: { enabled: boolean; stake: string | null }
   spy: { spy: number; target: number; card?: number } | null
   last_hand: LastHand | null
+  /** The last finished hands, oldest first (last_hand is the newest): a client stages each one. */
+  recent_hands: LastHand[]
   you: {
     seat: number
     hole: string[]
```

- [ ] **Step 7: Run the tests and the gate.**

```bash
cd backend && uv run pytest -q && uv run mypy --strict app && uv run ruff check && uv run ruff format --check && uv run lint-imports
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Expected: all pass.

- [ ] **Step 8: Commit, PR, reviews, merge.**

```bash
git add backend/app/engine/poker/rules.py backend/app/engine/poker/state.py backend/tests/adversarial/test_poker_hidden_info.py backend/tests/unit/engine/test_poker_rules.py frontend/src/games/poker/fixtures.ts frontend/src/net/protocol.ts
git commit -m "feat(poker): mark timed-out actions in the public history and keep the last three finished hands"
git push -u origin feat/table-motion-engine
gh pr create --base main --title "feat(poker): mark timed-out actions in the public history and keep the last three finished hands" --body-file <body.md>
```

The PR body says in PT-BR what changed and lists the tests, with no AI trace. The code review and the security review go in as PR comments, fixes land on the branch, and once CI is green: `gh pr merge <n> --squash` (without `--delete-branch`).


---

### Task 3: GSAP, recorded sounds, two-faced cards and the desktop geometry

**Branch:** `feat/table-motion-base` · **Owner:** frontend; README credit (lead) · **PR:** `feat(table): GSAP motion primitives, recorded card and chip sounds, two-faced table cards and the desktop geometry`

Spec §7, §8 and decision 7. The base every later task builds on: GSAP and its two plugins; the effect primitives drawn in the page's clipping fx layer (`table/fx.ts`); a flip that picks the face by angle (`table/flip.ts`); the desktop table's geometry in a 1200 × 680 box (`table/geometry.ts`); `useMedia(DESKTOP)`; `TableCard`, a card with both faces; and the Kenney samples, loaded after the first gesture and played through Web Audio. Nothing on screen changes yet.

**Files:**
- Create: `frontend/src/design/useMedia.ts`, `frontend/src/games/poker/TableCard.tsx`, `frontend/src/table/flip.ts`, `frontend/src/table/fx.ts`, `frontend/src/table/geometry.ts`
- Create (Step 2, not in this document): `frontend/public/sfx/` with 38 MP3 takes and `LICENSE-kenney.txt`
- Modify: `README.md`, `frontend/package-lock.json`, `frontend/package.json`, `frontend/src/audio/sfx.ts`, `frontend/src/design/PlayingCard.tsx`, `frontend/src/index.css`, `frontend/vite.config.ts`
- Test: `frontend/src/audio/sfx.test.ts`, `frontend/src/design/useMedia.test.tsx`, `frontend/src/games/poker/TableCard.test.tsx`, `frontend/src/table/flip.test.ts`, `frontend/src/table/fx.test.ts`, `frontend/src/table/geometry.test.ts`

**Interfaces:**
- Consumes: `fxLayer()` and `Timeline` from `rewards/effects.ts` (`tl.at(ms, fn)`, `tl.onCancel(fn)`, `tl.cancel()`); `PlayingCard`'s faces; `unlockAudio()` in `audio/sfx.ts`.
- Produces: `Sample` (`shuffle | slide | place | shove | fan | lay | collide | stack | handle`), `loadSamples()`, `sample(kind, gain = 0.8)`, `knock()`, `tock()`; `DESKTOP = '(min-width: 64rem)'`, `useMedia(query)`; `TableCard({ motionKey, card, size, wild?, className?, style? })` with `data-card-key`, `data-face` and `tc-down`; `flip(card, { toUp, ms?, delay?, lift? })`; `Point`, `Rect`, `TagTone`, `CHIP_COLORS`, `rectOf`, `spawn`, `ghost`, `Flight`, `coins`, `ripple`, `feltFlash`, `sparks`, `puff`, `slam`, `callout`, `quake`, `camera`; `BOX`, `FELT`, `DESK`, `pct`, `seatPoint`, `betPoint`, `buttonPoint`, `spotlightPoint`, `insideFelt`.

- [ ] **Step 1: Add GSAP.**

```bash
cd frontend && npm install gsap@^3.15.0
```

GSAP's core, MotionPathPlugin and Physics2DPlugin are free (no Club licence) since 3.13. Check `npm audit` stays clean.

- [ ] **Step 2: Add the recorded sounds (lead may run it; the files belong to `frontend`).**

Download Kenney's Casino Audio 1.1 (CC0), check it, and convert the 38 card and chip takes to mono MP3 (Safari does not play every `.ogg`). The reference copy has the same files in `frontend/public/sfx/` of `ref/table-motion`; copying them from there is equivalent.

```bash
OUT=$(git rev-parse --show-toplevel)/frontend/public/sfx && mkdir -p $OUT
T=$(mktemp -d) && cd $T
curl -sL -o casino.zip https://kenney.nl/media/pages/assets/casino-audio/2472606a04-1721639069/kenney_casino-audio.zip
echo "f36250766ac5bc378c13708ddf12a23a8e54a3251f8d482c7536e51b5dbafa18  casino.zip" | sha256sum -c -
mkdir x && unzip -q casino.zip -d x
FF=$(uvx --from imageio-ffmpeg python -c "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())")
for f in card-shuffle card-slide-{1..8} card-place-{1..4} card-shove-{1..4} card-fan-{1..2} chip-lay-{1..3} chips-collide-{1..4} chips-stack-{1..6} chips-handle-{1..6}; do
  $FF -hide_banner -loglevel error -y -i x/Audio/$f.ogg -codec:a libmp3lame -q:a 5 -ac 1 $OUT/$f.mp3
done
cp x/License.txt $OUT/LICENSE-kenney.txt
ls $OUT/*.mp3 | wc -l   # 38
```

- [ ] **Step 3: Write the failing tests.**

Apply to `frontend/src/audio/sfx.test.ts`:

```diff
diff --git a/frontend/src/audio/sfx.test.ts b/frontend/src/audio/sfx.test.ts
index 7cb2381..9cf7099 100644
--- a/frontend/src/audio/sfx.test.ts
+++ b/frontend/src/audio/sfx.test.ts
@@ -75,3 +75,95 @@ describe('sfx', () => {
     }).not.toThrow()
   })
 })
+
+describe('sfx samples (recorded cards and chips)', () => {
+  const started: { rate: number; gain: number }[] = []
+  let now = 0
+  let gain = 1
+
+  /** A Web Audio stand-in that also decodes and plays buffers; `now` is its clock, `gain` the last gain set. */
+  class SampleContext {
+    destination = {}
+    state: AudioContextState = 'suspended'
+    sampleRate = 8000
+    get currentTime() {
+      return now
+    }
+    resume() {
+      this.state = 'running'
+      return Promise.resolve()
+    }
+    createOscillator() {
+      return { type: 'sine', frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: (node: unknown) => node, start: () => {}, stop: () => {} }
+    }
+    createGain() {
+      return {
+        gain: { set value(v: number) { gain = v }, get value() { return gain }, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
+        connect: (node: unknown) => node,
+      }
+    }
+    createBiquadFilter() {
+      return { type: 'lowpass', frequency: { value: 0 }, connect: (node: unknown) => node }
+    }
+    createBuffer(_channels: number, length: number) {
+      return { getChannelData: () => new Float32Array(length) }
+    }
+    decodeAudioData() {
+      return Promise.resolve({} as AudioBuffer)
+    }
+    createBufferSource() {
+      const source = { buffer: null as unknown, playbackRate: { value: 1 }, connect: (node: unknown) => node,
+        start: () => started.push({ rate: source.playbackRate.value, gain }) }
+      return source
+    }
+  }
+
+  beforeEach(() => {
+    started.length = 0
+    now = 0
+    gain = 1
+    vi.stubGlobal('AudioContext', SampleContext)
+    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })))
+  })
+  afterEach(() => vi.unstubAllGlobals())
+
+  it('loads every sample once, after the first gesture, and plays one of the family', async () => {
+    const { loadSamples, sample, unlockAudio } = await freshSfx()
+    sample('slide')
+    expect(started).toEqual([]) // nothing before a gesture
+    unlockAudio()
+    await loadSamples()
+    await loadSamples()
+    expect(fetch).toHaveBeenCalledWith('/sfx/card-slide-1.mp3')
+    expect(fetch).toHaveBeenCalledTimes(38)
+    sample('slide')
+    expect(started).toHaveLength(1)
+    expect(started[0]!.rate).toBeGreaterThanOrEqual(0.94)
+    expect(started[0]!.rate).toBeLessThanOrEqual(1.06)
+  })
+
+  it('plays a family at most once every 38 ms and follows the volume', async () => {
+    const { loadSamples, sample, setVolume, unlockAudio } = await freshSfx()
+    unlockAudio()
+    await loadSamples()
+    sample('lay')
+    sample('lay')
+    expect(started).toHaveLength(1)
+    now = 0.05
+    setVolume(0.5)
+    sample('lay', 0.8)
+    expect(started).toHaveLength(2)
+    expect(started[1]!.gain).toBeCloseTo(0.4)
+    setVolume(0)
+    now = 1
+    sample('lay')
+    expect(started).toHaveLength(2)
+  })
+
+  it('knocks on the table with a short burst of noise', async () => {
+    const { knock, unlockAudio } = await freshSfx()
+    unlockAudio()
+    knock()
+    expect(started).toHaveLength(1)
+  })
+})
```

Create `frontend/src/design/useMedia.test.tsx` (the whole file):

```tsx
import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DESKTOP, useMedia } from './useMedia'

function Probe() {
  return <p>{useMedia(DESKTOP) ? 'desk' : 'phone'}</p>
}

describe('useMedia', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is false where matchMedia does not exist (jsdom, old browsers)', () => {
    render(<Probe />)
    expect(screen.getByText('phone')).toBeInTheDocument()
  })

  it('follows the query as the window crosses it', () => {
    const listeners = new Set<() => void>()
    const query = { matches: true, addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) }
    vi.stubGlobal('matchMedia', vi.fn(() => query))
    render(<Probe />)
    expect(window.matchMedia).toHaveBeenCalledWith('(min-width: 64rem)')
    expect(screen.getByText('desk')).toBeInTheDocument()
    act(() => {
      query.matches = false
      listeners.forEach((f) => f())
    })
    expect(screen.getByText('phone')).toBeInTheDocument()
  })
})
```

Create `frontend/src/games/poker/TableCard.test.tsx` (the whole file):

```tsx
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TableCard } from './TableCard'

describe('TableCard', () => {
  it('announces only the face that is up, and keeps both faces for the motion layer', () => {
    const { container } = render(<><TableCard motionKey="board-0" card="AS" size="felt" /><TableCard motionKey="seat-1-0" card={null} size="sm" /></>)
    expect(screen.getAllByRole('img')).toHaveLength(2)
    expect(screen.getByRole('img', { name: 'ás de espadas' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'carta virada para baixo' })).toBeInTheDocument()
    const [up, down] = container.querySelectorAll('[data-card-key]')
    expect(up).toHaveAttribute('data-face', 'AS')
    expect(up).toHaveAttribute('data-card', 'AS')
    expect(up!.querySelector('.tc-back')).toHaveAttribute('aria-hidden', 'true')
    expect(down).toHaveClass('tc-down')
    expect(down).toHaveAttribute('data-face', 'back')
    expect(down).not.toHaveAttribute('data-card')
  })

  it('names the wild card', () => {
    render(<TableCard motionKey="board-1" card="7D" size="felt" wild />)
    expect(screen.getByRole('img', { name: '7 de ouros, curinga' })).toBeInTheDocument()
  })
})
```

Create `frontend/src/table/flip.test.ts` (the whole file):

```ts
import { describe, expect, it } from 'vitest'
import { flip } from './flip'

function card(down: boolean): HTMLElement {
  const el = document.createElement('span')
  el.className = down ? 'tc tc-down' : 'tc'
  el.innerHTML = '<span class="tc-in"></span>'
  return el
}

describe('flip', () => {
  it('shows the back until the card passes edge-on, then the face, whatever the browser does with 3D', () => {
    const el = card(false)
    const turn = flip(el, { toUp: true })
    expect(el).toHaveClass('tc-down') // starts face down
    turn.progress(0.3)
    expect(el).toHaveClass('tc-down')
    turn.progress(0.75)
    expect(el).not.toHaveClass('tc-down')
    turn.progress(1)
    expect(el).not.toHaveClass('tc-down')
    expect((el.firstElementChild as HTMLElement).style.transform).toBe('') // back to the stylesheet
  })

  it('turns a card face down too (my fold)', () => {
    const el = card(false)
    const turn = flip(el, { toUp: false, ms: 200 })
    expect(el).not.toHaveClass('tc-down')
    turn.progress(1)
    expect(el).toHaveClass('tc-down')
  })
})
```

Create `frontend/src/table/fx.test.ts` (the whole file):

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Timeline } from '../rewards/effects'
import { callout, coins, ghost, spawn } from './fx'

const layer = () => document.querySelector('.reward-fx-layer')!

describe('table fx', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('draws every effect in the clipping layer and removes it when its time is up', () => {
    const tl = new Timeline()
    spawn(tl, 'tm-ripple', { x: 10, y: 20 }, 300)
    expect(layer().querySelectorAll('.tm-ripple')).toHaveLength(1)
    expect(layer().querySelector('.tm-ripple')).toHaveAttribute('aria-hidden', 'true')
    vi.advanceTimersByTime(300)
    expect(layer().querySelectorAll('.tm-ripple')).toHaveLength(0)
  })

  it('flies chips one after the other and lands each in turn', () => {
    const tl = new Timeline()
    const landed: number[] = []
    const end = coins(tl, { x: 0, y: 0 }, { x: 100, y: 0 }, 3, { arc: 50, ms: 500, stagger: 70, land: (i) => landed.push(i) })
    expect(end).toBe(640)
    vi.advanceTimersByTime(1)
    expect(layer().querySelectorAll('.tm-coin')).toHaveLength(1)
    vi.advanceTimersByTime(140)
    expect(layer().querySelectorAll('.tm-coin')).toHaveLength(3)
    vi.advanceTimersByTime(500)
    expect(landed).toEqual([0, 1, 2])
    vi.advanceTimersByTime(100)
    expect(layer().querySelectorAll('.tm-coin')).toHaveLength(0)
  })

  it('cancels everything at once', () => {
    const tl = new Timeline()
    coins(tl, { x: 0, y: 0 }, { x: 100, y: 0 }, 4, { arc: 50, ms: 500, stagger: 10 })
    vi.advanceTimersByTime(50)
    tl.cancel()
    expect(layer().children).toHaveLength(0)
  })

  it('puts a callout over a point in its tone, still when asked', () => {
    const tl = new Timeline()
    callout(tl, { x: 50, y: 50 }, 'Aumentou para 80', 'gold', 1400)
    callout(tl, { x: 90, y: 50 }, 'Passou', 'plain', 1400, true)
    const [gold, plain] = layer().querySelectorAll('.tm-tag')
    expect(gold).toHaveTextContent('Aumentou para 80')
    expect(gold).toHaveClass('tm-tag-gold')
    expect(plain).toHaveClass('tm-tag-plain')
    vi.advanceTimersByTime(1800)
    expect(layer().querySelector('.tm-tag')).toBeNull()
  })

  it('replays a node the table dropped, where it was, without its layout classes moving it', () => {
    const tl = new Timeline()
    const card = document.createElement('span')
    card.className = 'absolute -translate-x-1/2'
    card.style.left = '40%'
    const holder = ghost(tl, card, { x: 200, y: 120, w: 40, h: 56 }, 900)
    expect(holder.parentElement).toBe(layer())
    expect(holder.style.width).toBe('40px')
    expect(card.parentElement).toBe(holder)
    expect(card.style.position).toBe('static')
    expect(card.style.left).toBe('auto')
    vi.advanceTimersByTime(900)
    expect(holder.isConnected).toBe(false)
  })
})
```

Create `frontend/src/table/geometry.test.ts` (the whole file):

```ts
import { describe, expect, it } from 'vitest'
import { BOX, DESK, betPoint, buttonPoint, insideFelt, pct, seatPoint, spotlightPoint } from './geometry'

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

describe('desktop table geometry (layout A)', () => {
  it('puts me at the bottom and the others clockwise on the rim', () => {
    expect(seatPoint(0, 6)).toEqual({ x: 600, y: 630 })
    const top = seatPoint(3, 6)
    expect(top.x).toBeCloseTo(600)
    expect(top.y).toBeCloseTo(70)
    expect(seatPoint(1, 6).x).toBeLessThan(600) // seat + 1 sits on my left
    expect(pct({ x: 600, y: 340 })).toEqual({ left: 50, top: 50 })
  })

  it('keeps bets on the felt, clear of the board, for 2 to 6 seats', () => {
    for (let n = 2; n <= 6; n++) {
      for (let k = 0; k < n; k++) {
        const bet = betPoint(k, n)
        expect(insideFelt(bet)).toBe(true)
        expect(Math.abs(bet.x - DESK.board.x) > 216 || Math.abs(bet.y - DESK.board.y) > 66).toBe(true)
      }
    }
  })

  it('puts the dealer disc on the felt near its seat, away from that seat’s bet', () => {
    for (let n = 2; n <= 6; n++) {
      for (let k = 1; k < n; k++) {
        const disc = buttonPoint(k, n)
        expect(insideFelt(disc)).toBe(true)
        expect(dist(disc, betPoint(k, n))).toBeGreaterThan(40)
        expect(dist(disc, seatPoint(k, n))).toBeLessThan(110)
      }
    }
    expect(buttonPoint(0, 4)).toEqual(DESK.myButton)
  })

  it('lights the felt in front of whoever is to act', () => {
    expect(spotlightPoint(0, 4)).toEqual({ x: 600, y: 530 })
    const top = spotlightPoint(2, 4)
    expect(top.y).toBeGreaterThan(seatPoint(2, 4).y)
    expect(top.y).toBeLessThan(BOX.h / 2)
  })
})
```

- [ ] **Step 4: Run them and watch them fail.**

```bash
cd frontend && npx vitest run src/audio/sfx.test.ts src/design/useMedia.test.tsx src/games/poker/TableCard.test.tsx src/table
```

Expected: every new test file fails to import its module (`./flip`, `./fx`, `./geometry`, `./TableCard`, `./useMedia`), and in `sfx.test.ts` three tests fail with `knock is not a function`, `loadSamples is not a function` and `sample is not a function`.

- [ ] **Step 5: Create `frontend/src/design/useMedia.ts`.**

Create `frontend/src/design/useMedia.ts` (the whole file):

```ts
import { useSyncExternalStore } from 'react'

/** Tailwind's `lg`: the desktop poker table (layout A) from here up. */
export const DESKTOP = '(min-width: 64rem)'

const listQuery = (query: string) => (typeof window === 'undefined' ? undefined : window.matchMedia?.(query))

/** Whether a media query matches now; false where matchMedia does not exist (jsdom). */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = listQuery(query)
      list?.addEventListener('change', notify)
      return () => list?.removeEventListener('change', notify)
    },
    () => listQuery(query)?.matches === true,
    () => false,
  )
}
```

- [ ] **Step 6: Create `frontend/src/games/poker/TableCard.tsx`.**

Create `frontend/src/games/poker/TableCard.tsx` (the whole file):

```tsx
import type { CSSProperties } from 'react'
import { cx } from '../../design/cx'
import { type CardSize, PlayingCard } from '../../design/PlayingCard'

export interface TableCardProps {
  /** The motion layer's key for this spot: `seat-2-0`, `board-3`, `me-1`. */
  motionKey: string
  /** The card when it is known and up; null is a card face down. */
  card: string | null
  size: CardSize
  wild?: boolean
  className?: string
  style?: CSSProperties
}

/**
 * A poker table card with both faces, so the motion layer can turn it over (table/flip.ts). Only
 * the face up is announced; `tc-down` hides the front (index.css), whatever the browser does with 3D.
 */
export function TableCard({ motionKey, card, size, wild = false, className, style }: TableCardProps) {
  const down = card === null
  return (
    <span data-card-key={motionKey} data-face={card ?? 'back'} data-card={card ?? undefined} style={style}
      className={cx('tc relative block', down && 'tc-down', className)}>
      <span className="tc-in block">
        {card !== null && (
          <span className="tc-front block">
            <PlayingCard card={card} size={size} wild={wild} entrance={false} />
          </span>
        )}
        <span className={cx('tc-back block', card !== null && 'absolute inset-0')} aria-hidden={down ? undefined : true}>
          <PlayingCard card={null} size={size} entrance={false} />
        </span>
      </span>
    </span>
  )
}
```

- [ ] **Step 7: Create `frontend/src/table/flip.ts`.**

Create `frontend/src/table/flip.ts` (the whole file):

```ts
import { gsap } from 'gsap'

/**
 * Turns a table card (TableCard) over in 3D. The face shown follows the angle (spec decision 7):
 * past edge-on the card gets or loses `tc-down`, so a browser that flattens the 3D still shows the
 * back, never a mirrored front. At the end the inline transform goes and the stylesheet rules again.
 */
export function flip(card: Element, opts: { toUp: boolean; ms?: number; delay?: number; lift?: number }): gsap.core.Timeline {
  const inner = card.querySelector('.tc-in')
  const from = opts.toUp ? 180 : 0
  const to = opts.toUp ? 0 : 180
  const lift = opts.lift ?? 1.08
  const s = (opts.ms ?? 340) / 1000
  const face = () => {
    const angle = ((Number(gsap.getProperty(inner, 'rotationY')) % 360) + 360) % 360
    card.classList.toggle('tc-down', angle > 90 && angle < 270)
  }
  gsap.set(inner, { rotationY: from, transformPerspective: 800 })
  face()
  return gsap.timeline({ delay: (opts.delay ?? 0) / 1000 })
    .to(inner, { rotationY: to, duration: s, ease: 'power2.inOut', onUpdate: face }, 0)
    .to(card, { scale: lift, duration: s / 2, yoyo: true, repeat: 1, ease: 'sine.out' }, 0)
    .add(() => {
      gsap.set(inner, { clearProps: 'transform' })
      card.classList.toggle('tc-down', !opts.toUp)
    })
}
```

- [ ] **Step 8: Create `frontend/src/table/fx.ts`.**

Create `frontend/src/table/fx.ts` (the whole file):

```ts
import { gsap } from 'gsap'
import { MotionPathPlugin } from 'gsap/MotionPathPlugin'
import { Physics2DPlugin } from 'gsap/Physics2DPlugin'
import { fxLayer, type Timeline } from '../rewards/effects'

gsap.registerPlugin(MotionPathPlugin, Physics2DPlugin)

/*
 * The table's motion primitives (spec "Mesa de poker: espaço, movimento e vitórias", §4). Every
 * effect draws in the page's clipping fx layer at viewport coordinates, GSAP moves it, and the
 * caller's Timeline removes it: fake timers drive the tests and a skip is one cancel(). Nothing
 * here checks reduced motion; the motion planner never calls these under it.
 */

export interface Point { x: number; y: number }
/** A box at viewport coordinates, by its center. */
export interface Rect extends Point { w: number; h: number }
export type TagTone = 'plain' | 'gold' | 'dim' | 'danger' | 'small'

export const CHIP_COLORS = ['#f3ebd9', '#6b1020', '#14583c']
const GOLD = ['#f3dd92', '#ffd36b', '#fff6d6', '#d4af37']
const jitter = (d: number) => (Math.random() * 2 - 1) * d

export function rectOf(el: Element): Rect {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }
}

/** An element in the clipping layer, centered on a point; removed after `ms` or on cancel. */
export function spawn(tl: Timeline, className: string, at: Point, ms: number): HTMLElement {
  const el = document.createElement('div')
  el.className = `tm ${className}`
  el.setAttribute('aria-hidden', 'true')
  fxLayer().appendChild(el)
  gsap.set(el, { xPercent: -50, yPercent: -50, x: at.x, y: at.y })
  const done = () => {
    gsap.killTweensOf(el)
    el.remove()
  }
  tl.at(ms, done)
  tl.onCancel(done)
  return el
}

/**
 * A node the table no longer shows (a folded card, a gathered bet), replayed over the page from
 * where it was. Its layout classes and inline position are neutralized: the holder places it.
 */
export function ghost(tl: Timeline, node: Element, rect: Rect, ms: number): HTMLElement {
  const holder = spawn(tl, 'tm-ghost', rect, ms)
  holder.style.width = `${rect.w}px`
  holder.style.height = `${rect.h}px`
  const el = node as HTMLElement
  Object.assign(el.style, { position: 'static', left: 'auto', top: 'auto', translate: 'none', transform: 'none', margin: '0', opacity: '1' })
  holder.appendChild(el)
  return holder
}

export interface Flight {
  arc: number
  ms: number
  stagger: number
  delay?: number
  /** Runs as each chip touches down, in order. */
  land?: (i: number) => void
}

/** Clay chips arcing from one point to another, flipping in the air. Returns when the last one lands (ms). */
export function coins(tl: Timeline, from: Point, to: Point, count: number, f: Flight): number {
  const delay = f.delay ?? 0
  for (let i = 0; i < count; i++) {
    const start = delay + i * f.stagger
    tl.at(start, () => {
      const sx = from.x + jitter(8), sy = from.y + jitter(6), ex = to.x + jitter(2), ey = to.y + jitter(2)
      const c = spawn(tl, 'tm-coin', { x: sx, y: sy }, f.ms + 60)
      c.style.setProperty('--c', CHIP_COLORS[i % CHIP_COLORS.length]!)
      const mid = { x: (sx + ex) / 2 + jitter(12), y: Math.min(sy, ey) - f.arc + jitter(10) }
      const s = f.ms / 1000
      gsap.timeline()
        .to(c, { motionPath: { path: [{ x: sx, y: sy }, mid, { x: ex, y: ey }], curviness: 1.1 }, duration: s, ease: 'power1.inOut' }, 0)
        // Flat rotationX reads as a coin flipping; a perspective here would stretch it toward the layer's corner,
        // where its untransformed box sits.
        .to(c, { rotationX: 720, duration: s, ease: 'none' }, 0)
        .to(c, { scale: 1.35, duration: s / 2, yoyo: true, repeat: 1, ease: 'sine.out' }, 0)
    })
    tl.at(start + f.ms, () => f.land?.(i))
  }
  return delay + (count - 1) * f.stagger + f.ms
}

/** A ring on the felt, flattened like the table (a knock, a landing bet). */
export function ripple(tl: Timeline, at: Point, scale = 3.2, strong = false): void {
  const e = spawn(tl, strong ? 'tm-ripple tm-ripple-strong' : 'tm-ripple', at, 760)
  gsap.fromTo(e, { scale: 0.5, opacity: 0.95 }, { scale, opacity: 0, duration: strong ? 0.75 : 0.65, ease: 'power2.out' })
}

/** A warm light on the felt (under a bet, a river, a winner). */
export function feltFlash(tl: Timeline, at: Point, size = 1): void {
  const e = spawn(tl, 'tm-flash', at, 700)
  gsap.fromTo(e, { scale: 0.4 * size, opacity: 0.95 }, { scale: 1.5 * size, opacity: 0, duration: 0.65, ease: 'power2.out' })
}

/** Gold sparks thrown up, falling back under gravity. */
export function sparks(tl: Timeline, at: Point, count: number, power = 1, colors = GOLD): void {
  for (let i = 0; i < count; i++) {
    const p = spawn(tl, 'tm-spark', at, 1000)
    p.style.background = colors[i % colors.length]!
    gsap.to(p, { duration: 0.55 + Math.random() * 0.4, physics2D: { velocity: (140 + Math.random() * 220) * power, angle: -170 + Math.random() * 160, gravity: 900 },
      opacity: 0, scale: 0.2 + Math.random() * 0.4, ease: 'none' })
  }
}

/** A little felt dust where a card lands. */
export function puff(tl: Timeline, at: Point, count = 8): void {
  for (let i = 0; i < count; i++) {
    const p = spawn(tl, 'tm-puff', { x: at.x + jitter(16), y: at.y + jitter(3) }, 850)
    const left = Math.random() < 0.5
    gsap.to(p, { duration: 0.45 + Math.random() * 0.35, physics2D: { velocity: 30 + Math.random() * 65, angle: left ? 165 + Math.random() * 40 : -25 + Math.random() * 40, gravity: -30 },
      scale: 1.6 + Math.random() * 1.6, opacity: 0, ease: 'none' })
  }
}

/** A number that slams onto the felt, then shrinks away into the bet's pill. Returns its length (ms). */
export function slam(tl: Timeline, at: Point, text: string, size: number, holdMs: number): number {
  const total = 220 + 160 + holdMs + 300
  const e = spawn(tl, 'tm-slam', at, total)
  e.textContent = text
  e.style.fontSize = `${size}px`
  gsap.timeline()
    .fromTo(e, { scale: 3, opacity: 0, filter: 'blur(8px)' }, { scale: 1, opacity: 1, filter: 'blur(0px)', duration: 0.22, ease: 'power4.in' })
    .to(e, { scale: 1.07, duration: 0.08, yoyo: true, repeat: 1 })
    .to(e, { opacity: 0, scale: 0.45, y: at.y + 34, duration: 0.3, delay: holdMs / 1000, ease: 'power2.in' })
  tl.at(220, () => ripple(tl, { x: at.x, y: at.y + size * 0.35 }, 3, true))
  return total
}

/** The pill over a seat that says what it did ("Aumentou para 80"); `still` under reduced motion. */
export function callout(tl: Timeline, at: Point, text: string, tone: TagTone, ms: number, still = false): void {
  const e = spawn(tl, `tm-tag tm-tag-${tone}`, at, ms + 400)
  e.textContent = text
  if (still) return
  gsap.timeline()
    .fromTo(e, { scale: 0.3, opacity: 0, y: at.y + 12 }, { scale: 1, opacity: 1, y: at.y, duration: 0.4, ease: 'back.out(2.6)' })
    .to(e, { opacity: 0, y: at.y - 10, duration: 0.35, delay: Math.max(0, ms / 1000 - 0.4), ease: 'power1.in' })
}

/** Pushes the camera toward a point of `stage` (a scale around it); 1 brings it back. */
export function camera(stage: HTMLElement, at: Point, scale: number, ms: number, ease = 'power2.inOut'): void {
  const r = stage.getBoundingClientRect()
  gsap.to(stage, { scale, transformOrigin: `${at.x - r.left}px ${at.y - r.top}px`, duration: ms / 1000, ease })
}
```

- [ ] **Step 9: Create `frontend/src/table/geometry.ts`.**

Create `frontend/src/table/geometry.ts` (the whole file):

```ts
/**
 * The desktop table (spec §3, layout A) in pixels of a 1200 x 680 box, the size of the approved
 * mockup's table; components place things in percents of the real box (`pct`). The felt is an
 * ellipse; seat k = 0 is me, at the bottom, and the others follow clockwise, as play moves.
 */
export interface Pt { x: number; y: number }
export interface Pct { left: number; top: number }

export const BOX = { w: 1200, h: 680 }
/** The felt, without its lacquer rail. */
export const FELT = { x: 50, y: 70, w: 1100, h: 560 }
const CX = FELT.x + FELT.w / 2
const CY = FELT.y + FELT.h / 2
const RX = FELT.w / 2
const RY = FELT.h / 2

export const DESK = {
  board: { x: 600, y: 344 },
  /** The pot pile's foot, under the board. */
  pot: { x: 600, y: 440 },
  deck: { x: 338, y: 344 },
  myCards: { x: 600, y: 580 },
  myBet: { x: 600, y: 514 },
  /** The right edge of my hand's name, left of my cards. */
  myName: { x: 516, y: 584 },
  myChaos: { x: 764, y: 584 },
  myButton: { x: 692, y: 632 },
} as const

export const pct = (p: Pt): Pct => ({ left: (p.x / BOX.w) * 100, top: (p.y / BOX.h) * 100 })

const angle = (k: number, n: number) => Math.PI / 2 + (2 * Math.PI * k) / n

/** The center of seat k's plate, on the rim of the felt. */
export function seatPoint(k: number, n: number): Pt {
  const a = angle(k, n)
  return { x: Math.round((CX + RX * Math.cos(a)) * 100) / 100, y: Math.round((CY + RY * Math.sin(a)) * 100) / 100 }
}

/** Where seat k's bet lies: 64% of the way out from the center; mine just above my cards. */
export function betPoint(k: number, n: number): Pt {
  if (k === 0) return DESK.myBet
  const a = angle(k, n)
  return { x: CX + RX * 0.64 * Math.cos(a), y: CY + RY * 0.64 * Math.sin(a) }
}

/** The dealer disc: 62 px from the plate toward the center, 74 px to the side, clear of the bet. */
export function buttonPoint(k: number, n: number): Pt {
  if (k === 0) return DESK.myButton
  const s = seatPoint(k, n)
  const dx = CX - s.x, dy = CY - s.y, len = Math.hypot(dx, dy)
  return { x: s.x + (dx / len) * 62 + (-dy / len) * 74, y: s.y + (dy / len) * 62 + (dx / len) * 74 }
}

/** The light on the felt in front of whoever is to act. */
export function spotlightPoint(k: number, n: number): Pt {
  if (k === 0) return { x: 600, y: 530 }
  const s = seatPoint(k, n)
  return { x: s.x + (CX - s.x) * 0.3, y: s.y + (CY - s.y) * 0.3 }
}

export function insideFelt(p: Pt): boolean {
  return ((p.x - CX) / RX) ** 2 + ((p.y - CY) / RY) ** 2 <= 1
}
```

- [ ] **Step 10: Change `README.md`.**

Apply to `README.md`:

```diff
diff --git a/README.md b/README.md
index f97ad4d..39d3fef 100644
--- a/README.md
+++ b/README.md
@@ -98,3 +98,8 @@ whose name does not end in `_test`.
   only through Caddy, and talks to Postgres as a role that is not a superuser.
 
 The full design lives in `docs/superpowers/specs/2026-09-29-curinga-design.md`.
+
+## Credits
+
+Card and chip sounds: [Casino Audio](https://kenney.nl/assets/casino-audio) by Kenney (CC0), in
+`frontend/public/sfx` with its license.
```

- [ ] **Step 11: Change `frontend/package.json`.**

Apply to `frontend/package.json`:

```diff
diff --git a/frontend/package.json b/frontend/package.json
index 365c4f4..cb9650c 100644
--- a/frontend/package.json
+++ b/frontend/package.json
@@ -19,6 +19,7 @@
     "@fontsource/limelight": "^5.3.0",
     "@tanstack/react-query": "^5.104.0",
     "canvas-confetti": "^1.9.4",
+    "gsap": "^3.15.0",
     "i18next": "^26.4.2",
     "motion": "^13.4.6",
     "openapi-fetch": "^0.17.0",
```

- [ ] **Step 12: Change `frontend/src/audio/sfx.ts`.**

Apply to `frontend/src/audio/sfx.ts`:

```diff
diff --git a/frontend/src/audio/sfx.ts b/frontend/src/audio/sfx.ts
index a511a7f..2665e31 100644
--- a/frontend/src/audio/sfx.ts
+++ b/frontend/src/audio/sfx.ts
@@ -1,4 +1,7 @@
-/** Small synthesized sound effects (no assets). CC0 samples replace them in F6. */
+/**
+ * Sound effects: recorded cards and chips (Kenney's Casino Audio, CC0, in public/sfx) and small
+ * synthesized cues for the rest (ticks, chords, thumps).
+ */
 export type Sfx = 'card' | 'chips' | 'chaos' | 'win' | 'lose' | 'click' | 'fold'
 
 let ctx: AudioContext | null = null
@@ -16,6 +19,62 @@ export function unlockAudio(): void {
   if (typeof AudioContext === 'undefined') return
   ctx ??= new AudioContext()
   if (ctx.state === 'suspended') void ctx.resume()
+  void loadSamples()
+}
+
+/** The recorded families; each has a few takes, one drawn at random every time. */
+export type Sample = 'shuffle' | 'slide' | 'place' | 'shove' | 'fan' | 'lay' | 'collide' | 'stack' | 'handle'
+
+const takes = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name}-${i + 1}`)
+const SAMPLES: Record<Sample, string[]> = {
+  shuffle: ['card-shuffle'],
+  slide: takes('card-slide', 8),
+  place: takes('card-place', 4),
+  shove: takes('card-shove', 4),
+  fan: takes('card-fan', 2),
+  lay: takes('chip-lay', 3),
+  collide: takes('chips-collide', 4),
+  stack: takes('chips-stack', 6),
+  handle: takes('chips-handle', 6),
+}
+const buffers = new Map<Sample, AudioBuffer[]>()
+const lastPlayed = new Map<Sample, number>()
+let loading: Promise<void> | null = null
+
+/** Fetches and decodes every take once; unlockAudio starts it inside the first gesture. */
+export function loadSamples(): Promise<void> {
+  if (loading) return loading
+  if (!ctx) return Promise.resolve()
+  const audio = ctx
+  loading = Promise.all((Object.entries(SAMPLES) as [Sample, string[]][]).map(async ([kind, files]) => {
+    const decoded = await Promise.all(files.map(async (file) => {
+      try {
+        const response = await fetch(`/sfx/${file}.mp3`)
+        return await audio.decodeAudioData(await response.arrayBuffer())
+      } catch {
+        return null // a missing take only makes its family smaller
+      }
+    }))
+    buffers.set(kind, decoded.filter((b): b is AudioBuffer => b !== null))
+  })).then(() => undefined)
+  return loading
+}
+
+/** One take of a family, its speed varied by up to 6% so repeats never sound mechanical; a family plays at most once every 38 ms. */
+export function sample(kind: Sample, gain = 0.8): void {
+  if (!ctx || volume === 0) return
+  const list = buffers.get(kind)
+  if (!list || list.length === 0) return
+  const now = ctx.currentTime
+  if (now - (lastPlayed.get(kind) ?? -Infinity) < 0.038) return
+  lastPlayed.set(kind, now)
+  const source = ctx.createBufferSource()
+  source.buffer = list[Math.floor(Math.random() * list.length)]!
+  source.playbackRate.value = 0.94 + Math.random() * 0.12
+  const amp = ctx.createGain()
+  amp.gain.value = gain * volume
+  source.connect(amp).connect(ctx.destination)
+  source.start()
 }
 
 function tone(audio: AudioContext, freq: number, start: number, duration: number, type: OscillatorType, gain: number): void {
@@ -100,6 +159,32 @@ export function fanfare(): void {
   ;[523, 659, 784, 1046].forEach((freq, i) => tone(audio, freq, i * 0.11, 0.5, 'triangle', 0.12))
 }
 
+/** A knuckle on the felt (a check): a short burst of low noise and a dull thud. */
+export function knock(): void {
+  if (!ctx || volume === 0) return
+  const audio = ctx
+  const length = Math.floor(audio.sampleRate * 0.07)
+  const buffer = audio.createBuffer(1, length, audio.sampleRate)
+  const data = buffer.getChannelData(0)
+  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3
+  const source = audio.createBufferSource()
+  source.buffer = buffer
+  const filter = audio.createBiquadFilter()
+  filter.type = 'lowpass'
+  filter.frequency.value = 850
+  const amp = audio.createGain()
+  amp.gain.value = 1.1 * volume
+  source.connect(filter).connect(amp).connect(audio.destination)
+  source.start()
+  glide(audio, 150, 60, 0, 0.1, 'sine', 0.4)
+}
+
+/** The last seconds of a decision clock, once a second. */
+export function tock(): void {
+  if (!ctx || volume === 0) return
+  tone(ctx, 1250, 0, 0.05, 'square', 0.035)
+}
+
 /** The fan's sweep behind the board. */
 export function sweep(): void {
   if (!ctx || volume === 0) return
```

- [ ] **Step 13: Change `frontend/src/design/PlayingCard.tsx`.**

Apply to `frontend/src/design/PlayingCard.tsx`:

```diff
diff --git a/frontend/src/design/PlayingCard.tsx b/frontend/src/design/PlayingCard.tsx
index fb92266..e6fd432 100644
--- a/frontend/src/design/PlayingCard.tsx
+++ b/frontend/src/design/PlayingCard.tsx
@@ -4,9 +4,9 @@ import { SUITS, rankLabel, suitOf } from './cards'
 import { cx } from './cx'
 import { springs, usePrefersReducedMotion } from './motion'
 
-type Size = 'xs' | 'sm' | 'board' | 'hand' | 'md'
+export type CardSize = 'xs' | 'sm' | 'board' | 'hand' | 'md' | 'felt' | 'mine'
 
-const SIZES: Record<Size, { box: string; index: string; pip: string }> = {
+const SIZES: Record<CardSize, { box: string; index: string; pip: string }> = {
   // Face-down cards peeking behind an opponent's plate: 24 x 34 on a phone, 40 x 56 from sm.
   xs: { box: 'h-[2.125rem] w-6 sm:h-14 sm:w-10', index: 'text-[0.625rem] sm:text-xs', pip: 'text-xl max-sm:hidden' },
   sm: { box: 'h-14 w-10', index: 'text-xs', pip: 'text-xl' },
@@ -15,6 +15,9 @@ const SIZES: Record<Size, { box: string; index: string; pip: string }> = {
   // My poker cards in the seat bar: small on a phone, large in the desktop side column.
   hand: { box: 'h-14 w-10 lg:h-24 lg:w-16', index: 'text-xs lg:text-base', pip: 'text-xl lg:text-4xl' },
   md: { box: 'h-20 w-14 sm:h-24 sm:w-16', index: 'text-sm sm:text-base', pip: 'text-3xl sm:text-4xl' },
+  // The desktop table (layout A): the board 72 x 100, my cards 84 x 118 on the felt.
+  felt: { box: 'h-[100px] w-[72px]', index: 'text-[17px]', pip: 'text-[38px]' },
+  mine: { box: 'h-[118px] w-[84px]', index: 'text-[19px]', pip: 'text-[46px]' },
 }
 
 const DEALT = { y: 0, rotate: 0, opacity: 1 }
@@ -23,18 +26,20 @@ const FROM_SHOE = { y: -24, rotate: -6, opacity: 0 }
 export interface PlayingCardProps {
   /** Server card code such as "TH" (ten of hearts); null is a face-down card. */
   card: string | null
-  size?: Size
+  size?: CardSize
+  /** False when something else moves the card in (the poker table's motion layer). */
+  entrance?: boolean
   /** Carries the cursed-card chaos event: a chaos ring plus the word in the accessible name. */
   cursed?: boolean
   /** The poker wild card: the same chaos ring, named as wild. */
   wild?: boolean
 }
 
-export function PlayingCard({ card, size = 'md', cursed = false, wild = false }: PlayingCardProps) {
+export function PlayingCard({ card, size = 'md', entrance = true, cursed = false, wild = false }: PlayingCardProps) {
   const { t } = useTranslation()
   const reduceMotion = usePrefersReducedMotion()
   const dims = SIZES[size]
-  const motionProps = { initial: reduceMotion ? false : FROM_SHOE, animate: DEALT, transition: springs.snap } as const
+  const motionProps = { initial: reduceMotion || !entrance ? false : FROM_SHOE, animate: DEALT, transition: springs.snap } as const
 
   if (card === null) {
     return (
```

- [ ] **Step 14: Change `frontend/src/index.css`.**

Apply to `frontend/src/index.css`:

```diff
diff --git a/frontend/src/index.css b/frontend/src/index.css
index 54249ae..22ee5ea 100644
--- a/frontend/src/index.css
+++ b/frontend/src/index.css
@@ -351,3 +351,96 @@
     display: none;
   }
 }
+
+/* The poker table's motion (table/fx.ts): drawn in the clipping fx layer, removed when it ends. */
+.reward-fx-layer > .tm {
+  left: 0;
+  top: 0;
+  pointer-events: none;
+}
+.tm-coin {
+  --c: #6b1020;
+  width: 22px;
+  height: 22px;
+  border-radius: 50%;
+  background:
+    radial-gradient(circle, var(--c) 0 37%, #fff 38% 41%, var(--c) 42% 62%, transparent 63%),
+    repeating-conic-gradient(var(--c) 0 22deg, #f6f1e4 22deg 34deg);
+  box-shadow: 0 3px 0 rgb(0 0 0 / 0.35);
+}
+.tm-ripple {
+  width: 48px;
+  height: 18px;
+  border-radius: 50%;
+  border: 2px solid rgb(243 221 146 / 0.8);
+}
+.tm-ripple-strong {
+  border-width: 3px;
+  border-color: var(--color-gold-light);
+}
+.tm-flash {
+  width: 260px;
+  height: 130px;
+  border-radius: 50%;
+  mix-blend-mode: screen;
+  background: radial-gradient(closest-side, rgb(255 226 150 / 0.9), rgb(255 226 150 / 0.28) 50%, transparent);
+}
+.tm-spark {
+  width: 5px;
+  height: 5px;
+  border-radius: 50%;
+}
+.tm-puff {
+  width: 6px;
+  height: 6px;
+  border-radius: 50%;
+  background: rgb(214 232 220 / 0.5);
+}
+.tm-slam {
+  font-family: var(--font-display);
+  line-height: 1;
+  white-space: nowrap;
+  color: var(--color-gold-light);
+  text-shadow: 0 3px 0 #5a3d0a, 0 6px 14px rgb(0 0 0 / 0.6);
+}
+/* What a seat did, in a pill over it (spec §4.2). */
+.tm-tag {
+  white-space: nowrap;
+  font: 700 14px/1 var(--font-body);
+  padding: 5px 12px 3px;
+  border-radius: 999px;
+  border: 1px solid rgb(212 175 55 / 0.75);
+  background: var(--color-room);
+  color: var(--color-gold-light);
+  box-shadow: 0 3px 0 rgb(0 0 0 / 0.45);
+}
+.tm-tag-gold {
+  font-size: 15px;
+  color: var(--color-room);
+  border-color: var(--color-gold-light);
+  background: linear-gradient(var(--color-gold-light), var(--color-gold-deep));
+}
+.tm-tag-dim {
+  color: var(--color-ivory-dim);
+  border-color: rgb(200 191 166 / 0.5);
+}
+.tm-tag-danger {
+  color: var(--color-danger);
+  border-color: var(--color-danger);
+}
+.tm-tag-small {
+  font-size: 12px;
+  color: var(--color-ivory-dim);
+}
+.tm-ghost > * {
+  display: block;
+}
+/* A table card's two faces (games/poker/TableCard): tc-down decides which one shows, never backface-visibility. */
+.tc-in {
+  position: relative;
+  transform-style: preserve-3d;
+}
+.tc:not(.tc-down) > .tc-in > .tc-back,
+.tc.tc-down > .tc-in > .tc-front {
+  visibility: hidden;
+}
```

- [ ] **Step 15: Change `frontend/vite.config.ts`.**

Apply to `frontend/vite.config.ts`:

```diff
diff --git a/frontend/vite.config.ts b/frontend/vite.config.ts
index f007f89..465e2d6 100644
--- a/frontend/vite.config.ts
+++ b/frontend/vite.config.ts
@@ -16,6 +16,8 @@ export default defineConfig({
     environment: 'jsdom',
     setupFiles: ['./src/test/setup.ts'],
     include: ['src/**/*.test.{ts,tsx}'],
+    // A staged poker hand is a long run of fake-timer steps; on a busy machine it outgrows the 5 s default.
+    testTimeout: 15_000,
     // CSS is not processed in tests, except index.css: design/contrast.test.ts reads its tokens.
     css: { include: [/src\/index\.css/] },
   },
```

- [ ] **Step 16: Run the tests and the gate.**

```bash
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Expected: all pass.

- [ ] **Step 17: Commit, PR, reviews, merge.**

```bash
git add README.md frontend/package-lock.json frontend/package.json frontend/public/sfx frontend/src/audio/sfx.test.ts frontend/src/audio/sfx.ts frontend/src/design/PlayingCard.tsx frontend/src/design/useMedia.test.tsx frontend/src/design/useMedia.ts frontend/src/games/poker/TableCard.test.tsx frontend/src/games/poker/TableCard.tsx frontend/src/index.css frontend/src/table/flip.test.ts frontend/src/table/flip.ts frontend/src/table/fx.test.ts frontend/src/table/fx.ts frontend/src/table/geometry.test.ts frontend/src/table/geometry.ts frontend/vite.config.ts
git commit -m "feat(table): GSAP motion primitives, recorded card and chip sounds, two-faced table cards and the desktop geometry"
git push -u origin feat/table-motion-base
gh pr create --base main --title "feat(table): GSAP motion primitives, recorded card and chip sounds, two-faced table cards and the desktop geometry" --body-file <body.md>
```

The PR body says in PT-BR what changed and lists the tests, with no AI trace. The code review and the security review go in as PR comments, fixes land on the branch, and once CI is green: `gh pr merge <n> --squash` (without `--delete-branch`).


---

### Task 4: Layout A on the desktop, still

**Branch:** `feat/table-motion-layout` · **Owner:** frontend · **PR:** `feat(poker-ui): the desktop table fills the screen: my cards on the felt, bets as chip stacks, the pot as a pile and one action bar`

Spec §3. From `lg` the room widens to 90rem and `DeskTable` draws layout A: the felt in its lacquered rail as large as the screen allows, the others' plates on the rim, my two cards large on the felt with my hand's name on their left and my chaos cards on their right, every bet as a chip stack on the felt, the pot as a pile with its lines under it, the deck, the dealer's disc, and one action bar under the table. Below `lg` the phone's table stays as F2 drew it, now through `TableCard`. Nothing moves yet.

**Files:**
- Create: `frontend/src/games/poker/ChaosHand.tsx`, `frontend/src/games/poker/DeskTable.tsx`, `frontend/src/games/poker/FeltPieces.tsx`, `frontend/src/games/poker/tableData.ts`, `frontend/src/table/chips.ts`
- Modify: `frontend/src/app/AppShell.tsx`, `frontend/src/games/poker/ActionBar.tsx`, `frontend/src/games/poker/Board.tsx`, `frontend/src/games/poker/PokerTable.tsx`, `frontend/src/games/poker/SeatPlaque.tsx`, `frontend/src/index.css`, `frontend/src/rewards/ladder.ts`, `frontend/src/table/geometry.ts`
- Test: `frontend/src/games/poker/DeskTable.test.tsx`, `frontend/src/table/chips.test.ts`, `frontend/src/table/geometry.test.ts`

**Interfaces:**
- Consumes: Task 3's `TableCard`, `useMedia(DESKTOP)`, `geometry.ts`.
- Produces: `chipsFor(amount, big)`, `potChips(amount, big)`, `stackSpot(i)`, `pileSpot(i)`, `CHIP_BANDS`; `BetStack`, `PotPile`, `Deck`, `DealerDisc`; `ChaosHand({ view, onAction, className?, style? })`; `useTableData(view, names)` and `TableData` (staging, order, my hand, names); `LayoutProps = PokerTableProps & { d: TableData; rootRef }`; `DeskTable(props: LayoutProps)` with `data-layout="wide"`; `ActionBar`'s `row` variant; `SeatPlaque`'s `desk` variant; `Board`'s `felt` size; the hooks of decision 1 on both layouts; the ladder lifts a card by cloning its whole `outerHTML` (a `TableCard` keeps its faces' rule on its own element).

- [ ] **Step 1: Write the failing tests.**

Create `frontend/src/games/poker/DeskTable.test.tsx` (the whole file):

```tsx
import { render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LastHand } from '../../net/protocol'
import { useRewardStore } from '../../rewards/store'
import { chipsFor } from '../../table/chips'
import { pokerSeat, pokerView } from './fixtures'
import { PokerTable } from './PokerTable'

const NAMES = ['ana', 'A Rocha', 'bia']
const desktop = () => vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })))
const keys = () => [...document.querySelectorAll('[data-card-key]')].map((el) => el.getAttribute('data-card-key'))

describe('PokerTable on the desktop (layout A)', () => {
  beforeEach(desktop)
  afterEach(() => {
    vi.unstubAllGlobals()
    useRewardStore.getState().reset()
  })

  it('lays the bets on the felt as stacks, not as pills on the plates', () => {
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} />)
    expect(document.querySelector('[data-layout="wide"]')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'A Rocha' })).queryByText('80')).toBeNull()
    const stack = document.querySelector('[data-bet-key="1"]')!
    expect(stack).toHaveAttribute('data-amount', '80')
    expect(stack.querySelectorAll('[data-chip]')).toHaveLength(chipsFor(80, 40))
    expect(stack).toHaveTextContent('80')
    expect(screen.getByText('Pote 240')).toBeInTheDocument()
    expect(document.querySelector('[data-reward="deck"]')).toBeInTheDocument()
    expect(document.querySelector('[data-reward="dealer"]')).toBeInTheDocument()
  })

  it('puts my cards and my hand on the felt and every action on one bar, a raise in one tap', () => {
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} />)
    const mine = within(screen.getByRole('region', { name: 'Seu lugar' }))
    expect(mine.getByRole('img', { name: 'ás de espadas' })).toBeInTheDocument()
    expect(mine.getByTestId('hand-name')).toHaveTextContent('Par')
    expect(mine.getByText('Sua vez')).toBeInTheDocument()
    expect(mine.getByRole('button', { name: 'Pagar 80' })).toBeInTheDocument()
    expect(mine.getByRole('button', { name: 'Aumentar para 160' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aumentar' })).toBeNull() // no two-tap sizing on the desktop
    expect(screen.queryByRole('region', { name: 'ana' })).toBeNull() // no plate of my own
  })

  it('names every card spot for the motion layer, with the hand in the key', () => {
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} />)
    expect(keys()).toEqual(expect.arrayContaining(['12:board-0', '12:board-2', '12:me-0', '12:me-1', '12:seat-1-0', '12:seat-1-1']))
  })

  it('stages a finished hand on the felt and keeps the live hand in the bar', () => {
    const last: LastHand = {
      hand: 11, board: ['KS', '7D', 'QH', '2C', '9S'], wild_index: null, inverted: false,
      shown: [{ seat: 0, cards: ['QC', 'QD'], rank: 'three_of_a_kind', best: ['QC', 'QD', 'QH', 'KS', '9S'] }],
      pots: [{ amount: 600, winners: [0], eligible: [0, 1] }], deltas: [300, -300, 0], eliminated: [],
    }
    useRewardStore.getState().setReveal({ last, board: 5, flipped: true, results: false })
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} />)
    expect(keys()).toEqual(expect.arrayContaining(['11:me-0', '11:board-4', '12:me-0']))
    const mine = within(screen.getByRole('region', { name: 'Seu lugar' }))
    expect(mine.getByRole('img', { name: 'dama de paus' })).toBeInTheDocument() // the staged hand, on the felt
    expect(mine.getByRole('img', { name: 'ás de espadas' })).toBeInTheDocument() // the live one, in the bar
    expect(mine.getByTestId('hand-name')).toHaveTextContent('Par')
    expect(document.querySelector('[data-bet-key]')).toBeNull() // no bets of the next hand during the staging
    expect(screen.getByText('Pote 600')).toBeInTheDocument()
  })

  it('gives a spectator a plate for every seat, the bottom one included', () => {
    render(<PokerTable view={pokerView({ you: null, seats: [pokerSeat(0, { chips: 1020, bet: 40 }), pokerView().seats[1]!, pokerView().seats[2]!] })} names={NAMES} />)
    expect(screen.getByRole('region', { name: 'ana' })).toHaveTextContent('1.020')
    expect(document.querySelector('[data-bet-key="0"]')).toHaveAttribute('data-amount', '40')
    expect(screen.queryByRole('region', { name: 'Seu lugar' })).toBeNull()
  })
})
```

Create `frontend/src/table/chips.test.ts` (the whole file):

```ts
import { describe, expect, it } from 'vitest'
import { chipsFor, potChips, stackSpot, pileSpot } from './chips'

describe('chip counts', () => {
  it('grows a bet’s stack with its size in big blinds, from 1 to 14 chips', () => {
    expect(chipsFor(10, 20)).toBe(2) // a small blind
    expect(chipsFor(20, 20)).toBe(4) // a big blind
    expect(chipsFor(80, 20)).toBe(7)
    expect(chipsFor(600, 20)).toBe(11)
    expect(chipsFor(2000, 20)).toBe(14)
    expect(chipsFor(1, 20)).toBe(2)
    expect(chipsFor(0, 20)).toBe(0)
    expect(chipsFor(80, 0)).toBe(1) // no blinds known: one chip
  })

  it('piles the pot at 2.6 chips per stack chip, 36 at most', () => {
    expect(potChips(0, 20)).toBe(0)
    expect(potChips(30, 20)).toBe(10) // 4 chips for the blinds, x 2.6
    expect(potChips(1_000_000, 20)).toBe(36)
  })

  it('stacks in columns of seven and piles in five columns from the middle out', () => {
    expect(stackSpot(0)).toEqual({ left: -14, bottom: 0 })
    expect(stackSpot(8)).toEqual({ left: 16, bottom: 4 })
    expect([0, 1, 2, 3, 4].map((i) => pileSpot(i).left)).toEqual([-14, -44, 16, -74, 46])
    expect(pileSpot(5).bottom).toBe(4)
  })
})
```

Apply to `frontend/src/table/geometry.test.ts`:

```diff
diff --git a/frontend/src/table/geometry.test.ts b/frontend/src/table/geometry.test.ts
index 9b4e4c7..ac4c5b3 100644
--- a/frontend/src/table/geometry.test.ts
+++ b/frontend/src/table/geometry.test.ts
@@ -30,6 +30,9 @@ describe('desktop table geometry (layout A)', () => {
         expect(insideFelt(disc)).toBe(true)
         expect(dist(disc, betPoint(k, n))).toBeGreaterThan(40)
         expect(dist(disc, seatPoint(k, n))).toBeLessThan(110)
+        // never toward the rail: above or below the middle, it sits nearer the middle than its plate
+        const seatY = seatPoint(k, n).y
+        if (Math.abs(seatY - 350) > 1) expect(Math.abs(disc.y - 350)).toBeLessThan(Math.abs(seatY - 350))
       }
     }
     expect(buttonPoint(0, 4)).toEqual(DESK.myButton)
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd frontend && npx vitest run src/games/poker src/table
```

Expected: `chips.test.ts` and `DeskTable.test.tsx` fail to import `table/chips`, and `geometry.test.ts` fails `puts the dealer disc on the felt near its seat, away from that seat's bet`.

- [ ] **Step 3: Create `frontend/src/games/poker/ChaosHand.tsx`.**

Create `frontend/src/games/poker/ChaosHand.tsx` (the whole file):

```tsx
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { BevelButton } from '../../design/BevelButton'
import type { ActionPayload, PokerView } from '../../net/protocol'

/** My chaos cards with Jogar and Descartar, as the 21 has them. */
export function ChaosHand({ view, onAction, className, style }: {
  view: PokerView; onAction: (action: ActionPayload) => void; className?: string; style?: CSSProperties
}) {
  const { t } = useTranslation()
  const you = view.you
  if (!you || you.chaos_hand.length === 0) return null
  return (
    <div className={className} style={style}>
      <h3 className="text-sm font-bold">
        {you.legal.includes('discard_card') ? t('blackjack.discardTitle') : t('blackjack.chaosHand')}
      </h3>
      <ul className="mt-1 flex flex-wrap gap-2">
        {you.chaos_hand.map((card, index) => {
          const canPlay = you.legal.includes('play_card') && you.playable_cards.includes(index)
          const canDiscard = you.legal.includes('discard_card') && index < you.chaos_hand.length - 1
          return (
            <li key={`${card}-${index}`} className="flex items-center gap-2 rounded-lg border border-chaos-mint bg-chaos-ink px-2 py-1">
              <span className="text-sm font-semibold text-chaos-text">{t(`events.${card}.name`)}</span>
              {canPlay && <BevelButton size="sm" onClick={() => onAction({ kind: 'play_card', index })}>{t('blackjack.playCard')}</BevelButton>}
              {canDiscard && <BevelButton size="sm" variant="danger" onClick={() => onAction({ kind: 'discard_card', index })}>{t('blackjack.discard')}</BevelButton>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
```

- [ ] **Step 4: Create `frontend/src/games/poker/DeskTable.tsx`.**

Create `frontend/src/games/poker/DeskTable.tsx` (the whole file):

```tsx
import { useState } from 'react'
import { BalancePlaque } from '../../design/BalancePlaque'
import { Countdown } from '../../design/Countdown'
import { cx } from '../../design/cx'
import { potLines } from '../../rewards/handLines'
import { DESK, betPoint, buttonPoint, pct, type Pt, seatPoint } from '../../table/geometry'
import { ChaosCartouche } from '../blackjack/ChaosCartouche'
import { ActionBar } from './ActionBar'
import { Board } from './Board'
import { BetStack, DealerDisc, Deck, PotPile } from './FeltPieces'
import { ChaosHand } from './ChaosHand'
import type { PokerTableProps } from './PokerTable'
import { SeatPlaque } from './SeatPlaque'
import type { TableData } from './tableData'
import { TableCard } from './TableCard'

const at = (p: Pt) => {
  const { left, top } = pct(p)
  return { left: `${left}%`, top: `${top}%` }
}

/**
 * The desktop poker table, layout A "Palco" (spec "Mesa de poker: espaço, movimento e vitórias",
 * §3): the table fills the screen, the others sit on the rim with their bets lying on the felt,
 * my cards lie on the felt at the bottom with my hand's name and my chaos cards beside them, and
 * every action is on one bar under the table.
 */
export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d }: PokerTableProps & { d: TableData }) {
  const { t, format, you, me, held, reveal, staging, order, name, spyNote, spiedIndex, faceUp, marker, myTurn, board, wild, complete, live, hole, handRank, inverted, hand, myStaged } = d
  const n = order.length
  const k = (seat: number) => order.indexOf(seat)
  // The disc stays where the staged hand had it until the table returns to the live hand.
  const [button, setButton] = useState(view.button)
  if (!staging && button !== view.button) setButton(view.button)
  const big = view.blinds.big
  const pot = reveal ? reveal.last.pots.reduce((sum, p) => sum + p.amount, 0) : view.pot
  const pots = reveal ? reveal.last.pots : view.pots
  // My cards on the felt: the live hand, or mine in the hand being staged (the live one waits in the bar).
  const felt: (string | null)[] = staging ? (myStaged ? (reveal!.flipped ? myStaged.cards : [null, null]) : []) : hole
  const feltRank = staging
    ? (myStaged && reveal!.flipped && complete ? t(`poker.hands.${myStaged.rank}`) : null)
    : (handRank && me && !me.folded ? t(`poker.hands.${handRank}`) : null)
  const status = myTurn ? t('blackjack.yourTurn') : view.to_act !== null ? t('blackjack.waitingFor', { name: name(view.to_act) }) : null

  return (
    <div data-reward="table" data-hand={hand} data-layout="wide" className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center justify-between gap-6 px-1">
        <p className="flex items-center gap-3 text-sm font-semibold">
          <span>{view.hand_limit ? t('poker.handOf', { hand: view.hand, total: view.hand_limit }) : t('poker.hand', { hand: view.hand })}</span>
          <i aria-hidden className="h-3.5 w-px bg-gold/50" />
          <span className={cx(view.blinds.doubled && 'text-chaos-mint')}>
            {t('poker.blinds', { small: format(view.blinds.small), big: format(view.blinds.big) })}
          </span>
        </p>
        <div className="flex items-center gap-3">
          {view.draft.stake && (
            <p className="rounded-full border border-chaos-mint bg-chaos-ink px-4 py-1 text-xs font-semibold text-chaos-text">
              {t('blackjack.draftStake')}: <b className="text-chaos-mint">{t(`events.${view.draft.stake}.name`)}</b>
            </p>
          )}
          <ChaosCartouche active={view.events.active} pending={view.events.pending} names={names} />
        </div>
      </div>

      {/* The table box (1200 x 680 in the mockup), as large as the screen allows; the bar sits under it. */}
      <div className="desk-stage relative isolate mx-auto flex w-full flex-col gap-[18px]">
        <div data-reward="stage" className="relative aspect-[30/17] w-full">
          <div aria-hidden data-reward="oval" className="desk-felt felt-rail absolute left-[4.1667%] top-[10.2941%] h-[82.3529%] w-[91.6667%]" />
          <div className="absolute z-[5] -translate-x-1/2 -translate-y-1/2 pt-3" style={at(DESK.board)}>
            {/* The deck rides with the board, 66 px left of its first card, whatever the table's size. */}
            <Deck style={{ left: -66, top: 'calc(50% + 6px)' }} />
            <Board cards={board} wildIndex={wild} pending={reveal?.pending ?? null} hand={hand} felt />
          </div>
          {reveal?.results && !(you && (reveal.last.deltas[you.seat] ?? 0) > 0) ? (
            <ul aria-hidden className="absolute z-[7] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-gold/45 bg-room/85 px-4 py-1.5 text-center text-base font-bold leading-snug"
              style={at(DESK.pot)}>
              {potLines(t, reveal.last, names, format).map((line, i) => <li key={i}>{line}</li>)}
            </ul>
          ) : reveal?.results ? null : (
            <PotPile total={pot} pots={pots} big={big} style={at(DESK.pot)} />
          )}
          {order.map((seat, i) => {
            const staged = d.staged(seat)
            const spot = at(seatPoint(i, n))
            if (staged) {
              if (i === 0 && you) return null // my staged cards lie on the felt, not on a plate
              return (
                <div key={seat} className="absolute z-20 -translate-x-1/2 -translate-y-1/2" style={spot}>
                  <SeatPlaque desk seat={staged.seat} name={name(seat)} isTurn={false} hand={hand}
                    faceUp={staged.faceUp} rank={staged.rank} outcome={staged.outcome} />
                </div>
              )
            }
            if (i === 0 && you) return null
            const data = view.seats[seat]!
            return (
              <div key={seat} className="absolute z-20 -translate-x-1/2 -translate-y-1/2" style={spot}>
                <SeatPlaque desk seat={data} name={name(seat)} isTurn={view.to_act === seat} deadline={deadlines[String(seat)]} hand={hand}
                  faceUp={faceUp(seat)} spiedIndex={spiedIndex(seat)} spyNote={spyNote(seat)} marker={marker(seat)} />
              </div>
            )
          })}
          {!staging && order.map((seat, i) => {
            const bet = view.seats[seat]!.bet
            return bet > 0 ? <BetStack key={seat} seat={seat} amount={bet} big={big} style={at(betPoint(i, n))} /> : null
          })}
          {k(button) >= 0 && <DealerDisc style={at(buttonPoint(k(button), n))} />}
          {rewards}
        </div>

        {you && me && (
          <section aria-label={t('poker.yourSeat')} className="pointer-events-none absolute inset-0 z-30">
            <div className="absolute inset-x-0 top-0 aspect-[30/17]">
              {/* My cards on the felt; my hand's name to their left and my chaos cards to their right ride with them. */}
              <div className="absolute -translate-x-1/2 -translate-y-1/2" style={at(DESK.myCards)}>
                <div data-reward="my-seat" className="flex min-h-[118px] min-w-[150px] justify-center">
                  {felt.map((card, i) => (
                    <span key={`${hand}-${i}`} className={i === 0 ? '-rotate-6 translate-x-1.5' : 'rotate-6 -translate-x-1.5'}>
                      <TableCard motionKey={`${hand}:me-${i}`} card={card} size="mine" />
                    </span>
                  ))}
                </div>
                {feltRank && (
                  <p data-testid={staging ? undefined : 'hand-name'}
                    className="absolute right-full top-1/2 mr-4 -translate-y-1/2 font-display text-[26px] leading-tight whitespace-nowrap text-gold-light [text-shadow:0_2px_0_rgb(0_0_0/0.5)]">
                    {feltRank}
                    {inverted && !staging && <span className="text-base text-chaos-mint"> ({t('poker.inverted')})</span>}
                  </p>
                )}
                {onAction && <ChaosHand view={view} onAction={onAction}
                  className="pointer-events-auto absolute left-full top-1/2 ml-6 w-56 -translate-y-1/2" />}
              </div>
            </div>
            {/* The bar may run wider than the table (a short screen makes the table narrow), up to 78rem. */}
            <div className="pointer-events-auto absolute bottom-0 left-1/2 flex h-[78px] w-[min(calc(100vw-5rem),78rem)] -translate-x-1/2 items-center gap-4 rounded-[20px] border border-gold/45 bg-[linear-gradient(var(--color-room-raised),var(--color-room))] px-4 shadow-[0_18px_30px_-18px_#000]">
              {staging && hole.length > 0 && (
                // While a finished hand is staged on the felt, the live hand (I may be deciding in it) waits here.
                <div data-reward="my-seat" className="flex shrink-0 items-center gap-2">
                  <div className="flex">
                    {hole.map((card, i) => (
                      <span key={`${view.hand}-${i}`} className={i === 0 ? '-rotate-6 translate-x-1' : 'rotate-[5deg] -translate-x-1'}>
                        <TableCard motionKey={`${view.hand}:me-${i}`} card={card} size="sm" />
                      </span>
                    ))}
                  </div>
                  {handRank && !me.folded && (
                    <p data-testid="hand-name" className="font-display text-base whitespace-nowrap text-gold-light">{t(`poker.hands.${handRank}`)}</p>
                  )}
                </div>
              )}
              <div className="flex min-w-0 shrink-0 items-center gap-4">
                <div className="poker-balance">
                  {me.all_in && live && !reveal ? (
                    <p className="font-display text-2xl text-gold-light">{t('poker.allIn')}</p>
                  ) : (
                    <BalancePlaque value={me.chips} held={held} />
                  )}
                </div>
                <p aria-live="polite" className="flex min-h-6 items-center gap-1.5 font-display text-sm whitespace-nowrap text-gold-light">
                  {status}
                  {view.to_act !== null && <Countdown className="text-xs" deadline={deadlines[String(view.to_act)]} />}
                </p>
              </div>
              {onAction && <ActionBar key={`${view.hand}-${view.street}-${view.current_bet}`} row view={view} you={you} onAction={onAction} />}
            </div>
          </section>
        )}
        {you && me && <div aria-hidden className="h-[78px]" />}
        {!you && (
          <p aria-live="polite" className="min-h-6 text-center font-display text-gold-light">
            {view.to_act !== null && t('blackjack.waitingFor', { name: name(view.to_act) })}
            {view.to_act !== null && <Countdown className="ml-2" deadline={deadlines[String(view.to_act)]} />}
          </p>
        )}
      </div>
    </div>
  )
}
```

- [ ] **Step 5: Create `frontend/src/games/poker/FeltPieces.tsx`.**

Create `frontend/src/games/poker/FeltPieces.tsx` (the whole file):

```tsx
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { CHIP_BANDS, chipsFor, pileSpot, potChips, stackSpot } from '../../table/chips'

/*
 * What lies on the desktop felt (spec §3): each bet as a stack of clay chips, the pot as a pile,
 * the deck and the dealer disc. The motion layer finds them by their data hooks.
 */

type ChipStyle = CSSProperties & { '--c': string }

/** One clay chip seen from the side. */
function SideChip({ index, left, bottom, color }: { index: number; left: number; bottom: number; color: string }) {
  const style: ChipStyle = { left, bottom, '--c': color }
  return <i data-chip={index} className="felt-chip" style={style} />
}

/** A bet on the felt: chips in columns of seven and the amount beside them, anchored at the stack's foot. */
export function BetStack({ seat, amount, big, style }: { seat: number; amount: number; big: number; style: CSSProperties }) {
  const { i18n } = useTranslation()
  const n = chipsFor(amount, big)
  const columns = Math.ceil(n / 7)
  return (
    <span data-bet-key={seat} data-amount={amount} className="absolute z-[8] size-0" style={style}>
      <span aria-hidden className="absolute bottom-0 left-0 size-0">
        {Array.from({ length: n }, (_, i) => {
          const spot = stackSpot(i)
          return <SideChip key={i} index={i} left={spot.left} bottom={spot.bottom} color={CHIP_BANDS[Math.floor(i / 3) % 3]!} />
        })}
      </span>
      <span className="absolute bottom-0 whitespace-nowrap rounded-full border border-gold/50 bg-felt-edge/90 px-2.5 pt-0.5 text-sm font-bold text-gold-light tabular-nums"
        style={{ left: 22 + (columns - 1) * 30 }}>
        {new Intl.NumberFormat(i18n.language).format(amount)}
      </span>
    </span>
  )
}

/** The pot as a pile of chips under the board, "Pote X" beside it and the side pots under that. */
export function PotPile({ total, pots, big, style }: { total: number; pots: { amount: number }[]; big: number; style: CSSProperties }) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  if (total === 0) return null
  const n = potChips(total, big)
  return (
    <div data-reward="pot" data-amount={total} className="absolute z-[7] size-0" style={style}>
      <span aria-hidden data-reward="pile" className="absolute bottom-0 left-0 size-0">
        {Array.from({ length: n }, (_, i) => {
          const spot = pileSpot(i)
          return <SideChip key={i} index={i} left={spot.left} bottom={spot.bottom} color={CHIP_BANDS[(spot.column + Math.floor(spot.bottom / 8)) % 3]!} />
        })}
      </span>
      <p className="absolute bottom-0 left-[88px] font-display text-[22px] leading-tight whitespace-nowrap text-gold-light">
        {t('poker.pot', { amount: format(total) })}
        {pots.slice(1).map((pot, i) => (
          <span key={i} className="block font-body text-xs font-semibold text-ivory-dim">{t('poker.sidePot', { amount: format(pot.amount) })}</span>
        ))}
      </p>
    </div>
  )
}

/** The deck the cards come from, with the burned cards under it. */
export function Deck({ style }: { style?: CSSProperties }) {
  return (
    <div aria-hidden data-reward="deck" className="absolute z-[6] size-0" style={style}>
      {Array.from({ length: 6 }, (_, i) => (
        <i key={i} data-layer={i} className="card-back absolute -left-6 -top-[34px] h-[68px] w-12 rounded-[5px] border border-gold shadow-[0_1px_0_rgb(0_0_0/0.45)]"
          style={{ translate: `0 ${-i * 1.2}px` }} />
      ))}
    </div>
  )
}

/** The dealer's disc, on the felt in front of the button's seat. */
export function DealerDisc({ style }: { style: CSSProperties }) {
  return (
    <span aria-hidden data-reward="dealer"
      className="absolute z-[25] grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full pt-0.5 text-[15px] font-bold text-room shadow-[0_3px_0_rgb(0_0_0/0.45),inset_0_-2px_0_rgb(0_0_0/0.15)] [background:radial-gradient(circle_at_35%_30%,#fffaf0,#e9dfc6_60%,#c9bd9f)]"
      style={style}>
      D
    </span>
  )
}
```

- [ ] **Step 6: Create `frontend/src/games/poker/tableData.ts`.**

Create `frontend/src/games/poker/tableData.ts` (the whole file):

```ts
import { useTranslation } from 'react-i18next'
import type { PokerSeatView, PokerView } from '../../net/protocol'
import { useRewardStore } from '../../rewards/store'
import { type Marker } from './SeatPlaque'
import { clockwise } from './seating'

/** A seat as the staging draws it: stacks as they stood in the finished hand, the shown cards turning, the winners lit. */
export interface StagedSeat {
  seat: PokerSeatView
  faceUp?: (string | null)[]
  rank?: string
  outcome: 'won' | 'lost' | null
}

/**
 * What both poker tables draw (the phone's and the desktop's), worked out once: who sits where,
 * what each seat shows (the live hand, or the finished hand the reward layer is staging), my
 * cards, my hand and my turn.
 */
export function useTableData(view: PokerView, names: string[]) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const you = view.you
  const me = you ? view.seats[you.seat] : undefined
  const held = useRewardStore((s) => s.held)
  const reveal = useRewardStore((s) => s.reveal)
  const order = clockwise(view.seats.length, you?.seat ?? null)
  const name = (seat: number) => names[seat] ?? `#${seat + 1}`
  const spy = view.spy

  const spyNote = (seat: number): string | undefined => {
    if (!spy || spy.target !== seat) return undefined
    return you && spy.spy === you.seat ? t('poker.spied') : t('poker.spiedBy', { spy: name(spy.spy), target: name(seat) })
  }
  const spiedIndex = (seat: number): number | null =>
    you?.spied && you.spied.seat === seat && view.seats[seat]!.cards === 2 ? (spy?.card ?? 0) : null
  const faceUp = (seat: number): (string | null)[] | undefined => {
    const shown = view.seats[seat]?.hole
    if (shown && shown.length > 0) return shown // replays show every card
    const index = spiedIndex(seat)
    if (index !== null) return [index === 0 ? you!.spied!.card : null, index === 1 ? you!.spied!.card : null]
    return undefined
  }
  const marker = (seat: number): Marker | null =>
    seat === view.button ? 'D' : seat === view.small_blind ? 'SB' : seat === view.big_blind ? 'BB' : null
  const myTurn = you !== null && view.to_act === you.seat

  // A finished hand staged by the reward layer: the table draws that hand on the seats, not the live one.
  const shownBy = new Map((reveal?.last.shown ?? []).map((s) => [s.seat, s]))
  const winners = new Set((reveal?.last.pots ?? []).flatMap((p) => p.winners))
  const board = reveal ? reveal.last.board.slice(0, reveal.board) : view.board
  const wild = reveal
    ? (reveal.last.wild_index !== null && reveal.last.wild_index < reveal.board ? reveal.last.wild_index : null)
    : view.wild_index
  // Hand names wait for the whole board: during an all-in run-out they would give the result away.
  const complete = !reveal || reveal.board >= reveal.last.board.length
  const staged = (seat: number): StagedSeat | null => {
    if (!reveal) return null
    const data = view.seats[seat]!
    const shown = shownBy.get(seat)
    const delta = reveal.results ? 0 : (reveal.last.deltas[seat] ?? 0)
    return {
      seat: { ...data, chips: data.chips + data.bet - delta, bet: 0, folded: false, all_in: false, cards: 0, eliminated: reveal.results && data.eliminated },
      faceUp: shown ? (reveal.flipped ? shown.cards : [null, null]) : undefined,
      rank: shown && reveal.flipped && complete ? t(`poker.hands.${shown.rank}`) : undefined,
      outcome: reveal.results && shown ? (winners.has(seat) ? 'won' : 'lost') : null,
    }
  }
  // My live hand (I may be deciding in it while a finished hand is staged); none once the match is over.
  const live = view.phase !== 'over'
  const hole = live && me && !me.folded ? (you?.hole ?? []) : []
  const handRank = live ? (you?.hand_rank ?? null) : null
  const staging = reveal !== null
  // The hand the table draws: motion keys carry it, so a new hand remounts every card.
  const hand = reveal ? reveal.last.hand : view.hand
  const myStaged = reveal && you ? shownBy.get(you.seat) : undefined
  return {
    t, format, you, me, held, reveal, staging, order, name, spyNote, spiedIndex, faceUp, marker, myTurn,
    board, wild, complete, staged, live, hole, handRank, inverted: view.inverted, hand, myStaged,
  }
}

export type TableData = ReturnType<typeof useTableData>
```

- [ ] **Step 7: Create `frontend/src/table/chips.ts`.**

Create `frontend/src/table/chips.ts` (the whole file):

```ts
/**
 * How many clay chips a bet or the pot shows on the desktop table (spec §3): a stack grows with
 * the bet in big blinds, so a raise visibly towers over a call at every blind level.
 */
export function chipsFor(amount: number, big: number): number {
  if (amount <= 0) return 0
  if (big <= 0) return 1
  return Math.max(1, Math.min(14, Math.round(2 + 2.2 * Math.log(Math.max(amount / big, 0.5) * 2))))
}

export function potChips(amount: number, big: number): number {
  return Math.round(chipsFor(amount, big) * 2.6) // 36 at most
}

/** A chip of a bet's stack, seen from the side: columns of seven, 4 px apart, 30 px between columns. */
export function stackSpot(i: number): { left: number; bottom: number } {
  return { left: Math.floor(i / 7) * 30 - 14, bottom: (i % 7) * 4 }
}

const PILE_ORDER = [2, 1, 3, 0, 4]

/** A chip of the pot's pile: five columns filled from the middle out, 4 px a row. */
export function pileSpot(i: number): { left: number; bottom: number; column: number } {
  const column = PILE_ORDER[i % 5]!
  return { left: (column - 2) * 30 - 14, bottom: Math.floor(i / 5) * 4, column }
}

/** Clay colors in bands of three, as real stacks are sorted by value. */
export const CHIP_BANDS = ['#f3ebd9', '#6b1020', '#14583c']
```

- [ ] **Step 8: Change `frontend/src/app/AppShell.tsx`.**

Apply to `frontend/src/app/AppShell.tsx`:

```diff
diff --git a/frontend/src/app/AppShell.tsx b/frontend/src/app/AppShell.tsx
index 86f9d14..e8e204d 100644
--- a/frontend/src/app/AppShell.tsx
+++ b/frontend/src/app/AppShell.tsx
@@ -47,7 +47,7 @@ export function AppShell() {
           {t('common.skipToContent')}
         </a>
         <SalleRoom />
-        <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 py-4">
+        <header className="salle-column mx-auto flex max-w-5xl items-center justify-between gap-4 py-4">
           <Link
             to="/"
             translate="no"
@@ -65,7 +65,7 @@ export function AppShell() {
             </Link>
           )}
         </header>
-        <main id="main" tabIndex={-1} className="mx-auto max-w-5xl pb-8">
+        <main id="main" tabIndex={-1} className="salle-column mx-auto max-w-5xl pb-8">
           <Outlet />
         </main>
       </div>
```

- [ ] **Step 9: Change `frontend/src/games/poker/ActionBar.tsx`.**

Apply to `frontend/src/games/poker/ActionBar.tsx`:

```diff
diff --git a/frontend/src/games/poker/ActionBar.tsx b/frontend/src/games/poker/ActionBar.tsx
index 4e9ed4b..8d0e09f 100644
--- a/frontend/src/games/poker/ActionBar.tsx
+++ b/frontend/src/games/poker/ActionBar.tsx
@@ -12,9 +12,10 @@ type You = NonNullable<PokerView['you']>
 /**
  * Fold, check or call, and a raise the bar keeps at or above the minimum (spec F2 §7.1).
  * On a phone, Desistir, Pagar and Aumentar share one row; Aumentar opens the sizing (presets,
- * slider and "Aumentar para X"), so a raise takes two taps. From lg everything is shown at once.
+ * slider and "Aumentar para X"), so a raise takes two taps. `row` is the desktop table's bar
+ * (layout A): everything on one line, a raise in one tap, the presets from xl.
  */
-export function ActionBar({ view, you, onAction }: { view: PokerView; you: You; onAction: (action: ActionPayload) => void }) {
+export function ActionBar({ view, you, onAction, row = false }: { view: PokerView; you: You; onAction: (action: ActionPayload) => void; row?: boolean }) {
   const { t, i18n } = useTranslation()
   const sizingId = useId()
   const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
@@ -34,13 +35,46 @@ export function ActionBar({ view, you, onAction }: { view: PokerView; you: You;
   }
 
   if (!legal.has('fold')) return null
+  const call = legal.has('check') ? (
+    <BevelButton size="tight" variant="secondary" onClick={() => send({ kind: 'check' })}>{t('poker.check')}</BevelButton>
+  ) : null
+  const raiseLabel = target >= you.raise.max ? t('poker.allInAction', { amount: format(target) }) : t('poker.raise', { amount: format(target) })
+  if (row) {
+    return (
+      <div className="flex min-w-0 flex-1 items-center justify-end gap-2.5">
+        <BevelButton size="tight" variant="danger" onClick={() => send({ kind: 'fold' })}>{t('poker.fold')}</BevelButton>
+        {call ?? (
+          <BevelButton size="tight" variant="secondary" data-reward="call" onClick={() => { play('chips'); send({ kind: 'call' }) }}>
+            {t('poker.call', { amount: format(you.to_call) })}
+          </BevelButton>
+        )}
+        {canRaise && <BevelButton size="tight" className="px-6" onClick={raise}>{raiseLabel}</BevelButton>}
+        {canRaise && (
+          <div className="ml-3 flex items-center gap-2">
+            {legal.has('raise') && (
+              <>
+                <BevelButton size="sm" variant="secondary" className="max-xl:hidden" onClick={() => setAmount(steps.half)}>{t('poker.halfPot')}</BevelButton>
+                <BevelButton size="sm" variant="secondary" className="max-xl:hidden" onClick={() => setAmount(steps.pot)}>{t('poker.fullPot')}</BevelButton>
+              </>
+            )}
+            <BevelButton size="sm" variant="secondary" className="max-xl:hidden" onClick={() => setAmount(steps.max)}>{t('poker.allIn')}</BevelButton>
+            {legal.has('raise') && (
+              <input aria-label={t('poker.amount')} type="range" min={you.raise.min} max={you.raise.max} step={view.blinds.big}
+                value={target} onChange={(e) => setAmount(Number(e.target.value))} className={`w-28 ${CONTROL}`} />
+            )}
+            <output aria-label={t('poker.amount')} className="grid min-h-10 min-w-16 place-items-center rounded-full bg-ivory px-3 font-bold text-room tabular-nums">
+              {format(target)}
+            </output>
+          </div>
+        )}
+      </div>
+    )
+  }
   return (
     <div className="flex flex-col gap-2">
       <div className={cx('grid gap-1.5', canRaise ? 'grid-cols-3 lg:grid-cols-2' : 'grid-cols-2', sizing && 'max-lg:hidden')}>
         <BevelButton size="tight" variant="danger" onClick={() => send({ kind: 'fold' })}>{t('poker.fold')}</BevelButton>
-        {legal.has('check') ? (
-          <BevelButton size="tight" variant="secondary" onClick={() => send({ kind: 'check' })}>{t('poker.check')}</BevelButton>
-        ) : (
+        {call ?? (
           // The amount sits under the verb on a phone, so a five-digit call still fits a third of the row.
           <BevelButton size="tight" variant="secondary" data-reward="call" aria-label={t('poker.call', { amount: format(you.to_call) })}
             onClick={() => { play('chips'); send({ kind: 'call' }) }}>
@@ -78,9 +112,7 @@ export function ActionBar({ view, you, onAction }: { view: PokerView; you: You;
           )}
           <div className="grid grid-cols-[auto_1fr] gap-1.5 lg:grid-cols-1">
             <BevelButton size="sm" variant="secondary" className="lg:hidden" onClick={() => setSizing(false)}>{t('common.back')}</BevelButton>
-            <BevelButton size="tight" className="lg:px-6 lg:text-base" onClick={raise}>
-              {target >= you.raise.max ? t('poker.allInAction', { amount: format(target) }) : t('poker.raise', { amount: format(target) })}
-            </BevelButton>
+            <BevelButton size="tight" className="lg:px-6 lg:text-base" onClick={raise}>{raiseLabel}</BevelButton>
           </div>
         </div>
       )}
```

- [ ] **Step 10: Change `frontend/src/games/poker/Board.tsx`.**

Apply to `frontend/src/games/poker/Board.tsx`:

```diff
diff --git a/frontend/src/games/poker/Board.tsx b/frontend/src/games/poker/Board.tsx
index 7395951..d56f327 100644
--- a/frontend/src/games/poker/Board.tsx
+++ b/frontend/src/games/poker/Board.tsx
@@ -1,18 +1,23 @@
 import { useTranslation } from 'react-i18next'
-import { PlayingCard } from '../../design/PlayingCard'
+import { cx } from '../../design/cx'
+import { TableCard } from './TableCard'
 
 /**
  * The five board positions; the wild one wears the chaos ring once it is dealt. In an all-in
- * run-out, the card about to turn (`pending`) lies face down and rocks until it turns.
+ * run-out, the card about to turn (`pending`) lies face down and rocks until it turns. `felt` is
+ * the desktop table's size (72 x 100).
  */
-export function Board({ cards, wildIndex, pending = null }: { cards: string[]; wildIndex: number | null; pending?: number | null }) {
+export function Board({ cards, wildIndex, pending = null, hand = 0, felt = false }: {
+  cards: string[]; wildIndex: number | null; pending?: number | null; hand?: number; felt?: boolean
+}) {
   const { t } = useTranslation()
+  const size = felt ? 'felt' : 'board'
   return (
-    <div role="group" aria-label={t('poker.board')} data-reward="board" className="flex justify-center gap-1 pb-3 sm:gap-1.5">
+    <div role="group" aria-label={t('poker.board')} data-reward="board" className={cx('flex justify-center pb-3', felt ? 'gap-3' : 'gap-1 sm:gap-1.5')}>
       {Array.from({ length: 5 }, (_, i) =>
         cards[i] ? (
-          <span key={`${i}-${cards[i]}`} data-card={cards[i]} className="relative">
-            <PlayingCard card={cards[i]!} size="board" wild={i === wildIndex} />
+          <span key={`${hand}-${i}`} className="relative">
+            <TableCard motionKey={`${hand}:board-${i}`} card={cards[i]!} size={size} wild={i === wildIndex} />
             {i === wildIndex && (
               <span aria-hidden className="absolute left-1/2 top-full mt-0.5 -translate-x-1/2 text-[0.625rem] font-semibold whitespace-nowrap text-chaos-mint">
                 {t('cards.wildTag')}
@@ -20,11 +25,12 @@ export function Board({ cards, wildIndex, pending = null }: { cards: string[]; w
             )}
           </span>
         ) : i === pending ? (
-          <span key={`${i}-pending`} className="reward-wobble">
-            <PlayingCard card={null} size="board" />
+          <span key={`${hand}-${i}`} className="reward-wobble">
+            <TableCard motionKey={`${hand}:board-${i}`} card={null} size={size} />
           </span>
         ) : (
-          <span key={i} aria-hidden className="h-14 w-10 shrink-0 rounded-md border border-dashed border-gold/40 lg:h-20 lg:w-14" />
+          <span key={`slot-${i}`} aria-hidden data-slot={i}
+            className={cx('shrink-0 rounded-md border border-dashed border-gold/40', felt ? 'h-[100px] w-[72px]' : 'h-14 w-10 lg:h-20 lg:w-14')} />
         ),
       )}
     </div>
@@ -37,7 +43,7 @@ export function PotPlaque({ total, pots }: { total: number; pots: { amount: numb
   const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
   if (total === 0) return null
   return (
-    <p data-reward="pot" className="text-center font-display text-base leading-tight text-gold-light">
+    <p data-reward="pot" data-amount={total} className="text-center font-display text-base leading-tight text-gold-light">
       {t('poker.pot', { amount: format(total) })}
       {pots.slice(1).map((pot, i) => (
         <span key={i} className="block font-body text-xs font-semibold text-ivory-dim">{t('poker.sidePot', { amount: format(pot.amount) })}</span>
```

- [ ] **Step 11: Change `frontend/src/games/poker/PokerTable.tsx`.**

Replace `frontend/src/games/poker/PokerTable.tsx` with (the whole file):

```tsx
import type { ReactNode } from 'react'
import { BalancePlaque } from '../../design/BalancePlaque'
import { Chip } from '../../design/Chip'
import { Countdown } from '../../design/Countdown'
import { cx } from '../../design/cx'
import { DESKTOP, useMedia } from '../../design/useMedia'
import type { ActionPayload, PokerView } from '../../net/protocol'
import { potLines } from '../../rewards/handLines'
import { ChaosCartouche } from '../blackjack/ChaosCartouche'
import { ActionBar } from './ActionBar'
import { ChaosHand } from './ChaosHand'
import { Board, PotPlaque } from './Board'
import { DeskTable } from './DeskTable'
import { SeatPlaque } from './SeatPlaque'
import { feltSpot, rimSpot, type Spot } from './seating'
import { type TableData, useTableData } from './tableData'
import { TableCard } from './TableCard'

export interface PokerTableProps {
  view: PokerView
  names: string[]
  onAction?: (action: ActionPayload) => void // omitted = read-only (spectator/replay)
  deadlines?: Record<string, number> // seat -> epoch ms
  /** The reward layer for this table (PokerRewardLayer); the live table only, never replays. */
  rewards?: ReactNode
}

/**
 * The oval table of the Salle Privée (spec F2 §7.1, DESIGN.md "Mesa de poker"). From `lg` it is
 * the desktop's layout A (DeskTable): the table fills the screen, my cards lie on the felt and the
 * actions are one bar under it. Below `lg` it is the phone's table: the others on the rim with
 * their bets on their plates, and my cards, hand and turn in my seat bar, pinned to the bottom.
 */
export function PokerTable(props: PokerTableProps) {
  const desktop = useMedia(DESKTOP)
  const d = useTableData(props.view, props.names)
  return desktop ? <DeskTable {...props} d={d} /> : <PhoneTable {...props} d={d} />
}

const at = (spot: Spot) => ({ left: `${spot.left}%`, top: `${spot.top}%` })
// A plate is centered on its spot but kept whole inside the table box (no side scroll at 360 px).
const plateAt = (spot: Spot) => ({
  left: `clamp(3.5rem, ${spot.left}%, calc(100% - 3.5rem))`,
  top: `clamp(3.5rem, ${spot.top}%, calc(100% - 3.5rem))`,
})

function PhoneTable({ view, onAction, deadlines = {}, rewards, names, d }: PokerTableProps & { d: TableData }) {
  const { t, format, you, me, held, reveal, order, name, spyNote, spiedIndex, faceUp, marker, myTurn, board, wild, live, hole, handRank, inverted, hand } = d

  return (
    // minmax(0, 1fr): the column never grows past the page to fit a long name (no side scroll at 360 px).
    <div data-reward="table" data-hand={hand} className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div data-reward="stage" className="relative flex flex-col gap-2">
        <div className="flex justify-between px-1 text-xs font-semibold sm:text-sm">
          <span>{view.hand_limit ? t('poker.handOf', { hand: view.hand, total: view.hand_limit }) : t('poker.hand', { hand: view.hand })}</span>
          <span className={cx(view.blinds.doubled && 'text-chaos-mint')}>
            {t('poker.blinds', { small: format(view.blinds.small), big: format(view.blinds.big) })}
          </span>
        </div>
        <ChaosCartouche active={view.events.active} pending={view.events.pending} names={names} />
        {view.draft.stake && (
          <p className="self-center rounded-full border border-chaos-mint bg-chaos-ink px-4 py-1 text-center text-xs font-semibold text-chaos-text">
            {t('blackjack.draftStake')}: <b className="text-chaos-mint">{t(`events.${view.draft.stake}.name`)}</b>
          </p>
        )}

        {/* The oval: plates on the rim, my bet on the felt, the board and the pot in the middle. */}
        <div className="relative isolate mx-auto aspect-[4/5] w-full max-w-[34rem] sm:aspect-[7/5]">
          <div aria-hidden data-reward="oval" className="felt-rail absolute inset-x-[6%] inset-y-[9%] rounded-[50%/46%] border-2 border-gold bg-[radial-gradient(80%_70%_at_50%_30%,var(--color-felt),var(--color-felt-edge)_80%)] shadow-[inset_0_0_0_5px_var(--color-felt-edge),inset_0_0_0_6px_rgb(212_175_55/0.35),0_18px_30px_-18px_#000]" />
          {order.map((seat, k) => {
            const spot = rimSpot(k, order.length)
            const data = view.seats[seat]!
            const staged = d.staged(seat)
            if (staged) {
              return (
                <div key={seat} className="absolute z-10 -translate-x-1/2 -translate-y-1/2" style={plateAt(spot)}>
                  <SeatPlaque seat={staged.seat} name={name(seat)} isTurn={false} hand={hand}
                    faceUp={staged.faceUp} rank={staged.rank} outcome={staged.outcome} />
                </div>
              )
            }
            if (k > 0 || !you) {
              return (
                <div key={seat} className="absolute z-10 -translate-x-1/2 -translate-y-1/2" style={plateAt(spot)}>
                  <SeatPlaque seat={data} name={name(seat)} isTurn={view.to_act === seat} deadline={deadlines[String(seat)]} hand={hand}
                    faceUp={faceUp(seat)} spiedIndex={spiedIndex(seat)} spyNote={spyNote(seat)} marker={marker(seat)} />
                </div>
              )
            }
            // My own bet and marker lie on the felt in front of me.
            const tag = marker(seat)
            return (data.bet > 0 || tag) ? (
              <div key={seat} data-reward="my-bet" data-bet-key={data.bet > 0 ? seat : undefined} data-amount={data.bet}
                className="absolute z-0 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 text-xs font-bold text-gold-light tabular-nums" style={at(feltSpot(spot))}>
                {data.bet > 0 && <><Chip size={16} />{format(data.bet)}</>}
                {tag && (
                  <span aria-label={t(`poker.markers.${tag}`)}
                    className={cx('grid size-5 place-items-center rounded-full text-[0.6rem] font-bold shadow-[0_2px_0_rgb(0_0_0/0.4)]',
                      tag === 'D' ? 'bg-ivory text-room' : 'border border-gold bg-room text-gold-light')}>
                    {tag}
                  </span>
                )}
              </div>
            ) : null
          })}
          <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 flex-col items-center gap-2">
            <Board cards={board} wildIndex={wild} pending={reveal?.pending ?? null} hand={hand} />
            {reveal?.results && !(you && (reveal.last.deltas[you.seat] ?? 0) > 0) ? (
              <ul aria-hidden className="rounded-xl border border-gold/45 bg-room/85 px-3 py-1 text-center text-xs font-bold leading-snug sm:text-sm">
                {potLines(t, reveal.last, names, format).map((line, i) => <li key={i}>{line}</li>)}
              </ul>
            ) : reveal?.results ? null : reveal ? (
              <PotPlaque total={reveal.last.pots.reduce((sum, p) => sum + p.amount, 0)} pots={reveal.last.pots} />
            ) : (
              <PotPlaque total={view.pot} pots={view.pots} />
            )}
          </div>
        </div>

        {!you && (
          <p aria-live="polite" className="min-h-6 text-center font-display text-gold-light">
            {view.to_act !== null && t('blackjack.waitingFor', { name: name(view.to_act) })}
            {view.to_act !== null && <Countdown className="ml-2" deadline={deadlines[String(view.to_act)]} />}
          </p>
        )}
        {rewards}
      </div>

      {you && me && (
        // My seat: pinned above the room's gold frame on a phone (DESIGN.md §5).
        <section aria-label={t('poker.yourSeat')}
          className="sticky bottom-5 z-10 flex flex-col gap-2 rounded-2xl border border-gold/45 bg-room p-3 sm:bottom-7">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div data-reward="my-seat" className="flex shrink-0">
                {hole.map((card, i) => (
                  <div key={`${view.hand}-${i}`} className={i === 0 ? '-rotate-6 translate-x-1' : 'rotate-[5deg] -translate-x-1'}>
                    <TableCard motionKey={`${view.hand}:me-${i}`} card={card} size="hand" />
                  </div>
                ))}
              </div>
              <div className="min-w-0">
                {handRank && !me.folded && (
                  <p data-testid="hand-name" className="truncate font-display text-lg leading-tight text-gold-light">
                    {t(`poker.hands.${handRank}`)}
                    {inverted && <span className="text-sm text-chaos-mint"> ({t('poker.inverted')})</span>}
                  </p>
                )}
                {/* A long player name truncates; the countdown never does (no side scroll at 360 px). */}
                <p aria-live="polite" className="flex min-w-0 items-center gap-1.5 font-display text-sm text-gold-light">
                  <span className="truncate">
                    {myTurn ? t('blackjack.yourTurn') : view.to_act !== null ? t('blackjack.waitingFor', { name: name(view.to_act) }) : null}
                  </span>
                  {view.to_act !== null && <Countdown className="shrink-0 text-xs" deadline={deadlines[String(view.to_act)]} />}
                </p>
              </div>
            </div>
            <div className="poker-balance shrink-0">
              {me.all_in && live && !reveal ? (
                // My whole stack is on the felt: the plaque says so instead of showing 0.
                <p className="font-display text-xl text-gold-light">{t('poker.allIn')}</p>
              ) : (
                <BalancePlaque value={me.chips} held={held} />
              )}
            </div>
          </div>
          {onAction && <ActionBar key={`${view.hand}-${view.street}-${view.current_bet}`} view={view} you={you} onAction={onAction} />}
          {onAction && <ChaosHand view={view} onAction={onAction} />}
        </section>
      )}
    </div>
  )
}
```

- [ ] **Step 12: Change `frontend/src/games/poker/SeatPlaque.tsx`.**

Apply to `frontend/src/games/poker/SeatPlaque.tsx`:

```diff
diff --git a/frontend/src/games/poker/SeatPlaque.tsx b/frontend/src/games/poker/SeatPlaque.tsx
index 03730ad..23f84e4 100644
--- a/frontend/src/games/poker/SeatPlaque.tsx
+++ b/frontend/src/games/poker/SeatPlaque.tsx
@@ -3,9 +3,9 @@ import { useTranslation } from 'react-i18next'
 import { Chip } from '../../design/Chip'
 import { Countdown } from '../../design/Countdown'
 import { cx } from '../../design/cx'
-import { PlayingCard } from '../../design/PlayingCard'
 import type { PokerSeatView } from '../../net/protocol'
 import { rate } from './seating'
+import { TableCard } from './TableCard'
 
 export type Marker = 'D' | 'SB' | 'BB'
 
@@ -25,6 +25,10 @@ export interface SeatPlaqueProps {
   /** A staged showdown: the name of the hand this seat showed, and whether it won. */
   rank?: string
   outcome?: 'won' | 'lost' | null
+  /** The hand on the table; the motion keys of the cards carry it, so a new hand remounts them. */
+  hand?: number
+  /** The desktop table: a wider plate, and the bet lies on the felt (BetStack) instead of a pill. */
+  desk?: boolean
 }
 
 /**
@@ -32,7 +36,7 @@ export interface SeatPlaqueProps {
  * chips or status, the bet in a pill under the plate and D/SB/BB in a badge on its corner. Tapping
  * the plate opens the public stats in a popover over the felt.
  */
-export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spiedIndex = null, spyNote, marker = null, rank, outcome = null }: SeatPlaqueProps) {
+export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spiedIndex = null, spyNote, marker = null, rank, outcome = null, hand = 0, desk = false }: SeatPlaqueProps) {
   const { t, i18n } = useTranslation()
   const statsId = useId()
   const [open, setOpen] = useState(false)
@@ -42,17 +46,18 @@ export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spiedIndex =
   const cards = faceUp ?? Array<null>(seat.cards).fill(null)
   const showing = faceUp !== undefined && spiedIndex === null // a replay: every card face up, side by side
   const stat = (count: number) => rate(count, seat.stats.hands)
+  const pill = !desk && seat.bet > 0
 
   return (
-    <section aria-label={name} data-seat={seat.seat} className={cx('relative flex w-[5.5rem] flex-col items-center transition-opacity sm:w-28',
+    <section aria-label={name} data-seat={seat.seat} className={cx('relative flex flex-col items-center transition-opacity', desk ? 'w-[124px]' : 'w-[5.5rem] sm:w-28',
       (seat.folded || seat.eliminated) && 'opacity-50', outcome === 'lost' && 'opacity-45')}>
       {cards.length > 0 && (
         <div className={cx('relative z-0 flex', showing ? '-mb-2 -space-x-4' : '-mb-3 sm:-mb-5')}>
           {cards.map((card, i) => (
-            <span key={`${card}-${i}`} data-card={card ?? undefined}
-              className={cx(!showing && (i === 0 ? '-rotate-6 translate-x-0.5' : 'rotate-6 -translate-x-0.5'),
+            <span key={`${hand}-${i}`}
+              className={cx('block', !showing && (i === 0 ? '-rotate-6 translate-x-0.5' : 'rotate-6 -translate-x-0.5'),
                 spiedIndex === i && 'z-10 rounded-md ring-2 ring-chaos-uv ring-offset-1 ring-offset-chaos-mint')}>
-              <PlayingCard card={card} size={showing ? 'sm' : 'xs'} />
+              <TableCard motionKey={`${hand}:seat-${seat.seat}-${i}`} card={card} size={showing || desk ? 'sm' : 'xs'} />
             </span>
           ))}
         </div>
@@ -60,7 +65,7 @@ export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spiedIndex =
       <div className="relative z-10 w-full">
         <button type="button" aria-expanded={open} aria-controls={statsId} onClick={() => setOpen((v) => !v)}
           className={cx('w-full min-h-11 rounded-xl border bg-room px-1.5 py-1 text-center shadow-[0_3px_0_rgb(0_0_0/0.45)]',
-            seat.bet > 0 && 'pb-2.5',
+            pill && 'pb-2.5',
             outcome === 'won' ? 'border-gold-light shadow-[0_0_0_2px_var(--color-gold-light),0_3px_0_rgb(0_0_0/0.45)]'
               : isTurn ? 'border-gold-light shadow-[inset_0_0_0_1px_var(--color-gold-light),0_3px_0_rgb(0_0_0/0.45)]' : 'border-gold/50')}>
           <span className="block truncate text-xs font-bold sm:text-sm">{name}</span>
@@ -73,12 +78,13 @@ export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spiedIndex =
         {marker && (
           <span aria-label={t(`poker.markers.${marker}`)}
             className={cx('absolute -right-2 -top-2 grid size-5 place-items-center rounded-full text-[0.6rem] font-bold shadow-[0_2px_0_rgb(0_0_0/0.4)]',
-              marker === 'D' ? 'bg-ivory text-room' : 'border border-gold bg-room text-gold-light')}>
+              marker === 'D' ? 'bg-ivory text-room' : 'border border-gold bg-room text-gold-light',
+              desk && marker === 'D' && 'sr-only')}>
             {marker}
           </span>
         )}
-        {seat.bet > 0 && (
-          <span data-reward="bet"
+        {pill && (
+          <span data-reward="bet" data-bet-key={seat.seat} data-amount={seat.bet}
             className="absolute left-1/2 top-full flex -translate-x-1/2 -translate-y-[45%] items-center gap-1 whitespace-nowrap rounded-full border border-gold/60 bg-felt-edge py-px pr-2 pl-0.5 text-xs font-bold text-gold-light tabular-nums">
             <Chip size={16} />{format(seat.bet)}
           </span>
@@ -91,12 +97,12 @@ export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spiedIndex =
         </span>
       )}
       {spyNote && (
-        <span className={cx('rounded-full border border-chaos-mint bg-chaos-ink px-2 text-[0.7rem] font-semibold whitespace-nowrap text-chaos-text', seat.bet > 0 ? 'mt-3.5' : 'mt-1.5')}>
+        <span className={cx('rounded-full border border-chaos-mint bg-chaos-ink px-2 text-[0.7rem] font-semibold whitespace-nowrap text-chaos-text', pill ? 'mt-3.5' : 'mt-1.5')}>
           {spyNote}
         </span>
       )}
       {seat.chaos_hand_size > 0 && (
-        <span className={cx('text-[0.7rem] whitespace-nowrap text-chaos-mint', seat.bet > 0 && !spyNote ? 'mt-3.5' : 'mt-1')}>
+        <span className={cx('text-[0.7rem] whitespace-nowrap text-chaos-mint', pill && !spyNote ? 'mt-3.5' : 'mt-1')}>
           {t('blackjack.chaosCards', { count: seat.chaos_hand_size })}
         </span>
       )}
```

- [ ] **Step 13: Change `frontend/src/index.css`.**

Apply to `frontend/src/index.css`:

```diff
diff --git a/frontend/src/index.css b/frontend/src/index.css
index 22ee5ea..d918897 100644
--- a/frontend/src/index.css
+++ b/frontend/src/index.css
@@ -444,3 +444,48 @@
 .tc.tc-down > .tc-in > .tc-front {
   visibility: hidden;
 }
+/* The desktop poker table (layout A) widens the page column: header and main follow it. */
+@media (width >= 64rem) {
+  body:has([data-layout="wide"]) .salle-column {
+    max-width: 90rem;
+  }
+  body:has([data-layout="wide"]) main.salle-column {
+    padding-bottom: 0;
+  }
+}
+/* As large as the screen allows at 30:17 under the header and over the bar, never narrower than 58rem. */
+.desk-stage {
+  max-width: max(min(100%, 58rem), min(100%, calc((100dvh - 18rem) * 1.765)));
+}
+.desk-felt {
+  --rail: 24px;
+  border-radius: 50%;
+  border: 2px solid var(--color-gold);
+  background: radial-gradient(75% 70% at 50% 34%, #1a6a48, var(--color-felt) 45%, var(--color-felt-edge) 88%);
+  box-shadow:
+    inset 0 0 0 5px var(--color-felt-edge),
+    inset 0 0 0 6px rgb(212 175 55 / 0.35),
+    inset 0 0 70px rgb(0 0 0 / 0.5);
+}
+/* The lacquered rail around the felt (both tables): a material, so a gradient is allowed (DESIGN.md §9). */
+.felt-rail::before {
+  content: "";
+  position: absolute;
+  inset: calc(-1 * var(--rail, 10px));
+  z-index: -1;
+  border-radius: inherit;
+  border: 1px solid rgb(212 175 55 / 0.55);
+  background: linear-gradient(180deg, #5a0f1c, #33070f 45%, #1d0409);
+  box-shadow: 0 34px 60px -26px #000, inset 0 2px 0 rgb(255 255 255 / 0.1), inset 0 -4px 10px rgb(0 0 0 / 0.5);
+}
+/* A clay chip seen from the side, in a bet's stack or the pot's pile (FeltPieces). */
+.felt-chip {
+  --c: #6b1020;
+  position: absolute;
+  width: 28px;
+  height: 10px;
+  border-radius: 50%;
+  background-color: var(--c);
+  background-image: repeating-linear-gradient(90deg, transparent 0 5px, rgb(255 255 255 / 0.72) 5px 8px);
+  box-shadow: inset 0 -3px 0 rgb(0 0 0 / 0.28), 0 1px 0 rgb(0 0 0 / 0.5);
+}
```

- [ ] **Step 14: Change `frontend/src/rewards/ladder.ts`.**

Apply to `frontend/src/rewards/ladder.ts`:

```diff
diff --git a/frontend/src/rewards/ladder.ts b/frontend/src/rewards/ladder.ts
index 23a263e..4e775fe 100644
--- a/frontend/src/rewards/ladder.ts
+++ b/frontend/src/rewards/ladder.ts
@@ -89,7 +89,8 @@ export function fanSweep(tl: Timeline, at: Point): void {
 /** A copy of a table card that can fly over the page; the original fades meanwhile. */
 function lift(tl: Timeline, card: Element, ms: number): { el: HTMLElement; from: Point & { w: number; h: number }; wild: boolean } {
   const from = centerOf(card)
-  const el = fixed(tl, 'reward-clone', from, ms, card.innerHTML)
+  // The whole card (a TableCard keeps its faces' rule on its own element), drawn at its place.
+  const el = fixed(tl, 'reward-clone', from, ms, card.outerHTML)
   el.style.width = `${from.w}px`
   el.style.height = `${from.h}px`
   el.style.marginLeft = `${-from.w / 2}px`
```

- [ ] **Step 15: Change `frontend/src/table/geometry.ts`.**

Apply to `frontend/src/table/geometry.ts`:

```diff
diff --git a/frontend/src/table/geometry.ts b/frontend/src/table/geometry.ts
index ee70699..0e7d3ef 100644
--- a/frontend/src/table/geometry.ts
+++ b/frontend/src/table/geometry.ts
@@ -18,12 +18,8 @@ export const DESK = {
   board: { x: 600, y: 344 },
   /** The pot pile's foot, under the board. */
   pot: { x: 600, y: 440 },
-  deck: { x: 338, y: 344 },
   myCards: { x: 600, y: 580 },
   myBet: { x: 600, y: 514 },
-  /** The right edge of my hand's name, left of my cards. */
-  myName: { x: 516, y: 584 },
-  myChaos: { x: 764, y: 584 },
   myButton: { x: 692, y: 632 },
 } as const
 
@@ -44,12 +40,14 @@ export function betPoint(k: number, n: number): Pt {
   return { x: CX + RX * 0.64 * Math.cos(a), y: CY + RY * 0.64 * Math.sin(a) }
 }
 
-/** The dealer disc: 62 px from the plate toward the center, 74 px to the side, clear of the bet. */
+/** The dealer disc: 62 px from the plate toward the center, 74 px to the side that leads into the felt, clear of the bet. */
 export function buttonPoint(k: number, n: number): Pt {
   if (k === 0) return DESK.myButton
   const s = seatPoint(k, n)
   const dx = CX - s.x, dy = CY - s.y, len = Math.hypot(dx, dy)
-  return { x: s.x + (dx / len) * 62 + (-dy / len) * 74, y: s.y + (dy / len) * 62 + (dx / len) * 74 }
+  let px = -dy / len, py = dx / len
+  if ((s.y > CY && py > 0) || (s.y < CY && py < 0)) [px, py] = [-px, -py]
+  return { x: s.x + (dx / len) * 62 + px * 74, y: s.y + (dy / len) * 62 + py * 74 }
 }
 
 /** The light on the felt in front of whoever is to act. */
```

- [ ] **Step 16: Run the tests and the gate.**

```bash
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Expected: all pass.

- [ ] **Step 17: Look at it.**

Run the API and Vite (`uv run uvicorn app.main:app`, `npm run dev`), start a six-seat poker room against bots and take screenshots at 1440 × 900, 1920 × 1080, 1280 × 720 and 360 × 740 (playwright-cli). The oval fills the height, nothing scrolls, my cards lie on the felt over the rail, the bets are stacks between each seat and the middle, the pile sits under the board with "Pote X" on its right, and the phone looks as before.

- [ ] **Step 18: Commit, PR, reviews, merge.**

```bash
git add frontend/src/app/AppShell.tsx frontend/src/games/poker/ActionBar.tsx frontend/src/games/poker/Board.tsx frontend/src/games/poker/ChaosHand.tsx frontend/src/games/poker/DeskTable.test.tsx frontend/src/games/poker/DeskTable.tsx frontend/src/games/poker/FeltPieces.tsx frontend/src/games/poker/PokerTable.tsx frontend/src/games/poker/SeatPlaque.tsx frontend/src/games/poker/tableData.ts frontend/src/index.css frontend/src/rewards/ladder.ts frontend/src/table/chips.test.ts frontend/src/table/chips.ts frontend/src/table/geometry.test.ts frontend/src/table/geometry.ts
git commit -m "feat(poker-ui): the desktop table fills the screen: my cards on the felt, bets as chip stacks, the pot as a pile and one action bar"
git push -u origin feat/table-motion-layout
gh pr create --base main --title "feat(poker-ui): the desktop table fills the screen: my cards on the felt, bets as chip stacks, the pot as a pile and one action bar" --body-file <body.md>
```

The PR body says in PT-BR what changed and lists the tests, with no AI trace. The code review and the security review go in as PR comments, fixes land on the branch, and once CI is green: `gh pr merge <n> --squash` (without `--delete-branch`).


---

### Task 5: The motion core: read, diff, plan, tell

**Branch:** `feat/table-motion-core` · **Owner:** frontend · **PR:** `feat(table): the motion layer reads the table after every render and tells each action over its seat and to screen readers`

Spec §4.2, §4.3, §8 and §10 (decisions 1 and 2). After every render of the live table, `useTableMotion` reads it (`snapshot`), diffs it with the previous read (`diffSnaps`), takes the new public actions (`newActions`), plans the steps (`plan`) and plays them (`TableMotion`). This task plays only the pills: what each seat did, over its seat, once, and the same sentence in a polite live region. Replays stay still; under reduced motion the pills appear without moving.

**Files:**
- Create: `frontend/src/table/actions.ts`, `frontend/src/table/plan.ts`, `frontend/src/table/runner.ts`, `frontend/src/table/snapshot.ts`, `frontend/src/table/useTableMotion.ts`
- Modify: `frontend/src/games/poker/DeskTable.tsx`, `frontend/src/games/poker/PokerTable.tsx`, `frontend/src/i18n/en.json`, `frontend/src/i18n/pt-BR.json`
- Test: `frontend/src/table/actions.test.ts`, `frontend/src/table/plan.test.ts`, `frontend/src/table/snapshot.test.ts`, `frontend/src/table/useTableMotion.test.tsx`

**Interfaces:**
- Consumes: Task 3's `fx.ts` (`callout`, `Rect`, `TagTone`); Task 4's hooks and `LayoutProps`; `view.history` with `timed_out` (Task 2).
- Produces: `CardSnap`, `BetSnap`, `Snap`, `relRect`, `snapshot(root)`, `Change`, `diffSnaps(prev, next)`; `TableAction { seat, kind, amount, added, heavy, timedOut }`, `newActions(prev, next)`, `blindActions(view)`; `Step`, `Power`, `PlanContext`, `seatOfKey`, `plan(changes, acts, ctx)`; `Texts`, `TableMotion` (`play(steps, texts, me)`, `cancel()`); `useTableMotion(rootRef, liveRef, view, { enabled, staging, names })`; i18n `poker.said.*` and `poker.told.*`.

- [ ] **Step 1: Write the failing tests.**

Create `frontend/src/table/actions.test.ts` (the whole file):

```ts
import { describe, expect, it } from 'vitest'
import { pokerSeat, pokerView } from '../games/poker/fixtures'
import type { PokerView } from '../net/protocol'
import { newActions } from './actions'

type Line = PokerView['history'][number]
const line = (seat: number, kind: string, amount: number, street: Line['street'] = 'flop', timed_out = false): Line => ({ seat, kind, amount, street, timed_out })
const BLINDS = [line(1, 'small_blind', 20, 'preflop'), line(2, 'big_blind', 40, 'preflop')]

describe('newActions', () => {
  it('reads what was done since the last view of the same hand', () => {
    const prev = pokerView({ history: BLINDS })
    const next = pokerView({ history: [...BLINDS, line(0, 'call', 40, 'preflop'), line(1, 'fold', 20, 'preflop')] })
    expect(newActions(prev, next)).toEqual([
      { seat: 0, kind: 'call', amount: 40, added: 40, heavy: false, timedOut: false },
      { seat: 1, kind: 'fold', amount: 20, added: 0, heavy: false, timedOut: false },
    ])
  })

  it('tells an opening bet from a raise, and a raise as big as the pot', () => {
    const street = pokerView({ street: 'flop', pot: 240, seats: [pokerSeat(0), pokerSeat(1), pokerSeat(2)], history: BLINDS })
    const bet = newActions(street, pokerView({ history: [...BLINDS, line(0, 'raise', 80)] }))[0]!
    expect(bet).toMatchObject({ kind: 'bet', added: 80, heavy: false })
    const raise = newActions(street, pokerView({ history: [...BLINDS, line(0, 'raise', 80), line(1, 'raise', 300)] }))[1]!
    expect(raise).toMatchObject({ kind: 'raise', amount: 300, added: 300, heavy: true }) // 300 into a pot of 240
  })

  it('marks what the server played when a clock ran out', () => {
    const next = pokerView({ history: [...BLINDS, line(0, 'fold', 0, 'preflop', true)] })
    expect(newActions(pokerView({ history: BLINDS }), next)[0]).toMatchObject({ kind: 'fold', timedOut: true })
  })

  it('reads nothing across hands or without a previous view', () => {
    expect(newActions(null, pokerView({ history: BLINDS }))).toEqual([])
    expect(newActions(pokerView({ hand: 11, history: [] }), pokerView({ hand: 12, history: BLINDS }))).toEqual([])
  })
})
```

Create `frontend/src/table/plan.test.ts` (the whole file):

```ts
import { describe, expect, it } from 'vitest'
import type { TableAction } from './actions'
import { plan } from './plan'

const act = (over: Partial<TableAction>): TableAction => ({ seat: 1, kind: 'call', amount: 40, added: 40, heavy: false, timedOut: false, ...over })

describe('plan, callouts', () => {
  it('puts what each seat did over it, at once, in order', () => {
    const steps = plan([], [act({ seat: 1, kind: 'call' }), act({ seat: 2, kind: 'fold', added: 0 })], { me: 0 })
    expect(steps).toEqual([
      { at: 0, fx: 'tag', act: act({ seat: 1, kind: 'call' }) },
      { at: 60, fx: 'tag', act: act({ seat: 2, kind: 'fold', added: 0 }) },
    ])
  })

  it('leaves an all-in to its own stamp', () => {
    expect(plan([], [act({ kind: 'all_in' })], { me: 0 })).toEqual([])
  })
})
```

Create `frontend/src/table/snapshot.test.ts` (the whole file):

```ts
import { describe, expect, it } from 'vitest'
import { type BetSnap, type CardSnap, diffSnaps, type Snap, snapshot } from './snapshot'

const node = {} as Element
const rect = (x = 0, y = 0) => ({ x, y, w: 40, h: 56 })
const card = (face: string, place = ''): CardSnap => ({ face, place, node, rect: rect() })
const bet = (amount: number, chips: number): BetSnap => ({ amount, chips, node, rect: rect() })
const snap = (over: Partial<Snap> = {}): Snap => ({ hand: '12', cards: new Map(), bets: new Map(), pile: 0, dealer: null, ...over })

describe('diffSnaps', () => {
  it('sees cards dealt, gone, turned over and moved', () => {
    const prev = snap({ cards: new Map([['12:board-0', card('back')], ['12:seat-1-0', card('back')], ['12:me-0', card('AS', 'bar')]]) })
    const next = snap({ cards: new Map([['12:board-0', card('KS')], ['12:board-1', card('7D')], ['12:me-0', card('AS', 'felt')]]) })
    expect(diffSnaps(prev, next)).toEqual([
      { kind: 'turned', key: '12:board-0', up: true },
      { kind: 'dealt', key: '12:board-1' },
      { kind: 'moved', key: '12:me-0', from: rect() },
      { kind: 'gone', key: '12:seat-1-0', card: card('back') },
    ])
  })

  it('sees a new hand first, so the planner can collect and deal', () => {
    expect(diffSnaps(snap({ hand: '12' }), snap({ hand: '13' }))[0]).toEqual({ kind: 'hand' })
    expect(diffSnaps(snap({ hand: null }), snap({ hand: '13' }))).toEqual([])
  })

  it('sees bets grow, chip by chip, and leave the felt', () => {
    const prev = snap({ bets: new Map([['1', bet(20, 4)], ['2', bet(40, 5)]]) })
    const next = snap({ bets: new Map([['1', bet(80, 7)], ['3', bet(10, 2)]]), pile: 13 })
    expect(diffSnaps(prev, next)).toEqual([
      { kind: 'chips', key: '1', from: 4, to: 7, amount: 80, added: 60 },
      { kind: 'chips', key: '3', from: 0, to: 2, amount: 10, added: 10 },
      { kind: 'gathered', key: '2', bet: bet(40, 5) },
      { kind: 'pile', from: 0, to: 13 },
    ])
  })

  it('sees the dealer disc move, not a page that scrolled', () => {
    expect(diffSnaps(snap({ dealer: rect(100, 100) }), snap({ dealer: rect(102, 101) }))).toEqual([])
    expect(diffSnaps(snap({ dealer: rect(100, 100) }), snap({ dealer: rect(300, 100) }))).toEqual([{ kind: 'dealer', from: rect(100, 100) }])
  })
})

describe('snapshot', () => {
  it('reads the cards, bets, pile and disc from their data hooks', () => {
    const root = document.createElement('div')
    root.setAttribute('data-hand', '7')
    root.innerHTML = `
      <div data-place="felt"><span data-card-key="7:me-0" data-face="AS"></span></div>
      <span data-card-key="7:board-0" data-face="back"></span>
      <span data-bet-key="2" data-amount="80"><i data-chip="0"></i><i data-chip="1"></i></span>
      <div data-reward="pot"><span data-reward="pile"><i data-chip="0"></i></span></div>
      <span data-reward="dealer"></span>`
    document.body.appendChild(root)
    const s = snapshot(root)
    expect(s.hand).toBe('7')
    expect([...s.cards.keys()]).toEqual(['7:me-0', '7:board-0'])
    expect(s.cards.get('7:me-0')).toMatchObject({ face: 'AS', place: 'felt' })
    expect(s.bets.get('2')).toMatchObject({ amount: 80, chips: 2 })
    expect(s.pile).toBe(1)
    expect(s.dealer).not.toBeNull()
    root.remove()
  })
})
```

Create `frontend/src/table/useTableMotion.test.tsx` (the whole file):

```tsx
import { render, screen } from '@testing-library/react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { pokerView } from '../games/poker/fixtures'
import { PokerTable } from '../games/poker/PokerTable'
import type { PokerView } from '../net/protocol'

const NAMES = ['ana', 'A Rocha', 'bia']
type Line = PokerView['history'][number]
const line = (seat: number, kind: string, amount: number, timed_out = false): Line => ({ seat, kind, amount, street: 'flop', timed_out })
const tags = () => [...document.querySelectorAll('.reward-fx-layer .tm-tag')].map((el) => el.textContent)

function Live({ view }: { view: PokerView }) {
  return <PokerTable view={view} names={NAMES} onAction={() => {}} rewards={<span />} />
}

describe('the table’s motion layer', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    setUserReducedMotion(null)
    document.querySelector('.reward-fx-layer')?.remove()
  })

  it('says what each seat did, over its seat and to screen readers, once', () => {
    const before = pokerView({ history: [line(1, 'raise', 80)] })
    const { rerender } = render(<Live view={before} />)
    rerender(<Live view={pokerView({ to_act: 2, history: [line(1, 'raise', 80), line(0, 'call', 80), line(2, 'fold', 0, true)] })} />)
    act(() => vi.advanceTimersByTime(100))
    expect(tags()).toEqual(['Pagou 80', 'Tempo esgotado'])
    expect(screen.getByText('ana pagou 80. Tempo esgotado para bia')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(2000))
    expect(tags()).toEqual([])
  })

  it('tells the actions even under reduced motion, without moving them', () => {
    setUserReducedMotion(true)
    const { rerender } = render(<Live view={pokerView({ history: [] })} />)
    rerender(<Live view={pokerView({ history: [line(1, 'raise', 300)] })} />)
    act(() => vi.advanceTimersByTime(10))
    expect(tags()).toEqual(['Apostou 300'])
  })

  it('stays still on a replay', () => {
    const { rerender } = render(<PokerTable view={pokerView({ history: [] })} names={NAMES} />)
    rerender(<PokerTable view={pokerView({ history: [line(1, 'raise', 300)] })} names={NAMES} />)
    act(() => vi.advanceTimersByTime(10))
    expect(tags()).toEqual([])
  })
})
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd frontend && npx vitest run src/table
```

Expected: `actions.test.ts`, `plan.test.ts` and `snapshot.test.ts` fail to import their modules; in `useTableMotion.test.tsx`, `says what each seat did…` and `tells the actions even under reduced motion…` fail (no pill is drawn) and `stays still on a replay` passes.

- [ ] **Step 3: Create `frontend/src/table/actions.ts`.**

Create `frontend/src/table/actions.ts` (the whole file):

```ts
import type { PokerView } from '../net/protocol'

/** What a seat did, as the table tells it (spec §4): an opening bet is a bet, a bet on top of one a raise. */
export interface TableAction {
  seat: number
  kind: 'small_blind' | 'big_blind' | 'check' | 'call' | 'bet' | 'raise' | 'all_in' | 'fold'
  /** The seat's total bet on the street after the action. */
  amount: number
  /** What it put in with this action. */
  added: number
  /** A bet or raise at least as large as the pot in the middle (spec §4.1). */
  heavy: boolean
  /** The server played it because the seat's clock ran out. */
  timedOut: boolean
}

/** The public actions since the last view of the same hand, in order. */
export function newActions(prev: PokerView | null, next: PokerView): TableAction[] {
  if (!prev || prev.hand !== next.hand || next.history.length <= prev.history.length) return []
  // The pot in the middle before these actions: the bets on the street are not in it yet.
  const middle = prev.pot - prev.seats.reduce((sum, s) => sum + s.bet, 0)
  return next.history.slice(prev.history.length).map((line, j) => {
    const index = prev.history.length + j
    const before = next.history.slice(0, index).filter((h) => h.street === line.street)
    const mine = [...before].reverse().find((h) => h.seat === line.seat)?.amount ?? 0
    const top = Math.max(0, ...before.map((h) => h.amount))
    const added = line.kind === 'fold' || line.kind === 'check' ? 0 : Math.max(0, line.amount - mine)
    const kind = (line.kind === 'raise' && top === 0 ? 'bet' : line.kind) as TableAction['kind']
    const forcing = kind === 'bet' || kind === 'raise' || kind === 'all_in'
    return { seat: line.seat, kind, amount: line.amount, added, heavy: forcing && middle > 0 && added >= middle, timedOut: line.timed_out }
  })
}
```

- [ ] **Step 4: Create `frontend/src/table/plan.ts`.**

Create `frontend/src/table/plan.ts` (the whole file):

```ts
import type { TableAction } from './actions'
import type { Change } from './snapshot'

/*
 * The table's choreography (spec §4): from what changed on the table and what the seats did, the
 * steps to play and when (ms from now). Pure, so the timing rules are tested without a DOM.
 */

export type Step =
  /** What a seat did, in a pill over it (spec §4.2). */
  | { at: number; fx: 'tag'; act: TableAction }

export interface PlanContext {
  /** My seat, or null for a spectator. */
  me: number | null
}

export function plan(_changes: Change[], acts: TableAction[], _ctx: PlanContext): Step[] {
  const steps: Step[] = []
  // The all-in has its own stamp (PokerRewardLayer); every other action gets its pill.
  acts.filter((a) => a.kind !== 'all_in').forEach((act, i) => steps.push({ at: i * 60, fx: 'tag', act }))
  return steps.sort((a, b) => a.at - b.at)
}
```

- [ ] **Step 5: Create `frontend/src/table/runner.ts`.**

Create `frontend/src/table/runner.ts` (the whole file):

```ts
import { prefersReducedMotion } from '../design/motion'
import { Timeline } from '../rewards/effects'
import type { TableAction } from './actions'
import { callout, type Point, type TagTone } from './fx'
import type { Step } from './plan'

export interface Texts {
  /** The pill's words and tone for an action ("Aumentou para 80", gold). */
  tag: (act: TableAction) => { text: string; tone: TagTone }
}

/**
 * Plays the planner's steps on one table (spec §4.3). Steps start as soon as their view arrives
 * and may overlap. A table more than a second behind drops what is left and starts again from
 * what it shows; cancel() brings back anything a step hid and stops every pending step.
 */
export class TableMotion {
  private tl = new Timeline()
  private hidden = new Set<HTMLElement>()
  private until = 0
  private texts: Texts = { tag: () => ({ text: '', tone: 'plain' }) }

  private readonly root: HTMLElement

  constructor(root: HTMLElement) {
    this.root = root
  }

  /** `texts` come with every play, so a change of language or names is never stale. */
  play(steps: Step[], texts: Texts): void {
    this.texts = texts
    const reduced = prefersReducedMotion()
    if (this.until - Date.now() > 1000) this.cancel()
    for (const step of steps) {
      this.tl.at(step.at, () => this.perform(step, reduced))
      this.until = Math.max(this.until, Date.now() + step.at)
    }
  }

  cancel(): void {
    this.tl.cancel()
    this.tl = new Timeline()
    this.hidden.forEach((el) => el.style.removeProperty('opacity'))
    this.hidden.clear()
    this.until = 0
  }

  private perform(step: Step, reduced: boolean): void {
    switch (step.fx) {
      case 'tag': {
        const { text, tone } = this.texts.tag(step.act)
        callout(this.tl, this.tagPoint(step.act.seat), text, tone, step.act.kind === 'fold' ? 1000 : 1400, reduced)
        break
      }
    }
  }

  /** Over a seat's plate (its cards included); for me, under my cards on the felt or over them in the bar. */
  private tagPoint(seat: number): Point {
    const plate = this.root.querySelector(`[data-seat="${seat}"]`)
    if (plate) {
      const r = plate.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top - 6 }
    }
    const mine = this.root.querySelector('[data-reward="my-seat"][data-place="felt"]') ?? this.root.querySelector('[data-reward="my-seat"]')
    const r = (mine ?? this.root).getBoundingClientRect()
    const below = mine?.getAttribute('data-place') === 'felt'
    return { x: r.left + r.width / 2, y: below ? r.bottom + 22 : r.top - 16 }
  }
}
```

- [ ] **Step 6: Create `frontend/src/table/snapshot.ts`.**

Create `frontend/src/table/snapshot.ts` (the whole file):

```ts
import type { Rect } from './fx'

/*
 * What the poker table shows, read from its data hooks after each render, and what changed since
 * the last read. The motion layer animates the difference (spec §8): React always draws the final
 * state, and the planner decides how each change gets there. Positions are kept relative to the
 * table's root, so scrolling the page between two reads is not a change.
 */

export interface CardSnap { face: string; place: string; node: Element; rect: Rect }
export interface BetSnap { amount: number; chips: number; node: Element; rect: Rect }

export interface Snap {
  /** The hand the table draws (data-hand), staged or live. */
  hand: string | null
  cards: Map<string, CardSnap>
  bets: Map<string, BetSnap>
  /** Chips in the pot's pile (the desktop table); 0 without a pile. */
  pile: number
  dealer: Rect | null
}

export function relRect(el: Element, origin: { left: number; top: number }): Rect {
  const r = el.getBoundingClientRect()
  return { x: r.left - origin.left + r.width / 2, y: r.top - origin.top + r.height / 2, w: r.width, h: r.height }
}

export function snapshot(root: Element): Snap {
  const origin = root.getBoundingClientRect()
  const cards = new Map<string, CardSnap>()
  for (const el of root.querySelectorAll('[data-card-key]')) {
    cards.set(el.getAttribute('data-card-key')!, {
      face: el.getAttribute('data-face') ?? 'back',
      place: el.closest('[data-place]')?.getAttribute('data-place') ?? '',
      node: el,
      rect: relRect(el, origin),
    })
  }
  const bets = new Map<string, BetSnap>()
  for (const el of root.querySelectorAll('[data-bet-key]')) {
    bets.set(el.getAttribute('data-bet-key')!, {
      amount: Number(el.getAttribute('data-amount') ?? 0),
      chips: el.querySelectorAll('[data-chip]').length,
      node: el,
      rect: relRect(el, origin),
    })
  }
  const dealer = root.querySelector('[data-reward="dealer"]')
  return {
    hand: root.getAttribute('data-hand'),
    cards,
    bets,
    pile: root.querySelectorAll('[data-reward="pile"] [data-chip]').length,
    dealer: dealer ? relRect(dealer, origin) : null,
  }
}

export type Change =
  /** The table moved on to another hand: every card of the old one is gone, every new one dealt. */
  | { kind: 'hand' }
  | { kind: 'dealt'; key: string }
  | { kind: 'gone'; key: string; card: CardSnap }
  /** The same card turned over (a showdown, a run-out). */
  | { kind: 'turned'; key: string; up: boolean }
  /** The same card moved to another place (my live hand, from the bar to the felt). */
  | { kind: 'moved'; key: string; from: Rect }
  /** A bet grew: chips `from`..`to` of its stack are new (both 0 for a pill). */
  | { kind: 'chips'; key: string; from: number; to: number; amount: number; added: number }
  /** A bet left the felt (the street ended). */
  | { kind: 'gathered'; key: string; bet: BetSnap }
  /** The pot's pile grew (or emptied). */
  | { kind: 'pile'; from: number; to: number }
  | { kind: 'dealer'; from: Rect }

export function diffSnaps(prev: Snap, next: Snap): Change[] {
  const out: Change[] = []
  if (prev.hand !== null && next.hand !== null && prev.hand !== next.hand) out.push({ kind: 'hand' })
  for (const [key, card] of next.cards) {
    const was = prev.cards.get(key)
    if (!was) out.push({ kind: 'dealt', key })
    else if (was.face !== card.face && (was.face === 'back') !== (card.face === 'back')) out.push({ kind: 'turned', key, up: card.face !== 'back' })
    else if (was.place !== card.place) out.push({ kind: 'moved', key, from: was.rect })
  }
  for (const [key, card] of prev.cards) if (!next.cards.has(key)) out.push({ kind: 'gone', key, card })
  for (const [key, bet] of next.bets) {
    const was = prev.bets.get(key)
    if (!was) out.push({ kind: 'chips', key, from: 0, to: bet.chips, amount: bet.amount, added: bet.amount })
    else if (bet.amount > was.amount) out.push({ kind: 'chips', key, from: Math.min(was.chips, bet.chips), to: bet.chips, amount: bet.amount, added: bet.amount - was.amount })
  }
  for (const [key, bet] of prev.bets) if (!next.bets.has(key)) out.push({ kind: 'gathered', key, bet })
  if (next.pile !== prev.pile) out.push({ kind: 'pile', from: prev.pile, to: next.pile })
  if (prev.dealer && next.dealer && Math.hypot(prev.dealer.x - next.dealer.x, prev.dealer.y - next.dealer.y) > 4) out.push({ kind: 'dealer', from: prev.dealer })
  return out
}
```

- [ ] **Step 7: Create `frontend/src/table/useTableMotion.ts`.**

Create `frontend/src/table/useTableMotion.ts` (the whole file):

```ts
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { PokerView } from '../net/protocol'
import { newActions, type TableAction } from './actions'
import type { TagTone } from './fx'
import { plan } from './plan'
import { TableMotion } from './runner'
import { diffSnaps, type Snap, snapshot } from './snapshot'

/**
 * The live poker table's motion layer (spec §8): after every render it reads what the table shows,
 * compares it with the last read and plays the difference, and says each action once for screen
 * readers in `liveRef`, the table's polite live region (written directly: no render per action).
 * Off for replays.
 */
export function useTableMotion(rootRef: RefObject<HTMLElement | null>, liveRef: RefObject<HTMLElement | null>, view: PokerView,
  opts: { enabled: boolean; staging: boolean; names: string[] }): void {
  const { t, i18n } = useTranslation()
  const last = useRef<Snap | null>(null)
  const lastView = useRef<PokerView | null>(null)
  const motion = useRef<TableMotion | null>(null)
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const name = (seat: number) => opts.names[seat] ?? `#${seat + 1}`
  const amountOf = (act: TableAction) => format(act.kind === 'call' ? act.added : act.amount)

  const tag = (act: TableAction): { text: string; tone: TagTone } => {
    if (act.timedOut) return { text: t(act.kind === 'check' ? 'poker.said.timeoutCheck' : 'poker.said.timeout'), tone: 'danger' }
    const tone: TagTone = act.kind === 'bet' || act.kind === 'raise' ? 'gold' : act.kind === 'fold' ? 'dim'
      : act.kind === 'small_blind' || act.kind === 'big_blind' ? 'small' : 'plain'
    return { text: t(`poker.said.${act.kind}`, { amount: amountOf(act) }), tone }
  }
  const told = (act: TableAction) => act.timedOut
    ? t(act.kind === 'check' ? 'poker.told.timeoutCheck' : 'poker.told.timeout', { name: name(act.seat) })
    : t(`poker.told.${act.kind}`, { name: name(act.seat), amount: amountOf(act) })

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!opts.enabled || !root) return
    const next = snapshot(root)
    const prev = last.current
    last.current = next
    // While a finished hand is staged the live hand plays on unseen: its actions are not told on the table.
    const acts = opts.staging ? [] : newActions(lastView.current, view)
    lastView.current = view
    if (!prev) return
    const changes = diffSnaps(prev, next)
    if (changes.length === 0 && acts.length === 0) return
    motion.current ??= new TableMotion(root)
    motion.current.play(plan(changes, acts, { me: view.you?.seat ?? null }), { tag })
    if (acts.length > 0 && liveRef.current) liveRef.current.textContent = acts.map(told).join('. ')
  })
  useEffect(() => () => motion.current?.cancel(), [])
}
```

- [ ] **Step 8: Change `frontend/src/games/poker/DeskTable.tsx`.**

Apply to `frontend/src/games/poker/DeskTable.tsx`:

```diff
diff --git a/frontend/src/games/poker/DeskTable.tsx b/frontend/src/games/poker/DeskTable.tsx
index 586be74..74a3fcb 100644
--- a/frontend/src/games/poker/DeskTable.tsx
+++ b/frontend/src/games/poker/DeskTable.tsx
@@ -9,9 +9,8 @@ import { ActionBar } from './ActionBar'
 import { Board } from './Board'
 import { BetStack, DealerDisc, Deck, PotPile } from './FeltPieces'
 import { ChaosHand } from './ChaosHand'
-import type { PokerTableProps } from './PokerTable'
+import type { LayoutProps } from './PokerTable'
 import { SeatPlaque } from './SeatPlaque'
-import type { TableData } from './tableData'
 import { TableCard } from './TableCard'
 
 const at = (p: Pt) => {
@@ -25,7 +24,7 @@ const at = (p: Pt) => {
  * my cards lie on the felt at the bottom with my hand's name and my chaos cards beside them, and
  * every action is on one bar under the table.
  */
-export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d }: PokerTableProps & { d: TableData }) {
+export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d, rootRef }: LayoutProps) {
   const { t, format, you, me, held, reveal, staging, order, name, spyNote, spiedIndex, faceUp, marker, myTurn, board, wild, complete, live, hole, handRank, inverted, hand, myStaged } = d
   const n = order.length
   const k = (seat: number) => order.indexOf(seat)
@@ -43,7 +42,7 @@ export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d }:
   const status = myTurn ? t('blackjack.yourTurn') : view.to_act !== null ? t('blackjack.waitingFor', { name: name(view.to_act) }) : null
 
   return (
-    <div data-reward="table" data-hand={hand} data-layout="wide" className="flex flex-col gap-3">
+    <div ref={rootRef} data-reward="table" data-hand={hand} data-layout="wide" className="flex flex-col gap-3">
       <div className="flex min-h-11 items-center justify-between gap-6 px-1">
         <p className="flex items-center gap-3 text-sm font-semibold">
           <span>{view.hand_limit ? t('poker.handOf', { hand: view.hand, total: view.hand_limit }) : t('poker.hand', { hand: view.hand })}</span>
@@ -113,7 +112,7 @@ export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d }:
             <div className="absolute inset-x-0 top-0 aspect-[30/17]">
               {/* My cards on the felt; my hand's name to their left and my chaos cards to their right ride with them. */}
               <div className="absolute -translate-x-1/2 -translate-y-1/2" style={at(DESK.myCards)}>
-                <div data-reward="my-seat" className="flex min-h-[118px] min-w-[150px] justify-center">
+                <div data-reward="my-seat" data-place="felt" className="flex min-h-[118px] min-w-[150px] justify-center">
                   {felt.map((card, i) => (
                     <span key={`${hand}-${i}`} className={i === 0 ? '-rotate-6 translate-x-1.5' : 'rotate-6 -translate-x-1.5'}>
                       <TableCard motionKey={`${hand}:me-${i}`} card={card} size="mine" />
@@ -135,7 +134,7 @@ export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d }:
             <div className="pointer-events-auto absolute bottom-0 left-1/2 flex h-[78px] w-[min(calc(100vw-5rem),78rem)] -translate-x-1/2 items-center gap-4 rounded-[20px] border border-gold/45 bg-[linear-gradient(var(--color-room-raised),var(--color-room))] px-4 shadow-[0_18px_30px_-18px_#000]">
               {staging && hole.length > 0 && (
                 // While a finished hand is staged on the felt, the live hand (I may be deciding in it) waits here.
-                <div data-reward="my-seat" className="flex shrink-0 items-center gap-2">
+                <div data-reward="my-seat" data-place="bar" className="flex shrink-0 items-center gap-2">
                   <div className="flex">
                     {hole.map((card, i) => (
                       <span key={`${view.hand}-${i}`} className={i === 0 ? '-rotate-6 translate-x-1' : 'rotate-[5deg] -translate-x-1'}>
```

- [ ] **Step 9: Change `frontend/src/games/poker/PokerTable.tsx`.**

Apply to `frontend/src/games/poker/PokerTable.tsx`:

```diff
diff --git a/frontend/src/games/poker/PokerTable.tsx b/frontend/src/games/poker/PokerTable.tsx
index 9e7465d..c9f2484 100644
--- a/frontend/src/games/poker/PokerTable.tsx
+++ b/frontend/src/games/poker/PokerTable.tsx
@@ -1,4 +1,4 @@
-import type { ReactNode } from 'react'
+import { type ReactNode, type RefObject, useRef } from 'react'
 import { BalancePlaque } from '../../design/BalancePlaque'
 import { Chip } from '../../design/Chip'
 import { Countdown } from '../../design/Countdown'
@@ -6,6 +6,7 @@ import { cx } from '../../design/cx'
 import { DESKTOP, useMedia } from '../../design/useMedia'
 import type { ActionPayload, PokerView } from '../../net/protocol'
 import { potLines } from '../../rewards/handLines'
+import { useTableMotion } from '../../table/useTableMotion'
 import { ChaosCartouche } from '../blackjack/ChaosCartouche'
 import { ActionBar } from './ActionBar'
 import { ChaosHand } from './ChaosHand'
@@ -34,9 +35,20 @@ export interface PokerTableProps {
 export function PokerTable(props: PokerTableProps) {
   const desktop = useMedia(DESKTOP)
   const d = useTableData(props.view, props.names)
-  return desktop ? <DeskTable {...props} d={d} /> : <PhoneTable {...props} d={d} />
+  const root = useRef<HTMLDivElement>(null)
+  const live = useRef<HTMLParagraphElement>(null)
+  // The motion layer plays on the live table only (it comes with the reward layer); replays stay still.
+  useTableMotion(root, live, props.view, { enabled: props.rewards !== undefined, staging: d.staging, names: props.names })
+  return (
+    <>
+      {desktop ? <DeskTable {...props} d={d} rootRef={root} /> : <PhoneTable {...props} d={d} rootRef={root} />}
+      <p ref={live} className="sr-only" aria-live="polite" />
+    </>
+  )
 }
 
+export type LayoutProps = PokerTableProps & { d: TableData; rootRef: RefObject<HTMLDivElement | null> }
+
 const at = (spot: Spot) => ({ left: `${spot.left}%`, top: `${spot.top}%` })
 // A plate is centered on its spot but kept whole inside the table box (no side scroll at 360 px).
 const plateAt = (spot: Spot) => ({
@@ -44,12 +56,12 @@ const plateAt = (spot: Spot) => ({
   top: `clamp(3.5rem, ${spot.top}%, calc(100% - 3.5rem))`,
 })
 
-function PhoneTable({ view, onAction, deadlines = {}, rewards, names, d }: PokerTableProps & { d: TableData }) {
+function PhoneTable({ view, onAction, deadlines = {}, rewards, names, d, rootRef }: LayoutProps) {
   const { t, format, you, me, held, reveal, order, name, spyNote, spiedIndex, faceUp, marker, myTurn, board, wild, live, hole, handRank, inverted, hand } = d
 
   return (
     // minmax(0, 1fr): the column never grows past the page to fit a long name (no side scroll at 360 px).
-    <div data-reward="table" data-hand={hand} className="grid grid-cols-[minmax(0,1fr)] gap-3">
+    <div ref={rootRef} data-reward="table" data-hand={hand} className="grid grid-cols-[minmax(0,1fr)] gap-3">
       <div data-reward="stage" className="relative flex flex-col gap-2">
         <div className="flex justify-between px-1 text-xs font-semibold sm:text-sm">
           <span>{view.hand_limit ? t('poker.handOf', { hand: view.hand, total: view.hand_limit }) : t('poker.hand', { hand: view.hand })}</span>
@@ -132,7 +144,7 @@ function PhoneTable({ view, onAction, deadlines = {}, rewards, names, d }: Poker
           className="sticky bottom-5 z-10 flex flex-col gap-2 rounded-2xl border border-gold/45 bg-room p-3 sm:bottom-7">
           <div className="flex items-center justify-between gap-2">
             <div className="flex min-w-0 items-center gap-2.5">
-              <div data-reward="my-seat" className="flex shrink-0">
+              <div data-reward="my-seat" data-place="bar" className="flex shrink-0">
                 {hole.map((card, i) => (
                   <div key={`${view.hand}-${i}`} className={i === 0 ? '-rotate-6 translate-x-1' : 'rotate-[5deg] -translate-x-1'}>
                     <TableCard motionKey={`${view.hand}:me-${i}`} card={card} size="hand" />
```

- [ ] **Step 10: Change `frontend/src/i18n/en.json`.**

Apply to `frontend/src/i18n/en.json`:

```diff
diff --git a/frontend/src/i18n/en.json b/frontend/src/i18n/en.json
index 0f36a15..cdf3ac7 100644
--- a/frontend/src/i18n/en.json
+++ b/frontend/src/i18n/en.json
@@ -311,6 +311,31 @@
       "straight_flush": "Straight flush",
       "five_of_a_kind": "Five of a kind"
     },
-    "yourSeat": "Your seat"
+    "yourSeat": "Your seat",
+    "said": {
+      "small_blind": "Small blind {{amount}}",
+      "big_blind": "Big blind {{amount}}",
+      "check": "Checked",
+      "call": "Called {{amount}}",
+      "bet": "Bet {{amount}}",
+      "raise": "Raised to {{amount}}",
+      "all_in": "All-in {{amount}}",
+      "fold": "Folded",
+      "timeout": "Time's up",
+      "timeoutCheck": "Checked (time)",
+      "won": "Won {{amount}}"
+    },
+    "told": {
+      "small_blind": "{{name}} posted the small blind of {{amount}}",
+      "big_blind": "{{name}} posted the big blind of {{amount}}",
+      "check": "{{name}} checked",
+      "call": "{{name}} called {{amount}}",
+      "bet": "{{name}} bet {{amount}}",
+      "raise": "{{name}} raised to {{amount}}",
+      "all_in": "{{name}} went all in with {{amount}}",
+      "fold": "{{name}} folded",
+      "timeout": "Time's up for {{name}}",
+      "timeoutCheck": "Time's up for {{name}}, who checked"
+    }
   }
 }
```

- [ ] **Step 11: Change `frontend/src/i18n/pt-BR.json`.**

Apply to `frontend/src/i18n/pt-BR.json`:

```diff
diff --git a/frontend/src/i18n/pt-BR.json b/frontend/src/i18n/pt-BR.json
index 22fff16..1fed5bc 100644
--- a/frontend/src/i18n/pt-BR.json
+++ b/frontend/src/i18n/pt-BR.json
@@ -311,6 +311,31 @@
       "straight_flush": "Straight flush",
       "five_of_a_kind": "Quina"
     },
-    "yourSeat": "Seu lugar"
+    "yourSeat": "Seu lugar",
+    "said": {
+      "small_blind": "Small blind {{amount}}",
+      "big_blind": "Big blind {{amount}}",
+      "check": "Passou",
+      "call": "Pagou {{amount}}",
+      "bet": "Apostou {{amount}}",
+      "raise": "Aumentou para {{amount}}",
+      "all_in": "All-in {{amount}}",
+      "fold": "Desistiu",
+      "timeout": "Tempo esgotado",
+      "timeoutCheck": "Passou (tempo)",
+      "won": "Ganhou {{amount}}"
+    },
+    "told": {
+      "small_blind": "{{name}} pôs o small blind de {{amount}}",
+      "big_blind": "{{name}} pôs o big blind de {{amount}}",
+      "check": "{{name}} passou",
+      "call": "{{name}} pagou {{amount}}",
+      "bet": "{{name}} apostou {{amount}}",
+      "raise": "{{name}} aumentou para {{amount}}",
+      "all_in": "{{name}} foi all-in com {{amount}}",
+      "fold": "{{name}} desistiu",
+      "timeout": "Tempo esgotado para {{name}}",
+      "timeoutCheck": "Tempo esgotado para {{name}}, que passou"
+    }
   }
 }
```

- [ ] **Step 12: Run the tests and the gate.**

```bash
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Expected: all pass.

- [ ] **Step 13: Commit, PR, reviews, merge.**

```bash
git add frontend/src/games/poker/DeskTable.tsx frontend/src/games/poker/PokerTable.tsx frontend/src/i18n/en.json frontend/src/i18n/pt-BR.json frontend/src/table/actions.test.ts frontend/src/table/actions.ts frontend/src/table/plan.test.ts frontend/src/table/plan.ts frontend/src/table/runner.ts frontend/src/table/snapshot.test.ts frontend/src/table/snapshot.ts frontend/src/table/useTableMotion.test.tsx frontend/src/table/useTableMotion.ts
git commit -m "feat(table): the motion layer reads the table after every render and tells each action over its seat and to screen readers"
git push -u origin feat/table-motion-core
gh pr create --base main --title "feat(table): the motion layer reads the table after every render and tells each action over its seat and to screen readers" --body-file <body.md>
```

The PR body says in PT-BR what changed and lists the tests, with no AI trace. The code review and the security review go in as PR comments, fixes land on the branch, and once CI is green: `gh pr merge <n> --squash` (without `--delete-branch`).


---

### Task 6: Every action moves

**Branch:** `feat/table-motion-actions` · **Owner:** frontend · **PR:** `feat(table): chips arc onto their stacks, raises slam their amount, folds fly to the middle, checks knock and the turn drains a ring`

Spec §4.1 (blinds, the turn, timeout, check, call, bet or raise, the pot-sized bet, fold). Chips arc from the seat (or my balance) into the bet's stack, which shows each chip as it lands; a bet or raise slams its amount on the felt with a ring, a flash and sparks, and a pot-sized one adds the camera push and a quake; a folded hand is thrown spinning to the middle (mine turns face down first); a check knocks twice; the seat to act gets a light on the felt and a gold ring that drains over 30 s and turns red, with a tick, in the last 5 s.

**Files:**
- Create: `frontend/src/design/useSecondsLeft.ts`
- Modify: `frontend/src/design/Countdown.tsx`, `frontend/src/games/poker/DeskTable.tsx`, `frontend/src/games/poker/PokerTable.tsx`, `frontend/src/games/poker/SeatPlaque.tsx`, `frontend/src/index.css`, `frontend/src/table/fx.ts`, `frontend/src/table/plan.ts`, `frontend/src/table/runner.ts`, `frontend/src/table/snapshot.ts`, `frontend/src/table/useTableMotion.ts`
- Test: `frontend/src/games/poker/DeskTable.test.tsx`, `frontend/src/games/poker/SeatPlaque.test.tsx`, `frontend/src/table/plan.test.ts`, `frontend/src/table/useTableMotion.test.tsx`

**Interfaces:**
- Consumes: Tasks 3–5.
- Produces: `useSecondsLeft(deadline)` (moved out of `Countdown`); `SeatPlaque`'s `TurnRing` and `DECISION_MS`; `flareRing(el)` in `fx.ts`; `Step` gains `chips`, `feed`, `knock`, `throw`; `TableMotion` performs them; the `.tm-*` and `.turn-*` styles.

- [ ] **Step 1: Write the failing tests.**

Apply to `frontend/src/games/poker/DeskTable.test.tsx`:

```diff
diff --git a/frontend/src/games/poker/DeskTable.test.tsx b/frontend/src/games/poker/DeskTable.test.tsx
index d632edf..1d65154 100644
--- a/frontend/src/games/poker/DeskTable.test.tsx
+++ b/frontend/src/games/poker/DeskTable.test.tsx
@@ -1,13 +1,14 @@
 import { render, screen, within } from '@testing-library/react'
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
 import type { LastHand } from '../../net/protocol'
+import { DESKTOP } from '../../design/useMedia'
 import { useRewardStore } from '../../rewards/store'
 import { chipsFor } from '../../table/chips'
 import { pokerSeat, pokerView } from './fixtures'
 import { PokerTable } from './PokerTable'
 
 const NAMES = ['ana', 'A Rocha', 'bia']
-const desktop = () => vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })))
+const desktop = () => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === DESKTOP, addEventListener: () => {}, removeEventListener: () => {} })))
 const keys = () => [...document.querySelectorAll('[data-card-key]')].map((el) => el.getAttribute('data-card-key'))
 
 describe('PokerTable on the desktop (layout A)', () => {
```

Create `frontend/src/games/poker/SeatPlaque.test.tsx` (the whole file):

```tsx
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { pokerSeat } from './fixtures'
import { SeatPlaque } from './SeatPlaque'

describe('SeatPlaque, the turn', () => {
  it('drains a ring around the plate whose turn it is, red and trembling in the last five seconds', () => {
    const { container, rerender } = render(<SeatPlaque seat={pokerSeat(1)} name="A Rocha" isTurn deadline={Date.now() + 20_000} />)
    expect(container.querySelector('.turn-ring')).not.toHaveClass('late')
    expect(container.querySelector('button')).not.toHaveClass('seat-late')
    rerender(<SeatPlaque seat={pokerSeat(1)} name="A Rocha" isTurn deadline={Date.now() + 4_000} />)
    expect(container.querySelector('.turn-ring')).toHaveClass('late')
    expect(container.querySelector('button')).toHaveClass('seat-late')
    rerender(<SeatPlaque seat={pokerSeat(1)} name="A Rocha" isTurn={false} />)
    expect(container.querySelector('.turn-ring')).toBeNull()
  })

  it('starts a ring part drained when the turn began before the page did', () => {
    const { container } = render(<SeatPlaque seat={pokerSeat(1)} name="A Rocha" isTurn deadline={Date.now() + 10_000} />)
    const elapsed = Number.parseInt((container.querySelector('.turn-ring') as SVGElement).style.getPropertyValue('--elapsed'))
    expect(elapsed).toBeLessThanOrEqual(-19_000)
  })
})
```

Replace `frontend/src/table/plan.test.ts` with (the whole file):

```ts
import { describe, expect, it } from 'vitest'
import type { TableAction } from './actions'
import { plan } from './plan'

const act = (over: Partial<TableAction>): TableAction => ({ seat: 1, kind: 'call', amount: 40, added: 40, heavy: false, timedOut: false, ...over })

describe('plan, callouts', () => {
  it('puts what each seat did over it, at once, in order', () => {
    const steps = plan([], [act({ seat: 1, kind: 'call' }), act({ seat: 2, kind: 'fold', added: 0 })], { me: 0 })
    expect(steps).toEqual([
      { at: 0, fx: 'tag', act: act({ seat: 1, kind: 'call' }) },
      { at: 60, fx: 'tag', act: act({ seat: 2, kind: 'fold', added: 0 }) },
    ])
  })

  it('leaves an all-in to its own stamp', () => {
    expect(plan([], [act({ kind: 'all_in' })], { me: 0 })).toEqual([])
  })
})

const card = { face: 'back', place: '', node: {} as Element, rect: { x: 0, y: 0, w: 40, h: 56 } }

describe('plan, actions', () => {
  it('flies a call’s chips plainly and a raise’s higher, a pot-sized one hardest', () => {
    const chips = (key: string) => ({ kind: 'chips' as const, key, from: 0, to: 4, amount: 80, added: 80 })
    const flight = (a: TableAction) => plan([chips('1')], [a], { me: 0 }).find((s) => s.fx === 'chips')
    expect(flight(act({ seat: 1, kind: 'call' }))).toEqual({ at: 0, fx: 'chips', key: '1', from: 0, to: 4, seat: 1, power: 'call', amount: 80 })
    expect(flight(act({ seat: 1, kind: 'raise' }))).toMatchObject({ power: 'raise' })
    expect(flight(act({ seat: 1, kind: 'bet', heavy: true }))).toMatchObject({ power: 'heavy' })
  })

  it('leaves my all-in’s chips to the all-in effect, but flies another’s', () => {
    const chips = (key: string) => ({ kind: 'chips' as const, key, from: 0, to: 9, amount: 1000, added: 1000 })
    expect(plan([chips('0')], [act({ seat: 0, kind: 'all_in' })], { me: 0 })).toEqual([])
    expect(plan([chips('2')], [act({ seat: 2, kind: 'all_in' })], { me: 0 })).toEqual([
      { at: 0, fx: 'chips', key: '2', from: 0, to: 9, seat: 2, power: 'raise', amount: 1000 },
    ])
  })

  it('knocks for a check and throws the cards of a fold, one after the other', () => {
    const steps = plan([
      { kind: 'gone', key: '12:seat-2-0', card },
      { kind: 'gone', key: '12:seat-2-1', card },
    ], [act({ seat: 1, kind: 'check', added: 0 }), act({ seat: 2, kind: 'fold', added: 0 })], { me: 0 })
    expect(steps.filter((s) => s.fx !== 'tag')).toEqual([
      { at: 0, fx: 'knock', seat: 1 },
      { at: 0, fx: 'throw', key: '12:seat-2-0', card, seat: 2, order: 0, mine: false },
      { at: 60, fx: 'throw', key: '12:seat-2-1', card, seat: 2, order: 1, mine: false },
    ])
  })

  it('throws my own cards face down first', () => {
    const steps = plan([{ kind: 'gone', key: '12:me-0', card: { ...card, face: 'AS' } }], [], { me: 0 })
    expect(steps).toEqual([{ at: 0, fx: 'throw', key: '12:me-0', card: { ...card, face: 'AS' }, seat: 0, order: 0, mine: true }])
  })
})
```

Apply to `frontend/src/table/useTableMotion.test.tsx`:

```diff
diff --git a/frontend/src/table/useTableMotion.test.tsx b/frontend/src/table/useTableMotion.test.tsx
index 18e165b..cf05909 100644
--- a/frontend/src/table/useTableMotion.test.tsx
+++ b/frontend/src/table/useTableMotion.test.tsx
@@ -2,13 +2,16 @@ import { render, screen } from '@testing-library/react'
 import { act } from 'react'
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
 import { setUserReducedMotion } from '../design/motion'
-import { pokerView } from '../games/poker/fixtures'
+import { DESKTOP } from '../design/useMedia'
+import { pokerSeat, pokerView } from '../games/poker/fixtures'
 import { PokerTable } from '../games/poker/PokerTable'
 import type { PokerView } from '../net/protocol'
 
 const NAMES = ['ana', 'A Rocha', 'bia']
 type Line = PokerView['history'][number]
 const line = (seat: number, kind: string, amount: number, timed_out = false): Line => ({ seat, kind, amount, street: 'flop', timed_out })
+const layer = () => document.querySelector('.reward-fx-layer')!
+const desktop = () => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === DESKTOP, addEventListener: () => {}, removeEventListener: () => {} })))
 const tags = () => [...document.querySelectorAll('.reward-fx-layer .tm-tag')].map((el) => el.textContent)
 
 function Live({ view }: { view: PokerView }) {
@@ -19,6 +22,7 @@ describe('the table’s motion layer', () => {
   beforeEach(() => vi.useFakeTimers())
   afterEach(() => {
     vi.useRealTimers()
+    vi.unstubAllGlobals()
     setUserReducedMotion(null)
     document.querySelector('.reward-fx-layer')?.remove()
   })
@@ -48,4 +52,43 @@ describe('the table’s motion layer', () => {
     act(() => vi.advanceTimersByTime(10))
     expect(tags()).toEqual([])
   })
+
+  it('flies a bet’s chips to its stack, which shows each one as it lands, then slams the amount', () => {
+    desktop()
+    const seats = (bet: number) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet }), pokerSeat(2)]
+    const { rerender } = render(<Live view={pokerView({ seats: seats(0), history: [], current_bet: 0 })} />)
+    rerender(<Live view={pokerView({ seats: seats(80), history: [line(1, 'raise', 80)] })} />)
+    const chips = [...document.querySelectorAll<HTMLElement>('[data-bet-key="1"] [data-chip]')]
+    expect(chips.length).toBeGreaterThan(0)
+    expect(chips.every((c) => c.style.opacity === '0')).toBe(true) // waiting for their chip to land
+    act(() => vi.advanceTimersByTime(30))
+    expect(layer().querySelectorAll('.tm-coin').length).toBeGreaterThan(0)
+    act(() => vi.advanceTimersByTime(800))
+    expect(chips.every((c) => c.style.opacity === '')).toBe(true)
+    expect(layer().querySelector('.tm-slam')).toHaveTextContent('80')
+    act(() => vi.advanceTimersByTime(2000))
+    expect(layer().querySelectorAll('.tm-coin, .tm-slam')).toHaveLength(0)
+  })
+
+  it('throws a folded hand to the middle and knocks for a check', () => {
+    const seats = (folded: boolean) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet: 80 }), pokerSeat(2, folded ? { folded: true, in_hand: false, cards: 0 } : {})]
+    const { rerender } = render(<Live view={pokerView({ seats: seats(false), history: [] })} />)
+    rerender(<Live view={pokerView({ seats: seats(true), history: [line(2, 'fold', 0), line(0, 'check', 0)] })} />)
+    act(() => vi.advanceTimersByTime(100))
+    expect(layer().querySelectorAll('.tm-ghost [data-card-key^="12:seat-2-"]')).toHaveLength(2)
+    expect(layer().querySelectorAll('.tm-ripple').length).toBeGreaterThan(0)
+    act(() => vi.advanceTimersByTime(2500))
+    expect(layer().querySelectorAll('.tm-ghost, .tm-ripple')).toHaveLength(0)
+  })
+
+  it('shows chips at once and throws nothing under reduced motion', () => {
+    desktop()
+    setUserReducedMotion(true)
+    const seats = (bet: number, folded: boolean) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet }), pokerSeat(2, folded ? { folded: true, in_hand: false, cards: 0 } : {})]
+    const { rerender } = render(<Live view={pokerView({ seats: seats(0, false), history: [] })} />)
+    rerender(<Live view={pokerView({ seats: seats(80, true), history: [line(1, 'raise', 80), line(2, 'fold', 0)] })} />)
+    act(() => vi.advanceTimersByTime(10))
+    expect([...document.querySelectorAll<HTMLElement>('[data-bet-key="1"] [data-chip]')].every((c) => c.style.opacity === '')).toBe(true)
+    expect(layer().querySelectorAll('.tm-coin, .tm-ghost')).toHaveLength(0)
+  })
 })
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd frontend && npx vitest run src/table src/games/poker
```

Expected: 8 failed, 11 passed: the two turn-ring tests of `SeatPlaque.test.tsx`, the chips, slam, knock and throw steps of `plan.test.ts`, and the flights and throws of `useTableMotion.test.tsx`.

- [ ] **Step 3: Create `frontend/src/design/useSecondsLeft.ts`.**

Create `frontend/src/design/useSecondsLeft.ts` (the whole file):

```ts
import { useEffect, useState } from 'react'

/** Seconds left until `deadline`, ticking four times a second; null without one. */
export function useSecondsLeft(deadline: number | undefined): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (deadline === undefined) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [deadline])
  return deadline === undefined ? null : Math.max(0, Math.ceil((deadline - now) / 1000))
}
```

- [ ] **Step 4: Change `frontend/src/design/Countdown.tsx`.**

Replace `frontend/src/design/Countdown.tsx` with (the whole file):

```tsx
import { cx } from './cx'
import { useSecondsLeft } from './useSecondsLeft'

/** Seconds left on a decision (visual only: the server decides when time is up). */
export function Countdown({ deadline, className }: { deadline: number | undefined; className?: string }) {
  const seconds = useSecondsLeft(deadline)
  if (seconds === null) return null
  return (
    <span role="timer" aria-label={`${seconds}s`}
      className={cx('inline-block rounded-full border px-2.5 font-body text-sm font-bold tabular-nums',
        seconds <= 5 ? 'border-danger text-danger' : 'border-gold text-gold-light', className)}>
      {seconds}s
    </span>
  )
}
```

- [ ] **Step 5: Change `frontend/src/games/poker/DeskTable.tsx`.**

Apply to `frontend/src/games/poker/DeskTable.tsx`:

```diff
diff --git a/frontend/src/games/poker/DeskTable.tsx b/frontend/src/games/poker/DeskTable.tsx
index 74a3fcb..773e68f 100644
--- a/frontend/src/games/poker/DeskTable.tsx
+++ b/frontend/src/games/poker/DeskTable.tsx
@@ -3,7 +3,7 @@ import { BalancePlaque } from '../../design/BalancePlaque'
 import { Countdown } from '../../design/Countdown'
 import { cx } from '../../design/cx'
 import { potLines } from '../../rewards/handLines'
-import { DESK, betPoint, buttonPoint, pct, type Pt, seatPoint } from '../../table/geometry'
+import { DESK, betPoint, buttonPoint, pct, type Pt, seatPoint, spotlightPoint } from '../../table/geometry'
 import { ChaosCartouche } from '../blackjack/ChaosCartouche'
 import { ActionBar } from './ActionBar'
 import { Board } from './Board'
@@ -65,6 +65,9 @@ export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d, r
       <div className="desk-stage relative isolate mx-auto flex w-full flex-col gap-[18px]">
         <div data-reward="stage" className="relative aspect-[30/17] w-full">
           <div aria-hidden data-reward="oval" className="desk-felt felt-rail absolute left-[4.1667%] top-[10.2941%] h-[82.3529%] w-[91.6667%]" />
+          {order.map((seat, i) => (
+            <span key={seat} aria-hidden className={cx('turn-spot h-[190px] w-[380px]', !staging && view.to_act === seat && 'on')} style={at(spotlightPoint(i, n))} />
+          ))}
           <div className="absolute z-[5] -translate-x-1/2 -translate-y-1/2 pt-3" style={at(DESK.board)}>
             {/* The deck rides with the board, 66 px left of its first card, whatever the table's size. */}
             <Deck style={{ left: -66, top: 'calc(50% + 6px)' }} />
```

- [ ] **Step 6: Change `frontend/src/games/poker/PokerTable.tsx`.**

Apply to `frontend/src/games/poker/PokerTable.tsx`:

```diff
diff --git a/frontend/src/games/poker/PokerTable.tsx b/frontend/src/games/poker/PokerTable.tsx
index c9f2484..a9261a3 100644
--- a/frontend/src/games/poker/PokerTable.tsx
+++ b/frontend/src/games/poker/PokerTable.tsx
@@ -79,6 +79,10 @@ function PhoneTable({ view, onAction, deadlines = {}, rewards, names, d, rootRef
         {/* The oval: plates on the rim, my bet on the felt, the board and the pot in the middle. */}
         <div className="relative isolate mx-auto aspect-[4/5] w-full max-w-[34rem] sm:aspect-[7/5]">
           <div aria-hidden data-reward="oval" className="felt-rail absolute inset-x-[6%] inset-y-[9%] rounded-[50%/46%] border-2 border-gold bg-[radial-gradient(80%_70%_at_50%_30%,var(--color-felt),var(--color-felt-edge)_80%)] shadow-[inset_0_0_0_5px_var(--color-felt-edge),inset_0_0_0_6px_rgb(212_175_55/0.35),0_18px_30px_-18px_#000]" />
+          {order.map((seat, k) => (
+            <span key={`spot-${seat}`} aria-hidden className={cx('turn-spot h-[100px] w-[200px]', !d.staging && view.to_act === seat && 'on')}
+              style={at(feltSpot(rimSpot(k, order.length), 0.3))} />
+          ))}
           {order.map((seat, k) => {
             const spot = rimSpot(k, order.length)
             const data = view.seats[seat]!
```

- [ ] **Step 7: Change `frontend/src/games/poker/SeatPlaque.tsx`.**

Apply to `frontend/src/games/poker/SeatPlaque.tsx`:

```diff
diff --git a/frontend/src/games/poker/SeatPlaque.tsx b/frontend/src/games/poker/SeatPlaque.tsx
index 23f84e4..e005510 100644
--- a/frontend/src/games/poker/SeatPlaque.tsx
+++ b/frontend/src/games/poker/SeatPlaque.tsx
@@ -1,7 +1,9 @@
-import { useId, useState } from 'react'
+import { type CSSProperties, useEffect, useId, useState } from 'react'
 import { useTranslation } from 'react-i18next'
 import { Chip } from '../../design/Chip'
+import { tock } from '../../audio/sfx'
 import { Countdown } from '../../design/Countdown'
+import { useSecondsLeft } from '../../design/useSecondsLeft'
 import { cx } from '../../design/cx'
 import type { PokerSeatView } from '../../net/protocol'
 import { rate } from './seating'
@@ -9,6 +11,24 @@ import { TableCard } from './TableCard'
 
 export type Marker = 'D' | 'SB' | 'BB'
 
+/** A decision's time (spec F2 §3.4); the ring drains over it. */
+export const DECISION_MS = 30_000
+
+/**
+ * The ring of gold around the plate whose turn it is, draining with the clock (spec §4.1); in the
+ * last five seconds it turns red, and the plate trembles with a tick each second.
+ */
+function TurnRing({ deadline, late }: { deadline: number; late: boolean }) {
+  // When the ring started, measured once: a reload mid-turn starts it part drained.
+  const [elapsed] = useState(() => Math.max(0, DECISION_MS - (deadline - Date.now())))
+  const style = { '--elapsed': `-${elapsed}ms` } as CSSProperties
+  return (
+    <svg aria-hidden className={cx('turn-ring', late && 'late')} viewBox="0 0 130 64" preserveAspectRatio="none" style={style}>
+      <rect x="2" y="2" width="126" height="60" rx="13" pathLength={100} />
+    </svg>
+  )
+}
+
 export interface SeatPlaqueProps {
   seat: PokerSeatView
   name: string
@@ -47,6 +67,11 @@ export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spiedIndex =
   const showing = faceUp !== undefined && spiedIndex === null // a replay: every card face up, side by side
   const stat = (count: number) => rate(count, seat.stats.hands)
   const pill = !desk && seat.bet > 0
+  const seconds = useSecondsLeft(isTurn ? deadline : undefined)
+  const late = seconds !== null && seconds <= 5
+  useEffect(() => {
+    if (late && seconds !== null && seconds > 0) tock()
+  }, [late, seconds])
 
   return (
     <section aria-label={name} data-seat={seat.seat} className={cx('relative flex flex-col items-center transition-opacity', desk ? 'w-[124px]' : 'w-[5.5rem] sm:w-28',
@@ -64,7 +89,7 @@ export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spiedIndex =
       )}
       <div className="relative z-10 w-full">
         <button type="button" aria-expanded={open} aria-controls={statsId} onClick={() => setOpen((v) => !v)}
-          className={cx('w-full min-h-11 rounded-xl border bg-room px-1.5 py-1 text-center shadow-[0_3px_0_rgb(0_0_0/0.45)]',
+          className={cx('relative w-full min-h-11 rounded-xl border bg-room px-1.5 py-1 text-center shadow-[0_3px_0_rgb(0_0_0/0.45)]', late && 'seat-late',
             pill && 'pb-2.5',
             outcome === 'won' ? 'border-gold-light shadow-[0_0_0_2px_var(--color-gold-light),0_3px_0_rgb(0_0_0/0.45)]'
               : isTurn ? 'border-gold-light shadow-[inset_0_0_0_1px_var(--color-gold-light),0_3px_0_rgb(0_0_0/0.45)]' : 'border-gold/50')}>
@@ -74,6 +99,7 @@ export function SeatPlaque({ seat, name, isTurn, deadline, faceUp, spiedIndex =
             {status ?? format(seat.chips)}
           </span>
           {isTurn && <Countdown deadline={deadline} className="mt-0.5 text-xs" />}
+          {isTurn && deadline !== undefined && <TurnRing key={deadline} deadline={deadline} late={late} />}
         </button>
         {marker && (
           <span aria-label={t(`poker.markers.${marker}`)}
```

- [ ] **Step 8: Change `frontend/src/index.css`.**

Apply to `frontend/src/index.css`:

```diff
diff --git a/frontend/src/index.css b/frontend/src/index.css
index d918897..871ed71 100644
--- a/frontend/src/index.css
+++ b/frontend/src/index.css
@@ -489,3 +489,57 @@
   background-image: repeating-linear-gradient(90deg, transparent 0 5px, rgb(255 255 255 / 0.72) 5px 8px);
   box-shadow: inset 0 -3px 0 rgb(0 0 0 / 0.28), 0 1px 0 rgb(0 0 0 / 0.5);
 }
+/* The turn (spec §4.1): a ring of gold drains around the plate; red, with a tremor each second, at the end. */
+.turn-ring {
+  position: absolute;
+  inset: -3px;
+  width: calc(100% + 6px);
+  height: calc(100% + 6px);
+  overflow: visible;
+  pointer-events: none;
+}
+.turn-ring rect {
+  fill: none;
+  stroke: var(--color-gold-light);
+  stroke-width: 3;
+  stroke-linecap: round;
+  stroke-dasharray: 100;
+  vector-effect: non-scaling-stroke;
+  animation: turn-ring 30s linear var(--elapsed, 0ms) both;
+}
+.turn-ring.late rect {
+  stroke: var(--color-danger);
+}
+@keyframes turn-ring {
+  to { stroke-dashoffset: 100; }
+}
+.seat-late {
+  animation: seat-late 1s linear infinite;
+}
+@keyframes seat-late {
+  0%, 12%, 100% { transform: none; }
+  3% { transform: translateX(3px); }
+  6% { transform: translateX(-3px); }
+  9% { transform: translateX(2px); }
+}
+/* The light on the felt in front of whoever is to act. */
+.turn-spot {
+  position: absolute;
+  translate: -50% -50%;
+  border-radius: 50%;
+  pointer-events: none;
+  mix-blend-mode: screen;
+  opacity: 0;
+  background: radial-gradient(closest-side, rgb(243 221 146 / 0.2), rgb(243 221 146 / 0.06) 60%, transparent);
+  transition: opacity 0.45s var(--ease-snappy);
+}
+.turn-spot.on {
+  opacity: 1;
+}
+/* Reduced motion: the ring stays whole and the plate still (the countdown and the red still say it). */
+@media (prefers-reduced-motion: reduce) {
+  .turn-ring rect, .seat-late { animation: none !important; }
+}
+:root[data-reduced-motion] .turn-ring rect, :root[data-reduced-motion] .seat-late {
+  animation: none !important;
+}
```

- [ ] **Step 9: Change `frontend/src/table/fx.ts`.**

Apply to `frontend/src/table/fx.ts`:

```diff
diff --git a/frontend/src/table/fx.ts b/frontend/src/table/fx.ts
index c1e4a3d..88e39b5 100644
--- a/frontend/src/table/fx.ts
+++ b/frontend/src/table/fx.ts
@@ -144,6 +144,23 @@ export function callout(tl: Timeline, at: Point, text: string, tone: TagTone, ms
     .to(e, { opacity: 0, y: at.y - 10, duration: 0.35, delay: Math.max(0, ms / 1000 - 0.4), ease: 'power1.in' })
 }
 
+/** The gold ring of a plate flares once and fades (a bet or raise landed). */
+export function flareRing(el: Element): void {
+  gsap.fromTo(el, { boxShadow: '0 0 0 5px rgb(243 221 146 / 0.95), 0 3px 0 rgb(0 0 0 / 0.45)' },
+    { boxShadow: '0 0 0 0px rgb(243 221 146 / 0), 0 3px 0 rgb(0 0 0 / 0.45)', duration: 0.7, ease: 'power2.out', clearProps: 'boxShadow' })
+}
+
+/** A short quake of `el` with GSAP (so it composes with a camera's scale), fading out. */
+export function quake(el: Element, px: number, ms: number): void {
+  const steps = Math.max(2, Math.round(ms / 40))
+  const tl = gsap.timeline()
+  for (let i = 0; i < steps; i++) {
+    const fade = 1 - i / steps
+    tl.to(el, { x: jitter(px) * fade, y: jitter(px) * fade * 0.6, duration: 0.04, ease: 'none' })
+  }
+  tl.to(el, { x: 0, y: 0, duration: 0.06 })
+}
+
 /** Pushes the camera toward a point of `stage` (a scale around it); 1 brings it back. */
 export function camera(stage: HTMLElement, at: Point, scale: number, ms: number, ease = 'power2.inOut'): void {
   const r = stage.getBoundingClientRect()
```

- [ ] **Step 10: Change `frontend/src/table/plan.ts`.**

Replace `frontend/src/table/plan.ts` with (the whole file):

```ts
import type { TableAction } from './actions'
import type { CardSnap, Change } from './snapshot'

/*
 * The table's choreography (spec §4): from what changed on the table and what the seats did, the
 * steps to play and when (ms from now). Pure, so the timing rules are tested without a DOM.
 */

/** How a bet lands: a call plainly, a bet or raise higher with a slam, a pot-sized one with the camera too. */
export type Power = 'call' | 'raise' | 'heavy'

export type Step =
  /** What a seat did, in a pill over it (spec §4.2). */
  | { at: number; fx: 'tag'; act: TableAction }
  /** Chips `from`..`to` of a bet's stack fly in from the seat (or my balance). */
  | { at: number; fx: 'chips'; key: string; from: number; to: number; seat: number; power: Power; amount: number }
  /** Two knocks on the felt: a check. */
  | { at: number; fx: 'knock'; seat: number }
  /** A card the table no longer shows, thrown to the middle (a fold, a muck). */
  | { at: number; fx: 'throw'; key: string; card: CardSnap; seat: number; order: number; mine: boolean }

export interface PlanContext {
  /** My seat, or null for a spectator. */
  me: number | null
}

/** `12:seat-3-1` → 3; `12:me-0` → my seat; anything else → null. */
export function seatOfKey(key: string, me: number | null): number | null {
  const spot = key.split(':')[1] ?? ''
  if (spot.startsWith('me-')) return me
  const m = /^seat-(\d+)-/.exec(spot)
  return m ? Number(m[1]) : null
}

export function plan(changes: Change[], acts: TableAction[], ctx: PlanContext): Step[] {
  const steps: Step[] = []
  const actOf = (seat: number) => [...acts].reverse().find((a) => a.seat === seat)
  // The all-in has its own stamp (PokerRewardLayer); every other action gets its pill.
  acts.filter((a) => a.kind !== 'all_in').forEach((act, i) => steps.push({ at: i * 60, fx: 'tag', act }))
  for (const act of acts) if (act.kind === 'check') steps.push({ at: 0, fx: 'knock', seat: act.seat })

  for (const change of changes) {
    if (change.kind !== 'chips') continue
    const seat = Number(change.key)
    const act = actOf(seat)
    // My all-in already slides my stack to the felt (PokerRewardLayer): its chips are not flown twice.
    if (act?.kind === 'all_in' && seat === ctx.me) continue
    const power: Power = act?.heavy ? 'heavy' : act && ['bet', 'raise', 'all_in'].includes(act.kind) ? 'raise' : 'call'
    steps.push({ at: 0, fx: 'chips', key: change.key, from: change.from, to: change.to, seat, power, amount: change.amount })
  }

  const thrown = new Map<number, number>()
  for (const change of changes) {
    if (change.kind !== 'gone') continue
    const seat = seatOfKey(change.key, ctx.me)
    if (seat === null) continue
    const order = thrown.get(seat) ?? 0
    thrown.set(seat, order + 1)
    steps.push({ at: order * 60, fx: 'throw', key: change.key, card: change.card, seat, order, mine: change.key.includes(':me-') })
  }
  return steps.sort((a, b) => a.at - b.at)
}
```

- [ ] **Step 11: Change `frontend/src/table/runner.ts`.**

Replace `frontend/src/table/runner.ts` with (the whole file):

```ts
import { gsap } from 'gsap'
import { knock as knockSound, sample, thump } from '../audio/sfx'
import { prefersReducedMotion } from '../design/motion'
import { Timeline } from '../rewards/effects'
import { vignette } from '../rewards/ladder'
import type { TableAction } from './actions'
import { callout, camera, coins, feltFlash, flareRing, ghost, type Point, puff, quake, type Rect, ripple, slam, sparks, type TagTone } from './fx'
import { flip } from './flip'
import type { Step } from './plan'

export interface Texts {
  /** The pill's words and tone for an action ("Aumentou para 80", gold). */
  tag: (act: TableAction) => { text: string; tone: TagTone }
  /** An amount in the player's language ("1.020"). */
  amount: (n: number) => string
}

/** How long each step keeps the table busy (ms), for the "more than a second behind" rule. */
const LENGTH: Record<Step['fx'], number> = { tag: 0, chips: 900, knock: 350, throw: 900 }
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const center = (el: Element): Point => {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

/**
 * Plays the planner's steps on one table (spec §4.3). Steps start as soon as their view arrives
 * and may overlap. A table more than a second behind drops what is left and starts again from
 * what it shows; cancel() brings back anything a step hid and stops every pending step.
 */
export class TableMotion {
  private tl = new Timeline()
  private hidden = new Set<HTMLElement>()
  private until = 0
  private texts: Texts = { tag: () => ({ text: '', tone: 'plain' }), amount: String }
  private me: number | null = null
  private readonly root: HTMLElement

  constructor(root: HTMLElement) {
    this.root = root
  }

  /** `texts` come with every play, so a change of language or names is never stale. */
  play(steps: Step[], texts: Texts, me: number | null): void {
    this.texts = texts
    this.me = me
    const reduced = prefersReducedMotion()
    if (this.until - Date.now() > 1000) this.cancel()
    for (const step of steps) {
      if (!reduced) this.prepare(step)
      this.tl.at(step.at, () => this.perform(step, reduced))
      this.until = Math.max(this.until, Date.now() + step.at + LENGTH[step.fx])
    }
  }

  cancel(): void {
    this.tl.cancel()
    this.tl = new Timeline()
    this.hidden.forEach((el) => this.show(el))
    this.until = 0
  }

  private hide(el: HTMLElement): void {
    el.style.opacity = '0'
    this.hidden.add(el)
  }

  private show(el: HTMLElement): void {
    el.style.removeProperty('opacity')
    this.hidden.delete(el)
  }

  /** Before the first paint: what a step will bring in waits hidden until its turn. */
  private prepare(step: Step): void {
    if (step.fx === 'chips') this.chipsOf(step.key, step.from, step.to).forEach((chip) => this.hide(chip))
  }

  private perform(step: Step, reduced: boolean): void {
    switch (step.fx) {
      case 'tag': {
        const { text, tone } = this.texts.tag(step.act)
        callout(this.tl, this.tagPoint(step.act.seat), text, tone, step.act.kind === 'fold' ? 1000 : 1400, reduced)
        break
      }
      case 'chips':
        if (reduced) sample('collide', 0.6)
        else this.chips(step)
        break
      case 'knock':
        this.knock(step.seat, reduced)
        break
      case 'throw':
        if (!reduced) this.throwCard(step)
        break
    }
  }

  private chipsOf(key: string, from: number, to: number): HTMLElement[] {
    const stack = this.root.querySelector(`[data-bet-key="${key}"]`)
    return stack ? [...stack.querySelectorAll<HTMLElement>('[data-chip]')].slice(from, to) : []
  }

  private plate(seat: number): Element | null {
    if (seat === this.me) return this.root.querySelector('[data-reward="balance"]') ?? this.root.querySelector('[data-reward="my-seat"]')
    return this.root.querySelector(`[data-seat="${seat}"] button`) ?? this.root.querySelector(`[data-seat="${seat}"]`)
  }

  private chips(step: Extract<Step, { fx: 'chips' }>): void {
    const stack = this.root.querySelector<HTMLElement>(`[data-bet-key="${step.key}"]`)
    const from = this.plate(step.seat)
    if (!stack || !from) return
    const chips = this.chipsOf(step.key, step.from, step.to)
    // A stack is anchored at its foot (a 0 x 0 box); a phone's pill is a box of its own.
    const r = stack.getBoundingClientRect()
    const to = chips.length > 0 ? { x: r.left, y: r.top - 5 } : center(stack)
    const strong = step.power !== 'call'
    const heavy = step.power === 'heavy'
    const count = chips.length || (heavy ? 6 : strong ? 4 : 2)
    sample('handle', 0.45)
    const end = coins(this.tl, center(from), to, count, {
      arc: heavy ? 135 : strong ? 88 : 50, ms: heavy ? 600 : 500, stagger: strong ? 45 : 75,
      land: (i) => {
        const chip = chips[i]
        if (chip) {
          this.show(chip)
          gsap.fromTo(chip, { y: -16 }, { y: 0, duration: 0.32, ease: 'bounce.out' })
        }
        gsap.fromTo(stack, { scale: 1.12 }, { scale: 1, duration: 0.22, ease: 'back.out(3)', overwrite: 'auto' })
        sample(i === 0 ? 'collide' : 'lay', 0.75)
      },
    })
    this.tl.at(end, () => {
      const pill = stack.querySelector('.rounded-full') ?? stack
      gsap.fromTo(pill, { scale: heavy ? 2.2 : strong ? 1.7 : 1.3 }, { scale: 1, duration: 0.5, ease: 'back.out(3)' })
      if (!strong) {
        feltFlash(this.tl, to, 0.55)
        return
      }
      slam(this.tl, { x: to.x, y: to.y - 58 }, this.texts.amount(step.amount), heavy ? 76 : 54, heavy ? 450 : 250)
      ripple(this.tl, to, heavy ? 5.5 : 3.6, true)
      feltFlash(this.tl, to, heavy ? 1.7 : 1)
      sparks(this.tl, { x: to.x, y: to.y - 14 }, heavy ? 32 : 14, heavy ? 1.35 : 1)
      flareRing(from)
      sample('stack')
      thump(heavy ? 1.6 : 0.7)
      if (heavy) {
        const stage = this.root.querySelector<HTMLElement>('[data-reward="stage"]')
        if (stage) {
          camera(stage, to, 1.04, 100, 'power2.out')
          this.tl.at(120, () => camera(stage, to, 1, 550, 'power3.out'))
          quake(stage, 7, 420)
        }
        vignette(this.tl, 1000)
      }
    })
  }

  private knock(seat: number, reduced: boolean): void {
    const plate = this.plate(seat)
    const oval = this.root.querySelector('[data-reward="oval"]')
    for (const delay of [0, 175]) {
      this.tl.at(delay, () => {
        knockSound()
        if (reduced || !plate) return
        gsap.fromTo(plate, { y: 0 }, { y: 3, duration: 0.06, yoyo: true, repeat: 1 })
        const p = center(plate), c = oval ? center(oval) : p
        ripple(this.tl, { x: p.x + (c.x - p.x) * 0.35, y: p.y + (c.y - p.y) * 0.35 })
      })
    }
  }

  private abs(rel: Rect): Rect {
    const o = this.root.getBoundingClientRect()
    return { ...rel, x: rel.x + o.left, y: rel.y + o.top }
  }

  /** The middle of the table, just above the board: where thrown cards land. */
  private muck(order: number): Point {
    const board = this.root.querySelector('[data-reward="board"]')
    const r = (board ?? this.root).getBoundingClientRect()
    return { x: r.left + r.width / 2 + rnd(-60, 60) + order * 18, y: r.top - 40 + rnd(-8, 8) }
  }

  private throwCard(step: Extract<Step, { fx: 'throw' }>): void {
    const rect = this.abs(step.card.rect)
    const holder = ghost(this.tl, step.card.node, rect, 1900)
    const land = this.muck(step.order)
    const mid = { x: (rect.x + land.x) / 2 + rnd(-30, 30), y: (rect.y + land.y) / 2 - 34 }
    const scale = step.mine ? 0.48 : 1
    if (step.mine) flip(step.card.node, { toUp: false, ms: 200 })
    sample('shove')
    gsap.timeline({ delay: step.mine ? 0.2 : 0 })
      .to(holder, { scale: step.mine ? 1.04 : 1.3, y: rect.y - 12, duration: 0.09, ease: 'power2.out' })
      .to(holder, { motionPath: { path: [{ x: rect.x, y: rect.y - 12 }, mid, land], curviness: 1 }, rotation: (step.order ? -1 : 1) * rnd(260, 420), scale, duration: 0.5, ease: 'power3.out' })
      .fromTo(holder, { filter: 'blur(1.6px)' }, { filter: 'blur(0px)', duration: 0.32, ease: 'power1.in' }, '<')
      .add(() => {
        sample('place', 0.35)
        puff(this.tl, { x: land.x, y: land.y + 10 }, 7)
      })
      .to(holder, { x: `+=${rnd(10, 28) * (land.x < rect.x ? -1 : 1)}`, y: `+=${rnd(-6, 8)}`, rotation: `+=${rnd(-18, 18)}`, duration: 0.34, ease: 'power2.out' })
      .to(holder, { opacity: 0, scale: scale * 0.9, duration: 0.5, delay: 0.55, ease: 'power1.in' })
  }

  /** Over a seat's plate (its cards included); for me, under my cards on the felt or over them in the bar. */
  private tagPoint(seat: number): Point {
    const plate = this.root.querySelector(`[data-seat="${seat}"]`)
    if (plate) {
      const r = plate.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top - 6 }
    }
    const mine = this.root.querySelector('[data-reward="my-seat"][data-place="felt"]') ?? this.root.querySelector('[data-reward="my-seat"]')
    const r = (mine ?? this.root).getBoundingClientRect()
    const below = mine?.getAttribute('data-place') === 'felt'
    return { x: r.left + r.width / 2, y: below ? r.bottom + 22 : r.top - 16 }
  }
}
```

- [ ] **Step 12: Change `frontend/src/table/snapshot.ts`.**

Apply to `frontend/src/table/snapshot.ts`:

```diff
diff --git a/frontend/src/table/snapshot.ts b/frontend/src/table/snapshot.ts
index f87c191..a2e52e4 100644
--- a/frontend/src/table/snapshot.ts
+++ b/frontend/src/table/snapshot.ts
@@ -20,9 +20,11 @@ export interface Snap {
   dealer: Rect | null
 }
 
+/** Where an element is, relative to the table's root: its center, and its size before any transform. */
 export function relRect(el: Element, origin: { left: number; top: number }): Rect {
   const r = el.getBoundingClientRect()
-  return { x: r.left - origin.left + r.width / 2, y: r.top - origin.top + r.height / 2, w: r.width, h: r.height }
+  const box = el as HTMLElement
+  return { x: r.left - origin.left + r.width / 2, y: r.top - origin.top + r.height / 2, w: box.offsetWidth || r.width, h: box.offsetHeight || r.height }
 }
 
 export function snapshot(root: Element): Snap {
```

- [ ] **Step 13: Change `frontend/src/table/useTableMotion.ts`.**

Apply to `frontend/src/table/useTableMotion.ts`:

```diff
diff --git a/frontend/src/table/useTableMotion.ts b/frontend/src/table/useTableMotion.ts
index bc5b5be..deef880 100644
--- a/frontend/src/table/useTableMotion.ts
+++ b/frontend/src/table/useTableMotion.ts
@@ -46,7 +46,8 @@ export function useTableMotion(rootRef: RefObject<HTMLElement | null>, liveRef:
     const changes = diffSnaps(prev, next)
     if (changes.length === 0 && acts.length === 0) return
     motion.current ??= new TableMotion(root)
-    motion.current.play(plan(changes, acts, { me: view.you?.seat ?? null }), { tag })
+    const me = view.you?.seat ?? null
+    motion.current.play(plan(changes, acts, { me }), { tag, amount: format }, me)
     if (acts.length > 0 && liveRef.current) liveRef.current.textContent = acts.map(told).join('. ')
   })
   useEffect(() => () => motion.current?.cancel(), [])
```

- [ ] **Step 14: Run the tests and the gate.**

```bash
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Expected: all pass.

- [ ] **Step 15: Look at it.**

Play a hand at 1440 × 900 and at 360 × 740 against bots: a call, a raise, a pot-sized raise, a fold (yours and a bot's), a check, and let your clock run out once. Then switch the profile to reduced motion and check that the pills still appear, still.

- [ ] **Step 16: Commit, PR, reviews, merge.**

```bash
git add frontend/src/design/Countdown.tsx frontend/src/design/useSecondsLeft.ts frontend/src/games/poker/DeskTable.test.tsx frontend/src/games/poker/DeskTable.tsx frontend/src/games/poker/PokerTable.tsx frontend/src/games/poker/SeatPlaque.test.tsx frontend/src/games/poker/SeatPlaque.tsx frontend/src/index.css frontend/src/table/fx.ts frontend/src/table/plan.test.ts frontend/src/table/plan.ts frontend/src/table/runner.ts frontend/src/table/snapshot.ts frontend/src/table/useTableMotion.test.tsx frontend/src/table/useTableMotion.ts
git commit -m "feat(table): chips arc onto their stacks, raises slam their amount, folds fly to the middle, checks knock and the turn drains a ring"
git push -u origin feat/table-motion-actions
gh pr create --base main --title "feat(table): chips arc onto their stacks, raises slam their amount, folds fly to the middle, checks knock and the turn drains a ring" --body-file <body.md>
```

The PR body says in PT-BR what changed and lists the tests, with no AI trace. The code review and the security review go in as PR comments, fixes land on the branch, and once CI is green: `gh pr merge <n> --squash` (without `--delete-branch`).


---

### Task 7: Streets and hands

**Branch:** `feat/table-motion-streets` · **Owner:** frontend · **PR:** `feat(table): streets gather into the pot, the flop fans out, the river waits, new hands are collected, shuffled and dealt, and every finished hand is staged`

Spec §4.1 (end of a street, flop, turn, river, new hand, showdown, the pot to another winner), §4.3 and §9 (decisions 5, 7 and 12). The bets swirl into the pot and the pile grows chip by chip; the flop is burned, arrives in a pack, fans out and turns card by card; the turn is burned and turned; the live river waits with the camera close and a heartbeat, then turns with a flash. A new hand collects the old cards, slides the dealer's disc, shuffles and deals from the small blind round, and turns my two cards last. A bot may act mid-deal without cutting it short. Every hand in `recent_hands` that was not staged yet is staged in order. This task also carries the Review Focus tests RF-1 to RF-5 and the fix of decision 12.

**Files:**
- Modify: `frontend/src/games/poker/DeskTable.tsx`, `frontend/src/games/poker/FeltPieces.tsx`, `frontend/src/games/poker/TableCard.tsx`, `frontend/src/index.css`, `frontend/src/rewards/PokerRewardLayer.tsx`, `frontend/src/rewards/pokerDetect.ts`, `frontend/src/table/actions.ts`, `frontend/src/table/fx.ts`, `frontend/src/table/plan.ts`, `frontend/src/table/runner.ts`, `frontend/src/table/useTableMotion.ts`
- Test: `frontend/src/rewards/PokerRewardLayer.test.tsx`, `frontend/src/rewards/pokerDetect.test.ts`, `frontend/src/table/plan.test.ts`, `frontend/src/table/useTableMotion.test.tsx`

**Interfaces:**
- Consumes: Tasks 3–6; `recent_hands` (Task 2).
- Produces: `Step` gains `collect`, `dealer`, `shuffle`, `deal`, `flip`, `move`, `gather`, `pile`, `flop`, `street`; `PlanContext` gains `sb`, `seats`, `staging`; `TableMotion`'s structural rule; `detectPoker` stages each hand of `recent_hands`; `PokerRewardLayer` detects in `useLayoutEffect`.

- [ ] **Step 1: Write the failing tests.**

Apply to `frontend/src/rewards/PokerRewardLayer.test.tsx`:

```diff
diff --git a/frontend/src/rewards/PokerRewardLayer.test.tsx b/frontend/src/rewards/PokerRewardLayer.test.tsx
index 23dffbe..3b62783 100644
--- a/frontend/src/rewards/PokerRewardLayer.test.tsx
+++ b/frontend/src/rewards/PokerRewardLayer.test.tsx
@@ -122,6 +122,16 @@ describe('PokerRewardLayer, staged on the seats', () => {
     expect(useRewardStore.getState().held).toBeNull()
   })
 
+  it('flies a pot another seat won to its plate, with its amount', () => {
+    const lost = won({ pots: [{ amount: 1200, winners: [1], eligible: [0, 1] }], deltas: [-600, 600, 0] })
+    const { rerender } = render(<Table view={before} />)
+    rerender(<Table view={after(lost, 380)} />)
+    act(() => vi.advanceTimersByTime(6000)) // the run-out, the results, then the chips land on A Rocha
+    const tags = [...document.querySelectorAll('.reward-fx-layer .tm-tag')].map((el) => el.textContent)
+    expect(tags).toContain('Ganhou 1.200')
+    expect(document.querySelector('.reward-fx-layer .tm-slam')).toHaveTextContent('+1.200')
+  })
+
   it('shows everything at once under reduced motion', () => {
     setUserReducedMotion(true)
     const { rerender } = render(<Table view={before} />)
```

Apply to `frontend/src/rewards/pokerDetect.test.ts`:

```diff
diff --git a/frontend/src/rewards/pokerDetect.test.ts b/frontend/src/rewards/pokerDetect.test.ts
index d56148e..9e5bfb5 100644
--- a/frontend/src/rewards/pokerDetect.test.ts
+++ b/frontend/src/rewards/pokerDetect.test.ts
@@ -54,6 +54,15 @@ describe('detectPoker', () => {
     ])
   })
 
+  it('stages every hand that finished since the last view, oldest first, each from my stack before it', () => {
+    const prev = pokerView({ hand: 12, board: ['KS', '7D', 'QH'], last_hand: hand({ hand: 11 }) })
+    const h12 = hand({ hand: 12, deltas: [200, -200, 0] })
+    const h13 = hand({ hand: 13, board: ['2C', '3D', '4H', '5S', '6C'], shown: [], deltas: [-20, 20, 0], pots: [{ amount: 40, winners: [1], eligible: [0, 1] }] })
+    const next = pokerView({ hand: 14, board: [], last_hand: h13, recent_hands: [hand({ hand: 11 }), h12, h13], seats: [pokerSeat(0, { chips: 1160, bet: 20 })] })
+    const staged = detectPoker(prev, next, 0).filter((e) => e.kind === 'hand')
+    expect(staged.map((e) => e.kind === 'hand' && [e.last.hand, e.before, e.dealt, e.runOut])).toEqual([[12, 1000, 3, true], [13, 1200, 0, true]])
+  })
+
   it('marks a hand that ended on the river as no run-out', () => {
     const prev = pokerView({ hand: 12, board: ['KS', '7D', 'QH', '2C', '9S'] })
     const next = pokerView({ hand: 13, board: [], last_hand: hand(), seats: [pokerSeat(0, { chips: 1180, bet: 20 })] })
```

Apply to `frontend/src/table/plan.test.ts`:

```diff
diff --git a/frontend/src/table/plan.test.ts b/frontend/src/table/plan.test.ts
index bc7703e..f889a76 100644
--- a/frontend/src/table/plan.test.ts
+++ b/frontend/src/table/plan.test.ts
@@ -54,3 +54,60 @@ describe('plan, actions', () => {
     expect(steps).toEqual([{ at: 0, fx: 'throw', key: '12:me-0', card: { ...card, face: 'AS' }, seat: 0, order: 0, mine: true }])
   })
 })
+
+describe('plan, streets and hands', () => {
+  const ctx = { me: 0, sb: 1, seats: 3, staging: false }
+  const bet = (amount: number) => ({ amount, chips: 4, node: {} as Element, rect: { x: 0, y: 0, w: 0, h: 0 } })
+
+  it('gathers the bets once the last chips land, grows the pile, then deals the flop', () => {
+    const steps = plan([
+      { kind: 'gathered', key: '1', bet: bet(80) },
+      { kind: 'gathered', key: '2', bet: bet(80) },
+      { kind: 'pile', from: 0, to: 13 },
+      { kind: 'dealt', key: '12:board-0' }, { kind: 'dealt', key: '12:board-1' }, { kind: 'dealt', key: '12:board-2' },
+    ], [], ctx)
+    expect(steps.map((s) => [s.at, s.fx])).toEqual([[150, 'gather'], [220, 'gather'], [840, 'pile'], [1040, 'flop']])
+    expect(steps.at(-1)).toMatchObject({ keys: ['12:board-0', '12:board-1', '12:board-2'] })
+  })
+
+  it('feeds the closing call into its stack before the street is gathered', () => {
+    const steps = plan([{ kind: 'gathered', key: '2', bet: bet(40) }], [act({ seat: 2, kind: 'call', amount: 80, added: 40 })], ctx)
+    expect(steps.filter((s) => s.fx !== 'tag').map((s) => [s.at, s.fx])).toEqual([[0, 'feed'], [650, 'gather']])
+  })
+
+  it('makes the river wait, live only', () => {
+    expect(plan([{ kind: 'dealt', key: '12:board-4' }], [], ctx)).toEqual([{ at: 0, fx: 'street', key: '12:board-4', suspense: true }])
+    expect(plan([{ kind: 'dealt', key: '12:board-3' }], [], ctx)).toEqual([{ at: 0, fx: 'street', key: '12:board-3', suspense: false }])
+    expect(plan([{ kind: 'dealt', key: '12:board-4' }], [], { ...ctx, staging: true })).toEqual([{ at: 0, fx: 'street', key: '12:board-4', suspense: false }])
+  })
+
+  it('turns staged cards over, lifting the seats’ and not the board’s', () => {
+    expect(plan([{ kind: 'turned', key: '12:seat-1-0', up: true }, { kind: 'turned', key: '12:board-3', up: true }], [], ctx)).toEqual([
+      { at: 0, fx: 'flip', key: '12:seat-1-0', up: true, lift: true },
+      { at: 0, fx: 'flip', key: '12:board-3', up: true, lift: false },
+    ])
+  })
+
+  it('opens a new hand: collect, the disc, the shuffle, the blinds, then the deal from the small blind round, mine turning last', () => {
+    const steps = plan([
+      { kind: 'hand' },
+      { kind: 'gone', key: '12:board-0', card },
+      { kind: 'dealer', from: { x: 1, y: 2, w: 32, h: 32 } },
+      { kind: 'chips', key: '1', from: 0, to: 2, amount: 10, added: 10 },
+      { kind: 'chips', key: '2', from: 0, to: 4, amount: 20, added: 20 },
+      ...['13:me-0', '13:me-1', '13:seat-1-0', '13:seat-1-1', '13:seat-2-0', '13:seat-2-1'].map((key) => ({ kind: 'dealt' as const, key })),
+    ], [], ctx)
+    expect(steps.map((s) => [s.at, s.fx, 'key' in s ? s.key : ''])).toEqual([
+      [0, 'collect', ''], [0, 'dealer', ''], [350, 'shuffle', ''],
+      [1050, 'chips', '1'], [1100, 'deal', '13:seat-1-0'], [1192, 'deal', '13:seat-2-0'], [1200, 'chips', '2'],
+      [1284, 'deal', '13:me-0'], [1376, 'deal', '13:seat-1-1'], [1468, 'deal', '13:seat-2-1'], [1560, 'deal', '13:me-1'],
+      [2072, 'flip', '13:me-0'], [2222, 'flip', '13:me-1'],
+    ])
+    expect(steps.find((s) => s.fx === 'deal' && s.key === '13:me-0')).toMatchObject({ down: true })
+  })
+
+  it('slides my live cards from the bar to the felt instead of dealing them again', () => {
+    const steps = plan([{ kind: 'hand' }, { kind: 'moved', key: '13:me-0', from: { x: 5, y: 5, w: 40, h: 56 } }], [], ctx)
+    expect(steps).toEqual([{ at: 350, fx: 'shuffle' }, { at: 1100, fx: 'move', key: '13:me-0', from: { x: 5, y: 5, w: 40, h: 56 } }])
+  })
+})
```

Apply to `frontend/src/table/useTableMotion.test.tsx`:

```diff
diff --git a/frontend/src/table/useTableMotion.test.tsx b/frontend/src/table/useTableMotion.test.tsx
index cf05909..56b880f 100644
--- a/frontend/src/table/useTableMotion.test.tsx
+++ b/frontend/src/table/useTableMotion.test.tsx
@@ -12,6 +12,7 @@ type Line = PokerView['history'][number]
 const line = (seat: number, kind: string, amount: number, timed_out = false): Line => ({ seat, kind, amount, street: 'flop', timed_out })
 const layer = () => document.querySelector('.reward-fx-layer')!
 const desktop = () => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === DESKTOP, addEventListener: () => {}, removeEventListener: () => {} })))
+const drawn = () => document.querySelectorAll('.reward-fx-layer .tm')
 const tags = () => [...document.querySelectorAll('.reward-fx-layer .tm-tag')].map((el) => el.textContent)
 
 function Live({ view }: { view: PokerView }) {
@@ -38,6 +39,15 @@ describe('the table’s motion layer', () => {
     expect(tags()).toEqual([])
   })
 
+  it('keeps one pill per seat: a new action replaces the last', () => {
+    const { rerender } = render(<Live view={pokerView({ history: [] })} />)
+    rerender(<Live view={pokerView({ history: [line(1, 'check', 0)] })} />)
+    act(() => vi.advanceTimersByTime(300))
+    rerender(<Live view={pokerView({ history: [line(1, 'check', 0), line(1, 'raise', 80)] })} />)
+    act(() => vi.advanceTimersByTime(10))
+    expect(tags()).toEqual(['Apostou 80'])
+  })
+
   it('tells the actions even under reduced motion, without moving them', () => {
     setUserReducedMotion(true)
     const { rerender } = render(<Live view={pokerView({ history: [] })} />)
@@ -91,4 +101,125 @@ describe('the table’s motion layer', () => {
     expect([...document.querySelectorAll<HTMLElement>('[data-bet-key="1"] [data-chip]')].every((c) => c.style.opacity === '')).toBe(true)
     expect(layer().querySelectorAll('.tm-coin, .tm-ghost')).toHaveLength(0)
   })
+
+  it('gathers the street into the pile, then deals the flop from the deck', () => {
+    desktop()
+    const seats = (bet: number) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet }), pokerSeat(2, { bet })]
+    const preflop = pokerView({ street: 'preflop', board: [], pot: 160, seats: seats(80), history: [line(1, 'raise', 80), line(2, 'call', 80)], to_act: 0 })
+    const { rerender } = render(<Live view={preflop} />)
+    rerender(<Live view={pokerView({ street: 'flop', board: ['KS', '7D', 'QH'], pot: 160, seats: seats(0), history: [line(1, 'raise', 80), line(2, 'call', 80)] })} />)
+    const flop = ['12:board-0', '12:board-1', '12:board-2'].map((key) => document.querySelector<HTMLElement>(`[data-card-key="${key}"]`)!)
+    const pile = [...document.querySelectorAll<HTMLElement>('[data-reward="pile"] [data-chip]')]
+    expect(flop.every((c) => c.style.opacity === '0')).toBe(true) // the board waits for the gather
+    expect(pile.every((c) => c.style.opacity === '0')).toBe(true)
+    act(() => vi.advanceTimersByTime(300))
+    expect(layer().querySelectorAll('.tm-ghost [data-bet-key]')).toHaveLength(2) // both bets swirl to the pot
+    act(() => vi.advanceTimersByTime(700))
+    expect(pile.every((c) => c.style.opacity !== '0')).toBe(true)
+    act(() => vi.advanceTimersByTime(800))
+    expect(flop.every((c) => c.style.opacity === '')).toBe(true)
+  })
+
+  it('collects the old hand, deals the new one from the small blind round and turns my cards last', () => {
+    desktop()
+    const { rerender } = render(<Live view={pokerView({ hand: 12 })} />)
+    const old = document.querySelector('[data-card-key="12:board-0"]')!
+    rerender(<Live view={pokerView({ hand: 13, board: [], street: 'preflop', small_blind: 1, big_blind: 2,
+      seats: [pokerSeat(0), pokerSeat(1, { bet: 20 }), pokerSeat(2, { bet: 40 })], you: { ...pokerView().you!, hole: ['2C', '3D'] } })} />)
+    act(() => vi.advanceTimersByTime(10))
+    expect(old.closest('.tm-ghost')).not.toBeNull() // the old board flies back to the deck
+    const mine = document.querySelector<HTMLElement>('[data-card-key="13:me-0"]')!
+    expect(mine.style.opacity).toBe('0')
+    act(() => vi.advanceTimersByTime(1500))
+    expect(mine.style.opacity).toBe('')
+    expect(mine).toHaveClass('tc-down') // dealt face down...
+    act(() => vi.advanceTimersByTime(1500))
+    expect(mine.querySelector('.tc-in')).not.toBeNull() // ...and turned (the flip runs on GSAP's clock)
+  })
+
+  it('lets a bot act while the cards are dealt, without cutting the deal short', () => {
+    desktop()
+    const { rerender } = render(<Live view={pokerView({ hand: 12 })} />)
+    const dealt = (history: PokerView['history']) => pokerView({ hand: 13, board: [], street: 'preflop', small_blind: 1, big_blind: 2, to_act: 0, history,
+      seats: [pokerSeat(0), pokerSeat(1, { bet: 20 }), pokerSeat(2, { bet: 40 })], you: { ...pokerView().you!, hole: ['2C', '3D'] } })
+    rerender(<Live view={dealt([])} />)
+    act(() => vi.advanceTimersByTime(700)) // a bot acts 0.7 s later, mid-deal
+    rerender(<Live view={dealt([{ seat: 1, kind: 'call', amount: 40, street: 'preflop', timed_out: false }])} />)
+    expect(document.querySelector<HTMLElement>('[data-card-key="13:me-1"]')!.style.opacity).toBe('0') // still waiting its turn
+    act(() => vi.advanceTimersByTime(1200))
+    expect(document.querySelector<HTMLElement>('[data-card-key="13:me-1"]')!.style.opacity).toBe('')
+  })
+
+  it('leaves the view that ends a hand to the reward layer’s staging', () => {
+    const { rerender } = render(<Live view={pokerView({ hand: 12 })} />)
+    rerender(<Live view={pokerView({ hand: 13, board: [], last_hand: { hand: 12, board: ['KS', '7D', 'QH'], wild_index: null, inverted: false, shown: [], pots: [], deltas: [0, 0, 0], eliminated: [] } })} />)
+    act(() => vi.advanceTimersByTime(10))
+    expect(document.querySelectorAll('.reward-fx-layer .tm-ghost')).toHaveLength(0)
+    expect(document.querySelector<HTMLElement>('[data-card-key="13:me-0"]')!.style.opacity).toBe('')
+  })
+
+  it('plays nothing on its first render: a table joined or rejoined mid-hand shows as it is', () => {
+    desktop()
+    render(<Live view={pokerView({ seats: [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet: 80 }), pokerSeat(2)], history: [line(1, 'raise', 80)] })} />)
+    act(() => vi.advanceTimersByTime(10))
+    expect(tags()).toEqual([])
+    expect([...document.querySelectorAll<HTMLElement>('[data-chip], [data-card-key]')].every((el) => el.style.opacity === '')).toBe(true)
+  })
+
+  it('starts over when the window crosses the desktop breakpoint: nothing flies for the change, the next action moves the new table', () => {
+    const seats = (bet: number) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet }), pokerSeat(2)]
+    const { rerender } = render(<Live view={pokerView({ seats: seats(0), history: [] })} />) // the phone's table
+    rerender(<Live view={pokerView({ seats: seats(0), history: [line(2, 'check', 0)] })} />) // its motion is under way
+    act(() => vi.advanceTimersByTime(10))
+    desktop()
+    rerender(<Live view={pokerView({ seats: seats(0), history: [line(2, 'check', 0)] })} />)
+    act(() => vi.advanceTimersByTime(10))
+    expect(document.querySelector('[data-layout="wide"]')).not.toBeNull()
+    expect(layer().querySelectorAll('.tm:not(.tm-tag)')).toHaveLength(0) // the phone's pill may still fade out
+    expect(document.querySelector<HTMLElement>('[data-card-key="12:me-0"]')!.style.transform).toBe('')
+    rerender(<Live view={pokerView({ seats: seats(80), history: [line(2, 'check', 0), line(1, 'raise', 80)] })} />)
+    const chips = [...document.querySelectorAll<HTMLElement>('[data-bet-key="1"] [data-chip]')]
+    expect(chips.length).toBeGreaterThan(0)
+    expect(chips.every((c) => c.style.opacity === '0')).toBe(true) // waiting for their chips, on the table now shown
+  })
+
+  it('moves a spectator’s table too, from the seat that acted', () => {
+    desktop()
+    const seats = (bet: number) => [pokerSeat(0, { bet }), pokerSeat(1), pokerSeat(2)]
+    const { rerender } = render(<Live view={pokerView({ you: null, seats: seats(0), history: [] })} />)
+    rerender(<Live view={pokerView({ you: null, seats: seats(80), history: [line(0, 'raise', 80)] })} />)
+    act(() => vi.advanceTimersByTime(30))
+    expect(tags()).toEqual(['Apostou 80'])
+    expect(layer().querySelectorAll('.tm-coin').length).toBeGreaterThan(0)
+    act(() => vi.advanceTimersByTime(3000))
+    expect([...document.querySelectorAll<HTMLElement>('[data-bet-key="0"] [data-chip]')].every((c) => c.style.opacity === '')).toBe(true)
+  })
+
+  it('leaves nothing behind when the table goes away mid-deal', () => {
+    desktop()
+    const { rerender, unmount } = render(<Live view={pokerView({ hand: 12 })} />)
+    rerender(<Live view={pokerView({ hand: 13, board: [], street: 'preflop', small_blind: 1, big_blind: 2,
+      seats: [pokerSeat(0), pokerSeat(1, { bet: 20 }), pokerSeat(2, { bet: 40 })], you: { ...pokerView().you!, hole: ['2C', '3D'] } })} />)
+    act(() => vi.advanceTimersByTime(500))
+    expect(drawn().length).toBeGreaterThan(0)
+    unmount()
+    expect(drawn()).toHaveLength(0)
+    expect(() => act(() => vi.advanceTimersByTime(5000))).not.toThrow()
+    expect(drawn()).toHaveLength(0)
+  })
+
+  it('catches up when it falls more than a second behind: the street that is still playing shows at once', () => {
+    desktop()
+    const seats = (bet: number) => [pokerSeat(0, { chips: 1020 }), pokerSeat(1, { bet }), pokerSeat(2, { bet })]
+    const { rerender } = render(<Live view={pokerView({ street: 'preflop', board: [], pot: 160, seats: seats(80), history: [], to_act: 0 })} />)
+    rerender(<Live view={pokerView({ street: 'flop', board: ['KS', '7D', 'QH'], pot: 160, seats: seats(0), history: [] })} />)
+    act(() => vi.advanceTimersByTime(100)) // the gather and the flop still have ~2.5 s to go
+    const flop = ['12:board-0', '12:board-1', '12:board-2'].map((key) => document.querySelector<HTMLElement>(`[data-card-key="${key}"]`)!)
+    expect(flop.every((c) => c.style.opacity === '0')).toBe(true)
+    rerender(<Live view={pokerView({ street: 'turn', board: ['KS', '7D', 'QH', '2C'], pot: 160, seats: seats(0), history: [] })} />)
+    expect(flop.every((c) => c.style.opacity === '')).toBe(true) // the flop is dropped, its cards shown
+    expect(document.querySelector<HTMLElement>('[data-card-key="12:board-3"]')!.style.opacity).toBe('0') // the turn plays
+    act(() => vi.advanceTimersByTime(4000))
+    expect(document.querySelector<HTMLElement>('[data-card-key="12:board-3"]')!.style.opacity).toBe('')
+  })
 })
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd frontend && npx vitest run src/table src/rewards
```

Expected: 15 failed, 44 passed. In `plan.test.ts`: the new hand, the closing call fed before the gather, the gather and the flop, the river that waits, the live cards that slide, the staged cards that turn. In `useTableMotion.test.tsx`: the gather and the flop, the deal, the bot mid-deal, the view that ends a hand, one pill per seat, RF-1 (`starts over when the window crosses…`) and RF-2 (`catches up…`). In `pokerDetect.test.ts` and `PokerRewardLayer.test.tsx`: every hand staged in order, and the pot flown to another winner. RF-3, RF-4 and RF-5 pass already: they pin what Tasks 5 and 6 built.

- [ ] **Step 3: Change `frontend/src/games/poker/DeskTable.tsx`.**

Apply to `frontend/src/games/poker/DeskTable.tsx`:

```diff
diff --git a/frontend/src/games/poker/DeskTable.tsx b/frontend/src/games/poker/DeskTable.tsx
index 773e68f..2d46f1e 100644
--- a/frontend/src/games/poker/DeskTable.tsx
+++ b/frontend/src/games/poker/DeskTable.tsx
@@ -33,9 +33,11 @@ export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d, r
   if (!staging && button !== view.button) setButton(view.button)
   const big = view.blinds.big
   const pot = reveal ? reveal.last.pots.reduce((sum, p) => sum + p.amount, 0) : view.pot
+  // The pile holds what is in the middle: a staged hand's whole pot, or the live pot without the street's bets.
+  const middle = reveal ? pot : view.pot - view.seats.reduce((sum, s) => sum + s.bet, 0)
   const pots = reveal ? reveal.last.pots : view.pots
-  // My cards on the felt: the live hand, or mine in the hand being staged (the live one waits in the bar).
-  const felt: (string | null)[] = staging ? (myStaged ? (reveal!.flipped ? myStaged.cards : [null, null]) : []) : hole
+  // My cards on the felt: the live hand, or mine in the hand being staged, face up (they are mine); the live one waits in the bar.
+  const felt: (string | null)[] = staging ? (myStaged?.cards ?? []) : hole
   const feltRank = staging
     ? (myStaged && reveal!.flipped && complete ? t(`poker.hands.${myStaged.rank}`) : null)
     : (handRank && me && !me.folded ? t(`poker.hands.${handRank}`) : null)
@@ -73,13 +75,13 @@ export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d, r
             <Deck style={{ left: -66, top: 'calc(50% + 6px)' }} />
             <Board cards={board} wildIndex={wild} pending={reveal?.pending ?? null} hand={hand} felt />
           </div>
-          {reveal?.results && !(you && (reveal.last.deltas[you.seat] ?? 0) > 0) ? (
-            <ul aria-hidden className="absolute z-[7] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-gold/45 bg-room/85 px-4 py-1.5 text-center text-base font-bold leading-snug"
-              style={at(DESK.pot)}>
+          {/* The pile stays through the results: its chips fly to the winners from it (PokerRewardLayer). */}
+          <PotPile total={pot} middle={middle} pots={pots} big={big} style={at(DESK.pot)} />
+          {reveal?.results && !(you && (reveal.last.deltas[you.seat] ?? 0) > 0) && (
+            <ul aria-hidden className="absolute z-[7] -translate-x-1/2 rounded-xl border border-gold/45 bg-room/85 px-4 py-1.5 text-center text-base font-bold leading-snug"
+              style={at({ x: DESK.pot.x, y: DESK.pot.y + 26 })}>
               {potLines(t, reveal.last, names, format).map((line, i) => <li key={i}>{line}</li>)}
             </ul>
-          ) : reveal?.results ? null : (
-            <PotPile total={pot} pots={pots} big={big} style={at(DESK.pot)} />
           )}
           {order.map((seat, i) => {
             const staged = d.staged(seat)
```

- [ ] **Step 4: Change `frontend/src/games/poker/FeltPieces.tsx`.**

Apply to `frontend/src/games/poker/FeltPieces.tsx`:

```diff
diff --git a/frontend/src/games/poker/FeltPieces.tsx b/frontend/src/games/poker/FeltPieces.tsx
index 9fb2b42..bc39b0e 100644
--- a/frontend/src/games/poker/FeltPieces.tsx
+++ b/frontend/src/games/poker/FeltPieces.tsx
@@ -36,12 +36,15 @@ export function BetStack({ seat, amount, big, style }: { seat: number; amount: n
   )
 }
 
-/** The pot as a pile of chips under the board, "Pote X" beside it and the side pots under that. */
-export function PotPile({ total, pots, big, style }: { total: number; pots: { amount: number }[]; big: number; style: CSSProperties }) {
+/**
+ * The pot under the board: "Pote X" (every chip in, the street's bets too), the side pots under it,
+ * and a pile of the chips already in the middle; a street's bets join it when they are gathered.
+ */
+export function PotPile({ total, middle, pots, big, style }: { total: number; middle: number; pots: { amount: number }[]; big: number; style: CSSProperties }) {
   const { t, i18n } = useTranslation()
   const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
   if (total === 0) return null
-  const n = potChips(total, big)
+  const n = potChips(middle, big)
   return (
     <div data-reward="pot" data-amount={total} className="absolute z-[7] size-0" style={style}>
       <span aria-hidden data-reward="pile" className="absolute bottom-0 left-0 size-0">
```

- [ ] **Step 5: Change `frontend/src/games/poker/TableCard.tsx`.**

Apply to `frontend/src/games/poker/TableCard.tsx`:

```diff
diff --git a/frontend/src/games/poker/TableCard.tsx b/frontend/src/games/poker/TableCard.tsx
index fad3f6c..dbb0f7d 100644
--- a/frontend/src/games/poker/TableCard.tsx
+++ b/frontend/src/games/poker/TableCard.tsx
@@ -24,8 +24,9 @@ export function TableCard({ motionKey, card, size, wild = false, className, styl
       className={cx('tc relative block', down && 'tc-down', className)}>
       <span className="tc-in block">
         {card !== null && (
-          <span className="tc-front block">
+          <span className="tc-front relative block">
             <PlayingCard card={card} size={size} wild={wild} entrance={false} />
+            <span aria-hidden className="tc-shine"><i /></span>
           </span>
         )}
         <span className={cx('tc-back block', card !== null && 'absolute inset-0')} aria-hidden={down ? undefined : true}>
```

- [ ] **Step 6: Change `frontend/src/index.css`.**

Apply to `frontend/src/index.css`:

```diff
diff --git a/frontend/src/index.css b/frontend/src/index.css
index 871ed71..af15655 100644
--- a/frontend/src/index.css
+++ b/frontend/src/index.css
@@ -543,3 +543,26 @@
 :root[data-reduced-motion] .turn-ring rect, :root[data-reduced-motion] .seat-late {
   animation: none !important;
 }
+/* A gold light across a card's face as it turns up (table/runner.ts). */
+.tc-shine {
+  position: absolute;
+  inset: 0;
+  overflow: hidden;
+  border-radius: 6px;
+  pointer-events: none;
+}
+.tc-shine > i {
+  position: absolute;
+  top: 0;
+  bottom: 0;
+  left: -100%;
+  width: 100%;
+  background: linear-gradient(105deg, transparent 20%, rgb(243 221 146 / 0.75) 50%, transparent 80%);
+}
+/* A burned card, beside the deck until the hand ends. */
+.tm-burn {
+  width: 48px;
+  height: 68px;
+  border-radius: 5px;
+  border: 1px solid var(--color-gold);
+}
```

- [ ] **Step 7: Change `frontend/src/rewards/PokerRewardLayer.tsx`.**

Apply to `frontend/src/rewards/PokerRewardLayer.tsx`:

```diff
diff --git a/frontend/src/rewards/PokerRewardLayer.tsx b/frontend/src/rewards/PokerRewardLayer.tsx
index d3a0bc7..671561c 100644
--- a/frontend/src/rewards/PokerRewardLayer.tsx
+++ b/frontend/src/rewards/PokerRewardLayer.tsx
@@ -1,6 +1,6 @@
-import { useEffect, useRef, useState } from 'react'
+import { useEffect, useLayoutEffect, useRef, useState } from 'react'
 import { useTranslation } from 'react-i18next'
-import { boom, chord, clink, play, thump } from '../audio/sfx'
+import { boom, chord, play, sample, thump } from '../audio/sfx'
 import { SUITS, suitOf } from '../design/cards'
 import { burstChaos } from '../design/effects'
 import { prefersReducedMotion } from '../design/motion'
@@ -14,6 +14,7 @@ import {
 import { detectPoker, type Banner, type PokerRewardEvent } from './pokerDetect'
 import { signed } from './reveal'
 import { useRewardStore } from './store'
+import { callout, coins, feltFlash, type Point, quake, ripple, slam, sparks as goldSparks } from '../table/fx'
 
 type HandEvent = Extract<PokerRewardEvent, { kind: 'hand' }>
 
@@ -83,14 +84,14 @@ export function PokerRewardLayer({ view, seat, names }: { view: PokerView; seat:
     if (event.runOut && showdown) {
       // An all-in: the hands turn up at once, then each missing card lands face down, rocks and turns,
       // to a heartbeat that quickens for the river (DESIGN.md §10, "All-in").
-      tl.at(300, () => { play('card'); store().stepReveal({ flipped: true }) })
+      tl.at(300, () => store().stepReveal({ flipped: true }))
       const oval = () => root.current?.closest('[data-reward="stage"]')?.querySelector('[data-reward="oval"]') ?? null
       let at = 900
       const riverAt = at + (total - event.dealt - 1) * (320 + 640 + 200)
       for (let index = event.dealt; index < total; index++) {
         const wait = index === total - 1 ? 1440 : 640
-        tl.at(at, () => { play('card'); store().stepReveal({ pending: index }) })
-        tl.at(at + 320 + wait, () => { play('card'); thump(); store().stepReveal({ board: index + 1, pending: null }) })
+        tl.at(at, () => store().stepReveal({ pending: index }))
+        tl.at(at + 320 + wait, () => { thump(); store().stepReveal({ board: index + 1, pending: null }) })
         at += 320 + wait + 200
       }
       tl.at(900, () => vignette(tl, at - 900 + 500))
@@ -98,12 +99,15 @@ export function PokerRewardLayer({ view, seat, names }: { view: PokerView; seat:
       resultsAt = at + 300
     } else {
       const runOut = Math.max(0, total - event.dealt)
-      for (let i = 1; i <= runOut; i++) tl.at(CARD_MS * i, () => { play('card'); store().stepReveal({ board: event.dealt + i }) })
+      for (let i = 1; i <= runOut; i++) tl.at(CARD_MS * i, () => store().stepReveal({ board: event.dealt + i }))
       const flipAt = CARD_MS * runOut + 300
       resultsAt = flipAt + (showdown ? 600 : 0)
-      tl.at(flipAt, () => { if (showdown) play('card'); store().stepReveal({ flipped: true }) })
+      tl.at(flipAt, () => store().stepReveal({ flipped: true }))
     }
     tl.at(resultsAt, () => { store().stepReveal({ results: true }); setStatus(lines.join('. ')) })
+    // The pots that went to others fly to their plates (mine plays the ladder below); the staging waits for them.
+    const others = new Set(last.pots.flatMap((p) => p.winners).filter((w) => w !== seat)).size
+    tl.at(resultsAt + 150, () => payOthers(tl, last))
 
     const balance = document.querySelector<HTMLElement>('[data-reward="balance-value"]')
     const stack = target()
@@ -171,7 +175,12 @@ export function PokerRewardLayer({ view, seat, names }: { view: PokerView; seat:
       // The tail every win plays: the pot bursts into chips that fly to my balance, the amount jumps, the count rises.
       const tail = t0
       tl.at(tail, () => { const c = center(); ring(tl, c, 1.5); sparks(tl, c, 12, 56) })
-      tl.at(tail, () => flyChips(tl, stage()?.querySelector('[data-reward="board"]') ?? null, stack, CHIPS[rung], 90))
+      // The chips leave the pot's pile on the desktop table (it fades as they go), the board on a phone.
+      tl.at(tail, () => {
+        const pile = stage()?.querySelector<HTMLElement>('[data-reward="pile"]') ?? null
+        if (pile) pile.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 500, delay: 200, fill: 'forwards' })
+        flyChips(tl, pile ?? stage()?.querySelector('[data-reward="board"]') ?? null, stack, CHIPS[rung], 90)
+      })
       tl.at(tail + 260, () => valuePop(tl, hosts().value, signed(delta, format), rung, UNTIL_END))
       countUp(tl, balance, {
         from: before, to: before + delta, ms: COUNT_MS[rung], intensity: INTENSITY[rung], delay: tail + 700, format,
@@ -188,9 +197,50 @@ export function PokerRewardLayer({ view, seat, names }: { view: PokerView; seat:
     } else {
       tl.at(0, release)
     }
+    if (others > 0 && !reduced) end = Math.max(end, resultsAt + 150 + (others - 1) * 250 + 890 + 1400)
     tl.at(end, finish)
   }
 
+  /**
+   * The pots another seat won fly from the pile to its plate (spec §4.1): the plate lights up, two
+   * rings and sparks, "+X" slams over it and "Ganhou X" stays a moment. Nothing under reduced motion.
+   */
+  const payOthers = (tl: Timeline, last: LastHand) => {
+    if (prefersReducedMotion()) return
+    const table = root.current?.closest('[data-reward="table"]')
+    if (!table) return
+    const won = new Map<number, number>()
+    for (const pot of last.pots) for (const w of pot.winners) won.set(w, (won.get(w) ?? 0) + Math.floor(pot.amount / pot.winners.length))
+    won.delete(seat ?? -1)
+    if (won.size === 0) return
+    const potEl = table.querySelector('[data-reward="pot"]') ?? table.querySelector('[data-reward="board"]')
+    const r = potEl?.getBoundingClientRect()
+    const from: Point = r ? (r.width === 0 ? { x: r.left, y: r.top - 10 } : { x: r.left + r.width / 2, y: r.top + r.height / 2 }) : { x: 0, y: 0 }
+    const pile = table.querySelector<HTMLElement>('[data-reward="pile"]')
+    pile?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: 300, fill: 'forwards' })
+    const stage = root.current?.closest('[data-reward="stage"]')
+    sample('handle')
+    let i = 0
+    for (const [w, amount] of won) {
+      const plate = table.querySelector(`[data-seat="${w}"]`)
+      if (!plate) continue
+      const pr = plate.getBoundingClientRect()
+      const to = { x: pr.left + pr.width / 2, y: pr.top + pr.height / 2 }
+      const landed = coins(tl, from, to, 10, { arc: 90, ms: 620, stagger: 30, delay: i * 250, land: (k) => { if (k % 3 === 0) sample('lay', 0.55) } })
+      tl.at(landed, () => {
+        goldSparks(tl, { x: to.x, y: to.y - 10 }, 44, 1.6)
+        ripple(tl, to, 3.6, true)
+        ripple(tl, to, 6, true)
+        feltFlash(tl, to, 1.4)
+        slam(tl, { x: to.x, y: to.y - 92 }, `+${format(amount)}`, 50, 900)
+        callout(tl, { x: to.x, y: to.y + 84 }, t('poker.said.won', { amount: format(amount) }), 'gold', 2600)
+        chord()
+        if (stage) quake(stage, 4, 300)
+      })
+      i += 1
+    }
+  }
+
   /** Going all in (DESIGN.md §10): my stack slides to the felt under a big stamp; another's plate gets a small one. */
   const allIn = (who: number) => {
     if (prefersReducedMotion()) return
@@ -229,8 +279,7 @@ export function PokerRewardLayer({ view, seat, names }: { view: PokerView; seat:
   /** Chips, folds and all-ins answer the table as it is now; they never wait behind a staging. */
   const instant = (event: PokerRewardEvent): boolean => {
     switch (event.kind) {
-      case 'chips': clink(); break
-      case 'fold': play('fold'); break
+      case 'chips': case 'fold': break // the table's motion layer moves them, with their sounds
       case 'all_in': chord(); allIn(event.seat); break
       default: return false
     }
@@ -278,7 +327,9 @@ export function PokerRewardLayer({ view, seat, names }: { view: PokerView; seat:
     start(event, timeline, finish)
   }
 
-  useEffect(() => {
+  // Before the paint: a finished hand is staged in the same frame the view that ends it arrives, so
+  // the next hand never flashes on the table first (and the table's motion goes straight into the staging).
+  useLayoutEffect(() => {
     const events = detectPoker(prev.current, view, seat)
     prev.current = view
     if (events.length === 0) return
```

- [ ] **Step 8: Change `frontend/src/rewards/pokerDetect.ts`.**

Apply to `frontend/src/rewards/pokerDetect.ts`:

```diff
diff --git a/frontend/src/rewards/pokerDetect.ts b/frontend/src/rewards/pokerDetect.ts
index 104be36..5ad940a 100644
--- a/frontend/src/rewards/pokerDetect.ts
+++ b/frontend/src/rewards/pokerDetect.ts
@@ -49,14 +49,23 @@ export function rungForHand(last: LastHand, seat: number | null, before: number)
 export function detectPoker(prev: PokerView | null, next: PokerView, seat: number | null): PokerRewardEvent[] {
   if (!prev) return []
   const out: PokerRewardEvent[] = []
-  const last = next.last_hand
-  if (last && last.hand !== prev.last_hand?.hand) {
+  // Every hand finished since the last view, oldest first: two can end in one update (a hand that
+  // needs no decision), and each is staged, so every player at the table sees the same hands.
+  const seen = prev.last_hand?.hand ?? 0
+  const finished = (next.recent_hands.length > 0 ? next.recent_hands : next.last_hand ? [next.last_hand] : []).filter((h) => h.hand > seen)
+  const newest = finished.at(-1)
+  if (newest) {
     const now = seat === null ? null : next.seats[seat]
     // The next hand is already dealt: its blind sits in `bet`, so chips + bet is my stack after the hand.
-    const after = now ? now.chips + (next.hand === last.hand ? 0 : now.bet) : 0
-    const before = after - (seat === null ? 0 : last.deltas[seat] ?? 0)
-    const dealt = prev.hand === last.hand ? prev.board.length : 0
-    out.push({ kind: 'hand', last, dealt, before, runOut: dealt < last.board.length, ...rungForHand(last, seat, before) })
+    let after = now ? now.chips + (next.hand === newest.hand ? 0 : now.bet) : 0
+    const hands: PokerRewardEvent[] = []
+    for (const last of [...finished].reverse()) {
+      const before = after - (seat === null ? 0 : last.deltas[seat] ?? 0)
+      const dealt = prev.hand === last.hand ? prev.board.length : 0
+      hands.unshift({ kind: 'hand', last, dealt, before, runOut: dealt < last.board.length, ...rungForHand(last, seat, before) })
+      after = before
+    }
+    out.push(...hands)
   }
   if (next.hand === prev.hand) {
     const was = new Map(prev.seats.map((s) => [s.seat, s]))
```

- [ ] **Step 9: Change `frontend/src/table/actions.ts`.**

Apply to `frontend/src/table/actions.ts`:

```diff
diff --git a/frontend/src/table/actions.ts b/frontend/src/table/actions.ts
index 7cd05a2..8c8879d 100644
--- a/frontend/src/table/actions.ts
+++ b/frontend/src/table/actions.ts
@@ -14,6 +14,13 @@ export interface TableAction {
   timedOut: boolean
 }
 
+/** A new hand's blinds, as the table tells them while it deals. */
+export function blindActions(view: PokerView): TableAction[] {
+  return view.history
+    .filter((line) => line.kind === 'small_blind' || line.kind === 'big_blind')
+    .map((line) => ({ seat: line.seat, kind: line.kind as TableAction['kind'], amount: line.amount, added: line.amount, heavy: false, timedOut: false }))
+}
+
 /** The public actions since the last view of the same hand, in order. */
 export function newActions(prev: PokerView | null, next: PokerView): TableAction[] {
   if (!prev || prev.hand !== next.hand || next.history.length <= prev.history.length) return []
```

- [ ] **Step 10: Change `frontend/src/table/fx.ts`.**

Apply to `frontend/src/table/fx.ts`:

```diff
diff --git a/frontend/src/table/fx.ts b/frontend/src/table/fx.ts
index 88e39b5..b9622b4 100644
--- a/frontend/src/table/fx.ts
+++ b/frontend/src/table/fx.ts
@@ -135,13 +135,14 @@ export function slam(tl: Timeline, at: Point, text: string, size: number, holdMs
 }
 
 /** The pill over a seat that says what it did ("Aumentou para 80"); `still` under reduced motion. */
-export function callout(tl: Timeline, at: Point, text: string, tone: TagTone, ms: number, still = false): void {
+export function callout(tl: Timeline, at: Point, text: string, tone: TagTone, ms: number, still = false): HTMLElement {
   const e = spawn(tl, `tm-tag tm-tag-${tone}`, at, ms + 400)
   e.textContent = text
-  if (still) return
+  if (still) return e
   gsap.timeline()
     .fromTo(e, { scale: 0.3, opacity: 0, y: at.y + 12 }, { scale: 1, opacity: 1, y: at.y, duration: 0.4, ease: 'back.out(2.6)' })
     .to(e, { opacity: 0, y: at.y - 10, duration: 0.35, delay: Math.max(0, ms / 1000 - 0.4), ease: 'power1.in' })
+  return e
 }
 
 /** The gold ring of a plate flares once and fades (a bet or raise landed). */
```

- [ ] **Step 11: Change `frontend/src/table/plan.ts`.**

Replace `frontend/src/table/plan.ts` with (the whole file):

```ts
import type { TableAction } from './actions'
import type { Rect } from './fx'
import type { BetSnap, CardSnap, Change } from './snapshot'

/*
 * The table's choreography (spec §4): from what changed on the table and what the seats did, the
 * steps to play and when (ms from now). Pure, so the timing rules are tested without a DOM.
 */

/** How a bet lands: a call plainly, a bet or raise higher with a slam, a pot-sized one with the camera too. */
export type Power = 'call' | 'raise' | 'heavy'

export type Step =
  /** What a seat did, in a pill over it (spec §4.2). */
  | { at: number; fx: 'tag'; act: TableAction }
  /** Chips `from`..`to` of a bet's stack fly in from the seat (or my balance). */
  | { at: number; fx: 'chips'; key: string; from: number; to: number; seat: number; power: Power; amount: number }
  /** Chips fly from a seat into a stack the table already gathered (the call that closed the street). */
  | { at: number; fx: 'feed'; seat: number; bet: BetSnap; power: Power }
  /** Two knocks on the felt: a check. */
  | { at: number; fx: 'knock'; seat: number }
  /** A card the table no longer shows, thrown to the middle (a fold, a muck). */
  | { at: number; fx: 'throw'; key: string; card: CardSnap; seat: number; order: number; mine: boolean }
  /** The old hand's cards back to the deck. */
  | { at: number; fx: 'collect'; card: CardSnap; order: number }
  | { at: number; fx: 'dealer'; from: Rect }
  | { at: number; fx: 'shuffle' }
  /** A card from the deck to its place; `down` cards (mine) arrive face down and turn later. */
  | { at: number; fx: 'deal'; key: string; down: boolean }
  | { at: number; fx: 'flip'; key: string; up: boolean; lift: boolean }
  /** The same card to its new place (my live hand, from the bar to the felt). */
  | { at: number; fx: 'move'; key: string; from: Rect }
  /** A bet swirls into the pot. */
  | { at: number; fx: 'gather'; bet: BetSnap; order: number }
  /** The pile shows chips `from`..`to`, dropping in. */
  | { at: number; fx: 'pile'; from: number; to: number }
  /** A burn, then three cards together, fanned out and turned one by one. */
  | { at: number; fx: 'flop'; keys: string[] }
  /** A burn, then the turn or the river; the live river waits, peeks and turns with a flash. */
  | { at: number; fx: 'street'; key: string; suspense: boolean }

export interface PlanContext {
  /** My seat, or null for a spectator. */
  me: number | null
  /** The small blind's seat: the deal starts there. */
  sb?: number | null
  seats?: number
  /** The table draws a finished hand: its river has its own suspense (the run-out). */
  staging?: boolean
}

const NEW_HAND = { shuffle: 350, blinds: 1050, deal: 1100, card: 92, flight: 360, turnAfter: 420, turnEach: 150 }
const GATHER = { early: 150, afterChips: 650, each: 70, flight: 620, board: 200 }

/** `12:seat-3-1` → 3; `12:me-0` → my seat; anything else → null. */
export function seatOfKey(key: string, me: number | null): number | null {
  const spot = key.split(':')[1] ?? ''
  if (spot.startsWith('me-')) return me
  const m = /^seat-(\d+)-/.exec(spot)
  return m ? Number(m[1]) : null
}

const isBoard = (key: string) => key.includes(':board-')
const isMine = (key: string) => key.includes(':me-')
const cardIndex = (key: string) => Number(key.slice(key.lastIndexOf('-') + 1))

export function plan(changes: Change[], acts: TableAction[], ctx: PlanContext): Step[] {
  const steps: Step[] = []
  const actOf = (seat: number) => [...acts].reverse().find((a) => a.seat === seat)
  const powerOf = (act: TableAction | undefined): Power =>
    act?.heavy ? 'heavy' : act && ['bet', 'raise', 'all_in'].includes(act.kind) ? 'raise' : 'call'
  const of = <K extends Change['kind']>(kind: K) => changes.filter((c): c is Extract<Change, { kind: K }> => c.kind === kind)

  // The all-in has its own stamp (PokerRewardLayer); every other action gets its pill.
  acts.filter((a) => a.kind !== 'all_in').forEach((act, i) =>
    steps.push({ at: (act.kind === 'small_blind' || act.kind === 'big_blind') ? NEW_HAND.blinds + i * 150 : i * 60, fx: 'tag', act }))
  for (const act of acts) if (act.kind === 'check') steps.push({ at: 0, fx: 'knock', seat: act.seat })

  if (changes.some((c) => c.kind === 'hand')) {
    of('gone').forEach((c, order) => steps.push({ at: 0, fx: 'collect', card: c.card, order }))
    for (const c of of('dealer')) steps.push({ at: 0, fx: 'dealer', from: c.from })
    steps.push({ at: NEW_HAND.shuffle, fx: 'shuffle' })
    of('chips').forEach((c, i) => steps.push({ at: NEW_HAND.blinds + i * 150, fx: 'chips', key: c.key, from: c.from, to: c.to, seat: Number(c.key), power: 'call', amount: c.amount }))
    const seats = ctx.seats ?? 1
    const sb = ctx.sb ?? 0
    const order = (key: string) => cardIndex(key) * seats + (((seatOfKey(key, ctx.me) ?? 0) - sb + seats) % seats)
    const dealt = of('dealt').filter((c) => !isBoard(c.key)).sort((a, b) => order(a.key) - order(b.key))
    dealt.forEach((c, j) => steps.push({ at: NEW_HAND.deal + j * NEW_HAND.card, fx: 'deal', key: c.key, down: isMine(c.key) }))
    dealt.filter((c) => isMine(c.key)).forEach((c, i) =>
      steps.push({ at: NEW_HAND.deal + dealt.length * NEW_HAND.card + NEW_HAND.turnAfter + i * NEW_HAND.turnEach, fx: 'flip', key: c.key, up: true, lift: true }))
    for (const c of of('moved')) steps.push({ at: NEW_HAND.deal, fx: 'move', key: c.key, from: c.from })
    return steps.sort((a, b) => a.at - b.at)
  }

  for (const c of of('chips')) {
    const seat = Number(c.key)
    const act = actOf(seat)
    // My all-in already slides my stack to the felt (PokerRewardLayer): its chips are not flown twice.
    if (act?.kind === 'all_in' && seat === ctx.me) continue
    steps.push({ at: 0, fx: 'chips', key: c.key, from: c.from, to: c.to, seat, power: powerOf(act), amount: c.amount })
  }

  const thrown = new Map<number, number>()
  for (const c of of('gone')) {
    const seat = seatOfKey(c.key, ctx.me)
    if (seat === null) continue
    const order = thrown.get(seat) ?? 0
    thrown.set(seat, order + 1)
    steps.push({ at: order * 60, fx: 'throw', key: c.key, card: c.card, seat, order, mine: isMine(c.key) })
  }

  // The street ends: the call that closed it lands first, then every bet swirls into the pot.
  const gathered = of('gathered')
  let feeds = 0
  for (const c of gathered) {
    const act = actOf(Number(c.key))
    if (act && act.added > 0 && act.kind !== 'fold' && !(act.kind === 'all_in' && Number(c.key) === ctx.me)) {
      steps.push({ at: 0, fx: 'feed', seat: Number(c.key), bet: c.bet, power: powerOf(act) })
      feeds += 1
    }
  }
  const start = feeds > 0 || of('chips').length > 0 ? GATHER.afterChips : GATHER.early
  gathered.forEach((c, order) => steps.push({ at: start + order * GATHER.each, fx: 'gather', bet: c.bet, order }))
  const gatheredBy = gathered.length > 0 ? start + (gathered.length - 1) * GATHER.each + GATHER.flight : 0
  for (const c of of('pile')) if (c.to > c.from) steps.push({ at: gatheredBy, fx: 'pile', from: c.from, to: c.to })

  const board = of('dealt').filter((c) => isBoard(c.key)).map((c) => c.key).sort((a, b) => cardIndex(a) - cardIndex(b))
  const boardAt = gatheredBy > 0 ? gatheredBy + GATHER.board : 0
  if (board.length === 3) steps.push({ at: boardAt, fx: 'flop', keys: board })
  else board.forEach((key, j) => steps.push({ at: boardAt + j * 900, fx: 'street', key, suspense: cardIndex(key) === 4 && !ctx.staging }))
  for (const c of of('dealt')) if (!isBoard(c.key)) steps.push({ at: 0, fx: 'deal', key: c.key, down: false })
  for (const c of of('turned')) steps.push({ at: 0, fx: 'flip', key: c.key, up: c.up, lift: !isBoard(c.key) })
  for (const c of of('moved')) steps.push({ at: 0, fx: 'move', key: c.key, from: c.from })
  return steps.sort((a, b) => a.at - b.at)
}
```

- [ ] **Step 12: Change `frontend/src/table/runner.ts`.**

Replace `frontend/src/table/runner.ts` with (the whole file):

```ts
import { gsap } from 'gsap'
import { knock as knockSound, sample, thump } from '../audio/sfx'
import { prefersReducedMotion } from '../design/motion'
import { Timeline } from '../rewards/effects'
import { vignette } from '../rewards/ladder'
import type { TableAction } from './actions'
import { callout, camera, coins, feltFlash, flareRing, ghost, type Point, puff, quake, type Rect, ripple, slam, spawn, sparks, type TagTone } from './fx'
import { flip } from './flip'
import type { Step } from './plan'

export interface Texts {
  /** The pill's words and tone for an action ("Aumentou para 80", gold). */
  tag: (act: TableAction) => { text: string; tone: TagTone }
  /** An amount in the player's language ("1.020"). */
  amount: (n: number) => string
}

type StepOf<F extends Step['fx']> = Extract<Step, { fx: F }>

/** How long each step keeps the table busy (ms). */
const LENGTH: Record<Step['fx'], number> = {
  tag: 0, chips: 900, feed: 600, knock: 350, throw: 900, collect: 600, dealer: 700, shuffle: 700,
  deal: 400, flip: 400, move: 500, gather: 700, pile: 500, flop: 1700, street: 2600,
}
/** Steps that rebuild the table (a street, a hand): a new one more than a second behind cuts them short. */
const STRUCTURAL = new Set<Step['fx']>(['collect', 'gather', 'flop', 'street', 'deal', 'pile'])
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const center = (el: Element): Point => {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

/**
 * Plays the planner's steps on one table (spec §4.3). Steps start as soon as their view arrives
 * and may overlap. When a street or a hand arrives while the last one still has more than a second
 * to go, what is left of it is dropped and everything it hid shows at once; cancel() does the same.
 */
export class TableMotion {
  private tl = new Timeline()
  private hidden = new Set<HTMLElement>()
  private structuralUntil = 0
  private texts: Texts = { tag: () => ({ text: '', tone: 'plain' }), amount: String }
  private me: number | null = null
  /** Each seat's pill: a new action replaces the last one at once. */
  private tags = new Map<number, HTMLElement>()
  private readonly root: HTMLElement

  constructor(root: HTMLElement) {
    this.root = root
  }

  /** `texts` come with every play, so a change of language or names is never stale. */
  play(steps: Step[], texts: Texts, me: number | null): void {
    this.texts = texts
    this.me = me
    const reduced = prefersReducedMotion()
    const structural = steps.some((s) => STRUCTURAL.has(s.fx))
    if (structural && this.structuralUntil - Date.now() > 1000) this.cancel()
    for (const step of steps) {
      if (!reduced) this.prepare(step)
      this.tl.at(step.at, () => this.perform(step, reduced))
      if (STRUCTURAL.has(step.fx)) this.structuralUntil = Math.max(this.structuralUntil, Date.now() + step.at + LENGTH[step.fx])
    }
  }

  cancel(): void {
    this.tl.cancel()
    this.tl = new Timeline()
    for (const el of this.hidden) {
      gsap.killTweensOf(el)
      gsap.set(el, { clearProps: 'transform' })
      el.style.removeProperty('opacity')
    }
    this.hidden.clear()
    this.structuralUntil = 0
  }

  private hide(el: HTMLElement | null): void {
    if (!el) return
    el.style.opacity = '0'
    this.hidden.add(el)
  }

  private show(el: HTMLElement): void {
    el.style.removeProperty('opacity')
    this.hidden.delete(el)
  }

  /** Before the first paint: what a step brings in waits hidden until its turn. */
  private prepare(step: Step): void {
    switch (step.fx) {
      case 'chips': this.chipsOf(step.key, step.from, step.to).forEach((chip) => this.hide(chip)); break
      case 'deal': case 'street': this.hide(this.card(step.key)); break
      case 'flop': step.keys.forEach((key) => this.hide(this.card(key))); break
      case 'pile': this.pileChips(step.from, step.to).forEach((chip) => this.hide(chip)); break
      default: break
    }
  }

  private perform(step: Step, reduced: boolean): void {
    if (reduced) {
      this.still(step)
      return
    }
    switch (step.fx) {
      case 'tag': this.tag(step, false); break
      case 'chips': this.chips(step); break
      case 'feed': this.feed(step); break
      case 'knock': this.knock(step.seat, false); break
      case 'throw': this.throwCard(step); break
      case 'collect': this.collect(step); break
      case 'dealer': this.dealer(step.from); break
      case 'shuffle': this.shuffle(); break
      case 'deal': this.deal(step); break
      case 'flip': this.turn(step); break
      case 'move': this.move(step); break
      case 'gather': this.gather(step); break
      case 'pile': this.pile(step); break
      case 'flop': this.flop(step.keys); break
      case 'street': this.street(step); break
    }
  }

  /** Reduced motion: the table already shows the end; only what is said and heard remains. */
  private still(step: Step): void {
    if (step.fx === 'tag') this.tag(step, true)
    else if (step.fx === 'knock') this.knock(step.seat, true)
    else if (step.fx === 'chips') sample('collide', 0.6)
    else if (step.fx === 'deal' || step.fx === 'flip') sample('place', 0.5)
  }

  // ------------------------------------------------------------ where things are
  private card(key: string): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(`[data-card-key="${key}"]`)
  }

  private chipsOf(key: string, from: number, to: number): HTMLElement[] {
    const stack = this.root.querySelector(`[data-bet-key="${key}"]`)
    return stack ? [...stack.querySelectorAll<HTMLElement>('[data-chip]')].slice(from, to) : []
  }

  private pileChips(from: number, to: number): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>('[data-reward="pile"] [data-chip]')].slice(from, to)
  }

  private plate(seat: number): Element | null {
    if (seat === this.me) return this.root.querySelector('[data-reward="balance"]') ?? this.root.querySelector('[data-reward="my-seat"]')
    return this.root.querySelector(`[data-seat="${seat}"] button`) ?? this.root.querySelector(`[data-seat="${seat}"]`)
  }

  /** The deck (the desktop table), or the board on a phone, which has none. */
  private deck(): Point {
    const deck = this.root.querySelector('[data-reward="deck"]')
    if (deck) {
      const r = deck.getBoundingClientRect()
      return { x: r.left, y: r.top }
    }
    return center(this.root.querySelector('[data-reward="board"]') ?? this.root)
  }

  /** The pot: the foot of the desktop pile, or the phone's pot plaque. */
  private pot(): Point {
    const pot = this.root.querySelector('[data-reward="pot"]')
    if (!pot) return center(this.root.querySelector('[data-reward="board"]') ?? this.root)
    const r = pot.getBoundingClientRect()
    return r.width === 0 ? { x: r.left, y: r.top - 10 } : center(pot)
  }

  private abs(rel: Rect): Rect {
    const o = this.root.getBoundingClientRect()
    return { ...rel, x: rel.x + o.left, y: rel.y + o.top }
  }

  /** The middle of the table, just above the board: where thrown cards land. */
  private muck(order: number): Point {
    const board = this.root.querySelector('[data-reward="board"]')
    const r = (board ?? this.root).getBoundingClientRect()
    return { x: r.left + r.width / 2 + rnd(-60, 60) + order * 18, y: r.top - 40 + rnd(-8, 8) }
  }

  // ------------------------------------------------------------ actions
  private tag(step: StepOf<'tag'>, still: boolean): void {
    const { text, tone } = this.texts.tag(step.act)
    const was = this.tags.get(step.act.seat)
    if (was) {
      gsap.killTweensOf(was)
      was.remove()
    }
    this.tags.set(step.act.seat, callout(this.tl, this.tagPoint(step.act.seat), text, tone, step.act.kind === 'fold' ? 1000 : 1400, still))
  }

  /** Over a seat's plate (its cards included); for me, under my cards on the felt or over them in the bar. */
  private tagPoint(seat: number): Point {
    const plate = this.root.querySelector(`[data-seat="${seat}"]`)
    if (plate) {
      const r = plate.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top - 6 }
    }
    const mine = this.root.querySelector('[data-reward="my-seat"][data-place="felt"]') ?? this.root.querySelector('[data-reward="my-seat"]')
    const r = (mine ?? this.root).getBoundingClientRect()
    const below = mine?.getAttribute('data-place') === 'felt'
    return { x: r.left + r.width / 2, y: below ? r.bottom + 22 : r.top - 16 }
  }

  private flight(power: StepOf<'chips'>['power']) {
    const strong = power !== 'call'
    const heavy = power === 'heavy'
    return { strong, heavy, arc: heavy ? 135 : strong ? 88 : 50, ms: heavy ? 600 : 500, stagger: strong ? 45 : 75, count: heavy ? 6 : strong ? 4 : 2 }
  }

  private chips(step: StepOf<'chips'>): void {
    const stack = this.root.querySelector<HTMLElement>(`[data-bet-key="${step.key}"]`)
    const from = this.plate(step.seat)
    if (!stack || !from) return
    const chips = this.chipsOf(step.key, step.from, step.to)
    // A stack is anchored at its foot (a 0 x 0 box); a phone's pill is a box of its own.
    const r = stack.getBoundingClientRect()
    const to = chips.length > 0 ? { x: r.left, y: r.top - 5 } : center(stack)
    const f = this.flight(step.power)
    sample('handle', 0.45)
    const end = coins(this.tl, center(from), to, chips.length || f.count, {
      arc: f.arc, ms: f.ms, stagger: f.stagger,
      land: (i) => {
        const chip = chips[i]
        if (chip) {
          this.show(chip)
          gsap.fromTo(chip, { y: -16 }, { y: 0, duration: 0.32, ease: 'bounce.out' })
        }
        gsap.fromTo(stack, { scale: 1.12 }, { scale: 1, duration: 0.22, ease: 'back.out(3)', overwrite: 'auto' })
        sample(i === 0 ? 'collide' : 'lay', 0.75)
      },
    })
    this.tl.at(end, () => {
      const pill = stack.querySelector('.rounded-full') ?? stack
      gsap.fromTo(pill, { scale: f.heavy ? 2.2 : f.strong ? 1.7 : 1.3 }, { scale: 1, duration: 0.5, ease: 'back.out(3)' })
      if (!f.strong) {
        feltFlash(this.tl, to, 0.55)
        return
      }
      slam(this.tl, { x: to.x, y: to.y - 58 }, this.texts.amount(step.amount), f.heavy ? 76 : 54, f.heavy ? 450 : 250)
      ripple(this.tl, to, f.heavy ? 5.5 : 3.6, true)
      feltFlash(this.tl, to, f.heavy ? 1.7 : 1)
      sparks(this.tl, { x: to.x, y: to.y - 14 }, f.heavy ? 32 : 14, f.heavy ? 1.35 : 1)
      flareRing(from)
      sample('stack')
      thump(f.heavy ? 1.6 : 0.7)
      if (f.heavy) {
        const stage = this.root.querySelector<HTMLElement>('[data-reward="stage"]')
        if (stage) {
          camera(stage, to, 1.04, 100, 'power2.out')
          this.tl.at(120, () => camera(stage, to, 1, 550, 'power3.out'))
          quake(stage, 7, 420)
        }
        vignette(this.tl, 1000)
      }
    })
  }

  /** The call that closed a street, into its stack's last place, just before the street is gathered. */
  private feed(step: StepOf<'feed'>): void {
    const from = this.plate(step.seat)
    if (!from) return
    const to = this.abs(step.bet.rect)
    const f = this.flight(step.power)
    sample('handle', 0.45)
    coins(this.tl, center(from), { x: to.x, y: to.y - 5 }, f.count, { arc: f.arc, ms: f.ms, stagger: f.stagger, land: (i) => sample(i === 0 ? 'collide' : 'lay', 0.75) })
  }

  private knock(seat: number, still: boolean): void {
    const plate = this.plate(seat)
    const oval = this.root.querySelector('[data-reward="oval"]')
    for (const delay of [0, 175]) {
      this.tl.at(delay, () => {
        knockSound()
        if (still || !plate) return
        gsap.fromTo(plate, { y: 0 }, { y: 3, duration: 0.06, yoyo: true, repeat: 1 })
        const p = center(plate), c = oval ? center(oval) : p
        ripple(this.tl, { x: p.x + (c.x - p.x) * 0.35, y: p.y + (c.y - p.y) * 0.35 })
      })
    }
  }

  private throwCard(step: StepOf<'throw'>): void {
    const rect = this.abs(step.card.rect)
    const holder = ghost(this.tl, step.card.node, rect, 1900)
    const land = this.muck(step.order)
    const mid = { x: (rect.x + land.x) / 2 + rnd(-30, 30), y: (rect.y + land.y) / 2 - 34 }
    const scale = step.mine ? 0.48 : 1
    if (step.mine) flip(step.card.node, { toUp: false, ms: 200 })
    sample('shove')
    gsap.timeline({ delay: step.mine ? 0.2 : 0 })
      .to(holder, { scale: step.mine ? 1.04 : 1.3, y: rect.y - 12, duration: 0.09, ease: 'power2.out' })
      .to(holder, { motionPath: { path: [{ x: rect.x, y: rect.y - 12 }, mid, land], curviness: 1 }, rotation: (step.order ? -1 : 1) * rnd(260, 420), scale, duration: 0.5, ease: 'power3.out' })
      .fromTo(holder, { filter: 'blur(1.6px)' }, { filter: 'blur(0px)', duration: 0.32, ease: 'power1.in' }, '<')
      .add(() => {
        sample('place', 0.35)
        puff(this.tl, { x: land.x, y: land.y + 10 }, 7)
      })
      .to(holder, { x: `+=${rnd(10, 28) * (land.x < rect.x ? -1 : 1)}`, y: `+=${rnd(-6, 8)}`, rotation: `+=${rnd(-18, 18)}`, duration: 0.34, ease: 'power2.out' })
      .to(holder, { opacity: 0, scale: scale * 0.9, duration: 0.5, delay: 0.55, ease: 'power1.in' })
  }

  // ------------------------------------------------------------ hands and streets
  private collect(step: StepOf<'collect'>): void {
    const holder = ghost(this.tl, step.card.node, this.abs(step.card.rect), 650)
    const deck = this.deck()
    if (step.order === 0) sample('slide')
    gsap.to(holder, { x: deck.x, y: deck.y, rotation: 0, scale: 0.6, opacity: 0, duration: 0.45, delay: step.order * 0.015, ease: 'power2.in' })
  }

  private dealer(from: Rect): void {
    const disc = this.root.querySelector('[data-reward="dealer"]')
    if (!disc) return
    const was = this.abs(from), now = center(disc)
    sample('lay', 0.5)
    gsap.from(disc, { x: was.x - now.x, y: was.y - now.y, rotation: -360, duration: 0.7, ease: 'power3.inOut' })
  }

  private shuffle(): void {
    const layers = [...this.root.querySelectorAll('[data-reward="deck"] [data-layer]')]
    if (layers.length === 0) return
    sample('shuffle')
    const tl = gsap.timeline()
    for (let rep = 0; rep < 2; rep++) {
      tl.to(layers, { x: (i: number) => (i % 2 ? 30 : -30), rotation: (i: number) => (i % 2 ? 9 : -9), duration: 0.16, ease: 'power2.out', stagger: 0.015 })
        .to(layers, { x: 0, rotation: 0, duration: 0.18, ease: 'power2.in', stagger: { each: 0.022, from: 'end' } })
    }
  }

  /** A card from the deck to where the table already draws it, spinning half a turn. */
  private fly(card: HTMLElement, down: boolean, delay = 0, scale0 = 0.6): gsap.core.Tween {
    this.show(card)
    if (down) card.classList.add('tc-down')
    const deck = this.deck(), at = center(card)
    return gsap.fromTo(card, { x: deck.x - at.x, y: deck.y - at.y, rotation: -170, scale: scale0 },
      { x: 0, y: 0, rotation: 0, scale: 1, duration: 0.36, delay, ease: 'power3.out', clearProps: 'transform' })
  }

  private deal(step: StepOf<'deal'>): void {
    const card = this.card(step.key)
    if (!card) return
    sample('slide', 0.7)
    this.fly(card, step.down)
  }

  private shine(card: Element, delay = 0.18): void {
    const light = card.querySelector('.tc-shine > i')
    if (light) gsap.fromTo(light, { xPercent: 0 }, { xPercent: 200, duration: 0.55, delay, ease: 'power2.inOut' })
  }

  private turn(step: StepOf<'flip'>): void {
    const card = this.card(step.key)
    if (!card) return
    flip(card, { toUp: step.up, lift: step.lift ? 1.3 : 1.08 })
    if (step.up) this.shine(card)
    this.tl.at(200, () => sample('place'))
  }

  private move(step: StepOf<'move'>): void {
    const card = this.card(step.key)
    if (!card) return
    const was = this.abs(step.from), now = center(card)
    sample('slide', 0.6)
    gsap.from(card, { x: was.x - now.x, y: was.y - now.y, duration: 0.5, ease: 'power3.inOut' })
  }

  private gather(step: StepOf<'gather'>): void {
    const rect = this.abs(step.bet.rect)
    const holder = ghost(this.tl, step.bet.node, rect, 760)
    const pot = this.pot()
    const a = Math.atan2(rect.y - pot.y, rect.x - pot.x) + Math.PI / 2
    const swirl = { x: pot.x + Math.cos(a) * 90, y: pot.y + Math.sin(a) * 40 }
    if (step.order === 0) sample('handle', 0.7)
    const label = holder.querySelector('.rounded-full')
    if (label) gsap.to(label, { opacity: 0, duration: 0.15 })
    gsap.to(holder, { motionPath: { path: [{ x: rect.x, y: rect.y }, swirl, pot], curviness: 1.5 }, scale: 0.85, duration: 0.62, ease: 'power2.inOut' })
    this.tl.at(620, () => sample('collide', 0.6))
  }

  private pile(step: StepOf<'pile'>): void {
    this.pileChips(step.from, step.to).forEach((chip, j) => {
      this.show(chip)
      gsap.fromTo(chip, { y: -18 }, { y: 0, duration: 0.3, delay: j * 0.022, ease: 'bounce.out' })
    })
    const label = this.root.querySelector('[data-reward="pot"] p')
    if (label) gsap.fromTo(label, { scale: 1.25 }, { scale: 1, duration: 0.4, ease: 'back.out(3)' })
  }

  /** A burned card slides off the deck and stays beside it a while. */
  private burn(): void {
    if (!this.root.querySelector('[data-reward="deck"]')) return
    const deck = this.deck()
    const card = spawn(this.tl, 'tm-burn card-back', deck, 9000)
    sample('slide', 0.45)
    gsap.to(card, { x: deck.x + 10, y: deck.y + 14, rotation: rnd(-12, 12), duration: 0.3, ease: 'power3.out' })
  }

  private flop(keys: string[]): void {
    const cards = keys.map((key) => this.card(key)).filter((c): c is HTMLElement => c !== null)
    if (cards.length === 0) return
    this.burn()
    const first = center(cards[0]!)
    const deck = this.deck()
    cards.forEach((card, i) => {
      const at = center(card)
      this.tl.at(300 + i * 60, () => {
        this.show(card)
        card.classList.add('tc-down')
      })
      gsap.timeline({ delay: 0.3 + i * 0.06 })
        .fromTo(card, { x: deck.x - at.x, y: deck.y - at.y, scale: 0.66, rotation: -20 }, { x: first.x - at.x, y: first.y - at.y - i * 1.5, scale: 1, rotation: 0, duration: 0.38, ease: 'power3.out' })
        .to(card, { x: 0, y: 0, duration: 0.34, delay: 0.24 - i * 0.06, ease: 'power3.out', clearProps: 'transform' })
      this.tl.at(1300 + i * 150, () => {
        flip(card, { toUp: true })
        this.shine(card)
        sample('place')
      })
    })
    this.tl.at(300, () => sample('slide'))
    this.tl.at(820, () => puff(this.tl, { x: first.x, y: first.y + 46 }, 10))
    this.tl.at(920, () => sample('fan'))
  }

  private street(step: StepOf<'street'>): void {
    const card = this.card(step.key)
    if (!card) return
    this.burn()
    this.tl.at(300, () => {
      sample('slide')
      this.fly(card, true, 0, 0.66)
    })
    const turnAt = step.suspense ? 2000 : 750
    if (step.suspense) {
      const stage = this.root.querySelector<HTMLElement>('[data-reward="stage"]')
      this.tl.at(700, () => {
        if (stage) camera(stage, center(card), 1.07, 800)
        vignette(this.tl, 2100)
      })
      for (const [at, strength] of [[700, 1.2], [880, 0.8], [1500, 1.2], [1680, 0.8]] as const) this.tl.at(at, () => thump(strength))
      this.tl.at(1400, () => {
        const inner = card.querySelector('.tc-in')
        if (inner) gsap.fromTo(inner, { rotationY: 0 }, { rotationY: 28, transformPerspective: 800, duration: 0.24, yoyo: true, repeat: 1, ease: 'sine.inOut' })
      })
      this.tl.at(turnAt + 340, () => {
        const at = center(card)
        feltFlash(this.tl, at, 1.8)
        sparks(this.tl, { x: at.x, y: at.y - 30 }, 18, 1)
        ripple(this.tl, { x: at.x, y: at.y + 40 }, 3.4, true)
        thump(1.4)
        if (stage) camera(stage, at, 1, 700, 'power3.out')
      })
    }
    this.tl.at(turnAt, () => {
      flip(card, { toUp: true, lift: step.suspense ? 1.12 : 1.08 })
      this.shine(card)
      sample('place')
    })
  }
}
```

- [ ] **Step 13: Change `frontend/src/table/useTableMotion.ts`.**

Apply to `frontend/src/table/useTableMotion.ts`:

```diff
diff --git a/frontend/src/table/useTableMotion.ts b/frontend/src/table/useTableMotion.ts
index deef880..2e42da8 100644
--- a/frontend/src/table/useTableMotion.ts
+++ b/frontend/src/table/useTableMotion.ts
@@ -1,7 +1,7 @@
 import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
 import { useTranslation } from 'react-i18next'
 import type { PokerView } from '../net/protocol'
-import { newActions, type TableAction } from './actions'
+import { blindActions, newActions, type TableAction } from './actions'
 import type { TagTone } from './fx'
 import { plan } from './plan'
 import { TableMotion } from './runner'
@@ -17,6 +17,7 @@ export function useTableMotion(rootRef: RefObject<HTMLElement | null>, liveRef:
   opts: { enabled: boolean; staging: boolean; names: string[] }): void {
   const { t, i18n } = useTranslation()
   const last = useRef<Snap | null>(null)
+  const lastRoot = useRef<HTMLElement | null>(null)
   const lastView = useRef<PokerView | null>(null)
   const motion = useRef<TableMotion | null>(null)
   const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
@@ -36,18 +37,31 @@ export function useTableMotion(rootRef: RefObject<HTMLElement | null>, liveRef:
   useLayoutEffect(() => {
     const root = rootRef.current
     if (!opts.enabled || !root) return
+    if (root !== lastRoot.current) {
+      // Another layout (the window crossed the desktop breakpoint) is another table: nothing to animate.
+      motion.current?.cancel()
+      motion.current = null
+      last.current = null
+      lastRoot.current = root
+    }
     const next = snapshot(root)
     const prev = last.current
-    last.current = next
+    // A view that finishes a hand is drawn for one render before the reward layer stages that hand:
+    // the motion skips it and goes on from what was shown before, into the staging.
+    const finished = !opts.staging && lastView.current !== null && (view.last_hand?.hand ?? 0) > (lastView.current.last_hand?.hand ?? 0)
     // While a finished hand is staged the live hand plays on unseen: its actions are not told on the table.
-    const acts = opts.staging ? [] : newActions(lastView.current, view)
+    const acts = opts.staging || finished ? [] : newActions(lastView.current, view)
     lastView.current = view
+    if (finished && prev) return
+    last.current = next
     if (!prev) return
     const changes = diffSnaps(prev, next)
     if (changes.length === 0 && acts.length === 0) return
+    // A new hand on the table: its blinds are told as the deal starts.
+    if (!opts.staging && changes.some((c) => c.kind === 'hand')) acts.push(...blindActions(view))
     motion.current ??= new TableMotion(root)
     const me = view.you?.seat ?? null
-    motion.current.play(plan(changes, acts, { me }), { tag, amount: format }, me)
+    motion.current.play(plan(changes, acts, { me, sb: view.small_blind, seats: view.seats.length, staging: opts.staging }), { tag, amount: format }, me)
     if (acts.length > 0 && liveRef.current) liveRef.current.textContent = acts.map(told).join('. ')
   })
   useEffect(() => () => motion.current?.cancel(), [])
```

- [ ] **Step 14: Run the tests and the gate.**

```bash
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Expected: all pass.

- [ ] **Step 15: Look at it.**

Play a few hands at 1440 × 900 and 360 × 740: a full street to the river, a run-out after an all-in (the F2 staging, without a second suspense), two hands finishing in one update (fold every hand quickly against bots), and a resize across 1024 px mid-hand.

- [ ] **Step 16: Commit, PR, reviews, merge.**

```bash
git add frontend/src/games/poker/DeskTable.tsx frontend/src/games/poker/FeltPieces.tsx frontend/src/games/poker/TableCard.tsx frontend/src/index.css frontend/src/rewards/PokerRewardLayer.test.tsx frontend/src/rewards/PokerRewardLayer.tsx frontend/src/rewards/pokerDetect.test.ts frontend/src/rewards/pokerDetect.ts frontend/src/table/actions.ts frontend/src/table/fx.ts frontend/src/table/plan.test.ts frontend/src/table/plan.ts frontend/src/table/runner.ts frontend/src/table/useTableMotion.test.tsx frontend/src/table/useTableMotion.ts
git commit -m "feat(table): streets gather into the pot, the flop fans out, the river waits, new hands are collected, shuffled and dealt, and every finished hand is staged"
git push -u origin feat/table-motion-streets
gh pr create --base main --title "feat(table): streets gather into the pot, the flop fans out, the river waits, new hands are collected, shuffled and dealt, and every finished hand is staged" --body-file <body.md>
```

The PR body says in PT-BR what changed and lists the tests, with no AI trace. The code review and the security review go in as PR comments, fixes land on the branch, and once CI is green: `gh pr merge <n> --squash` (without `--delete-branch`).


---

### Task 8: The win ladder over the new table

**Branch:** `feat/table-motion-ladder` · **Owner:** frontend · **PR:** `feat(rewards): the win ladder plays over the desktop table: the cards fly above the board, the amount pops where the pot was`

Spec §6 (decisions 3 and 6). The F2 ladder's rungs, timings and banners stay; on the desktop the hero cards fly to a row above the board, the hand's name stands between that row and the board, the amount pops where the pot lay, and everything is 1.3 times larger. The phone keeps the F2 places.

**Files:**
- Modify: `frontend/src/rewards/PokerRewardLayer.tsx`, `frontend/src/rewards/ladder.ts`
- Test: `frontend/src/rewards/ladder.test.ts`

**Interfaces:**
- Consumes: the F2 ladder (`rewards/ladder.ts`), Task 4's hooks.
- Produces: `ladderSpots(board, wide) -> { hero, nameTop, valueTop, scale }`; the `scale` parameter of `slams`, `cascade` and `cardFan`.

- [ ] **Step 1: Write the failing tests.**

Apply to `frontend/src/rewards/ladder.test.ts`:

```diff
diff --git a/frontend/src/rewards/ladder.test.ts b/frontend/src/rewards/ladder.test.ts
index 34743dc..ed74450 100644
--- a/frontend/src/rewards/ladder.test.ts
+++ b/frontend/src/rewards/ladder.test.ts
@@ -1,6 +1,21 @@
 import { afterEach, describe, expect, it } from 'vitest'
 import { flyChips, Timeline } from './effects'
-import { ring, sparks, stampOn, stampOver } from './ladder'
+import { ladderSpots, ring, sparks, stampOn, stampOver } from './ladder'
+
+describe('ladderSpots', () => {
+  const board = { left: 400, right: 800, top: 300, bottom: 400 }
+
+  it('plays around the board on a phone, as before', () => {
+    expect(ladderSpots(board, false)).toEqual({ hero: { x: 600, y: 350 }, nameTop: 410, valueTop: 474, scale: 1 })
+  })
+
+  it('plays above the board, larger, on the desktop: the heroes, then the name, the value where the pot lies', () => {
+    const spots = ladderSpots(board, true)
+    expect(spots).toEqual({ hero: { x: 600, y: 170 }, nameTop: 222, valueTop: 436, scale: 1.3 })
+    // The fan's cards (62 px at the phone's scale, 86 px tall) stay clear of the name.
+    expect(spots.hero.y + 96 * spots.scale - 112 * spots.scale + (86 * spots.scale) / 2).toBeLessThan(spots.nameTop)
+  })
+})
 
 describe('reward effects', () => {
   afterEach(() => document.body.replaceChildren())
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd frontend && npx vitest run src/rewards
```

Expected: `ladder.test.ts`: the two new tests fail with `ladderSpots is not a function`.

- [ ] **Step 3: Change `frontend/src/rewards/PokerRewardLayer.tsx`.**

Apply to `frontend/src/rewards/PokerRewardLayer.tsx`:

```diff
diff --git a/frontend/src/rewards/PokerRewardLayer.tsx b/frontend/src/rewards/PokerRewardLayer.tsx
index 671561c..ca1388d 100644
--- a/frontend/src/rewards/PokerRewardLayer.tsx
+++ b/frontend/src/rewards/PokerRewardLayer.tsx
@@ -9,7 +9,7 @@ import { countUp, flashClass, flyChips, pop, Timeline } from './effects'
 import { potLines } from './handLines'
 import {
   bannerPop, cardFan, cascade, celebrate, centerOf, CHIPS, confetti, COUNT_MS, fanSweep, flashScreen, heartbeat, heroFor, INTENSITY,
-  letterName, NAME_SIZE, ribbonName, rimFlare, ring, scoreFive, shakeEl, slams, sparks, stampName, stampOn, stampOver, valuePop, vignette,
+  ladderSpots, letterName, NAME_SIZE, ribbonName, rimFlare, ring, scoreFive, shakeEl, slams, sparks, stampName, stampOn, stampOver, valuePop, vignette,
 } from './ladder'
 import { detectPoker, type Banner, type PokerRewardEvent } from './pokerDetect'
 import { signed } from './reveal'
@@ -117,22 +117,27 @@ export function PokerRewardLayer({ view, seat, names }: { view: PokerView; seat:
       // Everything is measured once the results are on the table.
       let t0 = resultsAt + 200
       const stage = () => root.current?.closest('[data-reward="stage"]') ?? null
-      const center = () => {
-        const board = stage()?.querySelector('[data-reward="board"]')
-        return board ? centerOf(board) : { x: window.innerWidth / 2, y: window.innerHeight / 2, w: 0, h: 0 }
+      const table = () => root.current?.closest('[data-reward="table"]') ?? null
+      // Around the board on a phone, above it and larger on the desktop (spec §6), measured when needed.
+      const spots = () => {
+        const board = stage()?.querySelector('[data-reward="board"]')?.getBoundingClientRect()
+        const wide = table()?.getAttribute('data-layout') === 'wide'
+        return board ? ladderSpots(board, wide) : { hero: { x: window.innerWidth / 2, y: window.innerHeight / 2 }, nameTop: 0, valueTop: 0, scale: 1 }
       }
-      // Cards of the staged hand live in the stage (board and plates); my seat bar holds the next hand.
-      const cards = (codes: string[]) => codes.map((code) => stage()?.querySelector(`[data-card="${code}"]`) ?? null).filter((el): el is Element => el !== null)
-      const others = (codes: string[]) => [...(stage()?.querySelectorAll('[data-card]') ?? [])].filter((el) => !codes.includes(el.getAttribute('data-card')!))
+      const center = () => ({ ...spots().hero, w: 0, h: 0 })
+      // Cards of the staged hand: the board, the plates and my felt; the live hand in my bar is the next one.
+      const shown = () => [...(table()?.querySelectorAll('[data-card]') ?? [])].filter((el) => !el.closest('[data-place="bar"]'))
+      const cards = (codes: string[]) => codes.map((code) => shown().find((el) => el.getAttribute('data-card') === code) ?? null).filter((el): el is Element => el !== null)
+      const others = (codes: string[]) => shown().filter((el) => !codes.includes(el.getAttribute('data-card')!))
       const best = last.shown.find((s) => s.seat === seat)?.best ?? []
       const name = rank ? t(`poker.hands.${rank}`) : ''
       const hosts = () => ({ name: nameHost.current!, value: valueHost.current! })
       const place = () => {
-        const r = root.current?.getBoundingClientRect(), b = stage()?.querySelector('[data-reward="board"]')?.getBoundingClientRect()
-        if (!r || !b || !nameHost.current || !valueHost.current) return
-        // Under the board, where the pot lines would be: my win tells the story instead.
-        nameHost.current.style.top = `${b.bottom - r.top + 10}px`
-        valueHost.current.style.top = `${b.bottom - r.top + 74}px`
+        const r = root.current?.getBoundingClientRect()
+        if (!r || !nameHost.current || !valueHost.current) return
+        const s = spots()
+        nameHost.current.style.top = `${s.nameTop - r.top}px`
+        valueHost.current.style.top = `${s.valueTop - r.top}px`
       }
       tl.at(resultsAt + 150, place)
       if (rung >= 6) tl.at(t0, () => vignette(tl, 7400))
@@ -147,7 +152,7 @@ export function PokerRewardLayer({ view, seat, names }: { view: PokerView; seat:
         const heroes = matching(last, best)
         const blows = 250 + (heroes.length - 1) * 400 + 420
         tl.at(t0, () => {
-          slams(tl, cards(heroes), others(heroes), center(), stage(), 0, UNTIL_END)
+          slams(tl, cards(heroes), others(heroes), center(), stage(), 0, UNTIL_END, spots().scale)
           if (rung >= 4) tl.at(blows - 300, () => fanSweep(tl, center()))
           tl.at(blows, () => rung >= 4 ? letterName(tl, hosts().name, name, 50, stage(), UNTIL_END) : stampName(tl, hosts().name, name, 52, rung, UNTIL_END))
         })
@@ -156,7 +161,7 @@ export function PokerRewardLayer({ view, seat, names }: { view: PokerView; seat:
         const glyph = rank === 'flush' ? SUITS[suitOf(best[0] ?? 'AS')].glyph : null
         const run = 250 + 4 * 110 + 340 + 150
         tl.at(t0, () => {
-          cascade(tl, cards(best), others(best), center(), glyph, 0, UNTIL_END)
+          cascade(tl, cards(best), others(best), center(), glyph, 0, UNTIL_END, spots().scale)
           tl.at(run, () => letterName(tl, hosts().name, name, 54, stage(), UNTIL_END))
         })
         t0 += run + name.length * 70 + 420
@@ -165,7 +170,7 @@ export function PokerRewardLayer({ view, seat, names }: { view: PokerView; seat:
         const spread = 250 + 4 * 90 + 420 + 220
         const nameDone = spread + (top ? 380 + name.length * 140 + 300 : 700)
         tl.at(t0, () => {
-          cardFan(tl, cards(best), others(best), center(), stage(), top, 0, UNTIL_END)
+          cardFan(tl, cards(best), others(best), center(), stage(), top, 0, UNTIL_END, spots().scale)
           tl.at(spread, () => ribbonName(tl, hosts().name, name, top, stage(), UNTIL_END))
           tl.at(nameDone - 200, () => { shakeEl(stage(), top ? 10 : 8, 560); flashScreen(tl, top ? 0.75 : 0.6) })
         })
```

- [ ] **Step 4: Change `frontend/src/rewards/ladder.ts`.**

Apply to `frontend/src/rewards/ladder.ts`:

```diff
diff --git a/frontend/src/rewards/ladder.ts b/frontend/src/rewards/ladder.ts
index 4e775fe..4f80ba7 100644
--- a/frontend/src/rewards/ladder.ts
+++ b/frontend/src/rewards/ladder.ts
@@ -108,6 +108,18 @@ function fly(clone: ReturnType<typeof lift>, to: Point, scale: number, rotate: n
     { transform: `translate(${dx}px, ${dy}px) scale(${scale}) rotate(${rotate}deg)` }], { duration: ms, easing: 'cubic-bezier(.5,0,.4,1)', fill: 'forwards' })
 }
 
+/**
+ * Where my win plays over the table (spec "Mesa de poker: espaço, movimento e vitórias", §6): on a
+ * phone around the board, as approved for F2; on the desktop above it and 1.3 times larger: the
+ * cards fly to a row 130 px over the board, the name stands between that row and the board, and the
+ * amount pops where the pot lies. Viewport pixels.
+ */
+export function ladderSpots(board: { left: number; right: number; top: number; bottom: number }, wide: boolean): { hero: Point; nameTop: number; valueTop: number; scale: number } {
+  const x = (board.left + board.right) / 2
+  if (!wide) return { hero: { x, y: (board.top + board.bottom) / 2 }, nameTop: board.bottom + 10, valueTop: board.bottom + 74, scale: 1 }
+  return { hero: { x, y: board.top - 130 }, nameTop: board.top - 78, valueTop: board.bottom + 36, scale: 1.3 }
+}
+
 /** Rung 2: the five cards of my hand bump one by one with rising ticks; the others dim. */
 export function scoreFive(tl: Timeline, best: Element[], others: Element[], start: number): number {
   tl.at(start, () => others.forEach((el) => el.animate?.([{ opacity: 1 }, { opacity: 0.3 }], { duration: 300, fill: 'forwards' })))
@@ -123,14 +135,14 @@ export function scoreFive(tl: Timeline, best: Element[], others: Element[], star
 }
 
 /** Rung 3: the matching cards jump to the middle one at a time, each blow harder (pá, pá, PÁ). */
-export function slams(tl: Timeline, cards: Element[], others: Element[], center: Point, stage: Element | null, start: number, ms: number): number {
+export function slams(tl: Timeline, cards: Element[], others: Element[], center: Point, stage: Element | null, start: number, ms: number, scale = 1): number {
   tl.at(start, () => others.forEach((el) => el.animate?.([{ opacity: 1 }, { opacity: 0.3 }], { duration: 300, fill: 'forwards' })))
   tl.onCancel(() => others.forEach((el) => el.getAnimations?.().forEach((a) => a.cancel())))
-  const gap = 64, n = cards.length
+  const gap = 64 * scale, n = cards.length
   cards.forEach((card, i) => tl.at(start + 250 + i * 400, () => {
     const clone = lift(tl, card, ms - (start + 250 + i * 400))
     const to = { x: center.x + (i - (n - 1) / 2) * gap, y: center.y }
-    fly(clone, to, 58 / clone.from.w, (i - (n - 1) / 2) * 4, 320)
+    fly(clone, to, (58 * scale) / clone.from.w, (i - (n - 1) / 2) * 4, 320)
     tl.at(start + 250 + i * 400 + 320, () => {
       const big = i === n - 1
       ring(tl, to, big ? 3.6 : 1.8 + i * 0.4, big ? 5 : 3)
@@ -146,13 +158,13 @@ export function slams(tl: Timeline, cards: Element[], others: Element[], center:
 }
 
 /** Rung 4: the five cards run to the middle in a cascade, and a giant suit (flush) lights behind. */
-export function cascade(tl: Timeline, cards: Element[], others: Element[], center: Point, glyph: string | null, start: number, ms: number): number {
+export function cascade(tl: Timeline, cards: Element[], others: Element[], center: Point, glyph: string | null, start: number, ms: number, scale = 1): number {
   tl.at(start, () => others.forEach((el) => el.animate?.([{ opacity: 1 }, { opacity: 0.3 }], { duration: 300, fill: 'forwards' })))
   tl.onCancel(() => others.forEach((el) => el.getAnimations?.().forEach((a) => a.cancel())))
   cards.forEach((card, i) => tl.at(start + 250 + i * 110, () => {
     const clone = lift(tl, card, ms - (start + 250 + i * 110))
-    const to = { x: center.x + (i - 2) * 50, y: center.y - (glyph ? 0 : (i - 2) * 6) } // a straight climbs like a staircase
-    fly(clone, to, 50 / clone.from.w, (i - 2) * 3, 300, 40)
+    const to = { x: center.x + (i - 2) * 50 * scale, y: center.y - (glyph ? 0 : (i - 2) * 6 * scale) } // a straight climbs like a staircase
+    fly(clone, to, (50 * scale) / clone.from.w, (i - 2) * 3, 300, 40)
     tl.at(start + 250 + i * 110 + 300, () => { ring(tl, to, 1.4, 2); sparks(tl, to, 8, 50); tick(i * 2, 9) })
   }))
   const done = start + 250 + 4 * 110 + 340
@@ -170,15 +182,15 @@ export function cascade(tl: Timeline, cards: Element[], others: Element[], cente
 }
 
 /** Rungs 5 and 6: the five cards fly into a fan over the board, glowing. */
-export function cardFan(tl: Timeline, cards: Element[], others: Element[], center: Point, stage: Element | null, top: boolean, start: number, ms: number): number {
+export function cardFan(tl: Timeline, cards: Element[], others: Element[], center: Point, stage: Element | null, top: boolean, start: number, ms: number, scale = 1): number {
   tl.at(start, () => others.forEach((el) => el.animate?.([{ opacity: 1 }, { opacity: 0.3 }], { duration: 300, fill: 'forwards' })))
   tl.onCancel(() => others.forEach((el) => el.getAnimations?.().forEach((a) => a.cancel())))
-  const angles = [-30, -15, 0, 15, 30], radius = 112, pivot = { x: center.x, y: center.y + 96 }
+  const angles = [-30, -15, 0, 15, 30], radius = 112 * scale, pivot = { x: center.x, y: center.y + 96 * scale }
   cards.forEach((card, i) => tl.at(start + 250 + i * 90, () => {
     const clone = lift(tl, card, ms - (start + 250 + i * 90))
     const a = ((angles[i] ?? 0) * Math.PI) / 180
     const to = { x: pivot.x + Math.sin(a) * radius, y: pivot.y - Math.cos(a) * radius }
-    fly(clone, to, 62 / clone.from.w, angles[i] ?? 0, 420, 70)
+    fly(clone, to, (62 * scale) / clone.from.w, angles[i] ?? 0, 420, 70)
     tl.at(start + 250 + i * 90 + 420, () => {
       tick(i * 2, 9)
       if (clone.wild) sparks(tl, to, 18, 80, MINT)
```

- [ ] **Step 5: Run the tests and the gate.**

```bash
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Expected: all pass.

- [ ] **Step 6: Look at it.**

Win with a high card, a pair, two pairs, a straight and a full house (the reference used a seeded room and the run skill), at 1440 × 900 and 360 × 740. The cards fly above the board without covering my cards, the amount pops where the pot was, and tapping skips.

- [ ] **Step 7: Commit, PR, reviews, merge.**

```bash
git add frontend/src/rewards/PokerRewardLayer.tsx frontend/src/rewards/ladder.test.ts frontend/src/rewards/ladder.ts
git commit -m "feat(rewards): the win ladder plays over the desktop table: the cards fly above the board, the amount pops where the pot was"
git push -u origin feat/table-motion-ladder
gh pr create --base main --title "feat(rewards): the win ladder plays over the desktop table: the cards fly above the board, the amount pops where the pot was" --body-file <body.md>
```

The PR body says in PT-BR what changed and lists the tests, with no AI trace. The code review and the security review go in as PR comments, fixes land on the branch, and once CI is green: `gh pr merge <n> --squash` (without `--delete-branch`).


---

### Task 9: The felt at rest

**Branch:** `feat/table-motion-ambient` · **Owner:** frontend · **PR:** `feat(table): the felt at rest: a drifting lamp, dust in its light, twinkles on the chips, a light along the rim and my cards tilting toward the mouse`

Spec §5. The five loops, the only motion at rest: the lamp drifting on sines of 9, 6.5 and 4.2 s; up to 48 dust motes in its light on a canvas (desktop only); a star every 1.1 to 2.5 s on a chip, the disc or the rim; a light running round the gold rim every 15 s; my cards tilting up to 18° toward a mouse (`pointer: fine` only). None under reduced motion; the loops stop in a hidden tab; never on replays. The twinkles follow the table across the breakpoint (decision 12, RF-1). Two choices keep the loops off the main thread (decision 15): the dust canvas is sized by a `ResizeObserver`, never per frame, and the rim light is a conic gradient turned by `rotate` under a still mask.

**Files:**
- Create: `frontend/src/table/FeltAmbient.tsx`, `frontend/src/table/ambient.ts`
- Modify: `frontend/src/games/poker/DeskTable.tsx`, `frontend/src/games/poker/PokerTable.tsx`, `frontend/src/games/poker/TableCard.tsx`, `frontend/src/index.css`
- Test: `frontend/src/table/ambient.test.tsx`

**Interfaces:**
- Consumes: Tasks 3 and 4.
- Produces: `useTableAmbient(rootRef, { desk, enabled })`, `FeltAmbient({ desk, className })`, the `.felt-lamp`, `.felt-dust`, `.felt-rimlight`, `.tm-twinkle` and `.tc-gloss` styles.

- [ ] **Step 1: Write the failing tests.**

Create `frontend/src/table/ambient.test.tsx` (the whole file):

```tsx
import { render } from '@testing-library/react'
import { gsap } from 'gsap'
import { act, useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setUserReducedMotion } from '../design/motion'
import { useTableAmbient } from './ambient'
import { FeltAmbient } from './FeltAmbient'

function Table({ desk }: { desk: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  useTableAmbient(root, { desk, enabled: true })
  return (
    <div ref={root}>
      <FeltAmbient desk={desk} className="absolute inset-0" />
      <div data-reward="oval" />
      <span data-reward="dealer" />
      <div data-place="felt"><span data-card-key="1:me-0" className="tc"><span className="tc-in" /></span></div>
    </div>
  )
}

// Like PokerTable: crossing the desktop breakpoint draws another table, with another root.
function Swapping({ desk }: { desk: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  useTableAmbient(root, { desk, enabled: true })
  return <div ref={root} key={desk ? 'desk' : 'phone'}><span data-reward="dealer" /></div>
}

describe('the table at rest (spec §5)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    setUserReducedMotion(null)
    document.querySelector('.reward-fx-layer')?.remove()
  })

  it('lights the felt with a lamp and a running rim, and the dust only on the desktop', () => {
    const { container, rerender } = render(<Table desk={false} />)
    expect(container.querySelector('.felt-lamp')).not.toBeNull()
    expect(container.querySelector('.felt-rimlight')).not.toBeNull()
    expect(container.querySelector('canvas')).toBeNull()
    rerender(<Table desk />)
    expect(container.querySelector('canvas')).not.toBeNull()
  })

  it('draws the dust every frame without measuring its canvas every frame', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    const pen = { clearRect: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), fillStyle: '' }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(pen as unknown as CanvasRenderingContext2D)
    const measured = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
    render(<Table desk />)
    for (let i = 0; i < 30; i++) frames.shift()?.(i * 16)
    expect(pen.clearRect).toHaveBeenCalledTimes(30)
    expect(measured.mock.calls.length).toBeLessThanOrEqual(1) // a layout read per frame would cost a forced layout each time
  })

  it('twinkles now and then on the chips, the disc or the rim', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0) // the first star after 1.1 s, on the disc (there are no chips)
    render(<Table desk />)
    act(() => vi.advanceTimersByTime(1150))
    expect(document.querySelectorAll('.reward-fx-layer .tm-twinkle')).toHaveLength(1)
    act(() => vi.advanceTimersByTime(700))
    expect(document.querySelectorAll('.reward-fx-layer .tm-twinkle')).toHaveLength(0)
    vi.restoreAllMocks()
  })

  it('lets no star twinkle in a hidden tab', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    render(<Table desk />)
    act(() => vi.advanceTimersByTime(6000))
    expect(document.querySelectorAll('.reward-fx-layer .tm-twinkle')).toHaveLength(0)
    vi.restoreAllMocks()
  })

  it('tilts my cards toward the mouse on the desktop', () => {
    const { container } = render(<Table desk />)
    container.firstElementChild!.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 10, bubbles: true }))
    const card = container.querySelector<HTMLElement>('[data-card-key="1:me-0"]')!
    expect(card.style.getPropertyValue('--go')).toBe('1')
  })

  it('keeps still under reduced motion', () => {
    setUserReducedMotion(true)
    const { container } = render(<Table desk />)
    act(() => vi.advanceTimersByTime(6000))
    expect(document.querySelectorAll('.reward-fx-layer .tm-twinkle')).toHaveLength(0)
    container.firstElementChild!.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 10, bubbles: true }))
    expect(container.querySelector<HTMLElement>('[data-card-key="1:me-0"]')!.style.getPropertyValue('--go')).toBe('')
  })

  it('follows the table to its new root when the window crosses the desktop breakpoint', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0) // the first star after 1.1 s, on the disc, 4 px up and left
    const { container, rerender } = render(<Swapping desk={false} />)
    rerender(<Swapping desk />)
    const disc = container.querySelector('[data-reward="dealer"]')!
    disc.getBoundingClientRect = () => ({ left: 500, top: 300, width: 20, height: 20 }) as DOMRect
    act(() => vi.advanceTimersByTime(1150))
    const stars = document.querySelectorAll('.reward-fx-layer .tm-twinkle')
    expect(stars).toHaveLength(1)
    expect(gsap.getProperty(stars[0]!, 'x')).toBe(506)
    vi.restoreAllMocks()
  })
})
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd frontend && npx vitest run src/table/ambient.test.tsx
```

Expected: `ambient.test.tsx` fails to import `./ambient`.

- [ ] **Step 3: Create `frontend/src/table/FeltAmbient.tsx`.**

Create `frontend/src/table/FeltAmbient.tsx` (the whole file):

```tsx
import { useEffect, useRef } from 'react'
import { cx } from '../design/cx'
import { prefersReducedMotion } from '../design/motion'

/** Dust in the lamp's light: at most 48 motes, desktop only (spec §5). */
function Dust() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    const g = el?.getContext('2d')
    if (!el || !g || prefersReducedMotion()) return
    const motes = Array.from({ length: 48 }, () => ({
      x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.3, vx: (Math.random() * 2 - 1) * 0.0004, vy: -0.0002 - Math.random() * 0.0005, ph: Math.random() * 6.28,
    }))
    // Sized when the felt changes size, never per frame: reading the layout and resetting the
    // canvas each frame cost a forced layout and a new bitmap 60 times a second.
    let w = 0, h = 0
    const fit = () => {
      w = el.width = el.clientWidth
      h = el.height = el.clientHeight
    }
    fit()
    const resize = new ResizeObserver(fit)
    resize.observe(el)
    let frame = 0
    const draw = (t: number) => {
      frame = requestAnimationFrame(draw)
      g.clearRect(0, 0, w, h)
      for (const m of motes) {
        m.x += m.vx
        m.y += m.vy
        if (m.y < -0.05) { m.y = 1.05; m.x = Math.random() }
        if (m.x < -0.05) m.x = 1.05
        if (m.x > 1.05) m.x = -0.05
        // Brighter in the lamp's pool, near the top middle of the felt.
        const near = Math.max(0, 0.42 - Math.hypot((m.x - 0.5) * 1.3, (m.y - 0.3) * 1.1))
        const a = near * 0.8 * (0.6 + 0.4 * Math.sin(t * 0.0012 + m.ph))
        if (a <= 0.01) continue
        g.fillStyle = `rgba(255,240,205,${a.toFixed(3)})`
        g.beginPath()
        g.arc(m.x * w, m.y * h, m.r, 0, 6.283)
        g.fill()
      }
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
    }
  }, [])
  return <canvas ref={canvas} className="absolute inset-0 size-full" />
}

/**
 * The felt at rest (spec §5): a warm lamp drifting over it, a light running along its gold rim, and
 * on the desktop dust in the lamp's light. Laid over the felt, the same shape; reduced motion stills
 * the CSS loops (index.css) and never starts the dust.
 */
export function FeltAmbient({ desk, className }: { desk: boolean; className: string }) {
  return (
    <div aria-hidden className={cx('felt-ambient pointer-events-none', className)}>
      <div className="felt-light">
        <div className="felt-lamp" />
        {desk && <Dust />}
      </div>
      <div className="felt-rimlight" />
    </div>
  )
}
```

- [ ] **Step 4: Create `frontend/src/table/ambient.ts`.**

Create `frontend/src/table/ambient.ts` (the whole file):

```ts
import { gsap } from 'gsap'
import { type RefObject, useEffect } from 'react'
import { prefersReducedMotion } from '../design/motion'
import { Timeline } from '../rewards/effects'
import { type Point, spawn } from './fx'

/** Somewhere that can catch the light: a chip of the pot or of a bet, the dealer's disc, or a point of the rim. */
function twinkleSpot(root: Element): Point | null {
  const chips = [...root.querySelectorAll('[data-reward="pile"] [data-chip], [data-bet-key] [data-chip]')]
  const disc = root.querySelector('[data-reward="dealer"]')
  const felt = root.querySelector('[data-reward="oval"]')
  const roll = Math.random()
  const pick = roll < 0.5 && chips.length > 0 ? chips[Math.floor(Math.random() * chips.length)]! : roll < 0.65 ? disc : null
  if (pick) {
    const r = pick.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }
  if (!felt) return null
  const r = felt.getBoundingClientRect(), a = Math.random() * Math.PI * 2
  return { x: r.left + r.width / 2 + Math.cos(a) * r.width / 2, y: r.top + r.height / 2 + Math.sin(a) * r.height / 2 }
}

/**
 * The live table at rest (spec §5): a star twinkles every 1.1 to 2.5 s on a chip, the disc or the
 * rim, and on the desktop my cards tilt toward the mouse with a gloss. Nothing under reduced motion.
 */
export function useTableAmbient(rootRef: RefObject<HTMLElement | null>, opts: { desk: boolean; enabled: boolean }): void {
  const { desk, enabled } = opts
  // Both effects follow `desk`: crossing the breakpoint draws another table, with another root.
  useEffect(() => {
    const root = rootRef.current
    if (!enabled || !root || prefersReducedMotion()) return
    const tl = new Timeline()
    const next = () => tl.at(1100 + Math.random() * 1400, () => {
      // A hidden tab twinkles nothing (spec §5); the lamp, the rim and the dust stop on their own there.
      const at = document.hidden ? null : twinkleSpot(root)
      if (at) {
        const star = spawn(tl, 'tm-twinkle', { x: at.x + Math.random() * 8 - 4, y: at.y + Math.random() * 8 - 4 }, 700)
        gsap.fromTo(star, { scale: 0, rotation: 0 }, { scale: 0.7 + Math.random() * 0.45, rotation: 45, duration: 0.32, yoyo: true, repeat: 1, ease: 'sine.inOut' })
      }
      next()
    })
    next()
    return () => tl.cancel()
  }, [rootRef, desk, enabled])

  useEffect(() => {
    const root = rootRef.current
    if (!enabled || !desk || !root || prefersReducedMotion()) return
    const mine = () => [...root.querySelectorAll<HTMLElement>('[data-place="felt"] [data-card-key]')]
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      for (const card of mine()) {
        const r = card.getBoundingClientRect()
        const dx = (e.clientX - (r.left + r.width / 2)) / 240, dy = (e.clientY - (r.top + r.height / 2)) / 170
        const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v))
        gsap.to(card, { rotationY: clamp(dx * 18, 18), rotationX: clamp(-dy * 15, 15), transformPerspective: 700, duration: 0.5, ease: 'power3.out', overwrite: 'auto' })
        card.style.setProperty('--go', '1')
        card.style.setProperty('--gx', `${50 + clamp(dx * 45, 45)}%`)
      }
    }
    const leave = () => {
      for (const card of mine()) {
        gsap.to(card, { rotationX: 0, rotationY: 0, duration: 0.5, overwrite: 'auto' })
        card.style.removeProperty('--go')
      }
    }
    root.addEventListener('pointermove', move)
    root.addEventListener('pointerleave', leave)
    return () => {
      root.removeEventListener('pointermove', move)
      root.removeEventListener('pointerleave', leave)
    }
  }, [rootRef, desk, enabled])
}
```

- [ ] **Step 5: Change `frontend/src/games/poker/DeskTable.tsx`.**

Apply to `frontend/src/games/poker/DeskTable.tsx`:

```diff
diff --git a/frontend/src/games/poker/DeskTable.tsx b/frontend/src/games/poker/DeskTable.tsx
index 2d46f1e..8736e97 100644
--- a/frontend/src/games/poker/DeskTable.tsx
+++ b/frontend/src/games/poker/DeskTable.tsx
@@ -3,6 +3,7 @@ import { BalancePlaque } from '../../design/BalancePlaque'
 import { Countdown } from '../../design/Countdown'
 import { cx } from '../../design/cx'
 import { potLines } from '../../rewards/handLines'
+import { FeltAmbient } from '../../table/FeltAmbient'
 import { DESK, betPoint, buttonPoint, pct, type Pt, seatPoint, spotlightPoint } from '../../table/geometry'
 import { ChaosCartouche } from '../blackjack/ChaosCartouche'
 import { ActionBar } from './ActionBar'
@@ -67,6 +68,7 @@ export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d, r
       <div className="desk-stage relative isolate mx-auto flex w-full flex-col gap-[18px]">
         <div data-reward="stage" className="relative aspect-[30/17] w-full">
           <div aria-hidden data-reward="oval" className="desk-felt felt-rail absolute left-[4.1667%] top-[10.2941%] h-[82.3529%] w-[91.6667%]" />
+          {rewards && <FeltAmbient desk className="left-[4.1667%] top-[10.2941%] h-[82.3529%] w-[91.6667%]" />}
           {order.map((seat, i) => (
             <span key={seat} aria-hidden className={cx('turn-spot h-[190px] w-[380px]', !staging && view.to_act === seat && 'on')} style={at(spotlightPoint(i, n))} />
           ))}
```

- [ ] **Step 6: Change `frontend/src/games/poker/PokerTable.tsx`.**

Apply to `frontend/src/games/poker/PokerTable.tsx`:

```diff
diff --git a/frontend/src/games/poker/PokerTable.tsx b/frontend/src/games/poker/PokerTable.tsx
index a9261a3..b52aca9 100644
--- a/frontend/src/games/poker/PokerTable.tsx
+++ b/frontend/src/games/poker/PokerTable.tsx
@@ -6,6 +6,8 @@ import { cx } from '../../design/cx'
 import { DESKTOP, useMedia } from '../../design/useMedia'
 import type { ActionPayload, PokerView } from '../../net/protocol'
 import { potLines } from '../../rewards/handLines'
+import { useTableAmbient } from '../../table/ambient'
+import { FeltAmbient } from '../../table/FeltAmbient'
 import { useTableMotion } from '../../table/useTableMotion'
 import { ChaosCartouche } from '../blackjack/ChaosCartouche'
 import { ActionBar } from './ActionBar'
@@ -39,6 +41,7 @@ export function PokerTable(props: PokerTableProps) {
   const live = useRef<HTMLParagraphElement>(null)
   // The motion layer plays on the live table only (it comes with the reward layer); replays stay still.
   useTableMotion(root, live, props.view, { enabled: props.rewards !== undefined, staging: d.staging, names: props.names })
+  useTableAmbient(root, { desk: desktop, enabled: props.rewards !== undefined })
   return (
     <>
       {desktop ? <DeskTable {...props} d={d} rootRef={root} /> : <PhoneTable {...props} d={d} rootRef={root} />}
@@ -79,6 +82,7 @@ function PhoneTable({ view, onAction, deadlines = {}, rewards, names, d, rootRef
         {/* The oval: plates on the rim, my bet on the felt, the board and the pot in the middle. */}
         <div className="relative isolate mx-auto aspect-[4/5] w-full max-w-[34rem] sm:aspect-[7/5]">
           <div aria-hidden data-reward="oval" className="felt-rail absolute inset-x-[6%] inset-y-[9%] rounded-[50%/46%] border-2 border-gold bg-[radial-gradient(80%_70%_at_50%_30%,var(--color-felt),var(--color-felt-edge)_80%)] shadow-[inset_0_0_0_5px_var(--color-felt-edge),inset_0_0_0_6px_rgb(212_175_55/0.35),0_18px_30px_-18px_#000]" />
+          {rewards && <FeltAmbient desk={false} className="inset-x-[6%] inset-y-[9%] rounded-[50%/46%]" />}
           {order.map((seat, k) => (
             <span key={`spot-${seat}`} aria-hidden className={cx('turn-spot h-[100px] w-[200px]', !d.staging && view.to_act === seat && 'on')}
               style={at(feltSpot(rimSpot(k, order.length), 0.3))} />
```

- [ ] **Step 7: Change `frontend/src/games/poker/TableCard.tsx`.**

Apply to `frontend/src/games/poker/TableCard.tsx`:

```diff
diff --git a/frontend/src/games/poker/TableCard.tsx b/frontend/src/games/poker/TableCard.tsx
index dbb0f7d..3171373 100644
--- a/frontend/src/games/poker/TableCard.tsx
+++ b/frontend/src/games/poker/TableCard.tsx
@@ -27,6 +27,7 @@ export function TableCard({ motionKey, card, size, wild = false, className, styl
           <span className="tc-front relative block">
             <PlayingCard card={card} size={size} wild={wild} entrance={false} />
             <span aria-hidden className="tc-shine"><i /></span>
+            <span aria-hidden className="tc-gloss" />
           </span>
         )}
         <span className={cx('tc-back block', card !== null && 'absolute inset-0')} aria-hidden={down ? undefined : true}>
```

- [ ] **Step 8: Change `frontend/src/index.css`.**

Apply to `frontend/src/index.css`:

```diff
diff --git a/frontend/src/index.css b/frontend/src/index.css
index af15655..8bb40ec 100644
--- a/frontend/src/index.css
+++ b/frontend/src/index.css
@@ -566,3 +566,82 @@
   border-radius: 5px;
   border: 1px solid var(--color-gold);
 }
+/* The felt at rest (spec §5): a lamp drifting, a light along the rim, dust (table/FeltAmbient). */
+.felt-light {
+  position: absolute;
+  inset: 0;
+  overflow: hidden;
+  border-radius: inherit;
+}
+.felt-ambient {
+  position: absolute;
+  border-radius: 50%;
+}
+.felt-lamp {
+  position: absolute;
+  left: 12%;
+  top: -20%;
+  width: 76%;
+  height: 100%;
+  border-radius: 50%;
+  mix-blend-mode: screen;
+  background: radial-gradient(closest-side, rgb(255 236 190 / 0.24), rgb(255 236 190 / 0.08) 55%, transparent);
+  animation: felt-lamp 14s ease-in-out infinite;
+}
+@keyframes felt-lamp {
+  0%, 100% { translate: -46px -10px; opacity: 0.9; }
+  33% { translate: 20px 14px; opacity: 0.65; }
+  66% { translate: 46px -4px; opacity: 0.85; }
+}
+/* The rim light: the ring is a still mask, and the light under it turns with a transform, so the
+   compositor moves it (an animated gradient angle would repaint the whole ring on every frame). */
+.felt-rimlight {
+  position: absolute;
+  inset: -1px;
+  border-radius: inherit;
+  padding: 3px;
+  opacity: 0.85;
+  overflow: hidden;
+  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
+  -webkit-mask-composite: xor;
+  mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
+  mask-composite: exclude;
+}
+.felt-rimlight::before {
+  content: "";
+  position: absolute;
+  left: 50%;
+  top: 50%;
+  width: 120%;
+  aspect-ratio: 1;
+  translate: -50% -50%;
+  background: conic-gradient(transparent 0deg 300deg, rgb(255 244 205 / 0.95) 336deg, transparent 360deg);
+  animation: felt-rim 15s linear infinite;
+}
+@keyframes felt-rim {
+  to { rotate: 360deg; }
+}
+.tm-twinkle {
+  width: 18px;
+  height: 18px;
+  background: #fff6d6;
+  clip-path: polygon(50% 0, 57% 43%, 100% 50%, 57% 57%, 50% 100%, 43% 57%, 0 50%, 43% 43%);
+}
+/* My cards' gloss as they tilt toward the mouse (table/ambient.ts sets --go and --gx). */
+.tc-gloss {
+  position: absolute;
+  inset: 0;
+  border-radius: 6px;
+  pointer-events: none;
+  mix-blend-mode: overlay;
+  opacity: var(--go, 0);
+  transition: opacity 0.4s;
+  background: linear-gradient(110deg, transparent calc(var(--gx, 50%) - 24%), rgb(255 255 255 / 0.75) var(--gx, 50%), transparent calc(var(--gx, 50%) + 24%));
+}
+/* Reduced motion: the lamp and the rim light stand still. */
+@media (prefers-reduced-motion: reduce) {
+  .felt-lamp, .felt-rimlight::before { animation: none !important; }
+}
+:root[data-reduced-motion] .felt-lamp, :root[data-reduced-motion] .felt-rimlight::before {
+  animation: none !important;
+}
```

- [ ] **Step 9: Run the tests and the gate.**

```bash
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Expected: all pass.

- [ ] **Step 10: Look at it.**

Leave the table at rest for a minute at 1440 × 900: the lamp drifts, dust floats in its light, stars twinkle, the rim light runs, my cards follow the mouse. Switch to another tab and back; turn on reduced motion: all of it stops.

- [ ] **Step 11: Commit, PR, reviews, merge.**

```bash
git add frontend/src/games/poker/DeskTable.tsx frontend/src/games/poker/PokerTable.tsx frontend/src/games/poker/TableCard.tsx frontend/src/index.css frontend/src/table/FeltAmbient.tsx frontend/src/table/ambient.test.tsx frontend/src/table/ambient.ts
git commit -m "feat(table): the felt at rest: a drifting lamp, dust in its light, twinkles on the chips, a light along the rim and my cards tilting toward the mouse"
git push -u origin feat/table-motion-ambient
gh pr create --base main --title "feat(table): the felt at rest: a drifting lamp, dust in its light, twinkles on the chips, a light along the rim and my cards tilting toward the mouse" --body-file <body.md>
```

The PR body says in PT-BR what changed and lists the tests, with no AI trace. The code review and the security review go in as PR comments, fixes land on the branch, and once CI is green: `gh pr merge <n> --squash` (without `--delete-branch`).


---

### Task 10: The phone pass, the desktop E2E and DESIGN.md

**Branch:** `feat/table-motion-phone` · **Owner:** frontend; qa-tester (E2E); F2 spec note (lead) · **PR:** `feat(table): the phone pass (360 px, half the particles, pills on screen), an E2E that the desktop table fills the screen, and DESIGN.md for the moving table`

Spec §4.4, §12 and §14. At 360 px nothing the table moves or scales widens the page (the tables clip sideways, the turn lights are clipped, the rail is its own element under the felt so an effect that transforms the felt never paints it over); a phone draws half the particles; a pill at the edge of the screen is nudged in whole. An E2E holds the desktop table to the screen at 1440 × 900 and 1920 × 1080. `DESIGN.md` §5, §6, §7, §9 and §10 and the F2 spec describe the moving table. Then the owner plays a match in the real app (acceptance).

**Files:**
- Modify: `DESIGN.md`, `docs/superpowers/specs/2026-10-02-f2-poker-design.md`, `frontend/src/games/poker/DeskTable.tsx`, `frontend/src/games/poker/PokerTable.tsx`, `frontend/src/index.css`, `frontend/src/table/fx.ts`
- Test: `frontend/e2e/poker-table.spec.ts`, `frontend/src/table/fx.test.ts`

**Interfaces:**
- Consumes: Tasks 2–9.
- Produces: nothing new for code; `many(n)` inside `fx.ts`; `e2e/poker-table.spec.ts`.

- [ ] **Step 1: Write the failing tests.**

Create `frontend/e2e/poker-table.spec.ts` (the whole file):

```ts
import { expect, test } from '@playwright/test'
import { createRoom, signInAsGuest } from './fixtures'

test('the desktop poker table fills the screen, with its bar under it and nothing to scroll', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'layout A is the desktop table')
  await page.setViewportSize({ width: 1440, height: 900 })
  await signInAsGuest(page)
  await createRoom(page, { game: 'Poker', seats: 6, mode: 'Desligadas' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByText(/^Mão 1 de/)).toBeVisible()

  for (const [width, height] of [[1440, 900], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('[data-layout="wide"]')).toBeVisible()
    const oval = (await page.locator('[data-reward="oval"]').boundingBox())!
    expect(oval.height / height).toBeGreaterThanOrEqual(0.55)
    const page_ = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }))
    expect(page_.w).toBeLessThanOrEqual(width)
    expect(page_.h).toBeLessThanOrEqual(height)
    // My cards lie on the felt, over the oval's lower half; the bar sits under the oval.
    const mine = (await page.locator('[data-place="felt"]').boundingBox())!
    expect(mine.y + mine.height / 2).toBeGreaterThan(oval.y + oval.height / 2)
    const bar = (await page.getByRole('region', { name: 'Seu lugar' }).getByText(/^Sua vez$|^Vez de /).boundingBox())!
    expect(bar.y).toBeGreaterThan(oval.y + oval.height)
  }
})
```

Apply to `frontend/src/table/fx.test.ts`:

```diff
diff --git a/frontend/src/table/fx.test.ts b/frontend/src/table/fx.test.ts
index 790e55c..70ac82f 100644
--- a/frontend/src/table/fx.test.ts
+++ b/frontend/src/table/fx.test.ts
@@ -1,6 +1,7 @@
+import { gsap } from 'gsap'
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
 import { Timeline } from '../rewards/effects'
-import { callout, coins, ghost, spawn } from './fx'
+import { callout, coins, ghost, sparks, spawn } from './fx'
 
 const layer = () => document.querySelector('.reward-fx-layer')!
 
@@ -8,6 +9,8 @@ describe('table fx', () => {
   beforeEach(() => vi.useFakeTimers())
   afterEach(() => {
     vi.useRealTimers()
+    vi.unstubAllGlobals()
+    vi.restoreAllMocks()
     document.body.innerHTML = ''
   })
 
@@ -69,4 +72,27 @@ describe('table fx', () => {
     vi.advanceTimersByTime(900)
     expect(holder.isConnected).toBe(false)
   })
+
+  it('throws half the particles on a phone', () => {
+    const tl = new Timeline()
+    vi.stubGlobal('innerWidth', 1280)
+    sparks(tl, { x: 50, y: 50 }, 10)
+    expect(layer().querySelectorAll('.tm-spark')).toHaveLength(10)
+    tl.cancel()
+    vi.stubGlobal('innerWidth', 360)
+    sparks(tl, { x: 50, y: 50 }, 10)
+    expect(layer().querySelectorAll('.tm-spark')).toHaveLength(5)
+  })
+
+  it('keeps a pill whole on the screen when its seat sits at the edge', () => {
+    vi.stubGlobal('innerWidth', 360)
+    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(120)
+    const tl = new Timeline()
+    const left = callout(tl, { x: 10, y: 50 }, 'Pagou 80', 'plain', 1400, true)
+    const right = callout(tl, { x: 355, y: 50 }, 'Pagou 80', 'plain', 1400, true)
+    const middle = callout(tl, { x: 180, y: 50 }, 'Pagou 80', 'plain', 1400, true)
+    expect(gsap.getProperty(left, 'x')).toBe(66)
+    expect(gsap.getProperty(right, 'x')).toBe(294)
+    expect(gsap.getProperty(middle, 'x')).toBe(180)
+  })
 })
```

- [ ] **Step 2: Run them and watch them fail.**

```bash
cd frontend && npx vitest run src/table/fx.test.ts
```

Expected: `fx.test.ts`: `throws half the particles on a phone` and `keeps a pill whole on the screen when its seat sits at the edge` fail; the other five pass. The E2E runs after the gate.

- [ ] **Step 3: Change `DESIGN.md`.**

Apply to `DESIGN.md`:

```diff
diff --git a/DESIGN.md b/DESIGN.md
index 3a2b20d..d4c455b 100644
--- a/DESIGN.md
+++ b/DESIGN.md
@@ -186,7 +186,8 @@ The grain sits under every plate and is too faint to move these ratios.
   **action bar pinned to the bottom** in thumb reach (`pb-[env(safe-area-inset-bottom)]`).
 - **Touch targets** at least 44 x 44 px (`min-h-11 min-w-11`), at least 8 px apart.
 - **Containers:** `max-w-5xl mx-auto px-4`, kept inside the gold frame. Full-height screens
-  use `min-h-dvh`, never `h-screen`.
+  use `min-h-dvh`, never `h-screen`. The desktop poker table (layout A, §10) widens the column
+  to 90rem from `lg` (`.salle-column` follows `[data-layout="wide"]`).
 - **Grid over flex math.** CSS Grid for seats and menus; no percentage `calc()` widths.
 - **Z-index scale:** room `-z-10`, content 0, sticky action bar `z-10`, reward layer `z-30`,
   chaos announcement `z-40`, victory screen and dialogs `z-50`.
@@ -194,10 +195,13 @@ The grain sits under every plate and is too faint to move these ratios.
 
 ## 6. Motion & Interaction
 
-- **Every animation answers a game event** (bet, card, result, chaos, victory) or a tap.
-  Nothing loops at rest: no breathing seats, no pulsing glows, no turning background.
-- **Engine:** Motion (`motion/react`) for component motion; the reward layer drives the DOM
-  hooks with WAAPI (`Element.animate`). Animate only `transform`, `opacity` and `filter`.
+- **Every animation answers a game event** (bet, card, result, chaos, victory) or a tap. At
+  rest only the five loops of the live poker table move (§10, "At rest"): the lamp, the dust,
+  the twinkles, the rim light and my cards tilting toward the mouse. They stop under reduced
+  motion and never appear on replays. No breathing seats, no pulsing glows elsewhere.
+- **Engine:** Motion (`motion/react`) for component springs; GSAP (`frontend/src/table/`) for
+  the poker table's motion; the reward layer's stagings keep WAAPI (`Element.animate`). Animate
+  only `transform`, `opacity` and `filter`.
 - **Springs** (`design/motion.ts`): `snap` for cards and chips, `pop` for number bumps. CSS
   transitions use `ease-snappy` (`cubic-bezier(0.16, 1, 0.3, 1)`).
 - **Round outcome** (2 to 4.5 s): the dealer's hole card flips, the dealer draws card by
@@ -248,12 +252,16 @@ The grain sits under every plate and is too faint to move these ratios.
   final value. Components read `usePrefersReducedMotion()`; the app shell sets
   `<html data-reduced-motion>` so the global CSS collapse applies too.
 - **Timers:** the decision countdown is a pill with seconds left; under 5 s it turns
-  `danger`. No ticking sound.
+  `danger`. On the poker table a gold ring drains around the plate whose turn it is; in the
+  last 5 s it turns `danger` and the plate trembles once a second with a short tick.
 
 ## 7. Sound
 
-- Small synthesized effects (`audio/sfx.ts`: card, chips, chaos, win, lose, click, and the
-  reward ticks, chord and clink). CC0 samples replace them in F6. No music.
+- Cards and chips are recorded: Kenney's Casino Audio (CC0) in `frontend/public/sfx` as MP3
+  (`sample()`: shuffle, slide, place, shove, fan, lay, collide, stack, handle). Each family has
+  a few takes, one drawn at random with its speed varied by up to 6%, at most once every 38 ms.
+- Small synthesized effects for the rest (`audio/sfx.ts`: chaos, win, lose, click, the knock
+  of a check, the clock's tick, and the reward ticks, chord, thump and boom). No music.
 - Nothing plays before the first user gesture (`unlockAudio()`), volume 0 to 1 plus mute,
   both stored in the profile.
 
@@ -268,12 +276,13 @@ The grain sits under every plate and is too faint to move these ratios.
 
 ## 9. Anti-Patterns (Banned)
 
-- A moving background, a CRT film, neon outer glows, anything that loops at rest.
+- A moving background, a CRT film, neon outer glows, anything that loops at rest (except the
+  poker table's five, §10).
 - Mint or ultraviolet on anything that is not chaos. Black + `#ffc000` on anything that is
   not victory, boss or ascension.
 - Fan ornaments on the points of the chaos cartouche.
 - Soft blurred drop shadows on plates, glassmorphism, `backdrop-blur` on scrolling content.
-  Gradients only where the material has them (gold leaf, felt, chips).
+  Gradients only where the material has them (gold leaf, felt, chips, the table's lacquer rail).
 - Inter, gradient text, Limelight for paragraphs.
 - Emoji in the interface (suits are typographic glyphs, not emoji).
 - Em dashes in interface copy; generic filler copy ("Unleash", "Seamless").
@@ -285,22 +294,39 @@ The grain sits under every plate and is too faint to move these ratios.
 
 ## 10. Mesa de poker
 
-Approved on 07/10/2026 from the detailed mockup (spec F2 §7.1). Code: `frontend/src/games/poker/`.
-
-- **Layout.** You sit at the bottom without a plate; the others follow clockwise on the rim of
-  the oval. Phone: the oval is 4:5 inside the content column; from `sm` 7:5. From `lg` the page
-  has two columns, `[1fr 20rem]`: the table grows (5:4) and your seat becomes a side column that
-  sticks to the top.
+Approved on 07/10/2026 from the detailed mockup (spec F2 §7.1); the desktop layout, the motion
+and the rest on 07/10/2026 too (spec "Mesa de poker: espaço, movimento e vitórias"). Code:
+`frontend/src/games/poker/` and `frontend/src/table/`.
+
+- **Layout.** You sit at the bottom; the others follow clockwise on the rim of the oval. Phone:
+  the oval is 4:5 inside the content column, 7:5 from `sm`, your seat in the bar pinned to the
+  bottom. From `lg`, **layout A "Palco"** (`DeskTable`): the table box is 30:17, as large as the
+  screen allows under the header and over the bar, never narrower than 58rem; your cards (84 ×
+  118) lie on the felt at the bottom with your hand's name to their left and your chaos cards to
+  their right; every action is on one bar under the table (balance, turn, Desistir, Pagar,
+  Aumentar para X in one tap, and from `xl` the presets). Positions come from
+  `table/geometry.ts`, in pixels of a 1200 × 680 box.
+- **The rail.** A lacquered bordeaux rail (24 px on the desktop, 10 px on a phone) runs around
+  the felt with a gold rule; it is its own element under the felt.
+- **On the desktop felt** (`FeltPieces`): each bet lies as a stack of clay chips (columns of 7,
+  from 1 to 14 chips by the bet in big blinds) with its amount; the pot is a pile of what is
+  already in the middle, with "Pote X" (every chip in) beside it; the deck sits left of the board
+  with the burned cards by it; the dealer's ivory disc lies in front of the button's seat and
+  slides on each hand (the D badge stays on a phone, and for screen readers on the desktop).
 - **Your seat bar** ("Seu lugar"): your cards, the name of your hand ("(invertida)" in mint when
   Mão invertida is on), your turn with the countdown, the balance plaque, the actions and your
   chaos hand. On a phone it is pinned to the bottom, so your cards stay visible on your turn;
-  nothing about you lives under the oval.
-- **The plate** (`SeatPlaque`), 88 px on a phone and 112 px from `sm`:
+  nothing about you lives under the oval. On the desktop your cards lie on the felt and the rest
+  is the bar under the table; while a finished hand is staged on the felt, your live hand waits
+  in the bar.
+- **The plate** (`SeatPlaque`), 88 px on a phone, 112 px from `sm`, 124 px on the desktop table:
   - two face-down cards peek from behind its top edge (24 × 34 on a phone, 40 × 56 from `sm`);
   - name, then chips or the status: Desistiu and Fora in `ivory-dim`, **All-in in Limelight
     `gold-light`** (the most dramatic state on the table);
-  - on its turn, a `gold-light` border and the countdown;
-  - **the bet hangs under the plate in a pill** (a chip and the amount on `felt-edge`), and **D,
+  - on its turn, a `gold-light` border, the countdown and the draining ring, with a light on the
+    felt in front of it;
+  - on a phone **the bet hangs under the plate in a pill** (a chip and the amount on `felt-edge`; on the
+    desktop it lies on the felt as a stack), and **D,
     SB or BB sits in a badge on its top-right corner** (D ivory, the blinds lacquer with a gold
     rule). On a 304 px table no spot on the felt clears both the plates and the board, so only
     your own bet and marker lie on the felt, in front of you;
@@ -308,7 +334,7 @@ Approved on 07/10/2026 from the detailed mockup (spec F2 §7.1). Code: `frontend
     moves;
   - Carta espiã: the spy sees the spied card face up behind the plate with the chaos ring and the
     pill "você espiou"; everyone else sees "X espiou Y" on the target.
-- **Board and pot.** Five positions, 40 × 56 on a phone and 56 × 80 from `lg`. The wild card
+- **Board and pot.** Five positions, 40 × 56 on a phone and 72 × 100 on the desktop table. The wild card
   wears the chaos ring with "curinga" in mint under it, once it is dealt. Under the board, the
   pot plaque in Limelight with each side pot in `ivory-dim`.
 - **The action bar.** On a phone Desistir, Pagar and Aumentar share one row of `tight` buttons;
@@ -316,6 +342,37 @@ Approved on 07/10/2026 from the detailed mockup (spec F2 §7.1). Code: `frontend
   opens the sizing (½ pote, Pote, All-in, the amount, the slider, then Voltar and "Aumentar para
   X"), so a raise takes two taps and a stray tap never raises. From `lg` everything is visible
   at once and a raise is one tap. Accessible names stay whole ("Pagar 80", "Aumentar para 160").
+- **Table cards** (`TableCard`) have both faces; which one shows follows the angle of the turn
+  (`tc-down`), never `backface-visibility`, so a browser that flattens 3D still shows the back.
+- **Motion** (`table/`): after every render the table is read from its data hooks
+  (`data-card-key`, `data-bet-key`, `data-reward="pile"`, the disc) and the difference is
+  played; React always draws the final state. Each action plays as its view arrives; a street
+  waits for the chips in flight, gathers, then deals; a new hand waits for the staging.
+
+  | Event | Motion |
+  |---|---|
+  | New hand | the old cards back to the deck, the disc slides, the deck riffles twice |
+  | Deal | each card spins off the deck to its place, 92 ms apart from the small blind; mine turn up last, with a gold shine |
+  | Check | the plate dips twice with two ripples and two knocks |
+  | Call | 2 to 4 chips arc onto the stack, which takes each one as it lands; a light on the felt |
+  | Bet, raise | more chips, a higher arc, the amount slams (54 px) and shrinks into its pill, a gold ring, sparks, the plate flares |
+  | Pot-sized or more | all that, 76 px, plus a camera punch, a 7 px quake, a vignette and a low thump |
+  | Fold | the cards lift and are thrown spinning to the middle, kick up felt dust, skid and fade; mine turn down first |
+  | Time out | the ring goes red, the plate trembles each second; at zero the fold with "Tempo esgotado" |
+  | Street | the bets swirl into the pot, the pile grows; a burn, then the flop lands stacked, fans and turns one by one |
+  | River (live) | the camera leans in, the edges darken, two heartbeats, the card peeks and turns with a flash |
+  | Another's win | the pile breaks into chips that fly to the plate, "+X" slams over it, "Ganhou X" |
+
+  A pill over the seat says each action (plain, gold for bets and raises, dim for folds, danger
+  for a time out) and a polite live region says it once. Under reduced motion only the pills
+  and the sounds remain; on a phone the particles halve.
+- **At rest** (the live table only; nothing under reduced motion): a warm lamp drifts over the
+  felt (14 s), a light runs along the gold rim (15 s), a star twinkles every 1.1 to 2.5 s on a
+  chip, the disc or the rim, and on the desktop dust floats in the lamp's light and my cards
+  tilt toward the mouse with a gloss.
+- **My win on the desktop:** the ladder (§6) plays above the board, 1.3 times larger: the cards
+  fly to a row 130 px over it, the name stands between that row and the board, and the amount
+  pops where the pot lies; the chips leave the pot's pile for my balance.
 - **All-in** (spec F2 §7.2; instant, never waits behind a staging, nothing under reduced motion):
   - mine: my chips fly from the balance to the felt in front of me, "All-in" stamps over the middle
     of the table (Limelight, 64 px, the reward-pop gold) with a shockwave, the oval's gold rim flares,
```

- [ ] **Step 4: Change `docs/superpowers/specs/2026-10-02-f2-poker-design.md`.**

Apply to `docs/superpowers/specs/2026-10-02-f2-poker-design.md`:

```diff
diff --git a/docs/superpowers/specs/2026-10-02-f2-poker-design.md b/docs/superpowers/specs/2026-10-02-f2-poker-design.md
index 4a822fc..0e6134c 100644
--- a/docs/superpowers/specs/2026-10-02-f2-poker-design.md
+++ b/docs/superpowers/specs/2026-10-02-f2-poker-design.md
@@ -126,6 +126,8 @@ As cadeiras de bot recebem as personalidades em rodízio (Rocha, Maníaco, Pesca
 ## 7. Frontend
 
 ### 7.1 Mesa oval (Salle Privée)
+> **Atualizado em 08/10/2026:** no desktop vale o layout A da spec `2026-10-07-poker-table-motion-design.md` §3 (a mesa ocupa a tela, minhas cartas no feltro, uma barra de ações embaixo).
+
 - Você sempre embaixo; os demais em sentido horário pela borda da mesa oval. No desktop a mesa cresce e as plaquinhas ficam maiores.
 - **Cada cadeira:**
   - nome, fichas e status (Desistiu, All-in ou o cronômetro na vez);
@@ -169,7 +171,7 @@ As cadeiras de bot recebem as personalidades em rodízio (Rocha, Maníaco, Pesca
   | 6 | straight flush ou quina | tudo do 5, mais a sala escurecendo, raios girando e cada letra caindo com um tranco |
 
   **Dobrar o meu stack ou eliminar alguém sobe um degrau** (até o 6) e carimba a faixa "Dobrou!" ou "Eliminou X" no fim. Com movimento reduzido, só o nome e o valor aparecem, e o saldo mostra o valor final.
-- **Instantâneos:** clique de fichas ao apostar, som suave ao desistir. **All-in** (mockup aprovado em 07/10/2026), sem travar a mesa:
+- **Instantâneos** (desde 08/10/2026, cada ação da mesa tem a coreografia da spec `2026-10-07-poker-table-motion-design.md` §4, e mãos que terminam juntas chegam em `recent_hands` e são todas encenadas): clique de fichas ao apostar, som suave ao desistir. **All-in** (mockup aprovado em 07/10/2026), sem travar a mesa:
   - **o meu:** o saldo zera e as fichas deslizam para o feltro na minha frente; "All-in" carimba no meio da mesa com onda de choque, a borda dourada acende e a tela dá um tranco grave; a barra mostra "All-in" no lugar do saldo;
   - **o de outro:** a plaquinha vira "All-in" em dourado e solta um carimbo menor com faíscas; se a decisão é minha, o botão Pagar pulsa com o valor novo;
   - **all-in pago, a mesa corre:** na encenação, as cartas de quem está all-in viram **antes** da mesa correr; cada carta que falta desce virada, balança e só então vira (o river demora mais), num batimento grave que acelera; os nomes das mãos só aparecem com a mesa completa.
```

- [ ] **Step 5: Change `frontend/src/games/poker/DeskTable.tsx`.**

Apply to `frontend/src/games/poker/DeskTable.tsx`:

```diff
diff --git a/frontend/src/games/poker/DeskTable.tsx b/frontend/src/games/poker/DeskTable.tsx
index 8736e97..be0f5ed 100644
--- a/frontend/src/games/poker/DeskTable.tsx
+++ b/frontend/src/games/poker/DeskTable.tsx
@@ -45,7 +45,7 @@ export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d, r
   const status = myTurn ? t('blackjack.yourTurn') : view.to_act !== null ? t('blackjack.waitingFor', { name: name(view.to_act) }) : null
 
   return (
-    <div ref={rootRef} data-reward="table" data-hand={hand} data-layout="wide" className="flex flex-col gap-3">
+    <div ref={rootRef} data-reward="table" data-hand={hand} data-layout="wide" className="flex flex-col gap-3 overflow-x-clip">
       <div className="flex min-h-11 items-center justify-between gap-6 px-1">
         <p className="flex items-center gap-3 text-sm font-semibold">
           <span>{view.hand_limit ? t('poker.handOf', { hand: view.hand, total: view.hand_limit }) : t('poker.hand', { hand: view.hand })}</span>
@@ -67,8 +67,9 @@ export function DeskTable({ view, names, onAction, deadlines = {}, rewards, d, r
       {/* The table box (1200 x 680 in the mockup), as large as the screen allows; the bar sits under it. */}
       <div className="desk-stage relative isolate mx-auto flex w-full flex-col gap-[18px]">
         <div data-reward="stage" className="relative aspect-[30/17] w-full">
-          <div aria-hidden data-reward="oval" className="desk-felt felt-rail absolute left-[4.1667%] top-[10.2941%] h-[82.3529%] w-[91.6667%]" />
-          {rewards && <FeltAmbient desk className="left-[4.1667%] top-[10.2941%] h-[82.3529%] w-[91.6667%]" />}
+          <div aria-hidden className="felt-rail inset-x-[4.1667%] bottom-[7.3529%] top-[10.2941%] rounded-[50%] [--rail:24px]" />
+          <div aria-hidden data-reward="oval" className="desk-felt absolute inset-x-[4.1667%] bottom-[7.3529%] top-[10.2941%]" />
+          {rewards && <FeltAmbient desk className="inset-x-[4.1667%] bottom-[7.3529%] top-[10.2941%]" />}
           {order.map((seat, i) => (
             <span key={seat} aria-hidden className={cx('turn-spot h-[190px] w-[380px]', !staging && view.to_act === seat && 'on')} style={at(spotlightPoint(i, n))} />
           ))}
```

- [ ] **Step 6: Change `frontend/src/games/poker/PokerTable.tsx`.**

Apply to `frontend/src/games/poker/PokerTable.tsx`:

```diff
diff --git a/frontend/src/games/poker/PokerTable.tsx b/frontend/src/games/poker/PokerTable.tsx
index b52aca9..d95a210 100644
--- a/frontend/src/games/poker/PokerTable.tsx
+++ b/frontend/src/games/poker/PokerTable.tsx
@@ -64,7 +64,8 @@ function PhoneTable({ view, onAction, deadlines = {}, rewards, names, d, rootRef
 
   return (
     // minmax(0, 1fr): the column never grows past the page to fit a long name (no side scroll at 360 px).
-    <div ref={rootRef} data-reward="table" data-hand={hand} className="grid grid-cols-[minmax(0,1fr)] gap-3">
+    // overflow-x: clip: nothing the table moves or scales (a camera push, a light) ever widens the page (no side scroll at 360 px).
+    <div ref={rootRef} data-reward="table" data-hand={hand} className="grid grid-cols-[minmax(0,1fr)] gap-3 overflow-x-clip">
       <div data-reward="stage" className="relative flex flex-col gap-2">
         <div className="flex justify-between px-1 text-xs font-semibold sm:text-sm">
           <span>{view.hand_limit ? t('poker.handOf', { hand: view.hand, total: view.hand_limit }) : t('poker.hand', { hand: view.hand })}</span>
@@ -81,12 +82,15 @@ function PhoneTable({ view, onAction, deadlines = {}, rewards, names, d, rootRef
 
         {/* The oval: plates on the rim, my bet on the felt, the board and the pot in the middle. */}
         <div className="relative isolate mx-auto aspect-[4/5] w-full max-w-[34rem] sm:aspect-[7/5]">
-          <div aria-hidden data-reward="oval" className="felt-rail absolute inset-x-[6%] inset-y-[9%] rounded-[50%/46%] border-2 border-gold bg-[radial-gradient(80%_70%_at_50%_30%,var(--color-felt),var(--color-felt-edge)_80%)] shadow-[inset_0_0_0_5px_var(--color-felt-edge),inset_0_0_0_6px_rgb(212_175_55/0.35),0_18px_30px_-18px_#000]" />
+          <div aria-hidden className="felt-rail inset-x-[6%] inset-y-[9%] rounded-[50%/46%]" />
+          <div aria-hidden data-reward="oval" className="absolute inset-x-[6%] inset-y-[9%] rounded-[50%/46%] border-2 border-gold bg-[radial-gradient(80%_70%_at_50%_30%,var(--color-felt),var(--color-felt-edge)_80%)] shadow-[inset_0_0_0_5px_var(--color-felt-edge),inset_0_0_0_6px_rgb(212_175_55/0.35),0_18px_30px_-18px_#000]" />
           {rewards && <FeltAmbient desk={false} className="inset-x-[6%] inset-y-[9%] rounded-[50%/46%]" />}
-          {order.map((seat, k) => (
-            <span key={`spot-${seat}`} aria-hidden className={cx('turn-spot h-[100px] w-[200px]', !d.staging && view.to_act === seat && 'on')}
-              style={at(feltSpot(rimSpot(k, order.length), 0.3))} />
-          ))}
+          <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
+            {order.map((seat, k) => (
+              <span key={`spot-${seat}`} className={cx('turn-spot h-[100px] w-[200px]', !d.staging && view.to_act === seat && 'on')}
+                style={at(feltSpot(rimSpot(k, order.length), 0.3))} />
+            ))}
+          </div>
           {order.map((seat, k) => {
             const spot = rimSpot(k, order.length)
             const data = view.seats[seat]!
```

- [ ] **Step 7: Change `frontend/src/index.css`.**

Apply to `frontend/src/index.css`:

```diff
diff --git a/frontend/src/index.css b/frontend/src/index.css
index 8bb40ec..14941f2 100644
--- a/frontend/src/index.css
+++ b/frontend/src/index.css
@@ -458,7 +458,6 @@
   max-width: max(min(100%, 58rem), min(100%, calc((100dvh - 18rem) * 1.765)));
 }
 .desk-felt {
-  --rail: 24px;
   border-radius: 50%;
   border: 2px solid var(--color-gold);
   background: radial-gradient(75% 70% at 50% 34%, #1a6a48, var(--color-felt) 45%, var(--color-felt-edge) 88%);
@@ -467,13 +466,12 @@
     inset 0 0 0 6px rgb(212 175 55 / 0.35),
     inset 0 0 70px rgb(0 0 0 / 0.5);
 }
-/* The lacquered rail around the felt (both tables): a material, so a gradient is allowed (DESIGN.md §9). */
-.felt-rail::before {
-  content: "";
+/* The lacquered rail around the felt (both tables): a material, so a gradient is allowed (DESIGN.md §9).
+   Its own element under the felt, with the felt's box grown by --rail (a pseudo-element of the felt
+   would paint over it whenever an effect transforms the felt). */
+.felt-rail {
   position: absolute;
-  inset: calc(-1 * var(--rail, 10px));
-  z-index: -1;
-  border-radius: inherit;
+  margin: calc(-1 * var(--rail, 10px));
   border: 1px solid rgb(212 175 55 / 0.55);
   background: linear-gradient(180deg, #5a0f1c, #33070f 45%, #1d0409);
   box-shadow: 0 34px 60px -26px #000, inset 0 2px 0 rgb(255 255 255 / 0.1), inset 0 -4px 10px rgb(0 0 0 / 0.5);
```

- [ ] **Step 8: Change `frontend/src/table/fx.ts`.**

Apply to `frontend/src/table/fx.ts`:

```diff
diff --git a/frontend/src/table/fx.ts b/frontend/src/table/fx.ts
index b9622b4..a0973c8 100644
--- a/frontend/src/table/fx.ts
+++ b/frontend/src/table/fx.ts
@@ -20,6 +20,8 @@ export type TagTone = 'plain' | 'gold' | 'dim' | 'danger' | 'small'
 export const CHIP_COLORS = ['#f3ebd9', '#6b1020', '#14583c']
 const GOLD = ['#f3dd92', '#ffd36b', '#fff6d6', '#d4af37']
 const jitter = (d: number) => (Math.random() * 2 - 1) * d
+/** Half the particles below the desktop (spec §4.4): a phone draws fewer at once. */
+const many = (n: number) => (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerWidth < 1024 ? Math.ceil(n / 2) : n)
 
 export function rectOf(el: Element): Rect {
   const r = el.getBoundingClientRect()
@@ -102,7 +104,7 @@ export function feltFlash(tl: Timeline, at: Point, size = 1): void {
 
 /** Gold sparks thrown up, falling back under gravity. */
 export function sparks(tl: Timeline, at: Point, count: number, power = 1, colors = GOLD): void {
-  for (let i = 0; i < count; i++) {
+  for (let i = 0; i < many(count); i++) {
     const p = spawn(tl, 'tm-spark', at, 1000)
     p.style.background = colors[i % colors.length]!
     gsap.to(p, { duration: 0.55 + Math.random() * 0.4, physics2D: { velocity: (140 + Math.random() * 220) * power, angle: -170 + Math.random() * 160, gravity: 900 },
@@ -112,7 +114,7 @@ export function sparks(tl: Timeline, at: Point, count: number, power = 1, colors
 
 /** A little felt dust where a card lands. */
 export function puff(tl: Timeline, at: Point, count = 8): void {
-  for (let i = 0; i < count; i++) {
+  for (let i = 0; i < many(count); i++) {
     const p = spawn(tl, 'tm-puff', { x: at.x + jitter(16), y: at.y + jitter(3) }, 850)
     const left = Math.random() < 0.5
     gsap.to(p, { duration: 0.45 + Math.random() * 0.35, physics2D: { velocity: 30 + Math.random() * 65, angle: left ? 165 + Math.random() * 40 : -25 + Math.random() * 40, gravity: -30 },
@@ -138,6 +140,9 @@ export function slam(tl: Timeline, at: Point, text: string, size: number, holdMs
 export function callout(tl: Timeline, at: Point, text: string, tone: TagTone, ms: number, still = false): HTMLElement {
   const e = spawn(tl, `tm-tag tm-tag-${tone}`, at, ms + 400)
   e.textContent = text
+  // Kept whole on the screen: a seat at the very edge of a phone gets its pill nudged in.
+  const half = e.offsetWidth / 2
+  if (half > 0 && window.innerWidth > 0) gsap.set(e, { x: Math.max(half + 6, Math.min(window.innerWidth - half - 6, at.x)) })
   if (still) return e
   gsap.timeline()
     .fromTo(e, { scale: 0.3, opacity: 0, y: at.y + 12 }, { scale: 1, opacity: 1, y: at.y, duration: 0.4, ease: 'back.out(2.6)' })
```

- [ ] **Step 9: Run the tests and the gate.**

```bash
cd frontend && npm run lint && npm run typecheck && npm test && npm run build
```

Expected: all pass.

- [ ] **Step 10: Run the E2E against the full stack.**

The way CI does: write the CI `.env` values (see `.github/workflows/e2e.yml`), `docker compose up -d --build --wait`, then `cd frontend && npx playwright test e2e/poker-table.spec.ts e2e/poker.spec.ts`. Against dev servers instead, raise the rate limits first (`CURINGA_GUESTS_PER_HOUR=1000 CURINGA_ROOMS_PER_HOUR=1000 CURINGA_SIGNUPS_PER_HOUR=1000 uv run uvicorn app.main:app`) and run with `E2E_BASE_URL=http://localhost:5173` (`PW_CHANNEL=chrome` if the bundled browser is missing). Expected: `poker-table.spec.ts` passes on `desktop` (skipped on `phone`), `poker.spec.ts` passes on both.

- [ ] **Step 11: Measure a raise (spec §11).**

Build for production, serve it, and run this probe against it. It is a measurement, not a test: save it as `frontend/e2e/perf-probe.tmp.spec.ts`, run it, read the numbers, delete it (never commit it). Add the preview's origin to the API first (`CURINGA_ALLOWED_ORIGINS='["http://localhost:5173","http://localhost:5175","https://localhost"]'`, plus the raised rate limits above).

```bash
cd frontend && npm run build && npx vite preview --port 5175 --strictPort &
E2E_BASE_URL=http://localhost:5175 PW_CHANNEL=chrome npx playwright test e2e/perf-probe.tmp.spec.ts --project=desktop --reporter=list | grep PERF
rm e2e/perf-probe.tmp.spec.ts
```

```ts
import { expect, test } from '@playwright/test'
import { createRoom, signInAsGuest } from './fixtures'

// A measurement, not a test: run it by hand against a production build (spec §11), then delete it.
// The flags put headless Chrome on the machine's GPU; without them it draws in software (SwiftShader).
test.use({ launchOptions: { args: ['--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl-egl'] } })

test('frames and long tasks on the desktop table, at rest and during raises', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'desktop only')
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await signInAsGuest(page)
  await createRoom(page, { game: 'Poker', seats: 6, mode: 'Desligadas' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByText(/^Mão 1 de/)).toBeVisible()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
  // Two seconds of frames: the rate and the worst gap between two frames.
  const frames = () => page.evaluate(() => new Promise<{ fps: number; worst: number }>((done) => {
    const times: number[] = []
    const step = (t: number) => {
      times.push(t)
      if (t - times[0]! < 2000) requestAnimationFrame(step)
      else done({ fps: Math.round((times.length - 1) / ((t - times[0]!) / 1000)), worst: Math.round(Math.max(...times.slice(1).map((x, j) => x - times[j]!))) })
    }
    requestAnimationFrame(step)
  }))
  const measure = async (label: string) => {
    const a = await metrics()
    const f = await frames()
    const b = await metrics()
    const ms = (k: string) => Math.round(((b[k] as number) - (a[k] as number)) * 1000)
    console.log('PERF', label, JSON.stringify({ ...f, mainThread: ms('TaskDuration'), script: ms('ScriptDuration'), layouts: (b.LayoutCount as number) - (a.LayoutCount as number) }))
  }
  await page.evaluate(() => {
    const w = window as unknown as { longs: number[] }
    w.longs = []
    new PerformanceObserver((list) => { for (const e of list.getEntries()) w.longs.push(Math.round(e.duration)) }).observe({ type: 'longtask' })
  })
  // At rest: my turn, once the deal and the bots' actions have played; only the loops and my clock move.
  await expect(page.getByRole('button', { name: /^Aumentar para / })).toBeEnabled({ timeout: 30_000 })
  await page.waitForTimeout(2500)
  await measure('rest')
  let raises = 0
  for (let i = 0; i < 40 && raises < 4; i++) {
    const raise = page.getByRole('button', { name: /^Aumentar para / })
    if (await raise.isEnabled().catch(() => false)) {
      const during = measure(`raise ${++raises}`)
      await raise.click()
      await during
      continue
    }
    for (const name of [/^Pagar [\d.]+$/, /^Passar$/]) {
      const button = page.getByRole('button', { name })
      if (await button.isEnabled().catch(() => false)) {
        await button.click().catch(() => {})
        break
      }
    }
    await page.waitForTimeout(700)
  }
  console.log('PERF long tasks', JSON.stringify(await page.evaluate(() => (window as unknown as { longs: number[] }).longs)))
  expect(raises).toBeGreaterThan(0)
})
```

Expected (decision 15, the reference on an Intel UHD ICL GT1 at 1440 × 900): `rest` near 60 fps with a few layouts; each `raise` between about 33 and 57 fps; long tasks rare and short (0 to 2 per run, about 50 to 60 ms). A long task over 100 ms, or a layout count near one per frame at rest, is a regression to find with a CPU profile (`Profiler.start` / `Profiler.stop` on the same CDP session) before merging.

- [ ] **Step 12: (lead) Real rounds and acceptance.**

With the stack up, the owner plays a full poker match against bots on the desktop and on a phone. Check each criterion of the spec's §15, file anything found as a fix PR through the owner, and leave a short handover in this task's PR thread.

- [ ] **Step 13: Commit, PR, reviews, merge.**

```bash
git add DESIGN.md docs/superpowers/specs/2026-10-02-f2-poker-design.md frontend/e2e/poker-table.spec.ts frontend/src/games/poker/DeskTable.tsx frontend/src/games/poker/PokerTable.tsx frontend/src/index.css frontend/src/table/fx.test.ts frontend/src/table/fx.ts
git commit -m "feat(table): the phone pass (360 px, half the particles, pills on screen), an E2E that the desktop table fills the screen, and DESIGN.md for the moving table"
git push -u origin feat/table-motion-phone
gh pr create --base main --title "feat(table): the phone pass (360 px, half the particles, pills on screen), an E2E that the desktop table fills the screen, and DESIGN.md for the moving table" --body-file <body.md>
```

The PR body says in PT-BR what changed and lists the tests, with no AI trace. The code review and the security review go in as PR comments, fixes land on the branch, and once CI is green: `gh pr merge <n> --squash` (without `--delete-branch`).
