/**
 * E2E-04 / E2E-05 / E2E-07 / E2E-08：我的页、体重目标与记录、个人信息、体重历史。
 * - 摘要卡数值随服务端体重/身高变化（175cm/80kg → 目标 67.4kg；状态「超重 12.6 kg」）；
 * - 当天首次/更新体重的 toast 与数值联动；只展示 7 条 + 查看全部；
 * - 个人信息：用户名只读、昵称/身高校验、头像切换、保存回 /me 并重算目标（初始体重不变）；
 * - 体重与热量/PK 数据互不混入（N1）。
 */
import { expect, test } from '@playwright/test';
import { addTextFood, registerAndOnboard, shot } from './helpers';

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, '页面不应出现横向滚动').toBeLessThanOrEqual(1);
}

test.describe('我的页 / 体重 / 个人信息', () => {
  test('体重摘要、记录/更新、7 条历史与全量历史、改身高重算目标、昵称头像', async ({ page }) => {
    const account = await registerAndOnboard(page, { nickname: '体重测试', height: '175', weight: '80' });

    // ---- /me 摘要 ----
    await page.getByTestId('tab-me').click();
    await expect(page).toHaveURL(/#\/me$/);
    await expect(page.getByTestId('me-nickname')).toHaveText('体重测试');
    await expect(page.getByTestId('me-username')).toContainText(`@${account.username}`);
    await expect(page.getByTestId('me-avatar')).toBeVisible();
    await expect(page.getByTestId('me-weight-summary')).toContainText('80.0');
    await expect(page.getByTestId('me-weight-summary')).toContainText('67.4');
    await expect(page.getByTestId('me-weight-status')).toHaveText('超重 12.6 kg');
    // 我的页不包含热量/PK 内容
    await expect(page.locator('body')).not.toContainText('大卡');
    await expect(page.locator('body')).not.toContainText('PK');
    await expectNoHorizontalOverflow(page);
    await shot(page, '04-me.png');

    // ---- 历史入口（先看 onboarding 生成的 80.0 kg）----
    await page.getByTestId('me-weight-history-row').click();
    await expect(page).toHaveURL(/#\/me\/weight-history$/);
    await expect(page.getByTestId('wh-list')).toContainText('80.0 kg');
    await expect(page.getByTestId('wh-end')).toContainText('没有更早的记录了');
    await expect(page.locator('body')).toContainText('历史记录只读');
    await page.getByTestId('wh-refresh').click();
    await expect(page.getByTestId('wh-list')).toContainText('80.0 kg');
    await shot(page, '04-weight-history.png');
    await page.getByTestId('topbar-back').click();
    await expect(page).toHaveURL(/#\/me$/);

    // ---- /me/weight 初始状态 ----
    await page.getByTestId('me-weight-card').click();
    await expect(page).toHaveURL(/#\/me\/weight$/);
    await expect(page.getByTestId('weight-current-value')).toContainText('80.0');
    await expect(page.getByTestId('weight-target-value')).toContainText('67.4');
    await expect(page.getByTestId('weight-initial')).toContainText('初始体重 80.0 kg');
    await expect(page.getByTestId('weight-status')).toHaveText('距离目标还超重 12.6 kg');
    await expect(page.getByTestId('weight-today-card')).toContainText('今日体重');
    await expect(page.getByTestId('weight-today-card')).toContainText('80.0');
    await expect(page.getByTestId('weight-update-btn')).toBeVisible();
    await expect(page.getByTestId('weight-history-list')).toContainText('80.0 kg');
    await expectNoHorizontalOverflow(page);
    await shot(page, '04-weight.png');

    // ---- 更新今日体重：80.0 → 78.5 ----
    await page.getByTestId('weight-update-btn').click();
    await expect(page.getByTestId('weight-sheet')).toBeVisible();
    await page.getByTestId('weight-input').fill('78.5');
    await page.getByTestId('weight-save').click();
    await expect(page.getByTestId('toast').last()).toContainText('已更新今日体重');
    await expect(page.getByTestId('weight-sheet')).toBeHidden();
    await expect(page.getByTestId('weight-current-value')).toContainText('78.5');
    await expect(page.getByTestId('weight-status')).toHaveText('距离目标还超重 11.1 kg');
    await expect(page.getByTestId('weight-history-list')).toContainText('78.5 kg');
    await expect(page.getByTestId('weight-history-list')).not.toContainText('80.0 kg');
    await expect(page.getByTestId('weight-current-date')).toContainText('更新于');

    // ---- 再次更新：78.5 → 78.0（仍为更新，不是新增）----
    await page.getByTestId('weight-update-btn').click();
    await expect(page.getByTestId('weight-sheet')).toBeVisible();
    await expect(page.getByTestId('weight-input')).toHaveValue('78.5');
    await page.getByTestId('weight-sheet').getByTestId('weight-cancel').click();
    await expect(page.getByTestId('weight-sheet')).toBeHidden();
    await page.getByTestId('weight-update-btn').click();
    await page.getByTestId('weight-input').fill('78');
    await page.getByTestId('weight-save').click();
    await expect(page.getByTestId('toast').last()).toContainText('已更新今日体重');
    await expect(page.getByTestId('weight-sheet')).toBeHidden();
    await expect(page.getByTestId('weight-current-value')).toContainText('78.0');
    await expect(page.getByTestId('weight-status')).toHaveText('距离目标还超重 10.6 kg');
    await expect(page.getByTestId('weight-history-list')).toContainText('78.0 kg');

    // ---- 改身高 / 昵称 / 头像（从体重页进入个人信息）----
    await page.getByTestId('weight-edit-height').click();
    await expect(page).toHaveURL(/#\/me\/profile$/);
    await expect(page.getByTestId('profile-username')).toContainText(account.username);
    await expect(page.getByTestId('profile-username').locator('input')).toHaveCount(0);
    await expect(page.getByTestId('profile-nickname')).toHaveValue('体重测试');
    await expect(page.getByTestId('profile-height')).toHaveValue('175');

    // 校验：空昵称
    await page.getByTestId('profile-nickname').fill('');
    await page.getByTestId('profile-save').click();
    await expect(page.getByTestId('profile-nickname-error')).toContainText('请输入昵称');
    // 校验：身高越界
    await page.getByTestId('profile-height').fill('99');
    await page.getByTestId('profile-save').click();
    await expect(page.getByTestId('profile-height-error')).toContainText('身高需在 100–250 cm 之间');
    // 不采集性别/年龄/生日/活动量
    await expect(page.locator('body')).not.toContainText('性别');
    await expect(page.locator('body')).not.toContainText('年龄');
    await expect(page.locator('body')).not.toContainText('生日');
    await expect(page.locator('body')).not.toContainText('活动量');

    // 保存合法修改：昵称 + 身高 170 + 头像 sun
    await page.getByTestId('profile-nickname').fill('体重测试2');
    await page.getByTestId('profile-height').fill('170');
    await page.getByTestId('profile-avatar-sun').click();
    await expect(page.getByTestId('profile-avatar-sun')).toHaveAttribute('aria-pressed', 'true');
    await shot(page, '04-profile.png');
    await page.getByTestId('profile-save').click();
    await expect(page.getByTestId('toast').last()).toContainText('已保存');
    await expect(page).toHaveURL(/#\/me$/);

    // 新身高 170 → 目标 63.6；当前 78.0；超重 14.4；初始体重不变
    await expect(page.getByTestId('me-nickname')).toHaveText('体重测试2');
    await expect(page.getByTestId('me-weight-summary')).toContainText('78.0');
    await expect(page.getByTestId('me-weight-summary')).toContainText('63.6');
    await expect(page.getByTestId('me-weight-status')).toHaveText('超重 14.4 kg');

    await page.getByTestId('me-weight-card').click();
    await expect(page).toHaveURL(/#\/me\/weight$/);
    await expect(page.getByTestId('weight-target-value')).toContainText('63.6');
    await expect(page.getByTestId('weight-initial')).toContainText('初始体重 80.0 kg');
    await expect(page.getByTestId('weight-current-value')).toContainText('78.0');
    await expect(page.getByTestId('weight-status')).toHaveText('距离目标还超重 14.4 kg');
    await expectNoHorizontalOverflow(page);
  });

  test('体重数据与热量/PK 数据互不混入', async ({ page }) => {
    await registerAndOnboard(page, { nickname: '分离测试', height: '175', weight: '80' });
    await addTextFood(page, '一碗牛肉面');

    // 体重页不含热量 / PK
    await page.goto('/#/me/weight');
    await expect(page.getByTestId('weight-current-value')).toContainText('80.0');
    const weightBody = await page.locator('body').innerText();
    expect(weightBody).not.toContain('520');
    expect(weightBody).not.toContain('大卡');
    expect(weightBody).not.toContain('PK');

    // 房间页不含体重 / 目标
    await page.goto('/#/room');
    await expect(page.getByTestId('room-pill')).toContainText('未配对');
    const roomBody = await page.locator('body').innerText();
    expect(roomBody).not.toContain('80.0');
    expect(roomBody).not.toContain('67.4');
    expect(roomBody).not.toContain('体重');
    expect(roomBody).not.toContain('kg');
  });
});
