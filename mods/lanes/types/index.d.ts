export type Agent = {
  id: string
  parent?: string
  title: string
  type: string
  status: string
  start: number
  end?: number
  tokens: number
  usd: number
}
/** What an agent was seen doing: `step` indexes STEPS, for a lane alone. */
export type Mark = {
  step: number
  doing: string
  /** Its last few actions before `doing`, newest first. */
  recent: string[]
  calls: number
  files: string[]
  at: number
  issue?: number
  side?: string
  pr?: number
  blocked?: string
  /** Its turn ended: it is waiting to be woken, not frozen. */
  isResting?: boolean
  /** When this quiet spell was raised with someone; cleared by its next action. */
  nudged?: number
}
/** Where a PR stands, as GitHub last said. */
export type Pr = { ci: 'none' | 'running' | 'passed' | 'failed'; state: 'open' | 'merging' | 'merged' | 'closed' }
export type Run = {
  focus?: string
  agents: Agent[]
  marks: Record<string, Mark>
  prs: Record<string, Pr>
  parked: { issue: number; why: string }[]
  now: number
}

declare module 'claude-code' {
  interface PluginState {
    lanes: { run: Shaped<Run>; isDemo: boolean; isSteering: boolean }
  }
}
