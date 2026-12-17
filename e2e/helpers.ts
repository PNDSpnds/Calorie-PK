import { expect, type Locator, type Page } from '@playwright/test';
import path from 'node:path';

export const PASSWORD = 'Passw0rd!2026';

let seq = 0;

/** 生成 4–20 位、字母数字下划线组成的唯一用户名。 */
export function uniqueUsername(prefix = 'e2e'): string {
  seq += 1;
  const stamp = Date.now().toString(36);
  return `${prefix}_${stamp}${seq}`.slice(0, 20);
}

/** 从仓库根解析 fixture 路径（`scripts/fixtures/`）。 */
export function fixturePath(name: string): string {
  return path.resolve(process.cwd(), 'scripts', 'fixtures', name);
}

/** 停留/截图到 docs/evidence/（若目录不可写则忽略，不影响断言）。 */
const evidenceDir = path.resolve(process.cwd(), 'docs', 'evidence');

/**
 * 等待页面转场/弹层动画结束（用户反馈 m04144-9 加了转场动画后，几何测量必须在动画稳定后进行：
 * 例如 tab 切换的 `route-in-tab` 有 translateY(8px)→0，若边动画边逐个量 boundingBox 会得到漂移坐标）。
 */
export async function settle(page: Page, extraMs = 40): Promise<void> {
  await page
    .waitForFunction(
      () => {
        const selectors = ['.route-view', '.room-detail', '.room-detail__inner', '.sheet-panel', '.home-canvas'];
        return selectors.every((sel) => {
          const el = document.querySelector(sel);
          if (!el) return true;
          return el.getAnimations().every((a) => a.playState !== 'running');
        });
      },
      undefined,
      { timeout: 1500 },
    )
    .catch(() => undefined);
  if (extraMs > 0) await page.waitForTimeout(extraMs);
}

export async function shot(page: Page, name: string): Promise<void> {
  await settle(page);
  await page.screenshot({ path: path.join(evidenceDir, name), fullPage: false }).catch(() => undefined);
}

export interface Account {
  username: string;
  password: string;
  nickname: string;
}

/**
 * 通过 UI 完成注册 + 建档（走到 /home），返回账号信息。
 * 默认身高 175cm / 体重 80kg → 参考目标 67.4kg（BMI 22）。
 */
export async function registerAndOnboard(
  page: Page,
  opts: { username?: string; nickname?: string; height?: string; weight?: string; avatarKey?: string } = {},
): Promise<Account> {
  const username = opts.username ?? uniqueUsername();
  const nickname = opts.nickname ?? username;
  await page.goto('/');
  await expect(page.getByTestId('login-username')).toBeVisible();
  await page.getByTestId('login-to-register').click();
  await expect(page).toHaveURL(/#\/register/);
  await page.getByTestId('reg-username').fill(username);
  await page.getByTestId('reg-password').fill(PASSWORD);
  await page.getByTestId('reg-password2').fill(PASSWORD);
  await page.getByTestId('reg-submit').click();
  await expect(page).toHaveURL(/#\/onboarding/);
  await page.getByTestId('ob-height').fill(opts.height ?? '175');
  await page.getByTestId('ob-weight').fill(opts.weight ?? '80');
  await page.getByTestId('ob-nickname').fill(nickname);
  if (opts.avatarKey) {
    await page.getByTestId(`ob-avatar-${opts.avatarKey}`).click();
  }
  await page.getByTestId('ob-submit').click();
  await expect(page).toHaveURL(/#\/home/);
  await expect(page.getByTestId('home-page')).toBeVisible();
  return { username, password: PASSWORD, nickname };
}

/** 已注册用户从 /login 登录并等待进入 /home（已完成建档）。 */
export async function login(page: Page, username: string, password: string = PASSWORD): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('login-username')).toBeVisible();
  await page.getByTestId('login-username').fill(username);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(/#\/home/);
  await expect(page.getByTestId('home-page')).toBeVisible();
}

/** 在主页通过文字添加一条记录，等待卡片出现。返回卡片 Locator。 */
export async function addTextFood(page: Page, text: string) {
  await page.getByTestId('home-fab').click();
  await expect(page.getByTestId('add-sheet')).toBeVisible();
  await page.getByTestId('add-text').click();
  await expect(page.getByTestId('text-sheet')).toBeVisible();
  await page.getByTestId('text-input').fill(text);
  await page.getByTestId('text-submit').click();
  await expect(page.getByTestId('text-sheet')).toBeHidden({ timeout: 15_000 });
  const card = page.getByTestId('food-card').filter({ hasText: text }).first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  return card;
}

/** 在主页通过拍照添加一张 fixture 图片（Mock AI 以文件名为准：含 label → 薯片 520）。 */
export async function addPhotoFood(page: Page, fixtureName: string) {
  await page.getByTestId('home-fab').click();
  await expect(page.getByTestId('add-sheet')).toBeVisible();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByTestId('add-photo').click(),
  ]);
  await chooser.setFiles(fixturePath(fixtureName));
  // 结果卡片或失败提示出现
  await expect(
    page.getByTestId('food-card').first().or(page.getByTestId('capture-error')),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('add-sheet')).toBeHidden({ timeout: 20_000 });
}

