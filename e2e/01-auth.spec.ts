import { expect, test } from '@playwright/test';
import { PASSWORD, login, registerAndOnboard, shot, uniqueUsername } from './helpers';

test.describe('E2E-01/02 注册、登录、建档与路由守卫', () => {
  test('注册校验 → 注册 → 建档校验 → 建档 → 刷新保持登录 → 退出 → 错密码 → 正确登录', async ({ page }) => {
    const username = uniqueUsername('auth');
    await page.goto('/');
    await expect(page).toHaveURL(/#\/login/);
    await expect(page.getByTestId('login-username')).toBeVisible();
    await expect(page.getByTestId('login-to-register')).toBeVisible();
    // m04144-5：登录页不再提供服务器地址入口
    await expect(page.getByTestId('login-server-btn')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('服务器设置');
    await expect(page.locator('body')).not.toContainText('服务器地址');
    // 登录页不出现手机号/验证码/微信等入口（§15.1）
    await expect(page.locator('body')).not.toContainText('手机号');
    await expect(page.locator('body')).not.toContainText('验证码');
    await expect(page.locator('body')).not.toContainText('微信');
    await shot(page, '01-login-390.png');

    // 去注册页
    await page.getByTestId('login-to-register').click();
    await expect(page).toHaveURL(/#\/register/);

    // 客户端校验：用户名过短
    await page.getByTestId('reg-username').fill('ab');
    await page.getByTestId('reg-password').fill(PASSWORD);
    await page.getByTestId('reg-password2').fill(PASSWORD);
    await page.getByTestId('reg-submit').click();
    await expect(page.getByTestId('reg-error')).toBeVisible();
    await expect(page.getByTestId('reg-error')).toContainText('用户名');

    // 客户端校验：密码不一致
    await page.getByTestId('reg-username').fill(username);
    await page.getByTestId('reg-password').fill(PASSWORD);
    await page.getByTestId('reg-password2').fill('DifferentPass1');
    await page.getByTestId('reg-submit').click();
    await expect(page.getByTestId('reg-error')).toContainText('两次输入的密码不一致');

    // 客户端校验：密码过短
    await page.getByTestId('reg-password').fill('short');
    await page.getByTestId('reg-password2').fill('short');
    await page.getByTestId('reg-submit').click();
    await expect(page.getByTestId('reg-error')).toContainText('密码');

    // 合法注册 → 自动登录并进入建档
    await page.getByTestId('reg-password').fill(PASSWORD);
    await page.getByTestId('reg-password2').fill(PASSWORD);
    await page.getByTestId('reg-submit').click();
    await expect(page).toHaveURL(/#\/onboarding/);
    await expect(page.getByTestId('ob-height')).toBeVisible();

    // 未建档直接访问 /home 会被守卫拉回 /onboarding
    await page.goto('/#/home');
    await expect(page).toHaveURL(/#\/onboarding/);

    // 建档必填校验：身高为空
    await page.getByTestId('ob-submit').click();
    await expect(page.getByTestId('ob-error')).toBeVisible();
    await expect(page.getByTestId('ob-error')).toContainText('身高');

    // 身高超范围
    await page.getByTestId('ob-height').fill('90');
    await page.getByTestId('ob-weight').fill('80');
    await page.getByTestId('ob-submit').click();
    await expect(page.getByTestId('ob-error')).toBeVisible();

    // 合法建档 → /home
    await page.getByTestId('ob-height').fill('175');
    await page.getByTestId('ob-weight').fill('80');
    await page.getByTestId('ob-nickname').fill('小测试');
    await page.getByTestId('ob-avatar-sun').click();
    await page.getByTestId('ob-submit').click();
    await expect(page).toHaveURL(/#\/home/);
    await expect(page.getByTestId('home-page')).toBeVisible();
    await expect(page.getByTestId('home-empty')).toBeVisible();
    await expect(page.getByTestId('home-empty')).toContainText('今天还没有记录');
    await shot(page, '02-home-empty-390.png');

    // 刷新后仍保持登录（token 持久化）
    await page.reload();
    await expect(page).toHaveURL(/#\/home/);
    await expect(page.getByTestId('home-page')).toBeVisible();

    // 已登录访问 /login 会被守卫送回 /home
    await page.goto('/#/login');
    await expect(page).toHaveURL(/#\/home/);

    // 退出登录：我的 → 设置 → 退出登录（二次确认）
    await page.getByTestId('tab-me').click();
    await expect(page).toHaveURL(/#\/me/);
    await expect(page.getByTestId('me-nickname')).toHaveText('小测试');
    await page.getByTestId('me-settings-row').click();
    await expect(page).toHaveURL(/#\/me\/settings/);
    await page.getByTestId('settings-logout').click();
    await expect(page.locator('[data-testid="confirm-ok"]')).toBeVisible();
    await expect(page.locator('body')).toContainText('退出登录？');
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('settings-logout')).toBeVisible();
    await page.getByTestId('settings-logout').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page).toHaveURL(/#\/login/);
    await expect(page.getByTestId('login-username')).toBeVisible();

    // 错误的密码 → 内联错误
    await page.getByTestId('login-username').fill(username);
    await page.getByTestId('login-password').fill('WrongPass123');
    await page.getByTestId('login-submit').click();
    await expect(page.getByTestId('login-error')).toContainText('用户名或密码不正确');

    // 正确密码 → /home（已完成建档，不再进 onboarding）
    await page.getByTestId('login-password').fill(PASSWORD);
    await page.getByTestId('login-submit').click();
    await expect(page).toHaveURL(/#\/home/);
    await expect(page.getByTestId('home-page')).toBeVisible();
  });

  test('重复用户名注册被拒绝', async ({ page, browser }) => {
    // 先用 API 快速占用一个用户名，再通过 UI 注册同名 → 内联错误
    const username = uniqueUsername('dup');
    const other = await browser.newContext({ baseURL: 'http://127.0.0.1:5199' });
    const p2 = await other.newPage();
    await registerAndOnboard(p2, { username, nickname: '占位' });
    await other.close();

    await page.goto('/');
    await page.getByTestId('login-to-register').click();
    await page.getByTestId('reg-username').fill(username);
    await page.getByTestId('reg-password').fill(PASSWORD);
    await page.getByTestId('reg-password2').fill(PASSWORD);
    await page.getByTestId('reg-submit').click();
    await expect(page.getByTestId('reg-error')).toContainText('这个用户名已被使用');
    await expect(page).toHaveURL(/#\/register/);
  });

  test('未登录访问受保护路由被重定向到 /login', async ({ page }) => {
    for (const route of ['/#/home', '/#/room', '/#/me', '/#/me/weight', '/#/me/settings']) {
      await page.goto(route);
      await expect(page).toHaveURL(/#\/login/);
      await expect(page.getByTestId('login-username')).toBeVisible();
    }
  });

  test('已登录用户登录另一个账号（登录后清空登录态并切换账号）', async ({ page }) => {
    const a = await registerAndOnboard(page, { nickname: '甲' });
    await page.goto('/#/me/settings');
    await page.getByTestId('settings-logout').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page).toHaveURL(/#\/login/);
    // 用另一个浏览器上下文创建 B，避免同页残留
    const ctx = await page.context().browser()!.newContext({ baseURL: 'http://127.0.0.1:5199' });
    const bp = await ctx.newPage();
    const b = await registerAndOnboard(bp, { nickname: '乙' });
    await ctx.close();
    await login(page, b.username, b.password);
    await page.getByTestId('tab-me').click();
    await expect(page.getByTestId('me-nickname')).toHaveText('乙');
    await expect(page.getByTestId('me-username')).toContainText(a.username === b.username ? '(impossible)' : b.username);
  });
});
