import { AdapterError, credential, serve, stamp, z, type Column, type Row } from "../../adapters/src/index.ts";
import { serviceAccount } from "../../adapters/src/auth.ts";
import { json } from "../../adapters/src/http.ts";

const PAGE = 100;
// An instance is listed with its whole metadata, startup scripts included, so fewer are asked
// for at a time and a page of them may be far larger than other answers.
const INSTANCES = 50;
const ROOMY = 32 * 1024 * 1024;
// Reading only, whatever roles the service account holds.
const SCOPES = "https://www.googleapis.com/auth/cloud-platform.read-only https://www.googleapis.com/auth/compute.readonly";

const token = () => serviceAccount(credential("GOOGLE_CREDENTIALS"), SCOPES);

const said = (value: string) => value.toLowerCase().replaceAll("_", " ");
const last = (path: string | undefined) => path?.split("/").pop() || null;

const Project = z.object({
  name: z.string(),
  projectId: z.string(),
  displayName: z.string().optional(),
  state: z.string().optional(),
  parent: z.string().optional(),
  createTime: z.string().optional(),
});
// Google leaves out a list that is empty and a token when there is no next page.
const Projects = z.object({ projects: z.array(Project).optional(), nextPageToken: z.string().optional() });
const Instance = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string().optional(),
  zone: z.string().optional(),
  machineType: z.string().optional(),
  creationTimestamp: z.string().optional(),
  networkInterfaces: z.array(z.object({
    networkIP: z.string().optional(),
    accessConfigs: z.array(z.object({ natIP: z.string().optional() })).optional(),
  })).optional(),
});
// Instances by zone, each zone with its instances or with a warning that it has none.
const Aggregated = z.object({
  items: z.record(z.string(), z.object({ instances: z.array(Instance).optional() })).optional(),
  nextPageToken: z.string().optional(),
});

const projectColumns: Column[] = [
  { key: "name", label: "Name", kind: "text" },
  { key: "state", label: "State", kind: { choice: ["active", "delete requested"] } },
  { key: "parent", label: "Parent", kind: "text" },
  { key: "created", label: "Created", kind: "date" },
];
// Compute Engine's states, from being made to gone.
const statuses = [
  "pending", "provisioning", "staging", "running", "repairing", "pending stop", "stopping", "stopped",
  "suspending", "suspended", "deprovisioning", "terminated",
];
const instanceColumns: Column[] = [
  { key: "status", label: "Status", kind: { choice: statuses } },
  { key: "type", label: "Type", kind: "text" },
  { key: "zone", label: "Zone", kind: "text" },
  { key: "address", label: "External IP", kind: "text" },
  { key: "internal", label: "Internal IP", kind: "text" },
  { key: "created", label: "Created", kind: "date" },
];

// A project is titled by its ID, which no two share and which `instances` takes; the name
// somebody gave it is a column. Google's own search matches a whole name or its start, so words
// keep the projects whose ID or name holds each one, and every page is read for them.
async function projects(words: string | undefined, next: string | null) {
  const url = new URL("https://cloudresourcemanager.googleapis.com/v3/projects:search");
  url.searchParams.set("pageSize", String(PAGE));
  if (next !== null) url.searchParams.set("pageToken", next);
  const listed = await json(url, await token(), Projects);
  const wanted = (words ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const rows = (listed.projects ?? [])
    .filter((one) => wanted.every((word) => `${one.projectId} ${one.displayName ?? ""}`.toLowerCase().includes(word)))
    .map((one): Row => ({
      id: one.name,
      title: one.projectId,
      link: null,
      values: {
        name: one.displayName ?? null,
        state: one.state ? said(one.state) : null,
        parent: one.parent ?? null,
        created: stamp(one.createTime),
      },
    }));
  return { operation: "rows.list" as const, columns: projectColumns, rows, next: listed.nextPageToken || null };
}

async function instances(parameters: Record<string, string>, next: string | null) {
  // A project's ID, an older one with its domain before a colon, or its number.
  const project = parameters.project ?? "";
  if (!/^[a-z0-9][a-z0-9.:-]{0,62}$/.test(project)) throw new AdapterError("invalid_request");
  // Without `returnPartialSuccess`, which Google suggests: a zone that cannot be read then fails
  // the view rather than leaving its instances out of one that looks whole.
  const url = new URL(`https://compute.googleapis.com/compute/v1/projects/${encodeURIComponent(project)}/aggregated/instances`);
  url.searchParams.set("maxResults", String(INSTANCES));
  if (next !== null) url.searchParams.set("pageToken", next);
  const listed = await json(url, await token(), Aggregated, ROOMY);
  const rows = Object.values(listed.items ?? {}).flatMap((zone) => zone.instances ?? []).map((one): Row => {
    const interfaces = one.networkInterfaces ?? [];
    return {
      id: one.id,
      title: one.name,
      link: null,
      values: {
        status: one.status ? said(one.status) : null,
        type: last(one.machineType),
        zone: last(one.zone),
        address: interfaces.flatMap((nic) => nic.accessConfigs ?? []).find((config) => config.natIP)?.natIP ?? null,
        internal: interfaces[0]?.networkIP ?? null,
        created: stamp(one.creationTimestamp),
      },
    };
  });
  return { operation: "rows.list" as const, columns: instanceColumns, rows, next: listed.nextPageToken || null };
}

// The key says which project its service account lives in, so nothing is asked. An account
// lives in one project for good and may be given roles in others, which the key does not say.
function account() {
  let project: string | undefined;
  try { project = z.object({ project_id: z.string().min(1) }).parse(JSON.parse(credential("GOOGLE_CREDENTIALS"))).project_id; } catch { /* A key that names no project tells nothing. */ }
  const rows: Row[] = project === undefined ? [] : [{ id: project, title: `Project ${project}`, link: null, values: {} }];
  return { operation: "rows.list" as const, columns: [], rows, next: null };
}

await serve({
  "rows.list": async ({ view, parameters, words, next }) => {
    if (view === "account" && next === null) return account();
    if (view === "projects") return projects(words, next);
    if (view === "instances") return instances(parameters, next);
    throw new AdapterError("invalid_request");
  },
});
