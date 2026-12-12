/**
 * ios-gestures.ts — iOS 交互层（左滑操作 / 长按动作表 / 下拉刷新）
 *
 * 设计原则：
 * 1. 完全不改业务逻辑，所有动作都是「程序化点击已有按钮」；
 * 2. 用 MutationObserver 跟随 render() 的整树重绘，重绘后自动重新挂载；
 * 3. 只在触摸/指针设备（移动端外壳）上生效，桌面端完全不动。
 */
import { invoke } from "@tauri-apps/api/core";

const SWIPE_ACTION_W = 76;
const LONG_PRESS_MS = 480;
const SWIPE_START_PX = 10;
const SWIPE_OPEN_PX = 60;

type RowAction = {
  key: string;
  label: string;
  hint?: string;
  destructive?: boolean;
  selector: string;
  pick?: (row: HTMLElement) => HTMLElement | null;
};

function pick(row: HTMLElement, selector: string): HTMLElement | null {
  return row.querySelector<HTMLElement>(selector);
}

const ROW_ACTIONS: RowAction[] = [
  {
    key: "lightweight",
    label: "轻量单聊",
    hint: "省内存",
    selector: "[data-toggle-lightweight-uuid]",
  },
  {
    key: "copy-cookie",
    label: "复制 Cookie",
    selector: "[data-copy-cookie-uuid]",
  },
  {
    key: "reload",
    label: "强制刷新页面",
    selector: "[data-reload-uuid]",
  },
  {
    key: "move-up",
    label: "上移",
    selector: '[data-move-uuid][data-move-dir="up"]',
  },
  {
    key: "move-down",
    label: "下移",
    selector: '[data-move-uuid][data-move-dir="down"]',
  },
  {
    key: "rename",
    label: "账号设置",
    selector: "[data-rename-uuid]",
  },
  {
    key: "remove",
    label: "从本机移除",
    destructive: true,
    selector: "[data-remove-uuid]",
  },
];

let sheetEl: HTMLElement | null = null;
let toastEl: HTMLElement | null = null;

function isMobileShell(): boolean {
  return Boolean(document.querySelector(".mobile-shell"));
}

function showToast(text: string, ms = 1600): void {
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.className = "ios-toast";
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = text;
  requestAnimationFrame(() => toastEl?.classList.add("show"));
  window.setTimeout(() => toastEl?.classList.remove("show"), ms);
}

function closeSheet(): void {
  if (!sheetEl) return;
  const el = sheetEl;
  sheetEl = null;
  el.classList.add("is-closing");
  window.setTimeout(() => el.remove(), 170);
}

function openSheet(row: HTMLElement): void {
  closeSheet();
  const body = row.querySelector<HTMLElement>(".ios-swipe-body") ?? row;
  const alias =
    body.querySelector(".account-alias")?.textContent?.trim() || "账号";
  const available = ROW_ACTIONS.filter((action) => pick(body, action.selector));
  if (available.length === 0) return;

  const backdrop = document.createElement("div");
  backdrop.className = "ios-sheet-backdrop";

  const sheet = document.createElement("div");
  sheet.className = "ios-sheet";

  const title = document.createElement("div");
  title.className = "ios-sheet-title";
  title.textContent = alias;
  sheet.appendChild(title);

  for (const action of available) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `ios-sheet-item${action.destructive ? " is-destructive" : ""}`;
    const label = document.createElement("span");
    label.textContent = action.label;
    btn.appendChild(label);
    if (action.hint) {
      const hint = document.createElement("span");
      hint.className = "ios-sheet-hint";
      hint.textContent = action.hint;
      btn.appendChild(hint);
    }
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const target = pick(body, action.selector);
      closeSheet();
      target?.click();
    });
    sheet.appendChild(btn);
  }

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "ios-sheet-cancel";
  cancel.textContent = "取消";
  cancel.addEventListener("click", () => closeSheet());

  backdrop.appendChild(sheet);
  backdrop.appendChild(cancel);
  backdrop.addEventListener("click", (ev) => {
    if (ev.target === backdrop) closeSheet();
  });

  document.body.appendChild(backdrop);
  sheetEl = backdrop;
}

function swipeButton(label: string, cls: string, onClick: () => void): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = cls;
  btn.textContent = label;
  btn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    onClick();
  });
  return btn;
}

