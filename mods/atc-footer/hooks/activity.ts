/** Spinner frames, one per tick. */
export const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'] as const
export const TICK_MS = 120

/** 9s, 4m 05s, 1h 12m */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`

  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

export type Status = 'busy' | 'waiting' | 'idle'

/** What the left of the footer says: working, waiting on you, finished or your turn. */
export function activity(a: {
  status: Status
  since?: number
  now: number
  tick: number
  doneAt?: number
}): { glyph: string; label: string; color: string } {
  if (a.status === 'busy') {
    return {
      glyph: FRAMES[a.tick % FRAMES.length]!,
      label: a.since === undefined ? 'working' : elapsed(a.now - a.since),
      color: 'claude',
    }
  }
  if (a.status === 'waiting') return { glyph: '◆', label: 'needs you', color: 'warning' }
  if (a.doneAt !== undefined) return { glyph: '✓', label: 'done', color: 'success' }

  return { glyph: '●', label: 'your turn', color: 'inactive' }
}

export type Server = { pid: number; port: number; command: string }

/** Reads `lsof -nP -iTCP -sTCP:LISTEN -Fpcn`: the listening processes and their ports. */
export function parseListeners(out: string): Server[] {
  const found = new Map<string, Server>()
  let pid = 0
  let command = ''
  for (const line of out.split('\n')) {
    const tag = line[0]
    const value = line.slice(1)
    if (tag === 'p') pid = Number(value)
    else if (tag === 'c') command = value
    else if (tag === 'n') {
      const port = Number(value.slice(value.lastIndexOf(':') + 1))
      if (pid > 0 && Number.isInteger(port) && port > 0) found.set(`${pid}:${port}`, { pid, port, command })
    }
  }

  return [...found.values()].sort((a, b) => a.port - b.port)
}

/** Reads `lsof -a -d cwd -p <pids> -Fpn`: each process's working folder. */
export function parseCwds(out: string): Map<number, string> {
  const cwds = new Map<number, string>()
  let pid = 0
  for (const line of out.split('\n')) {
    if (line[0] === 'p') pid = Number(line.slice(1))
    else if (line[0] === 'n' && pid > 0) cwds.set(pid, line.slice(1))
  }

  return cwds
}

/** Whether `path` is `root` or inside it. */
export function isUnder(path: string, root: string): boolean {
  const r = root.replace(/\/+$/, '')

  return path === r || path.startsWith(`${r}/`)
}
