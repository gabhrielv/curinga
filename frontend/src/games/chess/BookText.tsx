import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import type { ChessAnalysis, ChessView } from '../../net/protocol'
import { bookMoves, endWords, noteBy, score, type BookNote } from './book'
import { reviewLines } from './hud'
import { openingFamily } from './openings'

export interface BookTextProps {
  view: ChessView
  /** The chaos noted so far. */
  events: BookNote[]
  analysis: ChessAnalysis | null
  verified: boolean | null
  className?: string
}

/**
 * The score book as text: what the 3D table inks on its book (moves, the end, the seed's check,
 * the review, the chaos), for the phone's sheet, the flat board and screen readers.
 */
export const BookText = memo(function BookText({ view, events, analysis, verified, className }: BookTextProps) {
  const { t, i18n } = useTranslation()
  const { rows } = bookMoves(view, i18n.language)
  const word = t('chess.book.opening'), family = openingFamily(view.opening?.family, i18n.language)
  // "Abertura Barnes" says what it is; "Defesa Siciliana" gets the word before it
  const opening = !family ? `${word} —` : family.toLowerCase().includes(word.toLowerCase()) ? family : `${word}: ${family}`
  const end = score(view)
  const me = view.you?.color === 'black' ? 'b' : 'w'
  const why = end && view.result ? endWords(t, view.result.reason, end.winner, me, Math.ceil(view.history.length / 2)).why : null
  return (
    <section className={className} aria-label={t('chess.book.label')}>
      <h2 className="chess-bt-title">{t('chess.book.match')}</h2>
      <p className="chess-bt-opening">{opening}</p>
      <table className="chess-bt-moves">
        <thead>
          <tr><th scope="col"><span className="sr-only">#</span></th><th scope="col">{t('chess.book.white')}</th><th scope="col">{t('chess.book.black')}</th></tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}><th scope="row">{i + 1}.</th><td>{r[0] ?? ''}</td><td>{r[1] ?? ''}</td></tr>
          ))}
        </tbody>
      </table>
      {end && (
        <p className="chess-bt-result"><b>{end.score}</b> <span>{why}</span></p>
      )}
      {end && verified !== null && (
        <p className="chess-bt-seed" data-ok={verified}>{(verified ? '✓ ' : '✗ ') + t(verified ? 'chess.book.verified' : 'chess.book.notVerified')}</p>
      )}
      {end && (
        <>
          <h3 className="chess-bt-head">{t('chess.book.review')}</h3>
          {analysis
            ? <ul className="chess-bt-list">{reviewLines(analysis, t).map((line, i) => <li key={i}>{line}</li>)}</ul>
            : <p className="chess-bt-faint">{t('chess.book.analysing')}</p>}
        </>
      )}
      <h3 className="chess-bt-head">{t('chess.book.chaos')}</h3>
      {events.length
        ? (
          <ul className="chess-bt-list">
            {events.map((e, i) => <li key={i}><b className="chess-bt-stamp">{e.text}</b> <span className="chess-bt-faint">{noteBy(t, e)}</span></li>)}
          </ul>
        )
        : <p className="chess-bt-faint">{t('chess.book.noEvents').replace('\n', ' ')}</p>}
    </section>
  )
})
