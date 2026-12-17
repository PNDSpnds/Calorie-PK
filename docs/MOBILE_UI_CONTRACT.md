# 热量PK 移动端 UI 共建契约（lead 维护 · 2026-12-16；多饭搭子改造后更新）

> 目的：约定移动端各页面/组件的文件边界、外壳/路由、公共组件 API 与 E2E 依赖的 testid/文案，避免返工与踩文件。
> **2026-12-16 更新（用户追加需求 m02854）**：房间改为「多饭搭子横向 PK 卡 + 点卡全屏对比详情」；PK 条改为抖音直播 PK 式分割点（按两端摄入占比偏移，相等才居中）。§4.2 已按新实现整体重写；`docs/API.md` §3.5/错误表与 `docs/DECISIONS.md` 已同步；E2E `03-pairing-room` 与 `06-visual-360` 已改写。原并行分工记录保留在 §1（现由 lead 统一维护）。
> **2026-12-16 更新（用户 9 条测试反馈 m04144/m04160/m04167/m04173，UI 改造轮）**：日期标题可点开月历选日（`CalendarSheet`）；主页改**最短列瀑布流** + 今日体重卡混入卡片流；底部 `TabBar` 改由**壳层统一渲染**（仅 `/home`、`/room`、`/me`；键盘弹出隐藏）；路由转场 + `Sheet`/房间详情退出动画；房间已配对卡改**纵向全宽堆叠**，详情内改**两列纵向食物行**（全量列出、无 `+N`）；App 内取消服务器地址设置（原生默认 `http://127.0.0.1:13579`，`VITE_DEFAULT_SERVER` 构建覆盖）；Android 浅色状态栏/导航栏。§2、§3、§4.1–§4.4 已同步；E2E `01-auth`/`02-home`/`03-pairing-room`/`05-settings-security`/`06-visual-360` 已改写（共 16 用例）。
> 任何与 `热量PK_APP_开发提示词.md`、`docs/API.md` 冲突的地方，以提示词/API 文档为准；用户追加需求优先于提示词旧文案（多饭搭子 / 抖音 PK 条 / 全屏详情 / 4 缩略图 + `+N`）。

## 0. 必读（按顺序，10 分钟）

1. `热量PK_APP_开发提示词.md`
   - §10.1 路由与外壳（行 821–840）、§10.2 登录/注册（842–849；服务器设置已按 m04144-5 取消，以本契约 §4.1 为准）、§10.3 完善资料（851–858）、§10.4 主页（860–901；瀑布流/体重卡/月历以本契约 §4.4 为准）、§10.5 房间（903–930；多饭搭子/抖音 PK 条/纵向卡/纵向食物行以本契约 §4.2 与用户需求 m02854、m04144/m04160 为准）、§10.6 体重（934–956）、§10.7 我的/资料/设置（958–979）、§10.8 全局状态与文案表（981–1028）
   - §11 视觉规范（1030–1202）：尤其 §11.4 主页、§11.5 房间、§11.6 页面细节
   - §12.6 pending 对账与照片留存（1266–1282）、§14.4 E2E（1500–1650 区间）
2. `docs/API.md`：接口、错误码、返回结构（唯一契约；PowerShell `Get-Content` 看中文可能乱码，用编辑器/read 工具看）。
3. `apps/mobile/src/theme.css`：**所有设计变量与基础类都在这**（按钮 `.btn*`、输入 `.field/.input`、卡片 `.card*`、胶囊 `.capsule*`、头像 `.avatar*`、`.source*`、`.topbar`、`.date-bar`、`.tabbar`、`.sheet-*`、`.toast*`、`.state*`、`.spinner`、`.skel`、工具类 `.row/.stack/.grow/.divider/.link`、排版 `.hand/.serif/.tabular/.muted/.subtle/.page-title/.page-subtitle/.section-title/.eyebrow`）。

## 1. 文件所有权（严格不越界）

| 负责人 | 文件（除注明外都在 `apps/mobile/src/`） |
|---|---|
| **lead** | `App.tsx`、`main.tsx`、`theme.css`、`app.css`、`components/*`、`lib/*`、`state/*`、`pages/HomePage.tsx`、`styles/home.css`、测试与 E2E |
| **teammate-mobile-auth** | `pages/LoginPage.tsx`、`pages/RegisterPage.tsx`、`pages/OnboardingPage.tsx`、`pages/auth.css` |
| **teammate-mobile-room → lead（多饭搭子改造）** | `pages/RoomPage.tsx`、`styles/room.css`、`components/PkBar.tsx`、`lib/pk.ts`、`lib/pk.test.ts`（2026-12-16 起由 lead 统一维护） |
| **teammate-mobile-me** | `pages/MePage.tsx`、`pages/WeightPage.tsx`、`pages/WeightHistoryPage.tsx`、`pages/ProfilePage.tsx`、`pages/SettingsPage.tsx`、`pages/PrivacyPage.tsx`、`pages/AboutPage.tsx`、`styles/me.css` |

- 页面文件必须 **default export** 一个无 props 组件（`export default function XxxPage()`）；`App.tsx` 已按此 import。
- 每个页面自己 `import '...css'`：auth 三页 `import './auth.css'`（`pages/auth.css`）、`styles/room.css`、`styles/me.css`、`styles/home.css`（实际路径以磁盘为准）。**CSS 引入顺序**：`main.tsx` 必须先 `import './theme.css'`、`./app.css'` 再 `import App`——页面 CSS 后加载才能正确覆盖 `.input` 等基础类（2026-12-16 真机修复：此前 `App` 先 import 导致 `.input` 的 `padding` 覆盖 `.auth-input` 的 40px 左内边距，登录页图标压住 placeholder）。
- **不要改** `theme.css`、`App.tsx`、`main.tsx`、`app.css`、`lib/*`、`state/*`、`components/*`、`package.json`、其他队友的文件。需要新增公共能力/全局样式/新依赖 → 消息 lead 加。
- 占位页是 lead 放的；直接整文件替换自己的页面即可（保留默认导出）。
- 不新增第三方依赖（图标用 `components/Icons.tsx`，需要新图标可告诉 lead；或页面内联小 svg，但样式走 theme 变量）。
- 不改后端/API 契约；发现契约缺口立即消息 lead（不要自己改 API.md）。

## 2. 外壳与路由（已实现，不要改）

- `HashRouter`；路由：`/login` `/register` `/onboarding` `/home` `/room` `/me` `/me/weight` `/me/weight-history` `/me/profile` `/me/settings` `/me/privacy` `/me/about`。
- 守卫（`App.tsx`）：无 token → `/login`；已登录未完成引导 → `/onboarding`；已完成引导访问 `/onboarding` 或 `/login|/register` → `/home`。
- 启动：`BootSplash` / `ConnectionError` 已由 App 处理；**页面内不用再写整页启动逻辑**。
- 登录失效 401：`SessionContext` 自动清会话、设 `loginNotice='登录已失效，请重新登录'` 并跳到 `/login`；**登录页负责展示 `loginNotice`**（见 §4）。
- Android 返回键 / Esc：`Sheet`/`ConfirmDialog`/房间全屏详情（`room-detail`）已通过 `overlay.ts` 接入（`closeTopOverlay()` 优先关最上层弹层）；Tab 根（`/home`、`/room`、`/me`）与 `/login`、`/register`、`/onboarding` 退出应用；子页面硬件返回由 App 按 `SUBPAGE_PARENT` 映射到 `/me`。
- 页面容器约定：
  - Tab 页：`<div className="page page--tabbar page--warm">`（主页）/ `page page--room page--tabbar`（房间）/ `page page--paper page--tabbar`（我的）；外层内容用 `<div className="page__content">`；**底部 `<TabBar />` 由 `App.tsx` 壳层统一渲染**（仅 `/home`、`/room`、`/me` 显示；键盘弹出时 `<html>` 加 `keyboard-open` 隐藏底栏）——**页面不要再渲染 `<TabBar />`**。
  - 子页：`<div className="page page--paper">` + 顶部 `<TopBar title="…" onBack={…} />` + `<div className="page__content">`；子页**不渲染** `<TabBar />`。
  - `TopBar` 内置返回按钮 `aria-label="返回"`、`data-testid="topbar-back"`；传 `backTo` 时直接 `navigate(backTo)`，否则 `navigate(-1)`。建议子页显式 `backTo="/me"`（与 Android 返回映射一致）。
  - 弹层一律用 `Sheet` / `ConfirmDialog`（自带遮罩、滚动锁、Esc/返回键、焦点）。点击遮罩默认关闭；确认类用 `ConfirmDialog`。
  - 所有按钮用 `<button type="button">`（非 submit 场景）或 form 内 `type="submit"`；主按钮 `.btn .btn--primary`，次按钮 `.btn .btn--ghost`/`.btn--soft`，文字按钮 `.btn .btn--text`，危险 `.btn--danger`/`.btn--danger-text`，小号 `.btn--sm`，通栏 `.btn--block`。
  - 表单：`.field > .field__label + .input + .field__hint/.field__error`；错误 `role="alert"`；输入 `aria-invalid` 与 `aria-describedby`。
