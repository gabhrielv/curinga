/** The server's views, told on the table. Each new view is compared with the last one: the moves
 * made since are played out (travel, capture, slide on the Ice, castling, promotion), then what the
 * boundary brought (terrain opening or melting, pieces held or burnt, the Fog), then the board is
 * made to match the view exactly. Views that arrive during a move wait their turn; a backlog is
 * snapped. The scene never decides a rule: legal moves and every result come from the server. */

import gsap from 'gsap'
import type { ActionPayload, ChessCardsView, ChessColor, ChessMoveView, ChessPlayView, ChessView } from '../../../net/protocol'
import { stagingFor } from '../cards'
import type { Choice } from '../cards/chooser'
import { STAGE_SECONDS } from '../cards/common'
import { bookMoves, chaosKind, chaosNotes, fogged, fullMoves, oppFogged, openingEvents, score, type BookNote } from '../book'
import { clocksNow, runningSide } from '../hud'
import { san } from '../notation'
import { openingFamily } from '../openings'
import { type TableView, tableView } from '../tableView'
import { captureFx, checkHit, promote, type Voice } from './captures'
import { endStamp, mateCeremony } from './ceremony'
import { lightSquares, showChoice } from './choosing'
import { back, type ChessScene } from './Scene'
import { clearMatter, morph, showMatter } from './matter'
import { GROUND, KIND_TYPE, ownType, TYPE_KIND, type Color, type Ground, type LegalMark, type PieceType, type ScenePiece } from './state'
import { burnUp, clearAnnounced, fogIn, fogOut, freeze, landOnLava, markAnnounced, myFog, slideOnIce, terrainClose, terrainOpen, type TerrainVoice } from './terrain'

export interface Words extends Voice, TerrainVoice {
  /** The book's chaos column: "Lava abriu", "Gelo formou", "Névoa", "Carta: Gelo"… */
  event(kind: 'lava' | 'ice' | 'fog', how: 'opened' | 'card' | 'mine'): string
  /** A card played, as the book says it. */
  note(play: ChessPlayView): Omit<BookNote, 'after'>
  /** The word stamped at the end and the result inked in the book. */
  end(reason: string, winner: Color | null, me: Color, moves: number): { stamp: string; why: string }
  mate: string
  moveSaid(color: Color, san: string, mine: boolean): string
}

export interface ControllerOpts {
  scene: ChessScene
  words: Words
  locale: string
  send(action: ActionPayload): void
  /** Asks which piece a pawn becomes; resolves to the server's promotion letter, or null. */
  choosePromotion(options: string[]): Promise<string | null>
  /** The end of the match plays on the table (the victory screen waits for it). */
  staging?(busy: boolean): void
  /** A tap on the piece of this square, that moves nothing there. */
  touched: (square: string) => void
  /** A tap on this square while something is chosen on the board. */
  choose(square: string): void
  /** A card played, in its place among the moves: `standing` while the other side's stands before me and
   * the table waits (`STAGE_SECONDS`, or until `skip`), then once more when it is told. */
  card(play: ChessPlayView, standing: boolean): void
}

interface Step { view: TableView; deadline: number | null }

const colorOf = (c: ChessColor): Color => (c === 'white' ? 'w' : 'b')
const TERRAIN_KINDS = ['lava', 'ice'] as const

export class TableController {
  private readonly s: ChessScene
  private readonly o: ControllerOpts
  private prev: TableView | null = null
  private readonly queue: Step[] = []
  private busy = false
  /** The moves of the view being told have landed: my pieces may be picked up while the rest
   * (a check's stamp, terrain, the Fog) still plays. */
  private settled = true
  private paused = false
  private pausedAt: number | null = null
  private deadline: number | null = null
  private waiting = false // my move went to the server; the table waits for its answer
  /** The history's length when I sent my move: the wait ends when a view goes past it. */
  private sentAt: number | null = null
  /** The piece I dropped on its target (drawn there until the server answers). */
  private dropped: ScenePiece | null = null
  private tl: gsap.core.Timeline | null = null
  /** The other side's card while it stands before me. */
  private stand: gsap.core.Timeline | null = null
  private choice: Choice | null = null
  private held = false // a card I sent has no answer yet

