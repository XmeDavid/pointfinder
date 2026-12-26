import { describe, expect, it } from 'vitest'
import { ApiError } from '@pointfinder/api'
import i18n from '@/i18n'
import { describeError, describeFailedAction } from './errors'

const t = i18n.getFixedT(null, undefined, 'playerApp')

function apiError(code: string, fieldErrors: Record<string, string> = {}) {
  return new ApiError({ status: 400, message: 'server text', code, fieldErrors })
}

describe('describeError', () => {
  it('explains a method mismatch in player words', () => {
    expect(describeError(apiError('CHECK_IN_METHOD_MISMATCH'), t)).toBe('This base uses a different way to check in.')
  })

  it('explains that a practice game already has its one player', () => {
    expect(describeError(apiError('TUTORIAL_PRACTICE_GAME_PLAYER_LIMIT'), t)).toBe('This practice game already has its one player.')
  })

  it('says an account is blocked rather than echoing the server', () => {
    expect(describeError(new ApiError({ status: 403, message: 'server text', code: 'ACCOUNT_BLOCKED', fieldErrors: {} }), t))
      .toBe('This account has been blocked by an administrator. Contact support if you think this is a mistake.')
  })

  it('explains that a team is full without echoing the server (OW-05)', () => {
    expect(describeError(apiError('TEAM_FULL'), t)).toBe("This team is full. Ask the organizer for another team's code.")
  })

  it('explains choice refusals in the player’s language (OW-34)', () => {
    expect(describeError(apiError('CHOICE_ALREADY_ANSWERED'), t)).toBe('Your team already answered this one.')
    expect(describeError(apiError('CHOICE_SELECTION_INVALID'), t)).toBe('Choose a valid option for this question.')
  })

  it('explains an invalid token', () => {
    expect(describeError(apiError('CHECK_IN_TOKEN_INVALID'), t)).toBe("That code doesn't belong to this base.")
  })

  it('explains a coarse fix', () => {
    expect(describeError(apiError('CHECK_IN_FIX_TOO_COARSE'), t)).toBe('Your GPS signal is too weak. Move into the open and try again.')
  })

  it('explains a stale fix', () => {
    expect(describeError(apiError('CHECK_IN_FIX_STALE'), t)).toBe('That position is too old. Wait for a fresh GPS reading.')
  })

  it('reports the measured distance when out of range', () => {
    expect(describeError(apiError('CHECK_IN_OUT_OF_RANGE', { distanceM: '84', allowedM: '20' }), t))
      .toBe("You're about 84 m away. Get within 20 m of the base.")
  })

  it('explains a refused claim', () => {
    expect(describeError(apiError('CHECK_IN_CLAIM_NOT_DWELLED'), t)).toBe('Stay near the base a little longer, then try again.')
  })

  it('explains why a phone could not join, in every language', () => {
    for (const language of ['en', 'pt', 'de']) {
      const words = i18n.getFixedT(language, undefined, 'playerApp')
      for (const code of ['INVALID_JOIN_CODE', 'GAME_ENDED', 'RATE_LIMITED', 'QUOTA_PLAYERS_PER_GAME_EXCEEDED']) {
        const text = describeError(apiError(code), words)
        expect(text, `${language} ${code}`).not.toBe('server text')
        expect(text, `${language} ${code}`).not.toContain('errors.')
      }
    }
  })

  it('explains a queued file the server refused', () => {
    expect(describeFailedAction('UPLOAD_FILE_TOO_LARGE', undefined, 'server text', t)).toBe('This file is too large. Send a smaller one.')
  })

  it('still falls back to the server message for unknown codes', () => {
    expect(describeError(apiError('SOMETHING_ELSE'), t)).toBe('server text')
  })
})
