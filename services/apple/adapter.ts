import { AdapterError, credential, serve, stamp, z, type Column, type Row } from "../../adapters/src/index.ts";
import { httpsHost, json, send, sent } from "../../adapters/src/http.ts";

type Given = Row["values"][string];

const API = "https://api.appstoreconnect.apple.com";
const PAGE = 200;

const base64url = (value: string | ArrayBuffer) =>
  Buffer.from(typeof value === "string" ? value : new Uint8Array(value)).toString("base64url");

// A token signed with the team's key, which is all the API asks for. Apple refuses one that
// lives longer than twenty minutes. The key is read whether or not its line breaks survived
// being pasted.
async function token(): Promise<string> {
  const kid = credential("APP_STORE_CONNECT_API_KEY_KEY_ID").trim();
  const iss = credential("APP_STORE_CONNECT_API_KEY_ISSUER_ID").trim();
  const now = Math.floor(Date.now() / 1000);
  const unsigned = [
    { alg: "ES256", kid, typ: "JWT" },
    { iss, iat: now, exp: now + 600, aud: "appstoreconnect-v1" },
  ].map((part) => base64url(JSON.stringify(part))).join(".");
  try {
    const signer = await crypto.subtle.importKey(
      "pkcs8", Buffer.from(credential("APP_STORE_CONNECT_API_KEY_KEY").replace(/-----[A-Z ]+-----|\s/g, ""), "base64"),
      { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"],
    );
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signer, new TextEncoder().encode(unsigned));
    return `${unsigned}.${base64url(signature)}`;
  } catch { throw new AdapterError("unauthorized"); }
}

// Apple writes IOS_APP_STORE and Ryra shows "ios app store"; either is taken for a new row.
const said = (value: string | undefined) => value ? value.toLowerCase().replaceAll("_", " ") : null;
const coded = (value: Given | undefined): string => {
  if (typeof value !== "string" || !/^[A-Za-z0-9_ -]{1,64}$/.test(value.trim())) throw new AdapterError("invalid_request");
  return value.trim().toUpperCase().replace(/[ -]+/g, "_");
};

const Ref = z.object({ type: z.string(), id: z.string() });
const resource = <T extends z.ZodRawShape>(attributes: T) => z.object({
  id: z.string().min(1),
  attributes: z.object(attributes),
  relationships: z.record(z.string(), z.object({ data: z.union([Ref, z.array(Ref)]).nullish() })).optional(),
});
const listOf = <T extends z.ZodType>(one: T) => z.object({
  data: z.array(one),
  included: z.array(z.object({ type: z.string(), id: z.string(), attributes: z.record(z.string(), z.unknown()).optional() })).optional(),
  links: z.object({ next: z.string().optional() }).optional(),
});

const App = resource({ name: z.string().optional(), bundleId: z.string().optional(), sku: z.string().optional(), primaryLocale: z.string().optional() });
const BundleId = resource({ name: z.string().optional(), identifier: z.string(), platform: z.string().optional(), seedId: z.string().optional() });
const Capability = resource({ capabilityType: z.string() });
const Certificate = resource({
  name: z.string().optional(), displayName: z.string().optional(), certificateType: z.string().optional(),
  serialNumber: z.string().optional(), expirationDate: z.string().optional(),
});
const Profile = resource({
  name: z.string().optional(), profileType: z.string().optional(), profileState: z.string().optional(),
  uuid: z.string().optional(), createdDate: z.string().optional(), expirationDate: z.string().optional(),
});

const appColumns: Column[] = [
  { key: "bundle", label: "Bundle ID", kind: "text" },
  { key: "sku", label: "SKU", kind: "text" },
  { key: "locale", label: "Primary language", kind: "text" },
];
const bundleColumns: Column[] = [
  { key: "name", label: "Name", kind: "text" },
  { key: "platform", label: "Platform", kind: { choice: ["ios", "mac os", "universal"] } },
  { key: "prefix", label: "Team prefix", kind: "text" },
];
const capabilityColumns: Column[] = [];
const certificateColumns: Column[] = [
  { key: "type", label: "Type", kind: "text" },
  { key: "serial", label: "Serial number", kind: "text" },
  { key: "expires", label: "Expires", kind: "date" },
];
const profileColumns: Column[] = [
  { key: "type", label: "Type", kind: "text" },
  { key: "state", label: "State", kind: { choice: ["active", "invalid"] } },
  { key: "bundle", label: "Bundle ID", kind: "text" },
  { key: "certificates", label: "Certificates", kind: "list" },
  { key: "uuid", label: "UUID", kind: "text" },
  { key: "created", label: "Created", kind: "date" },
  { key: "expires", label: "Expires", kind: "date" },
];

