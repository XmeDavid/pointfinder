// @scenarios P4, P13, P14
import { test, expect, type Page } from '@playwright/test';
import { loginAsOperator, navigateToBuildTab, openDrawerTab } from '../../shared/web-helpers';
import { createChallenge, createGame, deleteGame, getChallenges } from '../../shared/api-client';
import { config } from '../../shared/config';
import { throwawayGameFixture } from '../../shared/fixtures';
import { appendCreatedGameId } from '../../shared/run-context';
import { getOperatorToken } from '../../shared/auth';

const challengeItem = (page: Page, title: string) => page.locator('[data-testid^="challenge-item-"]', { hasText: title });

test.describe('Challenge management via web UI', () => {
  test.describe.configure({ mode: 'serial' });

  let token: string;
  let gameId: string;

  test.beforeAll(async () => {
    token = getOperatorToken();
    const gameRes = await createGame(token, throwawayGameFixture(config.runId, 'web-challenge-mgmt'));
    expect(gameRes.status).toBe(201);
    gameId = gameRes.data.id;
    appendCreatedGameId(gameId);
  });

  test.afterAll(async () => {
    if (gameId) {
      await deleteGame(token, gameId).catch(() => {});
    }
  });

  // P4: Create a challenge and give it a title
  test('P4: create challenge via UI form', async ({ page }) => {
    await loginAsOperator(page);
    await navigateToBuildTab(page, gameId, 'challenges');
    await page.getByTestId('new-entity-btn').click();

    await page.getByTestId('challenge-title-input').fill('Web Challenge Text');
    await page.getByTestId('answer-type-text').click();
    await page.getByTestId('points-input').fill('10');
    await page.getByTestId('save-challenge').click();

    await expect
      .poll(async () => (await getChallenges(token, gameId)).data, { timeout: 10_000 })
      .toEqual([expect.objectContaining({ title: 'Web Challenge Text', answerType: 'text', points: 10 })]);
  });

  // P13: Edit challenge title
  test('P13: edit challenge title via UI', async ({ page }) => {
    await loginAsOperator(page);
    await navigateToBuildTab(page, gameId, 'challenges');
    await challengeItem(page, 'Web Challenge Text').click();

    await page.getByTestId('challenge-title-input').fill('Web Challenge Renamed');
    await page.getByTestId('save-challenge').click();

    await expect
      .poll(async () => (await getChallenges(token, gameId)).data, { timeout: 10_000 })
      .toEqual([expect.objectContaining({ title: 'Web Challenge Renamed' })]);
    await page.reload();
    await openDrawerTab(page, 'challenges');
    await expect(challengeItem(page, 'Web Challenge Renamed')).toBeVisible();
  });

  // P14: Delete challenge
  test('P14: delete challenge via UI', async ({ page }) => {
    const created = await createChallenge(token, gameId, {
      title: 'Web Challenge To Delete',
      description: 'E2E delete test',
      answerType: 'text',
      points: 5,
    });
    expect(created.status).toBe(201);

    await loginAsOperator(page);
    await navigateToBuildTab(page, gameId, 'challenges');
    await challengeItem(page, 'Web Challenge To Delete').click();
    await page.getByTestId('delete-challenge-btn').click();
    await page.getByTestId('confirm-action-btn').click();

    await expect(challengeItem(page, 'Web Challenge To Delete')).toHaveCount(0);
    await expect(challengeItem(page, 'Web Challenge Renamed')).toBeVisible();
    const remaining = await getChallenges(token, gameId);
    expect((remaining.data as Array<{ title: string }>).map((challenge) => challenge.title)).toEqual(['Web Challenge Renamed']);
  });
});