- 页面挂载/回前台刷新：页面自己处理 `useEffect` 拉取 + `visibilitychange`（回前台）+ 可选手势/按钮刷新；**不要轮询 `setInterval`**。
- 切页与转场：滚动容器是 `.app-shell`（`overflow-y:auto`）；App 在 pathname 变化时把 `.app-shell` 滚回顶部；路由内容包在 keyed `.route-view`（`route-view--forward` 右入 / `--back` 左入 / `--tab` 淡入 / `--fade`），约 220ms；`prefers-reduced-motion` 下自动关闭。

## 3. 会话与数据（`state/SessionContext.tsx`、`lib/*`）

```ts
const s = useSession();
// s.ready / s.server / s.token / s.user / s.onboardingRequired / s.bootError / s.loginNotice
// s.api            → ApiClient（自动带 Bearer、401 统一处理）
// s.scope          → StoreScope | null（只 Home 待处理照片用；其他页不用）
// s.signIn(auth)   → 登录/注册成功：写 token、user、onboardingRequired、清 loginNotice
// s.updateUser(u)  → 资料/头像/身高保存后更新本地 user
// s.completeOnboarding(user) → 引导完成：更新 user 且 onboardingRequired=false
// s.server 恒为构建默认值（defaultServer()：VITE_DEFAULT_SERVER → 原生 http://127.0.0.1:13579 → web ''）；App 内不再提供更换服务器
// s.signOut()      → 尽力 POST /auth/logout，清 token/媒体缓存/pending（保留原图），回 /login
// s.setLoginNotice(msg | null)
// s.retryBootstrap()
```

- `api` 方法（`apps/mobile/src/lib/api.ts`）：`health()` `register(username,password)` `login(username,password)` `logout()` `me()` `patchMe({nickname?,avatar_key?,height_cm?})` `onboarding({height_cm,weight_kg,nickname?,avatar_key?})` `weightGoal()` `weights({limit?,before?})` `addWeight(weight_kg)` `foods(date?)` `addFoodPhoto(imageBlob, clientRequestId)` `addFoodText(text, clientRequestId)` `patchFood(id, body)` `deleteFood(id)` `room(date?)` `pairPreview(code)` `pairConfirm(code)` `refreshPairCode()` `unpair(roomId: string)`（`DELETE /pairing/${roomId}`，返回 `{room_id, today, remaining_rooms}`） `fetchMedia(imageId, variant)`。
- 错误：`ApiError`（`code/status/requestId/retryAfterSeconds`，见 `lib/errors.ts`）+ `errorText(err, flow)`；`isNetworkError(err)` 判断断网/超时。**401 已在 api 层统一处理**（页面 catch 后一般只处理其它错误；若页面在 401 时 catch 到，忽略即可，路由会自动回登录）。
- `errorText(err, 'pair'|'weight'|'photo'|'text'|'generic')` 输出 §8.8/§10 规范文案（如 `RATE_LIMITED`→'操作太频繁，请稍后再试'、`CODE_INVALID`→'连接码无效或已失效，请核对后再试'、`ALREADY_PAIRED`→'你们已经是饭搭子了，无需重复配对'、`NOT_PAIRED`→'当前没有配对'）。网络错误通用文案：'网络开小差了，请稍后重试'；登录/注册网络失败用 '连接不上服务器，请检查服务器地址或网络'。
- 日期/校验/计算：从 `@reliang-pk/shared` 导入（`formatDateCN`、`formatMonthDay`、`formatMonthDayWeekday`、`localTodayInZone`、`addDays`、`diffDays`、`isValidDateStr`、`targetWeightKg`、`computeWeightProgress`、`weightStatusOf`、`formatKg`、`validateNickname/HeightCm/WeightKg/FoodName/Calories/…`、`AVATAR_KEYS/AVATAR_LABELS/isAvatarKey`、`normalizePairCode/isValidPairCode/filterPairCodeInput/formatPairCodeSpaced`、`round1/round4/fmt1/clamp` 等）。
- 服务器地址固定：`SessionContext.readStoredServer()` 忽略旧 `localStorage['rp.server']` 恒返回 `defaultServer()`；`switchServer` 已删除；`ServerPanel.tsx` 已删除（`lib/health.ts` 保留但暂无调用方）；`lib/server.ts` 的 `DEV_NATIVE_PLACEHOLDER = 'http://127.0.0.1:13579'`（`VITE_DEFAULT_SERVER` 构建覆盖）。
- 「今天」：`localTodayInZone()`（本机时区，与服务端 today 应一致）；日期参数用 `YYYY-MM-DD`。
- 连接码：输入规范化用 `filterPairCodeInput`（自动大写、过滤非法、最多 6 位）；提交前 `isValidPairCode`；展示可用 `formatPairCodeSpaced`（`7 3 A K 2 L`）；复制/提交必须连续 6 位。
- 服务器地址展示：`serverDisplay(server)`；设置页输入校验用 `resolveServerInput`（`lib/server.ts`）或 `normalizeServerUrl`；测试连接用 `probeHealth(server)`（`lib/health.ts`，返回 `{ok:true,health}|{ok:false,error}`）——也可直接用 [`ServerPanel`](components/ServerPanel.tsx) 组件。

### 公共组件 API（都在 `components/`）

| 组件 | 用法 |
|---|---|
| `TopBar` | `<TopBar title="体重目标" backTo="/me" right={<button…>} align="left" />`；`onBack` 可覆盖默认返回 |
| `DateBar` | `<DateBar date={date} today={today} onChange={setDate} variant="room" showTodayMark={false} />`；testid：`date-prev` / `date-next` / `date-title` / `date-today` / `date-today-badge`；`variant='home'` 无衬线+圆底箭头，`'room'` 衬线+裸箭头；右箭头到 today 禁用；非今天显示「回到今天」`date-today` |
| `StateView` | `<StateView title="…" text="…" art={<img src={…}/>} actions={<button…/>} inline />`；用于加载/空/错态（加载态可传 `<span className="spinner" />` 或无 art 的简洁版；列表骨架用 `.skel`） |
| `Avatar` | `<Avatar avatarKey={user.avatar_key} nickname={…} size={56} ring="a" />`；`ring`: `'a'|'b'|'selected'|'none'`；非法/缺失 key 回退首字 |
| `TabBar` | 无 props；Tab 页末尾 `<TabBar />` |
| `Sheet` / `ConfirmDialog` | 见 §2；props 见 `components/Sheet.tsx`；`ConfirmDialog` 的按钮 testid 固定 `confirm-cancel` / `confirm-ok` |
| `Toast` | `const { toast } = useToast(); toast('已复制连接码')`；`ToastProvider` 已由 App 包裹 |
| `ServerPanel` / `ServerSettingsSheet` | 登录/注册页用 `<ServerSettingsSheet open onClose onSaved={(srv)=>toast('服务器地址已保存，请登录')} />`（testid：`server-sheet`、`sheet-server-input/test/save/cancel/status/error`）；设置页可内联 `<ServerPanel initialServer onSave onCancel />` 或复用弹层 |
| `Icons` | `IconBack IconChevronLeft IconChevronRight IconChevronDown IconClose IconPlus IconCheck IconMinus IconCamera IconEdit IconTrash IconCopy IconRefresh IconShare IconLock IconUser IconScale IconSettings IconInfo IconShield IconServer IconLogout IconCalendar TabHomeIcon TabRoomIcon`（`size` 可调） |
| `ErrorBoundary` | 已包裹全局；页面不用管 |

