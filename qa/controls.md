# 控件可达性审计

由 `node tools/preview-gallery.mjs` 生成 · 2026-12-13 01:28:23 (+08) · 视口 390×844 · 语言 zh-CN

## 判定方法

每个元素在页面内一次性采样，`可见` 需要**同时**满足：

1. `getComputedStyle` 的 `display !== none`、`visibility !== hidden/collapse`、`opacity > 0.05`；
2. `getBoundingClientRect()` 宽高 ≥ 1px 且 `getClientRects().length > 0`（排除零尺寸）；
3. 矩形与视口相交（排除整块在屏外）；
4. 不被任意祖先 `overflow: hidden/auto/scroll/clip` 裁掉；
5. `document.elementFromPoint(中心点)` 命中自身、自身后代或自身祖先（排除被遮罩/浮层盖住）。

两个维度分开统计，避免把「在下一屏」误判成「被隐藏」：

- **blocking**（真隐藏）：`display:none` / `visibility:hidden` / `opacity:0` / 零尺寸 / `pointer-events:none`；
- **soft**（只是不在这一屏）：视口外、被滚动容器裁切、被固定层（底栏 / 遮罩）压住 —— 滚一下或关掉浮层就能到。

`RISK` = 存在 **blocking** 且找不到替代入口（无 `⋯` 按钮、不在 `.ios-sheet` 动作表内、不在 `左滑动作块` 里、不是固定底栏）。

## 汇总

| 指标 | 数量 |
| --- | --- |
| 采样元素（含 data-* 的可点元素 + 无 data 的 button/a） | 67 |
| 其中带 data-* 的 | 41 |
| 完全可见（当前屏） | 30 |
| 仅需滚动 / 关浮层即达（soft） | 18 |
| 被 CSS 隐藏但有替代入口 | 19 |
| **RISK（被隐藏且无替代入口）** | **0** |
| 运行时异常 | 0 |
| console.error | 0 |

## RISK：被隐藏且没有替代入口

无。所有不可见控件都能通过 `⋯` 按钮 / 长按动作表 / 左滑动作块 / 固定底栏到达。

## 账号行操作收敛情况（⋯ 按钮）

| 账号 | 行内原操作数 | 有 ⋯ 按钮 | `.row-ops` 尺寸 |
| --- | --- | --- | --- |
| 小弟 | 5 | 是 | 30×30 |
| 抖音视频号 | 5 | 是 | 30×30 |
| 微信视频号 | 5 | 是 | 30×30 |
| 8331656@gmail.com | 3 | 是 | 30×30 |

## 可见控件（联系人页）

| 选择器 | 文案 | 位置/尺寸 | 状态 |
| --- | --- | --- | --- |
| `div.mobile-im-header.wx-mob-header > div.mobile-im-header-actions > #mobile-qui…` | — | 342,56 · 32×32 | 可见 |
| `div.mobile-shell.mobile-im-shell > div.mobile-im-body > div[data-ios-pull="1"]` | 松开刷新额度 ▾ 我的群聊 0 暂无群聊，点击右侧 + 创建 ▾ Mu… | 0,150 · 390×633 | 可见 |
| `div.qq-group-list > div.qq-section > div[data-toggle-qq-group="groups"]` | ▾ 我的群聊 0 | 12,150 · 366×50 | 可见 |
| `div.qq-section > div[data-toggle-qq-group="groups"] > #create-group-btn` | — | 334,164 · 28×28 | 可见 |
| `div.qq-group-list > div.qq-section > div[data-toggle-qq-group="provider:muse"]` | ▾ Muse · Meta 3/3 ▲ ▼ | 12,247 · 366×50 | 可见 |
| `div[data-toggle-qq-group="provider:muse"] > div.reorder-stack.section-reorder-s…` | ▲ | 307,264 · 16×11 | 可见 |
| `div[data-toggle-qq-group="provider:muse"] > div.reorder-stack.section-reorder-s…` | ▼ | 307,276 · 16×11 | 可见 |
| `div.qq-section > div[data-toggle-qq-group="provider:muse"] > button[data-quick-…` | — | 334,261 · 28×28 | 可见 |
| `div.qq-section > div.qq-section-body > div[data-switch-uuid="preview-muse-1"]` | 编辑删除 小 小弟 Shanghai ⋯ ▲ ▼ 免费版 23% 11… | 12,298 · 366×131 | 可见 |
| `div.account-header > div.row-ops > button.action-icon-btn.ios-more-btn` | ⋯ | 334,317 · 30×30 | 可见 |
| `div.qq-section > div.qq-section-body > div[data-switch-uuid="preview-muse-2"]` | 编辑删除 抖 抖音视频号 轻量 Shanghai 偏低 ⋯ ▲ ▼ 免… | 12,429 · 366×131 | 可见 |
| `div.qq-section > div.qq-section-body > div[data-switch-uuid="preview-muse-3"]` | 编辑删除 微 微信视频号 Shanghai ⋯ ▲ ▼ 免费版 0% … | 12,560 · 366×127 | 可见 |
| `div.qq-group-list > div.qq-section > div[data-toggle-qq-group="provider:hark"]` | ▾ Hark 1/1 ▲ ▼ | 12,697 · 366×50 | 可见 |
| `div[data-toggle-qq-group="provider:hark"] > div.reorder-stack.section-reorder-s…` | ▲ | 307,714 · 16×11 | 可见 |
| `div[data-toggle-qq-group="provider:hark"] > div.reorder-stack.section-reorder-s…` | ▼ | 307,726 · 16×11 | 可见 |
| `div.qq-section > div[data-toggle-qq-group="provider:hark"] > button[data-quick-…` | — | 334,711 · 28×28 | 可见 |
| `div.mobile-shell.mobile-im-shell > nav.mobile-bottom-nav > button[data-mobile-t…` | 消息 | 8,790 · 125×48 | 可见 |
| `div.mobile-shell.mobile-im-shell > nav.mobile-bottom-nav > button[data-mobile-t…` | 联系人 | 133,790 · 125×48 | 可见 |
| `div.mobile-shell.mobile-im-shell > nav.mobile-bottom-nav > button[data-mobile-t…` | 我 | 257,790 · 125×48 | 可见 |

