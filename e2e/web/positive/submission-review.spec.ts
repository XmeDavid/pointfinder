// @scenarios P11, P12
import { randomUUID } from 'crypto';
import { test, expect } from '@playwright/test';
import { loginAsOperator, navigateToGameWorkspace } from '../../shared/web-helpers';
import {
  submitAnswer,
  playerCheckIn,
  getLeaderboard,
  getSubmissions,
} from '../../shared/api-client';
import { loadRunContext } from '../../shared/run-context';
import { getOperatorToken, getPlayerToken } from '../../shared/auth';

test.describe('Submission review via web UI', () => {
  test.describe.configure({ mode: 'serial' });

  let gameId: string;
  let baseIds: string[];
  let challengeIds: string[];
  let teamIds: string[];
  let operatorToken: string;
  let playerToken: string;
  let approveId: string;
  let rejectId: string;

  test.beforeAll(async () => {
    const ctx = loadRunContext();
    gameId = ctx.mainGameId;
    baseIds = ctx.baseIds;
    challengeIds = ctx.challengeIds;
    teamIds = ctx.teamIds;
    operatorToken = getOperatorToken();
    playerToken = getPlayerToken();

    // Two answers sent by the team, one to approve and one to reject
    approveId = await sendAnswer(2, 'web-review-answer');
    rejectId = await sendAnswer(1, 'web-reject-answer');
  });

  async function sendAnswer(index: number, answer: string): Promise<string> {
    expect((await playerCheckIn(playerToken, gameId, baseIds[index])).status).toBe(200);
    const sent = await submitAnswer(playerToken, gameId, {
      baseId: baseIds[index],
      challengeId: challengeIds[index],
      answer,
      idempotencyKey: randomUUID(),
    });
    expect([200, 201]).toContain(sent.status);
    return sent.data.id;
  }

  async function submission(id: string) {
    const all = (await getSubmissions(operatorToken, gameId)).data as Array<Record<string, unknown>>;
    return all.find((entry) => entry.id === id);
  }

  // P11: Open an answer in Review and approve it
  test('P11: approve submission via UI', async ({ page }) => {
    await loginAsOperator(page);
    await navigateToGameWorkspace(page, gameId, 'review');
    await page.getByTestId(`submission-card-${approveId}`).click();
    await expect(page.getByTestId('review-overlay')).toContainText('web-review-answer');

    await page.getByTestId('points-input').fill('10');
    await page.getByTestId('approve-btn').click();

    await expect
      .poll(() => submission(approveId), { timeout: 10_000 })
      .toMatchObject({ status: 'approved', points: 10 });
  });

  // P11: Reject another submission via UI, with a word for the team
  test('P11: reject submission via UI', async ({ page }) => {
    await loginAsOperator(page);
    await navigateToGameWorkspace(page, gameId, 'review');
    await page.getByTestId(`submission-card-${rejectId}`).click();

    await page.getByTestId('feedback-input').fill('E2E rejection test');
    await page.getByTestId('reject-btn').click();

    await expect
      .poll(() => submission(rejectId), { timeout: 10_000 })
      .toMatchObject({ status: 'rejected', feedback: 'E2E rejection test' });
  });

  // P12: Leaderboard reflects approved submission
  test('P12: leaderboard updates after submission approval', async ({ page }) => {
    const board = (await getLeaderboard(operatorToken, gameId)).data as Array<{ teamId: string; teamName: string; points: number }>;
    const team = board.find((entry) => entry.teamId === teamIds[0])!;
    expect(team.points).toBeGreaterThanOrEqual(10);

    await loginAsOperator(page);
    await navigateToGameWorkspace(page, gameId, 'command');
    const row = page.getByTestId('leaderboard-entry').filter({ hasText: team.teamName });
    if (!(await row.isVisible())) await page.getByTestId('leaderboard-toggle').click();
    await expect(row).toContainText(String(team.points));
  });
});
