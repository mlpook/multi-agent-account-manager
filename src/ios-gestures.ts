/**
 * ios-gestures.ts — iOS 交互层（左滑操作 / 长按动作表 / 下拉刷新）
 *
 * 设计原则：
 * 1. 完全不改业务逻辑，所有动作都是「程序化点击已有按钮 / row.click()」；
 * 2. 动作表与轻提示统一走 src/ios-sheets.ts，本文件不再自建 sheet / toast；
 * 3. 用 MutationObserver 跟随 render() 的整树重绘，重绘后自动重新挂载；
 * 4. 只在移动端外壳（.mobile-shell）内生效，桌面端完全不动。
 *
 * 覆盖三类行：
 * - 账号行 .account-row（联系人页 / 消息页离线行）
 * - 群聊行 [data-select-group-id]（消息页 .wx-mob-chat-row / 联系人页 .qq-group-item）
 * - 会话行 [data-switch-uuid]（消息页 .wx-mob-chat-row）
 */
import { invoke } from "@tauri-apps/api/core";
import { closeActionSheet, haptic, openActionSheet, showToast } from "./ios-sheets";
import type { SheetItem } from "./ios-sheets";

const ACTION_W = 76;
const LONG_PRESS_MS = 480;
const LONG_PRESS_CANCEL_PX = 10;
const DIRECTION_LOCK = 1.2;
const SWIPE_START_PX = 10;
const OPEN_RATIO = 0.4;
const DAMPING = 0.28;
const OVERDRAG_MAX_PX = 24;
const CLICK_SUPPRESS_MS = 320;

type RowKind = "account" | "group" | "chat";

type SwipeActionDef = {
  label: string;
  className: string;
  selector?: string;
  run?: (row: HTMLElement) => void;
};

type SheetEntry = {
  label: string;
  hint?: string;
  destructive?: boolean;
  selector?: string;
  run?: (row: HTMLElement) => void;
};

/** 当前展开的行：保证同时只展开一行。 */
let openRow: HTMLElement | null = null;

/** 程序化点击期间跳过「滑动后点击抑制」，避免动作点了没反应。 */
let bypassClick = false;

/** 每行各自的下一次可点击时间（滑动 / 长按后短暂抑制误触）。 */
const suppressUntil = new WeakMap<HTMLElement, number>();

const INTERACTIVE_SKIP =
  "button, a, input, textarea, select, .ios-more-btn, .mob-drag-handle, .reorder-stack, [data-mob-drag-uuid]";

function isMobileShell(): boolean {
  return Boolean(document.querySelector(".mobile-shell"));
}

function pick(row: HTMLElement, selector: string): HTMLElement | null {
  return row.querySelector<HTMLElement>(selector);
}

function rowTitle(row: HTMLElement, fallback: string): string {
  const el = row.querySelector<HTMLElement>(".account-alias, .wx-chat-name");
  const text = el?.textContent?.trim();
  return text || fallback;
}

function copyText(text: string): void {
  if (!text) return;
  const done = () => showToast("已复制");
  const fail = () => showToast("复制失败");
  if (typeof navigator.clipboard?.writeText === "function") {
    navigator.clipboard.writeText(text).then(done).catch(fail);
    return;
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    done();
  } catch {
    fail();
  }
}

/** 点击行内已有按钮；禁用按钮忽略，避免「上移」在首行仍被点到。 */
function clickExisting(row: HTMLElement, selector: string): void {
  const btn = pick(row, selector);
  if (!btn) return;
  if (btn instanceof HTMLButtonElement && btn.disabled) return;
  bypassClick = true;
  try {
    btn.click();
  } finally {
    bypassClick = false;
  }
}

/** 触发行本身的点击（切号 / 进群），等价于用户点这一行。 */
function pressRow(row: HTMLElement): void {
  bypassClick = true;
  try {
    row.click();
  } finally {
    bypassClick = false;
  }
}

/* ------------------------------------------------------------ 动作定义 */