const appRow = (one: z.infer<typeof App>): Row => ({
  id: one.id, title: one.attributes.name ?? one.id, link: `https://appstoreconnect.apple.com/apps/${encodeURIComponent(one.id)}`,
  values: { bundle: one.attributes.bundleId ?? null, sku: one.attributes.sku ?? null, locale: one.attributes.primaryLocale ?? null },
});
// A bundle ID is titled by its identifier, which is what `capabilities` and a new profile take.
const bundleRow = (one: z.infer<typeof BundleId>): Row => ({
  id: one.id, title: one.attributes.identifier, link: null,
  values: { name: one.attributes.name ?? null, platform: said(one.attributes.platform), prefix: one.attributes.seedId ?? null },
});
const capabilityRow = (one: z.infer<typeof Capability>): Row => ({
  id: one.id, title: said(one.attributes.capabilityType) ?? one.id, link: null, values: {},
});
// A certificate's ID is what a new profile takes under `certificates`.
const certificateRow = (one: z.infer<typeof Certificate>): Row => ({
  id: one.id, title: one.attributes.displayName ?? one.attributes.name ?? one.id, link: null,
  values: { type: said(one.attributes.certificateType), serial: one.attributes.serialNumber ?? null, expires: stamp(one.attributes.expirationDate) },
});
const related = (one: { relationships?: Record<string, { data?: unknown }> }, name: string): z.infer<typeof Ref>[] => {
  const data = one.relationships?.[name]?.data;
  return Array.isArray(data) ? data : data ? [data as z.infer<typeof Ref>] : [];
};
const profileRow = (one: z.infer<typeof Profile>, identifiers: Map<string, string>): Row => ({
  id: one.id, title: one.attributes.name ?? one.id, link: null,
  values: {
    type: said(one.attributes.profileType), state: said(one.attributes.profileState),
    bundle: related(one, "bundleId").map((ref) => identifiers.get(ref.id) ?? null)[0] ?? null,
    certificates: related(one, "certificates").map((ref) => ref.id),
    uuid: one.attributes.uuid ?? null, created: stamp(one.attributes.createdDate), expires: stamp(one.attributes.expirationDate),
  },
});

// A page of a list: the first, or the one Apple gave the address of, which has to be Apple's.
async function page<T extends z.ZodType>(first: URL, next: string | null, one: T) {
  if (next !== null && !httpsHost(next, (host) => host === "api.appstoreconnect.apple.com")) throw new AdapterError("invalid_request");
  return json(next === null ? first : new URL(next), await token(), listOf(one));
}
function listing(path: string, query: Record<string, string> = {}): URL {
  const url = new URL(API + path);
  url.searchParams.set("limit", String(PAGE));
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return url;
}

// The bundle ID with exactly this identifier. Apple's filter also answers those that begin
// with it.
async function bundleOf(identifier: Given | undefined): Promise<z.infer<typeof BundleId>> {
  if (typeof identifier !== "string" || !/^[A-Za-z0-9.*-]{1,155}$/.test(identifier)) throw new AdapterError("invalid_request");
  const found = await json(listing("/v1/bundleIds", { "filter[identifier]": identifier }), await token(), listOf(BundleId));
  const exact = found.data.find((one) => one.attributes.identifier === identifier);
  if (!exact) throw new AdapterError("not_found");
  return exact;
}

