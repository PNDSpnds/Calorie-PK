import { copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { addPhotoFood, addTextFood, fixturePath, registerAndOnboard, shot } from './helpers';

/** Mock 照片场景由文件名决定：复制一份 fixture 并命名为含 nofood，触发「非食物」失败。 */
const NOFOOD_PATH = join(tmpdir(), 'reliang-e2e-nofood.jpg');
test.beforeAll(() => {
  mkdirSync(tmpdir(), { recursive: true });
  copyFileSync(fixturePath('food-salad.jpg'), NOFOOD_PATH);
});

test.describe('E2E-03/04/05/06/07 主页：添加、详情、修正、删除、历史只读、拍照、失败重试', () => {
  test('空态 → 文字添加 → 详情 → 修正 → 历史只读 → 返回今天 → 删除', async ({ page }) => {
    await registerAndOnboard(page, { nickname: '主页测试' });

    // 空态：今天还没有记录；FAB 可用
    await expect(page.getByTestId('home-empty')).toBeVisible();
    await expect(page.getByTestId('home-empty')).toContainText('今天还没有记录');
    await expect(page.getByTestId('home-fab')).toBeVisible();
    await expect(page.getByTestId('date-title')).toHaveText(/^\d{4}年\d{1,2}月\d{1,2}日 星期[一二三四五六日]$/);
    await expect(page.getByTestId('date-next')).toBeDisabled();
    await expect(page.getByTestId('date-today-badge')).toBeVisible();
    await shot(page, '03-home-empty-390.png');

    // 文字添加：「一碗牛肉面」→ Mock AI 520 大卡
    await addTextFood(page, '一碗牛肉面');
    const card = page.locator('[data-testid="food-card"][data-food-name="一碗牛肉面"]');
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-calories', '520');
    await expect(card).toHaveAttribute('data-source', 'AI 估算');
    await expect(card).toContainText('520大卡');
    await expect(card).toContainText('AI 估算');
    await expect(page.getByTestId('home-empty')).toHaveCount(0);
    await shot(page, '04-home-text-card-390.png');

    // 详情：菜名/热量/来源/识别依据/原始描述/时间；今天可修正/删除
    await card.click();
    await expect(page.getByTestId('detail-sheet')).toBeVisible();
    await expect(page.getByTestId('detail-name')).toHaveText('一碗牛肉面');
    await expect(page.getByTestId('detail-calories')).toHaveText('520 大卡');
    await expect(page.getByTestId('detail-source')).toHaveText('AI 估算');
    await expect(page.getByTestId('detail-basis')).toContainText('Mock 估算');
    await expect(page.getByTestId('detail-raw')).toHaveText('一碗牛肉面');
    await expect(page.getByTestId('detail-time')).toHaveText(/^\d{2}:\d{2}$/);
    await expect(page.getByTestId('detail-edit')).toBeVisible();
    await expect(page.getByTestId('detail-delete')).toBeVisible();
    await expect(page.getByTestId('detail-close')).toHaveCount(0);
    await shot(page, '05-home-detail-390.png');

    // 修正：名称/热量校验 → 保存 → 来源「手动修正」且 basis 保留
    await page.getByTestId('detail-edit').click();
    await expect(page.getByTestId('edit-sheet')).toBeVisible();
    await expect(page.getByTestId('edit-hint')).toContainText('手动修正');
    await page.getByTestId('edit-name').fill('');
    await page.getByTestId('edit-calories').fill('500');
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('edit-error')).toContainText('请输入食物名称');
    await page.getByTestId('edit-name').fill('修正牛肉面');
    await page.getByTestId('edit-calories').fill('abc');
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('edit-error')).toContainText('整数');
    await page.getByTestId('edit-calories').fill('500');
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('edit-sheet')).toHaveCount(0);
    await expect(page.locator('[data-testid="toast"]').last()).toContainText('已保存修改');

    // 详情保留并重算
    await expect(page.getByTestId('detail-name')).toHaveText('修正牛肉面');
    await expect(page.getByTestId('detail-calories')).toHaveText('500 大卡');
    await expect(page.getByTestId('detail-source')).toHaveText('手动修正');
    await expect(page.getByTestId('detail-basis')).toContainText('Mock 估算');
    // 今天可操作态：详情弹层用通用关闭按钮（历史只读态才是 detail-close「关闭」）
    await page.getByTestId('sheet-close').click();
    await expect(page.getByTestId('detail-sheet')).toHaveCount(0);
    const edited = page.locator('[data-testid="food-card"][data-food-name="修正牛肉面"]');
    await expect(edited).toHaveAttribute('data-calories', '500');
    await expect(edited).toHaveAttribute('data-source', '手动修正');
    await shot(page, '06-home-edited-390.png');

    // 历史日期：空态「这一天没有记录」，无 FAB、无添加入口，可一键回今天
    await page.getByTestId('date-prev').click();
    await expect(page.getByTestId('date-today-badge')).toHaveCount(0);
    await expect(page.getByTestId('home-empty')).toContainText('这一天没有记录');
    await expect(page.getByTestId('empty-back-today')).toBeVisible();
    await expect(page.getByTestId('home-fab')).toHaveCount(0);
    await expect(page.getByTestId('date-today-badge')).toHaveCount(0);
    await expect(page.getByTestId('date-next')).toBeEnabled();
    await shot(page, '07-home-history-empty-390.png');
    await page.getByTestId('empty-back-today').click();
    await expect(page.getByTestId('date-today-badge')).toBeVisible();
    await expect(edited).toBeVisible();

    // 删除：二次确认 → 空态 + toast
    await edited.click();
    await page.getByTestId('detail-delete').click();
    await expect(page.getByTestId('delete-dialog')).toBeVisible();
    await expect(page.getByTestId('delete-dialog')).toContainText('删除这条记录？');
    await expect(page.getByTestId('delete-dialog')).toContainText('删除后今天的热量会重新计算，且无法恢复。');
    // 取消不删除
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('delete-dialog')).toHaveCount(0);
    await expect(page.getByTestId('detail-sheet')).toBeVisible();
    await page.getByTestId('detail-delete').click();
    await page.getByTestId('confirm-ok').click();
    await expect(page.locator('[data-testid="toast"]').last()).toContainText('已删除');
    await expect(page.getByTestId('detail-sheet')).toHaveCount(0);
    await expect(page.getByTestId('delete-dialog')).toHaveCount(0);
    await expect(page.getByTestId('home-empty')).toContainText('今天还没有记录');
    await expect(page.getByTestId('food-card')).toHaveCount(0);

    // 刷新后确实已删除（非本地假删除）
    await page.getByTestId('home-refresh').click();
    await expect(page.getByTestId('home-empty')).toContainText('今天还没有记录');
    await expect(page.getByTestId('home-loading')).toHaveCount(0);
    await expect(page.getByTestId('food-card')).toHaveCount(0);
  });

  test('拍照添加：营养表来源（Mock label 场景）与普通餐食（AI 估算）；不出现总热量/营养表字段', async ({ page }) => {
    await registerAndOnboard(page, { nickname: '拍照测试' });

    // 营养标签：UI 上传固定文件名 food.jpg，Mock 无法从文件名判断 → 用测试头 X-Mock-Scenario: label
    // 触发服务端 Mock 的「营养标签」分支（该头仅 Mock & 非生产生效，生产 AI 由视觉模型自行判断）。
    await page.route('**/api/foods/photo', async (route) => {
      await route.continue({ headers: { ...route.request().headers(), 'x-mock-scenario': 'label' } });
    });
    await addPhotoFood(page, 'food-label.jpg');
    const chips = page.locator('[data-testid="food-card"][data-food-name="薯片"]');
    await expect(chips).toBeVisible();
    await expect(chips).toHaveAttribute('data-calories', '520');
    await expect(chips).toHaveAttribute('data-source', '营养表');
    await expect(chips.locator('img')).toHaveCount(1);
    await expect
      .poll(async () => chips.locator('img').evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
      .toBe(true);
    await page.unroute('**/api/foods/photo');
    await shot(page, '08-home-photo-label-390.png');

    // 普通餐食（Mock 默认 → 一碗牛肉面 520 AI 估算）
    await addPhotoFood(page, 'food-salad.jpg');
    const dish = page.locator('[data-testid="food-card"][data-food-name="一碗牛肉面"]');
    await expect(dish).toBeVisible();
    await expect(dish).toHaveAttribute('data-calories', '520');
    await expect(dish).toHaveAttribute('data-source', 'AI 估算');
    await expect(page.locator('[data-testid="food-card"]')).toHaveCount(2);
    await shot(page, '09-home-photo-two-390.png');

    // 不出现规范禁止的字段/入口（§15.1）
    const body = await page.locator('body').innerText();
    expect(body).not.toContain('总热量');
    expect(body).not.toContain('蛋白质');
    expect(body).not.toContain('碳水化合物');
    expect(body).not.toContain('餐次');
    // 布局不横向溢出（纵向滚动盒是 .app-shell，一并检查）
    const overflow = await page.evaluate(() => {
      const shell = document.querySelector('.app-shell') as HTMLElement | null;
      return Math.max(
        document.documentElement.scrollWidth - document.documentElement.clientWidth,
        shell ? shell.scrollWidth - shell.clientWidth : 0,
      );
    });
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('失败与恢复：网络失败 → 文字弹层内重试（同一请求不重复）→ 成功；非食物 → 不写假记录；照片失败改用文字', async ({ page }) => {
    await registerAndOnboard(page, { nickname: '重试测试' });

    // 1) 文字请求被中断 → 弹层保留并内联报错，后台留下 failed 待同步卡 → 恢复网络后重试成功
    await page.route('**/api/foods/text', (route) => route.abort());
    await page.getByTestId('home-fab').click();
    await expect(page.getByTestId('add-sheet')).toBeVisible();
    await page.getByTestId('add-text').click();
    await expect(page.getByTestId('text-sheet')).toBeVisible();
    await page.getByTestId('text-input').fill('饺子');
    await page.getByTestId('text-submit').click();
    await expect(page.getByTestId('text-error')).toContainText('网络开小差了');
    await expect(page.getByTestId('text-sheet')).toBeVisible();
    const pending = page.locator('[data-testid="pending-card"][data-status="failed"]');
    await expect(pending).toHaveCount(1);
    await expect(page.getByTestId('food-card')).toHaveCount(0);
    await shot(page, '10-home-pending-failed-390.png');

    await page.unroute('**/api/foods/text');
    await page.getByTestId('text-submit').click();
    await expect(page.getByTestId('text-sheet')).toHaveCount(0);
    const dumpling = page.locator('[data-testid="food-card"][data-food-name="饺子"]');
    await expect(dumpling).toBeVisible();
    await expect(dumpling).toHaveAttribute('data-calories', '300');
    await expect(page.locator('[data-testid="pending-card"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="food-card"]')).toHaveCount(1);
    // 刷新后仍只有一张（同一 client_request_id 未重复创建）
    await page.getByTestId('home-refresh').click();
    await expect(page.locator('[data-testid="food-card"]')).toHaveCount(1);
    await expect(dumpling).toBeVisible();

    // 2) 非食物描述：服务端 422 → 弹层内联提示，不产生假记录；取消后清掉 pending
    await page.getByTestId('home-fab').click();
    await page.getByTestId('add-text').click();
    await page.getByTestId('text-input').fill('hello');
    await page.getByTestId('text-submit').click();
    await expect(page.getByTestId('text-error')).toContainText('没估算出来');
    await expect(page.getByTestId('text-sheet')).toBeVisible();
    await expect(page.locator('[data-testid="pending-card"][data-status="failed"]')).toBeVisible();
    await expect(page.getByTestId('food-card')).toHaveCount(1);
    await page.getByTestId('text-cancel').click();
    await expect(page.getByTestId('text-sheet')).toHaveCount(0);
    await expect(page.locator('[data-testid="pending-card"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="food-card"]')).toHaveCount(1);
    await page.getByTestId('home-refresh').click();
    await expect(page.locator('[data-testid="food-card"]')).toHaveCount(1);
    await shot(page, '11-home-after-retry-390.png');

    // 3) 照片识别失败（X-Mock-Scenario: not_food）→ 待同步卡失败态 → 改用文字
    await page.route('**/api/foods/photo', async (route) => {
      await route.continue({ headers: { ...route.request().headers(), 'x-mock-scenario': 'not_food' } });
    });
    await page.getByTestId('home-fab').click();
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByTestId('add-photo').click();
    const chooser = await chooserPromise;
    await chooser.setFiles(NOFOOD_PATH);
    await expect(page.locator('[data-testid="pending-card"][data-status="failed"]')).toBeVisible();
    await expect(page.getByTestId('pending-error')).toContainText('没认出这是什么食物');
    await page.getByTestId('pending-use-text').click();
    await expect(page.getByTestId('text-sheet')).toBeVisible();
    await page.getByTestId('text-cancel').click();
    await expect(page.getByTestId('text-sheet')).toHaveCount(0);
    // 取消后不残留 pending 卡、也没有假记录
    await expect(page.locator('[data-testid="pending-card"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="food-card"]')).toHaveCount(1);
  });

  test('m04144：今日体重卡（卡流第一张 + 弹层更新）→ 瀑布流（照片偏右、文字/体重同列）→ 月历选日 → 键盘时隐藏底栏', async ({ page }) => {
    await registerAndOnboard(page, { nickname: '主页增强', weight: '80' });

    // ---- 今日体重卡：建档今天已记录 → 第一张卡 + 「更新」 ----
    const weightCard = page.getByTestId('home-weight-card');
    await expect(weightCard).toBeVisible();
    await expect(weightCard).toHaveAttribute('data-recorded', 'true');
    await expect(page.getByTestId('home-weight-value')).toContainText(/80\.0\s*kg/);
    await expect(page.getByTestId('home-weight-edit')).toHaveText('更新');
    await expect(page.getByTestId('home-empty')).toBeVisible(); // 空态仍保留体重入口

    // ---- 体重弹层：校验 → 更新 → toast → 卡片数值刷新 ----
    await weightCard.click();
    await expect(page.getByTestId('weight-sheet')).toBeVisible();
    await expect(page.getByTestId('weight-input')).toHaveValue('80.0');
    await page.getByTestId('weight-input').fill('');
    await page.getByTestId('weight-save').click();
    await expect(page.getByTestId('weight-error')).toContainText('请输入体重');
    await page.getByTestId('weight-input').fill('79.2');
    await page.getByTestId('weight-save').click();
    await expect(page.getByTestId('weight-sheet')).toHaveCount(0);
    await expect(page.locator('[data-testid="toast"]').last()).toContainText('已更新今日体重');
    await expect(page.getByTestId('home-weight-value')).toContainText(/79\.2\s*kg/);
    await shot(page, '03b-home-weight-card-390.png');

    // ---- 瀑布流：先加一张照片，再加两条文字 → 照片单独在右列，文字 + 体重卡同在左列 ----
    await addPhotoFood(page, 'food-salad.jpg');
    await addTextFood(page, '苹果');
    await addTextFood(page, '鸡蛋');
    const leftCol = page.locator('.home-col--left');
    const rightCol = page.locator('.home-col--right');
    await expect(leftCol.locator('[data-testid="home-weight-card"]')).toHaveCount(1);
    await expect(leftCol.locator('[data-testid="food-card"]')).toHaveCount(2);
    await expect(leftCol.locator('[data-testid="food-card"][data-food-name="苹果"]')).toHaveCount(1);
    await expect(leftCol.locator('[data-testid="food-card"][data-food-name="鸡蛋"]')).toHaveCount(1);
    await expect(rightCol.locator('[data-testid="food-card"]')).toHaveCount(1);
    await expect(rightCol.locator('[data-testid="food-card"][data-food-name="一碗牛肉面"]')).toHaveCount(1);
    await expect(rightCol.locator('[data-testid="food-card"][data-food-name="苹果"]')).toHaveCount(0);
    // 卡片流第一张是体重卡（视觉上在左列顶部）
    const firstCard = page.locator('[data-testid="home-weight-card"], [data-testid="food-card"]').first();
    await expect(firstCard).toHaveAttribute('data-testid', 'home-weight-card');
    // 不横向溢出（文档 + .app-shell 滚动盒）
    expect(
      await page.evaluate(() => {
        const shell = document.querySelector('.app-shell') as HTMLElement | null;
        return Math.max(
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
          shell ? shell.scrollWidth - shell.clientWidth : 0,
        );
      }),
    ).toBeLessThanOrEqual(1);
    await shot(page, '03c-home-masonry-390.png');

    // ---- 月历：点击日期标题打开 → 上一月/下一月 → 回到今天 → 选昨天 ----
    const today = await page.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    const yesterday = await page.evaluate(() => {
      const d = new Date(Date.now() - 24 * 3600 * 1000);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    });
    await page.getByTestId('date-title').click();
    await expect(page.getByTestId('calendar-sheet')).toBeVisible();
    const monthTitle = page.getByTestId('calendar-title');
    await expect(monthTitle).toHaveText(/^\d{4}年\d{1,2}月$/);
    const thisMonth = (await monthTitle.innerText()).trim();
    await expect(page.getByTestId(`calendar-day-${today}`)).toHaveAttribute('aria-current', 'date');
    await expect(page.getByTestId('calendar-today')).toBeDisabled(); // 当前就在今天
    await page.getByTestId('calendar-prev').click();
    await expect(monthTitle).not.toHaveText(thisMonth);
    await page.getByTestId('calendar-next').click();
    await expect(monthTitle).toHaveText(thisMonth);
    await page.getByTestId('calendar-day-' + yesterday).click();
    await expect(page.getByTestId('calendar-sheet')).toHaveCount(0);
    await expect(page.getByTestId('date-today-badge')).toHaveCount(0);
    await expect(page.getByTestId('home-empty')).toContainText('这一天没有记录');
    await expect(page.getByTestId('empty-back-today')).toBeVisible();
    // 非今天不显示体重卡
    await expect(page.getByTestId('home-weight-card')).toHaveCount(0);
    // 月历里「回到今天」→ 回到今天并恢复卡片
    await page.getByTestId('date-title').click();
    await expect(page.getByTestId('calendar-sheet')).toBeVisible();
    await page.getByTestId('calendar-today').click();
    await expect(page.getByTestId('calendar-sheet')).toHaveCount(0);
    await expect(page.getByTestId('date-today-badge')).toBeVisible();
    await expect(page.getByTestId('home-weight-card')).toBeVisible();
    await expect(page.getByTestId('food-card')).toHaveCount(3);

    // ---- 键盘打开（可编辑元素聚焦）→ 底栏隐藏；关闭弹层后恢复 ----
    const tabbar = page.getByTestId('tabbar');
    await expect(tabbar).toBeVisible();
    await page.getByTestId('home-fab').click();
    await page.getByTestId('add-text').click();
    await expect(page.getByTestId('text-sheet')).toBeVisible();
    await page.getByTestId('text-input').focus();
    await expect(page.locator('html')).toHaveClass(/keyboard-open/);
    await expect(tabbar).toBeHidden();
    await page.getByTestId('text-cancel').click();
    await expect(page.getByTestId('text-sheet')).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveClass(/keyboard-open/);
    await expect(tabbar).toBeVisible();
  });
});
