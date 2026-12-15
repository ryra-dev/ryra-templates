import { AdapterError, credential, serve, z, type Column, type Condition, type Row } from "../../adapters/src/index.ts";
import { json, send } from "../../adapters/src/http.ts";

const API = "https://api.linear.app/graphql";
// Ryra takes a page as one read, so a page is what a team's board shows at first. A hundred
// issues with their labels come to about 3600 of the 10000 points Linear allows one query: a
// property is a tenth of a point, an object one, and a connection multiplies what is under it.
const PAGE = 100;

// A personal key is sent as it is, without Bearer. Linear refuses a GET without a header like
// the second as a possible cross-site request, and a GET is retried where a POST is not.
const access = () => ({ Authorization: credential("LINEAR_API_KEY"), "apollo-require-preflight": "true" });

// Linear answers a refusal as errors beside no data, with a code saying which.
const answer = <T extends z.ZodType>(data: T) => z.object({
  data: data.nullable().optional(),
  errors: z.array(z.object({ extensions: z.object({ code: z.string().optional() }).optional() })).optional(),
});
function data<T>(read: { data?: T | null; errors?: { extensions?: { code?: string } }[] }): T {
  const code = read.errors?.[0]?.extensions?.code;
  if (code === "AUTHENTICATION_ERROR") throw new AdapterError("unauthorized");
  if (code === "FORBIDDEN") throw new AdapterError("denied");
  if (code === "RATELIMITED") throw new AdapterError("rate_limited");
  if (read.errors?.length || read.data == null) throw new AdapterError("invalid_request");
  return read.data;
}

// A POST, which Linear takes without the preflight header and which is never retried.
async function mutate<T extends z.ZodType>(text: string, variables: object, shape: T): Promise<z.output<T>> {
  return data(await send(new URL(API), { Authorization: credential("LINEAR_API_KEY") }, { query: text, variables }, answer(shape)));
}

async function query<T extends z.ZodType>(text: string, variables: object, shape: T): Promise<z.output<T>> {
  const url = new URL(API);
  url.searchParams.set("query", text);
  url.searchParams.set("variables", JSON.stringify(variables));
  return data(await json(url, access(), answer(shape)));
}

const Page = z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() });
const nodes = <T extends z.ZodType>(item: T) => z.object({ nodes: z.array(item) });

const FIELDS = `id identifier title url priority estimate dueDate createdAt updatedAt
  state { name } assignee { name } project { name } labels(first: 25) { nodes { name } }`;
const Issue = z.object({
  id: z.string(),
  identifier: z.string(),
  title: z.string(),
  url: z.string(),
  priority: z.number(),
  estimate: z.number().nullable(),
  dueDate: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  state: z.object({ name: z.string() }),
  assignee: z.object({ name: z.string() }).nullable(),
  project: z.object({ name: z.string() }).nullable(),
  labels: nodes(z.object({ name: z.string() })),
});
type Issue = z.infer<typeof Issue>;
const State = z.object({ id: z.string(), name: z.string(), type: z.string(), position: z.number() });

// Linear's own order of priorities, which it numbers 1 to 4 from urgent, and 0 for none.
const PRIORITIES = ["Urgent", "High", "Medium", "Low", "No priority"];
const priorityName = (priority: number) => PRIORITIES[priority === 0 ? 4 : priority - 1] ?? "No priority";
const priorityNumber = (name: string) => {
  const at = PRIORITIES.indexOf(name);
  if (at < 0) throw new AdapterError("invalid_request");
  return at === 4 ? 0 : at + 1;
};

// A board of a team's issues has its statuses as Linear draws them: by kind, then the team's order.
const KINDS = ["triage", "backlog", "unstarted", "started", "completed", "canceled"];
const workflow = (states: z.infer<typeof State>[]) => [...new Set([...states]
  .sort((a, b) => (KINDS.indexOf(a.type) - KINDS.indexOf(b.type)) || a.position - b.position)
  .map((state) => state.name).filter((name) => name.length > 0 && name.length <= 256))];

const row = (issue: Issue): Row => ({
  id: issue.id,
  title: issue.title,
  link: issue.url,
  values: {
    identifier: issue.identifier,
    state: issue.state.name,
    priority: priorityName(issue.priority),
    assignee: issue.assignee?.name ?? null,
    labels: issue.labels.nodes.map((label) => label.name),
    project: issue.project?.name ?? null,
    estimate: issue.estimate,
    due: issue.dueDate,
    created: issue.createdAt,
    updated: issue.updatedAt,
  },
});

