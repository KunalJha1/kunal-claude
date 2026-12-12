export type Measured = number

declare module 'claude-code' {
  interface PluginState {
    'atc-footer': { measured: Measured }
  }
}
