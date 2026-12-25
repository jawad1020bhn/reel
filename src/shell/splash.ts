/* Handing the first frame over from the static splash in index.html to React.

   This belongs to the boot, not to a screen: the splash used to be dismissed from
   inside the cinema, which only mounts after the passcode — so on a deployment
   that has one, the splash sat on top of the passcode form forever. It is called
   once from main.tsx, before anything else can fail. */

const FADE_MS = 420

/** Fade #boot-splash out after React's first paint, then take the node away. */
export function handOffBootSplash(): void {
  if (typeof document === 'undefined') return
  const splash = document.getElementById('boot-splash')
  if (!splash || splash.classList.contains('is-done')) return

  const release = (): void => {
    splash.classList.add('is-done')
    window.setTimeout(() => splash.remove(), FADE_MS)
  }

  /* Two frames: one for the commit, one for the paint that follows it. */
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => requestAnimationFrame(release))
  } else {
    window.setTimeout(release, 32)
  }
}
