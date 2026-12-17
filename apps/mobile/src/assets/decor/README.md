# 手绘装饰 SVG（`apps/mobile/src/assets/decor/`）

透明底、**固定内联配色**（不依赖 `currentColor`，`<img>` / CSS 背景 / 内联 `<svg>` 都能直接用）；圆头圆角手绘描边（1.9–2.4），鼠尾草绿 + 蜜桃 + 奶油三色系，与 App 手帐风一致。

| 文件 | viewBox | 建议展示尺寸 | 内容 / 用途 |
|---|---|---|---|
| `good-day.svg` | `0 0 248 74` | 宽 200–300px（高 60–90px） | 英文手写 **“Good Day! :)”**（#8FA98A 单线笔触 + 浅绿下划弧 + 蜜桃小爱心），参考图主页空白处的手绘英文；放主页副标题旁 / 空态 / 便签角 |
| `lettering-keep-going.svg` | `0 0 240 68` | 宽 200–260px | 英文手写 “Keep Going!” 备用（鼓励/空态/连续打卡/结算） |
| `leaf.svg` | `0 0 40 40` | 20–40px | 单叶：列表点缀 / 标签 / 项目符号 |
| `leaf-branch.svg` | `0 0 96 56` | 72–120px | 小枝（交错叶片 + 两颗蜜桃小果）：页头 / 卡片角 / 空态插画 |
| `heart.svg` | `0 0 32 32` | 16–32px | 蜜桃爱心：喜欢 / 连续打卡 / 亲密提示 |
| `cloud.svg` | `0 0 64 44` | 44–72px | 云朵（闭眼微笑）：空态 / 加载 / 天气式装饰 |
| `smile.svg` | `0 0 32 32` | 20–40px | 笑脸（奶油底 + 腮红）：鼓励 / 完成 / 提示 |
| `bowl.svg` | `0 0 56 52` | 32–64px | 小碗（热气 + 爱心）：记录饮食 / 餐次 / 空态 |
| `note.svg` | `0 0 48 48` | 28–56px | 便签（折角 + 胶带 + 横线 + 爱心）：今日便签 / 备注入口 |
| `squiggle.svg` | `0 0 120 16` | 宽 80–160px | 波浪线：标题下 / 分隔 / 卡片点缀 |

配色：鼠尾草绿 `#8FA98A` / `#A9C8A2` / `#B5D2AF` / `#C9D8C2` / `#DCE9D6`；蜜桃 `#F4A98E` / `#F8C9B6` / `#E89A80` / `#F8D9C8`；奶油 `#FFF8EC` / `#EEF4EA`。每个 SVG 带 `role="img"` 与 `aria-label`；纯装饰使用时请加 `alt=""`（`<img>`）或 `aria-hidden="true"`。

## 用法

```tsx
import goodDay from './assets/decor/good-day.svg'; // Vite 资源 URL
<img src={goodDay} alt="" width={248} height={74} />
```
- 装饰是页面点缀，不承载信息；`good-day` / `keep-going` 尺寸随版式等比缩放即可（建议宽度 200–300px，最小不低于 160px 以免笔触过糊）。
- 颜色已固定：**不要**用 CSS `color` 去染；如需换色请改 SVG 内 hex（三个色组全局一致）。
- 深色底上浅色填充（奶油/浅绿）会呈现为浅色块，建议只放在纸面 `#F6F5F1` / 奶油 `#FAF3E9` / 浅鼠尾草底上；圆底头像同款深色底检查仅作透明性验证。

## 预览 / 回归

```powershell
$env:Path = 'C:\oc-build\node-v22.24.0-win-x64;' + $env:Path
node scripts/fonts/preview-decor.mjs            # 默认输出到 C:/oc-build/fontwork/decor-preview/
```
- 用 Edge headless 渲染：纸面底 / 奶油底 / 深色底三组对照，每个装饰同时验证「内联 `<svg>`」与「`<img src="data:image/svg+xml;base64,…">`」两种用法；另含手写英文实际摆放尺寸（200/248/300px、220px）与小尺寸可辨性（16/20/24/32/40px）。
- 最近一次目检：`C:\oc-build\fontwork\decor-preview\decor-preview.png`（+ `crop-lettering.png`）；8 个小图 16px 仍可辨轮廓，`good-day` 200px 起清晰可读。