- 提示条样式：`<div className="notice notice--danger|notice--sage" role="alert">`（app.css 已定义）。
- 页面级样式只写自己的 `auth.css`/`room.css`/`me.css`/`Home.css`，用 `theme.css` 变量；不要覆盖全局类（如需微调用页面作用域类名）。

## 4. 各页验收点与 testid（E2E 依赖，必须一致）

> 文案一律按 §10.8 文案表逐字；错误文案用 `errorText`。所有可点热区 ≥44×44；`aria-label` 齐全；加载/空/错态齐全。

### 4.1 teammate-mobile-auth

**LoginPage `/login`**（§10.2）
- 结构：暖色背景（`page page--center page--warm`）；品牌区「热量PK」（衬线 26–30）+「两个人，一起吃出更好的自己」；表单：用户名、密码（可显示/隐藏，带眼睛按钮）、`登录` 主按钮（加载「登录中…」并禁用）、`还没有账号？去注册`。**不再有「服务器设置」入口**（m04144-5 / m04173；`ServerSettingsSheet`/`login-server-btn` 已移除）；不放手机号/验证码/忘记密码/微信等入口；可放一行「账号密码登录」小字。
- `loginNotice`（来自 `useSession()`）非空时在表单顶部用 `.notice notice--danger` 展示，`data-testid="login-notice"`；用户重新登录成功后由 `signIn` 清除。
- 登录成功：`const auth = await s.api.login(username, password); s.signIn(auth); navigate(auth.onboarding_required ? '/onboarding' : '/home', { replace: true });`
- 错误：`INVALID_CREDENTIALS`→「用户名或密码不正确」；`RATE_LIMITED`→「操作太频繁，请稍后再试」；`USERNAME_TAKEN` 不出现；网络错误→「连接不上服务器，请检查服务器地址或网络」。内联显示（顶部/字段下，`role="alert"`），不整页跳转；防双击。
- testid（必须）：`login-username`、`login-password`、`login-password-toggle`、`login-submit`、`login-to-register`、`login-error`、`login-notice`。
- 若已登录访问 `/login`，App 守卫会自动跳走（页面不用处理）。

**RegisterPage `/register`**（§10.2）
- 字段：用户名（4–20 位字母/数字/下划线，提示「登录用，注册后不可改」）、密码（8–72，提示「至少 8 位」）、确认密码；`注册并继续`（加载「注册中…」）；`已有账号？去登录`；**无服务器设置入口**（`reg-server-btn` 已移除）；错误内联（`USERNAME_TAKEN`→「这个用户名已被使用，换一个试试」；`RATE_LIMITED`→「操作太频繁，请稍后再试」；`VALIDATION_ERROR` 用服务端 message/字段校验文案；网络同登录）。
- 客户端校验用 shared 的 `validateUsername/validatePassword`，确认密码不一致就地提示；校验通过再提交；防重复。
- 成功：`s.signIn(auth)` 后 `navigate('/onboarding', { replace: true })`（不等下次登录）。
- testid：`reg-username`、`reg-password`、`reg-password2`、`reg-submit`、`reg-to-login`、`reg-error`、`reg-notice`（可选，同登录展示 notice）。

**OnboardingPage `/onboarding`**（§10.3）
- 标题「先认识一下你」，副文案「用来估算你的参考目标体重，只保存在你的账号里」；**不做多步问卷**。
- 必填：身高（cm，100–250，最多 1 位小数，`inputMode="decimal"`）、体重（kg，20–300，最多 1 位小数，`inputMode="decimal"`），带单位后缀；预填：`s.user` 的 `height_cm` / `weight_kg` 若有；无则空。
- 可选：昵称（label「怎么称呼你（选填）」，默认用户名占位，1–20 字）、预设头像选择（「选择头像（可选）」，固定 8 个圆形头像 `AVATAR_KEYS`，默认按用户 id 确定性选中一个——`AVATAR_KEYS[hash(user.id) % 8]` 或直接 `s.user.avatar_key`；可点选/可跳过）；**不询问**性别/年龄/生日/活动量/目标体重/减重速度。
- 说明卡：「目标体重会按 BMI 22 × 身高² 估算，仅作参考，不构成医疗建议；之后可在“我的”里修改身高。」
- 主按钮「开始记录」（加载「保存中…」禁用）；客户端用 `validateHeightCm/validateWeightKg/validateNickname`；失败内联报错并保留输入；成功：`const res = await s.api.onboarding({height_cm, weight_kg, nickname: nickname.trim() || undefined, avatar_key}); s.completeOnboarding(res.user); navigate('/home', { replace: true });`
- 右上或底部「退出登录」（文字按钮，`ConfirmDialog` 二次确认）→ `await s.signOut()`（路由自动回 /login）。
- 无「跳过」按钮；未完成资料直接访问 `/home` 由 App 守卫重定向回本页。
- testid：`ob-height`、`ob-weight`、`ob-nickname`、`ob-avatar-{key}`（8 个，key 为 `AVATAR_KEYS` 值）、`ob-submit`、`ob-logout`、`ob-error`。

### 4.2 RoomPage + PkBar（多饭搭子**纵向全宽** PK 卡 + 全屏对比详情（两列纵向食物行） + 抖音式 PK 分割点；§10.5 + §11.5 + 用户需求 m02854、m04144/m04160/m04173，2026-12-16 两次更新）

> **用户 2026-12-16 追加需求（m02854，原文要点）**：「首先饭搭子应该可以与多个人同时做链接房间页面应当有多个横向排列的pk对比图点击后可全屏显示与这个卡片的对比详情，其次pk页面展示当前热量对比的形式应当改为跟抖音直播pk那种形式中间的那个分割点与当前两端的摄入量偏左或偏右具体偏移量根据计算得出如果相同那分割点才在中间，这样可以直观显示谁摄入的更多」。
> 实现：`pages/RoomPage.tsx`、`styles/room.css`、`components/PkBar.tsx`、`lib/pk.ts`（`pkShare(me, other)`、`PK_BAR_KNOB_PX`、`PK_KNOB_HALF`）；服务端契约 `docs/API.md` §3.5（多饭搭子：同码复用、按房间解绑、`rooms[]`）。E2E：`e2e/03-pairing-room.spec.ts`（多卡/全屏详情/占比几何/极端 0 与相等）、`e2e/06-visual-360.spec.ts`（360 截图与不溢出）；几何断言 helper：`e2e/helpers.ts` `barGeometry/expectPkBar`（`data-share` ±0.0002、圆钮圆心与 `track.x + track.width*share` 误差 ≤1.6px、相等时圆心≈轨道中点、>0.5 时圆心 > 中点+2、<0.5 时 < 中点−2）。
> **2026-12-16 UI 改造（m04144-6/7、m04160-6/7、m04173）**：已配对卡片改**纵向全宽堆叠**（`room-buddy-list` 为纵向、无横滑；第二张起在首屏下方需纵向滚动）；详情食物改**两列并排 + 每列纵向行**，服务端返回多少条就列多少条（**无 `+N` 折叠**）；`TabBar` 改壳层渲染（页面不渲染）；详情关闭加 180ms 退出动画（`room-detail--closing`，动画结束再卸载/移出 overlay 栈）。E2E `03-pairing-room` 与 `06-visual-360` 已按纵向卡/纵向行重写。

