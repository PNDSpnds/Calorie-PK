import { expect, test, type Browser } from '@playwright/test';
import { addTextFood, barGeometry, enterCode, expectPkBar, readCode, registerAndOnboard, shot } from './helpers';

const BASE = 'http://127.0.0.1:5199';

/** 在独立浏览器上下文中注册并建档一个用户（避免多个账号共享 localStorage / 会话）。 */
async function newUser(browser: Browser, opts: { nickname: string; avatarKey?: string; username?: string }) {
  const ctx = await browser.newContext({
    baseURL: BASE,
    viewport: { width: 390, height: 844 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
  });
  const page = await ctx.newPage();
  const user = await registerAndOnboard(page, opts);
  return { ctx, page, user };
}

test.describe('E2E-08/09/10 房间：多饭搭子、抖音式 PK 分割点、全屏对比详情', () => {
  test('多饭搭子全流程：同码复用 → 横向多卡/全屏详情 → 添加饭搭子 → 重复配对 → 按房间解绑 → 刷新码失效 → 极端占比', async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);

    // 准备：甲 A=520（一碗牛肉面）、乙 B=180（沙拉）、丙 C=520（一碗牛肉面）、戊 E=350（苹果）、己 F=0（未记录）
    await registerAndOnboard(page, { nickname: '甲同学', avatarKey: 'sun' });
    await addTextFood(page, '一碗牛肉面');
    await page.goto('/#/room');
    await expect(page.getByTestId('room-pairing-panel')).toBeVisible();

    const b = await newUser(browser, { nickname: '乙同学', avatarKey: 'cloud' });
    const pageB = b.page;
    await addTextFood(pageB, '沙拉');
    await shot(pageB, '12-home-b-180-390.png');

    // ---------- 1) A 未配对态（保持旧界面/旧 testid） ----------
    await expect(page.getByTestId('room-pill')).toHaveText('未配对');
    await expect(page.getByTestId('room-title')).toHaveText('找到你的饭搭子');
    await expect(page.getByTestId('room-subtitle')).toHaveText('输入对方的 6 位连接码，开启每日热量 PK');
    await expect(page.getByTestId('room-code-input')).toBeVisible();
    await expect(page.getByTestId('room-next')).toBeDisabled();
    // 未配对态不出现对比卡/列表
    await expect(page.getByTestId('room-pk-card')).toHaveCount(0);
    await expect(page.getByTestId('room-buddy-card')).toHaveCount(0);
    const codeA = await readCode(page.getByTestId('room-mycode'));
    await shot(page, '13-room-unpaired-390.png');

    // 复制连接码（授予剪贴板权限，验证 toast）
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await page.getByTestId('room-copy').click();
    await expect(page.locator('[data-testid="toast"]').last()).toContainText(/已复制连接码|复制失败/);

    // 输入自己的码 → 不能和自己绑定
    await enterCode(page, codeA);
    await expect(page.getByTestId('room-error')).toContainText('不能和自己绑定');
    await expect(page.getByTestId('room-buddy-card')).toHaveCount(0);

    // 无效码 → 连接码无效或已失效
    await page.getByTestId('room-code-input').fill('ZZZZZZ');
    await page.getByTestId('room-next').click();
    await expect(page.getByTestId('room-error')).toContainText('连接码无效或已失效');

    // ---------- 2) B 用 A 的码配对：预览→确认；B 视角 180 vs 520（share 0.2571，分割点偏左） ----------
    await pageB.goto('/#/room');
    await expect(pageB.getByTestId('room-pill')).toHaveText('未配对');
    await enterCode(pageB, codeA);
    await expect(pageB.getByTestId('room-preview')).toBeVisible();
    await expect(pageB.getByTestId('room-preview')).toContainText('甲同学');
    await expect(pageB.getByTestId('room-preview')).toContainText('确认和 TA 配对吗？');
    await expect(pageB.getByTestId('room-buddy-card')).toHaveCount(0);
    await shot(pageB, '14-room-preview-390.png');
    // 重新输入可返回 6 格并保留输入
    await pageB.getByTestId('room-preview-reenter').click();
    await expect(pageB.getByTestId('room-preview')).toHaveCount(0);
    await expect(pageB.getByTestId('room-code-input')).toHaveValue(codeA);
    await pageB.getByTestId('room-next').click();
    await expect(pageB.getByTestId('room-preview')).toBeVisible();
    await pageB.getByTestId('room-preview-confirm').click();

    await expect(pageB.getByTestId('room-pill')).toContainText('已配对 · 今日PK');
    await expect(pageB.getByTestId('room-title')).toHaveText('一起吃出更好的自己');
    await expect(pageB.getByTestId('room-subtitle')).toHaveText('比较每日热量，互相鼓励坚持下去');
    await expect(pageB.getByTestId('room-buddy-card')).toHaveCount(1);
    await expect(pageB.getByTestId('room-pk-card')).toHaveCount(0); // PK 卡只在点卡后的全屏详情里
    const cardB = pageB.getByTestId('room-buddy-card').first();
    await expect(cardB).toContainText('甲同学');
    await expect(cardB.getByTestId('room-card-me-total')).toContainText(/180\s*大卡/);
    await expect(cardB.getByTestId('room-card-other-total')).toContainText(/520\s*大卡/);
    await expectPkBar(cardB.getByTestId('room-card-bar'), 180, 520, 'B 看甲');
    await expect(pageB.getByTestId('room-updated')).toContainText('更新于');
    await expect(pageB.locator('[data-testid="toast"]').last()).toContainText('配对成功');
    await shot(pageB, '16-room-paired-b-390.png');

    // ---------- 3) A 刷新看到 1 张卡（520 vs 180 → share 0.7429 偏右）；点卡进全屏详情 ----------
    await page.reload();
    await expect(page.getByTestId('room-buddy-card')).toHaveCount(1);
    const cardA1 = page.getByTestId('room-buddy-card').first();
    await expect(cardA1).toContainText('乙同学');
    await expect(cardA1.getByTestId('room-card-me-total')).toContainText(/520\s*大卡/);
    await expect(cardA1.getByTestId('room-card-other-total')).toContainText(/180\s*大卡/);
    await expectPkBar(cardA1.getByTestId('room-card-bar'), 520, 180, '甲看乙');
    await expect(page.getByTestId('room-pill')).toContainText('已配对 · 今日PK');
    await expect(page.getByTestId('room-title')).toHaveText('一起吃出更好的自己');
    await expect(page.getByTestId('room-subtitle')).toHaveText('比较每日热量，互相鼓励坚持下去');
    // 配对日=今天 → 日期左箭头禁用
    await expect(page.getByTestId('date-prev')).toBeDisabled();
    await shot(page, '15-room-paired-a-390.png');

    await cardA1.click();
    await expect(page.getByTestId('room-detail')).toBeVisible();
    const detail = page.getByTestId('room-detail');
    await expect(detail).toHaveAttribute('data-room-id', /.+/);
    await expect(page.getByTestId('room-detail-title')).toHaveText('和乙同学的 PK');
    await expect(page.getByTestId('room-detail-date')).toContainText(/\d{1,2}月\d{1,2}日/);
    await expect(page.getByTestId('room-pk-card')).toBeVisible();
    await expect(page.getByTestId('room-me-total')).toContainText(/520\s*大卡/);
    await expect(page.getByTestId('room-other-total')).toContainText(/180\s*大卡/);
    await expectPkBar(page.getByTestId('room-detail-bar'), 520, 180, '详情 甲看乙');
    await expect(page.getByTestId('room-vs')).toHaveCount(0); // VS 只在分割条圆钮里
    await expect(page.getByTestId('room-me-foods')).toBeVisible();
    await expect(page.getByTestId('room-other-foods')).toBeVisible();
    await expect(page.getByTestId('room-empty-cta')).toHaveCount(0);
    await shot(page, '15b-room-detail-390.png');
    await page.getByTestId('room-detail-close').click();
    await expect(page.getByTestId('room-detail')).toBeHidden();

    // ---------- 4) C 用同一个码（码不一次消费）配对 A → C 视角 520 vs 520 相等，分割点居中 ----------
    const c = await newUser(browser, { nickname: '丙同学', avatarKey: 'leaf' });
    const pageC = c.page;
    await addTextFood(pageC, '一碗牛肉面'); // 520
    await pageC.goto('/#/room');
    await expect(pageC.getByTestId('room-pill')).toHaveText('未配对');
    await enterCode(pageC, codeA);
    await expect(pageC.getByTestId('room-preview')).toContainText('甲同学');
    await pageC.getByTestId('room-preview-confirm').click();
    await expect(pageC.getByTestId('room-buddy-card')).toHaveCount(1);
    const cardC = pageC.getByTestId('room-buddy-card').first();
    await expect(cardC).toContainText('甲同学');
    await expect(cardC.getByTestId('room-card-me-total')).toContainText(/520\s*大卡/);
    await expect(cardC.getByTestId('room-card-other-total')).toContainText(/520\s*大卡/);
    await expectPkBar(cardC.getByTestId('room-card-bar'), 520, 520, '丙看甲（相等居中）');
    await shot(pageC, '16b-room-paired-c-390.png');

    // A 刷新 → 2 张横排卡：[乙(0.7429 偏右), 丙(0.5 居中)]
    await page.reload();
    await expect(page.getByTestId('room-buddy-card')).toHaveCount(2);
    const cardsA = page.getByTestId('room-buddy-card');
    await expect(cardsA.nth(0)).toContainText('乙同学');
    await expect(cardsA.nth(1)).toContainText('丙同学');
    await expect(cardsA.nth(0).getByTestId('room-card-me-total')).toContainText(/520\s*大卡/);
    await expect(cardsA.nth(0).getByTestId('room-card-other-total')).toContainText(/180\s*大卡/);
    await expectPkBar(cardsA.nth(0).getByTestId('room-card-bar'), 520, 180, '甲看乙（偏右）');
    await expect(cardsA.nth(1).getByTestId('room-card-me-total')).toContainText(/520\s*大卡/);
    await expect(cardsA.nth(1).getByTestId('room-card-other-total')).toContainText(/520\s*大卡/);
    await expectPkBar(cardsA.nth(1).getByTestId('room-card-bar'), 520, 520, '甲看丙（居中）');
    const roomIds = await cardsA.evaluateAll((els) => els.map((el) => el.getAttribute('data-room-id')));
    expect(new Set(roomIds).size).toBe(2);
    await shot(page, '15-room-paired-a-390.png');

    // ---------- 5) 戊 E(350 苹果)：B 在已配对页用「添加饭搭子」Sheet 输入 E 的码 → 配对成功 ----------
    const e = await newUser(browser, { nickname: '戊同学', avatarKey: 'peach' });
    const pageE = e.page;
    await addTextFood(pageE, '苹果'); // Mock 默认 350
    await pageE.goto('/#/room');
    const codeE1 = await readCode(pageE.getByTestId('room-mycode'));

    await pageB.getByTestId('room-add-buddy').click();
    const addSheet = pageB.getByTestId('room-add-sheet');
    await expect(addSheet).toBeVisible();
    await expect(addSheet).toContainText('添加饭搭子');
    await expect(addSheet).toContainText('把连接码发给好友，可同时添加多位饭搭子');
    await enterCode(addSheet, codeE1);
    await expect(addSheet.getByTestId('room-preview')).toContainText('戊同学');
    await addSheet.getByTestId('room-preview-confirm').click();
    await expect(addSheet).toBeHidden({ timeout: 10_000 });
    await expect(pageB.locator('[data-testid="toast"]').last()).toContainText('配对成功');
    await expect(pageB.getByTestId('room-buddy-card')).toHaveCount(2);
    const cardsB = pageB.getByTestId('room-buddy-card');
    await expect(cardsB.nth(0)).toContainText('甲同学');
    await expect(cardsB.nth(1)).toContainText('戊同学');
    await expect(cardsB.nth(0).getByTestId('room-card-me-total')).toContainText(/180\s*大卡/);
    await expect(cardsB.nth(0).getByTestId('room-card-other-total')).toContainText(/520\s*大卡/);
    await expectPkBar(cardsB.nth(0).getByTestId('room-card-bar'), 180, 520, 'B 看甲（偏左）');
    await expect(cardsB.nth(1).getByTestId('room-card-me-total')).toContainText(/180\s*大卡/);
    await expect(cardsB.nth(1).getByTestId('room-card-other-total')).toContainText(/350\s*大卡/);
    await expectPkBar(cardsB.nth(1).getByTestId('room-card-bar'), 180, 350, 'B 看戊（偏左）');
    await shot(pageB, '16-room-paired-b-390.png');

    // ---------- 6) 重复配对：B 再输 A 的码 → 409 ALREADY_PAIRED 新文案 ----------
    await pageB.getByTestId('room-add-buddy').click();
    await expect(addSheet).toBeVisible();
    await enterCode(addSheet, codeA);
    await expect(addSheet.getByTestId('room-error')).toContainText('你们已经是饭搭子了，无需重复配对');
    await expect(addSheet.getByTestId('room-preview')).toHaveCount(0);
    await pageB.getByTestId('room-add-cancel').click();
    await expect(addSheet).toBeHidden();
    await expect(pageB.getByTestId('room-buddy-card')).toHaveCount(2);

    // ---------- 7) A 在详情里按房间解除与乙的配对（取消不生效；确认后 A 剩 1 卡；B 剩 1 卡；C 不受影响） ----------
    await cardsA.nth(0).click();
    await expect(page.getByTestId('room-detail')).toBeVisible();
    await expect(page.getByTestId('room-detail-title')).toHaveText('和乙同学的 PK');
    await page.getByTestId('room-unpair').click();
    await expect(page.getByTestId('room-unpair-dialog')).toBeVisible();
    await expect(page.getByTestId('room-unpair-dialog')).toContainText('解除配对？');
    await expect(page.getByTestId('room-unpair-dialog')).toContainText('解除后双方无法再看共同 PK 历史');
    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('room-unpair-dialog')).toBeHidden();
    await expect(page.getByTestId('room-detail')).toBeVisible();
    await page.getByTestId('room-unpair').click();
    await expect(page.getByTestId('room-unpair-dialog')).toBeVisible();
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('room-detail')).toBeHidden({ timeout: 10_000 });
    await expect(page.locator('[data-testid="toast"]').last()).toContainText('已解除配对');
    await expect(page.getByTestId('room-buddy-card')).toHaveCount(1);
    const onlyA = page.getByTestId('room-buddy-card').first();
    await expect(onlyA).toContainText('丙同学');
    await expect(onlyA.getByTestId('room-card-me-total')).toContainText(/520\s*大卡/);
    await expect(onlyA.getByTestId('room-card-other-total')).toContainText(/520\s*大卡/);
    await expectPkBar(onlyA.getByTestId('room-card-bar'), 520, 520, '解绑后甲看丙（居中）');
    await shot(page, '17-room-paired-a-after-unpair-390.png');

    // B 刷新：2→1（剩戊），不额外提示「配对已解除」
    await pageB.getByTestId('room-data-refresh').click();
    await expect(pageB.getByTestId('room-buddy-card')).toHaveCount(1, { timeout: 10_000 });
    await expect(pageB.getByTestId('room-buddy-card').first()).toContainText('戊同学');
    await expect(pageB.getByTestId('room-buddy-card').first().getByTestId('room-card-other-total')).toContainText(
      /350\s*大卡/,
    );
    await expectPkBar(pageB.getByTestId('room-buddy-card').first().getByTestId('room-card-bar'), 180, 350, 'B 看戊');
    // C 刷新仍与甲配对
    await pageC.reload();
    await expect(pageC.getByTestId('room-buddy-card')).toHaveCount(1);
    await expect(pageC.getByTestId('room-buddy-card').first()).toContainText('甲同学');

    // ---------- 8) E 在「添加饭搭子」Sheet 里刷新连接码：取消保留 → 确认生效；旧码失效、新码可配对 ----------
    await pageE.reload();
    await expect(pageE.getByTestId('room-buddy-card')).toHaveCount(1);
    await expect(pageE.getByTestId('room-buddy-card').first()).toContainText('乙同学');
    await pageE.getByTestId('room-add-buddy').click();
    const addSheetE = pageE.getByTestId('room-add-sheet');
    await expect(addSheetE).toBeVisible();
    const codeE_1 = await readCode(addSheetE.getByTestId('room-mycode'));
    expect(codeE_1).toBe(codeE1);
    await addSheetE.getByTestId('room-code-refresh').click();
    await expect(pageE.getByTestId('room-refresh-code-dialog')).toBeVisible();
    await expect(pageE.getByTestId('room-refresh-code-dialog')).toContainText('刷新连接码？');
    await pageE.getByTestId('confirm-cancel').click();
    await expect(pageE.getByTestId('room-refresh-code-dialog')).toBeHidden();
    expect(await readCode(addSheetE.getByTestId('room-mycode'))).toBe(codeE_1);
    await addSheetE.getByTestId('room-code-refresh').click();
    await pageE.getByTestId('confirm-ok').click();
    await expect(pageE.locator('[data-testid="toast"]').last()).toContainText('连接码已刷新');
    let codeE2 = '';
    await expect
      .poll(async () => {
        const c = (await addSheetE.getByTestId('room-mycode').innerText()).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        if (/^[A-Z0-9]{6}$/.test(c) && c !== codeE_1) {
          codeE2 = c;
          return true;
        }
        return false;
      })
      .toBe(true);

    // ---------- 9) 己 F(未记录 0)：旧码失效 → 新码配对 E；F 视角 0 vs 350 落最左端；E 视角 350 vs 0 落最右端 ----------
    const f = await newUser(browser, { nickname: '己同学', avatarKey: 'moon' });
    const pageF = f.page;
    await pageF.goto('/#/room');
    await expect(pageF.getByTestId('room-pill')).toHaveText('未配对');
    await enterCode(pageF, codeE_1);
    await expect(pageF.getByTestId('room-error')).toContainText('连接码无效或已失效');
    await enterCode(pageF, codeE2);
    await expect(pageF.getByTestId('room-preview')).toContainText('戊同学');
    await pageF.getByTestId('room-preview-confirm').click();
    await expect(pageF.getByTestId('room-buddy-card')).toHaveCount(1);
    const cardF = pageF.getByTestId('room-buddy-card').first();
    await expect(cardF).toContainText('戊同学');
    await expect(cardF.getByTestId('room-card-me-total')).toContainText(/0\s*大卡/);
    await expect(cardF.getByTestId('room-card-other-total')).toContainText(/350\s*大卡/);
    await expectPkBar(cardF.getByTestId('room-card-bar'), 0, 350, '己看戊（0 → 最左端）');
    const gF = await barGeometry(cardF.getByTestId('room-card-bar'));
    expect(Math.abs(gF.knobCenter - gF.track.x), 'share=0 时圆钮圆心应贴住轨道左端').toBeLessThanOrEqual(1.6);
    await shot(pageF, '19b-room-extreme-f-390.png');
    // F 详情：自己未记录 → 「未记录」+ 去记录 CTA；对方 0 大卡是已记录，不显示「未记录」
    await cardF.click();
    await expect(pageF.getByTestId('room-detail')).toBeVisible();
    await expect(pageF.getByTestId('room-pk-card')).toContainText('未记录');
    await expect(pageF.getByTestId('room-me-foods')).toContainText('还没有记录');
    await expect(pageF.getByTestId('room-other-foods')).toContainText('苹果');
    await expect(pageF.getByTestId('room-empty-cta')).toBeVisible();
    await expect(pageF.getByTestId('room-detail-title')).toHaveText('和戊同学的 PK');
    await expectPkBar(pageF.getByTestId('room-detail-bar'), 0, 350, '详情 己看戊（最左端）');
    await pageF.getByTestId('room-detail-close').click();
    await expect(pageF.getByTestId('room-detail')).toBeHidden();

    // E 关闭 Sheet 后刷新：2 张卡 [乙(350 vs 180 → 0.6604 偏右), 己(350 vs 0 → 1.0000 最右端)]
    await addSheetE.getByTestId('room-add-cancel').click();
    await expect(addSheetE).toBeHidden();
    await pageE.reload();
    await expect(pageE.getByTestId('room-buddy-card')).toHaveCount(2);
    const cardsE = pageE.getByTestId('room-buddy-card');
    await expect(cardsE.nth(0)).toContainText('乙同学');
    await expect(cardsE.nth(1)).toContainText('己同学');
    await expect(cardsE.nth(0).getByTestId('room-card-me-total')).toContainText(/350\s*大卡/);
    await expect(cardsE.nth(0).getByTestId('room-card-other-total')).toContainText(/180\s*大卡/);
    await expectPkBar(cardsE.nth(0).getByTestId('room-card-bar'), 350, 180, '戊看乙（偏右）');
    await expect(cardsE.nth(1).getByTestId('room-card-me-total')).toContainText(/350\s*大卡/);
    await expect(cardsE.nth(1).getByTestId('room-card-other-total')).toContainText(/0\s*大卡/);
    await expectPkBar(cardsE.nth(1).getByTestId('room-card-bar'), 350, 0, '戊看己（1 → 最右端）');
    const gE = await barGeometry(cardsE.nth(1).getByTestId('room-card-bar'));
    expect(Math.abs(gE.knobCenter - gE.track.right), 'share=1 时圆钮圆心应贴住轨道右端').toBeLessThanOrEqual(1.6);
    await shot(pageE, '19-room-extreme-e-390.png');

    await b.ctx.close();
    await c.ctx.close();
    await e.ctx.close();
    await f.ctx.close();
  });

  test('房间空态：0 大卡已记录与未记录区分；相等(0:0)居中；去记录 CTA 跳转主页', async ({ page, browser }) => {
    test.setTimeout(120_000);
    // 空态甲：记录「水」→ Mock 0 大卡（已记录，有 1 条记录）；空态乙：完全没有记录
    await registerAndOnboard(page, { nickname: '空态甲' });
    const waterCard = await addTextFood(page, '水');
    await expect(waterCard).toContainText(/0\s*大卡/);
    await page.goto('/#/room');
    const codeA = await readCode(page.getByTestId('room-mycode'));

    const b = await newUser(browser, { nickname: '空态乙' });
    const pageB = b.page;
    await pageB.goto('/#/room');
    await enterCode(pageB, codeA);
    await expect(pageB.getByTestId('room-preview')).toContainText('空态甲');
    await pageB.getByTestId('room-preview-confirm').click();
    await expect(pageB.getByTestId('room-buddy-card')).toHaveCount(1);
    const cardB = pageB.getByTestId('room-buddy-card').first();
    await expect(cardB).toContainText('空态甲');
    await expect(cardB.getByTestId('room-card-me-total')).toContainText(/0\s*大卡/);
    await expect(cardB.getByTestId('room-card-other-total')).toContainText(/0\s*大卡/);
    // 0:0 相等 → 分割点居中
    await expectPkBar(cardB.getByTestId('room-card-bar'), 0, 0, '空态乙看甲（0:0 居中）');

    await cardB.click();
    await expect(pageB.getByTestId('room-detail')).toBeVisible();
    const pkCard = pageB.getByTestId('room-pk-card');
    await expect(pkCard).toBeVisible();
    await expect(pageB.getByTestId('room-me-total')).toContainText(/0\s*大卡/);
    await expect(pageB.getByTestId('room-other-total')).toContainText(/0\s*大卡/);
    await expectPkBar(pageB.getByTestId('room-detail-bar'), 0, 0, '详情 空态乙看甲（0:0 居中）');
    // 空态乙（自己）未记录 → 自己一侧有「未记录」+ 去记录 CTA；空态甲（对方）0 大卡是已记录，不出现「未记录」
    await expect(pageB.getByTestId('room-me-foods')).toContainText('还没有记录');
    await expect(pageB.getByTestId('room-empty-cta')).toBeVisible();
    const otherSide = pageB.getByTestId('room-other-foods');
    await expect(otherSide).toContainText('水');
    await expect(otherSide).toContainText(/0\s*大卡/);
    const otherSideText = (await otherSide.innerText()).replace(/\s+/g, '');
    expect(otherSideText).not.toContain('未记录');
    await shot(pageB, '18-room-empty-pk-390.png');

    // CTA 跳转主页
    await pageB.getByTestId('room-empty-cta').click();
    await expect(pageB).toHaveURL(/#\/home/);
    await expect(pageB.getByTestId('home-page')).toBeVisible();
    await b.ctx.close();
  });
});
