/** The veil behind Claude's replies and tool results: a six-digit hex color and how opaque it is, 0 to 1. */
export type Veil = { color: string; opacity: number }

declare module 'claude-code' {
  interface PluginState {
    'clawd-readable-text': {
      veil: Shaped<Veil>
    }
  }
}
