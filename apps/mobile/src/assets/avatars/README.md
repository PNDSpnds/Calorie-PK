# 预设头像（`apps/mobile/src/assets/avatars/`）

8 个手绘 SVG 头像，与后端 `avatar_key` 枚举一一对应；**纯矢量形状/路径，不使用 emoji 字符**。

| avatar_key | 文件 | 形象 | 主色（底色 / 主体） | 气质 |
|---|---|---|---|---|
| `leaf` | `leaf.svg` | 小叶子（叶脉+微笑+腮红） | `#D5E5CE` 浅鼠尾草绿底 / `#8CA886` 叶 | 安静、清醒 |
| `sun` | `sun.svg` | 小太阳（放射短线+笑脸） | `#FBE7C1` 杏黄底 / `#F8C860` 太阳 | 元气、外向 |
| `cloud` | `cloud.svg` | 小云朵（蓬松+闭眼笑） | `#D9E8F0` 雾蓝底 / `#FFFDF8` 云 | 温柔、松弛 |
| `peach` | `peach.svg` | 小蜜桃（叶+微笑+高光） | `#FBE1D1` 蜜桃底 / `#F6AB8E` 桃 | 甜美、亲切 |
| `sprout` | `sprout.svg` | 小芽（两片嫩叶+圆脸） | `#F4EEDC` 奶油底 / `#93AE88` 芽 | 成长、坚持 |
| `moon` | `moon.svg` | 小月亮（月牙+星星+微笑） | `#C9D8E8` 雾蓝底 / `#F8DFA0` 月 | 夜猫、安静 |
| `star` | `star.svg` | 小星星（圆角五角+腮红+闪光） | `#F7DDE4` 莓粉底 / `#F8CE78` 星 | 闪亮、自信 |
| `berry` | `berry.svg` | 小莓果（草莓+籽+叶+笑脸） | `#FBEFD9` 奶油底 / `#E27E93` 莓 | 酸甜、俏皮 |

## 规格

- `viewBox="0 0 160 160"`，自带圆形底色与一圈柔和描边/高光；圆外透明，可在纸面 `#F6F5F1`、奶油 `#FAF3E9`、深色 `#3E423B` 上正常显示。
- **固定内联配色**（不依赖 `currentColor`）→ 可直接 `<img src="…svg">`、CSS `background-image`、或内联 `<svg>`。
- 40–96px 清晰可辨（眼睛/嘴/腮红在 24px 仍可辨轮廓与表情）；各头像一眼可区分（底色、轮廓、植物/天体元素均不同）。
- 每个文件约 1.3–1.8 KB；无外部依赖、无字体引用、无 `<text>` 元素。

## 用法

```tsx
// 列表 40px / 选择器 56px / 房间大头像 72–96px
<img src={new URL(`./assets/avatars/${key}.svg`, import.meta.url).href} alt="" width={56} height={56} />
```
或由打包器 `import leaf from './assets/avatars/leaf.svg'`（Vite 会处理为资源 URL）。头像本身是装饰性图像，`alt=""`；若需可访问名称，用 `alt="小叶子头像"` 之类。

## 校验

- 已用 Edge headless 以 `<img src="data:image/svg+xml;base64,…">` 方式渲染 96 / 64 / 40 / 32 / 24px 五档 + 深色底对照（`C:\oc-build\fontwork\avatar-preview\avatars.png`）：8 个形象在 40px 以上清晰可辨、深色底上圆底与描边正常、无 emoji/字体依赖。
- 手写 SVG，直接改文件即可微调；修改后重跑一次渲染检查（用 `scripts/fonts/preview-decor.mjs` 的同类方式或任意浏览器打开）。
