export {}



declare global {
  /** Injected by vite: a hash of the export, so a cached catalog can be trusted
      (or thrown away) without downloading it first. */
  const __DATA_VERSION__: string

  interface XreelsSiteConfig {
    closed?: boolean
    closedNotice?: string
    salt?: string
    hash?: string
    hint?: string
    title?: string
    availability?: {
      enabled?: boolean
      seed?: string
      graceMinutes?: number
      forceTries?: number
      forceMinutes?: number
    }
  }

  interface Window {
    XREELS_SITE?: XreelsSiteConfig
  }
}
