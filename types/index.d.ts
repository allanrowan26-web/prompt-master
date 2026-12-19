export type PmPhase = 'idle' | 'working' | 'result' | 'editing' | 'error'

export type PmView = {
  phase: PmPhase
  /** What Prompt Master is doing right now, while working. */
  status: string
  original: string
  improved: string
  note: string
  /** The text in the Edit box. */
  draft: string
  error: string
}

declare module 'claude-code' {
  interface PluginState {
    'prompt-master': { view: Shaped<PmView> }
  }
}
