/**
 * 06 · 360×640 小屏布局实测 + 多饭搭子横向卡 + 全屏详情 + 房间历史视图证据
 * （提示词 §11.5 / §14.3 视觉商品 17 / §14.4 E2E-16 / 用户追加需求 m02854）。
 *
 * 覆盖：
 *  - 360×640 视口下：主页、房间未配对、我的、体重、房间已配对（多卡横滑）、全屏详情、历史视图，全部无横向滚动/溢出；
 *  - 房间 6 格码一行不折行、单格最小高度 ≥ 44px；`room-next` 可滚动到达且不被底部导航遮挡；
 *  - 已配对页（m04144-6）：`room-buddy-list` 纵向全宽卡片堆叠、无横向滚动、「添加饭搭子」入口可见；卡内「我 / 对方」热量数字不重叠、PK 分割条按占比偏移；
 *  - 全屏详情（m04144-7）：两列（中间分割线）各列纵向逐行排满：5 条记录 → 5 行、无 `+N`、行内名称完整、不横向溢出；PK 条几何与列表卡一致；
 *  - 房间历史（昨天）：仅显示昨天已配对的饭搭子（今天新配的不出现）；pill「已配对 · 历史PK」、
 *    标题「一起吃出更好的自己」/副标题「那天的热量对比」、详情「和{nick}的 PK」+「当天热量」、无「今日」、无今日 CTA；
 *  - 截图写入 `docs/evidence/`：20-home-360、21-room-unpaired-360、22-me-360、23-weight-360、
 *    24-room-paired-360、24b-room-paired-foods-360、24c-room-detail-360、24d-room-paired-list-360、25-room-history-360、
 *    25b-room-history-detail-360、26-room-history-390。
 *
 * 历史视图的构造方式（仅测试用，不动产品代码）：通过 `node:sqlite` 直连 E2E 后端数据库
 * `.e2e-data/app.db`，把 A/B 各一条当天食物移到昨天，并把 A-B 房间的 `paired_date` 改成昨天
 * ——等价于「两人昨天就已配对、昨天各有一条记录」的真实历史数据（A-C 房间保持今天配对，
 * 用于验证历史日期不显示今天才配对的饭搭子）。服务端读历史视图时会按 food_entries 自动补建 `pk_days`。
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { addTextFood, enterCode, expectPkBar, readCode, registerAndOnboard, settle, shot, uniqueUsername, type Account } from './helpers';

const API = 'http://127.0.0.1:8791';
const VIEWPORT_360 = { width: 360, height: 640 };

/** 文档不得横向滚动（比元素级检查更贴近用户体感）。 */
async function expectNoHorizontalScroll(page: Page, where: string): Promise<void> {
  // 转场动画期间 route-view 有 translateX，先等动画结束再量（避免把过渡位移误判成溢出）
  await settle(page);
  const m = await page.evaluate(() => ({
    shellSw: (document.querySelector('.app-shell') as HTMLElement | null)?.scrollWidth ?? 0,
    shellCw: (document.querySelector('.app-shell') as HTMLElement | null)?.clientWidth ?? 0,
    vw: window.innerWidth,
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    x: window.scrollX,
  }));
  expect(m.doc, `${where}: 文档出现横向滚动（scrollWidth=${m.doc} > ${m.vw}）`).toBeLessThanOrEqual(m.vw + 1);
  expect(m.body, `${where}: body 出现横向滚动（scrollWidth=${m.body} > ${m.vw}）`).toBeLessThanOrEqual(m.vw + 1);
  // 纵向滚动容器是 .app-shell（overflow-x:hidden + flex stretch 使其成为滚动盒），横向也必须不溢出
  expect(m.shellSw, `${where}: .app-shell 出现横向滚动（scrollWidth=${m.shellSw} > ${m.shellCw}）`).toBeLessThanOrEqual(m.shellCw + 1);
  expect(m.x, `${where}: 页面被横向滚动了`).toBe(0);
}

/** 回顶（滚动容器是 .app-shell；window.scrollTo 在此布局下不生效）。 */
async function scrollTopOf(page: Page): Promise<void> {
  await page.evaluate(() => {
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (shell) shell.scrollTop = 0;
    window.scrollTo(0, 0);
  });
}

