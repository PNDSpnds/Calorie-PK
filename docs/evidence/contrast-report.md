# 对比度审计报告（自动生成，勿手改）

- 生成时间：2026-12-16T07:23:30.333Z
- 生成脚本：`scripts/contrast-check.mjs`（`node scripts/contrast-check.mjs` 可复跑）
- 数据来源：`apps/mobile/src/theme.css` 的 `:root` 颜色 token（与运行页面同源）
- 算法：WCAG 2.1 相对亮度对比度 `(L1 + 0.05) / (L2 + 0.05)`
- 口径：来源文案为 10px 小字、Tab 标签 11px、错误/提示 12~13.5px，一律按「普通文本 4.5:1」要求；房间页背景为纵向渐变（`--room-cream → --room-sage → --room-base`），落在渐变上的文字取三个色标中**最差**比值；非文本 UI（PK 条、体重进度、FAB 加号、胶囊对勾）按 3:1。

## 文本（WCAG AA 普通文本 ≥ 4.5:1）

| 用途 | 前景 | 背景 | 比值 | 门槛 | 结果 |
| --- | --- | --- | ---: | ---: | --- |
| 正文（ink-1）在纸面 paper 上 | `ink-1` #2f332d | `paper` #f6f5f1 | **11.79:1** | ≥ 4.5:1 | 通过 |
| 正文（ink-1）在卡片 surface 上（设置行/弹层） | `ink-1` #2f332d | `surface` #fcfbf8 | **12.43:1** | ≥ 4.5:1 | 通过 |
| 主页菜名（ink-1）在卡片 card-home 上 | `ink-1` #2f332d | `card-home` #fbf9f6 | **12.24:1** | ≥ 4.5:1 | 通过 |
| 次要正文（ink-2）在 paper 上 | `ink-2` #4a4d47 | `paper` #f6f5f1 | **7.88:1** | ≥ 4.5:1 | 通过 |
| 次要正文（ink-2）在 surface 上 | `ink-2` #4a4d47 | `surface` #fcfbf8 | **8.30:1** | ≥ 4.5:1 | 通过 |
| 提示/说明小字（ink-3）在 paper 上 | `ink-3` #666a63 | `paper` #f6f5f1 | **5.06:1** | ≥ 4.5:1 | 通过 |
| 提示/说明小字（ink-3）在 surface 上（表单 hint、详情行） | `ink-3` #666a63 | `surface` #fcfbf8 | **5.33:1** | ≥ 4.5:1 | 通过 |
| 提示/说明小字（ink-3）在 card-home 上（第二行来源） | `ink-3` #666a63 | `card-home` #fbf9f6 | **5.25:1** | ≥ 4.5:1 | 通过 |
| 「未记录」胶囊文字（ink-3）在 surface-warm 上 | `ink-3` #666a63 | `surface-warm` #eee9e3 | **4.57:1** | ≥ 4.5:1 | 通过 |
| 文字记录缩略图「文字」标签（ink-3）在 sage-50 上 | `ink-3` #666a63 | `sage-50` #f0f4eb | **4.95:1** | ≥ 4.5:1 | 通过 |
| 房间副标题 / 历史提示 / 页脚（ink-3）在房间渐变上（取最差色标） | `ink-3` #666a63 | `room sage（渐变最差）` #eef2ec | **4.87:1** | ≥ 4.5:1 | 通过 |
| 来源·手动标签（source-label）在 card-home 上 | `source-label` #55704f | `card-home` #fbf9f6 | **5.24:1** | ≥ 4.5:1 | 通过 |
| 来源·AI 估算（source-ai）在 card-home 上 | `source-ai` #6f6c65 | `card-home` #fbf9f6 | **4.98:1** | ≥ 4.5:1 | 通过 |
| 来源·手动修正（source-manual）在 card-home 上 | `source-manual` #8a6a4b | `card-home` #fbf9f6 | **4.71:1** | ≥ 4.5:1 | 通过 |
| 来源·手动标签（source-label）在 surface 上（详情/编辑弹层） | `source-label` #55704f | `surface` #fcfbf8 | **5.32:1** | ≥ 4.5:1 | 通过 |
| 来源·AI 估算（source-ai）在 surface 上 | `source-ai` #6f6c65 | `surface` #fcfbf8 | **5.06:1** | ≥ 4.5:1 | 通过 |
| 来源·手动修正（source-manual）在 surface 上 | `source-manual` #8a6a4b | `surface` #fcfbf8 | **4.78:1** | ≥ 4.5:1 | 通过 |
| 错误文字（danger）在 paper 上 | `danger` #a84e44 | `paper` #f6f5f1 | **5.02:1** | ≥ 4.5:1 | 通过 |
| 错误文字（danger）在 surface 上（field error） | `danger` #a84e44 | `surface` #fcfbf8 | **5.29:1** | ≥ 4.5:1 | 通过 |
| 错误文字（danger）在错误底 danger-bg 上 | `danger` #a84e44 | `danger-bg` #f9efec | **4.84:1** | ≥ 4.5:1 | 通过 |
| 未选中 Tab 标签（ink-3）在 tabbar 的 surface 上 | `ink-3` #666a63 | `surface` #fcfbf8 | **5.33:1** | ≥ 4.5:1 | 通过 |
| 选中 Tab 标签（tab-selected-text）在 surface 上 | `tab-selected-text` #5c7755 | `surface` #fcfbf8 | **4.80:1** | ≥ 4.5:1 | 通过 |
| 已配对胶囊（on-sage）在 sage-100 上 | `on-sage` #2f4d33 | `sage-100` #e7efdf | **7.99:1** | ≥ 4.5:1 | 通过 |
| 用户 A 胶囊（capsule-a-text）在 capsule-a 上 | `capsule-a-text` #2f4a2e | `capsule-a` #c3d8bb | **6.48:1** | ≥ 4.5:1 | 通过 |
| 用户 B / 对方胶囊（capsule-b-text）在 partner-100 上 | `capsule-b-text` #4a4845 | `partner-100` #f8e3e0 | **7.40:1** | ≥ 4.5:1 | 通过 |
| 中性胶囊（capsule-b-text）在 capsule-b 上 | `capsule-b-text` #4a4845 | `capsule-b` #d8d5d0 | **6.23:1** | ≥ 4.5:1 | 通过 |
| 月历选中日期文字（#fff）在 sage-600 上 | `#ffffff` #ffffff | `sage-600` #5f7a58 | **4.76:1** | ≥ 4.5:1 | 通过 |
| 月历「今天」文字（sage-600）在 surface 上 | `sage-600` #5f7a58 | `surface` #fcfbf8 | **4.60:1** | ≥ 4.5:1 | 通过 |
| 主页体重卡「更新」文字（sage-700）在 sage-50 上 | `sage-700` #2f5d38 | `sage-50` #f0f4eb | **6.87:1** | ≥ 4.5:1 | 通过 |
| 主页体重卡数值单位（ink-2）在 card-home 上 | `ink-2` #4a4d47 | `card-home` #fbf9f6 | **8.18:1** | ≥ 4.5:1 | 通过 |
| 主按钮文字（ink-1）在按钮渐变亮端 btn-primary-from 上 | `ink-1` #2f332d | `btn-primary-from` #c9e2c6 | **9.30:1** | ≥ 4.5:1 | 通过 |
| 主按钮文字（ink-1）在按钮渐变暗端 btn-primary-to 上 | `ink-1` #2f332d | `btn-primary-to` #a9cda4 | **7.32:1** | ≥ 4.5:1 | 通过 |
| VS 圆点文字（ink-1）在 vs-bg 上 | `ink-1` #2f332d | `vs-bg` #f9f2e6 | **11.56:1** | ≥ 4.5:1 | 通过 |
| PK 数值（ink-1）在 surface 上 | `ink-1` #2f332d | `surface` #fcfbf8 | **12.43:1** | ≥ 4.5:1 | 通过 |
| PK 小标「今日热量」（ink-3）在 surface 上 | `ink-3` #666a63 | `surface` #fcfbf8 | **5.33:1** | ≥ 4.5:1 | 通过 |

