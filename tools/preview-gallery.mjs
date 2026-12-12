#!/usr/bin/env node
/**
 * tools/preview-gallery.mjs — iOS 化前端的截图矩阵 + 控件可达性审计
 *
 * 只读访问已跑着的预览服务器（默认 http://127.0.0.1:1430），不改 src/、不重启 dev server。
 *
 * 实现方式：本机没有 playwright / puppeteer 包，但存在 Playwright 下载的 Chromium
 * 二进制（/root/.cache/ms-playwright/chromium-1255/chrome-linux-arm64/chrome）。
 * 所以脚本自己拉起一个 headless Chromium，用 Node 24 内置的 WebSocket 直连 CDP，
 * 零第三方依赖。
 *
 * 用法：
 *   node tools/preview-gallery.mjs
 *   node tools/preview-gallery.mjs --base=http://127.0.0.1:1430 --port=9600 --headed
 *
 * 产物：
 *   qa/shots/01-messages-light.png … 10-account-longpress-dark.png
 *   qa/index.md     截图索引
 *   qa/controls.md  控件可达性审计（含 RISK 小节）
 *
 * qa/report.md 是人工目视截图后写的结论，不由本脚本生成。
 */

import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir, writeFile, readdir, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const QA_DIR = path.join(ROOT, "qa");
const SHOTS_DIR = path.join(QA_DIR, "shots");

const VIEWPORT = { width: 390, height: 844, deviceScaleFactor: 2 };
const LANG = "zh-CN";
const THEME_KEY = "maam_theme_mode"; // src/main.ts: THEME_STORAGE_KEY

// ---------------------------------------------------------------- cli

const argv = process.argv.slice(2);
function flag(name, fallback) {
  const hit = argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const eq = hit.indexOf("=");
  return eq === -1 ? true : hit.slice(eq + 1);
}
const BASE = String(flag("base", "http://127.0.0.1:1430")).replace(/\/+$/, "");
const FIXED_PORT = Number(flag("port", 0)) || 0;
const HEADED = Boolean(flag("headed", false));

// ---------------------------------------------------------------- utils

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(...args) {
  console.log("[gallery]", ...args);
}

function stamp() {
  const d = new Date();
  const p = (v) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())} (+08)`;
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function mdCell(text, max = 90) {
  const s = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  const cut = s.length > max ? `${s.slice(0, max - 1)}…` : s;
  return cut.replace(/\|/g, "\\|") || "—";
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/root/.cache/ms-playwright/chromium-1255/chrome-linux-arm64/chrome",
    "/root/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux-arm64/chrome-headless-shell",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
  ].filter(Boolean);
  for (const c of candidates) {
    if (c && existsSync(c)) return c;
  }
  throw new Error(
    "找不到 Chromium 可执行文件。请设置 CHROME_PATH，或确认 /root/.cache/ms-playwright/chromium-1255/ 存在。"
  );
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function fetchJson(url, timeoutMs = 1000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** 只检查 HTTP 状态（预览服务器根路径返回 HTML，不能 json 解析） */
async function checkServer(url, timeoutMs = 5000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ac.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

// ---------------------------------------------------------------- CDP
class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.pending = new Map();
    this.nextId = 1;
    this.sessionId = null;
    this.pageErrors = [];
    this.consoleErrors = [];
    this.ws.addEventListener("message", (ev) => this.#onMessage(ev));
    this.ws.addEventListener("error", () => {});
  }

  #onMessage(ev) {
    let msg;
    try {
      msg = JSON.parse(typeof ev.data === "string" ? ev.data : "");
    } catch {
      return;
    }
    if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params?.exceptionDetails;
      this.pageErrors.push(
        (d?.exception?.description || d?.text || "unknown exception").split("\n")[0]
      );
    }
    if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
      this.consoleErrors.push(
        (msg.params.args || [])
          .map((a) => a.value ?? a.description ?? a.type)
          .join(" ")
          .split("\n")[0]
      );
    }
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
      else resolve(msg.result);
    }
  }

  ready(timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      if (this.ws.readyState === WebSocket.OPEN) return resolve();
      const t = setTimeout(() => reject(new Error("CDP WebSocket 连接超时")), timeoutMs);
      this.ws.addEventListener(
        "open",
        () => {
          clearTimeout(t);
          resolve();
        },
        { once: true }
      );
      this.ws.addEventListener(
        "error",
        (e) => {
          clearTimeout(t);
          reject(new Error(`CDP WebSocket 连接失败: ${e?.message ?? e}`));
        },
        { once: true }
      );
    });
  }

  send(method, params = {}, sessionId = this.sessionId) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP 调用超时: ${method}`));
        }
      }, 40000);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

class Page {
  constructor(cdp) {
    this.cdp = cdp;
  }

  send(method, params = {}) {
    return this.cdp.send(method, params);
  }