- **容器与两态**：`<div className="page page--room page--tabbar">` + `<div className="page__content">`（`<TabBar />` 由壳层渲染，页面不渲染）；**未配对（配对面板）/ 已配对（纵向对比卡列表 + 添加饭搭子 + 页脚）互斥**，参考图两态拼一屏不能照做。数据：`s.api.room(date?)` → `RoomResponseDto`（未配对 `{paired:false, today, my_code, my_code_updated_at}`；已配对 `{paired:true, today, date, read_only, my_code, my_code_updated_at, me, rooms[]}`，`rooms[]` 按 `paired_at ASC, id ASC`、`id` 为房间 UUID 字符串）。进入 / 回前台（`useForeground`，400ms 节流）/ 切日期 / 点刷新 / 重试时 GET；**不轮询**；请求序号丢弃过期响应。`BEFORE_PAIRING`（400）→ 回最早可看日期并轻提示；`ALREADY_PAIRED`（409）→ 刷新；`PARTNER_ALREADY_PAIRED` 已删除；`FUTURE_DATE` 不可达（右箭头到 today 禁用）；网络失败保留旧内容 + toast「网络开小差了，请稍后重试」；首次失败 `room-error-state`「没能加载房间」+`room-retry`；首次加载 `.room-state` 骨架（不要全屏转圈）。`localStorage` `rp.room.wasPaired` 记「之前有无房间」（'0'/'1'，按 userId 隔离键）。
- **跨会话提示（toast）**：之前无房间→现在有 →「配对成功，今天的 PK 开始啦」；之前有→现在无 →「配对已解除」；本页主动解绑某位 →「已解除配对」（记 `localUnpairedIds`，后续刷新不重复弹「配对已解除」）；**已配对多房间 2→1 且是本页解绑 → 不额外 toast**；对方/其他端解绑导致卡片消失 →「配对已解除」；刷新码成功 →「连接码已刷新」。
- **未配对**：胶囊「未配对」`room-pill`（`capsule capsule--muted`）、主标题「找到你的饭搭子」`room-title`（衬线）、副文案「输入对方的 6 位连接码，开启每日热量 PK」`room-subtitle`；配对面板 `room-pairing-panel`（`.card`，标题「输入连接码」、副文案「请让好友提供 6 位连接码」）：
  - 6 码格 `room-code-cell-0..5`（`display:grid; repeat(6,minmax(0,1fr)); gap 4–6px`；每格 `min-height:44px`；一行不折行、单格 ≥44px、360 不溢出）+ 覆盖式 input `room-code-input`（可 `fill()`；`inputMode="text"`/`autoCapitalize="characters"`/`aria-label="6 位连接码"`；支持粘贴 `73-AK-2L`/`73 AK 2L`、自动大写、过滤非法、最多 6 位，`filterPairCodeInput`）；`room-next`「下一步」（未满 6 位禁用；提交中「正在查找…」；回车提交；360 小屏可滚动到达且**不被底部导航遮挡**）。提交前 `isValidPairCode`，规范化后提交。
  - 预览（同一面板内切换，`room-preview`）：对方头像+昵称+「确认和 TA 配对吗？」+`room-preview-confirm`「确认配对」（提交中「正在配对…」）+`room-preview-reenter`「重新输入」（回 6 格并保留输入）。预览不消费码、不自动提交。确认成功：未配对页 → 直接以 confirm 响应进入已配对视图 + toast「配对成功，今天的 PK 开始啦」。
  - `room-error`（`role="alert"`）：错码/过期→「连接码无效或已失效，请核对后再试」（`CODE_INVALID`）；自己码/本人旧码→「不能和自己绑定」（`CODE_SELF`）；与目标已是饭搭子→「你们已经是饭搭子了，无需重复配对」（`ALREADY_PAIRED`，并静默刷新）；网络→「网络开小差了，请稍后重试」；限频→「尝试次数过多，请稍后再试」。
  - 我的连接码紧凑一行：`room-mycode-label`「我的连接码」+ `room-mycode`（`formatPairCodeSpaced` 如 `7 3 A K 2 L`；E2E 去非字母数字后校验 6 位）+ `room-copy`（`navigator.clipboard.writeText(连续 6 位)`，失败回退 `execCommand('copy')`；toast「已复制连接码」/失败「复制失败，请长按连接码手动复制」）+ `room-share`（仅 `navigator.share` 存在时显示，文本 `我在“热量PK”的连接码是：73AK2L，来和我一起记录今天的食物吧。`）+ `room-code-refresh`「刷新」（`ConfirmDialog` `room-refresh-code-dialog`：标题「刷新连接码？」文案「刷新后旧连接码立即失效，确定刷新？」确认「刷新」/取消「取消」→ `refreshPairCode()` 成功更新码 + toast「连接码已刷新」，失败保留旧码并提示）；辅助小字「把连接码发给好友，让对方在上方输入」。**连接码可复用、不消费**：配对成功后码不失效，可继续给下一位好友输入（同一位再输入 → `ALREADY_PAIRED`）；只有刷新自己的码才让旧码失效；解绑/配对不改码。
- **已配对**：日期栏 `<DateBar date={date} today={today} onChange={setDate} variant="room" showTodayMark={false} min={minDate} />`；`minDate` = 所有活跃房间 `paired_date` 的最小值（E2E 不点越界；App 的 DateBar 支持 `min`）；切日期重新 `room(date)`；列表只展示 `paired_date <= date` 的饭搭子（**今天才配的饭搭子在历史日期不出现**）。
  - 胶囊：今日「已配对 · 今日PK」`room-pill`（`capsule capsule--sage`，带 ✓），历史「已配对 · 历史PK」；主标题**恒为**「一起吃出更好的自己」`room-title`（衬线）；副文案今日「比较每日热量，互相鼓励坚持下去」/历史「那天的热量对比」`room-subtitle`；**历史页正文不出现「今日」**（除日期栏「回到今天」按钮）。
  - **纵向对比卡列表** `room-buddy-list`（`.room-buddy-list`：`flex-direction: column` 纵向堆叠、无横向滚动；每张卡全宽、上下间距 14px、页面纵向滚动；第二张起在首屏下方）：每位饭搭子一张 `room-buddy-card`（`<button type="button">`，`data-room-id`，`aria-label="查看与{nickname}的对比详情"`）：顶行 = 我的头像 + 我的昵称胶囊 + 中间小 `VS` 徽 + 对方昵称胶囊 + 对方头像（A 用 `ring="a"`、B 用 `ring="b"`，头像 44–48）；金额行 = 左 `room-card-me-total` / 右 `room-card-other-total`（`{n} 大卡`，无衬线粗体 tabular 自适应字号，下方小字「今日热量」/历史「当天热量」）；`room-card-bar`（`PkBar size="sm"`，`data-share`/`data-me`/`data-other`）；底行小字「点击查看对比详情 ›」。**文档不得横向滚动**；360 下 4 位数字不重叠、不溢出卡片（用 `clamp` 字号 + 两侧 gap；真机/360 已验）。列表下方 `room-add-buddy`「+ 添加饭搭子」（次要按钮，打开添加 Sheet）。页脚：「好食物，让我们更靠近」+ `room-updated`「更新于 HH:mm」+ `room-data-refresh`（「刷新」/刷新中「刷新中…」，点击重新 GET）。
  - **点击对比卡 → 全屏对比详情** `room-detail`（`position: fixed; inset: 0`，portal 挂到 `document.body` 并接入 overlay 栈；**覆盖整屏含 TabBar**；`role="dialog" aria-modal="true" aria-label="和{nickname}的 PK 对比详情"`，`data-room-id`）：顶栏 `room-detail-close`（`aria-label="关闭对比详情"`）、居中标题 `room-detail-title`「和{nickname}的 PK」（衬线）、右侧日期 `room-detail-date`（`formatMonthDay`，如「12月16日」）。主体：
    - `room-pk-card`（`.card` 圆角 24–28，`data-room-id`）：左=我、右=对方；头像 52–56 + 昵称胶囊；金额 `room-me-total` / `room-other-total`（`{n} 大卡`，tabular 粗体；`has_records=false` 时金额下显示「未记录」小字，`0 大卡` 与「未记录」区分；下方「今日热量」/历史「当天热量」）；`room-detail-bar` = `PkBar size="md"`（`data-share`/`data-me`/`data-other`）；**不再有 `room-vs` 独立圆徽**（VS 即圆钮内文字）。
    - 食物区两列并排（中间细竖线，左右各 `room-foods__col`）：`room-me-foods` / `room-other-foods`（`data-testid` 在列容器上）；标题今日「我的今日食物」/「{nick}的今日食物」，历史「我的食物」/「{nick}的食物」；每列 `.room-foods__list` 为**纵向行** `.room-food.room-food--row`（左侧 36–40px 圆角缩略图/首字便签 + 右侧名称 + `{n}大卡`；图片 `getMediaUrl(s.api, image_id, 'thumb')`，失败用首字占位；文字记录为便签首字）；**服务端返回多少条就列多少条、不截断、无 `+N`**；**0 条侧** → 虚线圆角空位 + 「还没有记录」；`room-empty-cta`「去记录」**仅今日且仅自己的空侧**显示（点击 `navigate('/home')`）；**不在房间展示 `basis`/`display`/原文**；不进入主页详情。
    - 页脚同列表（「好食物，让我们更靠近」+`room-updated`+`room-data-refresh`）；底部文字操作 `room-unpair`「解除配对」→ `ConfirmDialog` `room-unpair-dialog`：标题「解除配对？」文案「解除后双方无法再看共同 PK 历史；各自的食物记录与体重记录会保留。」确认「解除配对」（`danger`）/取消「再想想」；确认 → `s.api.unpair(roomId)`（`DELETE /api/pairing/:roomId`）→ 关闭详情 + toast「已解除配对」；若还有其他饭搭子 → 列表移除该卡；无剩余 → 切回未配对视图（含新码）；`NOT_PAIRED`（对方已先解绑）→ 关详情 + 刷新 + toast「配对已解除」；其他失败保留详情并提示；取消无变化。解绑只影响这一位，不生成新码、不影响其他房间。
  - 历史视图：整页只读（无 FAB/无添加/无修正删除/无 CTA）；`room-unpair` 仍可解绑「这位饭搭子」；`BEFORE_PAIRING` 回 `minDate`。
