import type { StatusBadgeTone } from '@/components/status'

/** The colour of a subscription's standing, the same wherever it is shown. Its words are `club.status.*`. */
export const standingTone: Record<string, StatusBadgeTone> = {
  active: 'success',
  past_due: 'warning',
  grace_period: 'warning',
  frozen: 'destructive',
  cancelled: 'muted',
}

export const invoiceTone: Record<string, StatusBadgeTone> = {
  paid: 'success',
  open: 'warning',
  draft: 'muted',
  void: 'muted',
  uncollectible: 'destructive',
}
