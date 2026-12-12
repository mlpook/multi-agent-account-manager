# QA 报告：叠号 · iOS 化前端（Android 预览）

> 逐屏目视 + DOM 实测。截图与数据由 `node tools/preview-gallery.mjs` 生成，控件清单见 [controls.md](controls.md)，索引见 [index.md](index.md)。

## 0. 快照与环境

| 项 | 值 |
| --- | --- |
| 预览地址 | `http://127.0.0.1:1430/?platform=android`（只读访问，未重启 dev server） |
| 视口 | `390×844` CSS，DPR 2 → PNG 780×1688 |
| 语言 / 主题 | `localStorage.maam_language=zh-CN`、`localStorage.maam_theme_mode=light\|dark` |
| 仓库 | `account-manager-ios/upstream`，git `e7aa80c`（工作区含未提交的 iOS 化改动） |
| 运行时异常 | 0（`Runtime.exceptionThrown` / `console.error` 均为空） |
| 截图 | 10 张：3 页 × 浅/暗 + 左滑 × 浅/暗 + 长按动作表 × 浅/暗 |

**重要时序说明**：本轮第一版截图（01:22）抓到了「左滑动作块透出」的严重问题；Lead 在 01:24 加入 `src/ios/90-fixes.css` 后已修复，本报告基于**修复后**的 01:27 快照。因此该问题列在「已验证修复」而非 P0。

---

## 1. 逐屏结论

### 01 / 02 · 消息页（[浅](shots/01-messages-light.png) / [暗](shots/02-messages-dark.png)）

结构正确：34px 大标题、36px 搜索框（圆角 10，`--ios-radius-field`）、Segmented Control（全部 / Muse / Hark）、会话卡片圆角 14（`--ios-radius-card`）、行分隔线 inset 72px、底栏三页签。修复后活动行底色不再透出「打开 / 复制」动作块。

- **P2** `01` `.wx-mob-chat-row.active` 只有淡蓝底，没有联系人页那种左侧 3px 强调条（`.account-row.ios-swipe-host.active .ios-swipe-body` 有 `inset 3px 0 0`）。两个列表的「当前选中」语言不一致。→ 给会话行补同款 `box-shadow: inset 3px 0 0 0 var(--primary)`。
- **P2** `01` 列表卡片左右外边距 12px，而搜索框/大标题左右 16px；圆角也是两套（搜索框 10 / 卡片 14）。iOS 里 16/12 的分层常见，但圆角建议收敛到 10 或 14 之一。
- **P2** `02` 暗色下分段控件未选中文字用 `--ios-label-2`（`rgba(235,235,245,.6)`）叠在 `#1c1c1e` 上，合成约 `#989898`，对比约 6:1，达标；反倒是**浅色**的 `rgba(60,60,67,.6)` 叠白底只有约 3.4:1，13px 小字低于 WCAG AA 4.5。→ 浅色次要文字可提到 `.72` 左右（不影响暗色）。

### 03 / 04 · 联系人页（[浅](shots/03-contacts-light.png) / [暗](shots/04-contacts-dark.png)）

分组头、账号行三段式（别名行 / 额度条 / 重置时间）成立；额度条 4px、百分比 `tabular-nums`、时区与徽章按优先级排布且未出现半截字。