## 非文本 UI（图形/进度/图标 ≥ 3.0:1）

| 用途 | 前景 | 背景 | 比值 | 门槛 | 结果 |
| --- | --- | --- | ---: | ---: | --- |
| FAB 加号（fab-plus）在 FAB 渐变亮端 fab-from 上 | `fab-plus` #2f5d38 | `fab-from` #d7e9d5 | **6.02:1** | ≥ 3.0:1 | 通过 |
| FAB 加号（fab-plus）在 FAB 渐变暗端 fab-to 上 | `fab-plus` #2f5d38 | `fab-to` #bde1c9 | **5.39:1** | ≥ 3.0:1 | 通过 |
| PK 条·我方填充亮端（pk-me-from）对轨道 track | `pk-me-from` #748c6b | `track` #ece9e3 | **3.04:1** | ≥ 3.0:1 | 通过 |
| PK 条·我方填充暗端（pk-me-to）对轨道 track | `pk-me-to` #5f7a58 | `track` #ece9e3 | **3.93:1** | ≥ 3.0:1 | 通过 |
| PK 条·对方填充亮端（pk-other-from）对轨道 track | `pk-other-from` #b07a45 | `track` #ece9e3 | **3.03:1** | ≥ 3.0:1 | 通过 |
| PK 条·对方填充暗端（pk-other-to）对轨道 track | `pk-other-to` #9c7040 | `track` #ece9e3 | **3.61:1** | ≥ 3.0:1 | 通过 |
| 体重进度填充·起始（progress-from）对轨道 track | `progress-from` #748c6b | `track` #ece9e3 | **3.04:1** | ≥ 3.0:1 | 通过 |
| 体重进度填充·末端（progress-to）对轨道 track | `progress-to` #5f7a58 | `track` #ece9e3 | **3.93:1** | ≥ 3.0:1 | 通过 |
| 已配对胶囊对勾（on-sage）在 sage-400 圆底上 | `on-sage` #2f4d33 | `sage-400` #a9c8a2 | **5.14:1** | ≥ 3.0:1 | 通过 |
| 主页体重卡图标（sage-700）在 card-home 上 | `sage-700` #2f5d38 | `card-home` #fbf9f6 | **7.28:1** | ≥ 3.0:1 | 通过 |

## 参考项（不设阻断门槛）

| 用途 | 前景 | 背景 | 比值 | 门槛 | 结果 |
| --- | --- | --- | ---: | ---: | --- |
| 输入框/卡片描边（line）对 surface（边界可见度参考） | `line` #e4e3e1 | `surface` #fcfbf8 | **1.24:1** | ≥ 1.0:1 | 仅记录 |
| 占位/装饰文字（ink-4）在 surface 上（仅记录，不用于关键信息） | `ink-4` #8b8d87 | `surface` #fcfbf8 | **3.24:1** | ≥ 3.0:1 | 仅记录 |

## 结论

- 文本配对 35 项：最低 4.57:1（「未记录」胶囊文字（ink-3）在 surface-warm 上）；0 项未通过。
- 非文本 UI 配对 10 项：最低 3.03:1；0 项未通过。
- 总体：全部通过 ✅

> 说明：本报告验证的是主题 token 层的静态色彩配对；真实渲染中的透明度叠加、图片遮罩与设备屏幕差异不在脚本计算范围内，由 `e2e/06-visual-360.spec.ts` 的 360px 截图人工复核。
