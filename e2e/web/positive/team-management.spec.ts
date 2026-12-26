// @scenarios P6
import { test, expect } from '@playwright/test';
import { loginAsOperator, navigateToBuildTab } from '../../shared/web-helpers';
import { createGame, deleteGame, getTeams } from '../../shared/api-client';
import { config } from '../../shared/config';
import { throwawayGameFixture } from '../../shared/fixtures';
import { appendCreatedGameId } from '../../shared/run-context';
import { getOperatorToken } from '../../shared/auth';

test.describe('Team management via web UI', () => {
  test.describe.configure({ mode: 'serial' });

  let token: string;
  let gameId: string;

  test.beforeAll(async () => {
    token = getOperatorToken();
    const gameRes = await createGame(token, throwawayGameFixture(config.runId, 'web-teams'));
    expect(gameRes.status).toBe(201);
    gameId = gameRes.data.id;
    appendCreatedGameId(gameId);
  });

  test.afterAll(async () => {
    if (gameId) {
      await deleteGame(token, gameId).catch(() => {});
    }
  });

  // P6: Create teams
  for (const name of ['Web Team Alpha', 'Web Team Beta']) {
    test(`P6: create ${name} via UI`, async ({ page }) => {
      await loginAsOperator(page);
      await navigateToBuildTab(page, gameId, 'teams');
      await page.getByTestId('new-entity-btn').click();

      await page.getByTestId('team-name-input').fill(name);
      await page.getByTestId('save-team').click();

      await expect
        .poll(async () => ((await getTeams(token, gameId)).data as Array<{ name: string }>).map((team) => team.name), { timeout: 10_000 })
        .toContain(name);
    });
  }

  test('P6: the list shows both teams, and a team shows its join code', async ({ page }) => {
    const teams = (await getTeams(token, gameId)).data as Array<{ id: string; name: string; joinCode: string }>;

    await loginAsOperator(page);
    await navigateToBuildTab(page, gameId, 'teams');
    for (const team of teams) await expect(page.getByTestId(`team-item-${team.id}`)).toContainText(team.name);

    await page.getByTestId(`team-item-${teams[0].id}`).click();
    await expect(page.getByTestId('team-join-code')).toContainText(teams[0].joinCode);
  });
});
