# scripts/fixtures — 演示 / 测试食物图（Pillow 原创扁平插画）

6 张 1200×900（4:3）JPG，供**演示 seed、E2E 照片上传、截图**使用。全部由 `build-fixtures.py` 用 Pillow 程序化绘制，
**原创扁平插画风**（暖米白底 + 鼠尾草绿/蜜桃/杏黄，与 App 视觉一致），无第三方图片、无参考图复制、无文字水印、无真实用户数据。
每张 ≤150 KB（实测 74–142 KB），Mock 的 AI **不看图内容**（按文件名 / `X-Mock-Scenario` 返回固定 fixture，见下）。

## 1. 清单

| 文件 | 画面 | 大小 | 尺寸 | 建议用途 | Mock 实际返回（`AI_MOCK=1`） |
|---|---|---|---|---|---|
| `food-salad.jpg` | 鸡胸肉沙拉碗：煎鸡胸肉块 + 生菜/芝麻菜 + 小番茄 + 黄瓜片 + 玉米粒 + 水煮蛋 | 98,895 B（96.6 KB） | 1200×900 | 普通餐食上传（AI 估算路径）；演示数据「鸡胸肉沙拉 180」的配图 | 默认 `estimate` → **一碗牛肉面 520 / ai_estimate**（**与画面不一致**） |
| `food-yogurt.jpg` | 酸奶水果燕麦碗：浓稠酸奶 + 燕麦脆 + 草莓/蓝莓/香蕉片 + 奇亚籽 + 莓果酱旋纹 | 117,589 B（114.8 KB） | 1200×900 | 早餐场景上传/演示 | 默认 `estimate` → 一碗牛肉面 520 / ai_estimate（与画面不一致） |
| `food-fruit.jpg` | 水果盘：橙子/猕猴桃/葡萄/草莓/蓝莓/香蕉片，墨绿圆盘 + 浅绿餐垫 | 103,091 B（100.7 KB） | 1200×900 | 加餐场景上传/演示 | 默认 `estimate` → 一碗牛肉面 520 / ai_estimate（与画面不一致） |
| `food-sandwich.jpg` | 三明治简餐：全麦三明治（火腿/芝士/生菜/番茄）+ 煎蛋 + 牛奶 + 小番茄 | 74,498 B（72.8 KB） | 1200×900 | 午餐场景上传/演示 | 默认 `estimate` → 一碗牛肉面 520 / ai_estimate（与画面不一致） |
| `food-noodles.jpg` | 牛肉面：汤面 + 牛肉块 + 溏心蛋 + 青菜 + 葱花 + 木筷 + 深陶碗 | 142,158 B（138.8 KB） | 1200×900 | **普通餐食上传首选**（画面与默认 mock 返回「一碗牛肉面 520」一致）；演示数据「牛肉面 480」配图 | 默认 `estimate` → **一碗牛肉面 520 / ai_estimate**（与画面一致） |
| `food-label.jpg` | 带「营养成分表」的包装食品：米色包装袋（虚构品牌「轻食小铺」、商品名「卤牛肉」、净含量 200 克、条码）+ 营养成分表（能量/蛋白质/脂肪/碳水/钠 + NRV%） | 96,972 B（94.7 KB） | 1200×900 | **营养表上传专用**：文件名含 `label` 即命中 `nutrition_label` 路径（E2E-03 等） | 文件名含 `label` → **薯片 520 / nutrition_label**（画面是卤牛肉包装、返回是薯片，**品名不一致**，但「带营养表的包装食品」类型一致） |

- 所有图均无边框/水印；`food-label.jpg` 上的文字是画面场景的一部分（虚构包装与示意数值，**不是真实商品标签**，营养数据仅用于演示，不构成任何营养建议）。
- 每张图四角有稀疏装饰点、边缘有手绘小涂鸦（叶/小爱心/小点），中间是主体，裁切/缩略图后仍可辨认；作为 4:3 缩略图或卡片封面均可用。

## 2. Mock 契约（权威 = 提示词 §14.1 / §8.8 + `apps/server/src/ai/mock.ts`）

> **结论先行：Mock 返回的是固定 fixture，不读图片像素；E2E 断言必须按下面的 Mock 契约，不要断言「菜名/热量与图片画面一致」。**
> 这是团队裁决（lead 2026-12-16）：`server` 的 Mock 实现不改，以提示词 §14.1 为准；`food-label.jpg` 保持营养表包装画面即可。

