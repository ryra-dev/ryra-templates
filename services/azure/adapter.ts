import { AdapterError, credential, serve, stamp, z, type Column, type Row } from "../../adapters/src/index.ts";
import { post } from "../../adapters/src/auth.ts";
import { httpsHost, json } from "../../adapters/src/http.ts";

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const Token = z.object({ access_token: z.string().min(1), token_type: z.string() });

// A token for Azure Resource Manager: the one Ryra read from the Azure CLI's sign-in on a
// computer, or where a machine holds a service principal made for it, one exchanged for that
// principal's secret at its own tenant.
async function exchanged(): Promise<string> {
  const signedIn = process.env.AZURE_ACCESS_TOKEN;
  if (signedIn) return signedIn;
  const tenant = credential("AZURE_TENANT_ID").trim();
  if (!ID.test(tenant)) throw new AdapterError("unauthorized");
  const granted = await post(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, new URLSearchParams({
    grant_type: "client_credentials", client_id: credential("AZURE_CLIENT_ID").trim(),
    client_secret: credential("AZURE_CLIENT_SECRET"), scope: "https://management.azure.com/.default",
  }), Token);
  if (granted.token_type.toLowerCase() !== "bearer") throw new AdapterError("invalid_response");
  return granted.access_token;
}
// Asked for once, and only when a request has been found fit to send.
let held: Promise<string> | undefined;
const token = () => (held ??= exchanged());

// Where a page of a list in the connection's subscription is read: its first, or the one a
// `nextLink` Azure gave leads to, which is followed only to the same list on Resource Manager.
function target(path: string, query: Record<string, string>, next: string | null): URL {
  const subscription = credential("AZURE_SUBSCRIPTION_ID").trim();
  if (!ID.test(subscription)) throw new AdapterError("unauthorized");
  const first = new URL(`https://management.azure.com/subscriptions/${subscription}/${path}`);
  for (const [key, value] of Object.entries(query)) first.searchParams.set(key, value);
  if (next === null) return first;
  if (!httpsHost(next, (host) => host === first.hostname)) throw new AdapterError("invalid_request");
  const url = new URL(next);
  if (url.pathname.toLowerCase() !== first.pathname.toLowerCase()) throw new AdapterError("invalid_request");
  return url;
}
// Azure chooses how long a page is and does not say, so one may be far larger than other answers.
const ROOMY = 32 * 1024 * 1024;
async function page<T extends z.ZodType>(url: URL, item: T) {
  const listed = await json(url, await token(), z.object({ value: z.array(item), nextLink: z.string().nullish() }), ROOMY);
  return { value: listed.value, next: listed.nextLink || null };
}

const Group = z.object({
  id: z.string(),
  name: z.string(),
  location: z.string(),
  tags: z.record(z.string(), z.string()).nullish(),
  properties: z.object({ provisioningState: z.string().optional() }).optional(),
});
const groupColumns: Column[] = [
  { key: "location", label: "Location", kind: "text" },
  { key: "state", label: "State", kind: "text" },
  { key: "tags", label: "Tags", kind: "list" },
];

const MACHINES = "providers/Microsoft.Compute/virtualMachines";
const Machine = z.object({
  id: z.string(),
  name: z.string().optional(),
  location: z.string().optional(),
  properties: z.object({
    hardwareProfile: z.object({ vmSize: z.string().optional() }).optional(),
    timeCreated: z.string().optional(),
    instanceView: z.object({ statuses: z.array(z.object({ code: z.string().optional() })).optional() }).nullish(),
  }).optional(),
});
// Whether a machine runs, from being started to given back, as Azure's power states say it.
const powers = ["starting", "running", "stopping", "stopped", "deallocating", "deallocated"];
const machineColumns: Column[] = [
  { key: "state", label: "State", kind: { choice: powers } },
  { key: "group", label: "Resource group", kind: "text" },
  { key: "location", label: "Location", kind: "text" },
  { key: "size", label: "Size", kind: "text" },
  { key: "created", label: "Created", kind: "date" },
];
// Among a machine's statuses the one of its power is coded PowerState/running, and so on.
const POWER = "PowerState/";
const power = (one: z.infer<typeof Machine>) =>
  one.properties?.instanceView?.statuses?.map((status) => status.code ?? "").find((code) => code.startsWith(POWER))?.slice(POWER.length) ?? null;

// Azure's list of machines does not say whether each one runs. The same list asked for statuses
// only does, so it is read after the page shown, from its start and this many pages of it, and
// joined by resource ID. A machine past them has no state here.
const STATUS_PAGES = 10;
async function running(): Promise<Map<string, string>> {
  const states = new Map<string, string>();
  let next: string | null = null;
  for (let read = 0; read < STATUS_PAGES; read++) {
    const listed: { value: z.infer<typeof Machine>[]; next: string | null } =
      await page(target(MACHINES, { "api-version": "2024-11-01", statusOnly: "true" }, next), Machine);
    for (const one of listed.value) {
      const state = power(one);
      if (state) states.set(one.id.toLowerCase(), state);
    }
    next = listed.next;
    if (next === null) break;
  }
  return states;
}

// What Azure calls the subscription the connection names, which any role that reads the
// subscription may ask: https://learn.microsoft.com/rest/api/resources/subscriptions/get
async function account() {
  const subscription = credential("AZURE_SUBSCRIPTION_ID").trim();
  if (!ID.test(subscription)) throw new AdapterError("unauthorized");
  const url = new URL(`https://management.azure.com/subscriptions/${subscription}?api-version=2022-12-01`);
  const read = await json(url, await token(), z.object({ displayName: z.string().min(1) }));
  const rows: Row[] = [{ id: subscription, title: `Subscription ${read.displayName}`, link: null, values: {} }];
  return { operation: "rows.list" as const, columns: [], rows, next: null };
}

await serve({
  "rows.list": async ({ view, next }) => {
    if (view === "account" && next === null) return account();
    if (view === "resource-groups") {
      const listed = await page(target("resourcegroups", { "api-version": "2021-04-01" }, next), Group);
      const rows = listed.value.map((one): Row => ({
        id: one.id,
        title: one.name,
        link: null,
        values: {
          location: one.location,
          state: one.properties?.provisioningState ?? null,
          tags: Object.entries(one.tags ?? {}).map(([name, value]) => (value ? `${name}=${value}` : name)),
        },
      }));
      return { operation: "rows.list", columns: groupColumns, rows, next: listed.next };
    }
    if (view === "virtual-machines") {
      const listed = await page(target(MACHINES, { "api-version": "2024-11-01" }, next), Machine);
      const states = listed.value.length > 0 ? await running() : new Map<string, string>();
      const rows = listed.value.map((one): Row => ({
        id: one.id,
        title: one.name ?? one.id.split("/").pop() ?? one.id,
        link: null,
        values: {
          state: states.get(one.id.toLowerCase()) ?? power(one),
          group: /\/resourceGroups\/([^/]+)/i.exec(one.id)?.[1] ?? null,
          location: one.location ?? null,
          size: one.properties?.hardwareProfile?.vmSize ?? null,
          created: stamp(one.properties?.timeCreated),
        },
      }));
      return { operation: "rows.list", columns: machineColumns, rows, next: listed.next };
    }
    throw new AdapterError("invalid_request");
  },
});