  constructor(opts: ControllerOpts) {
    this.s = opts.scene
    this.o = opts
    this.s.pickable = (p) => this.movesOf(p).length > 0
  }

  /** A new view from the server (with the epoch ms at which the running clock falls). */
  apply(view: ChessView | ChessCardsView, deadline: number | null): void {
    this.queue.push({ view: tableView(view), deadline })
    if (!this.busy) this.next()
  }

  /** The match paused at this epoch ms (null: playing): the running clock stands where it was. */
  setPaused(pausedAt: number | null): void {
    this.paused = pausedAt !== null
    this.pausedAt = pausedAt
    if (this.prev) this.setClocks(this.prev, this.deadline)
    this.refreshPickable()
  }

  /** What is being chosen on the board (null: nothing). Meanwhile a tap chooses, and no piece moves. */
  choose(choice: Choice | null): void {
    this.choice = choice
    this.refreshPickable()
    showChoice(this.s, choice)
    this.relight()
  }

  /** Holds my pieces while a card I sent waits for its answer. */
  hold(on: boolean): void {
    this.held = on
    this.refreshPickable()
  }

  /** The other side's card has stood long enough for me: the table goes on. */
  skip(): void {
    if (this.stand) this.tl?.seek(this.stand.startTime() + this.stand.duration(), false)
  }

  dispose(): void { this.tl?.kill() }

  get view(): ChessView | null { return this.prev }
  get me(): Color { return this.s.me }
  /** My pieces may be picked up now (my turn, the moves told have landed, nothing pending). */
  get canPlay(): boolean {
    const v = this.prev
    return Boolean(v?.you && this.settled && !this.queue.length && !this.waiting && !this.held && !this.choice && !this.paused && v.phase === 'playing' && v.to_act === v.you.seat)
  }

  /* ---------------------------------------------------------------- the queue */
  private next(): void {
    const step = this.queue.shift()
    if (!step) { this.busy = false; this.refreshPickable(); return }
    this.busy = true
    const prev = this.prev
    // after the end nothing moves on the board again (the beaten army stays sand)
    if (prev?.result && step.view.result && !this.structural(prev, step.view)) {
      this.prev = step.view; this.setClocks(step.view, step.deadline); this.answered(step.view)
      this.next()
      return
    }
    // a backlog (a slow tab, a reconnection) is snapped to the newest view
    if (!prev || this.queue.length > 1 || this.structural(prev, step.view)) {
      const last = this.queue.length > 1 ? this.queue.splice(0).pop()! : step
      this.setup(last.view, last.deadline)
      // an end told at once has no scene to wait for: the victory screen may show
      if (last.view.result) this.o.staging?.(false)
      this.busy = false
      this.refreshPickable()
      if (this.queue.length) this.next()
      return
    }
    const ends = Boolean(step.view.result && !prev.result)
    if (ends) this.o.staging?.(true)
    this.settled = false
    const tl = this.transition(prev, step.view, () => { this.prev = step.view; this.settled = true; this.answered(step.view) })
    this.tl = tl
    tl.call(() => {
      this.prev = step.view; this.setClocks(step.view, step.deadline); this.answered(step.view)
      if (ends) this.o.staging?.(false)
      this.next()
    })
    if (tl.duration() === 0) tl.progress(1)
  }

  /** My move is in this view (or the past was rewritten under it): the wait for the server ends. */
  private answered(view: ChessView): void {
    if (this.sentAt !== null && view.history.length !== this.sentAt) { this.waiting = false; this.sentAt = null; this.dropped = null }
  }

  /** A change the table cannot tell move by move: another match, a takeback, a rewritten past. */
  private structural(prev: ChessView, next: ChessView): boolean {
    if (prev.you?.color !== next.you?.color) return true
    if (next.history.length < prev.history.length) return true
    for (let i = 0; i < prev.history.length; i++) {
      const a = prev.history[i]!, b = next.history[i]!
      if (!a.hidden && !b.hidden && (a.from !== b.from || a.lands !== b.lands)) return true
    }
    return next.history.length - prev.history.length > 2
  }