function enhanceAccountRow(row: HTMLElement): void {
  if (row.dataset.iosRow === "1") return;
  if (!row.querySelector(".account-header")) return;
  row.dataset.iosRow = "1";
  row.classList.add("ios-swipe-host");

  const body = document.createElement("div");
  body.className = "ios-swipe-body";
  while (row.firstChild) body.appendChild(row.firstChild);

  const actions = document.createElement("div");
  actions.className = "ios-swipe-actions";

  const renameBtn = pick(body, "[data-rename-uuid]");
  if (renameBtn) {
    actions.appendChild(
      swipeButton("编辑", "ios-swipe-edit", () => {
        closeRow(row);
        renameBtn.click();
      })
    );
  }
  const removeBtn = pick(body, "[data-remove-uuid]");
  if (removeBtn) {
    actions.appendChild(
      swipeButton("删除", "ios-swipe-delete", () => {
        closeRow(row);
        removeBtn.click();
      })
    );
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
      openSheet(row);
    });
    ops.prepend(more);
  }

  if (actions.childElementCount === 0) {
    // 没有可用操作时不做滑动，只保留长按
    body.style.transform = "";
  }

  installRowGestures(row, body, actions.childElementCount);
}

function closeRow(row: HTMLElement): void {
  const body = row.querySelector<HTMLElement>(".ios-swipe-body");
  if (!body) return;
  body.classList.remove("is-dragging");
  body.style.transform = "translateX(0)";
  row.dataset.iosOpen = "0";
}

function installRowGestures(row: HTMLElement, body: HTMLElement, actionCount: number): void {
  let startX = 0;
  let startY = 0;
  let baseX = 0;
  let dragging = false;
  let swiping = false;
  let longPressTimer = 0;
  let suppressClickUntil = 0;

  const cancelLongPress = () => {
    if (longPressTimer) {
      window.clearTimeout(longPressTimer);
      longPressTimer = 0;
    }
  };

  const onDown = (ev: PointerEvent) => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    startX = ev.clientX;
    startY = ev.clientY;
    baseX = row.dataset.iosOpen === "1" ? -SWIPE_ACTION_W * actionCount : 0;
    dragging = true;
    swiping = false;
    cancelLongPress();
    longPressTimer = window.setTimeout(() => {
      if (!dragging || swiping) return;
      dragging = false;
      suppressClickUntil = Date.now() + 400;
      openSheet(row);
    }, LONG_PRESS_MS);
  };

  const onMove = (ev: PointerEvent) => {
    if (!dragging) return;
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;

    if (!swiping) {
      if (Math.abs(dx) > SWIPE_START_PX && Math.abs(dx) > Math.abs(dy) * 1.2) {
        swiping = true;
        cancelLongPress();
        body.classList.add("is-dragging");
      } else if (Math.abs(dy) > SWIPE_START_PX) {
        // 竖向滚动优先，放弃本次手势
        cancelLongPress();
        dragging = false;
        return;
      }
    }

    if (swiping && actionCount > 0) {
      const max = SWIPE_ACTION_W * actionCount;
      const next = Math.max(-max, Math.min(0, baseX + dx));
      body.style.transform = `translateX(${next}px)`;
    }
  };

  const onUp = () => {
    cancelLongPress();
    if (!dragging) return;
    dragging = false;
    body.classList.remove("is-dragging");
    if (!swiping) return;

    const max = SWIPE_ACTION_W * actionCount;
    const current = Number(
      (body.style.transform.match(/translateX\((-?[\d.]+)px\)/) || [])[1] ?? 0
    );
    const open = current < -SWIPE_OPEN_PX * Math.max(1, actionCount / 2);
    body.style.transform = open ? `translateX(${-max}px)` : "translateX(0)";
    row.dataset.iosOpen = open ? "1" : "0";
    suppressClickUntil = Date.now() + 320;
  };

  row.addEventListener("pointerdown", onDown, { passive: true });
  row.addEventListener("pointermove", onMove, { passive: true });
  row.addEventListener("pointerup", onUp, { passive: true });
  row.addEventListener("pointercancel", onUp, { passive: true });
  row.addEventListener(
    "click",
    (ev) => {
      if (Date.now() < suppressClickUntil) {
        ev.preventDefault();
        ev.stopPropagation();
        return;
      }
      if (row.dataset.iosOpen === "1") {
        // 已滑出操作时，点正文先收起而不是切号
        ev.preventDefault();
        ev.stopPropagation();
        closeRow(row);
      }
    },
    true
  );
}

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

  let startY = 0;
  let pulling = false;
  let distance = 0;

  scroller.addEventListener(
    "pointerdown",
    (ev: PointerEvent) => {
      if (scroller.scrollTop > 0) return;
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
      distance = ev.clientY - startY;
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

function enhanceAll(): void {
  if (!isMobileShell()) return;
  document
    .querySelectorAll<HTMLElement>(".account-row")
    .forEach((row) => enhanceAccountRow(row));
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

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closeSheet();
  });
}