- **添加饭搭子 Sheet**（`Sheet`，`testId="room-add-sheet"`，标题「添加饭搭子」，提示「把连接码发给好友，可同时添加多位饭搭子」；内容 `room-add-panel` 复用同一套 `PairingPanel`：`room-mycode`/`room-copy`/`room-share`/`room-code-refresh`（+`room-refresh-code-dialog`）/`room-code-input`/`room-code-cell-0..5`/`room-next`/`room-preview`/`room-preview-confirm`/`room-preview-reenter`/`room-error`；关闭：`room-add-cancel`「关闭」+ Sheet 自带 `sheet-close`；`dismissible=false` 提交/配对中）：填对方码 → 预览 → 确认 → 成功关闭 Sheet + toast「配对成功，今天的 PK 开始啦」+ 列表按 `paired_at` 加入新卡（历史日期下配对成功：新饭搭子 today 配对，不在历史列表，保持当前日期并刷新）；已配对的饭搭子再输入对方码 → `room-error`「你们已经是饭搭子了，无需重复配对」（Sheet 不关闭，可继续操作/关闭）；其他错误同未配对。**未配对页与 Sheet 互斥出现，testid 全局唯一**（`room-pairing-panel` 仅未配对页；`room-add-panel` 仅 Sheet 内）。
- **抖音式 PK 分割条 `PkBar`**（`components/PkBar.tsx`；`lib/pk.ts`：`pkShare(me, other)`、`PK_BAR_KNOB_PX = { sm: 16, md: 22 }`、`PK_KNOB_HALF`）：`share = me === other ? 0.5 : clamp(me / (me + other), 0, 1)`（`me`/`other` 非法/负数按 0；`0:0` 相等 → 0.5 居中）。DOM：`.pk-bar.pk-bar--sm|md`（高 = 2×圆钮）→ `.pk-bar__track`（通栏、h 10–12、圆角）内含 `.pk-bar__me`（宽 `share×100%`，渐变 `--sage-300→--sage-500`）、`.pk-bar__other`（宽 `(1−share)×100%`，暖橙 `#f3d4bb→#e8b78f`）、`.pk-bar__knob`（`position:absolute; left: calc((100% − 2×knobPx) × share)`；圆形 32/44px，暖白底+阴影，内文字 `VS` 衬线粗体 `--ink-1`）。**圆钮圆心=两段交界处**：谁摄入更多，其色段更长、圆钮朝另一方偏移（我多→圆钮偏右；对方多→偏左；相等→正中；`0:0` 居中；一方 0 → 圆钮被钳制在轨道端点，圆钮不溢出轨道）；无过渡动画（避免 E2E 读位置竞态）；`data-share` 四位小数/`data-me`/`data-other`；装饰条 `aria-hidden="true"`（数字与「今日热量」已有可读文本）；不判胜负、不用红绿；`--pk-left/--pk-right` 旧变量不再用于 PK 条（仅进度条等沿用）。
- testid 汇总（必须）：`room-pill`、`room-title`、`room-subtitle`、`room-pairing-panel`、`room-code-input`、`room-code-cell-0..5`、`room-next`、`room-preview`、`room-preview-confirm`、`room-preview-reenter`、`room-mycode-label`、`room-mycode`、`room-copy`、`room-share`、`room-code-refresh`、`room-refresh-code-dialog`、`room-error`、`room-buddy-list`、`room-buddy-card`（`data-room-id`）、`room-card-me-total`、`room-card-other-total`、`room-card-bar`、`room-add-buddy`、`room-add-sheet`、`room-add-panel`、`room-add-cancel`、`room-detail`、`room-detail-close`、`room-detail-title`、`room-detail-date`、`room-pk-card`、`room-me-total`、`room-other-total`、`room-detail-bar`、`room-me-foods`、`room-other-foods`、`room-empty-cta`、`room-updated`、`room-data-refresh`、`room-unpair`、`room-unpair-dialog`、`room-state`、`room-error-state`、`room-retry`。已废弃/不再渲染：`room-vs`、`room-history-note`、`room-food--more`/`+N`、`.room-foods__grid`（改为 `.room-foods__list > .room-food--row` 纵向行）。确认弹层按钮用 `ConfirmDialog` 自带 `confirm-cancel`/`confirm-ok`。
- 验收要点（E2E `03-pairing-room` 已覆盖）：同码复用（A 的码被 B、C 先后使用）；A 看到多张**纵向**卡（同一 x、y 递增、`data-room-id` 不重复；`room-buddy-list` 无横向溢出）；B/C 各自视角金额与分割点方向正确；点卡全屏详情（覆盖 TabBar、无 `room-vs`、按房间解绑）；详情内两列**纵向食物行**全量展示、4 行以上账号无 `+N`；添加饭搭子 Sheet 成功/重复配对文案/关闭；解绑后他人视角「配对已解除」语义；刷新码后旧码失效（`CODE_INVALID`）；极端占比（`0:350` 圆钮在轨道最左、`350:0` 最右、`0:0` 居中）；空态「0 已记录」与「未记录」区分、`去记录` CTA 跳主页。

### 4.3 teammate-mobile-me（§10.6 + §10.7）

**MePage `/me`**
- `page page--paper page--tabbar` + `page__content`（`<TabBar />` 由壳层渲染，页面不渲染）；顶部标题「我的」（`.page-title` 或 TopBar 无返回版；建议 `<TopBar title="我的" />` 不带返回）。个人信息头：圆形头像（`Avatar` size 64–72）+ 昵称 `me-nickname` + `@用户名` 小字 `me-username`；不显示手机号/邮箱/已配对状态。
- 入口（图标 + 标题 + 右箭头，触控 ≥44）：① 体重目标摘要卡 `me-weight-card`（当前体重 → 目标体重 + 迷你进度条 + 状态文案 `超重 X.X kg`/`还需增加 X.X kg`/`已达到目标`；数据来自 `s.api.weightGoal()`；点击进 `/me/weight`；加载骨架/失败重试）；② 体重记录行 `me-weight-history-row`（「查看每日体重」→ `/me/weight-history`）；③ 个人信息行 `me-profile-row`（→ `/me/profile`）；④ 设置行 `me-settings-row`（→ `/me/settings`；副文案「隐私说明与关于」）。**不放**手机号/验证码/找回密码/注销/会员/邀请/客服假入口；不放解绑/每日体重录入。本轮未改「我的」页结构（m04144-4：先在主页加体重入口）。
- 回前台/进入时刷新 `me()` 与 `weightGoal()`（`updateUser` 后也可刷新）；错误轻提示保留旧内容；失败态「没能加载体重目标」+ 重试（可局部）。
- testids：`me-nickname`、`me-username`、`me-avatar`、`me-weight-card`、`me-weight-summary`、`me-weight-history-row`、`me-profile-row`、`me-settings-row`。