/** 读取元素内 6 位连接码（`room-mycode` 按字显示为 6 个字符）。 */
export async function readCode(el: Locator): Promise<string> {
  await expect(el).toBeVisible();
  const code = (await el.innerText()).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  return code;
}

/** 在给定范围（页面或弹层）里填入 6 位码并点「下一步」。 */
export async function enterCode(scope: Page | Locator, code: string): Promise<void> {
  await scope.getByTestId('room-code-input').fill(code);
  await expect(scope.getByTestId('room-next')).toBeEnabled();
  await scope.getByTestId('room-next').click();
}

export interface BarGeometry {
  share: number;
  track: { x: number; right: number; width: number; center: number };
  knobCenter: number;
}

/** 读取抖音式 PK 条几何：轨道矩形、圆钮圆心（相对视口 CSS px）与根上的 data-share。 */
export async function barGeometry(bar: Locator): Promise<BarGeometry> {
  return bar.evaluate((el) => {
    const track = el.querySelector('.pk-bar__track');
    const knob = el.querySelector('.pk-bar__knob');
    if (!track || !knob) throw new Error('PkBar 结构不完整（缺少 track/knob）');
    const t = track.getBoundingClientRect();
    const k = knob.getBoundingClientRect();
    return {
      share: Number(el.getAttribute('data-share')),
      track: { x: t.x, right: t.right, width: t.width, center: t.x + t.width / 2 },
      knobCenter: k.x + k.width / 2,
    };
  });
}

/**
 * 抖音直播 PK 式分割点断言（用户追加需求）：
 * - share = me/(me+other)（相等含 0:0 → 0.5；单侧为 0 时落端点）；
 * - 圆钮圆心 = 两段交界点 = 轨道左端 + 轨道宽 × share（误差 ≤1.6px）；
 * - 我摄入更多 → 圆钮在轨道中点右侧；对方更多 → 左侧；相等 → 正中。
 */
export async function expectPkBar(bar: Locator, me: number, other: number, label: string): Promise<void> {
  const share = me === other ? 0.5 : Math.max(0, Math.min(1, me / (me + other)));
  const g = await barGeometry(bar);
  expect(Math.abs(g.share - share), `${label}: data-share 应等于 ${share.toFixed(4)}`).toBeLessThanOrEqual(0.0002);
  const expected = g.track.x + g.track.width * share;
  expect(
    Math.abs(g.knobCenter - expected),
    `${label}: 圆钮圆心应在两段交界点（占比 ${share.toFixed(4)}，轨道 [${g.track.x.toFixed(1)}, ${g.track.right.toFixed(1)}]）`,
  ).toBeLessThanOrEqual(1.6);
  if (Math.abs(share - 0.5) < 0.001) {
    expect(Math.abs(g.knobCenter - g.track.center), `${label}: 摄入相同 → 分割点应在正中`).toBeLessThanOrEqual(1.6);
  } else if (share > 0.5) {
    expect(g.knobCenter, `${label}: 我摄入更多 → 分割点应偏右`).toBeGreaterThan(g.track.center + 2);
  } else {
    expect(g.knobCenter, `${label}: 对方摄入更多 → 分割点应偏左`).toBeLessThan(g.track.center - 2);
  }
}
