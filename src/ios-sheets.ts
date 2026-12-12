/**
 * ios-sheets.ts — iOS 覆盖层组件（动作表 / 轻提示 / 触觉）
 *
 * 共享契约：ios-gestures.ts 只负责手势判定，视觉与弹层都在这里。
 * 视觉规则在 src/ios/overlays.css 与 src/ios/motion.css，改样式不要动本文件以外
 * 的东西，也不要动手势文件。
 *
 * 导出 API（对外稳定，gestures 直接 import）：
 *   haptic(ms?)                       触觉反馈（不支持时静默降级）
 *   showToast(text, ms?)              轻量提示，单实例复用
 *   openActionSheet(options)          动作表 / 长按上下文菜单
 *   closeActionSheet()                关闭动作表（幂等）
 */

export type SheetItem = {
  /** 动作标识；手势层可省略，仅在需要回传时使用 */
  key?: string;
  label: string;
  /** 右侧灰色补充说明（例如「当前账号」） */
  hint?: string;
  destructive?: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

export type SheetOptions = {
  /** 顶部标题（13px 居中灰字，长按某行时通常传入行名称） */
  title?: string;
  items: SheetItem[];
  /** 锚点元素：上下文菜单从该行位置展开（可选） */
  anchor?: HTMLElement | null;
  /** 取消块文案，默认「取消」 */
  cancelText?: string;
};

const CLOSE_ANIM_MS = 190;
const BACKDROP_CLASS = "ios-sheet-backdrop";
const BODY_LOCK_CLASS = "ios-sheet-open";

let sheetEl: HTMLElement | null = null;
let sheetCloseTimer = 0;
let toastEl: HTMLElement | null = null;
let toastTimer = 0;

/** 触觉反馈。Android WebView 走 navigator.vibrate，桌面/不支持时静默降级。 */
export function haptic(ms = 10): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* 没有振动权限时静默降级 */
  }
}

/** 轻量提示：单实例复用，重复调用直接换文案并重启动画。 */
export function showToast(text: string, ms = 1600): void {
  if (typeof document === "undefined") return;
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.className = "ios-toast";
    toastEl.setAttribute("role", "status");
    toastEl.setAttribute("aria-live", "polite");
    document.body.appendChild(toastEl);
  }
  const el = toastEl;
  el.textContent = text;
  el.classList.remove("show");
  // 先移除再在下一帧加回，保证连续调用时动画能重放
  requestAnimationFrame(() => {
    if (toastEl === el) el.classList.add("show");
  });
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove("show"), Math.max(400, ms));
}

function detachSheet(el: HTMLElement): void {
  el.remove();
  if (!document.querySelector(`.${BACKDROP_CLASS}`)) {
    document.body.classList.remove(BODY_LOCK_CLASS);
  }
}

/** 关闭动作表：幂等，重复调用安全。 */
export function closeActionSheet(): void {
  if (!sheetEl) return;
  const el = sheetEl;
  sheetEl = null;
  window.clearTimeout(sheetCloseTimer);
  el.classList.add("is-closing");
  sheetCloseTimer = window.setTimeout(() => detachSheet(el), CLOSE_ANIM_MS);
}

/** 打开动作表；重复调用会先同步移除旧实例，避免多张表叠在一起。 */
export function openActionSheet(options: SheetOptions): void {
  if (typeof document === "undefined") return;
  const { title, items, anchor, cancelText = "取消" } = options;
  if (!items.length) return;

  closeActionSheet();
  if (sheetEl) return;

  const backdrop = document.createElement("div");
  backdrop.className = BACKDROP_CLASS;

  const sheet = document.createElement("div");
  sheet.className = "ios-sheet";
  sheet.setAttribute("role", "menu");
  sheet.setAttribute("aria-modal", "true");

  const grabber = document.createElement("div");
  grabber.className = "ios-sheet-grabber";
  grabber.setAttribute("aria-hidden", "true");
  sheet.appendChild(grabber);

  if (title) {
    const el = document.createElement("div");
    el.className = "ios-sheet-title";
    el.textContent = title;
    sheet.appendChild(el);
  }

  const list = document.createElement("div");
  list.className = "ios-sheet-items";
  sheet.appendChild(list);

  for (const item of items) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `ios-sheet-item${item.destructive ? " is-destructive" : ""}`;
    btn.setAttribute("role", "menuitem");
    if (item.key) btn.dataset.key = item.key;
    if (item.disabled) {
      btn.disabled = true;
      btn.setAttribute("aria-disabled", "true");
    }
    const label = document.createElement("span");
    label.className = "ios-sheet-label";
    label.textContent = item.label;
    btn.appendChild(label);
    if (item.hint) {
      const hint = document.createElement("span");
      hint.className = "ios-sheet-hint";
      hint.textContent = item.hint;
      btn.appendChild(hint);
    }
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (btn.disabled) return;
      closeActionSheet();
      haptic(8);
      item.onSelect();
    });
    list.appendChild(btn);
  }

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "ios-sheet-cancel";
  cancel.textContent = cancelText;
  cancel.addEventListener("click", () => closeActionSheet());

  backdrop.appendChild(sheet);
  backdrop.appendChild(cancel);
  backdrop.addEventListener("click", (ev) => {
    if (ev.target === backdrop) closeActionSheet();
  });

  if (anchor) {
    // 上下文菜单：记录锚点到视口底部的距离，CSS 用 --ios-anchor-y 做展开起点
    const rect = anchor.getBoundingClientRect();
    const viewportH = window.innerHeight || document.documentElement.clientHeight || 0;
    const raw = viewportH - rect.top;
    const anchorY = Math.min(Math.max(raw, 0), Math.max(viewportH - 56, 0));
    backdrop.style.setProperty("--ios-anchor-y", `${Math.round(anchorY)}px`);
    backdrop.classList.add("from-anchor");
  }

  document.body.appendChild(backdrop);
  document.body.classList.add(BODY_LOCK_CLASS);
  sheetEl = backdrop;
}

if (typeof document !== "undefined") {
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closeActionSheet();
  });
}