**WeightPage `/me/weight`**
- `page page--paper` + `<TopBar title="体重目标" backTo="/me" right={<button data-testid="weight-edit-height">修改身高</button>} />`（或底部小字；点击跳 `/me/profile`）。
- 数据：`s.api.weightGoal()` → `WeightGoalResponse`（`current_weight_kg`、`current_date`、`initial_weight_kg`、`height_cm`、`target_weight_kg`、`progress`、`status`、`gap_kg`…以 API.md 为准；计算可用 shared：`targetWeightKg(height)`、`computeWeightProgress({initial,current,target})`、`weightStatusOf`、`formatKg`/`fmt1`）。进入/回前台/保存后重新拉取。
- 主卡：`当前体重` + 大号 `70.0 kg`（无衬线粗体 tabular；`70.0 kg` 保留 1 位小数，用 `fmt1`/`formatKg`；`weight-current-value`），`更新于 12月15日`（`weight-current-date`，取 `current_date` 用 `formatMonthDay`，不要写“今天”）；「目标体重（参考） 63.6 kg」`weight-target-value`；小字「初始体重 80.0 kg」`weight-initial`；一条横向进度条 `role="progressbar"` `aria-valuenow/min/max` `weight-progress`，填充 `progress`；状态文案 `weight-status`：over →「距离目标还超重 6.4 kg」；under →「距离目标还需要增加 5.0 kg」（**不得**出现负号/减号）；reached →「已达到目标体重」（进度 100%，无彩带/音效）；目标说明「按 BMI 22 估算的参考目标，仅供参考，不构成医疗建议」。不显示分级/体脂/BMI 图。
- 今日体重卡：未记录 →「今天还没有记录体重」+ `记录今日体重`（`weight-add-btn`）；已记录 →「今日体重 68.5 kg」+ `更新`（`weight-update-btn`）。`today` 用 `localTodayInZone()`；判断今日记录取 `weights({limit:…})` 或 `weightGoal` 的 `today_weight_kg`（以 API.md 字段为准；若 `weightGoal` 无今日字段则 `GET /weights` 取 `date===today` 的记录，用 `before`/`limit` 翻页直到覆盖今天或第一页即含今天——API.md 权重历史按日期倒序，第一页即含今天）。
- 弹层：`Sheet` 标题「记录今日体重」/「更新今日体重」；`inputMode="decimal"` 输入（20–300，最多 1 位小数，预填今日值；`weight-input`）；说明「每天记录一次即可，同一天再次保存会更新今天」；`保存`（`weight-save`，加载态/防重复）；失败内联提示（`weight-error`，保留输入）；成功关闭并刷新 + toast「已记录今日体重」/「已更新今日体重」。**不提供历史日期选择、不提供删除**。
- 历史记录：最近 7 条（`weights({limit:7})`，倒序，`formatMonthDay(date) + ' · ' + formatKg(kg)`，`weight-history-list`）；只读；`查看全部`（`weight-history-all`）→ `/me/weight-history`；无记录空态「还没有体重记录」。
- 加载：轻骨架；失败：「没能加载体重目标」+`重试`（`weight-retry`）；**不出现**热量/PK/食物/今日摄入/目标摄入。
- testids：`weight-current-value`、`weight-current-date`、`weight-target-value`、`weight-initial`、`weight-progress`、`weight-status`、`weight-add-btn`、`weight-update-btn`、`weight-edit-height`、`weight-history-list`、`weight-history-all`、`weight-empty`、`weight-retry`、`weight-input`、`weight-save`、`weight-cancel`、`weight-error`、`weight-today-card`。

**WeightHistoryPage `/me/weight-history`**
- `<TopBar title="体重记录" backTo="/me" />`；副说明「历史记录只读」；`GET /weights?limit=100`；按日期倒序列表（日期 `YYYY年M月D日` 或 `12月15日` + `68.5 kg`；用 `formatMonthDay` 或 `formatDateCN` 均可，E2E 用「· 68.5 kg」/文本包含即可）；每页 100 条，底部「加载更多」（`wh-load-more`，按 `before` 游标取更早：`weights({limit:100, before: lastDate})`）；全部加载完显示「没有更早的记录了」（`wh-end`）；可下拉刷新/点刷新（`wh-refresh` 可选）；无编辑/删除/图表；空态「还没有体重记录」（`wh-empty`）；失败「没能加载体重记录」+`重试`；加载态骨架。
- testids：`wh-list`、`wh-load-more`、`wh-end`、`wh-empty`、`wh-retry`、`wh-refresh`（可选）。

**ProfilePage `/me/profile`**
- `<TopBar title="个人信息" backTo="/me" />`；用户名只读（`profile-username`）+ 说明「用户名用于登录，注册后不可修改」；昵称输入（1–20 字，默认用户名；`profile-nickname`）；头像预设网格（固定 8 个 `AVATAR_KEYS`，`profile-avatar-{key}`，当前选中描边/对勾，可点选）；身高输入（100–250 cm，最多 1 位小数，`profile-height`，`inputMode="decimal"`）+ 说明「修改后目标体重会重新估算，初始体重不变」；`保存`（`profile-save`，加载「保存中…」/防重复）；客户端校验（`validateNickname/validateHeightCm`）+ 服务端错误内联（`profile-error`）；成功后 `const res = await s.api.patchMe({nickname, avatar_key, height_cm}); s.updateUser(res.user); toast('已保存'); navigate('/me', {replace:true})`；不采集性别/年龄等；不提供修改密码/绑定手机。
- testids：`profile-username`、`profile-nickname`、`profile-height`、`profile-avatar-{key}`、`profile-save`、`profile-error`。

**SettingsPage `/me/settings`**
- `<TopBar title="设置" backTo="/me" />`；行：隐私说明（`settings-privacy` → `navigate('/me/privacy')`，副文案「数据、照片与 AI 识别如何工作」）；关于（`settings-about` → `navigate('/me/about')`，副文案「热量PK · 版本 1.0.0」）；退出登录（`settings-logout`）→ `ConfirmDialog` `testId="confirm-logout"` 标题「退出登录？」文案「退出后本机登录状态会被清除，需要重新登录；本地原始照片仍保留在本机（按账号隔离）。」确认「退出登录」/取消「取消」；确认 → `await s.signOut()`（路由自动回 /login；logout 失败也清本地会话）；不清本地原图/服务器数据。**App 内已取消服务器地址设置/测试/切换**（m04144-5 + m04173；登录/注册/设置/断线页均无入口；`ServerPanel`/`ServerSettingsSheet`/`switchServer` 已删除；`connection-server` 断线页仍只读展示当前地址）。
- testids：`settings-privacy`、`settings-about`、`settings-logout`；退出确认 `confirm-logout`（`confirm-cancel`/`confirm-ok` 由 `ConfirmDialog` 自带）。已废弃：`settings-server-row`、`settings-server-value`、`server-input`/`server-test`/`server-save`、`login-server-btn`、`reg-server-btn`、`boot-server`。

**PrivacyPage `/me/privacy`**
- `<TopBar title="隐私说明" backTo="/me" />`；诚实说明：账号密码、身高体重、食物记录、照片如何存储（原图仅本机、服务器只存压缩图/缩略图）；照片会发送给部署者配置的 AI 服务商用于识别；不采集手机号/性别/年龄；不对伴侣展示体重/身高/目标/用户名；不用于广告；自建服务器数据由部署者负责备份/删除；V1 无账号自助注销（如需删除数据联系部署者）；不造假承诺/不需要外链。文案分节清晰可读（页面可滚动）。
- testid：`privacy-page`（根）。

**AboutPage `/me/about`**
- `<TopBar title="关于" backTo="/me" />`；产品名「热量PK」、版本 `1.0.0`（`import.meta.env.VITE_APP_VERSION ?? '1.0.0'`；`about-version`）、一句产品说明（「一起记录每日热量，互相鼓励坚持下去」）；不用参考图/水印/假公司信息。
- testid：`about-page`、`about-version`。

### 4.4 HomePage `/home`（§10.4 + §11.4 + §12.2/12.3/12.6，lead 实现；2026-12-16 UI 改造：最短列瀑布流 / 今日体重卡 / 月历 / 壳层底栏）

- 月历弹层（`components/CalendarSheet.tsx`，`Sheet testId="calendar-sheet"`，标题「选择日期」，`bodyClassName="sheet-body calendar"`）：`calendar-prev`/`calendar-next`（到边界禁用）、`calendar-title`（`YYYY年M月`）、`calendar-day-<YYYY-MM-DD>`（周一开头；今天 `aria-current="date"`；选中 `aria-pressed="true"`；未来日期与早于 2020-01-01 禁用）、`calendar-today`（回到今天，已选今天时禁用）；提示「点选日期查看当天记录；未来日期不可选。」；点选即关闭并切日期；主页与房间页的 `DateBar` 共用同一组件（房间还传 `min` 限制到最早配对日）。

