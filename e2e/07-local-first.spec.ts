/**
 * 07 · 本地优先（A 方案 + 本地缓存）E2E（v1.0.0）
 *
 * 覆盖（与 docs/DECISIONS.md §I 对应）：
 *  - 后端不可达（弱网/断网）时：App 直接用本地缓存进入主页/房间，不出现连接失败页；
 *  - 请求审计：主页只请求 `/api/sync`（不请求 `/api/pk`、`/api/foods`）；房间只请求 `/api/pk` + `/api/sync`
 *    （不请求 `/api/foods`、`/api/room`）；`/api/pk` 响应不含 `me`；本地 PK 缓存只含对方数据；
 *  - 慢网乐观修正：PATCH 延迟 1.6s 时卡片立即更新（乐观），最终落库且刷新后仍为新值。
 *
 * 说明：E2E 的 App 壳由 Vite dev server 提供（真机里壳在 APK 内），因此「后端不可达」用
 * `context.route('**\/api/**', abort)` 模拟「服务器连不上」，等价于真机断网/后端停机场景。
 * 旧后端（无 `/api/sync`、`/api/pk`）404 回退由 `apps/mobile/src/lib/localSync.test.ts` 单测覆盖。
 */
import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  addTextFood,
  enterCode,
  readCode,
  registerAndOnboard,
  settle,
  uniqueUsername,
} from './helpers';

const API = 'http://127.0.0.1:8791';
const VIEWPORT = { width: 390, height: 844 };

async function apiAddText(
  request: import('@playwright/test').APIRequestContext,
  token: string,
  text: string,
): Promise<void> {
  const res = await request.post(`${API}/api/foods/text`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { text, client_request_id: randomUUID() },
  });
  expect(res.status(), `API 记录「${text}」`).toBe(201);
}

test('07-1 断网秒开：后端不可达时直接用本地缓存进入主页/房间，不出现连接失败页', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize(VIEWPORT);
  await registerAndOnboard(page, {
    username: uniqueUsername('lf'),
    nickname: '离线阿甲',
    avatarKey: 'peach',
  });
  await addTextFood(page, '苹果'); // Mock 固定 350
  await expect(page.getByTestId('home-weight-card')).toBeVisible();
  await expect(page.getByTestId('home-weight-value')).toContainText('80.0');
  // 先在线访问一次房间：缓存「未配对 + 我的连接码」
  await page.getByTestId('tab-room').click();
  await expect(page.getByTestId('room-code-input')).toBeVisible({ timeout: 10_000 });
  const codeOnline = await readCode(page.getByTestId('room-mycode'));
  await page.getByTestId('tab-home').click();
  await expect(page.getByTestId('food-card')).toHaveCount(1);

  // 模拟后端不可达（真机里 App 壳在本地，等价于断网/后端停机）
  await context.route('**/api/**', (route) => route.abort('connectionfailed'));
  try {
    await page.reload();
    // 不出现连接失败页，直接用本地缓存进入主页
    await expect(page.getByTestId('home-page')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('connection-error')).toHaveCount(0);
    await expect(page.getByTestId('food-card').filter({ hasText: '苹果' })).toBeVisible();
    await expect(page.getByTestId('home-weight-card')).toBeVisible();
    await expect(page.getByTestId('home-weight-value')).toContainText('80.0');

    // 房间：显示缓存的未配对状态与连接码
    await page.getByTestId('tab-room').click();
    await expect(page.getByTestId('room-code-input')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('room-pill')).toHaveText('未配对');
    await expect(page.getByTestId('connection-error')).toHaveCount(0);
    const codeOffline = await readCode(page.getByTestId('room-mycode'));
    expect(codeOffline, '后端不可达时应显示缓存的连接码').toBe(codeOnline);
  } finally {
    await context.unroute('**/api/**');
  }
});