  async eval(expression) {
    const r = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
      includeCommandLineAPI: false,
    });
    if (r?.exceptionDetails) {
      const desc =
        r.exceptionDetails.exception?.description || r.exceptionDetails.text || "evaluate error";
      throw new Error(String(desc).split("\n")[0]);
    }
    return r?.result?.value;
  }

  async waitFor(expression, { timeout = 20000, interval = 120, label = expression } = {}) {
    const start = Date.now();
    let last = "";
    while (Date.now() - start < timeout) {
      try {
        if (await this.eval(expression)) return true;
      } catch (e) {
        last = e.message;
      }
      await sleep(interval);
    }
    throw new Error(`等待超时（${Math.round((Date.now() - start) / 100) / 10}s）: ${label}${last ? ` · ${last}` : ""}`);
  }

  async click(selector) {
    const ok = await this.eval(
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`
    );
    if (!ok) throw new Error(`点击失败，找不到元素: ${selector}`);
  }

  async screenshot(file) {
    const { data } = await this.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: false,
    });
    const buf = Buffer.from(data, "base64");
    await writeFile(file, buf);
    return buf;
  }
}

// ---------------------------------------------------------------- chrome

async function launchChrome() {
  const bin = findChrome();
  const port = FIXED_PORT || (await freePort());
  const userDataDir = await mkdtempSafe();
  const args = [
    "--headless=new",
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu",
    "--hide-scrollbars",
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--disable-background-networking",
    "--force-color-profile=srgb",
    "--font-render-hinting=none",
    "--disable-lcd-text",
    `--user-data-dir=${userDataDir}`,
    `--remote-debugging-port=${port}`,
    `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
    "about:blank",
  ];
  if (HEADED) {
    args[0] = "--window-size=" + VIEWPORT.width + "," + VIEWPORT.height;
    args.splice(1, 0, `--window-size=${VIEWPORT.width},${VIEWPORT.height + 120}`);
  }
  log("启动 Chromium:", bin);
  const child = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (d) => {
    stderr += String(d);
    if (stderr.length > 8000) stderr = stderr.slice(-8000);
  });
  child.on("exit", (code) => {
    if (code && code !== 0) log("chromium 退出码", code);
  });

  const start = Date.now();
  while (Date.now() - start < 25000) {
    const info = await fetchJson(`http://127.0.0.1:${port}/json/version`);
    if (info?.webSocketDebuggerUrl) {
      return { child, port, userDataDir, wsUrl: info.webSocketDebuggerUrl, bin };
    }
    await sleep(200);
  }
  child.kill("SIGKILL");
  throw new Error(`Chromium 启动超时（端口 ${port}）。stderr 尾部：\n${stderr}`);
}

async function mkdtempSafe() {
  const { mkdtemp } = await import("node:fs/promises");
  return mkdtemp(path.join(os.tmpdir(), "preview-gallery-"));
}

// ---------------------------------------------------------------- 页面操作

async function setupPage(page) {
  await page.send("Page.enable");
  await page.send("Runtime.enable");
  await page.send("Log.enable").catch(() => {});
  await page.send("Emulation.setDeviceMetricsOverride", {
    width: VIEWPORT.width,
    height: VIEWPORT.height,
    deviceScaleFactor: VIEWPORT.deviceScaleFactor,
    mobile: true,
    screenWidth: VIEWPORT.width,
    screenHeight: VIEWPORT.height,
  });
  await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await page.send("Emulation.setUserAgentOverride", {
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36",
    platform: "Linux armv8l",
  });
  await page.send("Page.setDeviceMetricsOverride", {}).catch(() => {});
}

async function loadApp(page, theme) {
  await page.send("Page.navigate", { url: `${BASE}/?platform=android` });
  await page.waitFor("document.readyState === 'complete'", { timeout: 30000, label: "首屏 load" });
  await page.eval(
    `(() => {
      localStorage.setItem('maam_language', ${JSON.stringify(LANG)});
      localStorage.setItem(${JSON.stringify(THEME_KEY)}, ${JSON.stringify(theme)});
      return true;
    })()`
  );
  await page.send("Page.reload", { ignoreCache: false });
  await page.waitFor("document.readyState === 'complete'", { timeout: 30000, label: "reload load" });
  await page.waitFor("!!document.querySelector('.mobile-shell')", {
    timeout: 30000,
    label: ".mobile-shell",
  });
  await page.waitFor("(document.documentElement.dataset.theme || '') !== ''", {
    timeout: 10000,
    label: "dataset.theme",
  });
  const applied = await page.eval("document.documentElement.dataset.theme");
  if (applied !== theme) {
    throw new Error(`主题未生效：期望 ${theme}，实际 ${applied}`);
  }
  await sleep(450);
}

async function gotoTab(page, tab) {
  await page.click(`[data-mobile-tab="${tab}"]`);
  await page.waitFor(`document.querySelector('[data-mobile-tab="${tab}"]').classList.contains('active')`, {
    timeout: 10000,
    label: `tab ${tab} active`,
  });
  await sleep(320);
}

/** 展开 provider:muse 分组（幂等：body 已存在就跳过） */
async function expandMuse(page) {
  await page.waitFor("!!document.querySelector('[data-toggle-qq-group=\"provider:muse\"]')", {
    timeout: 15000,
    label: "muse 分组头",
  });
  const expanded = await page.eval(
    `(() => { const h = document.querySelector('[data-toggle-qq-group="provider:muse"]'); if (!h) return false; const s = h.parentElement; return !!s?.querySelector('.qq-section-body'); })()`
  );
  if (!expanded) {
    await page.click('[data-toggle-qq-group="provider:muse"]');
    await page.waitFor(
      `!!document.querySelector('[data-toggle-qq-group="provider:muse"]').parentElement.querySelector('.qq-section-body')`,
      { timeout: 10000, label: "muse 分组展开" }
    );
  }
  await page.waitFor("!!document.querySelector('.account-row')", {
    timeout: 15000,
    label: ".account-row",
  });
  await sleep(200);
}

