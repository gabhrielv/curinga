/** The pictures of a run's desk (public/run): which figure is whose, and one creditor's set at a time. */
import { asset } from '../app/asset'

/** A new deal is one more line here, and its ink-*.webp and seal-*.webp in public/run. */
export const FIGURES: Record<string, string> = {
  first_free: 'card', running_tab: 'receipt', long_menu: 'fan', second_look: 'glass', fine_taste: 'gem',
  deep_pocket: 'pocket', loyal_client: 'loyal', couvert: 'cloche', late_night: 'moon', encore: 'twice',
  tight_rope: 'tie', big_debtor: 'chain', stretched_credit: 'knot', straight_face: 'mask', abyss: 'flame',
  clean_name: 'clean', on_time: 'feather', small_change: 'coins', interest: 'percent',
  wide_step: 'shoe', halfway: 'signpost', momentum: 'rolling', head_start: 'sole', final_stretch: 'flag',
  tip: 'tip', coupon: 'ticket', strongbox: 'safe', shop_window: 'window', cash_desk: 'till',
  thick_skin: 'shield', comeback: 'swords', consolation: 'medal', fresh_start: 'hourglass',
  magnifier: 'lens', shortcut: 'key', good_bed: 'bed',
  smooth_talk: 'phone', collector: 'butterfly', creative_books: 'abacus', tear_up: 'torn',
}

/** The rarity is the wax's colour; every other deal is common. */
const RARE = new Set([
  'first_free', 'fine_taste', 'loyal_client', 'couvert', 'late_night', 'tight_rope', 'big_debtor',
  'clean_name', 'interest', 'momentum', 'strongbox', 'cash_desk', 'thick_skin', 'shortcut', 'smooth_talk',
  'collector',
])
const LEGENDARY = new Set(['encore', 'abyss', 'fresh_start', 'creative_books'])

/** What a style makes a seal of. A deal off the books is plain wax, loose from the row. */
const MATTER: Record<string, string> = { cash: 'foil', clean: 'glass', guarantor: 'ribbon', aside: 'plain' }

/** The colour of the wax, by rarity. */
export const WAX = { common: 'common', rare: 'rare', legendary: 'legend' } as const
export type Rarity = keyof typeof WAX

const url = (name: string) => asset(`run/${name}.webp`)

export const rarityOf = (benefit: string): Rarity => (LEGENDARY.has(benefit) ? 'legendary' : RARE.has(benefit) ? 'rare' : 'common')

/** Ink figures are masks: the surface gives them its ink's colour. */
export const inkOf = (benefit: string) => url(`ink-${FIGURES[benefit]}`)
export const blobOf = (rarity: Rarity) => url(`seal-blob-${WAX[rarity]}`)
/** A stop's figure on the map, a mask too: the game of a fight, or what kind of stop it is. */
export const stopOf = (kind: string) => url(`stop-${kind}`)
export const sealOf = (deal: { benefit: string; style: string | null }) =>
  url(`seal-${FIGURES[deal.benefit]}-${(deal.style && MATTER[deal.style]) ?? 'plain'}`)

/** One creditor's desk: its pictures' addresses, already in the browser when `loadArt` answers. */
export interface Art {
  desk: string
  /** The ledger's page, and the left one when it lies open (computer). */
  page: string
  left: string | null
  cover: string
  emblem: string
  pen: string
}

const seen = new Map<string, Promise<void>>()

/** Brings a picture once. One that fails leaves the desk without it, not the player without a desk. */
function bring(src: string): Promise<void> {
  const known = seen.get(src)
  if (known) return known
  const image = new Image()
  image.src = src
  const coming = image.decode().catch(() => { seen.delete(src) })
  seen.set(src, coming)
  return coming
}

/** The desks whose every picture has come (or never will). */
const here = new Map<string, Art>()
const placeOf = (creditor: string, wide: boolean) => `${creditor}${wide ? ' wide' : ''}`

/** A desk that was here before, at once: laid again, it has no empty moment. */
export const artNow = (creditor: string, wide = false): Art | null => here.get(placeOf(creditor, wide)) ?? null

/** The papers that lie on every creditor's desk. */
const PAPERS = ['paper', 'slip', 'prom', 'folder', 'worn', 'stamp', 'die', 'plaques'].map(url)

export async function loadArt(creditor: string, wide = false): Promise<Art> {
  const of = (part: string) => url(`${part}-${creditor}`)
  const art: Art = {
    desk: of(wide ? 'deskw' : 'desk'), page: of('book'), left: wide ? of('bookl') : null,
    cover: of('cover'), emblem: of('emblem'), pen: of('pen'),
  }
  await Promise.all([...Object.values(art).filter((src) => src !== null), ...PAPERS].map(bring))
  here.set(placeOf(creditor, wide), art)
  return art
}

/** What a fight's pause is made of, in the browser before the first tap on its seal. */
export async function loadPause(creditor: string): Promise<void> {
  await Promise.all(['paper', 'slip', 'prom', 'seal-pause-plain', `pen-${creditor}`].map((name) => bring(url(name))))
}
export const penOf = (creditor: string) => url(`pen-${creditor}`)

/** A creditor's closed ledger on their desk, for the hub. */
export const ledgerOf = (creditor: string) => ({ desk: url(`desk-${creditor}`), cover: url(`cover-${creditor}`), emblem: url(`emblem-${creditor}`) })