### 2.1 照片（`POST /api/foods/photo`）

| 场景 | 触发方式（优先级从高到低） | 返回 |
|---|---|---|
| 默认估算 | 无场景头 / 无特殊文件名；或 `X-Mock-Scenario: estimate` | `food_name: "一碗牛肉面"`, `calories_kcal: 520`, `result_type: "ai_estimate"`, basis 说明按碗/份量估算（`AI_MOCK=1`） |
| 营养表 | `X-Mock-Scenario: label`，或**文件名（小写）包含 `label`**（`food-label.jpg` 即命中；文件名规则中 `label` 优先） | `food_name: "薯片"`, `calories_kcal: 520`, `result_type: "nutrition_label"`, basis 说明按包装营养表折算 |
| 非食物 | `X-Mock-Scenario: not_food`（别名 `not-food`/`notfood`），或文件名含 `nofood` | `FOOD_NOT_RECOGNIZED`（错误响应；见 §2.3） |
| 超时 | `X-Mock-Scenario: timeout`，或文件名含 `timeout` | `504 AI_TIMEOUT`（不真的等待，直接走超时错误路径） |
| 非法 JSON | `X-Mock-Scenario: invalid_json`（`invalid-json`/`invalidjson`），或文件名含 `invalid-json` | `AI_INVALID_RESPONSE` 类错误 |
| 缺字段 | `X-Mock-Scenario: missing_field`（`missing-field`/`missingfield`），或文件名含 `no-field` | 缺 `calories_kcal` → 解析/白名单层拒绝（`AI_INVALID_RESPONSE`） |
| AI 不可用 | `X-Mock-Scenario: unavailable`，或文件名含 `unavailable` | `AI_UNAVAILABLE`（503） |

- 场景头 `X-Mock-Scenario` 仅 `AI_MOCK=1` 时生效（生产不暴露切换接口）；照片场景优先级：**头 > 文件名 > 默认 estimate**。
- 错误码与错误响应的准确形态（HTTP 状态 / `error` 字段）以 `docs/API.md` 与 `apps/server/src/ai/mock.ts` / 路由层为准。

### 2.2 文字（`POST /api/foods/text`）

文字永不返回 `nutrition_label`；`estimate`/`label` 场景头对文字无效，错误类场景头生效。内容规则（按顺序命中）：

| 输入包含 | 返回 |
|---|---|
| `牛肉面` | `food_name` = 用户文本清洗后内容，`calories_kcal: 520`，`ai_estimate` |
| `鸡蛋` 且 `牛奶` | `food_name: "鸡蛋配牛奶"`, `280` |
| `薯片` | `food_name` = 文本清洗后内容，`368` |
| `沙拉` | `food_name` = 文本清洗后内容，**`180`**（文案「蔬菜沙拉 180」即此路径：文本「蔬菜沙拉」→ 180） |
| `饺子` | `300` |
| 水/零卡（白开水、矿泉水、无糖、零卡…） | `0`（仍落一条记录） |
| 其余 | `350`（按常见一人份估算） |
| 非食物/模糊（`hello`、`不是食物`、`不知道`、`随便`、单字等） | `FOOD_NOT_RECOGNIZED` |

### 2.3 错误场景（E2E 可用）

`not_food` → `FOOD_NOT_RECOGNIZED`；`timeout` → `AI_TIMEOUT`；`unavailable` → `AI_UNAVAILABLE`；`invalid_json` / `missing_field` → 上游返回无法解析/缺字段，被统一解析层拒绝（`AI_INVALID_RESPONSE`）。具体 UI 文案见提示词 §8.8/§10.8 与 App 的错误映射（`apps/mobile/src/lib/errors.ts`）。

## 3. 画面 vs Mock 返回的差异（如实说明）

