/**
 * The room behind every page (DESIGN.md §1): lacquer, a fixed grain and the double gold frame.
 * Fixed and input-free, so nothing behind it repaints on scroll and no tap ever lands on it.
 */
export function SalleRoom() {
  return (
    <div data-testid="salle-room" aria-hidden className="pointer-events-none fixed inset-0 -z-10 bg-room">
      <div className="salle-grain absolute inset-0 opacity-[0.14] mix-blend-overlay" />
      <div className="absolute inset-2 rounded-[22px] border border-gold/45 sm:inset-4">
        <div className="absolute inset-[5px] rounded-[18px] border border-gold/25" />
      </div>
    </div>
  )
}
