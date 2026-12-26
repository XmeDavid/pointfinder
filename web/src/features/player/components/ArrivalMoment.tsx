import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { motion, useReducedMotion } from 'motion/react'
import { BasePin, Scene } from '@/components'
import type { ArrivalNotice } from '@/app/player/arrivalNotices'

/** Long enough to land and be read. The offline line needs a little more than the name of a base. */
const SHOWN_MS = { synced: 1200, queued: 2400 }

/**
 * A check-in that counted: the pin lands, the base says its name, and the challenge already waits underneath.
 * It never takes focus or holds anything up; a tap or any key ends it.
 */
export function ArrivalMoment({ notice, onDone }: { notice: ArrivalNotice; onDone: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'playerApp' })
  const still = useReducedMotion()

  useEffect(() => {
    const timer = window.setTimeout(onDone, SHOWN_MS[notice.state])
    window.addEventListener('keydown', onDone)
    return () => { window.clearTimeout(timer); window.removeEventListener('keydown', onDone) }
  }, [notice.state, onDone])

  const rise = { initial: still ? false as const : { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } }
  return (
    <motion.div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-background px-6 pb-[var(--safe-bottom)] pt-[var(--safe-top)] text-center text-foreground"
      role="status" data-testid="player-arrival-moment" onClick={onDone}
      initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: still ? 0 : 0.16 }}
    >
      <div className="relative grid h-32 place-items-end justify-items-center">
        {!still && <motion.span aria-hidden className="absolute -bottom-3 h-8 w-40 rounded-[50%] border-2 border-info" initial={{ scale: 0.2, opacity: 0 }} animate={{ scale: [0.2, 0.5, 1], opacity: [0, 0.8, 0] }} transition={{ delay: 0.26, duration: 0.5 }} />}
        <motion.div className="origin-bottom" initial={still ? false : { y: '-55vh', scale: 2.6 }} animate={{ y: 0, scale: 2.6 }} transition={{ type: 'spring', duration: 0.5, bounce: 0.28 }}>
          <BasePin state="checked_in" size="lg" selected />
        </motion.div>
      </div>
      <motion.div {...rise} transition={{ delay: still ? 0 : 0.28, duration: 0.24 }} className="mt-8">
        {notice.title ? <>
          <p className="text-lg text-muted-foreground">{t(notice.hidden ? 'arrival.found' : 'arrival.at')}</p>
          <p className="mt-1 max-w-md text-balance font-display text-4xl font-bold leading-tight [overflow-wrap:anywhere]">{notice.title}</p>
        </> : <p className="font-display text-4xl font-bold leading-tight">{t('checkIn.foundUnknown')}</p>}
        {notice.state === 'queued' && <p className="mx-auto mt-3 max-w-xs text-base text-muted-foreground">{t('arrival.saved')}</p>}
      </motion.div>
      <motion.div initial={still ? false : { opacity: 0, x: -32 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: still ? 0 : 0.32, duration: 0.28, ease: 'easeOut' }} className="mt-4 min-h-0 shrink">
        <Scene name="arrived" size={220} eager className="max-h-[34vh]" />
      </motion.div>
    </motion.div>
  )
}
