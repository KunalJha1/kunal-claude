export type Measured = number
export type Tick = number
/** Where Claude is: working since `since`, waiting on the person, or idle; `doneAt` once it called `done`. */
export type Activity = {
  status: 'busy' | 'waiting' | 'idle'
  since?: number
  doneAt?: number
  summary?: string
}
/** A process listening on TCP from inside the project's folder. */
export type Server = { pid: number; port: number; command: string }

declare module 'claude-code' {
  interface PluginState {
    'atc-footer': {
      measured: Measured
      tick: Tick
      activity: Shaped<Activity>
      servers: Shaped<Server[]>
    }
  }
}
