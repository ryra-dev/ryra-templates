import { AdapterError, credential, serve, z, type Column, type Condition, type Row } from "../../adapters/src/index.ts";
import { httpsHost, json } from "../../adapters/src/http.ts";

const API = "https://api.vercel.com";
const PAGE = 100;

// The states Vercel's `state` parameter takes, in the order a board shows them. A deployment is
// also `DELETED`, which the parameter does not take.
const narrowed = ["QUEUED", "INITIALIZING", "BUILDING", "READY", "ERROR", "CANCELED", "BLOCKED"] as const;
const State = z.enum([...narrowed, "DELETED"]);
const states = State.options.map((one) => one.toLowerCase());

const Deployment = z.object({
  uid: z.string(),
  name: z.string(),
  url: z.string().nullable(),
  created: z.number(),
  readyState: State,
  target: z.string().nullable().optional(),
  inspectorUrl: z.string().nullable(),
  creator: z.object({ uid: z.string(), username: z.string().optional(), name: z.string().optional() }),
  meta: z.record(z.string(), z.string()).optional(),
});
// Deployments are paged by the creation time of the last one, projects by that or a token.
const Deployments = z.object({
  deployments: z.array(Deployment),
  pagination: z.object({ next: z.number().nullable() }),
});
const Project = z.object({
  id: z.string(),
  name: z.string(),
  framework: z.string().nullable().optional(),
  updatedAt: z.number().optional(),
  link: z.object({
    org: z.string().optional(), owner: z.string().optional(), repo: z.string().optional(),
    slug: z.string().optional(), projectNameWithNamespace: z.string().optional(),
  }).optional(),
  latestDeployments: z.array(z.object({ readyState: State })).optional(),
  targets: z.record(z.string(), z.object({ alias: z.array(z.string()).optional() }).nullable()).optional(),
});
const Projects = z.object({
  projects: z.array(Project),
  pagination: z.object({ next: z.union([z.string(), z.number()]).nullable() }),
});

const deploymentColumns: Column[] = [
  { key: "state", label: "State", kind: { choice: states } },
  { key: "target", label: "Target", kind: "text" },
  { key: "branch", label: "Branch", kind: "text" },
  { key: "commit", label: "Commit", kind: "text" },
  { key: "creator", label: "Creator", kind: "text" },
  { key: "created", label: "Created", kind: "date" },
];
const projectColumns: Column[] = [
  { key: "framework", label: "Framework", kind: "text" },
  { key: "repository", label: "Repository", kind: "text" },
  { key: "state", label: "Latest deployment", kind: { choice: states } },
  { key: "production", label: "Production", kind: "text" },
  { key: "updated", label: "Updated", kind: "date" },
];

// Vercel keeps what a deployment's commit says under keys named for the Git host it came from.
const fromGit = (meta: Record<string, string> | undefined, what: string): string | null => {
  for (const host of ["github", "gitlab", "bitbucket", "git"]) {
    const value = meta?.[`${host}Commit${what}`];
    if (value) return value;
  }
  return null;
};

function scoped(path: string, team: string | undefined): URL {
  const url = new URL(path, API);
  if (team) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(team)) throw new AdapterError("invalid_request");
    url.searchParams.set(team.startsWith("team_") ? "teamId" : "slug", team);
  }
  return url;
}

// The states left after every condition on them, as Vercel's `state` parameter takes them.
function wanted(where: Condition[]): string[] {
  let kept: string[] = [...narrowed];
  for (const { key, test, value, not } of where) {
    if (key !== "state" || test !== "is") throw new AdapterError("invalid_request");
    kept = kept.filter((state) => (state.toLowerCase() === value) !== not);
  }
  return kept;
}

async function deployments(parameters: Record<string, string>, where: Condition[], next: string | null) {
  const url = scoped("/v7/deployments", parameters.team);
  url.searchParams.set("limit", String(PAGE));
  // Vercel takes a project's name where it takes its id.
  const project = parameters.project ?? "";
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(project)) throw new AdapterError("invalid_request");
  url.searchParams.set("projectId", project);
  if (where.length > 0) {
    const kept = wanted(where);
    if (kept.length === 0) return { operation: "rows.list" as const, columns: deploymentColumns, rows: [], next: null };
    url.searchParams.set("state", kept.join(","));
  }
  if (next !== null) {
    if (!/^\d{1,16}$/.test(next)) throw new AdapterError("invalid_request");
    url.searchParams.set("until", next);
  }
  const listed = await json(url, credential("VERCEL_TOKEN"), Deployments);
  const rows = listed.deployments.map((one): Row => ({
    id: one.uid,
    title: fromGit(one.meta, "Message")?.split("\n")[0] ?? one.url ?? one.uid,
    link: one.inspectorUrl && httpsHost(one.inspectorUrl, (host) => host === "vercel.com") ? one.inspectorUrl : null,
    values: {
      state: one.readyState.toLowerCase(),
      target: one.target ?? "preview",
      branch: fromGit(one.meta, "Ref"),
      commit: fromGit(one.meta, "Sha")?.slice(0, 7) ?? null,
      creator: one.creator.username ?? one.creator.name ?? null,
      created: new Date(one.created).toISOString(),
    },
  }));
  const more = listed.pagination.next !== null && listed.deployments.length > 0;
  return { operation: "rows.list" as const, columns: deploymentColumns, rows, next: more ? String(listed.pagination.next) : null };
}

async function projects(parameters: Record<string, string>, words: string | undefined, next: string | null) {
  const url = scoped("/v10/projects", parameters.team);
  url.searchParams.set("limit", String(PAGE));
  if (words?.trim()) url.searchParams.set("search", words.trim());
  if (next !== null) {
    if (!/^[A-Za-z0-9=]{1,512}$/.test(next)) throw new AdapterError("invalid_request");
    url.searchParams.set("from", next);
  }
  const listed = await json(url, credential("VERCEL_TOKEN"), Projects);
  const rows = listed.projects.map((one): Row => {
    const link = one.link;
    const owner = link?.org ?? link?.owner;
    const production = one.targets?.production?.alias?.[0] ?? null;
    return {
      id: one.id,
      title: one.name,
      link: production && httpsHost(`https://${production}`, () => true) ? `https://${production}` : null,
      values: {
        framework: one.framework ?? null,
        repository: owner && (link?.repo ?? link?.slug) ? `${owner}/${link?.repo ?? link?.slug}` : link?.projectNameWithNamespace ?? null,
        state: one.latestDeployments?.[0]?.readyState.toLowerCase() ?? null,
        production,
        updated: one.updatedAt === undefined ? null : new Date(one.updatedAt).toISOString(),
      },
    };
  });
  const more = listed.pagination.next !== null && listed.projects.length > 0;
  return { operation: "rows.list" as const, columns: projectColumns, rows, next: more ? String(listed.pagination.next) : null };
}

await serve({
  "rows.list": async ({ view, parameters, where, words, next }) => {
    if (view === "deployments") return deployments(parameters, where, next);
    if (view === "projects") return projects(parameters, words, next);
    throw new AdapterError("invalid_request");
  },
});