function sheetEntries(row: HTMLElement, kind: RowKind): SheetEntry[] {
  const entries: SheetEntry[] = [];
  const pushIfExists = (
    selector: string,
    label: string,
    hint?: string,
    destructive?: boolean
  ) => {
    if (pick(row, selector)) entries.push({ label, hint, destructive, selector });
  };

  if (kind === "account") {
    pushIfExists("[data-rename-uuid]", "账号设置");
    pushIfExists("[data-toggle-lightweight-uuid]", "轻量单聊", "省内存");
    pushIfExists("[data-copy-cookie-uuid]", "复制 Cookie");
    pushIfExists("[data-reload-uuid]", "强制刷新页面");
    pushIfExists('[data-move-uuid][data-move-dir="up"]', "上移");
    pushIfExists('[data-move-uuid][data-move-dir="down"]', "下移");
    pushIfExists("[data-remove-uuid]", "从本机移除", undefined, true);
    return entries;
  }

  if (kind === "group") {
    entries.push({ label: "打开群聊", run: (r) => pressRow(r) });
    pushIfExists("[data-edit-group-id]", "编辑群成员");
    pushIfExists('[data-move-group-id][data-move-dir="up"]', "上移");
    pushIfExists('[data-move-group-id][data-move-dir="down"]', "下移");
    entries.push({ label: "复制群名", run: (r) => copyText(rowTitle(r, "")) });
    pushIfExists("[data-delete-group-id]", "删除群聊", undefined, true);
    return entries;
  }

  entries.push({ label: "打开会话", run: (r) => pressRow(r) });
  entries.push({ label: "复制别名", run: (r) => copyText(rowTitle(r, "")) });
  pushIfExists("[data-remove-uuid]", "移除账号", "登录态失效时可移除", true);
  return entries;
}

function swipeActionDefs(row: HTMLElement, kind: RowKind): SwipeActionDef[] {
  if (kind === "account") {
    const defs: SwipeActionDef[] = [];
    if (pick(row, "[data-rename-uuid]")) {
      defs.push({ label: "编辑", className: "ios-swipe-edit", selector: "[data-rename-uuid]" });
    }
    if (pick(row, "[data-remove-uuid]")) {
      defs.push({
        label: "删除",
        className: "ios-swipe-delete",
        selector: "[data-remove-uuid]",
      });
    }
    return defs;
  }

  if (kind === "group") {
    const defs: SwipeActionDef[] = [];
    if (pick(row, "[data-edit-group-id]")) {
      defs.push({
        label: "编辑",
        className: "ios-swipe-edit",
        selector: "[data-edit-group-id]",
      });
    }
    if (pick(row, "[data-delete-group-id]")) {
      defs.push({
        label: "删除",
        className: "ios-swipe-delete",
        selector: "[data-delete-group-id]",
      });
    }
    if (defs.length > 0) return defs;
    // 消息页的群聊行没有行内编辑/删除按钮：退化为打开 + 复制名称
    return [
      { label: "打开", className: "ios-swipe-edit", run: (r) => pressRow(r) },
      { label: "复制", className: "ios-swipe-neutral", run: (r) => copyText(rowTitle(r, "")) },
    ];
  }

  return [
    { label: "打开", className: "ios-swipe-edit", run: (r) => pressRow(r) },
    { label: "复制", className: "ios-swipe-neutral", run: (r) => copyText(rowTitle(r, "")) },
  ];
}

function openRowSheet(row: HTMLElement): void {
  const kind = (row.dataset.iosKind as RowKind | undefined) ?? "chat";
  const entries = sheetEntries(row, kind);
  if (entries.length === 0) return;

  const items: SheetItem[] = entries.map((entry) => ({
    key: entry.label,
    label: entry.label,
    hint: entry.hint,
    destructive: entry.destructive,
    onSelect: () => {
      if (!document.contains(row)) return;
      if (entry.run) {
        entry.run(row);
        return;
      }
      if (entry.selector) clickExisting(row, entry.selector);
    },
  }));

  const fallback = kind === "account" ? "账号" : kind === "group" ? "群聊" : "会话";
  openActionSheet({ title: rowTitle(row, fallback), items, anchor: row });
}

