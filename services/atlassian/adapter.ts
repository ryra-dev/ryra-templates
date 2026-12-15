import { AdapterError, credential, serve, z, type Column, type Condition, type Row } from "../../adapters/src/index.ts";
import { json, send, sent } from "../../adapters/src/http.ts";

// The site is the account's own address, so it is the one thing a request's host comes from, and
// only an Atlassian cloud site is taken.
function site(): string {
  const given = credential("ATLASSIAN_SITE").trim().toLowerCase().replace(/^https:\/\//, "").replace(/\/$/, "");
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.atlassian\.net$/.test(given)) throw new AdapterError("unauthorized");
  return given;
}
const access = () => ({
  Authorization: `Basic ${Buffer.from(`${credential("ATLASSIAN_EMAIL")}:${credential("ATLASSIAN_API_TOKEN")}`).toString("base64")}`,
  Accept: "application/json",
});
const api = (path: string) => new URL(`https://${site()}/rest/api/3/${path}`);

const Named = z.object({ name: z.string() });
const Person = z.object({ displayName: z.string() }).nullish();
const Issue = z.object({
  id: z.string(),
  key: z.string(),
  fields: z.object({
    summary: z.string(),
    status: Named,
    issuetype: Named,
    priority: Named.nullish(),
    assignee: Person,
    reporter: Person,
    labels: z.array(z.string()),
    duedate: z.string().nullish(),
    created: z.string(),
    updated: z.string(),
  }),
});
type Issue = z.infer<typeof Issue>;
const FIELDS = "summary,status,issuetype,priority,assignee,reporter,labels,duedate,created,updated";
const Found = z.object({ issues: z.array(Issue), nextPageToken: z.string().nullish(), isLast: z.boolean().optional() });

const Project = z.object({ id: z.string(), key: z.string(), name: z.string(), projectTypeKey: z.string().optional() });
type Project = z.infer<typeof Project>;
const Projects = z.object({ values: z.array(Project), isLast: z.boolean(), total: z.number().int().optional() });
const Statuses = z.array(z.object({
  subtask: z.boolean(),
  statuses: z.array(z.object({ name: z.string(), statusCategory: z.object({ key: z.string() }).optional() })),
}));
const IssueTypes = z.object({
  key: z.string(),
  issueTypes: z.array(z.object({ id: z.string(), name: z.string(), subtask: z.boolean(), hierarchyLevel: z.number().int().optional() })),
});
const Transitions = z.object({ transitions: z.array(z.object({ id: z.string(), to: Named })) });

const PAGE = 100;
const PROJECT_PAGE = 50;

// A project as a view names it: its key, or its name as the chooser gives it. Jira finds either
// by the same words, and a name is unique within a site.
async function projectOf(view: string, parameters: Record<string, string>): Promise<Project> {
  const given = (parameters.project ?? "").trim();
  if (view !== "issues" || !given) throw new AdapterError("invalid_request");
  const url = api("project/search");
  url.searchParams.set("query", given);
  url.searchParams.set("maxResults", String(PROJECT_PAGE));
  const found = await json(url, access(), Projects);
  const project = found.values.find((one) => one.key.toLowerCase() === given.toLowerCase())
    ?? found.values.find((one) => one.name.toLowerCase() === given.toLowerCase());
  if (!project) throw new AdapterError("not_found");
  if (!/^[A-Z][A-Z0-9_]*$/.test(project.key)) throw new AdapterError("invalid_response");
  return project;
}

// A project's statuses across its issue types, to do first and done last, as a board's columns.
async function statuses(project: Project): Promise<string[]> {
  const types = await json(api(`project/${project.key}/statuses`), access(), Statuses);
  const rank = (key?: string) => key === "new" ? 0 : key === "done" ? 2 : 1;
  const listed = [...types.filter((one) => !one.subtask), ...types.filter((one) => one.subtask)]
    .flatMap((one) => one.statuses);
  const names = [...new Map(listed.map((one) => [one.name, rank(one.statusCategory?.key)])).entries()]
    .sort((a, b) => a[1] - b[1]).map(([name]) => name).filter((name) => name.length > 0 && name.length <= 256);
  return names.slice(0, 64);
}

const columnsFor = (states: string[]): Column[] => [
  { key: "key", label: "Key", kind: "text" },
  { key: "status", label: "Status", kind: { choice: states } },
  { key: "type", label: "Type", kind: "text" },
  { key: "priority", label: "Priority", kind: "text" },
  { key: "assignee", label: "Assignee", kind: "text" },
  { key: "reporter", label: "Reporter", kind: "text" },
  { key: "labels", label: "Labels", kind: "list" },
  { key: "due", label: "Due", kind: "date" },
  { key: "created", label: "Created", kind: "date" },
  { key: "updated", label: "Updated", kind: "date" },
];

const rowOf = (issue: Issue): Row => ({
  id: issue.id,
  title: issue.fields.summary.slice(0, 4096),
  link: `https://${site()}/browse/${encodeURIComponent(issue.key)}`,
  values: {
    key: issue.key,
    status: issue.fields.status.name,
    type: issue.fields.issuetype.name,
    priority: issue.fields.priority?.name ?? null,
    assignee: issue.fields.assignee?.displayName ?? null,
    reporter: issue.fields.reporter?.displayName ?? null,
    labels: issue.fields.labels.slice(0, 256),
    due: issue.fields.duedate ?? null,
    created: issue.fields.created,
    updated: issue.fields.updated,
  },
});