test('07-2 请求审计：主页只拉 /api/sync；房间只拉 /api/pk + /api/sync；PK 仅含对方数据', async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(150_000);
  await page.setViewportSize(VIEWPORT);

  // 记录 App 发出的 /api 请求（METHOD + path）
  const calls: string[] = [];
  page.on('request', (req) => {
    try {
      const u = new URL(req.url());
      if (u.pathname.startsWith('/api/')) calls.push(`${req.method()} ${u.pathname}`);
    } catch {
      /* ignore */
    }
  });

  await registerAndOnboard(page, {
    username: uniqueUsername('lfa'),
    nickname: '阿甲',
    avatarKey: 'peach',
  });
  await addTextFood(page, '苹果'); // 350

  // 先在线进一次房间，取得 A 的连接码
  await page.getByTestId('tab-room').click();
  await expect(page.getByTestId('room-code-input')).toBeVisible({ timeout: 10_000 });
  const codeA = await readCode(page.getByTestId('room-mycode'));

  // B：独立上下文注册并记 鸡蛋配牛奶 280，用 A 的码配对
  const ctxB = await browser.newContext({
    baseURL: 'http://127.0.0.1:5199',
    viewport: VIEWPORT,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  const pageB = await ctxB.newPage();
  await registerAndOnboard(pageB, {
    username: uniqueUsername('lfb'),
    nickname: '阿乙',
    avatarKey: 'leaf',
  });
  const tokenB = await pageB.evaluate(() => localStorage.getItem('rp.token'));
  expect(tokenB, 'B 应有 rp.token').toBeTruthy();
  await apiAddText(request, tokenB!, '鸡蛋配牛奶'); // 280
  await pageB.getByTestId('tab-room').click();
  await expect(pageB.getByTestId('room-code-input')).toBeVisible({ timeout: 10_000 });
  await enterCode(pageB, codeA);
  await expect(pageB.getByTestId('room-preview')).toBeVisible({ timeout: 10_000 });
  await pageB.getByTestId('room-preview-confirm').click();
  await expect(pageB.getByTestId('room-buddy-card')).toHaveCount(1, { timeout: 15_000 });

  // ---------- 主页：只请求 /api/sync ----------
  calls.length = 0;
  await page.goto('/#/home');
  await page.reload();
  await expect(page.getByTestId('home-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-testid="food-card"][data-food-name="苹果"]')).toHaveAttribute(
    'data-calories',
    '350',
    { timeout: 15_000 },
  );
  // 等一次刷新触发的同步完成
  const syncHome = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/sync' && r.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await page.getByTestId('home-refresh').click();
  await syncHome;
  await page.waitForTimeout(300);
  const homeCalls = calls.splice(0);
  expect(homeCalls, `主页应请求 /api/sync：${homeCalls.join(', ')}`).toContain('GET /api/sync');
  expect(homeCalls, `主页不应请求 /api/pk：${homeCalls.join(', ')}`).not.toContain('GET /api/pk');
  expect(homeCalls, `主页不应再请求 /api/foods（/api/sync 已聚合）：${homeCalls.join(', ')}`).not.toContain(
    'GET /api/foods',
  );

  // ---------- 房间：只请求 /api/pk + /api/sync；PK 响应不含 me ----------
  calls.length = 0;
  const pkPromise = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/pk' && r.request().method() === 'GET',
    { timeout: 15_000 },
  );
  await page.getByTestId('tab-room').click();
  const pkResp = await pkPromise;
  await expect(page.getByTestId('room-buddy-card')).toHaveCount(1, { timeout: 15_000 });
  await settle(page);
  await expect(page.getByTestId('room-card-me-total')).toContainText(/350\s*大卡/);
  await expect(page.getByTestId('room-card-other-total')).toContainText(/280\s*大卡/);
  await page.waitForTimeout(300);

  const pkBody = await pkResp.json();
  expect(pkBody.paired, '/api/pk 已配对').toBe(true);
  expect(Array.isArray(pkBody.rooms), '/api/pk 应返回 rooms 数组').toBe(true);
  expect(pkBody.rooms.length, '应只有 1 个饭搭子').toBe(1);
  const pkRoom = pkBody.rooms[0];
  expect(pkRoom.other?.nickname, 'PK 房间应含对方昵称').toBe('阿乙');
  expect(Object.prototype.hasOwnProperty.call(pkRoom, 'me'), 'PK 响应房间不应包含 me').toBe(false);
  expect(Object.prototype.hasOwnProperty.call(pkRoom, 'me_total'), 'PK 响应房间不应包含 me_total').toBe(false);
  expect(JSON.stringify(pkBody), 'PK 响应不应泄露「我」的食物').not.toContain('苹果');
  expect(JSON.stringify(pkBody), 'PK 响应应含对方食物').toContain('鸡蛋配牛奶');

  const roomCalls = calls.splice(0);
  expect(roomCalls, `房间应请求 /api/pk：${roomCalls.join(', ')}`).toContain('GET /api/pk');
  expect(roomCalls, `房间应请求 /api/sync：${roomCalls.join(', ')}`).toContain('GET /api/sync');
  expect(roomCalls, `房间不应请求 /api/foods：${roomCalls.join(', ')}`).not.toContain('GET /api/foods');
  expect(roomCalls, `房间不应请求 /api/room：${roomCalls.join(', ')}`).not.toContain('GET /api/room');

  // ---------- 本地存储：自有数据在本地；PK 缓存只含对方数据 ----------
  const today = String(pkBody.today);
  const store = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('rp.data.'));
    return key ? { key, data: JSON.parse(localStorage.getItem(key) ?? 'null') } : null;
  });
  expect(store?.data, 'localStorage 应存在 rp.data.<server>_<userId>').toBeTruthy();
  expect(store!.key, '缓存键应形如 rp.data.<server>_<userId>').toMatch(/^rp\.data\..+_[0-9a-f-]{8,}$/i);
  expect(JSON.stringify(store!.data), '本地数据应含自有食物').toContain('苹果');
  const localPk = store!.data.pk?.[today];
  expect(localPk, `本地 PK 缓存应含今天 ${today}`).toBeTruthy();
  const localRoom = localPk.rooms?.[0];
  expect(localRoom, '本地 PK 缓存应有房间').toBeTruthy();
  expect(localRoom.other?.nickname, '本地 PK 缓存含对方昵称').toBe('阿乙');
  expect(Object.prototype.hasOwnProperty.call(localRoom, 'me'), '本地 PK 缓存房间不应包含 me').toBe(false);
  const pkJson = JSON.stringify(localPk);
  expect(pkJson, '本地 PK 缓存不应包含「我」的食物').not.toContain('苹果');
  expect(pkJson, '本地 PK 缓存应包含对方食物').toContain('鸡蛋配牛奶');

  await ctxB.close();
});