/* ------------------------------------------------------------ 手势引擎 */

function closeRow(row: HTMLElement): void {
  const body = pick(row, ".ios-swipe-body");
  if (!body) return;
  body.classList.remove("is-dragging");
  body.style.transform = "translateX(0)";
  row.dataset.iosOpen = "0";
  if (openRow === row) openRow = null;
}

function readTranslateX(body: HTMLElement): number {
  const match = /translateX\((-?[\d.]+)px\)/.exec(body.style.transform);
  return match ? Number(match[1]) : 0;
}

function installRowGestures(row: HTMLElement, body: HTMLElement, actionCount: number): void {
  let startX = 0;
  let startY = 0;
  let baseX = 0;
  let active = false;
  let swiping = false;
  let longPressTimer = 0;
  /** 当前手势来源：部分 Android WebView 只稳定派发 touch 事件，这里双通道兜底 */
  let source: "pointer" | "touch" | null = null;

  const max = ACTION_W * actionCount;

  const clearLongPress = () => {
    if (longPressTimer) {
      window.clearTimeout(longPressTimer);
      longPressTimer = 0;
    }
  };

  const begin = (x: number, y: number): boolean => {
    if (!document.contains(row)) return false;
    startX = x;
    startY = y;
    baseX = row.dataset.iosOpen === "1" ? -max : 0;
    active = true;
    swiping = false;
    clearLongPress();
    longPressTimer = window.setTimeout(() => {
      longPressTimer = 0;
      if (!active || swiping) return;
      active = false;
      suppressUntil.set(row, Date.now() + 400);
      haptic(10);
      openRowSheet(row);
    }, LONG_PRESS_MS);
    return true;
  };

  /** 返回 true 表示这一帧应该阻止默认行为（已确认是横滑） */
  const move = (x: number, y: number): boolean => {
    if (!active) return false;
    const dx = x - startX;
    const dy = y - startY;

    if (!swiping) {
      if (Math.abs(dx) > SWIPE_START_PX && Math.abs(dx) > Math.abs(dy) * DIRECTION_LOCK) {
        if (actionCount === 0) {
          active = false;
          clearLongPress();
          return false;
        }
        swiping = true;
        clearLongPress();
        body.classList.add("is-dragging");
        if (openRow && openRow !== row) closeRow(openRow);
      } else if (Math.abs(dy) > LONG_PRESS_CANCEL_PX) {
        active = false;
        clearLongPress();
        return false;
      }
      if (!swiping) return false;
    }

    let next = baseX + dx;
    if (next > 0) {
      next = Math.min(next * DAMPING, 16);
    } else if (next < -max) {
      next = -max - Math.min((-max - next) * DAMPING, OVERDRAG_MAX_PX);
    }
    body.style.transform = `translateX(${next}px)`;
    return true;
  };

  const finish = () => {
    clearLongPress();
    if (!active) return;
    active = false;
    body.classList.remove("is-dragging");
    if (!swiping) return;
    swiping = false;

    const current = readTranslateX(body);
    const shouldOpen = current < -max * OPEN_RATIO;
    body.style.transform = shouldOpen ? `translateX(${-max}px)` : "translateX(0)";
    row.dataset.iosOpen = shouldOpen ? "1" : "0";
    if (shouldOpen) {
      openRow = row;
      haptic(6);
    } else if (openRow === row) {
      openRow = null;
    }
    // 滑动结束后短暂抑制误触点击（进号 / 进群）
    suppressUntil.set(row, Date.now() + CLICK_SUPPRESS_MS);
  };

  const tapTarget = (target: EventTarget | null): boolean => {
    const el = target as HTMLElement | null;
    return Boolean(el?.closest(INTERACTIVE_SKIP));
  };

  /* ---------------- pointer 通道 ---------------- */
  const onPointerDown = (ev: PointerEvent) => {
    if (source === "touch") return;
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    if (tapTarget(ev.target)) return;
    source = "pointer";
    if (!begin(ev.clientX, ev.clientY)) source = null;
  };

  const onPointerMove = (ev: PointerEvent) => {
    if (source !== "pointer") return;
    move(ev.clientX, ev.clientY);
  };

  const onPointerUp = () => {
    if (source !== "pointer") return;
    source = null;
    finish();
  };

  /* ---------------- touch 通道（Android WebView 兜底） ---------------- */
  const touchPoint = (ev: TouchEvent): Touch | null =>
    ev.touches[0] ?? ev.changedTouches[0] ?? null;

  const onTouchStart = (ev: TouchEvent) => {
    if (source === "pointer") return;
    if (tapTarget(ev.target)) return;
    const point = touchPoint(ev);
    if (!point) return;
    source = "touch";
    if (!begin(point.clientX, point.clientY)) source = null;
  };

  const onTouchMove = (ev: TouchEvent) => {
    if (source !== "touch") return;
    const point = touchPoint(ev);
    if (!point) return;
    if (move(point.clientX, point.clientY) && ev.cancelable) {
      // 确认是横滑后接管手势，同时挡掉浏览器合成的点击
      ev.preventDefault();
    }
  };

  const onTouchEnd = () => {
    if (source !== "touch") return;
    source = null;
    finish();
  };

  row.addEventListener("pointerdown", onPointerDown, { passive: true });
  row.addEventListener("pointermove", onPointerMove, { passive: true });
  row.addEventListener("pointerup", onPointerUp, { passive: true });
  row.addEventListener("pointercancel", onPointerUp, { passive: true });
  row.addEventListener("touchstart", onTouchStart, { passive: true });
  row.addEventListener("touchmove", onTouchMove, { passive: false });
  row.addEventListener("touchend", onTouchEnd, { passive: true });
  row.addEventListener("touchcancel", onTouchEnd, { passive: true });
}