- 根：`<div className="page page--paper page--tabbar home-page" data-testid="home-page">`；内容 `page__content home-content`；**`<TabBar />` 由壳层渲染（页面不渲染；键盘弹出时壳层隐藏底栏）**；FAB 为 `position: fixed`，右 `max(20px, calc(50vw - 240px + 20px))`、底 `calc(var(--nav-h) + var(--safe-bottom) + 16px)`。
- 顶部：`DateBar`（`variant="home"`，无衬线、圆底箭头，标题形如 `12月15日 星期二`；`date-title` 是**可点按钮**（`aria-haspopup="dialog"`，`aria-label="…点按选择日期"`），点开 `CalendarSheet` 月历直接选日（m04144-1）；`date-prev`/`date-next`；非今天显示「回到今天」`date-today`；今天显示 `date-today-badge`「今天」）；右侧 `home-refresh`（44px 圆形刷新按钮，加载中禁用并旋转）。**不显示**总热量/数量/目标/日期英文。
- 画布：两列纸卡，**最短列瀑布流**（`distributeColumns`：`estimateItemHeight` 估算——体重 112、照片卡 200、文字卡 100/长名 128、pending 照片 210/文字 100–114；照片卡偏好右列（仅当左列比右列矮 60px 以上才进左）；文字/体重卡偏好左列（仅当左列比右列高 60px 以上才进右）；于是照片卡独占/偏向一侧、文字与体重卡连续堆叠，连续多张照片自动左右交替）；列间距 14px（≤375px 12px），卡间距 22px；右列 `.home-col--right` **不再整体下沉**；卡片倾斜角由 `food.id`/`requestId` 的稳定 hash 决定（±3° 内，不为 0；同一张每次一致）；卡下轻涂鸦（leaf/heart/smile/cloud/squiggle，均 `aria-hidden`、不抢内容）。
- 今日体重卡（m04144-4）：`WeightCard` 为 `<button className="home-weight-card" data-testid="home-weight-card" data-recorded="true|false">`，**固定为卡片流第一项**（`date === today` 时显示；历史日期不显示）；内容：图标 + 「今日体重」/「今天还没称」+ 手写体数值 `home-weight-value`（`80.0 kg`；未记录显示 `— —`）+ 胶囊按钮 `home-weight-edit`（「更新」/「记录体重」）；点击打开体重弹层 `Sheet`（`testId="weight-sheet"`，标题「更新今日体重」/「记录今日体重」，`weight-input` 预填今日值、`weight-save`、`weight-cancel`、`weight-error`，校验同体重页 20–300 最多 1 位小数；`api.addWeight` 成功后刷新体重卡 + 关闭 + toast「已记录今日体重」/「已更新今日体重」；不改变「我的」页与体重页结构）。空态时体重卡仍显示在 `home-empty` 上方。
- 照片卡：4:3 图（本机原图优先 `getLocalPhotoUrl(scope, food.id)`，无则 `getMediaUrl(api, image_id, 'display')`，加载失败再试服务端一次，仍失败显示 `assets/decor/bowl.svg` 占位）；菜名手写体单行省略；第二行 `{calories}大卡` + `·` + 来源（`.source source--label|--ai|--manual` + `.source-dot`，**不得省略来源**）；无重量/分量/营养表。
- 文字便签卡：无图（`data-testid="food-card"` 无图片子节点）；原文 `raw_text`/`food_name` 手写体最多 2 行；第二行同上。
- 卡片 testid：`food-card`，属性 `data-food-id` / `data-food-name` / `data-calories` / `data-source`；`aria-label="{food_name}，{calories_kcal} 大卡，{source_label}"`。
- 空态：今天 `home-empty`，标题「今天还没有记录」，文案「拍一张，或写一句，让今天有迹可循」；历史 `home-empty`，标题「这一天没有记录」，文案「换个日期看看，或者回到今天记录一餐」，主按钮 `empty-back-today`「回到今天」；上方 `good-day.svg` 轻装饰（`.home-empty__doodle`）。
- 加载态：`home-loading`（两列 4 张 `.skel` 卡，无文字）；错误态：`home-error`（`role="alert"`）标题「没能加载这一天的记录」+ 文案 `errorText(err)` + `home-retry`「重试」；错误态不显示 FAB；有内容时静默刷新失败只弹 toast（保留旧内容）。
- FAB：`home-fab`（`aria-label="添加食物"`，渐变 `--fab-from→--fab-to`、色 `--fab-plus`、阴影 `--shadow-fab`）；**仅 `date === today && status !== 'error'` 显示**；有 pending 在上传/拍照中时禁用（`disabled`）。键盘弹出时 FAB 与底栏一起被壳层/键盘处理（底栏隐藏；弹层内输入可见）。
- 添加动作表（`Sheet`，`testId="add-sheet"`，标题「添加食物」）：说明文案「拍一张食物照片，或写一句描述，让 AI 帮你估算热量。」；按钮 `add-photo`「拍照添加」（`btn--primary`）、`add-text`「文字添加」（`btn--soft`）、`add-cancel`「取消」（`btn--ghost`）；拍照中 `add-photo` 文案「正在拍照…」且全部禁用、不可关闭。
- 拍照流程：`captureFoodPhoto()`（用户取消→关闭动作表、不提示）→ `prepareImages(raw)` → `newRequestId()` → `addPendingPhoto(scope,{requestId,targetDate:today,createdAt},original,work)` → 关表、乐观显示 pending 卡、`runPhotoUpload(requestId, work)`。失败文案（动作表内 `capture-error`，`role="alert"` + `capture-retry`「重试」）：权限拒绝「需要相机权限才能拍照，请在系统设置中开启后重试」；不可用「当前设备无法使用相机，请改用文字添加」；其他「拍照失败，请重试」；图片过大 `ImageTooLargeError.message`；`addPendingPhoto` 失败「没能保存这张照片，请重试」。
- 文字添加（`Sheet`，`testId="text-sheet"`，标题「文字添加」，`dismissible=false`）：`text-input`（textarea，placeholder「例如：一碗牛肉面」，`text-hint`「简单描述即可，不用填重量或分量」）；`text-submit`「估算热量」→ 提交中「正在估算…」禁用；空/超 100 字禁用（超限即时 `text-error`「描述不能超过 100 个字符」）；`text-cancel`「取消」；错误内联 `text-error`（`role="alert"`）：`FOOD_NOT_RECOGNIZED`→「没估算出来，换个说法再试试」，`TIMEOUT`→`errorText(...,'text')`，`IDEMPOTENCY_CONFLICT`→「仍在识别，稍后重试」，`IDEMPOTENCY_GONE`→固定提示；成功→清空并关闭；提交中取消/关闭→abort 并关闭（后台同 request_id 重发）；描述改动且未提交→同 ID 重试，描述改动后→新 ID（旧 pending 先按 §12.6 处理）。
- 待处理卡（仅在 `date === today` 展示）：`pending-card`，属性 `data-request-id` / `data-kind="photo|text"` / `data-status="pending|failed"` / `data-busy="true|false"`；照片卡识别中显示图 + 半透明遮罩 `pending-status`「识别中…」+ spinner；文字 pending 显示 `pending-status`「识别中…」；失败：`pending-error`（`role="alert"`）：`FOOD_NOT_RECOGNIZED` 照片→`ERROR_MESSAGES.FOOD_NOT_RECOGNIZED`、文字→「没估算出来，换个说法再试试」；`TIMEOUT`→「识别超时了，请重试」；`IDEMPOTENCY_CONFLICT`→「仍在识别，稍后重试」；其他→`ERROR_MESSAGES[code]`，兜底「这次没成功，点重试再试一次」；按钮 `pending-retry`「重试」、`pending-use-text`「改用文字」（仅照片）、`pending-cancel`「取消」；`createdAt` 超过 24h 或 `targetDate !== today` 时显示 `pending-old-note`「上次未完成的记录」。**pending 不计入卡片统计/房间。**
- 对账（§12.6）：进入主页（日期 = 今天、status ready）与回前台时 `reconcile()`：`listPending` → 对 `status='pending'` 且非在途的 op 用**同一 `request_id`** 重发；照片缺 work 文件→丢弃；`IDEMPOTENCY_CONFLICT`→等 1.5s 同 ID 重试一次，仍冲突保留 pending 并 `lastErrorCode`；成功后照片 `promotePendingPhoto(scope, requestId, food.id, {foodId, date, createdAt: ISO})`，清本地 pending，卡片并入列表；`IDEMPOTENCY_GONE`→清 pending + toast `ERROR_MESSAGES.IDEMPOTENCY_GONE`（「这条记录已被删除，不会重新创建」）+ 静默刷新。`pending-cancel`：若 `lastErrorCode` 属不确定集合（`NETWORK_ERROR/TIMEOUT/ABORTED/UNKNOWN/INTERNAL_ERROR/IDEMPOTENCY_CONFLICT`）→先同 ID 重发确认：成功→合并 + toast「这条记录已经保存好了」；`IDEMPOTENCY_GONE`→清 + 固定提示；`IDEMPOTENCY_CONFLICT`→保留 pending + toast「仍在识别，请稍后再试」；其他失败→仍本地丢弃；丢弃 toast：确定失败「已丢弃」/ 不确定「已取消等待；若识别已完成，刷新后会出现在记录中」。
- 详情弹层（`Sheet`，`testId="detail-sheet"`，无标题，`ariaLabel="记录详情"`）：有图→`.detail-photo`（4:3 图）；无图→`.detail-note` 手写原文；`detail-name`（菜名）、`detail-calories`（`{calories_kcal} 大卡`，tabular 大字）；`detail-source`（来源）；`detail-basis`（仅有 `basis` 时，标签「识别依据」）；`detail-raw`（仅有 `raw_text` 时，标签「原始描述」）；`detail-time`（`fmtTime(created_at)`，标签「记录时间」）；今天可操作：`detail-edit`「修正」（`btn--soft`）、`detail-delete`「删除记录」（`btn--danger-text`）；历史只读：`detail-close`「关闭」+ `detail-readonly-note`「历史记录只读」（无修正/删除）。
- 修正弹层（`Sheet`，`testId="edit-sheet"`，标题「修正记录」）：`edit-name`（初始 `food_name`）、`edit-calories`（初始 `calories_kcal`，`inputMode="numeric"`）；`edit-hint`「保存后来源显示为‘手动修正’，原始识别依据仍会保留」；`edit-error`（`role="alert"`）校验：名称 1–60 字、热量 0–10000 整数（空「请输入热量」、非整数「热量需为整数大卡」）；`edit-save`「保存」/保存中「保存中…」、`edit-cancel`「取消」；**没有**重量/分量/餐次字段；Enter 提交；成功后替换列表项与 total/count、关闭编辑弹层（详情保留并重算）、toast「已保存修改」。
- 删除确认（`ConfirmDialog`，`testId="delete-dialog"`）：标题「删除这条记录？」，文案「删除后今天的热量会重新计算，且无法恢复。」，确认「删除」（danger）、取消「取消」；确认中禁用/显示处理中；成功→清本机原图 + `dropMediaUrl(image_id)` + 列表/total/count 按响应更新 + 关闭确认与详情 + toast「已删除」；`NOT_FOUND`→本地移除 + toast「这条记录已被删除」；其他错误→toast 并保留确认框。
- 刷新与日期：下拉刷新（根节点 touch 手势；`status !== 'loading'`、无弹层、`window.scrollY <= 0` 才触发；`pullY = min(92, dy * 0.45)`，释放时 `>= 40` 触发；指示器 `home-pull` 文案「下拉刷新」/「松开刷新」）；`home-refresh` 手动刷新；不轮询。进入/切日期/回前台/下拉/下游成功后加载 `GET /foods?date=`；右箭头到 `today` 禁用；跨零点（`res.today > target` 且正在看原今天）→ toast「新的一天开始了」+ 自动切到新的一天并重载；识别结果落在今天而用户在看历史→toast「已记入今天」不跳转；结果跨零点→切到结果日期并 toast `已记入 {M月D日}`。
- 验收：两列不溢出（390/360/320）；≥44px 触控；照片卡来源可见；空态/错误/加载齐全；pending 失败可重试/改用文字/取消；详情历史只读；修正后来源变「手动修正」且 basis 保留；删除需确认；不出现总热量/目标/重量；不伪造 AI 结果；E2E 用 `scripts/fixtures/` 的示例照片（6 张，含营养表图 `food-label.jpg`；非食物场景由复制件按 Mock 文件名触发）与真实后端（mock AI）。

