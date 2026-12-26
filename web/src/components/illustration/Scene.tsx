import { cn } from '@/lib/utils/cn'
import type { SceneName } from './scenes'

export interface SceneProps {
  name: SceneName
  /** Shown width in px on a wide screen. Pictures are square. */
  size?: number
  /** Load at once, for a picture that opens the page. */
  eager?: boolean
  className?: string
}

/** A picture of the guide or the friends at a moment that matters. The words beside it carry the meaning, so it has no name of its own. */
export function Scene({ name, size = 200, eager = false, className }: SceneProps) {
  return (
    <img
      src={`/scenes/${name}.webp`}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
      loading={eager ? 'eager' : 'lazy'}
      className={cn('pointer-events-none max-w-full select-none object-contain', className)}
    />
  )
}
