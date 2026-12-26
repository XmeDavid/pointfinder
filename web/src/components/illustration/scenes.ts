/**
 * The pictures of the trail guide and friends, by the moment they belong to. Each is a square,
 * transparent cut-out rendered from `artifacts/mascot-3d`, so it sits on paper and on forest.
 */
export const sceneNames = [
  'welcome', // someone new arrives: registration, first visit
  'signin', // back again: sign-in, password pages
  'join', // a player enters a team code
  'inbox', // we sent you an email
  'empty-games', // an organizer with no games yet
  'empty-play', // nothing to play yet
  'no-results', // a search found nothing
  'first-base', // an empty map, waiting for its first base
  'arrived', // checked in at a base
  'sent', // the answer is on its way or waiting for review
  'approved', // the answer was accepted
  'try-again', // the answer came back
  'finished', // the game is over
  'all-reviewed', // the organizer has no answers left to check
  'offline', // no connection
  'lost', // page not found, or something broke
  'club', // people who organize together
] as const

export type SceneName = (typeof sceneNames)[number]