  /* ---------------------------------------------------------------- the whole table at once */
  private setup(view: TableView, deadline: number | null): void {
    const s = this.s, st = s.st
    this.tl?.kill()
    s.orient(view.you ? colorOf(view.you.color) : 'w')
    st.pieces = []; st.lying = []; st.shards = []; st.cracks = []; st.parts = []; st.waves = []; st.piles = []
    st.sel = null; st.legal = []; st.check = null; st.terrain = []; st.lights = []
    clearMatter(s)
    this.placeBoard(view)
    this.placeLying(view)
    // terrain, live and announced; what the cards built; the pieces the Ice holds
    const lay = (names: string[], type: Ground) => { for (const name of names) { const [f, r] = s.drawn(name); st.terrain.push({ f, r, type, p: 1 }) } }
    for (const kind of TERRAIN_KINDS) lay(view.terrain[kind], GROUND[kind])
    for (const [ground, names] of announced(view)) lay(names, ground)
    showMatter(s, null, view)
    for (const name of view.terrain.locked) { const p = s.at(...s.drawn(name)); if (p) { p.frozen = true; p.frost = 1 } }
    for (const b of view.marks.burning) { const p = s.at(...s.drawn(b.square)); if (p) { p.smolder = true; p.burn = 0.1 } }
    st.fog.v = fogged(view) ? 1 : 0
    // the book
    const book = bookMoves(view, this.o.locale)
    st.moves = book.rows; st.hidden = book.hidden
    st.events = view.ten ? this.notes(view) : openingEvents(view).map((e) => ({ after: Math.max(0, st.moves.length - 1), text: this.o.words.event(e.kind, e.how) }))
    st.opening = openingFamily(view.opening?.family, this.o.locale)
    st.result = view.result ? this.resultText(view) : null
    st.ink = 1
    s.drawInk()
    st.last = view.last_move ? [s.drawn(view.last_move[0]), s.drawn(view.last_move[1])] : null
    st.check = view.check ? { ...pair(s.drawn(view.check)), k: 0.55 } : null
    this.prev = view
    this.answered(view)
    showChoice(s, this.choice)
    this.relight()
    this.setClocks(view, deadline)
    st.buttons = view.to_act === null ? { w: 0.11, b: 0.11 } : this.colorOfSeat(view, view.to_act) === 'w' ? { w: 0, b: 0.11 } : { w: 0.11, b: 0 }
    s.leanTo(view.to_act === null ? s.me : this.colorOfSeat(view, view.to_act))
  }

  private placeBoard(view: ChessView): void {
    const s = this.s
    for (let i = 0; i < 64; i++) {
      const ch = view.board[i]!
      if (ch === '.') continue
      const [f, r] = s.V(i % 8, 7 - Math.floor(i / 8))
      s.st.pieces.push(s.makePiece(KIND_TYPE[ch.toLowerCase()]!, ch === ch.toUpperCase() ? 'w' : 'b', f, r))
    }
  }

  /** The captured pieces on the table, exactly as the view counts them. */
  private placeLying(view: ChessView): void {
    const s = this.s
    const want = new Map<string, { count: number; mint: boolean }>()
    view.captured.forEach((list, seat) => {
      const victims: Color = this.colorOfSeat(view, seat) === 'w' ? 'b' : 'w'
      for (const c of list) {
        const key = victims + ':' + c.piece
        const w = want.get(key) ?? { count: 0, mint: false }
        w.count++; w.mint ||= c.burned
        want.set(key, w)
      }
    })
    for (const [key, w] of want) {
      const [color, kind] = key.split(':') as [Color, string]
      const l = s.st.lying.find((g) => g.color === color && TYPE_KIND[g.type] === kind) ?? s.addLying(KIND_TYPE[kind]!, color, true)
      // what is still flying here counts when it lands
      l.count = Math.max(0, w.count - l.pending)
      if (l.count > 0) l.alpha = 1
      l.mint ||= w.mint
    }
    for (const l of s.st.lying) if (!want.has(l.color + ':' + TYPE_KIND[l.type])) { l.count = 0; l.pending = 0 }
    s.st.lying = s.st.lying.filter((l) => l.count > 0 || l.pending > 0)
    s.layoutLying()
  }