/* ------------------------------------------------------------ 增强挂载 */

function enhanceRow(row: HTMLElement): void {
  if (row.dataset.iosRow === "1") return;
  if (!row.closest(".mobile-shell")) return;
  // 已经被别的行包进 body 里的节点不要再包一次
  if (row.parentElement?.closest(".ios-swipe-body")) return;

  let kind: RowKind;
  if (row.classList.contains("account-row")) kind = "account";
  else if (row.hasAttribute("data-select-group-id")) kind = "group";
  else if (row.hasAttribute("data-switch-uuid")) kind = "chat";
  else return;

  row.dataset.iosRow = "1";
  row.dataset.iosKind = kind;
  row.classList.add("ios-swipe-host");

  const defs = swipeActionDefs(row, kind);

  const body = document.createElement("div");
  body.className = "ios-swipe-body";
  while (row.firstChild) body.appendChild(row.firstChild);

  const actions = document.createElement("div");
  actions.className = "ios-swipe-actions";
  for (const def of defs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = def.className;
    btn.textContent = def.label;
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      closeRow(row);
      if (def.run) def.run(row);
      else if (def.selector) clickExisting(row, def.selector);
    });
    actions.appendChild(btn);
  }

  row.appendChild(actions);
  row.appendChild(body);

  // iOS 风格：行尾只留一个「⋯」，其它操作收进长按动作表 / 左滑
  const ops = row.querySelector<HTMLElement>(".row-ops");
  if (ops && !ops.querySelector(".ios-more-btn")) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "action-icon-btn ios-more-btn";
    more.setAttribute("aria-label", "更多操作");
    more.textContent = "⋯";
    more.addEventListener("click", (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      openRowSheet(row);
    });
    ops.prepend(more);
  }

  installRowGestures(row, body, defs.length);
}

/* ------------------------------------------------------------ 下拉刷新 */