/** 第一行账号的可操作坐标（避开行尾按钮） */
async function firstRowPoint(page) {
  return page.eval(`(() => {
    const row = document.querySelector('.account-row');
    if (!row) return null;
    const body = row.querySelector('.ios-swipe-body') || row;
    const r = body.getBoundingClientRect();
    if (r.width < 10 || r.height < 10) return null;
    return {
      x: Math.round(r.left + Math.min(r.width * 0.55, r.width - 40)),
      y: Math.round(r.top + Math.min(Math.max(r.height * 0.28, 18), 60)),
      left: Math.round(r.left), top: Math.round(r.top),
      width: Math.round(r.width), height: Math.round(r.height),
      open: row.dataset.iosOpen || '0',
    };
  })()`);
}

/** CDP 真实鼠标事件：pointerdown → 8 段 pointermove → pointerup */
async function cdpSwipe(page, x, y, dx = -140, steps = 8) {
  await page.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    buttons: 1,
    clickCount: 1,
    pointerType: "mouse",
  });
  for (let i = 1; i <= steps; i += 1) {
    await page.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: Math.round(x + (dx * i) / steps),
      y,
      button: "left",
      buttons: 1,
      pointerType: "mouse",
    });
    await sleep(18);
  }
  await page.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: x + dx,
    y,
    button: "left",
    buttons: 0,
    clickCount: 1,
    pointerType: "mouse",
  });
}

async function cdpLongPress(page, x, y, holdMs = 600) {
  await page.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x,
    y,
    button: "left",
    buttons: 1,
    clickCount: 1,
    pointerType: "mouse",
  });
  await sleep(holdMs);
  await page.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x,
    y,
    button: "left",
    buttons: 0,
    clickCount: 1,
    pointerType: "mouse",
  });
}

/** 兜底：JS 派发 PointerEvent 序列（与 ios-gestures.ts 的阈值对齐） */
async function jsSwipe(page, dx = -140) {
  return page.eval(`(() => {
    const row = document.querySelector('.account-row');
    if (!row) return false;
    const body = row.querySelector('.ios-swipe-body') || row;
    const r = body.getBoundingClientRect();
    const y = r.top + Math.min(Math.max(r.height * 0.28, 18), 60);
    const x0 = r.left + Math.min(r.width * 0.55, r.width - 40);
    const mk = (type, x, buttons) => new PointerEvent(type, {
      bubbles: true, cancelable: true, composed: true,
      pointerId: 1, pointerType: 'touch', isPrimary: true,
      clientX: x, clientY: y, button: 0, buttons,
    });
    row.dispatchEvent(mk('pointerdown', x0, 1));
    for (let i = 1; i <= 8; i += 1) row.dispatchEvent(mk('pointermove', x0 - (${dx} * i) / 8, 1));
    row.dispatchEvent(mk('pointerup', x0 + ${dx}, 0));
    return row.dataset.iosOpen === '1';
  })()`);
}

async function jsLongPress(page) {
  const armed = await page.eval(`(() => {
    const row = document.querySelector('.account-row');
    if (!row) return false;
    window.__qaRow = row;
    const body = row.querySelector('.ios-swipe-body') || row;
    const r = body.getBoundingClientRect();
    const y = r.top + Math.min(Math.max(r.height * 0.28, 18), 60);
    const x = r.left + Math.min(r.width * 0.55, r.width - 40);
    const ev = new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, composed: true,
      pointerId: 1, pointerType: 'touch', isPrimary: true,
      clientX: x, clientY: y, button: 0, buttons: 1,
    });
    row.dispatchEvent(ev);
    return true;
  })()`);
  if (!armed) return false;
  await sleep(650);
  return page.eval(`(() => {
    const row = window.__qaRow;
    const body = row.querySelector('.ios-swipe-body') || row;
    const r = body.getBoundingClientRect();
    const y = r.top + Math.min(Math.max(r.height * 0.28, 18), 60);
    const x = r.left + Math.min(r.width * 0.55, r.width - 40);
    row.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true, cancelable: true, composed: true,
      pointerId: 1, pointerType: 'touch', isPrimary: true,
      clientX: x, clientY: y, button: 0, buttons: 0,
    }));
    return !!document.querySelector('.ios-sheet');
  })()`);
}

async function ensureRowOpen(page) {
  const state = await page.eval(
    `(() => { const r = document.querySelector('.account-row'); return r ? (r.dataset.iosOpen || '0') : null; })()`
  );
  return state === "1";
}

async function ensureSheetOpen(page) {
  return page.eval("!!document.querySelector('.ios-sheet')");
}

// ---------------------------------------------------------------- 审计（页内）

