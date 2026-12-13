// Loaded before an adapter under test: every request it makes goes to the fixture instead, with
// the address it was meant for in a header.
const original = globalThis.fetch;
const fixture = process.env.RYRA_ADAPTER_FIXTURE ?? "";
globalThis.fetch = ((url: string | URL | Request, options?: RequestInit) => {
  const headers = new Headers(options?.headers);
  headers.set("x-original-url", String(url instanceof Request ? url.url : url));
  return original(fixture, { ...options, headers });
}) as typeof fetch;
