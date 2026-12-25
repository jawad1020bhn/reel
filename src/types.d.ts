export {}

declare global {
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