test('07-3 慢网乐观修正：PATCH 延迟 1.6s 时卡片立即更新，最终落库且刷新后保留', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(VIEWPORT);
  await registerAndOnboard(page, { nickname: '弱网阿丙', avatarKey: 'cloud' });
  await addTextFood(page, '苹果');
  const card = page.locator('[data-testid="food-card"][data-food-name="苹果"]');
  await expect(card).toHaveAttribute('data-calories', '350');

  let patchInFlightHit = false;
  await page.route('**/api/foods/*', async (route) => {
    if (route.request().method() === 'PATCH') {
      patchInFlightHit = true;
      await new Promise((r) => setTimeout(r, 1600));
    }
    await route.continue();
  });

  const patchResp = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && new URL(r.url()).pathname.startsWith('/api/foods/'),
    { timeout: 20_000 },
  );

  await card.click();
  await expect(page.getByTestId('detail-sheet')).toBeVisible();
  await page.getByTestId('detail-edit').click();
  await expect(page.getByTestId('edit-sheet')).toBeVisible();
  await page.getByTestId('edit-calories').fill('333');

  const t0 = Date.now();
  await page.getByTestId('edit-save').click();
  await expect(page.getByTestId('edit-sheet')).toHaveCount(0);
  // PATCH 还在途中（≥1.6s），卡片应已乐观更新为 333
  await expect(card).toHaveAttribute('data-calories', '333', { timeout: 1000 });
  const elapsed = Date.now() - t0;
  expect(elapsed, `卡片应在 PATCH 返回前更新（实际 ${elapsed}ms）`).toBeLessThan(1400);
  expect(patchInFlightHit, '应已发出 PATCH 请求（可能仍在 1.6s 延迟中）').toBe(true);
  await expect(page.getByTestId('detail-calories')).toHaveText('333 大卡');

  // 等 PATCH 真正完成并校验服务端落库值
  const resp = await patchResp;
  expect(resp.ok(), 'PATCH 最终应成功').toBe(true);
  const body = await resp.json();
  const kcal = body?.food?.calories_kcal ?? body?.calories_kcal;
  expect(kcal, 'PATCH 响应热量应为 333').toBe(333);

  // 刷新后仍为 333（乐观更新已落库，不是纯本地假象）
  await page.unroute('**/api/foods/*');
  await page.reload();
  await expect(page.locator('[data-testid="food-card"][data-food-name="苹果"]')).toHaveAttribute(
    'data-calories',
    '333',
    { timeout: 15_000 },
  );
});
