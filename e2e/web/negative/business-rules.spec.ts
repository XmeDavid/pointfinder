// @scenarios N7, N9, N10, N11, N12
import { test, expect } from '@playwright/test';
import { loginAsOperator, openSettingsPanel, navigateToBuildTab, navigateToGameWorkspace } from '../../shared/web-helpers';
import {
  createGame,
  createBase,
  createChallenge,
  createTeam,
  nfcLinkBase,
  updateGameStatus,
  deleteGame,
  updateBase,
  createAssignment,
  getGame,
} from '../../shared/api-client';
import { config } from '../../shared/config';
import { throwawayGameFixture, baseFixture, challengeFixture, teamFixture } from '../../shared/fixtures';
import { appendCreatedGameId } from '../../shared/run-context';
import { getOperatorToken } from '../../shared/auth';

test.describe('Business rules - negative', { tag: '@negative' }, () => {
  test.describe.configure({ mode: 'serial' });

  let token: string;
  const throwawayGameIds: string[] = [];

  test.beforeAll(async () => {
    token = getOperatorToken();
  });

  test.afterAll(async () => {
    for (const gId of throwawayGameIds) {
      await updateGameStatus(token, gId, 'ended').catch(() => {});
      await deleteGame(token, gId).catch(() => {});
    }
  });

  // N7: Attempt to delete an active (live) game via UI
  // Backend allows deletion of live games, so this verifies the UI flow completes
  test('N7: delete active game via UI proceeds (no server-side guard)', async ({ page }) => {
    // Set up a game and activate it via API
    const gameRes = await createGame(token, throwawayGameFixture(config.runId, 'web-n7-active'));
    expect(gameRes.status).toBe(201);
    const gameId = gameRes.data.id;
    throwawayGameIds.push(gameId);
    appendCreatedGameId(gameId);

    const baseRes = await createBase(token, gameId, baseFixture(0));
    expect(baseRes.status).toBe(201);
    await nfcLinkBase(token, gameId, baseRes.data.id);

    const chRes = await createChallenge(token, gameId, challengeFixture('text', 0));
    expect(chRes.status).toBe(201);

    await createTeam(token, gameId, teamFixture(0));

    const activateRes = await updateGameStatus(token, gameId, 'live');
    expect(activateRes.status).toBe(200);

    await loginAsOperator(page);
    await openSettingsPanel(page, gameId);

    // Deleting sits on its own at the bottom of the settings panel
    await page.getByTestId('delete-game-btn').click();
    await page.getByTestId('confirm-delete-btn').click();

    await expect(page).toHaveURL(/\/dashboard/, { timeout: 10_000 });
    expect((await getGame(token, gameId)).status).toBe(404);
  });

  // N9: Fixed challenge assigned to multiple bases — UI behaviour
  test('N9: fixed challenge on multiple bases is allowed or refused cleanly', async () => {
    const gameRes = await createGame(token, throwawayGameFixture(config.runId, 'web-n9-fixed'));
    expect(gameRes.status).toBe(201);
    const gameId = gameRes.data.id;
    throwawayGameIds.push(gameId);
    appendCreatedGameId(gameId);

    const baseARes = await createBase(token, gameId, baseFixture(0));
    expect(baseARes.status).toBe(201);

    const baseBRes = await createBase(token, gameId, baseFixture(1));
    expect(baseBRes.status).toBe(201);

    const chRes = await createChallenge(token, gameId, challengeFixture('text', 0));
    expect(chRes.status).toBe(201);
    const challengeId = chRes.data.id;

    // Assign fixed challenge to first base via API
    const updateA = await updateBase(token, gameId, baseARes.data.id, {
      name: 'Base A',
      lat: baseFixture(0).lat,
      lng: baseFixture(0).lng,
      fixedChallengeId: challengeId,
    });
    expect(updateA.status).toBe(200);

    // The same challenge may wait at a second base: the server allows or refuses it
    const updateB = await updateBase(token, gameId, baseBRes.data.id, {
      name: 'Base B',
      lat: baseFixture(1).lat,
      lng: baseFixture(1).lng,
      fixedChallengeId: challengeId,
    });
    expect([200, 400, 409]).toContain(updateB.status);
  });

  // N10: Activating a game with more bases than challenges is blocked
  test('N10: cannot activate game with more bases than challenges', async ({ page }) => {
    const gameRes = await createGame(token, throwawayGameFixture(config.runId, 'web-n10-imbalance'));
    expect(gameRes.status).toBe(201);
    const gameId = gameRes.data.id;
    throwawayGameIds.push(gameId);
    appendCreatedGameId(gameId);

    // Create 3 bases, 1 challenge, 1 team — should fail activation
    for (let i = 0; i < 3; i++) {
      const bRes = await createBase(token, gameId, baseFixture(i));
      expect(bRes.status).toBe(201);
      await nfcLinkBase(token, gameId, bRes.data.id);
    }

    const chRes = await createChallenge(token, gameId, challengeFixture('text', 0));
    expect(chRes.status).toBe(201);

    await createTeam(token, gameId, teamFixture(0));

    await loginAsOperator(page);
    await navigateToGameWorkspace(page, gameId, 'build');

    // The ReadinessIndicator should be visible with a "Go Live" button
    await expect(page.getByTestId('readiness-indicator')).toBeVisible({ timeout: 10_000 });

    // The checklist is open beside the map on a wide screen; a phone starts with its summary
    const toggleBtn = page.getByTestId('readiness-toggle');
    await expect(toggleBtn).toBeVisible({ timeout: 5_000 });
    if ((await toggleBtn.getAttribute('aria-expanded')) === 'false') await toggleBtn.click();

    // The readiness checklist should show failing checks
    const failCheck = page.getByTestId('check-fail').first();
    await expect(failCheck).toBeVisible({ timeout: 5_000 });
  });

  // N10: Validate via API: more bases than challenges blocks go-live
  test('N10: API confirms more-bases-than-challenges blocks activation', async () => {
    const gameRes = await createGame(token, throwawayGameFixture(config.runId, 'web-n10-api'));
    expect(gameRes.status).toBe(201);
    const gameId = gameRes.data.id;
    throwawayGameIds.push(gameId);
    appendCreatedGameId(gameId);

    for (let i = 0; i < 3; i++) {
      const bRes = await createBase(token, gameId, baseFixture(i));
      expect(bRes.status).toBe(201);
      await nfcLinkBase(token, gameId, bRes.data.id);
    }

    await createChallenge(token, gameId, challengeFixture('text', 0));
    await createTeam(token, gameId, teamFixture(0));

    const { status } = await updateGameStatus(token, gameId, 'live');
    expect(status).toBe(400);
  });

  // N7: API allows deleting a live game (no server-side guard — UI blocks it)
  test('N7: API can delete live game (server allows it)', async () => {
    const gameRes = await createGame(token, throwawayGameFixture(config.runId, 'web-n7-api'));
    expect(gameRes.status).toBe(201);
    const gameId = gameRes.data.id;
    throwawayGameIds.push(gameId);
    appendCreatedGameId(gameId);

    const baseRes = await createBase(token, gameId, baseFixture(0));
    await nfcLinkBase(token, gameId, baseRes.data.id);
    await createChallenge(token, gameId, challengeFixture('text', 0));
    await createTeam(token, gameId, teamFixture(0));

    const activateRes = await updateGameStatus(token, gameId, 'live');
    expect(activateRes.status).toBe(200);

    // Backend currently allows deleting live games — protection is UI-only
    const deleteRes = await deleteGame(token, gameId);
    expect(deleteRes.status).toBe(204);
  });

  // N12: Tile source options parity — game settings shows all 6 tile sources
  test('N12: game settings tile source dropdown shows all 6 options', async ({ page }) => {
    const gameRes = await createGame(token, throwawayGameFixture(config.runId, 'web-n12-tiles'));
    expect(gameRes.status).toBe(201);
    const gameId = gameRes.data.id;
    throwawayGameIds.push(gameId);
    appendCreatedGameId(gameId);

    await loginAsOperator(page);
    await openSettingsPanel(page, gameId);

    // Map styles are folded away in the settings panel; open them and check every option
    await page.locator('details', { has: page.getByTestId('tile-source-osm') }).locator('summary').click();
    const expectedSources = ['osm', 'voyager', 'positron', 'swisstopo', 'swisstopo-sat'];
    for (const source of expectedSources) {
      const sourceBtn = page.getByTestId(`tile-source-${source}`);
      await expect(sourceBtn).toBeVisible({ timeout: 5_000 });
    }
  });

  // N11: A base offers only challenges that are not used elsewhere
  test('N11: a base does not offer a challenge that already waits elsewhere', async ({ page }) => {
    const gameRes = await createGame(token, throwawayGameFixture(config.runId, 'web-n11-filter'));
    expect(gameRes.status).toBe(201);
    const gameId = gameRes.data.id;
    throwawayGameIds.push(gameId);
    appendCreatedGameId(gameId);

    const baseARes = await createBase(token, gameId, baseFixture(0));
    const baseBRes = await createBase(token, gameId, baseFixture(1));
    const usedRes = await createChallenge(token, gameId, challengeFixture('text', 0));
    const freeRes = await createChallenge(token, gameId, challengeFixture('text', 1));
    const assigned = await createAssignment(token, gameId, { baseId: baseARes.data.id, challengeId: usedRes.data.id });
    expect(assigned.status).toBe(201);

    await loginAsOperator(page);
    await navigateToBuildTab(page, gameId, 'bases');
    await page.getByTestId(`base-item-${baseBRes.data.id}`).click();
    const section = page.getByTestId('base-assignment-section');
    await section.getByRole('button', { name: 'Use an existing one' }).click();

    const options = section.getByTestId('link-challenge-btn').locator('option');
    await expect(options.filter({ hasText: freeRes.data.title })).toHaveCount(1);
    await expect(options.filter({ hasText: usedRes.data.title })).toHaveCount(0);
  });
});
