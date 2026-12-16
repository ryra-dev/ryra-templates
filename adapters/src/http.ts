import { z } from "zod";
import { AdapterError, type FailureCode } from "./index.ts";

export async function bytes(response: Response, limit: number): Promise<Buffer> {
  if (Number(response.headers.get("content-length")) > limit) throw new AdapterError("too_large");
  const reader = response.body?.getReader();
  if (!reader) throw new AdapterError("invalid_response");
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw new AdapterError("too_large");
      chunks.push(value);
    }
  } finally { await reader.cancel(); }
  return Buffer.concat(chunks);
}

// How a request says who it is from: a bearer token, or the headers of a provider that names its
// key some other way.
export type Access = string | Record<string, string>;
const access = (given?: Access): Record<string, string> =>
  given === undefined ? {} : typeof given === "string" ? { Authorization: `Bearer ${given}` } : given;

// `named` says what a refusal is where its status does not, from what the provider wrote in it:
// the failure, or nothing to leave it to the status. It is handed only an answer that will not be
// asked for again.
export async function get(url: URL, token?: Access, named?: (refusal: Response) => Promise<FailureCode | undefined>): Promise<Response> {
  const deadline = Date.now() + 30000;
  for (let attempt = 0; ; attempt++) {
    let response: Response | undefined;
    try {
      response = await fetch(url, {
        headers: access(token),
        redirect: "manual", signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
      });
    } catch { /* A failed GET can be retried within the same deadline. */ }
    if (response && (response.ok || (response.status >= 300 && response.status < 400))) return response;
    const code = ({ 400: "invalid_request", 401: "unauthorized", 403: "denied", 404: "not_found", 422: "invalid_request", 429: "rate_limited" } as const)[response?.status as 400 | 401 | 403 | 404 | 422 | 429] ?? "unavailable";
    const retry = !response || [408, 429, 500, 502, 503, 504].includes(response.status);
    const after = response?.headers.get("retry-after");
    const stated = after ? (/^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now()) : NaN;
    const delay = Number.isNaN(stated) ? 250 * 2 ** attempt : Math.max(0, stated);
    const last = !retry || attempt >= 3 || Date.now() + delay >= deadline;
    const said = last && response && named ? await named(response) : undefined;
    if (!response?.bodyUsed) await response?.body?.cancel();
    if (last) throw new AdapterError(said ?? code);
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

// `limit` is the most bytes the answer may be, for a provider whose pages run past the usual,
// and `named` is [`get`]'s.
export async function json<T extends z.ZodType>(
  url: URL, token: Access, schema: T, limit = 2 * 1024 * 1024, named?: (refusal: Response) => Promise<FailureCode | undefined>,
): Promise<z.output<T>> {
  const response = await get(url, token, named);
  if (!response.ok) { await response.body?.cancel(); throw new AdapterError("invalid_response"); }
  const value = schema.safeParse(JSON.parse((await bytes(response, limit)).toString("utf8")));
  if (!value.success) throw new AdapterError("invalid_response");
  return value.data;
}

// One write, never retried: a request that reached the provider and lost its answer may have
// made what it asked for, and asking again would make it twice.
async function write(url: URL, token: Access, method: string, body?: object): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      method, redirect: "manual", signal: AbortSignal.timeout(30000),
      headers: { ...access(token), Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch { throw new AdapterError("unavailable"); }
  if (!response.ok) {
    await response.body?.cancel();
    const code = ({ 400: "invalid_request", 401: "unauthorized", 403: "denied", 404: "not_found", 409: "invalid_request", 410: "denied", 422: "invalid_request", 429: "rate_limited" } as const)[response.status as 400 | 401 | 403 | 404 | 409 | 410 | 422 | 429];
    throw new AdapterError(code ?? "unavailable");
  }
  return response;
}

// [`write`], answered with JSON that `schema` reads.
export async function send<T extends z.ZodType>(url: URL, token: Access, body: object, schema: T, method = "POST"): Promise<z.output<T>> {
  const response = await write(url, token, method, body);
  const value = schema.safeParse(JSON.parse((await bytes(response, 2 * 1024 * 1024)).toString("utf8")));
  if (!value.success) throw new AdapterError("invalid_response");
  return value.data;
}

// What a provider answered an action a person confirmed, or `undefined` where the request was
// sent and no answer to it can be read: it timed out, the connection dropped, or the provider
// failed while holding it. Then it may have been done, which the adapter answers as
// `unconfirmed`. Never retried. A refusal the provider wrote, and a request that never left
// this machine, are thrown as the failures they are: nothing was done.
export async function acted<T extends z.ZodType>(url: URL, token: Access, body: object, schema: T): Promise<z.output<T> | undefined> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(30000),
      headers: { ...access(token), Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    // No connection was made, so nothing was handed over.
    const code = (error as { code?: unknown } | null)?.code;
    if (["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH"].includes(String(code))) throw new AdapterError("unavailable");
    return undefined;
  }
  if (!response.ok) {
    await response.body?.cancel();
    const code = ({ 400: "invalid_request", 401: "unauthorized", 403: "denied", 404: "not_found", 409: "invalid_request", 422: "invalid_request", 429: "rate_limited" } as const)[response.status as 400 | 401 | 403 | 404 | 409 | 422 | 429];
    if (code) throw new AdapterError(code);
    return undefined;
  }
  try {
    const value = schema.safeParse(JSON.parse((await bytes(response, 2 * 1024 * 1024)).toString("utf8")));
    return value.success ? value.data : undefined;
  } catch { return undefined; }
}

// [`write`], whose answer says nothing beyond that it was done, as a delete's.
export async function sent(url: URL, token: Access, method: string, body?: object): Promise<void> {
  const response = await write(url, token, method, body);
  await response.body?.cancel();
}

export function continuation(expected: URL, value: string): URL {
  const next = new URL(value);
  if (next.origin !== expected.origin || next.pathname !== expected.pathname || next.username || next.password || next.hash) {
    throw new AdapterError("invalid_request");
  }
  return next;
}

export function httpsHost(value: string, allowed: (host: string) => boolean): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port && allowed(url.hostname);
  } catch { return false; }
}