  /* ---------------------------------------------------------------- one view after another */
  private transition(prev: TableView, next: TableView, landed: () => void): gsap.core.Timeline {
    const s = this.s, tl = gsap.timeline()
    if (s.st.sel) s.select(null)
    // 1. the moves made since, and the cards played between them
    const plays = next.plays.slice(prev.plays.length)
    for (let i = prev.history.length; i < next.history.length; i++) {
      while (plays[0] && plays[0].ply <= i) this.tell(tl, plays.shift()!, next)
      tl.add(this.playPly(i, next))
    }
    for (const play of plays) this.tell(tl, play, next)
    tl.call(landed)
    // 2. what the boundary brought: terrain, held and burnt pieces, the Fog, the events
    tl.add(this.boundary(prev, next))
    // 3. the board as the view has it (hidden moves, burns, takebacks: whatever was not told)
    tl.call(() => { this.reconcile(prev, next); s.st.opening = openingFamily(next.opening?.family, this.o.locale) || s.st.opening; s.drawInk() })
    // 4. check and the end
    if (next.result && !prev.result) tl.add(this.ending(next), '+=0.3')
    else if (next.check && (next.check !== prev.check || next.history.length !== prev.history.length)) {
      const k = s.at(...s.drawn(next.check))
      if (k) tl.add(checkHit(s, k, k.color !== s.me, this.o.words), '+=0.05')
    } else if (!next.check) tl.call(() => { s.st.check = null })
    return tl
  }

  /** A card played: the other side's stands before me first, and the table waits for it. */
  private tell(tl: gsap.core.Timeline, play: ChessPlayView, view: TableView): void {
    if (play.seat !== null && play.seat !== view.you?.seat) {
      const stand = gsap.timeline()
      stand.call(() => { this.stand = stand; this.o.card(play, true) })
      stand.to({}, { duration: STAGE_SECONDS })
      stand.call(() => { this.stand = null })
      tl.add(stand)
    }
    tl.call(() => {
      this.o.card(play, false)
      this.s.st.events = this.notes(view).slice(0, view.plays.indexOf(play) + 1)
      this.s.inkIn('event', 0.4)
    })
  }

  /** The cards played so far, as the book writes them. */
  private notes(view: TableView): BookNote[] {
    return chaosNotes(view).map(({ play, after }) => ({ after, ...this.o.words.note(play) }))
  }

  /** The mint lights: on what I chose, and on what a card on the table marks when nothing else there shows it. */
  private relight(): void {
    const { choice } = this, cards = this.prev?.cards ?? []
    lightSquares(this.s, [
      ...(choice?.ground === 'light' ? choice.chosen : []),
      ...cards.flatMap((card) => {
        const { ground, wears } = stagingFor(card.id)
        // a changed piece has its mint gold, and a shielded one its plates
        return ground === 'light' ? [...card.squares, ...(wears ? [] : card.pieces.filter((p) => p.back === null).map((p) => p.square))] : []
      }),
    ])
  }

