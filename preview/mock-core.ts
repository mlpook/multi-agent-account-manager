/**
 * 本地预览用 mock：把 @tauri-apps/api/core 的 invoke 换成假的，
 * 只服务 `vite --config vite.config.preview.ts`，绝不进入生产构建。
 */
import type { ManagerSnapshot } from "../src/types";

const now = Date.now();

function makeSnapshot(platform: string): ManagerSnapshot {
  return {
    platform,
    providers: [
      {
        id: "muse",
        name: "Muse · Meta",
        shortName: "Muse",
        enabled: true,
        statusText: "",
        entryUrl: "https://muse.ai",
        homepageUrl: "https://muse.ai",
        callbackOrigins: [],
        verifiedMethods: [],
      },
      {
        id: "hark",
        name: "Hark",
        shortName: "Hark",
        enabled: true,
        statusText: "",
        entryUrl: "https://hark.com",
        homepageUrl: "https://hark.com",
        callbackOrigins: [],
        verifiedMethods: [],
      },
    ],
    accounts: [
      {
        providerId: "muse",
        uuid: "preview-muse-1",
        alias: "小弟",
        createdAtMs: now - 86400000 * 9,
        autoAlias: false,
        proxyUrl: null,
        timezone: "Asia/Shanghai",
        avatarUrl: null,
        quotaText: null,
        quotaPercent: 77,
        quotaDetail: {
          planLabel: "免费版",
          planValue: "免费版",
          planSubtext: "11月29日重置",
          planUsedPercent: 23,
          extraLabel: "额外",
          extraValue: "0%",
          extraSubtext: "余 120 亿",
          extraUsedPercent: 0,
        },
        authState: "authenticated" as const,
        cookieExpiresAtMs: null,
        cookieSessionOnly: false,
      },
      {
        providerId: "muse",
        uuid: "preview-muse-2",
        alias: "抖音视频号",
        createdAtMs: now - 86400000 * 6,
        autoAlias: false,
        proxyUrl: null,
        timezone: "Asia/Shanghai",
        avatarUrl: null,
        quotaText: null,
        quotaPercent: 0,
        quotaDetail: {
          planLabel: "免费版",
          planValue: "免费版",
          planSubtext: "11月29日重置",
          planUsedPercent: 100,
          extraLabel: "额外",
          extraValue: "9%",
          extraSubtext: "余 9 亿",
          extraUsedPercent: 91,
        },
        authState: "authenticated" as const,
        cookieExpiresAtMs: null,
        cookieSessionOnly: false,
        lightweightChat: true,
      },
      {
        providerId: "muse",
        uuid: "preview-muse-3",
        alias: "微信视频号",
        createdAtMs: now - 86400000 * 3,
        autoAlias: false,
        proxyUrl: null,
        timezone: "Asia/Shanghai",
        avatarUrl: null,
        quotaText: null,
        quotaPercent: 100,
        quotaDetail: {
          planLabel: "免费版",
          planValue: "免费版",
          planSubtext: "11月29日重置",
          planUsedPercent: 0,
          extraLabel: null,
          extraValue: null,
          extraSubtext: null,
          extraUsedPercent: null,
        },
        authState: "authenticated" as const,
        cookieExpiresAtMs: null,
        cookieSessionOnly: false,
      },
      {
        providerId: "hark",
        uuid: "preview-hark-1",
        alias: "8331656@gmail.com",
        createdAtMs: now - 86400000 * 2,
        autoAlias: true,
        proxyUrl: null,
        timezone: "Asia/Shanghai",
        avatarUrl: null,
        quotaText: "日 1% · 月 0%",
        quotaPercent: 99,
        quotaDetail: null,
        authState: "authenticated" as const,
        cookieExpiresAtMs: null,
        cookieSessionOnly: false,
      },
    ],
    selectedProviderId: "muse",
    activeAccount: { providerId: "muse", uuid: "preview-muse-1" },
    switchingAccount: null,
    warmAccounts: [],
    lastCommitted: null,
    pendingCleanup: [],
    conflicts: [],
    notice: null,
    modalActive: false,
    settings: {
      minimizeToTray: false,
      globalShortcut: "CommandOrControl+Shift+M",
      autoApprove: true,
      isolateSameProxyKeepAlive: true,
      silentSyncIntervalMins: 15,
      enableProtocolTransport: true,
      uiZoomPercent: 100,
      replyNotificationEnabled: true,
      replySoundEnabled: true,
      replySoundPreset: "crystal",
      replySoundVolume: 85,
      notifyOnlyWhenBackground: false,
      aiNoteAccessEnabled: false,
      providerOrder: ["muse", "hark"],
    },
    globalShortcutActive: false,
    globalShortcutError: null,
    groupChats: [],
    activeGroupId: null,
    externalAgents: [],
    cueDirectChats: [],
    proxyPools: [],
    accountErrors: [],
    customProviders: [],
    promptTemplates: [],
    notes: [],
  };
}

const platform =
  new URLSearchParams(window.location.search).get("platform") ||
  (window.innerWidth <= 820 ? "android" : "desktop");

let snapshot = makeSnapshot(platform);

const fallback: Record<string, unknown> = {
  get_manager_state: () => snapshot,
  get_app_version: () => "0.7.0",
  check_update: () => null,
  get_browser_bridge_status: () => null,
};

export async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const handler = fallback[cmd];
  if (handler) {
    const value = typeof handler === "function" ? handler() : handler;
    return structuredClone(value) as T;
  }
  if (/state|snapshot/i.test(cmd)) {
    return structuredClone(snapshot) as T;
  }
  if (/(list|statuses|records|history|templates|notes|channels|servers)$/i.test(cmd)) {
    return [] as unknown as T;
  }
  // 预览时不做真实调用，返回一个宽松的空对象
  return { ok: true, args } as unknown as T;
}

export function setPreviewPlatform(next: string): void {
  snapshot = makeSnapshot(next);
}
