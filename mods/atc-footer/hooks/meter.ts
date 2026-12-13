const WIDTH = 14
const TRACK = '#4a4a4a'
const STOPS = [
  [94, 214, 160],
  [240, 200, 110],
  [242, 112, 122],
] as const

/** 0, 950, 84k, 1.0M */
export function formatTokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 999_500) return `${Math.round(n / 1000)}k`

  return `${(n / 1_000_000).toFixed(1)}M`
}

/** Green at the left through yellow to red at the right. */
function gradient(at: number): string {
  const [from, to, t] =
    at < 0.5 ? [STOPS[0], STOPS[1], at * 2] : [STOPS[1], STOPS[2], at * 2 - 1]

  return (
    '#' +
    from
      .map((c, i) => Math.round(c + ((to[i] ?? c) - c) * t))
      .map(c => c.toString(16).padStart(2, '0'))
      .join('')
  )
}

/** A slim line, filled to half a cell; any use at all shows. */
export function cells(fraction: number) {
  const halves = Math.min(1, Math.max(0, fraction)) * WIDTH * 2
  const filled = halves > 0 ? Math.max(1, Math.round(halves)) : 0

  return Array.from({ length: WIDTH }, (_, i) => ({
    glyph: filled - i * 2 === 1 ? '╸' : '━',
    color: filled > i * 2 ? gradient(i / (WIDTH - 1)) : TRACK,
  }))
}

/** The colour at the bar's tip, for the text beside it. */
export function tipColor(fraction: number): string {
  const lit = cells(fraction).filter(cell => cell.color !== TRACK)

  return lit.at(-1)?.color ?? gradient(0)
}

/** Parts the mode label from the rest, without the "shift+tab to cycle" hint. */
export function splitHint(hint: string) {
  const parts = hint
    .replace(/\s*\([^()]*to cycle\)/i, '')
    .split(' · ')
    .filter(part => part.trim() !== '')
  const isMode = /\bon$/i.test(parts[0] ?? '')
  const mode = isMode ? (parts[0] ?? '') : ''
  const color = /plan/i.test(mode)
    ? 'planMode'
    : /accept/i.test(mode)
      ? 'autoAccept'
      : /bypass/i.test(mode)
        ? 'error'
        : 'warning'

  return { mode, color, rest: parts.slice(isMode ? 1 : 0).join(' · ') }
}

/** Whether the hint lists work still going on behind the prompt, such as "2 shells". */
export function hasBackgroundWork(rest: string): boolean {
  return /\b\d+ [^·]*\b(shells?|monitors?|agents?|tasks?|teammates?|workflows?|sessions?)\b/i.test(rest)
}

/** Keeps each part, such as "2 shells", whole when the line wraps. */
export function keepTogether(rest: string): string {
  return rest
    .split(' · ')
    .map(part => part.replaceAll(' ', '\u00a0'))
    .join(' · ')
}
