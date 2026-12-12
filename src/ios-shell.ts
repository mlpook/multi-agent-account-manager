/**
 * ios-shell.ts — 外壳行为：大标题滚动收缩 + 点当前页签回顶
 *
 * 只做行为，不做样式：收缩态样式在 src/ios/shell.css 的 .is-collapsed 里。
 */

const COLLAPSE_AT = 24;

function setupHeaderCollapse(scroller: HTMLElement): void {
  if (scroller.dataset.iosHeader === "1") return;
  scroller.dataset.iosHeader = "1";

  let collapsed = false;
  const apply = (next: boolean) => {
    if (next === collapsed) return;
    collapsed = next;
    const header = document.querySelector<HTMLElement>(".mobile-im-header");
    header?.classList.toggle("is-collapsed", next);
    document
      .querySelector<HTMLElement>(".mobile-shell")
      ?.classList.toggle("is-header-collapsed", next);
  };

  scroller.addEventListener(
    "scroll",
    () => apply(scroller.scrollTop > COLLAPSE_AT),
    { passive: true }
  );
  apply(scroller.scrollTop > COLLAPSE_AT);
}

function setupTabScrollToTop(): void {
  if (document.body.dataset.iosTabTop === "1") return;
  document.body.dataset.iosTabTop = "1";
  document.addEventListener(
    "click",
    (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest<HTMLElement>(
        "[data-mobile-tab]"
      );
      if (!btn) return;
      if (!btn.classList.contains("active")) return;
      const scroller = document.querySelector<HTMLElement>(".mobile-im-scroll");
      if (!scroller) return;
      scroller.scrollTo({ top: 0, behavior: "smooth" });
    },
    true
  );
}

function enhance(): void {
  document
    .querySelectorAll<HTMLElement>(".mobile-im-scroll")
    .forEach((el) => setupHeaderCollapse(el));
  setupTabScrollToTop();
}

export function installIosShell(): void {
  let scheduled = 0;
  const schedule = () => {
    if (scheduled) return;
    scheduled = window.requestAnimationFrame(() => {
      scheduled = 0;
      enhance();
    });
  };

  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });
  schedule();
}
