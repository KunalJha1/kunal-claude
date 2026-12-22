/** A pull request of mine that is still open. */
export type Pr = {
  number: number
  title: string
  branch: string
  isDraft: boolean
  ci: 'none' | 'running' | 'passed' | 'failed'
}
/** A local branch with commits on no remote. */
export type Unpushed = { branch: string; commits: number }
/** A working copy with changes not committed. */
export type Dirty = { path: string; branch: string; files: number }
/** Something parked for later. */
export type Item = { text: string; at: number }
export type Desk = {
  root: string
  at: number
  prs: Pr[]
  unpushed: Unpushed[]
  dirty: Dirty[]
  /** What could not be read, such as gh not signed in. */
  notes: string[]
}

declare module 'claude-code' {
  interface PluginState {
    desk: { desk: Shaped<Desk | null>; dump: Shaped<Item[]> }
  }
}
