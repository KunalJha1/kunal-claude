import type { Agent, Mark, Pr, Run } from '../types'

export const STEPS = ['Starting', 'Building', 'Testing', 'Opening PR', 'In review', 'In CI', 'Merging'] as const
export const EMPTY: Run = { agents: [], marks: {}, prs: {}, parked: [], now: 0 }

const LIVE = ['pending', 'running', 'waiting', 'idle']
export const isLive = (a: Agent) => LIVE.includes(a.status)

export const ago = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60000))
  return m < 1 ? '<1m' : m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`
}

export const tokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))
export const NEW: Mark = { step: 0, doing: '', recent: [], calls: 0, files: [], at: 0 }

/** An agent and everything under it. */
export const family = (agents: Agent[], root: Agent): Agent[] => [root, ...agents.filter(a => a.parent === root.id).flatMap(a => family(agents, a))]

const LABEL = /^\s*Lane:?\s*#(\d+)(?:\s+(be|fe)\b)?\s*/i
/** A lane's title without the `Lane: #12 be` its badge already says. */
export const nameOf = (title: string): string => title.replace(LABEL, '') || title

/** The issue and side of a /drive lane, or nothing for an agent that is no lane. Its `Lane: #12` label comes first: briefs get reworded. */
export const laneOf = (title: string, prompt = ''): Partial<Mark> => {
  const label = title.match(LABEL)
  if (label) {
    const side = label[2] ?? prompt.match(/\b(be|fe) side of issue/i)?.[1]
    return { issue: Number(label[1]), side: side?.toLowerCase() }
  }
  const brief = prompt.match(/Build the (be|fe|none) side of issue #(\d+)/i)
  if (brief) return { issue: Number(brief[2]), side: brief[1] === 'none' ? undefined : brief[1]!.toLowerCase() }
  const reworded = /\bone lane of `?\/drive/i.test(prompt) ? prompt.match(/\bissue #(\d+)/i) : null
  if (reworded) return { issue: Number(reworded[1]) }
  const other = prompt.match(/(?:continue issue|\/pickup|lane[^.\n]{0,40}issue) #?(\d+)/i)
  return other ? { issue: Number(other[1]) } : {}
}

/** The step a shell command starts, or nothing when it says nothing about one. */
export const stepOf = (command: string): number | undefined => {
  if (/\bgh pr create\b/.test(command)) return 3
  if (/\btask (test|e2e|check|bench|screenshots)\b/.test(command)) return 2
  return undefined
}

/** A PR the main session is running CI on or merging. */
export const landingOf = (command: string): { pr: number; does: 'ci' | 'merge' } | undefined => {
  if (/--(cancel|dry-run|plan)\b/.test(command)) return undefined
  const ci = command.match(/\btask ci:(?:gh|local) -- (\d+)/)
  if (ci) return { pr: Number(ci[1]), does: 'ci' }
  const merge = command.match(/\btask merge -- (\d+)/)
  return merge ? { pr: Number(merge[1]), does: 'merge' } : undefined
}

/** What a lane's last message reports: its PR, or why it stopped. */
export const reportOf = (answer: string): Partial<Mark> => {
  const ready = answer.match(/PR #(\d+) ready/)
  if (ready) return { pr: Number(ready[1]), blocked: undefined }
  const blocked = answer.match(/#\d+ blocked: (.+)/)
  return blocked ? { blocked: blocked[1]!.trim() } : {}
}

export const prOf = (json: string): Pr | undefined => {
  try {
    const p = JSON.parse(json) as { state: string; statusCheckRollup?: { context?: string; name?: string; state?: string }[] }
    const s = p.statusCheckRollup?.find(c => (c.context ?? c.name) === 'CI passed')?.state
    return {
      state: p.state === 'MERGED' ? 'merged' : p.state === 'CLOSED' ? 'closed' : 'open',
      ci: s === 'SUCCESS' ? 'passed' : s === 'PENDING' ? 'running' : s ? 'failed' : 'none',
    }
  } catch {
    return undefined
  }
}

/** Agents the engine still lists, and ones it has dropped, which stay as finished. */
export const mergeAgents = (old: Agent[], fresh: Agent[], now: number): Agent[] => {
  const seen = new Map(fresh.map(a => [a.id, a]))
  const kept = old.map(a => {
    const f = seen.get(a.id)
    seen.delete(a.id)
    const next = f ?? (isLive(a) ? { ...a, status: 'completed' } : a)
    return isLive(next) ? { ...next, end: undefined } : { ...next, end: a.end ?? now }
  })
  const all = [...kept, ...[...seen.values()].map(a => (isLive(a) ? a : { ...a, end: now }))]
  // Only finished agents make room: a long-running lane is often the oldest.
  const finished = new Set(all.filter(a => !isLive(a)).slice(-80))
  return all.filter(a => isLive(a) || finished.has(a))
}

const MIN = 60_000
/** Mid-turn and silent this long is frozen: over 68 agents on 2026-12-13 it fit the one that was, and 15 min also hit one that recovered. */
export const FROZEN = 20 * MIN
/** Waiting on its own background work is normal (63 to 71 min seen), so it is asked about much later. */
export const OVERDUE = 90 * MIN

export type Stall = { agent: Agent; kind: 'frozen' | 'overdue'; quiet: number; tell?: Agent }
export const quietOf = (a: Agent, m: Mark | undefined, now: number, awake: number) => now - Math.max(m?.at || a.start, awake)
export const isWaiting = (a: Agent, m: Mark | undefined) => a.status === 'waiting' || a.status === 'idle' || m?.isResting === true

/** Agents that look stuck, and the agent to tell: the lane above a frozen one, or nobody when only the main session can act. `awake` is when the computer last woke. */
export const stallsOf = (r: Run, awake: number): Stall[] => r.agents.flatMap((agent): Stall[] => {
  if (!isLive(agent) || agent.status === 'pending' || r.agents.some(a => a.parent === agent.id && isLive(a))) return []
  const m = r.marks[agent.id]
  const quiet = quietOf(agent, m, r.now, awake)
  // An idle teammate waits for a message, however long that takes.
  if (agent.status === 'idle') return []
  if (isWaiting(agent, m)) return quiet >= OVERDUE ? [{ agent, kind: 'overdue', quiet, tell: agent }] : []
  if (quiet < FROZEN) return []
  return [{ agent, kind: 'frozen', quiet, tell: r.agents.find(a => a.id === agent.parent && isLive(a)) }]
})

/** What the agent, or the main session, is told about a stall. */
export const nudgeOf = ({ agent, kind, quiet, tell }: Stall, doing = ''): string => {
  const last = doing ? ` Its last action was: ${doing}.` : ''
  if (kind === 'overdue') return `Automatic check from the lanes pane: you have been waiting on background work for ${ago(quiet)}. Check once whether it is still making progress. If it is, keep waiting. If it ended or hung, stop it and carry on with your task.`
  if (tell) return `Automatic check from the lanes pane: your subagent "${agent.title}" (${agent.id}) has taken no action for ${ago(quiet)} and looks frozen.${last} Don't keep waiting for it. Check its output once, then carry on without it or run that work once more. You may not be able to stop it yourself; if so, say that in your report.`
  return `Automatic check from the lanes pane: the agent "${agent.title}" (${agent.id}) has taken no action for ${ago(quiet)} and looks frozen mid-turn.${last} Check whether it is waiting on a permission prompt or is really stuck. If it is stuck, stop it and resume it from where it was. Leave its worktree and branch as they are.`
}

export type Tone = 'live' | 'done' | 'warn' | 'bad' | 'quiet'
/** A lane's step and words, its PR's word from GitHub outranking what the agent was last seen doing. */
export const stand = (a: Agent, m: Mark | undefined, pr: Pr | undefined): { step: number; word: string; tone: Tone } => {
  const step = m?.step ?? 0
  if (pr?.state === 'merged') return { step: STEPS.length, word: 'Merged', tone: 'done' }
  if (pr?.state === 'closed') return { step, word: 'PR closed', tone: 'quiet' }
  if (m?.blocked) return { step, word: 'Blocked', tone: 'warn' }
  if (pr?.state === 'merging') return { step: 6, word: 'Merging', tone: 'live' }
  if (pr?.ci === 'failed') return { step: 5, word: isLive(a) ? 'Fixing CI' : 'CI failed', tone: 'bad' }
  if (pr?.ci === 'running') return { step: 5, word: 'In CI', tone: 'live' }
  if (isLive(a)) return { step, word: STEPS[step]!, tone: 'live' }
  if (pr?.ci === 'passed') return { step: 6, word: 'Ready to merge', tone: 'live' }
  if (a.status === 'failed' || a.status === 'killed') return { step, word: a.status === 'failed' ? 'Agent failed' : 'Agent stopped', tone: 'bad' }
  return m?.pr ? { step: 5, word: 'Waiting for CI', tone: 'quiet' } : { step, word: 'Ended without a PR', tone: 'warn' }
}

/** Example run for `/lanes demo`. */
export const demo = (now: number): Run => {
  const t = (m: number) => now - m * 60000
  const a = (id: string, title: string, start: number, k: number, parent?: string, status = 'running'): Agent =>
    ({ id, title, start: t(start), parent, status, type: 'general-purpose', tokens: k * 1000, usd: k / 110 })
  const m = (step: number, doing: string, more: Partial<Mark> = {}): Mark => ({ ...NEW, step, doing, calls: 12, at: t(0), ...more })
  return {
    focus: 'sales', now, parked: [],
    agents: [a('1', 'Credit notes', 24, 182), a('1a', 'Map the posting service', 6, 41, '1'), a('1b', 'Find invoice tax tests', 5, 30, '1', 'completed'),
      a('2', 'Invoices list', 51, 236), a('2a', 'Review: correctness', 4, 58, '2'), a('2b', 'Review: repo rules', 4, 37, '2'), a('2c', 'Check finding 1', 1, 12, '2a'),
      { ...a('3', 'Customer statement', 95, 210, undefined, 'completed'), end: t(22) }, { ...a('4', 'Invoice emails', 40, 64, undefined, 'completed'), end: t(31) },
      { ...a('5', 'Quote to invoice', 130, 190, undefined, 'completed'), end: t(70) }],
    marks: {
      1: m(2, 'Run affected Go tests', { issue: 101, side: 'be', calls: 64, files: ['a', 'b', 'c', 'd', 'e', 'f'], recent: ['Editing sales/credit_note.go', 'Reading tax/totals.go'] }),
      '1a': m(0, 'Reading ledger/post.go'), '1b': m(0, ''),
      2: m(4, 'Running /code-review', { issue: 102, side: 'fe', pr: 202, calls: 118, files: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'], recent: ['Open the pull request', 'Run the checks'] }),
      '2a': m(0, 'Reading invoices/list.tsx'), '2b': m(0, 'Search for hard-coded colours'), '2c': m(0, 'Run the list spec'),
      3: m(4, '', { issue: 103, side: 'be', pr: 203, calls: 97, files: ['a', 'b', 'c', 'd'] }),
      4: m(0, '', { issue: 104, side: 'be', blocked: 'needs an email vendor account' }),
      5: m(4, '', { issue: 105, side: 'fe', pr: 198 }),
    },
    prs: { 202: { ci: 'none', state: 'open' }, 203: { ci: 'running', state: 'open' }, 198: { ci: 'passed', state: 'merged' } },
  }
}