/** 滚到页底（让底部内容完整露出在固定底栏之上）。 */
async function scrollToBottom(page: Page): Promise<void> {
  await page.evaluate(() => {
    const shell = document.querySelector('.app-shell') as HTMLElement | null;
    if (shell) shell.scrollTop = shell.scrollHeight;
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
}

/** 元素横向必须完整落在视口内（允许 1px 舍入/轻微旋转误差）。 */
async function expectHorizontallyInViewport(locator: Locator, where: string, tolerance = 1): Promise<void> {
  const box = await locator.boundingBox();
  expect(box, `${where}: 元素不可见`).not.toBeNull();
  expect(box!.x, `${where}: 左边缘超出视口（x=${box!.x}）`).toBeGreaterThanOrEqual(-tolerance);
  expect(box!.x + box!.width, `${where}: 右边缘超出视口（right=${box!.x + box!.width}）`).toBeLessThanOrEqual(360 + tolerance);
}

async function expectSameRow(locators: Locator[], where: string, tolerance = 2): Promise<void> {
  expect(locators.length, `${where}: 行内元素数量为 0`).toBeGreaterThan(0);
  // 等转场动画稳定再量几何（见 helpers.settle 注释）
  await settle(locators[0]!.page());
  const boxes = [];
  for (const loc of locators) {
    const box = await loc.boundingBox();
    expect(box, `${where}: 行内元素不可见`).not.toBeNull();
    boxes.push(box!);
  }
  const top = boxes[0]!.y;
  for (const [i, b] of boxes.entries()) {
    expect(Math.abs(b.y - top), `${where}: 第 ${i + 1} 个元素换行（y=${b.y.toFixed(1)}，首项 y=${top.toFixed(1)}）`).toBeLessThanOrEqual(tolerance);
  }
}

/** 同一张 PK 卡里「我」与「对方」热量数字不得重叠（4 位数/窄屏也不压字）。 */
async function expectTotalsNotOverlapping(card: Locator, where: string): Promise<void> {
  const me = await card.getByTestId('room-card-me-total').boundingBox();
  const other = await card.getByTestId('room-card-other-total').boundingBox();
  const cardBox = await card.boundingBox();
  expect(me, `${where}: 看不到我的合计`).not.toBeNull();
  expect(other, `${where}: 看不到对方合计`).not.toBeNull();
  expect(cardBox, `${where}: 看不到卡片`).not.toBeNull();
  expect(me!.x, `${where}: 我的合计超出卡片左缘`).toBeGreaterThanOrEqual(cardBox!.x - 1);
  expect(me!.x + me!.width, `${where}: 我的合计与对方合计重叠（me.right=${(me!.x + me!.width).toFixed(1)} > other.x=${other!.x.toFixed(1)}）`).toBeLessThanOrEqual(
    other!.x + 1,
  );
  expect(other!.x + other!.width, `${where}: 对方合计超出卡片右缘`).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 1);
}

function prevDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

/**
 * 构造「昨天已配对 + 昨天各一条记录」的历史数据（仅 E2E，多饭搭子版）：
 * - 只把 A-B 房间（roomAbId）的 paired_date 改成昨天，A-C 房间保持今天；
 * - 把 A 的 `aFoodName` 与 B 的 `bFoodName` 当天记录移到昨天。
 * 返回昨天双方热量合计，用于与页面展示值核对。
 */
function buildYesterdayHistory(
  a: Account,
  b: Account,
  aFoodName: string,
  bFoodName: string,
  today: string,
  roomAbId: string,
): { yesterday: string; meTotal: number; otherTotal: number } {
  const dbPath = path.resolve(process.cwd(), '.e2e-data', 'app.db');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const yesterday = prevDate(today);
    const findUser = db.prepare('SELECT id FROM users WHERE username = ?');
    const userA = findUser.get(a.username) as { id: string } | undefined;
    const userB = findUser.get(b.username) as { id: string } | undefined;
    if (!userA || !userB) throw new Error('E2E 历史数据构造失败：找不到测试用户');
    const moveFood = db.prepare(
      'UPDATE food_entries SET date = ? WHERE id IN (SELECT id FROM food_entries WHERE user_id = ? AND food_name = ? AND date = ? LIMIT 1)',
    );
    const movedA = moveFood.run(yesterday, userA.id, aFoodName, today);
    const movedB = moveFood.run(yesterday, userB.id, bFoodName, today);
    if (movedA.changes !== 1) throw new Error(`E2E 历史数据构造失败：A 的「${aFoodName}」未移动`);
    if (movedB.changes !== 1) throw new Error(`E2E 历史数据构造失败：B 的「${bFoodName}」未移动`);
    const roomUpdate = db.prepare('UPDATE rooms SET paired_date = ? WHERE id = ? AND unbound_at IS NULL').run(yesterday, roomAbId);
    if (roomUpdate.changes !== 1) throw new Error(`E2E 历史数据构造失败：房间 ${roomAbId} 未更新 paired_date`);
    const sums = db
      .prepare('SELECT user_id AS userId, COALESCE(SUM(calories_kcal), 0) AS total, COUNT(*) AS cnt FROM food_entries WHERE date = ? GROUP BY user_id')
      .all(yesterday) as { userId: string; total: number; cnt: number }[];
    const me = sums.find((s) => s.userId === userA.id);
    const other = sums.find((s) => s.userId === userB.id);
    return { yesterday, meTotal: Number(me?.total ?? 0), otherTotal: Number(other?.total ?? 0) };
  } finally {
    db.close();
  }
}