1. **`food-salad.jpg` / `food-yogurt.jpg` / `food-fruit.jpg` / `food-sandwich.jpg`**：画面分别是鸡胸肉沙拉 / 酸奶燕麦碗 / 水果盘 / 三明治；但上传后（无 `label`、无场景头）Mock 按提示词 §14.1 固定返回「**一碗牛肉面 520 / AI 估算**」。→ 这 4 张只作「**无标签餐食**」的通用上传素材；若测试/截图要求画面与返回一致，请用 **`food-noodles.jpg`**（画面就是牛肉面）。
2. **`food-label.jpg`**：画面是「卤牛肉」包装（带营养成分表）；上传后文件名含 `label` → Mock 返回「**薯片 520 / 营养表**」。品名/品牌不同，但「带营养成分表的包装食品」这一类型、`result_type: nutrition_label`、来源标签与文案均正确；E2E 断言 `result_type === 'nutrition_label'`、`calories_kcal === 520`、`food_name === '薯片'`（按 Mock 契约），**不要**断言 `food_name === '卤牛肉'`。
3. 演示 seed / README 截图中的「鸡胸肉沙拉 180」「卤牛肉 268」是**演示数据**（手工 seed 或按产品示例写死的展示），不是 `AI_MOCK=1` 返回；`food-salad.jpg` / `food-label.jpg` 可作为这些演示记录的配图。若某条演示记录是通过 Mock 上传生成的，则以 Mock 返回为准（牛肉面 520 / 薯片 520）。
4. 需要「非食物图」时：提示词 §14.1 提到非食物 fixture，但 Mock 不看图内容 → 用 `X-Mock-Scenario: not_food` 或把任意图复制为文件名含 `nofood` 的文件上传即可；无需真实非食物图片（不要提交额外副本，测试时临时改名即可）。

## 4. E2E 断言建议（配合 Mock）

```text
上传 food-label.jpg（文件名含 label） → 断言 result_type=nutrition_label、calories=520、food_name=薯片、来源标签「营养表」、总热量 +520
上传 food-noodles.jpg（或 salad/yogurt/fruit/sandwich） → 断言 result_type=ai_estimate、calories=520、food_name=一碗牛肉面、来源标签「AI 估算」
文字「一碗牛肉面」→ 520 / ai_estimate；「蔬菜沙拉」→ 180 / ai_estimate；「薯片」→ 368 / ai_estimate；「白开水」→ 0（仍落记录）
异常：X-Mock-Scenario: timeout → AI_TIMEOUT；not_food → FOOD_NOT_RECOGNIZED；unavailable → AI_UNAVAILABLE
```

**不要**断言「上传 food-salad.jpg 得到鸡胸肉沙拉 180」或「上传 food-label.jpg 得到卤牛肉 268」——那与当前 `AI_MOCK=1` 实现及提示词 §14.1 冲突；若产品要改这一契约，需要先改 `apps/server/src/ai/mock.ts` 的 `PHOTO_DEFAULT` / `PHOTO_LABEL`（并同步提示词/API 文档），再更新本 README。

## 5. 重新生成

脚本：`scripts/fixtures/build-fixtures.py`（991 行，纯 Pillow；不依赖网络/字体/外部素材；确定性随机种子 11/23/37/51/63/71，可复现）。输出固定为脚本所在目录（`scripts/fixtures/*.jpg`）。

```powershell
# 需要 Pillow（本机：C:\Users\demo\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe，Pillow 12.3.0）
$py = 'C:\Users\demo\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe'
& $py scripts/fixtures/build-fixtures.py                      # 重新生成 6 张 JPG（覆盖）
& $py scripts/fixtures/build-fixtures.py --preview C:\oc-build\fontwork\fixtures-preview   # 另出 3×2 对照图 contact sheet（480×360/张）
```

- 画布：`W,H,S = 1200,900,2`（逻辑 600×450，2× 超采样后 `LANCZOS` 缩到 1200×900）；JPG 质量从 92 逐级降到 68，直到 ≤150 KB（实测全部 q=92 即满足）；`MAX_KB = 150`。
- 视觉结构：每图 = 暖色底 + 极淡纸纹/纱线 + 鼠尾草绿圆形餐垫/阴影 + 盘子/碗 + 食材色块 + 高光/阴影 + 边缘小涂鸦；`food-label.jpg` = 包装袋（圆角 + 封口 + 阴影）+ 标签框（营养成分表行 + NRV%）+ 条码 + 右下小番茄/叶子。
- 想改图：改 `build-fixtures.py` 对应 `food_*()` 函数后重跑；改尺寸改 `W,H`；想更小可调 `MAX_KB` 或 `save_jpg` 质量阶梯。

## 6. 相关

- 素材（图标/头像/装饰）说明：`apps/mobile/src/assets/{icon,avatars,decor}/README.md`
- Mock 实现：`apps/server/src/ai/mock.ts`；契约：`热量PK_APP_开发提示词.md` §14.1、`docs/API.md`
- 预览图（仓库外）：`C:\oc-build\fontwork\fixtures-preview\fixtures-contact.png`
