import { AdapterError, credential, serve, stamp, z, type Column, type Row } from "../../adapters/src/index.ts";
import { json } from "../../adapters/src/http.ts";

// The most Hetzner answers at a time.
const PAGE = 50;
// Hetzner's server states in its own order. One it adds later is still shown, after these.
const states = ["running", "initializing", "starting", "stopping", "off", "deleting", "migrating", "rebuilding", "unknown"];

const Server = z.object({
  id: z.number().int(),
  name: z.string(),
  status: z.string(),
  created: z.string(),
  public_net: z.object({ ipv4: z.object({ ip: z.string() }).nullable() }),
  server_type: z.object({ name: z.string() }),
  location: z.object({ name: z.string(), city: z.string() }),
});
const Servers = z.object({
  servers: z.array(Server),
  meta: z.object({ pagination: z.object({ next_page: z.number().int().nullable(), total_entries: z.number().int().nullable() }) }),
});

const columns: Column[] = [
  { key: "status", label: "Status", kind: { choice: states } },
  { key: "type", label: "Type", kind: "text" },
  { key: "location", label: "Location", kind: "text" },
  { key: "ipv4", label: "IPv4", kind: "text" },
  { key: "created", label: "Created", kind: "date" },
];

// Hetzner finds a server only by its whole name, so words keep those whose name or address holds
// each one, and every page is read for them.
await serve({
  "rows.list": async ({ view, words, next }) => {
    if (view !== "servers") throw new AdapterError("invalid_request");
    const page = next === null ? 1 : Number(next);
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new AdapterError("invalid_request");
    const url = new URL("https://api.hetzner.cloud/v1/servers");
    url.searchParams.set("page", String(page));
    url.searchParams.set("per_page", String(PAGE));
    const listed = await json(url, credential("HCLOUD_TOKEN"), Servers);
    const wanted = (words ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const rows = listed.servers
      .filter((one) => wanted.every((word) => `${one.name} ${one.public_net.ipv4?.ip ?? ""}`.toLowerCase().includes(word)))
      .map((one): Row => ({
        id: String(one.id),
        title: one.name,
        link: null,
        values: {
          status: one.status,
          type: one.server_type.name,
          location: one.location.city,
          ipv4: one.public_net.ipv4?.ip ?? null,
          created: stamp(one.created),
        },
      }));
    const { next_page, total_entries } = listed.meta.pagination;
    const more = next_page !== null && listed.servers.length > 0;
    return {
      operation: "rows.list", columns, rows, next: more ? String(next_page) : null,
      ...(wanted.length === 0 && total_entries !== null ? { total: total_entries } : {}),
    };
  },
});