## 可见控件（我页）

| 选择器 | 文案 | 位置/尺寸 | 状态 |
| --- | --- | --- | --- |
| `div.mobile-shell.mobile-im-shell > div.mobile-im-body > div[data-ios-pull="1"]` | 松开刷新额度 叠号 4 个账号 · 0 个群聊 · 0 个 API/C… | 0,96 · 390×687 | 可见 |
| `div.me-scroll-content > div.me-section > #open-dashboard-btn` | 额度与登录态看板 剩余额度、Cookie 有效期总览与一键切换 › | 12,235 · 366×68 | 可见 |
| `div.me-scroll-content > div.me-section > #open-custom-provider-btn` | 自定义隔离网页站点 添加 ChatGPT / Claude / Gem… | 12,303 · 366×87 | 可见 |
| `div.me-scroll-content > div.me-section > #open-notes-mobile-btn` | 全局笔记本 Markdown 备忘、AI 回复摘录与云同步 0 › | 12,390 · 366×68 | 可见 |
| `div.me-scroll-content > div.me-section > #open-prompt-templates-btn` | Prompt 快捷指令模板 在对话输入 / 快速调用常用提示词 0 › | 12,458 · 366×68 | 可见 |
| `div.me-scroll-content > div.me-section > #sync-btn` | 多端加密同步 自建实时同步 / WebDAV / 局域网 › | 12,526 · 366×68 | 可见 |
| `div.me-scroll-content > div.me-section > #open-brain-mobile-btn` | 本机内置大脑 仅当前手机生效，不覆盖电脑端大脑 › | 12,594 · 366×68 | 可见 |
| `div.me-scroll-content > div.me-section > #manage-external-agents-btn` | API / CLI 外部成员 OpenAI 兼容接口成员管理 0 › | 12,662 · 366×68 | 可见 |
| `div.mobile-shell.mobile-im-shell > nav.mobile-bottom-nav > button[data-mobile-t…` | 消息 | 8,790 · 125×48 | 可见 |
| `div.mobile-shell.mobile-im-shell > nav.mobile-bottom-nav > button[data-mobile-t…` | 联系人 | 133,790 · 125×48 | 可见 |
| `div.mobile-shell.mobile-im-shell > nav.mobile-bottom-nav > button[data-mobile-t…` | 我 | 257,790 · 125×48 | 可见 |

## 仅需滚动即可达（soft，不算隐藏）

这些控件没有被 CSS 隐藏，只是当前屏幕外或被滚动容器裁切；真机上滚动就能看到，列出供核对信息架构是否太深。

