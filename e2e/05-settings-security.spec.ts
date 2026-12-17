/**
 * E2E-12 / E2E-13 / E2E-14：设置页（服务器地址/隐私/关于/退出登录）、
 * 以及用真实 HTTP 请求验证服务端安全边界（未授权、越权改删、媒体访问控制、
 * 未来日期、配对前日期、脚本注入、SQLi 登录、解绑后旧图失效、登出失效）。
 */
import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { PASSWORD, fixturePath, registerAndOnboard, shot, uniqueUsername } from './helpers';

/** E2E 后端固定地址（e2e/start-server.mjs：PORT=8791、AI_MOCK=1、APP_TIMEZONE=Asia/Shanghai）。 */
const API = 'http://127.0.0.1:8791';
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function readCode(res: APIResponse): Promise<string> {
  const body = (await res.json()) as { error?: { code?: string } };
  return body.error?.code ?? '';
}

async function apiRegister(request: APIRequestContext, username: string) {
  const res = await request.post(`${API}/api/auth/register`, { data: { username, password: PASSWORD } });
  expect(res.status()).toBe(201);
  const body = (await res.json()) as { token: string; user: { id: string; username: string } };
  return body;
}

async function apiOnboard(request: APIRequestContext, token: string) {
  const res = await request.post(`${API}/api/onboarding`, {
    headers: bearer(token),
    data: { height_cm: 175, weight_kg: 80 },
  });
  expect(res.status()).toBe(200);
}

/** 昵称与用户名不同（注册默认 nickname=username；房间视图合法返回昵称，需借此验证不泄露用户名）。 */
async function apiSetNickname(request: APIRequestContext, token: string, nickname: string) {
  const res = await request.patch(`${API}/api/me`, { headers: bearer(token), data: { nickname } });
  expect(res.status()).toBe(200);
}

