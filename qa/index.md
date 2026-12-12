# 预览截图索引

由 `node tools/preview-gallery.mjs` 生成 · 2026-12-13 01:28:23 (+08) · 耗时 20.6s

- 预览地址：`http://127.0.0.1:1430/?platform=android`（只读访问，未重启 dev server）
- 视口：`390×844`，DPR 2 → 实际输出 780×1688；语言 `zh-CN`
- 主题 key：`localStorage.maam_theme_mode`（`light`/`dark`），生效于 `<html data-theme>`
- 手势：左滑 `pointerdown → pointermove×8(-140px) → pointerup`；长按 `pointerdown → 600ms → pointerup`（长按阈值 480ms 见 src/ios-gestures.ts）

| # | 文件 | 页面 | 主题 | 状态 | 尺寸 | 大小 | 手势通道 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 01 | [`01-messages-light.png`](shots/01-messages-light.png) | 消息页 | 浅色 | 默认 | 780×1688 | 110 KB | — |
| 02 | [`02-messages-dark.png`](shots/02-messages-dark.png) | 消息页 | 暗色 | 默认 | 780×1688 | 111 KB | — |
| 03 | [`03-contacts-light.png`](shots/03-contacts-light.png) | 联系人页 | 浅色 | Muse 组展开 | 780×1688 | 128 KB | — |
| 04 | [`04-contacts-dark.png`](shots/04-contacts-dark.png) | 联系人页 | 暗色 | Muse 组展开 | 780×1688 | 131 KB | — |
| 05 | [`05-me-light.png`](shots/05-me-light.png) | 我页 | 浅色 | 默认 | 780×1688 | 147 KB | — |
| 06 | [`06-me-dark.png`](shots/06-me-dark.png) | 我页 | 暗色 | 默认 | 780×1688 | 154 KB | — |
| 07 | [`07-account-swipe-light.png`](shots/07-account-swipe-light.png) | 联系人页 | 浅色 | 账号行左滑展开 | 780×1688 | 120 KB | cdp-input |
| 08 | [`08-account-swipe-dark.png`](shots/08-account-swipe-dark.png) | 联系人页 | 暗色 | 账号行左滑展开 | 780×1688 | 123 KB | cdp-input |
| 09 | [`09-account-longpress-light.png`](shots/09-account-longpress-light.png) | 联系人页 | 浅色 | 账号行长按动作表 | 780×1688 | 164 KB | cdp-input |
| 10 | [`10-account-longpress-dark.png`](shots/10-account-longpress-dark.png) | 联系人页 | 暗色 | 账号行长按动作表 | 780×1688 | 177 KB | cdp-input |

## 覆盖矩阵

| 页面 | 浅色 | 暗色 |
| --- | --- | --- |
| 消息 | ✓ | ✓ |
| 联系人 | ✓ | ✓ |
| 我 | ✓ | ✓ |

## 状态态

- [`07-account-swipe-light.png`](shots/07-account-swipe-light.png) — 账号行左滑展开（浅色，手势通道 `cdp-input`）
- [`08-account-swipe-dark.png`](shots/08-account-swipe-dark.png) — 账号行左滑展开（暗色，手势通道 `cdp-input`）
- [`09-account-longpress-light.png`](shots/09-account-longpress-light.png) — 账号行长按动作表（浅色，手势通道 `cdp-input`）
- [`10-account-longpress-dark.png`](shots/10-account-longpress-dark.png) — 账号行长按动作表（暗色，手势通道 `cdp-input`）

## 运行时异常

无 `Runtime.exceptionThrown` / `console.error`。

> 截图只反映一屏静态画面；滚动、键盘、`env(safe-area-inset-*)` 真实值无法在此环境验证。