  private playPly(index: number, view: ChessView): gsap.core.Timeline {
    const s = this.s, tl = gsap.timeline(), words = this.o.words
    const ply = view.history[index]!, color = colorOf(ply.color)
    const write = () => this.writeMoves(view, index)
    if (ply.hidden) {
      tl.call(() => { write(); s.pressClock(color) })
      return tl
    }
    const from = s.drawn(ply.from), to = s.drawn(ply.to), lands = s.drawn(ply.lands)
    const p = s.at(...from)
    if (!p) { tl.call(() => { write(); s.pressClock(color) }); return tl }
    let victim: ScenePiece | undefined
    if (ply.capture) victim = s.at(...to) ?? (ply.piece === 'p' ? s.at(to[0], from[1]) : undefined) // en passant
    const knocked = ply.knocked && (lands[0] !== to[0] || lands[1] !== to[1]) ? s.at(...lands) : undefined
    const dir: [number, number] = [Math.sign(to[0] - from[0]), Math.sign(to[1] - from[1])]
    if (s.st.sel) s.select(null)
    s.st.check = null; p.lift = 0
    tl.add(s.travel(p, to, { silent: Boolean(victim) }))
    if (victim) { const v = victim; tl.call(() => captureFx(s, v, p, dir, words), [], back(tl, 0.27)) }
    // castling: the rook crosses behind the king
    if (ply.castle) {
      const rank = from[1], [rf, rt] = ply.castle === 'O-O' ? [7, 5] : [0, 3]
      const rookFrom = s.V(rf, s.V(0, rank)[1]), rookTo = s.V(rt, s.V(0, rank)[1])
      const rook = s.at(...rookFrom)
      if (rook) tl.add(s.travel(rook, rookTo, { hard: 0.6 }), back(tl, 0.30))
    }
    if (lands[0] !== to[0] || lands[1] !== to[1]) {
      tl.add(slideOnIce(s, p, to, lands, knocked ?? null, words, (v, d) => captureFx(s, v, p, d, words)))
    }
    if (ply.promotion) tl.call(() => promote(s, p, KIND_TYPE[ply.promotion!] ?? 'queen', words))
    if (view.terrain.lava.includes(ply.lands) && !view.result) tl.call(() => landOnLava(s, p, words))
    else {
      // off the Lava: the smoulder goes out once the piece is on its way
      tl.call(() => { if (p.smolder) { p.smolder = false; gsap.to(p, { burn: 0, duration: 0.5 }); if (s.st.sealPiece === p) s.seal.hidden = true } }, [], 0.15)
    }
    tl.call(() => {
      s.st.last = [from, lands]
      write()
      s.pressClock(color)
      s.hud.announce(words.moveSaid(color, san(ply, this.o.locale), color === s.me))
    })
    return tl
  }

