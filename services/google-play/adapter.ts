import { AdapterError, credential, serve, z, type Column, type Row } from "../../adapters/src/index.ts";
import { serviceAccount } from "../../adapters/src/auth.ts";
import { bytes, json, send } from "../../adapters/src/http.ts";

type Given = Row["values"][string];

const API = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications";
const SCOPE = "https://www.googleapis.com/auth/androidpublisher";
const token = () => serviceAccount(credential("SUPPLY_JSON_KEY_DATA"), SCOPE);

const Edit = z.object({ id: z.string().min(1) });
const Release = z.object({
  name: z.string().optional(),
  versionCodes: z.array(z.string()).optional(),
  status: z.string().optional(),
  userFraction: z.number().optional(),
});
const Tracks = z.object({ tracks: z.array(z.object({ track: z.string(), releases: z.array(Release).optional() })).optional() });
const Listing = z.object({
  language: z.string(),
  title: z.string().optional(),
  shortDescription: z.string().optional(),
  fullDescription: z.string().optional(),
});
const Listings = z.object({ listings: z.array(Listing).optional() });

const trackColumns: Column[] = [
  { key: "track", label: "Track", kind: "text" },
  { key: "status", label: "Status", kind: { choice: ["draft", "in progress", "halted", "completed"] } },
  { key: "versions", label: "Version codes", kind: "list" },
  { key: "rollout", label: "Rollout", kind: "number" },
];
const listingColumns: Column[] = [
  { key: "name", label: "App name", kind: "text" },
  { key: "short", label: "Short description", kind: "text" },
  { key: "full", label: "Full description", kind: "text" },
];

const listingRow = (one: z.infer<typeof Listing>): Row => ({
  id: one.language, title: one.language, link: null,
  values: { name: one.title ?? null, short: one.shortDescription ?? null, full: one.fullDescription ?? null },
});

function packageOf(parameters: Record<string, string>): string {
  const name = parameters.package ?? "";
  if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(name)) throw new AdapterError("invalid_request");
  return `${API}/${encodeURIComponent(name)}/edits`;
}

// Play reads and writes an app only inside an edit: one is opened, `within` works in it, and it
// is committed when `within` changed something and thrown away otherwise. One left behind by a
// failed delete changes nothing and Play drops it by itself.
async function edit<T>(edits: string, commit: boolean, within: (edit: string, access: string) => Promise<T>): Promise<T> {
  const access = await token();
  const { id } = await send(new URL(edits), access, {}, Edit);
  const one = `${edits}/${encodeURIComponent(id)}`;
  let kept = false;
  try {
    const result = await within(one, access);
    if (commit) {
      await send(new URL(`${one}:commit`), access, {}, Edit);
      kept = true;
    }
    return result;
  } finally {
    if (!kept) {
      await fetch(one, { method: "DELETE", headers: { Authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(10000) })
        .then((response) => response.body?.cancel(), () => undefined);
    }
  }
}

async function write<T extends z.ZodType>(method: "PATCH", address: string, access: string, body: object, schema: T): Promise<z.output<T>> {
  let response: Response;
  try {
    response = await fetch(address, {
      method, redirect: "manual", signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${access}`, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch { throw new AdapterError("unavailable"); }
  if (!response.ok) {
    await response.body?.cancel();
    const code = ({ 400: "invalid_request", 401: "unauthorized", 403: "denied", 404: "not_found", 429: "rate_limited" } as const)[response.status as 400 | 401 | 403 | 404 | 429];
    throw new AdapterError(code ?? "unavailable");
  }
  const value = schema.safeParse(JSON.parse((await bytes(response, 2 * 1024 * 1024)).toString("utf8")));
  if (!value.success) throw new AdapterError("invalid_response");
  return value.data;
}

await serve({
  "rows.list": async ({ view, parameters }) => {
    // Play lists no apps, so this is the one read that needs no package: the key is exchanged,
    // which only a key Google still honours can do.
    if (view === "account") {
      await token();
      const email = z.object({ client_email: z.string() }).parse(JSON.parse(credential("SUPPLY_JSON_KEY_DATA"))).client_email;
      const project = email.split("@")[1]?.split(".")[0] ?? null;
      return {
        operation: "rows.list", columns: [{ key: "project", label: "Google Cloud project", kind: "text" }],
        rows: [{ id: email, title: email, link: null, values: { project } }], next: null,
      };
    }
    const edits = packageOf(parameters);
    if (view === "releases") {
      const listed = await edit(edits, false, (one, access) => json(new URL(`${one}/tracks`), access, Tracks));
      const rows = (listed.tracks ?? []).flatMap((track) => (track.releases ?? []).map((release): Row => {
        const versions = release.versionCodes ?? [];
        return {
          id: `${track.track}/${versions.join(",") || release.name || "draft"}`,
          title: release.name ?? versions.join(", "),
          link: null,
          values: {
            track: track.track, status: release.status ? release.status.replace(/([A-Z])/g, " $1").toLowerCase() : null,
            versions, rollout: release.userFraction ?? null,
          },
        };
      }));
      return { operation: "rows.list", columns: trackColumns, rows, next: null };
    }
    if (view === "listings") {
      const listed = await edit(edits, false, (one, access) => json(new URL(`${one}/listings`), access, Listings));
      return { operation: "rows.list", columns: listingColumns, rows: (listed.listings ?? []).map(listingRow), next: null };
    }
    throw new AdapterError("invalid_request");
  },
  // The listing of one language, titled by it as Play writes it (en-US): the texts given
  // replace what it had, the others stay, and the change is committed.
  "rows.add": async ({ view, parameters, title, values }) => {
    if (view !== "listings" || !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(title)) throw new AdapterError("invalid_request");
    const text = (value: Given | undefined) => {
      if (value == null) return undefined;
      if (typeof value !== "string") throw new AdapterError("invalid_request");
      return value;
    };
    const changed = { title: text(values.name), shortDescription: text(values.short), fullDescription: text(values.full) };
    if (Object.values(changed).every((value) => value === undefined)) throw new AdapterError("invalid_request");
    const listing = await edit(packageOf(parameters), true, (one, access) =>
      write("PATCH", `${one}/listings/${encodeURIComponent(title)}`, access, { language: title, ...changed }, Listing));
    return { operation: "rows.add", row: listingRow(listing) };
  },
});
