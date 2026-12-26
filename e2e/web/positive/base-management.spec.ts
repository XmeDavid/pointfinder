// @scenarios P3, P13, P14
import { test, expect, type Page } from '@playwright/test';
import { loginAsOperator, navigateToBuildTab, openDrawerTab, placeBase } from '../../shared/web-helpers';
import { createBase, createGame, deleteGame, getBases } from '../../shared/api-client';
import { config } from '../../shared/config';
import { throwawayGameFixture } from '../../shared/fixtures';
import { appendCreatedGameId } from '../../shared/run-context';
import { getOperatorToken } from '../../shared/auth';

const baseItem = (page: Page, name: string) => page.locator('[data-testid^="base-item-"]', { hasText: name });

test.describe('Base management via web UI', () => {
  test.describe.configure({ mode: 'serial' });

  let token: string;
  let gameId: string;

  test.beforeAll(async () => {
    token = getOperatorToken();
    const gameRes = await createGame(token, throwawayGameFixture(config.runId, 'web-base-mgmt'));
    expect(gameRes.status).toBe(201);
    gameId = gameRes.data.id;
    appendCreatedGameId(gameId);
  });

  test.afterAll(async () => {
    if (gameId) {
      await deleteGame(token, gameId).catch(() => {});
    }
  });

  // P3: Place a base by coordinates, then name it
  test('P3: create base via UI form', async ({ page }) => {
    await loginAsOperator(page);
    await navigateToBuildTab(page, gameId, 'bases');
    await placeBase(page, '38.7223, -9.1393');

    await page.getByTestId('base-name-input').fill('Web Base 0');
    await page.getByTestId('save-base-btn').click();

    await expect
      .poll(async () => (await getBases(token, gameId)).data, { timeout: 10_000 })
      .toEqual([expect.objectContaining({ name: 'Web Base 0', lat: 38.7223, lng: -9.1393 })]);
  });

  // P13: Edit base name
  test('P13: edit base name via UI', async ({ page }) => {
    await loginAsOperator(page);
    await navigateToBuildTab(page, gameId, 'bases');
    await baseItem(page, 'Web Base 0').click();

    await page.getByTestId('base-name-input').fill('Web Base Renamed');
    await page.getByTestId('save-base-btn').click();

    await expect
      .poll(async () => (await getBases(token, gameId)).data, { timeout: 10_000 })
      .toEqual([expect.objectContaining({ name: 'Web Base Renamed' })]);
    await page.reload();
    await openDrawerTab(page, 'bases');
    await expect(baseItem(page, 'Web Base Renamed')).toBeVisible();
  });

  // P14: Delete base
  test('P14: delete base via UI', async ({ page }) => {
    const created = await createBase(token, gameId, {
      name: 'Web Base To Delete',
      description: 'E2E delete test',
      lat: 38.725,
      lng: -9.15,
    });
    expect(created.status).toBe(201);

    await loginAsOperator(page);
    await navigateToBuildTab(page, gameId, 'bases');
    await baseItem(page, 'Web Base To Delete').click();
    await page.getByTestId('delete-base-btn').click();
    await page.getByTestId('confirm-action-btn').click();

    await expect(baseItem(page, 'Web Base To Delete')).toHaveCount(0);
    await expect(baseItem(page, 'Web Base Renamed')).toBeVisible();
    const remaining = await getBases(token, gameId);
    expect((remaining.data as Array<{ name: string }>).map((base) => base.name)).toEqual(['Web Base Renamed']);
  });
});