const AUDIT_FN = function auditPage(label) {
  // 非渲染节点：<style data-vite-dev-id>、脚本、meta 也会带 data-*，但不是控件
  const SKIP = /^(STYLE|SCRIPT|LINK|META|TITLE|HEAD|TEMPLATE|NOSCRIPT|BR|HTML|BODY)$/;
  const kebab = (s) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
  // 选择器里优先用「这个按钮是干什么的」那个 key，而不是 data-provider-id 这类通用键
  const KEY_PRIORITY = [
    "renameUuid", "removeUuid", "toggleLightweightUuid", "copyCookieUuid", "moveUuid",
    "reloadUuid", "editGroupId", "deleteGroupId", "selectGroupId", "toggleQqGroup",
    "mobileTab", "quickAddProvider", "deleteCustomProvider", "moveGroupId",
    "moveProviderId", "moveDir", "mobileExtChatId", "switchUuid", "providerId",
  ];
  const seg = (el) => {
    if (el.id) return `#${el.id}`;
    const keys = Object.keys(el.dataset || {}).filter((k) => {
      const v = el.dataset[k];
      return v != null && v !== "" && String(v).length <= 48;
    });
    if (keys.length) {
      const preferred = KEY_PRIORITY.find((k) => keys.includes(k));
      const k = preferred || keys[0];
      return `${el.tagName.toLowerCase()}[data-${kebab(k)}="${el.dataset[k]}"]`;
    }
    const cls = Array.from(el.classList || [])
      .filter((c) => c && !c.startsWith("is-"))
      .slice(0, 2)
      .join(".");
    return cls ? `${el.tagName.toLowerCase()}.${cls}` : el.tagName.toLowerCase();
  };
  const cssPath = (el) => {
    const parts = [seg(el)];
    let cur = el.parentElement;
    let depth = 0;
    while (cur && cur !== document.body && depth < 2) {
      parts.unshift(seg(cur));
      cur = cur.parentElement;
      depth += 1;
    }
    return parts.join(" > ");
  };
  const isInteractive = (el) => {
    const tag = el.tagName;
    if (/^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(tag)) return true;
    if (el.getAttribute("role") === "button") return true;
    if (el.getAttribute("onclick")) return true;
    try {
      if (getComputedStyle(el).cursor === "pointer") return true;
    } catch {}
    return false;
  };
  const clippedBy = (el) => {
    const r = el.getBoundingClientRect();
    let cur = el.parentElement;
    let hit = "";
    while (cur && cur !== document.documentElement) {
      const cs = getComputedStyle(cur);
      const ov = `${cs.overflow} ${cs.overflowX} ${cs.overflowY}`;
      if (/(hidden|auto|scroll|clip)/.test(ov)) {
        const cr = cur.getBoundingClientRect();
        const toler = 1;
        if (
          r.bottom > cr.bottom + toler ||
          r.top < cr.top - toler ||
          r.right > cr.right + toler ||
          r.left < cr.left - toler
        ) {
          hit = `${seg(cur)}(${ov.split(" ").find((v) => /hidden|auto|scroll|clip/.test(v)) || "overflow"})`;
          break;
        }
      }
      cur = cur.parentElement;
    }
    return hit;
  };
  const alternative = (el) => {
    const sheetItem = el.closest(".ios-sheet-item, .ios-sheet-cancel");
    if (sheetItem) return "动作表项（打开动作表后可见）";
    const row = el.closest(".account-row");
    if (row) {
      const hasMore = !!row.querySelector(".ios-more-btn");
      const inBody = !!el.closest(".ios-swipe-body");
      if (inBody && hasMore) return "长按动作表 / 左滑 / ⋯ 按钮";
      if (inBody) return "左滑动作块";
    }
    const swipeActions = el.closest(".ios-swipe-actions");
    if (swipeActions) return "左滑动作块";
    const nav = el.closest(".mobile-bottom-nav");
    if (nav) return "底栏页签（固定可见）";
    return "";
  };

  const items = [];
  const seen = new Set();
  const nodes = document.querySelectorAll("*");
  for (const el of nodes) {
    if (SKIP.test(el.tagName)) continue;
    const keys = Object.keys(el.dataset || {});
    const interactive = isInteractive(el);
    if (keys.length === 0 && !interactive) continue;
    if (keys.length === 0 && !/^(BUTTON|A)$/.test(el.tagName)) continue;
    const sel = cssPath(el);
    const sig = `${sel}::${(el.textContent || "").trim().slice(0, 24)}`;
    if (seen.has(sig)) continue;
    seen.add(sig);

    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    // blocking = 真的被 CSS 藏起来；soft = 只是不在这一屏（可滚动/被固定层压住）
    const blocking = [];
    const soft = [];
    if (cs.display === "none") blocking.push("display:none");
    if (cs.visibility === "hidden" || cs.visibility === "collapse") blocking.push("visibility:hidden");
    if (parseFloat(cs.opacity || "1") < 0.05) blocking.push("opacity:0");
    if (rect.width < 1 || rect.height < 1 || el.getClientRects().length === 0) blocking.push("零尺寸");
    if (cs.pointerEvents === "none") blocking.push("pointer-events:none");
    const inViewport =
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < window.innerHeight &&
      rect.left < window.innerWidth;
    if (rect.width > 0 && rect.height > 0 && !inViewport) soft.push("视口外");
    const clip = clippedBy(el);
    if (clip) soft.push(`被裁切:${clip}`);
    if (inViewport && rect.width >= 1 && rect.height >= 1) {
      const cx = Math.min(Math.max(rect.left + rect.width / 2, 0), window.innerWidth - 1);
      const cy = Math.min(Math.max(rect.top + rect.height / 2, 0), window.innerHeight - 1);
      const top = document.elementFromPoint(cx, cy);
      if (!top) soft.push("被遮挡");
      else if (!(top === el || el.contains(top) || top.contains(el))) {
        soft.push(`被遮挡:${seg(top)}`);
      }
    }
    const reason = [...blocking, ...soft];
    const visible = reason.length === 0;
    const reachable = blocking.length === 0;
    const alt = alternative(el);
    items.push({
      page: label,
      selector: sel,
      tag: el.tagName.toLowerCase(),
      text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60),
      dataKeys: keys,
      rect: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      },
      visible,
      reachable,
      blocking,
      soft,
      reason,
      alt,
      risk: blocking.length > 0 && !alt,
    });
  }

  // 行尾操作：被隐藏但仍有「⋯」的行内原按钮单独记录
  const opsReport = [];
  for (const row of document.querySelectorAll(".account-row")) {
    const ops = row.querySelector(".row-ops");
    if (!ops) continue;
    const children = Array.from(ops.querySelectorAll("[data-rename-uuid],[data-remove-uuid],[data-toggle-lightweight-uuid],[data-copy-cookie-uuid],[data-move-uuid],[data-reload-uuid]"));
    const hasMore = !!ops.querySelector(".ios-more-btn");
    opsReport.push({
      alias: (row.querySelector(".account-alias")?.textContent || "").trim(),
      hasMore,
      count: children.length,
      opsRect: (() => {
        const r = ops.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height) };
      })(),
    });
  }

  return {
    label,
    url: location.href,
    viewport: { w: window.innerWidth, h: window.innerHeight },
    theme: document.documentElement.dataset.theme || "",
    scrollHeight: document.documentElement.scrollHeight,
    items,
    opsReport,
  };
};