// A view names its team as a person reads it, by its name or its key.
const named = (team: string | undefined) => {
  if (!team) throw new AdapterError("invalid_request");
  return { or: [{ name: { eqIgnoreCase: team } }, { key: { eqIgnoreCase: team } }] };
};
const TeamStates = z.object({ id: z.string(), states: nodes(State) });
function one<T>(teams: { nodes: T[] }): T {
  if (teams.nodes.length === 0) throw new AdapterError("not_found");
  if (teams.nodes.length > 1) throw new AdapterError("invalid_request");
  return teams.nodes[0]!;
}

const day = /^\d{4}-\d{2}-\d{2}$/;
const opposite = { greater: "at_most", at_least: "less", less: "at_least", at_most: "greater" } as const;
const compared = { greater: "gt", at_least: "gte", less: "lt", at_most: "lte" } as const;
const midnight = (value: string, days = 0) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) throw new AdapterError("invalid_request");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
};

// Each condition as an IssueFilter, which has no negation of its own: a negated test is its
// opposite, and where the field may be empty, an empty one meets it too.
function filtered({ key, test, value, not }: Condition): object {
  if (key === "state" && test === "is") return { state: { name: { [not ? "neq" : "eq"]: value } } };
  if (key === "assignee" && test === "is") {
    return not ? { or: [{ assignee: { null: true } }, { assignee: { name: { neq: value } } }] } : { assignee: { name: { eq: value } } };
  }
  if (key === "labels" && test === "has") {
    return not ? { labels: { every: { name: { neq: value } } } } : { labels: { some: { name: { eq: value } } } };
  }
  if (key === "priority" && test === "is") return { priority: { [not ? "neq" : "eq"]: priorityNumber(value) } };
  if (test === "is" || test === "has" || !day.test(value)) throw new AdapterError("invalid_request");
  const wanted = not ? opposite[test] : test;
  if (key === "due") {
    const due = { dueDate: { [compared[wanted]]: value } };
    return not ? { or: [{ dueDate: { null: true } }, due] } : due;
  }
  if (key !== "created" && key !== "updated") throw new AdapterError("invalid_request");
  // A day of a time is the whole of that day, in UTC.
  const field = key === "created" ? "createdAt" : "updatedAt";
  const bound = {
    greater: { gte: midnight(value, 1) }, at_least: { gte: midnight(value) },
    less: { lt: midnight(value) }, at_most: { lt: midnight(value, 1) },
  }[wanted];
  return { [field]: bound };
}

async function issues(parameters: Record<string, string>, where: Condition[], words: string | undefined, next: string | null) {
  const team = named(parameters.team);
  const filter = { and: [{ team }, ...where.map(filtered), ...(words?.trim() ? [{ searchableContent: { contains: words.trim() } }] : [])] };
  const read = await query(`query Issues($team: TeamFilter!, $filter: IssueFilter!, $after: String) {
    teams(filter: $team, first: 2) { nodes { id states(first: 100) { nodes { id name type position } } } }
    issues(filter: $filter, first: ${PAGE}, after: $after, orderBy: updatedAt) { nodes { ${FIELDS} } pageInfo { hasNextPage endCursor } }
  }`, { team, filter, after: next }, z.object({
    teams: nodes(TeamStates),
    issues: z.object({ nodes: z.array(Issue), pageInfo: Page }),
  }));
  const states = workflow(one(read.teams).states.nodes);
  const columns: Column[] = [
    { key: "identifier", label: "ID", kind: "text" },
    { key: "state", label: "Status", kind: states.length > 0 && states.length <= 64 ? { choice: states } : "text" },
    { key: "priority", label: "Priority", kind: { choice: PRIORITIES } },
    { key: "assignee", label: "Assignee", kind: "text" },
    { key: "labels", label: "Labels", kind: "list" },
    { key: "project", label: "Project", kind: "text" },
    { key: "estimate", label: "Estimate", kind: "number" },
    { key: "due", label: "Due", kind: "date" },
    { key: "created", label: "Created", kind: "date" },
    { key: "updated", label: "Updated", kind: "date" },
  ];
  const { hasNextPage, endCursor } = read.issues.pageInfo;
  return { operation: "rows.list" as const, columns, rows: read.issues.nodes.map(row), next: hasNextPage ? endCursor : null };
}