test.describe('设置 / 隐私 / 关于 / 退出登录', () => {
  test('设置页仅保留隐私/关于/退出登录（无服务器地址入口）；旧 rp.server 被忽略；隐私与关于页；退出登录确认', async ({ page }) => {
    const account = await registerAndOnboard(page, { nickname: '设置测试' });

    // ---- 进入设置页 ----
    await page.getByTestId('tab-me').click();
    await expect(page).toHaveURL(/#\/me$/);
    await page.getByTestId('me-settings-row').click();
    await expect(page).toHaveURL(/#\/me\/settings$/);
    // m04144-5 / m04173：设置页不再有服务器地址入口
    await expect(page.getByTestId('settings-server-row')).toHaveCount(0);
    await expect(page.getByTestId('settings-server-value')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('服务器地址');
    await shot(page, '05-settings.png');

    // ---- 隐私说明 ----
    await page.getByTestId('settings-privacy').click();
    await expect(page).toHaveURL(/#\/me\/privacy$/);
    await expect(page.getByTestId('privacy-page')).toBeVisible();
    const privacyBody = await page.getByTestId('privacy-page').innerText();
    expect(privacyBody).toContain('原始照片只保存在你的手机上');
    expect(privacyBody).toContain('AI 服务商');
    expect(privacyBody).toContain('饭搭子看不到');
    expect(privacyBody).toContain('不提供账号自助注销');
    expect(privacyBody).toContain('不构成医疗诊断或治疗建议');
    expect(privacyBody).toContain('不会随照片发送用户名、体重、身高、目标、配对关系或登录凭证');
    await shot(page, '05-privacy.png');
    await page.getByTestId('topbar-back').click();
    await expect(page).toHaveURL(/#\/me$/);

    // ---- 关于 ----
    await page.getByTestId('me-settings-row').click();
    await page.getByTestId('settings-about').click();
    await expect(page).toHaveURL(/#\/me\/about$/);
    await expect(page.getByTestId('about-page')).toBeVisible();
    await expect(page.getByTestId('about-version')).toHaveText('版本 1.0.0');
    const aboutBody = await page.getByTestId('about-page').innerText();
    expect(aboutBody).toContain('热量PK');
    expect(aboutBody).toContain('不构成医疗建议');
    expect(aboutBody).toContain('数据由你掌控');
    await shot(page, '05-about.png');
    await page.getByTestId('topbar-back').click();
    await expect(page).toHaveURL(/#\/me$/);

    // ---- 退出登录：取消保持登录；确认后清会话 ----
    await page.getByTestId('me-settings-row').click();
    await page.getByTestId('settings-logout').click();
    await expect(page.getByTestId('confirm-logout')).toBeVisible();
    await expect(page.getByTestId('confirm-logout')).toContainText('退出登录？');
    await expect(page.getByTestId('confirm-logout')).toContainText('本地原始照片仍保留');
    await page.getByTestId('confirm-logout').getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('confirm-logout')).toBeHidden();
    await expect(page).toHaveURL(/#\/me\/settings$/);
    expect(await page.evaluate(() => localStorage.getItem('rp.token'))).not.toBeNull();

    await page.getByTestId('settings-logout').click();
    await page.getByTestId('confirm-logout').getByTestId('confirm-ok').click();
    await expect(page).toHaveURL(/#\/login$/);
    expect(await page.evaluate(() => localStorage.getItem('rp.token'))).toBeNull();
    // 登录页/注册页都不再有服务器设置入口（m04144-5）
    await expect(page.getByTestId('login-server-btn')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('服务器设置');
    await page.getByTestId('login-to-register').click();
    await expect(page).toHaveURL(/#\/register$/);
    await expect(page.getByTestId('reg-server-btn')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('服务器设置');
    await page.goBack();
    await expect(page).toHaveURL(/#\/login$/);

    // 退出后访问 /me/weight 被路由守卫拦回 /login
    await page.goto('/#/me/weight');
    await expect(page).toHaveURL(/#\/login$/);
    await expect(page.getByTestId('login-username')).toBeVisible();

    // ---- m04173：App 固定使用内置服务器地址；旧的 rp.server 存储被忽略，不再能切走 ----
    await page.evaluate(() => localStorage.setItem('rp.server', 'http://127.0.0.1:1'));
    await page.reload();
    await expect(page).toHaveURL(/#\/login$/);
    await expect(page.getByTestId('login-server-btn')).toHaveCount(0);
    await page.getByTestId('login-username').fill(account.username);
    await page.getByTestId('login-password').fill(PASSWORD);
    await page.getByTestId('login-submit').click();
    await expect(page).toHaveURL(/#\/home$/);
    await expect(page.getByTestId('home-page')).toBeVisible();
  });
});

test.describe('服务端安全边界（真实 HTTP，不经过 UI）', () => {
  test('未授权/越权/媒体访问控制/日期边界/注入/解绑/登出', async ({ request }) => {
    const a = await apiRegister(request, uniqueUsername('sec_a'));
    const b = await apiRegister(request, uniqueUsername('sec_b'));
    const c = await apiRegister(request, uniqueUsername('sec_c'));
    const d = await apiRegister(request, uniqueUsername('sec_d')); // 未建档
    await apiOnboard(request, a.token);
    await apiOnboard(request, b.token);
    await apiOnboard(request, c.token);
    const nickA = `甲${a.user.username.slice(-4)}`;
    const nickB = `乙${b.user.username.slice(-4)}`;
    const nickC = `丙${c.user.username.slice(-4)}`;
    await apiSetNickname(request, a.token, nickA);
    await apiSetNickname(request, b.token, nickB);
    await apiSetNickname(request, c.token, nickC);

    // ---- 1. 未登录 / 伪造 token → 401 ----
    let res = await request.get(`${API}/api/me`);
    expect(res.status()).toBe(401);
    expect(await readCode(res)).toBe('UNAUTHORIZED');
    res = await request.get(`${API}/api/me`, { headers: bearer('not-a-real-token') });
    expect(res.status()).toBe(401);
    res = await request.get(`${API}/api/foods`, { headers: bearer('not-a-real-token') });
    expect(res.status()).toBe(401);

    // ---- 2. 未完成建档访问业务端点 → 403 ONBOARDING_REQUIRED ----
    res = await request.get(`${API}/api/foods`, { headers: bearer(d.token) });
    expect(res.status()).toBe(403);
    expect(await readCode(res)).toBe('ONBOARDING_REQUIRED');

    // ---- 3. A 通过真实照片上传创建记录（Mock 默认：一碗牛肉面 520 AI 估算）----
    res = await request.post(`${API}/api/foods/photo`, {
      headers: bearer(a.token),
      multipart: {
        image: { name: 'food.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(fixturePath('food-salad.jpg')) },
        client_request_id: randomUUID(),
      },
    });
    expect(res.status()).toBe(201);
    const aCreated = (await res.json()) as {
      food: { id: string; food_name: string; calories_kcal: number; image_id: string | null; source_label: string };
    };
    expect(aCreated.food.food_name).toBe('一碗牛肉面');
    expect(aCreated.food.calories_kcal).toBe(520);
    expect(aCreated.food.source_label).toBe('AI 估算');
    const imageId = aCreated.food.image_id;
    expect(imageId).toBeTruthy();
    const foodId = aCreated.food.id;

    // ---- 4. 媒体访问控制 ----
    // 本人：display / thumb 均可读
    res = await request.get(`${API}/api/media/${imageId}?variant=display`, { headers: bearer(a.token) });
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('image/jpeg');
    res = await request.get(`${API}/api/media/${imageId}?variant=thumb`, { headers: bearer(a.token) });
    expect(res.status()).toBe(200);
    // 未登录 → 401；伪造 token → 401
    res = await request.get(`${API}/api/media/${imageId}?variant=thumb`);
    expect(res.status()).toBe(401);
    res = await request.get(`${API}/api/media/${imageId}?variant=thumb`, { headers: bearer('bad') });
    expect(res.status()).toBe(401);
    // 未配对的 B / C → 404（不泄露图片存在性）
    res = await request.get(`${API}/api/media/${imageId}?variant=thumb`, { headers: bearer(b.token) });
    expect(res.status()).toBe(404);
    res = await request.get(`${API}/api/media/${imageId}?variant=display`, { headers: bearer(c.token) });
    expect(res.status()).toBe(404);
    // 不存在的 imageId → 404
    res = await request.get(`${API}/api/media/00000000-0000-4000-8000-000000000000?variant=thumb`, {
      headers: bearer(a.token),
    });
    expect(res.status()).toBe(404);

    // ---- 5. 越权读/改/删他人记录 ----
    res = await request.get(`${API}/api/foods`, { headers: bearer(b.token) });
    expect(res.status()).toBe(200);
    expect(((await res.json()) as { food_count: number; foods: Array<{ id: string }> }).food_count).toBe(0);
    res = await request.patch(`${API}/api/foods/${foodId}`, { headers: bearer(b.token), data: { calories_kcal: 1 } });
    expect(res.status()).toBe(404);
    expect(await readCode(res)).toBe('NOT_FOUND');
    res = await request.delete(`${API}/api/foods/${foodId}`, { headers: bearer(b.token) });
    expect(res.status()).toBe(404);
    expect(await readCode(res)).toBe('NOT_FOUND');
    // A 的记录未被改动
    res = await request.get(`${API}/api/foods`, { headers: bearer(a.token) });
    const aFoods = (await res.json()) as { food_count: number; total_calories: number; foods: Array<{ id: string; calories_kcal: number }> };
    expect(aFoods.food_count).toBe(1);
    expect(aFoods.total_calories).toBe(520);
    expect(aFoods.foods[0].id).toBe(foodId);

    // ---- 6. 多饭搭子：同一连接码可被多人复用；B/C 只能看缩略图，不能看大图；非饭搭子 404 ----
    res = await request.get(`${API}/api/room`, { headers: bearer(a.token) });
    expect(res.status()).toBe(200);
    const roomA = (await res.json()) as { paired: boolean; my_code?: string };
    expect(roomA.paired).toBe(false);
    const code = roomA.my_code ?? '';
    expect(code).toMatch(/^[A-Z2-9]{6}$/);

    // B 先预览（不消费码、不绑定、不改状态），再确认
    res = await request.post(`${API}/api/pairing/preview`, { headers: bearer(b.token), data: { code: code.toLowerCase() } });
    expect(res.status()).toBe(200);
    expect(((await res.json()) as { partner: { nickname: string } }).partner.nickname).toBe(nickA);
    res = await request.get(`${API}/api/room`, { headers: bearer(b.token) });
    expect(((await res.json()) as { paired: boolean }).paired).toBe(false);

    res = await request.post(`${API}/api/pairing/confirm`, { headers: bearer(b.token), data: { code } });
    expect(res.status()).toBe(201);
    const pairB = (await res.json()) as {
      paired: boolean;
      my_code?: string;
      rooms: Array<{ id: string; paired_date: string; other: { nickname: string } }>;
    };
    expect(pairB.paired).toBe(true);
    expect(pairB.rooms).toHaveLength(1);
    expect(pairB.rooms[0].other.nickname).toBe(nickA);
    expect(typeof pairB.rooms[0].id).toBe('string');
    expect(pairB.rooms[0].id).toMatch(/^[0-9a-f-]{36}$/);
    const roomBId = pairB.rooms[0].id;

    // B 已与 A 是饭搭子：再预览/确认 A 的码 → 409 ALREADY_PAIRED；码未被消费
    res = await request.post(`${API}/api/pairing/preview`, { headers: bearer(b.token), data: { code } });
    expect(res.status()).toBe(409);
    expect(await readCode(res)).toBe('ALREADY_PAIRED');
    res = await request.post(`${API}/api/pairing/confirm`, { headers: bearer(b.token), data: { code } });
    expect(res.status()).toBe(409);
    expect(await readCode(res)).toBe('ALREADY_PAIRED');

    // 配对后 B 只能看缩略图，不能看大图；C 仍未配对 → 404
    res = await request.get(`${API}/api/media/${imageId}?variant=thumb`, { headers: bearer(b.token) });
    expect(res.status()).toBe(200);
    res = await request.get(`${API}/api/media/${imageId}?variant=display`, { headers: bearer(b.token) });
    expect(res.status()).toBe(404);
    res = await request.get(`${API}/api/media/${imageId}?variant=thumb`, { headers: bearer(c.token) });
    expect(res.status()).toBe(404);

    // C 复用同一个码（不消耗、可多人复用）→ 再添加一位饭搭子
    res = await request.post(`${API}/api/pairing/preview`, { headers: bearer(c.token), data: { code } });
    expect(res.status()).toBe(200);
    res = await request.post(`${API}/api/pairing/confirm`, { headers: bearer(c.token), data: { code } });
    expect(res.status()).toBe(201);
    const pairC = (await res.json()) as { rooms: Array<{ id: string; other: { nickname: string } }> };
    expect(pairC.rooms).toHaveLength(1);
    expect(pairC.rooms[0].other.nickname).toBe(nickA);
    expect(pairC.rooms[0].id).not.toBe(roomBId);
    res = await request.get(`${API}/api/media/${imageId}?variant=thumb`, { headers: bearer(c.token) });
    expect(res.status()).toBe(200);
    res = await request.get(`${API}/api/media/${imageId}?variant=display`, { headers: bearer(c.token) });
    expect(res.status()).toBe(404);

    // A 视角：与 B、C 各一个房间；只返回昵称，不泄露用户名、体重、身高、目标
    res = await request.get(`${API}/api/room`, { headers: bearer(a.token) });
    expect(res.status()).toBe(200);
    const roomAText = await res.text();
    expect(roomAText).toContain('"paired":true');
    expect(roomAText).toContain(nickB);
    expect(roomAText).toContain(nickC);
    expect(roomAText).not.toContain(a.user.username);
    expect(roomAText).not.toContain(b.user.username);
    expect(roomAText).not.toContain(c.user.username);
    expect(roomAText).not.toContain('username');
    expect(roomAText).not.toContain('weight');
    expect(roomAText).not.toContain('height');
    expect(roomAText).not.toContain('target');
    const roomAJson = JSON.parse(roomAText) as {
      rooms: Array<{ id: string; other: { nickname: string } }>;
      me: { nickname: string; total_calories: number };
    };
    expect(roomAJson.rooms).toHaveLength(2);
    expect(roomAJson.rooms.map((r) => r.other.nickname).sort()).toEqual([nickB, nickC].sort());
    expect(roomAJson.me.nickname).toBe(nickA);
    expect(roomAJson.me.total_calories).toBe(520);
    const roomACId = roomAJson.rooms.find((r) => r.other.nickname === nickC)!.id;

    // 房间视图：B 视角 me=B / other=A；看不到 C；不泄露用户名、体重、身高
    res = await request.get(`${API}/api/room`, { headers: bearer(b.token) });
    expect(res.status()).toBe(200);
    const roomBText = await res.text();
    expect(roomBText).toContain('"paired":true');
    expect(roomBText).toContain(nickA);
    expect(roomBText).toContain(nickB);
    expect(roomBText).not.toContain(nickC);
    expect(roomBText).not.toContain(a.user.username);
    expect(roomBText).not.toContain(b.user.username);
    expect(roomBText).not.toContain(c.user.username);
    expect(roomBText).not.toContain('username');
    expect(roomBText).not.toContain('weight');
    expect(roomBText).not.toContain('height');
    expect(roomBText).not.toContain('target');

    // ---- 6b. 连接码刷新：旧码立即失效；不影响已存在房间 ----
    res = await request.post(`${API}/api/pairing/code/refresh`, { headers: bearer(a.token) });
    expect(res.status()).toBe(200);
    const refreshed = (await res.json()) as { my_code: string };
    expect(refreshed.my_code).toMatch(/^[A-Z2-9]{6}$/);
    expect(refreshed.my_code).not.toBe(code);
    // 旧码：A 自己（本人退役码）→ CODE_SELF；对已与 A 配对的 B → CODE_INVALID
    res = await request.post(`${API}/api/pairing/preview`, { headers: bearer(a.token), data: { code } });
    expect(res.status()).toBe(400);
    expect(await readCode(res)).toBe('CODE_SELF');
    res = await request.post(`${API}/api/pairing/preview`, { headers: bearer(b.token), data: { code } });
    expect(res.status()).toBe(400);
    expect(await readCode(res)).toBe('CODE_INVALID');
    // 新码：B 已是 A 的饭搭子 → ALREADY_PAIRED；A 自己 → CODE_SELF
    res = await request.post(`${API}/api/pairing/preview`, { headers: bearer(b.token), data: { code: refreshed.my_code } });
    expect(res.status()).toBe(409);
    expect(await readCode(res)).toBe('ALREADY_PAIRED');
    res = await request.post(`${API}/api/pairing/preview`, { headers: bearer(a.token), data: { code: refreshed.my_code } });
    expect(res.status()).toBe(400);
    expect(await readCode(res)).toBe('CODE_SELF');
    // 已有房间不受刷新码影响
    res = await request.get(`${API}/api/room`, { headers: bearer(b.token) });
    expect(((await res.json()) as { rooms: Array<{ id: string }> }).rooms.map((r) => r.id)).toEqual([roomBId]);
    res = await request.get(`${API}/api/media/${imageId}?variant=thumb`, { headers: bearer(b.token) });
    expect(res.status()).toBe(200);

    // 对方仍不能改/删 A 的记录
    res = await request.patch(`${API}/api/foods/${foodId}`, { headers: bearer(b.token), data: { food_name: '篡改' } });
    expect(res.status()).toBe(404);

    // ---- 7. 日期边界 ----
    const yesterday = new Date(Date.now() + 8 * 3600 * 1000 - 24 * 3600 * 1000).toISOString().slice(0, 10);
    res = await request.get(`${API}/api/room?date=${yesterday}`, { headers: bearer(a.token) });
    expect(res.status()).toBe(400);
    expect(await readCode(res)).toBe('BEFORE_PAIRING');
    res = await request.get(`${API}/api/foods?date=2099-01-01`, { headers: bearer(a.token) });
    expect(res.status()).toBe(400);
    expect(await readCode(res)).toBe('FUTURE_DATE');
    res = await request.get(`${API}/api/room?date=2099-01-01`, { headers: bearer(a.token) });
    expect(res.status()).toBe(400);
    expect(await readCode(res)).toBe('FUTURE_DATE');
    res = await request.get(`${API}/api/foods?date=2026-13-99`, { headers: bearer(a.token) });
    expect(res.status()).toBe(400);
    // 写接口不接受 date
    res = await request.post(`${API}/api/weights`, { headers: bearer(a.token), data: { weight_kg: 75, date: yesterday } });
    expect(res.status()).toBe(400);
    res = await request.post(`${API}/api/foods/text`, {
      headers: bearer(a.token),
      data: { text: '苹果', client_request_id: randomUUID(), date: yesterday },
    });
    expect(res.status()).toBe(400);

    // ---- 8. 注入/XSS 边界 ----
    res = await request.post(`${API}/api/auth/login`, { data: { username: "' OR 1=1 --", password: 'whatever' } });
    expect(res.status()).toBe(401);
    expect(await readCode(res)).toBe('INVALID_CREDENTIALS');
    res = await request.patch(`${API}/api/foods/${foodId}`, {
      headers: bearer(a.token),
      data: { food_name: '<script>alert(1)</script>' },
    });
    expect(res.status()).toBe(400);
    expect(await readCode(res)).toBe('VALIDATION_ERROR');
    res = await request.patch(`${API}/api/foods/${foodId}`, {
      headers: bearer(a.token),
      data: { calories_kcal: 10001 },
    });
    expect(res.status()).toBe(400);
    // 记录仍为原值
    res = await request.get(`${API}/api/foods`, { headers: bearer(a.token) });
    const afterXss = (await res.json()) as { foods: Array<{ food_name: string; calories_kcal: number }> };
    expect(afterXss.foods[0].food_name).toBe('一碗牛肉面');
    expect(afterXss.foods[0].calories_kcal).toBe(520);

    // 健康检查不泄露 AI 配置细节
    res = await request.get(`${API}/api/health`);
    expect(res.status()).toBe(200);
    const healthText = await res.text();
    expect(healthText).toContain('"ai":"mock"');
    expect(healthText).not.toContain('api_key');
    expect(healthText).not.toContain('base_url');
    expect(healthText).not.toContain('AI_API_KEY');

    // ---- 9. 解绑单个饭搭子：只影响对应房间；其他房间/历史/旧图按房间失效 ----
    res = await request.delete(`${API}/api/pairing/${roomBId}`, { headers: bearer(a.token) });
    expect(res.status()).toBe(200);
    const unpairB = (await res.json()) as { room_id: string; today: string; remaining_rooms: number };
    expect(unpairB.room_id).toBe(roomBId);
    expect(unpairB.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(unpairB.remaining_rooms).toBe(1);
    // B 立刻看不到 A 的缩略图；C 与 A 仍配对 → 仍可看
    res = await request.get(`${API}/api/media/${imageId}?variant=thumb`, { headers: bearer(b.token) });
    expect(res.status()).toBe(404);
    res = await request.get(`${API}/api/media/${imageId}?variant=thumb`, { headers: bearer(c.token) });
    expect(res.status()).toBe(200);
    res = await request.get(`${API}/api/room`, { headers: bearer(b.token) });
    expect(((await res.json()) as { paired: boolean }).paired).toBe(false);
    res = await request.get(`${API}/api/room`, { headers: bearer(a.token) });
    const roomAAfterB = (await res.json()) as { rooms: Array<{ id: string; other: { nickname: string } }> };
    expect(roomAAfterB.rooms.map((r) => r.id)).toEqual([roomACId]);
    // 重复解绑 / 非成员解绑 / 非法 id：不泄露房间存在性
    res = await request.delete(`${API}/api/pairing/${roomBId}`, { headers: bearer(a.token) });
    expect(res.status()).toBe(409);
    expect(await readCode(res)).toBe('NOT_PAIRED');
    res = await request.delete(`${API}/api/pairing/${roomACId}`, { headers: bearer(b.token) });
    expect(res.status()).toBe(409);
    expect(await readCode(res)).toBe('NOT_PAIRED');
    res = await request.delete(`${API}/api/pairing/not-a-uuid`, { headers: bearer(a.token) });
    expect(res.status()).toBe(400);
    expect(await readCode(res)).toBe('VALIDATION_ERROR');
    // C（房间成员）解绑与 A 的房间 → remaining 0；C 不再能看 A 的图
    res = await request.delete(`${API}/api/pairing/${roomACId}`, { headers: bearer(c.token) });
    expect(res.status()).toBe(200);
    expect(((await res.json()) as { remaining_rooms: number }).remaining_rooms).toBe(0);
    res = await request.get(`${API}/api/media/${imageId}?variant=thumb`, { headers: bearer(c.token) });
    expect(res.status()).toBe(404);
    res = await request.get(`${API}/api/room`, { headers: bearer(a.token) });
    expect(((await res.json()) as { paired: boolean }).paired).toBe(false);

    // ---- 10. 登出后 token 立即失效；其他用户不受影响 ----
    res = await request.post(`${API}/api/auth/logout`, { headers: bearer(a.token) });
    expect(res.status()).toBe(204);
    res = await request.get(`${API}/api/me`, { headers: bearer(a.token) });
    expect(res.status()).toBe(401);
    res = await request.get(`${API}/api/me`, { headers: bearer(b.token) });
    expect(res.status()).toBe(200);
  });
});
