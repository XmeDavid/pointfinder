// @scenarios P18
import { test, expect } from '@playwright/test';
import { loginAsOperator, openNotificationSender } from '../../shared/web-helpers';
import { getNotifications } from '../../shared/api-client';
import { loadRunContext } from '../../shared/run-context';
import { getOperatorToken } from '../../shared/auth';
import { config } from '../../shared/config';

test.describe('Operator notifications via web UI', () => {
  test.describe.configure({ mode: 'serial' });

  let gameId: string;
  let teamId: string;
  let token: string;

  test.beforeAll(async () => {
    const ctx = loadRunContext();
    gameId = ctx.mainGameId;
    teamId = ctx.teamIds[0];
    token = getOperatorToken();
  });

  // P18: Navigate to notification sender in command mode
  test('P18: notification sender renders in command mode', async ({ page }) => {
    await loginAsOperator(page);
    await openNotificationSender(page, gameId);

    await expect(page.locator('text=/error|failed to load/i')).not.toBeVisible();

    await expect(page.getByTestId('notif-message')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('notif-send')).toBeVisible({ timeout: 10_000 });
  });

  // P18: Send to everyone, then to one team
  test('P18: send broadcast notification via UI', async ({ page }) => {
    const message = `E2E web broadcast ${config.runId}`;
    await loginAsOperator(page);
    await openNotificationSender(page, gameId);
    await page.getByTestId('notif-message').fill(message);
    await page.getByTestId('notif-send').click();

    await expect
      .poll(async () => (await getNotifications(token, gameId)).data, { timeout: 10_000 })
      .toContainEqual(expect.objectContaining({ message, targetTeamId: null }));
  });

  test('P18: send targeted notification to specific team via UI', async ({ page }) => {
    const message = `E2E web targeted ${config.runId}`;
    await loginAsOperator(page);
    await openNotificationSender(page, gameId);
    await page.getByTestId('recipient-specific').click();
    await page.getByTestId('notif-team-select').selectOption(teamId);
    await page.getByTestId('notif-message').fill(message);
    await page.getByTestId('notif-send').click();

    await expect
      .poll(async () => (await getNotifications(token, gameId)).data, { timeout: 10_000 })
      .toContainEqual(expect.objectContaining({ message, targetTeamId: teamId }));
  });

  // P18: Notification history is visible
  test('P18: sent notifications appear in history list', async ({ page }) => {
    await loginAsOperator(page);
    await openNotificationSender(page, gameId);
    await expect(
      page.getByTestId('recent-notification').filter({ hasText: `E2E web targeted ${config.runId}` }),
    ).toBeVisible({ timeout: 10_000 });
  });
});
