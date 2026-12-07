export interface Scripted { status: number; headers?: Record<string, string>; body?: string; throws?: string }
export const script = new Map<string, Scripted>();
export async function safeFetch(url: string) {
  const s = script.get(url);
  if (!s) throw new Error("no script for " + url);
  if (s.throws) throw new Error(s.throws);
  const body = Buffer.from(s.body ?? "");
  return { status: s.status, headers: new Headers(s.headers ?? {}), url, body, truncated: false, text: () => body.toString("utf8") };
}
