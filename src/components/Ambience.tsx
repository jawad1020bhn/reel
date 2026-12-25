import { useMemo } from 'react'

import { useStore } from '@/store'

/** The light the glass has to bend. Crimson at the foot of the frame, teal at the
    head, both far below the artwork's brightness — the cinema stays the interface. */
export function Ambience() {
  const { preferences } = useStore()
  const style = useMemo(
    () => ({
      background: [
        'radial-gradient(58% 44% at 12% 96%, rgba(229,9,20,0.26), transparent 68%)',
        'radial-gradient(48% 38% at 92% 6%, rgba(84,185,197,0.16), transparent 70%)',
        'radial-gradient(38% 32% at 78% 72%, rgba(120,72,210,0.14), transparent 72%)',
        'radial-gradient(40% 30% at 28% 18%, rgba(255,255,255,0.05), transparent 70%)',
      ].join(','),
    }),
    [],
  )

  if (!preferences.ambience) return null

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-cinema grain">
      <div className="absolute inset-0 opacity-90" style={style} />
      <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(0,0,0,.55),rgba(0,0,0,.2)_38%,rgba(0,0,0,.72))]" />
    </div>
  )
}
