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

// A price is what the project pays a month before tax, where the type is cheapest.
const Type = z.object({
  id: z.number().int(),
  name: z.string(),
  cores: z.number(),
  memory: z.number(),
  disk: z.number(),
  cpu_type: z.string(),
  architecture: z.string(),
  deprecation: z.object({ unavailable_after: z.string() }).nullish(),
  prices: z.array(z.object({ location: z.string(), price_monthly: z.object({ net: z.string() }) })),
});
const Types = z.object({
  server_types: z.array(Type),
  meta: z.object({ pagination: z.object({ next_page: z.number().int().nullable() }) }),
});
const typeColumns: Column[] = [
  { key: "price", label: "Price a month", kind: "number" },
  { key: "cores", label: "Cores", kind: "number" },
  { key: "memory", label: "Memory, GB", kind: "number" },
  { key: "disk", label: "Disk, GB", kind: "number" },
  { key: "cpu", label: "CPU", kind: { choice: ["shared", "dedicated"] } },
  { key: "architecture", label: "Architecture", kind: { choice: ["x86", "arm"] } },
  { key: "locations", label: "Locations", kind: "list" },
];

// The types a server can be made as today: one Hetzner is retiring or sells nowhere is left out.
function types(listed: z.infer<typeof Types>, wanted: string[]): Row[] {
  return listed.server_types.flatMap((one): Row[] => {
    const prices = one.prices.map((price) => Number(price.price_monthly.net)).filter(Number.isFinite);
    if (one.deprecation || prices.length === 0) return [];
    if (!wanted.every((word) => one.name.toLowerCase().includes(word))) return [];
    return [{
      id: String(one.id),
      title: one.name,
      link: null,
      values: {
        price: Math.min(...prices),
        cores: one.cores,
        memory: one.memory,
        disk: one.disk,
        cpu: one.cpu_type,
        architecture: one.architecture,
        locations: one.prices.map((price) => price.location),
      },
    }];
  });
}

// Hetzner names no project to a token of it: none of its API's paths gives a project or a token.
// So which project this is is told by the servers made first in it, the ones least likely to
// have gone since, and a project with none is told by nothing.
async function account() {
  const url = new URL("https://api.hetzner.cloud/v1/servers?sort=created:asc&per_page=3");
  const listed = await json(url, credential("HCLOUD_TOKEN"), z.object({ servers: z.array(z.object({ name: z.string() })) }));
  const names = listed.servers.map((one) => one.name);
  const rows: Row[] = names.length === 0 ? [] : [{ id: "project", title: `Project with ${names.join(", ")}`, link: null, values: {} }];
  return { operation: "rows.list" as const, columns: [], rows, next: null };
}

// Hetzner finds a server only by its whole name, so words keep those whose name or address holds
// each one, and every page is read for them.
await serve({
  "rows.list": async ({ view, words, next }) => {
    if (view === "account" && next === null) return account();
    if (view !== "servers" && view !== "server-types") throw new AdapterError("invalid_request");
    const page = next === null ? 1 : Number(next);
    if (!Number.isInteger(page) || page < 1 || page > 100000) throw new AdapterError("invalid_request");
    const url = new URL(`https://api.hetzner.cloud/v1/${view === "servers" ? "servers" : "server_types"}`);
    url.searchParams.set("page", String(page));
    url.searchParams.set("per_page", String(PAGE));
    const wanted = (words ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    if (view === "server-types") {
      const listed = await json(url, credential("HCLOUD_TOKEN"), Types);
      const { next_page } = listed.meta.pagination;
      const more = next_page !== null && listed.server_types.length > 0;
      return { operation: "rows.list", columns: typeColumns, rows: types(listed, wanted), next: more ? String(next_page) : null };
    }
    const listed = await json(url, credential("HCLOUD_TOKEN"), Servers);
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