| 页面 | 选择器 | 文案 | 原因 |
| --- | --- | --- | --- |
| 联系人页 / contacts | `div[data-switch-uuid="preview-muse-1"] > div.ios-swipe-actions > button.ios-s…` | 编辑 | 被遮挡:div.ios-swipe-body |
| 联系人页 / contacts | `div[data-switch-uuid="preview-muse-1"] > div.ios-swipe-actions > button.ios-s…` | 删除 | 被遮挡:div.ios-swipe-body |
| 联系人页 / contacts | `div[data-switch-uuid="preview-muse-2"] > div.ios-swipe-actions > button.ios-s…` | 编辑 | 被遮挡:div.ios-swipe-body |
| 联系人页 / contacts | `div[data-switch-uuid="preview-muse-2"] > div.ios-swipe-actions > button.ios-s…` | 删除 | 被遮挡:div.ios-swipe-body |
| 联系人页 / contacts | `div[data-switch-uuid="preview-muse-3"] > div.ios-swipe-actions > button.ios-s…` | 编辑 | 被遮挡:div.ios-swipe-body |
| 联系人页 / contacts | `div[data-switch-uuid="preview-muse-3"] > div.ios-swipe-actions > button.ios-s…` | 删除 | 被遮挡:div.ios-swipe-body |
| 联系人页 / contacts | `div.qq-section > div.qq-section-body > div[data-switch-uuid="preview-hark-1"]` | 编辑删除 @ 8331656@gmail.com Shanghai… | 被裁切:div[data-ios-pull="1"](auto); 被遮挡:nav.m… |
| 联系人页 / contacts | `div[data-switch-uuid="preview-hark-1"] > div.ios-swipe-actions > button.ios-s…` | 编辑 | 被裁切:div[data-ios-pull="1"](auto); 被遮挡:nav.m… |
| 联系人页 / contacts | `div[data-switch-uuid="preview-hark-1"] > div.ios-swipe-actions > button.ios-s…` | 删除 | 被裁切:div[data-ios-pull="1"](auto); 被遮挡:nav.m… |
| 联系人页 / contacts | `div.qq-group-list > div.qq-section > div[data-toggle-qq-group="external"]` | ▾ API / CLI 成员 0 管理 | 被裁切:div[data-ios-pull="1"](auto); 被遮挡:nav.m… |
| 联系人页 / contacts | `div.qq-section > div[data-toggle-qq-group="external"] > #manage-external-agen…` | 管理 | 被裁切:div[data-ios-pull="1"](auto); 被遮挡:nav.m… |
| 我页 / me | `div.me-scroll-content > div.me-section > #create-group-btn` | 发起多账号群聊 多模型并行 / 评审 / A2A 接力 › | 被裁切:div[data-ios-pull="1"](auto) |
| 我页 / me | `div.me-scroll-content > div.me-section > #proxy-pool-btn` | 代理池管理 为协议请求与账号分配代理池 0 › | 被裁切:div[data-ios-pull="1"](auto); 被遮挡:span.… |
| 我页 / me | `div.me-scroll-content > div.me-section > #settings-btn` | 应用设置 自动审批 · 协议直连 · 代理池 › | 视口外; 被裁切:div[data-ios-pull="1"](auto) |
| 我页 / me | `div.me-scroll-content > div.me-section > #theme-toggle-btn` | 外观主题 浅色 › | 视口外; 被裁切:div[data-ios-pull="1"](auto) |
| 我页 / me | `div.me-scroll-content > div.me-section > #check-update-btn` | 检查更新 › | 视口外; 被裁切:div[data-ios-pull="1"](auto) |
| 我页 / me | `div.me-scroll-content > div.me-section > #community-btn` | AI 交流群 QQ 群 1134249277 · 微信群 · Te… | 视口外; 被裁切:div[data-ios-pull="1"](auto) |
| 我页 / me | `div.me-scroll-content > div.me-section > #sponsor-btn` | Token 赞助 微信支付 · 支付宝 · 币安支付 › | 视口外; 被裁切:div[data-ios-pull="1"](auto) |

## 隐藏但有替代入口

### 联系人页（19）

| 选择器 | 文案 | 隐藏原因 | 替代入口 |
| --- | --- | --- | --- |
| `div.row-ops > div.reorder-stack > button[data-move-uuid="preview-muse-1"]` | ▲ | 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.row-ops > div.reorder-stack > button[data-move-uuid="preview-muse-1"]` | ▼ | 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-toggle-lightweight-uuid="preview…` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-rename-uuid="preview-muse-1"]` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-remove-uuid="preview-muse-1"]` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-mob-drag-provider="muse"]` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.row-ops > div.reorder-stack > button[data-move-uuid="preview-muse-2"]` | ▲ | 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.row-ops > div.reorder-stack > button[data-move-uuid="preview-muse-2"]` | ▼ | 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-toggle-lightweight-uuid="preview…` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-rename-uuid="preview-muse-2"]` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-remove-uuid="preview-muse-2"]` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.row-ops > div.reorder-stack > button[data-move-uuid="preview-muse-3"]` | ▲ | 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.row-ops > div.reorder-stack > button[data-move-uuid="preview-muse-3"]` | ▼ | 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-toggle-lightweight-uuid="preview…` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-rename-uuid="preview-muse-3"]` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-remove-uuid="preview-muse-3"]` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-toggle-lightweight-uuid="preview…` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-rename-uuid="preview-hark-1"]` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |
| `div.account-header > div.row-ops > button[data-remove-uuid="preview-hark-1"]` | — | display:none; 零尺寸 | 长按动作表 / 左滑 / ⋯ 按钮 |

### 我页（0）

无。

## 局限

- 只采样「联系人页（Muse 组展开）」与「我页」两个静态快照；弹窗（modal）、动作表内部、其它分组未展开时的控件不计入。
- 「视口外 / 被滚动容器裁切」归入 soft（需滚动可达），不计入 RISK，避免把「下一屏」当成「不可达」。
- 只统计 DOM 里真实存在的元素：手机端根本没渲染出来的桌面专属按钮（如复制 Cookie、强制刷新）不在表内，见 qa/report.md 对应条目。
- `elementFromPoint` 只能验证「采样瞬间」的遮挡，动画期间（260ms 入退场）不覆盖。
