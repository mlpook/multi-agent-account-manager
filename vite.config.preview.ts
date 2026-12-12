import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const r = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * 仅用于本地视觉迭代：把 Tauri API 换成 preview/ 下的 mock。
 * 生产构建仍走 vite.config.ts（不引用本文件）。
 */
export default defineConfig({
  clearScreen: false,
  resolve: {
    alias: [
      { find: /^@tauri-apps\/api\/core$/, replacement: r("./preview/mock-core.ts") },
      { find: /^@tauri-apps\/api\/event$/, replacement: r("./preview/mock-event.ts") },
    ],
  },
  server: {
    port: 1430,
    strictPort: true,
    host: "127.0.0.1",
    watch: { ignored: ["**/src-tauri/**"] },
  },
});
