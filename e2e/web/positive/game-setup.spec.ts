// @scenarios P1, P2, P8
import { test, expect, type Page } from '@playwright/test';
import { loginAsOperator } from '../../shared/web-helpers';
import {
  createBase,
  createChallenge,
  createTeam,
  getGame,
  nfcLinkBase,
  deleteGame,
  updateGameStatus,
} from '../../shared/api-client';
import { config } from '../../shared/config';
import { throwawayGameFixture, baseFixture, challengeFixture } from '../../shared/fixtures';
import { appendCreatedGameId } from '../../shared/run-context';
import { getOperatorToken } from '../../shared/auth';

const newGameButton = (page: Page) => page.locator('[data-testid="create-game-btn"]:visible').first();

test.describe('Game setup via web UI', { tag: '@smoke' }, () => {
  test.describe.configure({ mode: 'serial' });

  let gameId: string;
  let token: string;

  test.beforeAll(async () => {
    token = getOperatorToken();
  });

  test.afterAll(async () => {
    if (gameId) {
      await updateGameStatus(token, gameId, 'ended').catch(() => {});
      await deleteGame(token, gameId).catch(() => {});
    }
  });

  // P1: Login and verify games list loads
  test('P1: games list page renders after login', async ({ page }) => {
    await loginAsOperator(page);
    await page.goto('/dashboard?view=organize');
    await expect(newGameButton(page)).toBeVisible({ timeout: 15_000 });
  });

  // P2: Create game via UI
  test('P2: create game via UI form', async ({ page }) => {
    const gameName = throwawayGameFixture(config.runId, 'web-setup').name;
    await loginAsOperator(page);
    await page.goto('/dashboard?view=organize');
    await newGameButton(page).click();
    await page.getByTestId('game-name-input').fill(gameName);
    await page.getByTestId('game-save-btn').click();

    // Creating a game opens it
    await page.waitForURL(/\/game\/[0-9a-f-]{36}/, { timeout: 15_000 });
    gameId = page.url().match(/\/game\/([0-9a-f-]{36})/)![1];
    appendCreatedGameId(gameId);

    await page.goto('/dashboard?view=organize');
    await expect(page.locator(`[data-testid="game-card-${gameId}"]`)).toContainText(gameName, { timeout: 10_000 });
  });

  // P8: Activate game via settings UI
  test('P8: activate game via settings', async ({ page }) => {
    // Pre-condition: set up bases, challenge, team via API so activation is possible
    const baseRes = await createBase(token, gameId, baseFixture(0));
    expect(baseRes.status).toBe(201);
    await nfcLinkBase(token, gameId, baseRes.data.id);

    const chRes = await createChallenge(token, gameId, challengeFixture('text', 0));
    expect(chRes.status).toBe(201);

    await createTeam(token, gameId, { name: 'Web Setup Team' });

    await loginAsOperator(page);
    await page.goto(`/game/${gameId}`);
    await expect(page.getByTestId('map-wrapper')).toBeVisible({ timeout: 15_000 });

    // Nothing is left to do, so the checklist offers Go live directly
    const goLiveBtn = page.getByTestId('go-live-btn');
    await expect(goLiveBtn).toBeVisible({ timeout: 5_000 });
    await goLiveBtn.click();

    // The running game opens the live view
    await expect(page.getByTestId('stats-bar')).toBeVisible({ timeout: 15_000 });
    expect((await getGame(token, gameId)).data.status).toBe('live');
  });
});