  private boundary(prev: TableView, next: TableView): gsap.core.Timeline {
    const s = this.s, st = s.st, tl = gsap.timeline(), words = this.o.words
    // the ten cards are noted as they are played (tell)
    const note = (kind: 'lava' | 'ice' | 'fog', how: 'opened' | 'card' | 'mine') => {
      if (next.ten) return
      st.events.push({ after: Math.max(0, st.moves.length - 1), text: words.event(kind, how) }); s.inkIn('event', 0.4)
    }
    // pieces the Lava took at the start of this turn: they were burning, are gone now, and the
    // view counts a new burnt piece of their kind. One the Fog now hides is alive, only unseen.
    // keyed by the burnt piece's colour: a seat's captures are the other colour's pieces
    const burnt = (v: ChessView) => v.captured.flatMap((list, seat) => {
      const victims: Color = this.colorOfSeat(v, seat) === 'w' ? 'b' : 'w'
      return list.filter((c) => c.burned).map((c) => victims + c.piece)
    })
    const fresh = burnt(next)
    for (const k of burnt(prev)) { const i = fresh.indexOf(k); if (i >= 0) fresh.splice(i, 1) }
    // a piece that left its square this turn escaped (the moves play before the boundary)
    const left = new Set(next.history.slice(prev.history.length).flatMap((ply) => (ply.hidden ? [] : [ply.from])))
    for (const b of prev.marks.burning) {
      if (left.has(b.square)) continue
      const p = s.at(...s.drawn(b.square))
      if (!p || next.board[squareIndex(b.square)] !== '.') continue
      if (fogged(next) && p.color !== s.me && p.r >= 4) continue
      const i = fresh.indexOf(p.color + TYPE_KIND[ownType(p)])
      if (i < 0) continue
      fresh.splice(i, 1)
      tl.add(burnUp(s, p, words, () => undefined))
    }
    for (const kind of TERRAIN_KINDS) {
      const was = new Set(prev.terrain[kind]), now = next.terrain[kind]
      const opened = now.filter((sq) => !was.has(sq))
      if (opened.length) {
        tl.call(() => {
          terrainOpen(s, kind, opened.map((n) => s.drawn(n)), (p) => { if (kind === 'lava') landOnLava(s, p, words) })
          note(kind, 'opened')
        })
      } else if (prev.terrain[kind].length && !now.length) tl.call(() => terrainClose(s, kind, words))
    }
    // the squares cards are announced on: new ones come in, and those that will not open after all go
    const before = announced(prev), after = announced(next)
    const open = new Set([...next.terrain.lava, ...next.terrain.ice, ...next.cards.filter((card) => card.live).flatMap((card) => card.squares)])
    for (const ground of new Set([...before.keys(), ...after.keys()])) {
      const was = before.get(ground) ?? [], now = after.get(ground) ?? []
      const come = now.filter((sq) => !was.includes(sq)), gone = was.filter((sq) => !now.includes(sq) && !open.has(sq))
      if (come.length) tl.call(() => markAnnounced(s, ground, come.map((n) => s.drawn(n))))
      if (gone.length) tl.call(() => clearAnnounced(s, ground, gone.map((n) => s.drawn(n))))
    }
    // pieces the Ice holds
    const held = next.terrain.locked.filter((sq) => !prev.terrain.locked.includes(sq))
    if (held.length) tl.call(() => { for (const sq of held) { const p = s.at(...s.drawn(sq)); if (p) freeze(s, p, words) } }, [], '+=0.5')
    // the Fog
    const fogBefore = fogged(prev), fogNow = fogged(next)
    const theirsBefore = oppFogged(prev), theirsNow = oppFogged(next)
    if (fogNow && !fogBefore) tl.call(() => { fogIn(s, words); note('fog', 'opened') })
    else if (!fogNow && fogBefore) tl.call(() => fogOut(s))
    if (theirsNow && !theirsBefore && !fogNow) tl.call(() => { myFog(s, words); note('fog', 'mine') })
    // a card played: the book notes it
    const played = next.events.pending.filter((e) => e.owner !== null && !prev.events.pending.some((p) => p.id === e.id && p.owner === e.owner))
    for (const e of played) {
      const kind = chaosKind(e.id)
      if (kind) tl.call(() => note(kind, 'card'))
    }
    return tl
  }

