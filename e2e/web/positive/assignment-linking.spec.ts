// @scenarios P5
import { test, expect } from '@playwright/test';
import { loginAsOperator, navigateToBuildTab } from '../../shared/web-helpers';
import {
  createGame,
  deleteGame,
  createBase,
  createChallenge,
  getAssignments,
} from '../../shared/api-client';
import { config } from '../../shared/config';
import { throwawayGameFixture, baseFixture, challengeFixture } from '../../shared/fixtures';
import { appendCreatedGameId } from '../../shared/run-context';
import { getOperatorToken } from '../../shared/auth';

test.describe('Assignment linking via web UI', () => {
  test.describe.configure({ mode: 'serial' });

  let token: string;
  let gameId: string;
  let baseId: string;
  let challengeId: string;

  test.beforeAll(async () => {
    token = getOperatorToken();

    const gameRes = await createGame(token, throwawayGameFixture(config.runId, 'web-assignments'));
    expect(gameRes.status).toBe(201);
    gameId = gameRes.data.id;
    appendCreatedGameId(gameId);

    const baseRes = await createBase(token, gameId, baseFixture(0));
    expect(baseRes.status).toBe(201);
    baseId = baseRes.data.id;

    const chRes = await createChallenge(token, gameId, challengeFixture('text', 0));
    expect(chRes.status).toBe(201);
    challengeId = chRes.data.id;
  });

  test.afterAll(async () => {
    if (gameId) {
      await deleteGame(token, gameId).catch(() => {});
    }
  });

  // P5: Choose the challenge that waits at a base, in the base's own editor
  test('P5: assign challenge to base via UI', async ({ page }) => {
    await loginAsOperator(page);
    await navigateToBuildTab(page, gameId, 'bases');
    await page.getByTestId(`base-item-${baseId}`).click();

    const section = page.getByTestId('base-assignment-section');
    await section.getByRole('button', { name: 'Use an existing one' }).click();
    await section.getByTestId('link-challenge-btn').selectOption(challengeId);

    await expect
      .poll(async () => (await getAssignments(token, gameId)).data, { timeout: 10_000 })
      .toEqual([expect.objectContaining({ baseId, challengeId })]);
  });

  test('P5: the base list shows the base has a challenge', async ({ page }) => {
    await loginAsOperator(page);
    await navigateToBuildTab(page, gameId, 'bases');
    await expect(page.getByTestId(`base-item-${baseId}`)).toContainText('1 challenge');
  });
});
