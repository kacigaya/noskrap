import { type BotResult, type NoSkrapConfig, scoreRequest, validateConfig } from "../core/index.js";
import { readContext, readPageContext } from "./context.js";

export async function getNoSkrapDecision(
  request: Request,
  config: NoSkrapConfig,
): Promise<BotResult> {
  validateConfig(config);
  return (await readContext(request, config)) ?? scoreRequest(request, config);
}

export async function getNoSkrapPageDecision(pathname: string, config: NoSkrapConfig): Promise<BotResult> {
  validateConfig(config);
  if (typeof pathname !== "string" || !pathname.startsWith("/") || pathname.startsWith("//") ||
    /[?#\\\u0000-\u0020]/.test(pathname) || new URL(pathname, "https://noskrap.invalid").pathname !== pathname) {
    throw new TypeError("pathname must be an absolute URL path without a query or fragment");
  }
  const { headers } = await import("next/headers");
  const result = await readPageContext(new Headers(await headers()), pathname, config);
  if (!result) throw new Error("Page decision requires a matching, current NoSkrap proxy context");
  return result;
}