async function teams(words: string | undefined, next: string | null) {
  const wanted = words?.trim();
  const filter = wanted ? { or: [{ name: { containsIgnoreCase: wanted } }, { key: { containsIgnoreCase: wanted } }] } : null;
  const read = await query(`query Teams($filter: TeamFilter, $after: String) {
    organization { urlKey }
    teams(filter: $filter, first: 100, after: $after) { nodes { id name key description } pageInfo { hasNextPage endCursor } }
  }`, { filter, after: next }, z.object({
    organization: z.object({ urlKey: z.string() }),
    teams: z.object({
      nodes: z.array(z.object({ id: z.string(), name: z.string(), key: z.string(), description: z.string().nullable() })),
      pageInfo: Page,
    }),
  }));
  const columns: Column[] = [
    { key: "key", label: "Key", kind: "text" },
    { key: "description", label: "Description", kind: "text" },
  ];
  const workspace = encodeURIComponent(read.organization.urlKey);
  const rows = read.teams.nodes.map((team): Row => ({
    id: team.id,
    title: team.name,
    link: `https://linear.app/${workspace}/team/${encodeURIComponent(team.key)}/active`,
    values: { key: team.key, description: team.description },
  }));
  const { hasNextPage, endCursor } = read.teams.pageInfo;
  return { operation: "rows.list" as const, columns, rows, next: hasNextPage ? endCursor : null };
}

await serve({
  "rows.list": async ({ view, parameters, where, words, next }) => {
    if (view === "teams") return teams(words, next);
    if (view !== "issues") throw new AdapterError("invalid_request");
    return issues(parameters, where, words, next);
  },
  // An issue in the view's team. A status or label the team does not have is left out rather
  // than refusing the issue, which Ryra reads from the row it answers with.
  "rows.add": async ({ view, parameters, title, values }) => {
    if (view !== "issues") throw new AdapterError("invalid_request");
    const { state, priority, labels = [], due } = values;
    if (!Array.isArray(labels)) throw new AdapterError("invalid_request");
    if (state != null && typeof state !== "string") throw new AdapterError("invalid_request");
    if (priority != null && typeof priority !== "string") throw new AdapterError("invalid_request");
    if (due != null && (typeof due !== "string" || !day.test(due))) throw new AdapterError("invalid_request");
    const team = named(parameters.team);
    const found = await query(`query Team($team: TeamFilter!, $labels: [String!]!) {
      teams(filter: $team, first: 2) { nodes { id states(first: 100) { nodes { id name type position } } } }
      issueLabels(filter: { name: { in: $labels } }, first: 100) { nodes { id name team { id } } }
    }`, { team, labels }, z.object({
      teams: nodes(TeamStates),
      issueLabels: nodes(z.object({ id: z.string(), name: z.string(), team: z.object({ id: z.string() }).nullable() })),
    }));
    const { id: teamId, states } = one(found.teams);
    const stateId = state ? states.nodes.find((one) => one.name === state)?.id : undefined;
    const labelIds = found.issueLabels.nodes
      .filter((label) => label.team === null || label.team.id === teamId).map((label) => label.id);
    const input = {
      teamId, title, labelIds,
      ...(stateId ? { stateId } : {}),
      ...(priority ? { priority: priorityNumber(priority) } : {}),
      ...(due ? { dueDate: due } : {}),
    };
    const made = await mutate(`mutation Create($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { ${FIELDS} } } }`,
      { input }, z.object({ issueCreate: z.object({ success: z.boolean(), issue: Issue.nullable() }) }));
    const issue = made.issueCreate.issue;
    if (!issue) throw new AdapterError("invalid_response");
    return { operation: "rows.add", row: row(issue) };
  },
  "rows.remove": async ({ view, id }) => {
    const issue = issueId(view, id);
    const done = await mutate(`mutation Delete($id: String!) { issueDelete(id: $id) { success } }`, { id: issue },
      z.object({ issueDelete: z.object({ success: z.boolean() }) }));
    if (!done.issueDelete.success) throw new AdapterError("invalid_response");
    return { operation: "rows.remove" };
  },
  // To a status of the issue's own team, by its name.
  "rows.change": async ({ view, id, key, value }) => {
    const issue = issueId(view, id);
    if (key !== "state" || typeof value !== "string") throw new AdapterError("invalid_request");
    const found = await query(`query States($id: String!) { issue(id: $id) { team { states(first: 100) { nodes { id name type position } } } } }`,
      { id: issue }, z.object({ issue: z.object({ team: z.object({ states: nodes(State) }) }) }));
    const stateId = found.issue.team.states.nodes.find((one) => one.name === value)?.id;
    if (!stateId) throw new AdapterError("invalid_request");
    const changed = await mutate(`mutation Update($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success issue { ${FIELDS} } } }`,
      { id: issue, input: { stateId } }, z.object({ issueUpdate: z.object({ success: z.boolean(), issue: Issue.nullable() }) }));
    if (!changed.issueUpdate.issue) throw new AdapterError("invalid_response");
    return { operation: "rows.change", row: row(changed.issueUpdate.issue) };
  },
});

function issueId(view: string, id: string): string {
  if (view !== "issues" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) throw new AdapterError("invalid_request");
  return id;
}