- **P0-1** `.reorder-stack .reorder-btn`（分组头右侧 ▲▼ 排序）实测命中区 **16×11 px**，字号 10px，颜色 `--ios-label-3`（`rgba(60,60,67,.3)`），白底合成后约 **1.7:1**。既低于 iOS HIG 的 44×44 最小点击区，也远低于 WCAG 非文本对比度 3:1 —— 现实中基本点不中、看不清。→ 命中区扩到 44×44（透明 padding 或伪元素），字号 12–13px，颜色改用 `--ios-label-2`；或干脆把排序收进长按/编辑模式。
- **P1-1** `04` 暗色下 `alert-low` 行的「免费版」标签是白色，浅色下是橙色（`--ios-orange`）。同一语义两种颜色。→ 统一用 `--ios-orange`（暗色可换 `#ff9f0a` 提亮）。
- **P1-2** `03` Hark 账号别名被截成 `8331656@gmai…`（`.wx-mobile .account-alias` 单行省略），而消息页同一账号显示完整 `8331656@gmail.com`。别名行同时要放「时区 / 轻量 / 偏低」三个徽章，邮箱场景必然挤压。→ 邮箱类别名允许 2 行，或徽章降级为图标+tooltip。
- **P2** `03` 空分组提示「暂无群聊，点击右侧 + 创建」左缩进 24px，分组标题缩进 72px（chevron+图标之后），两者不齐。→ `.qq-empty-hint` 左侧改为与标题同基线。
- **P2** `03` 分组头的 `3/3` 计数与 ▲▼ 叠在一起（measure：计数右侧即 16px 宽的箭头列），中间没有 8px 呼吸。→ `.section-reorder-stack` 加 `margin-left: 6px`。

### 05 / 06 · 我页（[浅](shots/05-me-light.png) / [暗](shots/06-me-dark.png)）

卡片式设置列表、chevron、计数徽章、分区分隔都符合 iOS 观感；浅/暗两套 token 无溢色。

- **P2** 滚动容器 `.mobile-im-scroll` 实测 `padding-bottom: 0`，滚到底时最后一行（「发起多账号群聊」）紧贴 tab bar 上沿，没有呼吸空间。→ 加 `padding-bottom: 8–12px`（不含 `env(safe-area-inset-bottom)`，那部分由 nav 自己吃）。
- **P2** `05` 「自定义隔离网页站点」副标题折成两行并把行高撑到 87px（其他行 68px），右侧 `0 ›` 因此垂直居中偏移。→ 副标题 `-webkit-line-clamp: 1`，或该行允许 2 行时把右侧数字 `align-self: flex-start`。

### 07 / 08 · 账号行左滑（[浅](shots/07-account-swipe-light.png) / [暗](shots/08-account-swipe-dark.png)）

手势链路（CDP 真实指针事件 `pointerdown → 8×pointermove → pointerup`）一次通过：`row.dataset.iosOpen` 变 `1`，`.ios-swipe-body` 稳定在 `matrix(1,0,0,1,-152,0)`，行高与闭合态一致（131px，无跳动），动作块 2×76px 精确贴住行右边缘、随宿主圆角裁切。

- **P1-3** 位移满开是 **-152px**（2 个 76px 动作块），390 宽的行里左侧 152px 被推出可视区 —— 头像与「小弟」别名**整块消失**，用户滑动后失去「我在操作哪个账号」的上下文，「免费版」标签也被裁掉左半。iOS 原生左滑通常只露 1 个动作或保留头像。→ 二选一：动作块宽度总和限制在 ~110px；或位移时给 `.ios-swipe-body` 的 `.avatar-wrap` 加 `position: sticky; left: 0` 保留头像。
- **P2** 左滑展开后行内 `⋯`（`.ios-more-btn`，x≈360）仍跟着 body 移动并可见，和刚露出的「编辑 / 删除」并排出现，出现两个操作区。→ 展开态 `opacity: 0` 或 `pointer-events: none`。
- 圆角裁切正确：像素采样对比闭合/展开两态，卡片左上角像素一致（`(24,594)` 处均为分隔线色 `#dcdcdd`），说明 `overflow: hidden` + 宿主 `--ios-radius-card`(14px) 在位移后依然生效，没有出现直角。

### 09 / 10 · 长按动作表（[浅](shots/09-account-longpress-light.png) / [暗](shots/10-account-longpress-dark.png)）

几何全部正确：backdrop 铺满 390×844，sheet 顶边 y=438、顶部圆角 20、grabber 36×5、标题 13/500 居中、项高 56、分隔线 inset 16、危险项红、取消块独立且圆角 14、底部留 8px（符合 iOS 动作表样式）。

