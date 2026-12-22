import type { Dirty, Item, Pr } from '../types'

type Check = { status?: string; conclusion?: string; state?: string }

/** Where a PR's checks stand, from gh's statusCheckRollup. */
export function ciOf(rollup: readonly Check[] | null | undefined): Pr['ci'] {
  const all = rollup ?? []
  if (all.length === 0) return 'none'
  const words = all.map(c => (c.conclusion || c.state || c.status || '').toUpperCase())
  if (words.some(w => ['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(w))) {
    return 'failed'
  }
  if (words.some(w => ['', 'PENDING', 'IN_PROGRESS', 'QUEUED', 'WAITING', 'EXPECTED', 'REQUESTED'].includes(w))) {
    return 'running'
  }

  return 'passed'
}

/** Reads `gh pr list --json number,title,headRefName,isDraft,statusCheckRollup`. */
export function parsePrs(json: string): Pr[] {
  const rows = JSON.parse(json || '[]') as {
    number: number
    title: string
    headRefName: string
    isDraft: boolean
    statusCheckRollup?: Check[]
  }[]

  return rows.map(r => ({
    number: r.number,
    title: r.title,
    branch: r.headRefName,
    isDraft: r.isDraft,
    ci: ciOf(r.statusCheckRollup),
  }))
}

/** Reads `git worktree list --porcelain`: each working copy and its branch. */
export function parseWorktrees(out: string): { path: string; branch: string }[] {
  return out
    .split(/\n\n+/)
    .map(block => {
      const lines = block.split('\n')
      const path = lines.find(l => l.startsWith('worktree '))?.slice(9) ?? ''
      const ref = lines.find(l => l.startsWith('branch '))?.slice(7) ?? ''
      const isBare = lines.includes('bare')

      return { path, branch: ref.replace(/^refs\/heads\//, '') || (isBare ? '' : '(detached)'), isBare }
    })
    .filter(w => w.path !== '' && !w.isBare)
    .map(({ path, branch }) => ({ path, branch }))
}

/** Counts the files `git status --porcelain` lists. */
export function countChanged(out: string): number {
  return out.split('\n').filter(l => l.trim() !== '').length
}

/** The main checkout's folder, from `git rev-parse --git-common-dir`, so worktrees share one desk. */
export function rootOf(commonDir: string): string {
  return commonDir.trim().replace(/\/\.git\/?$/, '')
}

/** 2m, 3h, 4d */
export function ago(ms: number): string {
  const m = Math.floor(Math.max(0, ms) / 60_000)
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)

  return h < 48 ? `${h}h` : `${Math.floor(h / 24)}d`
}

/** Shortens a path under the home folder to ~. */
export function tilde(path: string, home: string): string {
  return home && path.startsWith(home) ? `~${path.slice(home.length)}` : path
}

/** Picks item `n` (counted from 1) out of the dump. */
export function take(items: readonly Item[], n: number): { item?: Item; rest: Item[] } {
  const i = Math.trunc(n) - 1
  if (!(i >= 0 && i < items.length)) return { rest: [...items] }

  return { item: items[i], rest: items.filter((_, j) => j !== i) }
}

/** Dirty working copies, the main one first. */
export function sortDirty(list: Dirty[], root: string): Dirty[] {
  return [...list].sort((a, b) => (a.path === root ? -1 : b.path === root ? 1 : b.files - a.files))
}
