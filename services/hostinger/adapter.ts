import { AdapterError, credential, serve, stamp, z, type Column, type Row } from "../../adapters/src/index.ts";
import { selfRegistered, serveAuth } from "../../adapters/src/auth.ts";
import { json } from "../../adapters/src/http.ts";

const API = "https://developers.hostinger.com";
// Hostinger's states in its own order. One it adds later is still shown, after these.
const machineStates = [
  "running", "starting", "stopping", "stopped", "creating", "initial", "error", "suspending", "unsuspending",
  "suspended", "destroying", "destroyed", "recreating", "restoring", "recovery", "stopping_recovery",
];
const domainStates = ["active", "pending_setup", "expired", "requested", "pending_verification", "deleted", "suspended", "failed"];
const said = (value: string) => value.replaceAll("_", " ");

const Machine = z.object({
  id: z.number().int(),
  hostname: z.string(),
  state: z.string(),
  plan: z.string().nullish(),
  data_center_id: z.number().int().nullish(),
  ipv4: z.array(z.object({ address: z.string() })).nullish(),
  created_at: z.string(),
});
const Center = z.object({ id: z.number().int(), city: z.string().nullish() });
const Domain = z.object({
  id: z.number().int(),
  domain: z.string().nullable(),
  type: z.string(),
  status: z.string(),
  created_at: z.string(),
  expires_at: z.string().nullish(),
});

const machineColumns: Column[] = [
  { key: "state", label: "State", kind: { choice: machineStates.map(said) } },
  { key: "plan", label: "Plan", kind: "text" },
  { key: "location", label: "Location", kind: "text" },
  { key: "ipv4", label: "IPv4", kind: "text" },
  { key: "created", label: "Created", kind: "date" },
];
const domainColumns: Column[] = [
  { key: "status", label: "Status", kind: { choice: domainStates.map(said) } },
  { key: "type", label: "Type", kind: "text" },
  { key: "expires", label: "Expires", kind: "date" },
  { key: "created", label: "Created", kind: "date" },
];

const read = <T extends z.ZodType>(path: string, item: T) =>
  json(new URL(path, API), credential("HOSTINGER_API_TOKEN"), z.array(item));

// Hostinger answers each list whole. A machine names its data centre by number, so the centres
// are read beside the machines for the city each one is in.
const signIn = selfRegistered({
  register: "https://auth.hostinger.com/api/external/v1/oauth-server/register",
  authorize: "https://auth.hostinger.com/api/external/v1/oauth-server/authorize",
  token: "https://auth.hostinger.com/api/external/v1/oauth-server/token", field: "token",
  check: (access) => json(new URL("/api/vps/v1/data-centers", API), access, z.array(z.unknown())),
});

// Hostinger names no account to a token of it: none of its API's paths gives a profile, a
// customer or the token. So whose this is is told by what it has held longest, its domains and
// then its machines, the ones least likely to have gone since, and by nothing where it has none.
async function account() {
  const first = (held: { name: string | null; created_at: string }[]) =>
    held.filter((one) => one.name).sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(0, 3).map((one) => one.name);
  let names = first((await read("/api/domains/v1/portfolio", Domain)).map((one) => ({ name: one.domain, created_at: one.created_at })));
  if (names.length === 0) {
    names = first((await read("/api/vps/v1/virtual-machines", Machine)).map((one) => ({ name: one.hostname, created_at: one.created_at })));
  }
  const rows: Row[] = names.length === 0 ? [] : [{ id: "account", title: `Account with ${names.join(", ")}`, link: null, values: {} }];
  return { operation: "rows.list" as const, columns: [], rows, next: null };
}

await (process.argv[2] === "auth" ? serveAuth(signIn) : serve({
  "rows.list": async ({ view, next }) => {
    if (next !== null) throw new AdapterError("invalid_request");
    if (view === "account") return account();
    if (view === "servers") {
      const [machines, centers] = await Promise.all([
        read("/api/vps/v1/virtual-machines", Machine), read("/api/vps/v1/data-centers", Center),
      ]);
      const cities = new Map(centers.map((one) => [one.id, one.city ?? null]));
      const rows = machines.map((one): Row => ({
        id: String(one.id),
        title: one.hostname,
        link: null,
        values: {
          state: said(one.state),
          plan: one.plan ?? null,
          location: one.data_center_id == null ? null : cities.get(one.data_center_id) ?? null,
          ipv4: one.ipv4?.[0]?.address ?? null,
          created: stamp(one.created_at),
        },
      }));
      return { operation: "rows.list", columns: machineColumns, rows, next: null };
    }
    if (view === "domains") {
      const domains = await read("/api/domains/v1/portfolio", Domain);
      // A plan's free domain is listed before anybody has claimed it, without a name.
      const rows = domains.map((one): Row => ({
        id: String(one.id),
        title: one.domain ?? "Not claimed yet",
        link: null,
        values: { status: said(one.status), type: said(one.type), expires: stamp(one.expires_at), created: stamp(one.created_at) },
      }));
      return { operation: "rows.list", columns: domainColumns, rows, next: null };
    }
    throw new AdapterError("invalid_request");
  },
}));