- **P1-4** 动作表只有 5 项：账号设置 / 轻量单聊 / 上移 / 下移 / 从本机移除。`src/ios-gestures.ts` 的 `ROW_ACTIONS` 里还有 **复制 Cookie** 和 **强制刷新页面**，但移动端 DOM 没有对应按钮（`renderAccountRowHtml` 传 `supportsCookieCopy=false`，`[data-reload-uuid]` 不存在），所以这两项永远不出现。若属「移动端不支持」的既定设计，请在产品文档标注；否则是功能退化。→ 明确取舍，或补 `data-reload-uuid`。
- **P1-5** 第一行（小弟）的动作表里仍然渲染「上移」；它背后点的是 `[data-move-uuid][data-move-dir="up"]`，该按钮在首行带 `disabled`，点击**无任何反应也无提示**。→ 动作表按 `idx===0` / `idx===last` 过滤掉无效项，或渲染为 disabled 态。
- **P2** 遮罩 `backdrop-filter: blur(6px) saturate(1.6)`（overlays.css）把背景糊成一团，iOS 动作表通常只做暗化（`rgba(0,0,0,.4)` 左右）不模糊。→ 降到 `blur(2px)` 或去掉，只留暗化。
- **P2** sheet 与页脚之间 8px 的 `padding-bottom` 会露出底下页面的彩色行（09 底部能看到一条青色、10 底部能看到红蓝），容易被误认成穿帮。→ 若要更接近 iOS，可让 backdrop 底部区域也铺一层 `--ios-grouped-bg`，或把 `padding-bottom` 提到 12px 并接受露底。

---

## 2. 问题清单（按严重度）

### P0（影响功能可用性，建议本轮修）

| # | 位置 | 选择器 | 现象 | 建议 |
| --- | --- | --- | --- | --- |
| P0-1 | 联系人页 分组头 | `.reorder-stack .reorder-btn` | 命中区 16×11px、10px 字形、`--ios-label-3`（≈1.7:1 对比度） | 命中区 44×44、字号 ≥12px、颜色 `--ios-label-2`；或改用编辑模式排序 |

### P1（显著可用性 / 一致性 / 可访问性）

| # | 位置 | 选择器 | 现象 | 建议 |
| --- | --- | --- | --- | --- |
| P1-1 | 联系人页 暗色 | `.account-row.alert-low .account-alias-row` | 「免费版」浅色橙、暗色白，语义色不一致 | 暗色用 `#ff9f0a` |
| P1-2 | 联系人页 | `.wx-mobile .account-alias` | 邮箱别名 `8331656@gmai…` 被截断，消息页却完整 | 允许 2 行 / 徽章图标化 |
| P1-3 | 左滑态 | `.ios-swipe-body` `translateX(-152px)` | 头像与别名被完全推出屏幕，失去行上下文 | 限制总位移 ≤110px 或 sticky 头像 |
| P1-4 | 长按动作表 | `src/ios-gestures.ts` `ROW_ACTIONS` | 复制 Cookie / 强制刷新页面 在移动端无入口 | 产品确认或补按钮 |
| P1-5 | 长按动作表（首行） | `.ios-sheet-item` 上移 | 点了无反应（底层按钮 disabled） | 按行序过滤无效项 |
| P1-6 | 全站触控目标 | `.ios-more-btn`(30×30)、`#create-group-btn`/`[data-quick-add-provider]`(28×28) | 均小于 iOS 44×44 建议值 | 伪元素扩展到 44×44 |

### P2（打磨）