## 5. 视觉与交互红线

- 颜色/圆角/阴影/字体一律用 `theme.css` 变量；不引入新主色；不用大红大绿表示胜负；不用渐变按钮以外的高饱和色块。
- 字体：手写 `.hand` 只用于主页卡片菜名/第二行等；衬线 `.serif` 只用于房间标题/日期、登录品牌、页面/空态标题；正文/数字/按钮/表单一律无衬线；数字用 `.tabular`。
- 来源提示：`.source source--label|--ai|--manual` + `.source-dot`，不得省略来源；来源文字本身可读。
- 触控 ≥44×44（视觉可小）；`inputMode` 正确；按钮有可读文字/`aria-label`；错误 `role="alert"` 或 `aria-live`；不只靠颜色传达信息；进度条/PK 条有可读文本；对比度 AA。
- 加载：骨架/占位（`.skel`）；按钮提交中带 spinner + 文案并禁用；防双击。
- 空态：温和文案 + 可空插画（`assets/decor/*.svg` 可用：`bowl, cloud, good-day, heart, leaf, leaf-branch, lettering-keep-going, note, smile, squiggle`）；不用错误红/警告三角。
- 不轮询；不伪造成功/实时；不做未实现的入口；不出现提示词明确禁止的字段（重量/分量/营养表/性别/年龄/手机号等）。
- 响应式：基准 390×844，必须适配 360×640 与小屏（不横向溢出；弹层可滚）；安全区用 `var(--safe-top/bottom)`（`.page` 已含）；页面内不要写 `100vh`（用 `100dvh` 或让 `.page` 处理）。
- 动效 150–220ms，尊重 `prefers-reduced-motion`（app.css 已全局兜底）：路由转场 `.route-view--forward/back/tab/fade` 约 220ms；`Sheet` 退场 200ms（`sheet-backdrop--closing`/`sheet-panel--closing`，结束后卸载）；房间全屏详情关闭 180ms（`room-detail--closing`）；`toast` 进出 200ms。

## 6. 自测与交付

- 改完先跑：`pnpm.cmd -C apps/mobile typecheck`（PATH 里需有 `C:\oc-build\node-v22.24.0-win-x64`；PowerShell 直接调 `pnpm.cmd`，不要调 `pnpm.ps1`）。
- 构建：`pnpm.cmd -C apps/mobile build`（本机 Vite 构建过一遍；资源/fixture 缺了会报错，先确认自己页面不引用不存在文件）。
- 可临时起 `pnpm.cmd -C apps/mobile dev` 看页面（后端 teammate-backend 的 `:8787` 可能在收尾；`/api/health` 可先验证；E2E 由 lead 统一跑）。
- 完成后用 `send_message` 给 lead 发交付说明：改了哪些文件、testid 清单、已跑命令与结果、未解决项/需 lead 配合项。
- 不要 `git commit`（lead 统一提交）；不要改 `pnpm-lock.yaml` / `package.json`（需新依赖先问 lead）。

## 7. 已知环境/协作注意

- 中文文件是 UTF-8；PowerShell 控制台用 `Get-Content` 可能显示乱码，用 `read` 工具或编辑器查看，不要用乱码判断文件损坏。
- 后端契约以 `docs/API.md` 当前版本为准（2026-12-16 多饭搭子版 §3.5：`GET /api/room?date=`、`POST /api/pairing/preview|confirm`、`POST /api/pairing/code/refresh`、`DELETE /api/pairing/:roomId`；错误状态：`403 ONBOARDING_REQUIRED`、`400 BEFORE_PAIRING/CODE_INVALID/CODE_SELF/FUTURE_DATE/VALIDATION_ERROR`、`409 ALREADY_PAIRED（「你们已经是饭搭子了，无需重复配对」）/NOT_PAIRED`、`422 FOOD_NOT_RECOGNIZED`；无 `PARTNER_ALREADY_PAIRED`；连接码可复用不消费；`rooms[].id`/`room_id` 为 UUID 字符串）。
- 若发现 API.md 与后端实际返回不一致 → 立刻消息 lead，不要各自猜；E2E 以真实联调为准。
- assets：头像 `assets/avatars/*.svg`（8 个，已由 `Avatar` 组件按 key 映射）；decor 在 `assets/decor/`；示例照片在仓库根 `scripts/fixtures/`（6 张 JPG + `build-fixtures.py` + README，供 Home/Room 的 E2E 与演示使用，不打包进 App 默认数据）。