// ---------------------------------------------------------------- 主流程

async function main() {
  const started = Date.now();
  await mkdir(SHOTS_DIR, { recursive: true });
  // 清理旧截图，保证可重复执行
  for (const f of await readdir(SHOTS_DIR).catch(() => [])) {
    if (/\.png$/i.test(f)) await rm(path.join(SHOTS_DIR, f), { force: true });
  }

  const reachable = await checkServer(`${BASE}/`);
  if (!reachable) {
    throw new Error(`预览服务器不可用：${BASE}（不要重启它，先确认 1430 端口在跑）`);
  }

  let chrome;
  try {
    chrome = await launchChrome();
    const cdp = new Cdp(chrome.wsUrl);
    await cdp.ready();
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    cdp.sessionId = sessionId;
    const page = new Page(cdp);
    await setupPage(page);

    const shots = [];

    async function capture(name, meta) {
      const file = path.join(SHOTS_DIR, `${pad2(shots.length + 1)}-${name}.png`);
      const buf = await page.screenshot(file);
      const st = await stat(file);
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      shots.push({ file: path.relative(ROOT, file), name, w, h, bytes: st.size, ...meta });
      log(`✓ ${path.basename(file)} ${w}×${h} ${(st.size / 1024).toFixed(0)}KB ${meta.state}${meta.gesture ? ` [${meta.gesture}]` : ""}`);
      return file;
    }

    const MATRIX = [
      { name: "messages-light", tab: "messages", theme: "light", mode: "plain", label: "消息页", state: "默认" },
      { name: "messages-dark", tab: "messages", theme: "dark", mode: "plain", label: "消息页", state: "默认" },
      { name: "contacts-light", tab: "contacts", theme: "light", mode: "plain", label: "联系人页", state: "Muse 组展开" },
      { name: "contacts-dark", tab: "contacts", theme: "dark", mode: "plain", label: "联系人页", state: "Muse 组展开" },
      { name: "me-light", tab: "me", theme: "light", mode: "plain", label: "我页", state: "默认" },
      { name: "me-dark", tab: "me", theme: "dark", mode: "plain", label: "我页", state: "默认" },
      { name: "account-swipe-light", tab: "contacts", theme: "light", mode: "swipe", label: "联系人页", state: "账号行左滑展开" },
      { name: "account-swipe-dark", tab: "contacts", theme: "dark", mode: "swipe", label: "联系人页", state: "账号行左滑展开" },
      { name: "account-longpress-light", tab: "contacts", theme: "light", mode: "longpress", label: "联系人页", state: "账号行长按动作表" },
      { name: "account-longpress-dark", tab: "contacts", theme: "dark", mode: "longpress", label: "联系人页", state: "账号行长按动作表" },
    ];

    let auditContacts = null;
    let auditMe = null;
    const warnings = [];

    for (const step of MATRIX) {
      await loadApp(page, step.theme);
      await gotoTab(page, step.tab);
      if (step.tab === "contacts") await expandMuse(page);

      let gesture = null;
      if (step.mode === "swipe") {
        let pt = await firstRowPoint(page);
        if (!pt) throw new Error("找不到账号行坐标，无法模拟左滑");
        await cdpSwipe(page, pt.x, pt.y, -140);
        await sleep(420);
        if (!(await ensureRowOpen(page))) {
          warnings.push(`${step.name}: CDP 事件未触发左滑，已回退到 JS PointerEvent`);
          const ok = await jsSwipe(page, -140);
          await sleep(300);
          gesture = ok ? "js-pointer" : "js-pointer(fail)";
          if (!ok) warnings.push(`${step.name}: 左滑兜底也失败，截图可能仍是闭合态`);
        } else {
          gesture = "cdp-input";
        }
        const still = await ensureRowOpen(page);
        if (!still) warnings.push(`${step.name}: 截图时账号行未处于展开态`);
      }

      if (step.mode === "longpress") {
        const pt = await firstRowPoint(page);
        if (!pt) throw new Error("找不到账号行坐标，无法模拟长按");
        await cdpLongPress(page, pt.x, pt.y, 600);
        await sleep(420);
        if (!(await ensureSheetOpen(page))) {
          warnings.push(`${step.name}: CDP 长按未打开动作表，已回退到 JS PointerEvent`);
          const ok = await jsLongPress(page);
          await sleep(320);
          gesture = ok ? "js-pointer" : "js-pointer(fail)";
          if (!ok) warnings.push(`${step.name}: 长按兜底也失败，截图可能没有动作表`);
        } else {
          gesture = "cdp-input";
        }
      }

      await capture(step.name, {
        pageLabel: step.label,
        theme: step.theme,
        tab: step.tab,
        state: step.state,
        gesture,
      });
    }

    // 审计：联系人页 + 我页（浅色）
    await loadApp(page, "light");
    await gotoTab(page, "contacts");
    await expandMuse(page);
    auditContacts = await page.eval(`(${AUDIT_FN.toString()})(${JSON.stringify("联系人页 / contacts")})`);

    await loadApp(page, "light");
    await gotoTab(page, "me");
    auditMe = await page.eval(`(${AUDIT_FN.toString()})(${JSON.stringify("我页 / me")})`);

    // 文案/主题字段补齐
    for (const s of shots) {
      s.themeLabel = s.theme === "dark" ? "暗色" : "浅色";
      s.url = `${BASE}/?platform=android`;
    }

    await writeIndex({ shots, warnings, cdp, elapsed: Date.now() - started });
    await writeControls({ auditContacts, auditMe, cdp });

    const risks = [...auditContacts.items, ...auditMe.items].filter((i) => i.risk);
    const summary = {
      shots: shots.length,
      risk: risks.length,
      warnings,
      pageErrors: cdp.pageErrors.length,
      consoleErrors: cdp.consoleErrors.length,
      out: { index: "qa/index.md", controls: "qa/controls.md", shots: "qa/shots/" },
    };
    log("SUMMARY_JSON " + JSON.stringify(summary));
    console.log("");
    console.log(`  ✓ 截图 ${shots.length} 张 → qa/shots/`);
    console.log(`  ✓ 索引 → qa/index.md`);
    console.log(`  ✓ 控件审计 → qa/controls.md（RISK ${risks.length} 项）`);
    if (warnings.length) {
      console.log("");
      console.log("  ⚠ 警告：");
      for (const w of warnings) console.log("    - " + w);
    }
    console.log("");

    cdp.close();
    return summary;
  } finally {
    if (chrome?.child) {
      try {
        chrome.child.kill("SIGKILL");
      } catch {}
    }
    if (chrome?.userDataDir) {
      await rm(chrome.userDataDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

// ---------------------------------------------------------------- 文档生成

async function writeIndex({ shots, warnings, cdp, elapsed }) {
  const lines = [];
  lines.push("# 预览截图索引");
  lines.push("");
  lines.push(
    `由 \`node tools/preview-gallery.mjs\` 生成 · ${stamp()} · 耗时 ${(elapsed / 1000).toFixed(1)}s`
  );
  lines.push("");
  lines.push(
    `- 预览地址：\`http://127.0.0.1:1430/?platform=android\`（只读访问，未重启 dev server）`
  );
  lines.push(`- 视口：\`390×844\`，DPR 2 → 实际输出 780×1688；语言 \`zh-CN\``);
  lines.push(`- 主题 key：\`localStorage.${THEME_KEY}\`（\`light\`/\`dark\`），生效于 \`<html data-theme>\``);
  lines.push(`- 手势：左滑 \`pointerdown → pointermove×8(-140px) → pointerup\`；长按 \`pointerdown → 600ms → pointerup\`（长按阈值 480ms 见 src/ios-gestures.ts）`);
  lines.push("");
  lines.push("| # | 文件 | 页面 | 主题 | 状态 | 尺寸 | 大小 | 手势通道 |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const s of shots) {
    const n = s.name.split("-")[0];
    lines.push(
      `| ${s.file.match(/(\d+)-/)?.[1] ?? n} | [\`${path.basename(s.file)}\`](shots/${path.basename(s.file)}) | ${mdCell(s.pageLabel, 24)} | ${s.themeLabel} | ${mdCell(s.state, 28)} | ${s.w}×${s.h} | ${(s.bytes / 1024).toFixed(0)} KB | ${s.gesture ?? "—"} |`
    );
  }
  lines.push("");
  lines.push("## 覆盖矩阵");
  lines.push("");
  lines.push("| 页面 | 浅色 | 暗色 |");
  lines.push("| --- | --- | --- |");
  const byPage = [
    ["消息", "messages"],
    ["联系人", "contacts"],
    ["我", "me"],
  ];
  for (const [label, tab] of byPage) {
    const l = shots.find((s) => s.tab === tab && s.theme === "light" && !s.gesture);
    const d = shots.find((s) => s.tab === tab && s.theme === "dark" && !s.gesture);
    lines.push(
      `| ${label} | ${l ? "✓" : "—"} | ${d ? "✓" : "—"} |`
    );
  }
  lines.push("");
  lines.push("## 状态态");
  lines.push("");
  for (const s of shots.filter((x) => x.gesture)) {
    lines.push(`- [\`${path.basename(s.file)}\`](shots/${path.basename(s.file)}) — ${s.state}（${s.themeLabel}，手势通道 \`${s.gesture}\`）`);
  }
  lines.push("");

  if (warnings.length) {
    lines.push("## 运行警告");
    lines.push("");
    for (const w of warnings) lines.push(`- ⚠ ${w}`);
    lines.push("");
  }

  const errs = [...new Set([...cdp.pageErrors, ...cdp.consoleErrors])].slice(0, 30);
  lines.push("## 运行时异常");
  lines.push("");
  if (errs.length === 0) {
    lines.push("无 `Runtime.exceptionThrown` / `console.error`。");
  } else {
    lines.push("| # | 信息 |");
    lines.push("| --- | --- |");
    errs.forEach((e, i) => lines.push(`| ${i + 1} | ${mdCell(e, 160)} |`));
  }
  lines.push("");
  lines.push("> 截图只反映一屏静态画面；滚动、键盘、`env(safe-area-inset-*)` 真实值无法在此环境验证。");
  lines.push("");
  await writeFile(path.join(QA_DIR, "index.md"), lines.join("\n"), "utf8");
}

function visibleTable(items) {
  const rows = [];
  rows.push("| 选择器 | 文案 | 位置/尺寸 | 状态 |");
  rows.push("| --- | --- | --- | --- |");
  for (const i of items) {
    rows.push(
      `| \`${mdCell(i.selector, 80)}\` | ${mdCell(i.text, 36)} | ${i.rect.x},${i.rect.y} · ${i.rect.w}×${i.rect.h} | 可见 |`
    );
  }
  return rows;
}

function hiddenTable(items) {
  const rows = [];
  rows.push("| 选择器 | 文案 | 隐藏原因 | 替代入口 |");
  rows.push("| --- | --- | --- | --- |");
  for (const i of items) {
    rows.push(
      `| \`${mdCell(i.selector, 80)}\` | ${mdCell(i.text, 30)} | ${mdCell(i.blocking.join("; "), 46)} | ${mdCell(i.alt, 40)} |`
    );
  }
  return rows;
}

async function writeControls({ auditContacts, auditMe, cdp }) {
  const all = [...auditContacts.items, ...auditMe.items];
  const visible = all.filter((i) => i.visible);
  const scrollOnly = all.filter((i) => i.reachable && !i.visible);
  const hiddenAlt = all.filter((i) => !i.reachable && i.alt);
  const risk = all.filter((i) => i.risk);
  const dataOnly = all.filter((i) => i.dataKeys.length > 0);

  const lines = [];
  lines.push("# 控件可达性审计");
  lines.push("");
  lines.push(
    `由 \`node tools/preview-gallery.mjs\` 生成 · ${stamp()} · 视口 390×844 · 语言 zh-CN`
  );
  lines.push("");
  lines.push("## 判定方法");
  lines.push("");
  lines.push("每个元素在页面内一次性采样，`可见` 需要**同时**满足：");
  lines.push("");
  lines.push("1. `getComputedStyle` 的 `display !== none`、`visibility !== hidden/collapse`、`opacity > 0.05`；");
  lines.push("2. `getBoundingClientRect()` 宽高 ≥ 1px 且 `getClientRects().length > 0`（排除零尺寸）；");
  lines.push("3. 矩形与视口相交（排除整块在屏外）；");
  lines.push("4. 不被任意祖先 `overflow: hidden/auto/scroll/clip` 裁掉；");
  lines.push("5. `document.elementFromPoint(中心点)` 命中自身、自身后代或自身祖先（排除被遮罩/浮层盖住）。");
  lines.push("");
  lines.push(
    "两个维度分开统计，避免把「在下一屏」误判成「被隐藏」："
  );
  lines.push("");
  lines.push("- **blocking**（真隐藏）：`display:none` / `visibility:hidden` / `opacity:0` / 零尺寸 / `pointer-events:none`；");
  lines.push("- **soft**（只是不在这一屏）：视口外、被滚动容器裁切、被固定层（底栏 / 遮罩）压住 —— 滚一下或关掉浮层就能到。");
  lines.push("");
  lines.push("`RISK` = 存在 **blocking** 且找不到替代入口（无 `⋯` 按钮、不在 `.ios-sheet` 动作表内、不在 `左滑动作块` 里、不是固定底栏）。");
  lines.push("");
  lines.push("## 汇总");
  lines.push("");
  lines.push("| 指标 | 数量 |");
  lines.push("| --- | --- |");
  lines.push(`| 采样元素（含 data-* 的可点元素 + 无 data 的 button/a） | ${all.length} |`);
  lines.push(`| 其中带 data-* 的 | ${dataOnly.length} |`);
  lines.push(`| 完全可见（当前屏） | ${visible.length} |`);
  lines.push(`| 仅需滚动 / 关浮层即达（soft） | ${scrollOnly.length} |`);
  lines.push(`| 被 CSS 隐藏但有替代入口 | ${hiddenAlt.length} |`);
  lines.push(`| **RISK（被隐藏且无替代入口）** | **${risk.length}** |`);
  lines.push(`| 运行时异常 | ${cdp.pageErrors.length} |`);
  lines.push(`| console.error | ${cdp.consoleErrors.length} |`);
  lines.push("");

  lines.push("## RISK：被隐藏且没有替代入口");
  lines.push("");
  if (risk.length === 0) {
    lines.push("无。所有不可见控件都能通过 `⋯` 按钮 / 长按动作表 / 左滑动作块 / 固定底栏到达。");
  } else {
    lines.push("| 页面 | 选择器 | 文案 | 隐藏原因 |");
    lines.push("| --- | --- | --- | --- |");
    for (const i of risk) {
      lines.push(
        `| ${mdCell(i.page, 18)} | \`${mdCell(i.selector, 78)}\` | ${mdCell(i.text, 30)} | ${mdCell(i.blocking.join("; "), 46)} |`
      );
    }
  }
  lines.push("");

  lines.push("## 账号行操作收敛情况（⋯ 按钮）");
  lines.push("");
  lines.push("| 账号 | 行内原操作数 | 有 ⋯ 按钮 | `.row-ops` 尺寸 |");
  lines.push("| --- | --- | --- | --- |");
  const opsSeen = new Set();
  for (const a of [...auditContacts.opsReport, ...auditMe.opsReport]) {
    const key = a.alias + a.count;
    if (opsSeen.has(key)) continue;
    opsSeen.add(key);
    lines.push(
      `| ${mdCell(a.alias || "(空别名)", 24)} | ${a.count} | ${a.hasMore ? "是" : "**否**"} | ${a.opsRect.w}×${a.opsRect.h} |`
    );
  }
  lines.push("");

  lines.push(`## 可见控件（联系人页）`);
  lines.push("");
  lines.push(...visibleTable(visible.filter((i) => i.page.startsWith("联系人"))));
  lines.push("");
  lines.push(`## 可见控件（我页）`);
  lines.push("");
  lines.push(...visibleTable(visible.filter((i) => i.page.startsWith("我页"))));
  lines.push("");

  lines.push("## 仅需滚动即可达（soft，不算隐藏）");
  lines.push("");
  lines.push("这些控件没有被 CSS 隐藏，只是当前屏幕外或被滚动容器裁切；真机上滚动就能看到，列出供核对信息架构是否太深。");
  lines.push("");
  if (scrollOnly.length === 0) {
    lines.push("无。");
  } else {
    lines.push("| 页面 | 选择器 | 文案 | 原因 |");
    lines.push("| --- | --- | --- | --- |");
    for (const i of scrollOnly) {
      lines.push(
        `| ${mdCell(i.page, 18)} | \`${mdCell(i.selector, 78)}\` | ${mdCell(i.text, 34)} | ${mdCell(i.soft.join("; "), 44)} |`
      );
    }
  }
  lines.push("");

  lines.push("## 隐藏但有替代入口");
  lines.push("");
  const hiddenContacts = hiddenAlt.filter((i) => i.page.startsWith("联系人"));
  const hiddenMe = hiddenAlt.filter((i) => i.page.startsWith("我页"));
  lines.push(`### 联系人页（${hiddenContacts.length}）`);
  lines.push("");
  if (hiddenContacts.length) lines.push(...hiddenTable(hiddenContacts));
  else lines.push("无。");
  lines.push("");
  lines.push(`### 我页（${hiddenMe.length}）`);
  lines.push("");
  if (hiddenMe.length) lines.push(...hiddenTable(hiddenMe));
  else lines.push("无。");
  lines.push("");

  lines.push("## 局限");
  lines.push("");
  lines.push("- 只采样「联系人页（Muse 组展开）」与「我页」两个静态快照；弹窗（modal）、动作表内部、其它分组未展开时的控件不计入。");
  lines.push("- 「视口外 / 被滚动容器裁切」归入 soft（需滚动可达），不计入 RISK，避免把「下一屏」当成「不可达」。");
  lines.push("- 只统计 DOM 里真实存在的元素：手机端根本没渲染出来的桌面专属按钮（如复制 Cookie、强制刷新）不在表内，见 qa/report.md 对应条目。");
  lines.push("- `elementFromPoint` 只能验证「采样瞬间」的遮挡，动画期间（260ms 入退场）不覆盖。");
  lines.push("");
  await writeFile(path.join(QA_DIR, "controls.md"), lines.join("\n"), "utf8");
}

// ---------------------------------------------------------------- run

main().catch((err) => {
  console.error("");
  console.error("[gallery] 失败：" + (err?.stack || err));
  console.error("");
  process.exitCode = 1;
});