  /** The table matches the view exactly: what was not told (a hidden move, a piece out of the Fog,
   * a takeback) fades out or in where it stands. */
  private reconcile(prev: TableView, view: TableView): void {
    const s = this.s, st = s.st
    if (view.ten) st.events = this.notes(view)
    const want = new Map<string, { type: PieceType; color: Color }>()
    for (let i = 0; i < 64; i++) {
      const ch = view.board[i]!
      if (ch === '.') continue
      const [f, r] = s.V(i % 8, 7 - Math.floor(i / 8))
      want.set(f + ':' + r, { type: KIND_TYPE[ch.toLowerCase()]!, color: ch === ch.toUpperCase() ? 'w' : 'b' })
    }
    const seen = new Set<string>()
    for (const p of st.pieces) {
      if (p.state !== 'board') continue
      const key = p.f + ':' + p.r, w = want.get(key)
      if (w && w.color === p.color && !seen.has(key)) {
        seen.add(key)
        if (w.type !== p.type) morph(s, p, w.type)
        p.x = p.f + 0.5; p.z = p.r + 0.5
        continue
      }
      // gone from the view: fades out where it stood
      p.state = 'flying'
      gsap.to(p, { alpha: 0, duration: st.reduced ? 0 : 0.35, onComplete: () => { p.state = 'gone' } })
    }
    for (const [key, w] of want) {
      if (seen.has(key)) continue
      const [f, r] = key.split(':').map(Number) as [number, number]
      const p = s.makePiece(w.type, w.color, f, r)
      p.alpha = 0
      st.pieces.push(p)
      gsap.to(p, { alpha: 1, duration: st.reduced ? 0 : 0.35 })
    }
    st.pieces = st.pieces.filter((p) => p.state !== 'gone')
    showMatter(s, prev, view)
    // the book as the view writes it: moves the Fog hid show once it lifts
    this.syncBook(view)
    // the Ice's hold and the Lava's smoulder, as the view has them
    const locked = new Set(view.terrain.locked.map((n) => s.drawn(n).join(':')))
    const burning = new Set(view.marks.burning.map((b) => s.drawn(b.square).join(':')))
    for (const p of st.pieces) {
      if (p.state !== 'board') continue
      const key = p.f + ':' + p.r
      if (locked.has(key) && !p.frozen) { p.frozen = true; p.frost = 1 }
      if (!locked.has(key) && p.frozen) { p.frozen = false; gsap.to(p, { frost: 0, duration: 0.6 }) }
      if (burning.has(key) && !p.smolder) { p.smolder = true; p.burn = Math.max(p.burn, 0.1) }
      if (!burning.has(key) && p.smolder) { p.smolder = false; gsap.to(p, { burn: 0, duration: 0.5 }) }
    }
    if (st.sealPiece && !st.sealPiece.smolder) { s.seal.hidden = true; st.sealPiece = null }
    this.placeLying(view)
    st.last = view.last_move ? [s.drawn(view.last_move[0]), s.drawn(view.last_move[1])] : st.last && fogged(view) ? null : st.last
    this.relight()
  }

  private ending(view: ChessView): gsap.core.Timeline {
    const s = this.s, tl = gsap.timeline(), result = view.result!
    const { winner } = score(view)!
    const text = this.resultText(view)
    tl.call(() => { s.st.sel = null; s.st.legal = [] })
    if (result.reason === 'checkmate' && winner) {
      const k = s.kingOf(winner === 'w' ? 'b' : 'w')
      if (k) { tl.call(() => { s.st.check = { f: k.f, r: k.r, k: 0.55 } }); tl.add(mateCeremony(s, k, winner, this.o.words.mate), '+=0.4') }
    } else {
      const { stamp } = this.o.words.end(result.reason, winner, s.me, fullMoves(view))
      tl.add(endStamp(s, stamp, winner !== null && winner !== s.me))
    }
    tl.call(() => { s.st.result = text; s.inkIn('result', 0.9) })
    return tl
  }

  private resultText(view: ChessView): { score: string; why: string } {
    const end = score(view)!
    return { score: end.score, why: this.o.words.end(view.result!.reason, end.winner, this.s.me, fullMoves(view)).why }
  }

  /* ---------------------------------------------------------------- the book and the clock */
  /** The book as it stands once this ply is played, the new move inked in. */
  private writeMoves(view: ChessView, index: number): void {
    const st = this.s.st, book = bookMoves({ history: view.history.slice(0, index + 1) }, this.o.locale)
    st.moves = book.rows; st.hidden = book.hidden
    this.s.inkIn('move', 0.5)
  }

  /** Rewrites the book's rows from the view's history (no new ink). */
  private syncBook(view: ChessView): void {
    const st = this.s.st, { rows, hidden } = bookMoves(view, this.o.locale)
    const same = rows.length === st.moves.length && rows.every((r, i) => r[0] === st.moves[i]![0] && r[1] === st.moves[i]![1])
      && hidden.size === st.hidden.size && [...hidden].every((h) => st.hidden.has(h))
    if (same) return
    st.moves = rows; st.hidden = hidden
    this.s.drawInk()
  }


  private setClocks(view: ChessView, deadline: number | null): void {
    this.deadline = deadline
    const st = this.s.st, now = clocksNow(view, deadline, Date.now(), this.pausedAt)
    st.running = runningSide(view, this.paused)
    if (now) st.clock = now
  }

  /* ---------------------------------------------------------------- my moves */
  private colorOfSeat(view: ChessView, seat: number): Color { return colorOf(view.colors[seat] ?? 'white') }

