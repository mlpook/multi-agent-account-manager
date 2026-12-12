/** 预览用 mock：Tauri 事件系统在浏览器里不存在，全部退化为空订阅。 */
export type UnlistenFn = () => void;

export async function listen<T>(
  _event: string,
  _handler: (event: { event: string; payload: T }) => void
): Promise<UnlistenFn> {
  return () => {};
}

export async function once<T>(
  _event: string,
  _handler: (event: { event: string; payload: T }) => void
): Promise<UnlistenFn> {
  return () => {};
}

export async function emit(_event: string, _payload?: unknown): Promise<void> {}

export async function emitTo(
  _target: string,
  _event: string,
  _payload?: unknown
): Promise<void> {}