// Each condition in JQL. A negated one also keeps issues with nothing there, which JQL's own
// negation leaves out.
const fields: Record<string, { field: string; day: boolean }> = {
  status: { field: "status", day: false },
  type: { field: "issuetype", day: false },
  priority: { field: "priority", day: false },
  labels: { field: "labels", day: false },
  due: { field: "due", day: true },
  created: { field: "created", day: true },
  updated: { field: "updated", day: true },
};
const quoted = (value: string) => `"${value.replace(/["\\]/g, (c) => `\\${c}`)}"`;
const compared = { greater: [">", "<="], at_least: [">=", "<"], less: ["<", ">="], at_most: ["<=", ">"] } as const;
function clause({ key, test, value, not }: Condition): string {
  const known = fields[key];
  if (!known) throw new AdapterError("invalid_request");
  if (!known.day && (test === "is" || test === "has")) {
    return not ? `(${known.field} != ${quoted(value)} OR ${known.field} IS EMPTY)` : `${known.field} = ${quoted(value)}`;
  }
  if (!known.day || test === "is" || test === "has" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new AdapterError("invalid_request");
  const [is, isnt] = compared[test];
  return not ? `(${known.field} ${isnt} "${value}" OR ${known.field} IS EMPTY)` : `${known.field} ${is} "${value}"`;
}

// The view's own JQL narrows the project's issues, and orders them where it says how.
function jqlOf(project: Project, given: string | undefined, where: Condition[], words: string | undefined): string {
  const [narrowed = "", order] = (given ?? "").split(/\border\s+by\b/i, 2);
  const parts = [`project = ${quoted(project.key)}`, narrowed.trim() && `(${narrowed.trim()})`, ...where.map(clause),
    words?.trim() && `text ~ ${quoted(words.trim())}`].filter(Boolean);
  return `${parts.join(" AND ")} ORDER BY ${order?.trim() || "updated DESC"}`;
}

async function projects(words: string | undefined, next: string | null) {
  const start = next === null ? 0 : Number(next);
  if (!Number.isInteger(start) || start < 0 || start > 100000) throw new AdapterError("invalid_request");
  const url = api("project/search");
  url.searchParams.set("startAt", String(start));
  url.searchParams.set("maxResults", String(PROJECT_PAGE));
  url.searchParams.set("orderBy", "name");
  if (words?.trim()) url.searchParams.set("query", words.trim());
  const found = await json(url, access(), Projects);
  return {
    operation: "rows.list" as const,
    columns: [{ key: "key", label: "Key", kind: "text" }, { key: "type", label: "Type", kind: "text" }] satisfies Column[],
    rows: found.values.map((one): Row => ({
      id: one.id,
      title: one.name,
      link: `https://${site()}/browse/${encodeURIComponent(one.key)}`,
      values: { key: one.key, type: one.projectTypeKey ?? null },
    })),
    next: found.isLast ? null : String(start + found.values.length),
    ...(found.total === undefined ? {} : { total: found.total }),
  };
}

await serve({
  "rows.list": async ({ view, parameters, where, words, next }) => {
    if (view === "projects") return projects(words, next);
    const project = await projectOf(view, parameters);
    const url = api("search/jql");
    url.searchParams.set("jql", jqlOf(project, parameters.jql, where, words));
    url.searchParams.set("fields", FIELDS);
    url.searchParams.set("maxResults", String(PAGE));
    if (next !== null) url.searchParams.set("nextPageToken", next);
    const [found, states] = await Promise.all([json(url, access(), Found), statuses(project)]);
    const more = found.isLast === false && found.nextPageToken ? found.nextPageToken : null;
    return { operation: "rows.list", columns: columnsFor(states), rows: found.issues.map(rowOf), next: more };
  },
  // An issue of the project's first standard type, a task where it has one. Jira sets a new
  // issue's status by its workflow, so it takes only the title.
  "rows.add": async ({ view, parameters, title, values }) => {
    if (Object.keys(values).length > 0) throw new AdapterError("invalid_request");
    const project = await projectOf(view, parameters);
    const details = await json(api(`project/${project.key}`), access(), IssueTypes);
    const standard = details.issueTypes.filter((one) => !one.subtask && (one.hierarchyLevel ?? 0) === 0);
    const type = standard.find((one) => one.name === "Task") ?? standard[0];
    if (!type) throw new AdapterError("denied");
    const made = await send(api("issue"), access(), {
      fields: { project: { key: project.key }, issuetype: { id: type.id }, summary: title.slice(0, 255) },
    }, z.object({ id: z.string(), key: z.string() }));
    if (!/^\d+$/.test(made.id)) throw new AdapterError("invalid_response");
    const url = api(`issue/${made.id}`);
    url.searchParams.set("fields", FIELDS);
    return { operation: "rows.add", row: rowOf(await json(url, access(), Issue)) };
  },
  // Jira refuses to delete an issue with subtasks unless told to delete them too, which is
  // left as its refusal.
  "rows.remove": async ({ view, id }) => {
    await sent(issueApi(view, id, ""), access(), "DELETE");
    return { operation: "rows.remove" };
  },
  // Through the transition of the issue's workflow that ends at the status by that name.
  "rows.change": async ({ view, id, key, value }) => {
    const transitions = issueApi(view, id, "/transitions");
    if (key !== "status" || typeof value !== "string") throw new AdapterError("invalid_request");
    const offered = await json(transitions, access(), Transitions);
    const transition = offered.transitions.find((one) => one.to.name === value);
    if (!transition) throw new AdapterError("invalid_request");
    await sent(transitions, access(), "POST", { transition: { id: transition.id } });
    const url = issueApi(view, id, "");
    url.searchParams.set("fields", FIELDS);
    return { operation: "rows.change", row: rowOf(await json(url, access(), Issue)) };
  },
});

function issueApi(view: string, id: string, rest: string): URL {
  if (view !== "issues" || !/^\d{1,20}$/.test(id)) throw new AdapterError("invalid_request");
  return api(`issue/${id}${rest}`);
}
