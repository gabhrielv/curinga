import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { cardWords } from './deck'
import { cardBack, cardFace, FACE } from './face'

/** A chaos card as a picture among words (null: its back), at the size it is shown. */
export function CardPicture({ id, width }: { id: string | null; width: number }) {
  const { t } = useTranslation()
  const host = useRef<HTMLSpanElement>(null)
  const { name, line } = id === null ? { name: '', line: '' } : cardWords(t, id)
  useLayoutEffect(() => {
    const canvas = id === null ? cardBack() : cardFace(id, { name, line })
    Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%' })
    host.current!.replaceChildren(canvas)
  }, [id, name, line])
  return <span ref={host} aria-hidden style={{ display: 'block', width, maxWidth: '100%', aspectRatio: `${FACE.w} / ${FACE.h}` }} />
}