  /** My legal moves from this piece's square (none unless it is my turn and the table is still). */
  private movesOf(p: ScenePiece): ChessMoveView[] {
    const v = this.prev
    if (!v?.you || !this.settled || this.queue.length || this.waiting || this.held || this.choice || this.paused || v.phase !== 'playing' || p.color !== this.s.me) return []
    const name = this.s.realName(p.f, p.r)
    return v.you.moves.filter((m) => m.from === name)
  }

  private refreshPickable(): void {
    const sel = this.s.st.sel
    if (sel && !this.movesOf(sel).length) this.s.select(null)
  }

  private marks(p: ScenePiece): LegalMark[] {
    const seen = new Set<string>()
    const out: LegalMark[] = []
    for (const m of this.movesOf(p)) {
      if (seen.has(m.to)) continue
      seen.add(m.to)
      const [f, r] = this.s.drawn(m.to)
      out.push({ f, r, cap: m.capture, from: m.from, to: m.to, lands: m.lands, promotion: m.promotion })
    }
    return out
  }

  /** A tap on a drawn square (null off the board). */
  tap(square: [number, number] | null): void {
    const s = this.s, st = s.st
    if (this.choice) { if (square) this.o.choose(s.realName(...square)); return }
    if (!square) { if (st.sel) s.select(null); return }
    const [f, r] = square
    const target = st.legal.find((m) => m.f === f && m.r === r)
    if (st.sel && target) { void this.move(st.sel, target.to); return }
    const p = s.at(f, r)
    if (p) this.o.touched(s.realName(f, r))
    if (p && p === st.sel) { s.select(null); return }
    if (p && this.movesOf(p).length) { s.select(p, this.marks(p)); return }
    if (p && p.frozen && p.color === s.me) { s.refuse(p); s.hud.announce(this.o.words.held(p)); return }
    if (st.sel) s.select(null)
  }

  /** A dragged piece dropped on a square (null: put back). */
  drop(p: ScenePiece, square: [number, number] | null): void {
    if (!square) { this.s.select(null); return }
    const target = this.s.st.legal.find((m) => m.f === square[0] && m.r === square[1])
    if (target) void this.move(p, target.to, true)
    else this.s.putBack(p)
  }

  private async move(p: ScenePiece, to: string, dragged = false): Promise<void> {
    const options = this.movesOf(p).filter((m) => m.to === to)
    const first = options[0]
    if (!first) { this.s.putBack(p); return }
    let promotion: string | null = null
    if (options.some((m) => m.promotion)) {
      promotion = await this.o.choosePromotion(options.map((m) => m.promotion!).filter(Boolean))
      // cancelled, or the table moved on while the sheet was open (a pause, a new view)
      if (!promotion || !this.movesOf(p).some((m) => m.to === to && m.promotion === promotion)) { this.s.select(null); this.s.putBack(p); return }
    }
    this.s.select(null)
    this.waiting = true
    this.sentAt = this.prev?.history.length ?? 0
    this.dropped = dragged ? p : null
    this.o.send({ kind: 'move', from: first.from, to: first.to, ...(promotion ? { promotion } : {}) })
  }

  /** The server refused my move (or never answered): the table is mine to play again. */
  release(): void {
    this.waiting = false; this.sentAt = null
    if (this.dropped?.state === 'board') this.s.putBack(this.dropped)
    this.dropped = null
  }
}

function squareIndex(name: string): number { return (8 - Number(name[1])) * 8 + 'abcdefgh'.indexOf(name[0]!) }
function pair([f, r]: [number, number]): { f: number; r: number } { return { f, r } }
/** The squares of the cards that have not begun, by the ground each is drawn with. */
function announced(view: TableView): Map<Ground, string[]> {
  const out = new Map<Ground, string[]>()
  for (const card of view.cards) {
    const { ground } = stagingFor(card.id)
    if (!card.live && ground !== 'light') out.set(ground, [...(out.get(ground) ?? []), ...card.squares])
  }
  return out
}