| # | 位置 | 选择器 | 现象 | 建议 |
| --- | --- | --- | --- | --- |
| P2-1 | 消息页 | `.wx-mob-chat-row.active` | 缺左侧 3px 强调条 | 与账号行对齐 |
| P2-2 | 消息页 | `.wx-mobile .mobile-search-bar` vs `.wx-mob-chat-list` | 圆角 `--ios-radius-field`(10) vs `--ios-radius-card`(14)、边距 16 vs 12 | 统一圆角 |
| P2-3 | 浅色 | `--ios-label-2` on `#fff` | 13px 小字约 3.4:1，低于 AA 4.5 | 浅色提到 `.72`（暗色无须改） |
| P2-4 | 联系人页 | `.qq-empty-hint` | 左缩进与分组标题不齐 | 对齐 72px |
| P2-5 | 联系人页 | `.section-reorder-stack` | 计数与箭头贴死 | `margin-left: 6px` |
| P2-6 | 我页 | `.mobile-im-scroll` | `padding-bottom: 0`，末行贴底栏 | 加 8–12px |
| P2-7 | 我页 | `#open-custom-provider-btn` | 副标题 2 行撑高，右侧 `0 ›` 偏中 | clamp 1 行 |
| P2-8 | 左滑态 | `.ios-more-btn` | 与动作块并存 | 展开态隐藏 |
| P2-9 | 动作表 | `.ios-sheet-backdrop` | `blur(6px)` 过重 | 降到 2px 或去掉 |
| P2-10 | 动作表 | `.ios-sheet-backdrop` | 底部 8px 露出彩色行 | 补底层底色或加 padding |

---

## 3. 已验证通过（回归时保留）

- **左滑动作块透底已修复**：修复前（01:22 快照）活动账号行 `.ios-swipe-body` 背景继承 `--primary-soft`（`rgba(0,122,255,.12)`），z-index 1 的半透明 body 盖不住 z-index 0 的 `.ios-swipe-actions`，导致「编辑/删除」从行底色里透出、`23%` 压在「删除」上；`90-fixes.css` 改成不透明实色后消失。**改动这些实色时请回归 03/04/07/08。**
- 左滑阈值与吸附正确：`-140px` 输入 → 吸附到 `-152px`，`dataset.iosOpen="1"`，行高不变（131px），同时只展开一行。
- 长按 600ms > 480ms 阈值即可打开动作表；动作表几何（见 §1）全部符合设计规格。
- 底栏三个页签命中区 125×48，满足 44×44；选中态 `--ios-blue`、未选中 `--ios-label-2`。
- 账号行操作收敛正确：`.row-ops` 里原本 3–5 个操作按钮被 CSS 隐藏，由 `.ios-more-btn`（30×30）+ 长按动作表 + 左滑动作块三个入口承接，**没有出现「被隐藏又没有替代入口」的控件**（见 [controls.md](controls.md) 的 RISK 节，0 项）。
- 10 张截图期间 0 个运行时异常、0 个 `console.error`。

---

## 4. 控件可达性摘要

- 采样 47 个可点元素（其中带 `data-*` 的 25 个）：完全可见 28、仅需滚动/关浮层即达 14、被 CSS 隐藏但有替代入口 5、**RISK 0**。
- 被隐藏的 5 个全部是账号行 `.row-ops` 里的原按钮（上移/下移/轻量/改名/删除），替代入口为「长按动作表 / 左滑 / ⋯ 按钮」，判定为合理收敛。
- **注意 RISK 为 0 不代表没缺口**：移动端根本没有渲染出来的按钮（复制 Cookie、强制刷新）不在 DOM 采样范围内，已单列为 P1-4。

## 5. 未能验证（需要真机或交互）

- `env(safe-area-inset-top/bottom)` 真实值：浏览器里恒为 0，刘海屏/手势条适配无法在预览器判定。
- 滚动惯性与大标题收缩（`.is-collapsed`）：脚本只截静态首屏。
- 横屏、平板断点、`prefers-reduced-motion`。
- 动作表内的实际操作（改名/删除/切换）会改状态，属于破坏性操作，未在 QA 中执行。
- 深色模式下系统 `prefers-color-scheme: dark` 与 `theme=system` 的联动（本次只测了显式 light/dark）。
