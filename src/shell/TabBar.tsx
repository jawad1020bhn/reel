import { ChartNoAxesColumn, Compass, Folder, Grid2x2, Play } from 'lucide-react'

import { GlassTabBar, GlassTabBarPanel } from '@/components/liquid-glass/glass-tab-bar'
import { useRouter, screenPath } from '@/router'

interface TabItem {
  value: string
  label: string
  icon: React.ReactNode
  path: string
}

const items: TabItem[] = [
  { value: 'watch', label: 'Watch', icon: <Play size={26} strokeWidth={1.6} />, path: screenPath.watch() },
  { value: 'discover', label: 'Discover', icon: <Compass size={26} strokeWidth={1.6} />, path: screenPath.discover() },
  { value: 'library', label: 'Library', icon: <Grid2x2 size={26} strokeWidth={1.6} />, path: screenPath.library() },
  { value: 'collections', label: 'Reels', icon: <Folder size={26} strokeWidth={1.6} />, path: screenPath.collections() },
  { value: 'insights', label: 'Insights', icon: <ChartNoAxesColumn size={26} strokeWidth={1.6} />, path: screenPath.insights() },
]

export function TabBar() {
  const { route, navigate } = useRouter()
  const value = items.some((item) => item.value === route.screen) ? route.screen : 'watch'

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center safe-bottom">
      <div className="pointer-events-auto mb-3">
        <GlassTabBar
          aria-label="Main sections"
          items={items.map(({ value: itemValue, label, icon }) => ({ value: itemValue, label, icon }))}
          value={value}
          onValueChange={(next) => {
            const item = items.find((entry) => entry.value === next)
            if (item) navigate(item.path)
          }}
          lens="liquid"
          surface="liquid"
          className="shadow-[0_24px_60px_-24px_rgba(0,0,0,0.95)]"
        >
          {items.map((item) => (
            <GlassTabBarPanel key={item.value} value={item.value} className="sr-only">
              {item.label}
            </GlassTabBarPanel>
          ))}
        </GlassTabBar>
      </div>
    </div>
  )
}