async function tokenOf(page: Page): Promise<string> {
  const token = await page.evaluate(() => localStorage.getItem('rp.token'));
  expect(token, 'localStorage 中应有 rp.token').toBeTruthy();
  return token!;
}

async function apiAddText(request: import('@playwright/test').APIRequestContext, token: string, text: string, label: string) {
  const res = await request.post(`${API}/api/foods/text`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { text, client_request_id: randomUUID() },
  });
  expect(res.status(), `${label} 记录「${text}」`).toBe(201);
  return (await res.json()).food as { food_name: string; calories_kcal: number };
}

test('360×640：主页/房间多卡横滑/全屏详情/历史 布局与截图', async ({ page, browser, request }) => {
  test.setTimeout(180_000);
  await page.setViewportSize(VIEWPORT_360);

  // ---------- A：注册 + 建档（360 小屏）；共 6 条记录：520+350+180+280+368+300 = 1998 ----------
  const a = await registerAndOnboard(page, {
    username: uniqueUsername('a360'),
    nickname: '小美',
    height: '160',
    weight: '60',
    avatarKey: 'peach',
  });
  const tokenA = await tokenOf(page);
  await addTextFood(page, '一碗牛肉面'); // Mock 固定 520，走真实 UI 文字链路；稍后移到昨天作历史
  for (const text of ['苹果', '沙拉', '鸡蛋配牛奶', '薯片', '饺子']) {
    await apiAddText(request, tokenA, text, 'A 补充');
  }
  const A_TODAY_TOTAL = 1998;

  // ---------- 主页 360 ----------
  await page.reload();
  await expect(page.getByTestId('food-card').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('food-card')).toHaveCount(6);
  await expectNoHorizontalScroll(page, '主页 360');
  for (const card of await page.getByTestId('food-card').all()) {
    await expectHorizontallyInViewport(card, '主页 360 食物卡');
  }
  const fab = page.getByTestId('home-fab');
  await expect(fab).toBeVisible();
  await expectHorizontallyInViewport(fab, '主页 360 FAB');
  const fabBox = (await fab.boundingBox())!;
  expect(fabBox.width, 'FAB 热区/尺寸应 ≥ 48px').toBeGreaterThanOrEqual(48);
  expect(fabBox.y + fabBox.height, 'FAB 应完整在 640 高度内').toBeLessThanOrEqual(640);
  const tabbar = page.getByTestId('tabbar');
  const tabBox = (await tabbar.boundingBox())!;
  expect(Math.round(tabBox.width), 'tabbar 应铺满 360 宽').toBe(360);
  for (const key of ['tab-home', 'tab-room', 'tab-me']) await expect(page.getByTestId(key)).toBeVisible();
  await scrollTopOf(page);
  await shot(page, '20-home-360.png');

  // ---------- 房间·未配对 360 ----------
  await page.getByTestId('tab-room').click();
  await expect(page.getByTestId('room-code-input')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('room-pill')).toHaveText('未配对');
  await expectNoHorizontalScroll(page, '房间未配对 360');
  const cells = await page.locator('.room-code-cell').all();
  expect(cells.length, '连接码应有 6 格').toBe(6);
  await expectSameRow(cells, '连接码 6 格一行');
  for (const [i, cell] of cells.entries()) {
    const box = (await cell.boundingBox())!;
    expect(box.height, `第 ${i + 1} 格最小高度应 ≥ 44px`).toBeGreaterThanOrEqual(44);
    await expectHorizontallyInViewport(cell, `连接码第 ${i + 1} 格`);
  }
  // 未配对也不出现对比卡列表
  await expect(page.getByTestId('room-buddy-card')).toHaveCount(0);
  await scrollTopOf(page);
  await shot(page, '21-room-unpaired-360.png');

  // 「下一步」可滚动到达，且不被固定底部导航遮挡
  const roomNext = page.getByTestId('room-next');
  await roomNext.scrollIntoViewIfNeeded();
  await expect(roomNext).toBeVisible();
  const nextBox = (await roomNext.boundingBox())!;
  const tabBoxNow = (await tabbar.boundingBox())!;
  expect(nextBox.y + nextBox.height, '「下一步」应完整出现在 640 高度内').toBeLessThanOrEqual(640);
  expect(nextBox.y + nextBox.height, '「下一步」不应被底部导航遮挡').toBeLessThanOrEqual(tabBoxNow.y + 1);

  const codeA = await readCode(page.getByTestId('room-mycode'));

  // ---------- 我的 360 ----------
  await page.getByTestId('tab-me').click();
  await expect(page.getByTestId('me-nickname')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('me-nickname')).toHaveText('小美');
  await expect(page.getByTestId('me-username')).toHaveText(`@${a.username}`);
  await expectNoHorizontalScroll(page, '我的 360');
  await expectHorizontallyInViewport(page.getByTestId('me-weight-card'), '我的 360 体重卡');
  await scrollTopOf(page);
  await shot(page, '22-me-360.png');

  // ---------- 体重 360 ----------
  await page.getByTestId('me-weight-card').click();
  await expect(page.getByTestId('weight-current-value')).toBeVisible({ timeout: 10_000 });
  await expectNoHorizontalScroll(page, '体重 360');
  await expectHorizontallyInViewport(page.getByTestId('weight-current-value'), '体重 360 当前值');
  await expectHorizontallyInViewport(page.getByTestId('weight-today-card'), '体重 360 今日卡');
  await scrollTopOf(page);
  await shot(page, '23-weight-360.png');

  // ---------- B：独立 360 上下文，记 鸡蛋配牛奶 280 + 苹果 350 = 630；用 A 的码配对 ----------
  const ctxB = await browser.newContext({
    baseURL: 'http://127.0.0.1:5199',
    viewport: VIEWPORT_360,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  const pageB = await ctxB.newPage();
  const b = await registerAndOnboard(pageB, {
    username: uniqueUsername('b360'),
    nickname: '小刚',
    height: '176',
    weight: '75',
    avatarKey: 'leaf',
  });
  const tokenB = await tokenOf(pageB);
  const addedB = [await apiAddText(request, tokenB, '鸡蛋配牛奶', 'B'), await apiAddText(request, tokenB, '苹果', 'B')];

  await pageB.getByTestId('tab-room').click();
  await expect(pageB.getByTestId('room-code-input')).toBeVisible({ timeout: 10_000 });
  await enterCode(pageB, codeA);
  await expect(pageB.getByTestId('room-preview')).toBeVisible({ timeout: 10_000 });
  await expect(pageB.getByTestId('room-preview')).toContainText('小美');
  await pageB.getByTestId('room-preview-confirm').click();
  await expect(pageB.getByTestId('room-buddy-card')).toHaveCount(1, { timeout: 15_000 });
  const cardB = pageB.getByTestId('room-buddy-card').first();
  await expect(cardB.getByTestId('room-card-me-total')).toContainText(/630\s*大卡/);
  await expect(cardB.getByTestId('room-card-other-total')).toContainText(/1998\s*大卡/);
  // B 视角 630 / 2628 = 0.2397 → 对方更多 → 分割点偏左
  await expectPkBar(cardB.getByTestId('room-card-bar'), 630, A_TODAY_TOTAL, 'B 看 A（偏左）');
  await expectNoHorizontalScroll(pageB, '房间已配对 B 360');
  const roomAbId = await cardB.getAttribute('data-room-id');
  expect(roomAbId, 'B 卡应带 data-room-id').toMatch(/^[0-9a-f-]{8,}$/i);

  // ---------- C：独立 360 上下文，记 鸡蛋配牛奶 280；用同一个码（码复用）配对 A ----------
  const ctxC = await browser.newContext({
    baseURL: 'http://127.0.0.1:5199',
    viewport: VIEWPORT_360,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  const pageC = await ctxC.newPage();
  const c = await registerAndOnboard(pageC, {
    username: uniqueUsername('c360'),
    nickname: '小丽',
    height: '162',
    weight: '55',
    avatarKey: 'cloud',
  });
  const tokenC = await tokenOf(pageC);
  await apiAddText(request, tokenC, '鸡蛋配牛奶', 'C');
  await pageC.getByTestId('tab-room').click();
  await expect(pageC.getByTestId('room-code-input')).toBeVisible({ timeout: 10_000 });
  await enterCode(pageC, codeA);
  await expect(pageC.getByTestId('room-preview')).toContainText('小美');
  await pageC.getByTestId('room-preview-confirm').click();
  await expect(pageC.getByTestId('room-buddy-card')).toHaveCount(1, { timeout: 15_000 });
  await expect(pageC.getByTestId('room-buddy-card').first().getByTestId('room-card-me-total')).toContainText(/280\s*大卡/);
  await expect(pageC.getByTestId('room-buddy-card').first().getByTestId('room-card-other-total')).toContainText(/1998\s*大卡/);
  await expectPkBar(
    pageC.getByTestId('room-buddy-card').first().getByTestId('room-card-bar'),
    280,
    A_TODAY_TOTAL,
    'C 看 A（偏左）',
  );

  // ---------- 构造昨天历史：A 的「一碗牛肉面」520、B 的「鸡蛋配牛奶」280 → 昨天；仅 A-B 房间 paired_date → 昨天 ----------
  const health = await (await request.get(`${API}/api/health`)).json();
  expect(typeof health.today, 'health.today 应为 YYYY-MM-DD').toBe('string');
  const history = buildYesterdayHistory(a, b, '一碗牛肉面', addedB[0]!.food_name, health.today, roomAbId!);
  expect(history.meTotal, 'A 昨天合计应等于 520').toBe(520);
  expect(history.otherTotal, 'B 昨天合计应等于 280').toBe(280);
  const A_TODAY_AFTER_MOVE = A_TODAY_TOTAL - 520; // 1478（5 条：苹果 350、沙拉 180、鸡蛋配牛奶 280、薯片 368、饺子 300）
  expect(A_TODAY_AFTER_MOVE, 'A 今天剩余合计应为 1478').toBe(1478);

  // ---------- 房间·已配对 360（A 侧：2 张纵向全宽对比卡 [小刚, 小丽]；A 今天 1478） ----------
  await page.goto('/#/room');
  await page.reload();
  await expect(page.getByTestId('room-buddy-card')).toHaveCount(2, { timeout: 15_000 });
  await settle(page);
  await expect(page.getByTestId('room-pill')).toContainText('已配对 · 今日PK');
  await expect(page.getByTestId('room-title')).toHaveText('一起吃出更好的自己');
  await expect(page.getByTestId('room-subtitle')).toHaveText('比较每日热量，互相鼓励坚持下去');
  await expectNoHorizontalScroll(page, '房间已配对 360');

  const list = page.getByTestId('room-buddy-list');
  const cards = page.getByTestId('room-buddy-card');
  // m04144-6：纵向卡片列表——不横向滚动、每张卡全宽、上下堆叠
  const listMetrics = await list.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(listMetrics.sw, '纵向卡片列表不应横向滚动').toBeLessThanOrEqual(listMetrics.cw + 1);
  const cardBoxes = await cards.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    }),
  );
  expect(cardBoxes.length, '应有 2 张对比卡').toBe(2);
  for (const [i, b] of cardBoxes.entries()) {
    expect(b.x, `第 ${i + 1} 张卡左缘不应溢出`).toBeGreaterThanOrEqual(0);
    expect(b.x + b.w, `第 ${i + 1} 张卡右缘不应溢出`).toBeLessThanOrEqual(361);
    expect(b.w, `第 ${i + 1} 张卡应为全宽纵向卡（宽 ≥ 280）`).toBeGreaterThanOrEqual(280);
  }
  expect(cardBoxes[1]!.y, '第 2 张卡应在第 1 张卡下方（纵向堆叠，不横排）').toBeGreaterThanOrEqual(
    cardBoxes[0]!.y + cardBoxes[0]!.h - 1,
  );
  // 第 1 张卡（小刚）：1478 vs 350 → 1478/1828 = 0.8085 偏右
  await expectHorizontallyInViewport(cards.nth(0), '房间 360 对比卡 1');
  await expect(cards.nth(0)).toContainText('小刚');
  await expect(cards.nth(0).getByTestId('room-card-me-total')).toContainText(/1478\s*大卡/);
  await expect(cards.nth(0).getByTestId('room-card-other-total')).toContainText(/350\s*大卡/);
  await expectTotalsNotOverlapping(cards.nth(0), '房间 360 对比卡 1');
  await expectPkBar(cards.nth(0).getByTestId('room-card-bar'), A_TODAY_AFTER_MOVE, 350, '甲看小刚（偏右）');
  await scrollTopOf(page);
  await shot(page, '24-room-paired-360.png');
  // 第 2 张卡（小丽）：1478 vs 280 → 0.8407 偏右；纵向滚动到达
  await cards.nth(1).scrollIntoViewIfNeeded();
  await settle(page);
  await expectHorizontallyInViewport(cards.nth(1), '房间 360 对比卡 2（纵向列表）');
  await expect(cards.nth(1)).toContainText('小丽');
  await expect(cards.nth(1).getByTestId('room-card-me-total')).toContainText(/1478\s*大卡/);
  await expect(cards.nth(1).getByTestId('room-card-other-total')).toContainText(/280\s*大卡/);
  await expectTotalsNotOverlapping(cards.nth(1), '房间 360 对比卡 2');
  await expectPkBar(cards.nth(1).getByTestId('room-card-bar'), A_TODAY_AFTER_MOVE, 280, '甲看小丽（偏右）');
  // 「添加饭搭子」入口（纵向列表下方）
  await expect(page.getByTestId('room-add-buddy')).toBeVisible();
  // 滚到页底，让「添加饭搭子」完整露出在底栏之上（固定底栏覆盖区域不算可见）
  await scrollToBottom(page);
  await settle(page);
  const addBox = (await page.getByTestId('room-add-buddy').boundingBox())!;
  const tabBoxBottom = (await page.getByTestId('tabbar').boundingBox())!;
  expect(addBox.y + addBox.height, '「添加饭搭子」应可滚动到固定底栏之上（不被遮挡）').toBeLessThanOrEqual(
    tabBoxBottom.y + 1,
  );
  await shot(page, '24d-room-paired-list-360.png');
  await scrollTopOf(page);

  // ---------- 全屏对比详情 360：点第 1 张卡 → 详情覆盖整屏（含 TabBar）；5 条记录 → 两列纵向 5 行 ----------
  await cards.nth(0).click();
  await expect(page.getByTestId('room-detail')).toBeVisible();
  await settle(page);
  const detailBox = (await page.getByTestId('room-detail').boundingBox())!;
  expect(detailBox.x, '详情应贴齐视口左边').toBeLessThanOrEqual(1);
  expect(detailBox.y, '详情应贴齐视口顶部').toBeLessThanOrEqual(1);
  expect(detailBox.width, '详情应覆盖 360 宽（含覆盖 TabBar）').toBeGreaterThanOrEqual(359);
  expect(detailBox.height, '详情应覆盖 640 高').toBeGreaterThanOrEqual(639);
  await expect(page.getByTestId('room-detail-title')).toHaveText('和小刚的 PK');
  await expect(page.getByTestId('room-detail-date')).toContainText(/\d{1,2}月\d{1,2}日/);
  await expect(page.getByTestId('room-pk-card')).toBeVisible();
  await expect(page.getByTestId('room-me-total')).toContainText(/1478\s*大卡/);
  await expect(page.getByTestId('room-other-total')).toContainText(/350\s*大卡/);
  await expectPkBar(page.getByTestId('room-detail-bar'), A_TODAY_AFTER_MOVE, 350, '详情 甲看小刚（偏右）');
  await expect(page.getByTestId('room-vs')).toHaveCount(0);
  await expectNoHorizontalScroll(page, '房间详情 360');
  await expectHorizontallyInViewport(page.getByTestId('room-pk-card'), '房间详情 360 PK 卡');
  await scrollTopOf(page);
  await shot(page, '24c-room-detail-360.png');

  const myFoods = page.getByTestId('room-me-foods');
  await myFoods.scrollIntoViewIfNeeded();
  await settle(page);
  await expectHorizontallyInViewport(myFoods, '详情 360 我的食物列');
  const myFoodItems = await myFoods.locator('.room-food').all();
  expect(myFoodItems.length, '5 条记录应各占一行（两列纵向排满，不再 4 格 + +N）').toBe(5);
  expect(await myFoods.locator('.room-food--more').count(), '不应再有 +N 更多格').toBe(0);
  // 每行：占满本列宽度、纵向堆叠、不横向溢出
  const colBox = (await myFoods.boundingBox())!;
  const myRowBoxes = await myFoods.locator('.room-food').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right };
    }),
  );
  for (const [i, b] of myRowBoxes.entries()) {
    expect(b.x, `我的食物第 ${i + 1} 行左缘不应超出本列`).toBeGreaterThanOrEqual(colBox.x - 1);
    expect(b.right, `我的食物第 ${i + 1} 行右缘不应超出本列`).toBeLessThanOrEqual(colBox.x + colBox.width + 1);
    expect(b.w, `我的食物第 ${i + 1} 行应占满本列宽度（不再挤成 4 格）`).toBeGreaterThanOrEqual(colBox.width - 20);
    if (i > 0) {
      expect(b.y, `我的食物第 ${i + 1} 行应在上一行下方（纵向逐行）`).toBeGreaterThanOrEqual(
        myRowBoxes[i - 1]!.y + myRowBoxes[i - 1]!.h - 1,
      );
    }
  }
  // 名称完整展示（不再被截成省略号）
  await expect(myFoods).toContainText('鸡蛋配牛奶');
  await expect(myFoods).toContainText('饺子');
  const otherFoods = page.getByTestId('room-other-foods');
  await expect(otherFoods.locator('.room-food')).toHaveCount(1);
  await expect(otherFoods).toContainText('苹果');
  await expect(otherFoods).toContainText(/350\s*大卡/);
  // 两列并排（中间分割线两侧）：右列在左列右侧、不重叠
  const otherBox = (await otherFoods.boundingBox())!;
  expect(otherBox.x, '对方食物列应在我的食物列右侧（两列并排）').toBeGreaterThanOrEqual(colBox.x + colBox.width - 2);
  await settle(page);
  await shot(page, '24b-room-paired-foods-360.png');
  await page.getByTestId('room-detail-close').click();
  await expect(page.getByTestId('room-detail')).toBeHidden();

  // ---------- 历史视图（昨天）：仅 A-B 房间（520 vs 280 → share 0.65 偏右）；A-C 房间今天才配 → 不出现 ----------
  await page.getByTestId('date-prev').click();
  await expect(page.getByTestId('room-pill')).toContainText('已配对 · 历史PK', { timeout: 10_000 });
  await expect(page.getByTestId('room-pill')).not.toContainText('今日');
  await expect(page.getByTestId('room-title')).toHaveText('一起吃出更好的自己');
  await expect(page.getByTestId('room-subtitle')).toHaveText('那天的热量对比');
  await expect(page.getByTestId('room-buddy-card')).toHaveCount(1);
  const histCard = page.getByTestId('room-buddy-card').first();
  await expect(histCard).toContainText('小刚');
  await expect(page.locator('[data-testid="room-buddy-card"]').filter({ hasText: '小丽' })).toHaveCount(0);
  const digits = (s: string) => s.replace(/[^\d]/g, '');
  expect(digits(await histCard.getByTestId('room-card-me-total').innerText()), 'A 历史热量应等于昨天记录合计').toBe(
    String(history.meTotal),
  );
  expect(digits(await histCard.getByTestId('room-card-other-total').innerText()), 'B 历史热量应等于昨天记录合计').toBe(
    String(history.otherTotal),
  );
  await expectPkBar(histCard.getByTestId('room-card-bar'), history.meTotal, history.otherTotal, '历史 甲看小刚（偏右）');
  // 历史页无今日 CTA、无 FAB；正文（除「回到今天」）不含「今日」
  await expect(page.getByTestId('room-empty-cta')).toHaveCount(0);
  await expect(page.getByTestId('home-fab')).toHaveCount(0);
  const historyBody = await page.locator('.page__content').innerText();
  expect(historyBody.replace(/回到今天/g, ''), '历史页正文不应出现「今日」文案').not.toContain('今日');
  await expectNoHorizontalScroll(page, '房间历史 360');
  await expectHorizontallyInViewport(histCard, '房间历史 360 对比卡');
  await scrollTopOf(page);
  await shot(page, '25-room-history-360.png');

  // 历史详情 360：标题「和小刚的 PK」；「当天热量」而非「今日热量」；食物列显示昨天记录；无 CTA
  await histCard.click();
  await expect(page.getByTestId('room-detail')).toBeVisible();
  await expect(page.getByTestId('room-detail-title')).toHaveText('和小刚的 PK');
  await expect(page.getByTestId('room-detail-date')).toContainText(/\d{1,2}月\d{1,2}日/);
  const pkText = await page.getByTestId('room-pk-card').innerText();
  expect(pkText, '历史详情 PK 卡应为「当天热量」而非「今日热量」').not.toContain('今日热量');
  expect(pkText).toContain('当天热量');
  expect(pkText).not.toContain('今日');
  await expect(page.getByTestId('room-me-total')).toContainText(/520\s*大卡/);
  await expect(page.getByTestId('room-other-total')).toContainText(/280\s*大卡/);
  await expectPkBar(page.getByTestId('room-detail-bar'), history.meTotal, history.otherTotal, '历史详情 甲看小刚（偏右）');
  await expect(page.getByTestId('room-empty-cta')).toHaveCount(0);
  await expect(page.getByTestId('room-unpair')).toBeVisible();
  const detailText = await page.getByTestId('room-detail').innerText();
  expect(detailText.replace(/回到今天/g, ''), '历史详情不应出现「今日」').not.toContain('今日');
  const histMyFoods = page.getByTestId('room-me-foods');
  await expect(histMyFoods).toContainText('一碗牛肉面');
  await expect(histMyFoods).toContainText(/520\s*大卡/);
  const histOtherFoods = page.getByTestId('room-other-foods');
  await expect(histOtherFoods).toContainText('鸡蛋配牛奶');
  await expect(histOtherFoods).toContainText(/280\s*大卡/);
  await histMyFoods.scrollIntoViewIfNeeded();
  await shot(page, '25b-room-history-detail-360.png');
  await page.getByTestId('room-detail-close').click();
  await expect(page.getByTestId('room-detail')).toBeHidden();

  // 390 宽历史页截图（对照常规机型）
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId('room-buddy-card')).toHaveCount(1);
  await expectNoHorizontalScroll(page, '房间历史 390');
  await scrollTopOf(page);
  await shot(page, '26-room-history-390.png');

  await ctxB.close();
  await ctxC.close();
});