await serve({
  "rows.list": async ({ view, parameters, next }) => {
    const answer = (columns: Column[], rows: Row[], listed: { links?: { next?: string } }) =>
      ({ operation: "rows.list" as const, columns, rows, next: listed.links?.next || null });
    if (view === "apps") {
      const listed = await page(listing("/v1/apps"), next, App);
      return answer(appColumns, listed.data.map(appRow), listed);
    }
    if (view === "bundle-ids") {
      const listed = await page(listing("/v1/bundleIds", { sort: "identifier" }), next, BundleId);
      return answer(bundleColumns, listed.data.map(bundleRow), listed);
    }
    if (view === "capabilities") {
      const bundle = next === null ? await bundleOf(parameters.bundle) : null;
      // Apple refuses `limit` on this one list, and answers it whole.
      const listed = await page(new URL(`${API}/v1/bundleIds/${encodeURIComponent(bundle?.id ?? "")}/bundleIdCapabilities`), next, Capability);
      return answer(capabilityColumns, listed.data.map(capabilityRow), listed);
    }
    if (view === "certificates") {
      const listed = await page(listing("/v1/certificates"), next, Certificate);
      return answer(certificateColumns, listed.data.map(certificateRow), listed);
    }
    if (view === "profiles") {
      // Without the profile's own content, which is the whole signed file for each.
      const listed = await page(listing("/v1/profiles", {
        include: "bundleId,certificates", "fields[profiles]": "name,profileType,profileState,uuid,createdDate,expirationDate,bundleId,certificates",
        "fields[bundleIds]": "identifier", "fields[certificates]": "serialNumber", "limit[certificates]": "50",
      }), next, Profile);
      const identifiers = new Map((listed.included ?? []).filter((one) => one.type === "bundleIds")
        .map((one) => [one.id, String(one.attributes?.identifier ?? "")]));
      return answer(profileColumns, listed.data.map((one) => profileRow(one, identifiers)), listed);
    }
    throw new AdapterError("invalid_request");
  },
  "rows.add": async ({ view, parameters, title, values }) => {
    if (view === "bundle-ids") {
      // Registered under its identifier, named as given or after it.
      if (!/^[A-Za-z0-9.-]{1,155}$/.test(title)) throw new AdapterError("invalid_request");
      const name = typeof values.name === "string" && values.name.trim() ? values.name.trim() : title.replaceAll(".", " ");
      const made = await send(new URL(`${API}/v1/bundleIds`), await token(), { data: {
        // Apple asks for a platform and registers every identifier as universal whatever it is.
        type: "bundleIds", attributes: { identifier: title, name, platform: "IOS" },
      } }, z.object({ data: BundleId }));
      return { operation: "rows.add", row: bundleRow(made.data) };
    }
    if (view === "capabilities") {
      const bundle = await bundleOf(parameters.bundle);
      const made = await send(new URL(`${API}/v1/bundleIdCapabilities`), await token(), { data: {
        type: "bundleIdCapabilities", attributes: { capabilityType: coded(title) },
        relationships: { bundleId: { data: { type: "bundleIds", id: bundle.id } } },
      } }, z.object({ data: Capability }));
      return { operation: "rows.add", row: capabilityRow(made.data) };
    }
    if (view === "profiles") {
      const bundle = await bundleOf(values.bundle);
      const certificates = values.certificates;
      if (!Array.isArray(certificates) || certificates.length === 0 || certificates.some((id) => !/^[A-Za-z0-9]{1,64}$/.test(id))) {
        throw new AdapterError("invalid_request");
      }
      const made = await send(new URL(`${API}/v1/profiles`), await token(), { data: {
        type: "profiles", attributes: { name: title, profileType: coded(values.type) },
        relationships: {
          bundleId: { data: { type: "bundleIds", id: bundle.id } },
          certificates: { data: certificates.map((id) => ({ type: "certificates", id })) },
        },
      } }, z.object({ data: Profile }));
      const row = profileRow(made.data, new Map());
      return { operation: "rows.add", row: { ...row, values: { ...row.values, bundle: bundle.attributes.identifier, certificates } } };
    }
    throw new AdapterError("invalid_request");
  },
  "rows.remove": async ({ view, id }) => {
    const path = new Map([["bundle-ids", "bundleIds"], ["capabilities", "bundleIdCapabilities"], ["profiles", "profiles"]]).get(view);
    if (!path || !/^[A-Za-z0-9_]{1,128}$/.test(id)) throw new AdapterError("invalid_request");
    await sent(new URL(`${API}/v1/${path}/${id}`), await token(), "DELETE");
    return { operation: "rows.remove" };
  },
});