function ensurePullIndicator(scroller: HTMLElement): HTMLElement {
  const existing = scroller.querySelector<HTMLElement>(".ios-pull-indicator");
  if (existing) return existing;
  const el = document.createElement("div");
  el.className = "ios-pull-indicator";
  el.innerHTML = '<span class="ios-pull-spinner"></span><span>松开刷新额度</span>';
  scroller.prepend(el);
  return el;
}

function installPullToRefresh(scroller: HTMLElement): void {
  if (scroller.dataset.iosPull === "1") return;
  scroller.dataset.iosPull = "1";
  const indicator = ensurePullIndicator(scroller);

  let startX = 0;
  let startY = 0;
  let pulling = false;
  let distance = 0;

  scroller.addEventListener(
    "pointerdown",
    (ev: PointerEvent) => {
      if (scroller.scrollTop > 0) return;
      startX = ev.clientX;
      startY = ev.clientY;
      pulling = true;
      distance = 0;
    },
    { passive: true }
  );

  scroller.addEventListener(
    "pointermove",
    (ev: PointerEvent) => {
      if (!pulling) return;
      if (scroller.scrollTop > 0) {
        pulling = false;
        indicator.classList.remove("active");
        return;
      }
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      // 横滑优先：交给行手势，取消下拉
      if (Math.abs(dx) > Math.abs(dy) * DIRECTION_LOCK && Math.abs(dx) > SWIPE_START_PX) {
        pulling = false;
        indicator.classList.remove("active");
        return;
      }
      distance = dy;
      if (distance > 20) indicator.classList.add("active");
    },
    { passive: true }
  );

  const finish = () => {
    if (!pulling) return;
    pulling = false;
    const shouldRefresh = distance > 70;
    distance = 0;
    if (!shouldRefresh) {
      indicator.classList.remove("active");
      return;
    }
    indicator.classList.add("active");
    void invoke("trigger_quota_sync")
      .then(() => showToast("已触发额度同步"))
      .catch(() => showToast("同步失败，请稍后重试"))
      .finally(() => window.setTimeout(() => indicator.classList.remove("active"), 600));
  };

  scroller.addEventListener("pointerup", finish, { passive: true });
  scroller.addEventListener("pointercancel", finish, { passive: true });
}

/* ------------------------------------------------------------ 入口 */

function enhanceAll(): void {
  if (!isMobileShell()) return;
  if (openRow && !document.contains(openRow)) openRow = null;

  document
    .querySelectorAll<HTMLElement>(
      ".mobile-shell .account-row, .mobile-shell [data-select-group-id], .mobile-shell [data-switch-uuid]"
    )
    .forEach((row) => enhanceRow(row));

  document
    .querySelectorAll<HTMLElement>(".mobile-im-scroll")
    .forEach((el) => installPullToRefresh(el));
}

export function installIosGestures(): void {
  let scheduled = 0;
  const schedule = () => {
    if (scheduled) return;
    scheduled = window.requestAnimationFrame(() => {
      scheduled = 0;
      enhanceAll();
    });
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });
  schedule();

  // 点击抑制放在 document 捕获阶段：保证先于 main.ts 挂在行上的切号/进群监听
  document.addEventListener(
    "click",
    (ev) => {
      if (bypassClick) return;
      const target = ev.target as HTMLElement | null;
      const row = target?.closest<HTMLElement>(".ios-swipe-host");
      if (!row) return;
      // 左滑动作块 / 「⋯」有自己的 click 处理
      if (target?.closest(".ios-swipe-actions, .ios-more-btn")) return;
      const until = suppressUntil.get(row) ?? 0;
      if (Date.now() < until) {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      if (row.dataset.iosOpen === "1") {
        // 已滑出操作时点正文先收起，不切号
        ev.preventDefault();
        ev.stopPropagation();
        closeRow(row);
      }
    },
    true
  );

  document.addEventListener("keydown", (ev) => {
    if (ev.key !== "Escape") return;
    closeActionSheet();
    if (openRow) closeRow(openRow);
  });
}
