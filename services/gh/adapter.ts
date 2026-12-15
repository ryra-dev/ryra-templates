import { AdapterError, credential, serve, z, type Column, type Condition, type Row } from "../../adapters/src/index.ts";
import { json, send } from "../../adapters/src/http.ts";

// GitHub's own search narrows what is read, so "open issues labelled X" is right on a
// repository whose newest few hundred issues would not hold them.
const Issue = z.object({
  node_id: z.string(),
  number: z.number().int(),
  title: z.string(),
  html_url: z.string(),
  state: z.enum(["open", "closed"]),
  user: z.object({ login: z.string() }).nullable(),
  labels: z.array(z.object({ name: z.string() })),
  assignees: z.array(z.object({ login: z.string() })).nullable(),
  milestone: z.object({ title: z.string() }).nullable(),
  comments: z.number().int(),
  created_at: z.string(),
  updated_at: z.string(),
});
const Found = z.object({ total_count: z.number().int(), items: z.array(Issue) });

const columns: Column[] = [
  { key: "number", label: "Number", kind: "number" },
  { key: "state", label: "State", kind: { choice: ["open", "closed"] } },
  { key: "labels", label: "Labels", kind: "list" },
  { key: "assignees", label: "Assignees", kind: "list" },
  { key: "milestone", label: "Milestone", kind: "text" },
  { key: "author", label: "Author", kind: "text" },
  { key: "comments", label: "Comments", kind: "number" },
  { key: "created", label: "Created", kind: "date" },
  { key: "updated", label: "Updated", kind: "date" },
];
const PAGE = 100;
// GitHub's search answers at most the first thousand results.
const LAST = 1000 / PAGE;

type Issue = z.infer<typeof Issue>;

const Repository = z.object({
  node_id: z.string(),
  full_name: z.string(),
  html_url: z.string(),
  description: z.string().nullable(),
  private: z.boolean(),
  pushed_at: z.string().nullable(),
});
const repositoryColumns: Column[] = [
  { key: "description", label: "Description", kind: "text" },
  { key: "private", label: "Private", kind: "checkbox" },
  { key: "pushed", label: "Pushed", kind: "date" },
];
// Five thousand repositories, read a hundred at a time.
const REPOSITORY_PAGES = 50;

// The repositories the sign-in reaches, the last pushed to first, each titled owner/name. GitHub
// lists them without finding by words, so words keep those whose name or description holds each
// one, and every page is read for them.
async function repositories(words: string | undefined, next: string | null) {
  const page = next === null ? 1 : Number(next);
  if (!Number.isInteger(page) || page < 1 || page > REPOSITORY_PAGES) throw new AdapterError("invalid_request");
  const url = new URL("https://api.github.com/user/repos");
  url.searchParams.set("sort", "pushed");
  url.searchParams.set("direction", "desc");
  url.searchParams.set("per_page", String(PAGE));
  url.searchParams.set("page", String(page));
  const listed = await json(url, credential("GH_TOKEN"), z.array(Repository));
  const wanted = (words ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const rows = listed
    .filter((one) => wanted.every((word) => `${one.full_name} ${one.description ?? ""}`.toLowerCase().includes(word)))
    .map((one): Row => ({
      id: one.node_id,
      title: one.full_name,
      link: one.html_url,
      values: { description: one.description, private: one.private, pushed: one.pushed_at },
    }));
  const more = page < REPOSITORY_PAGES && listed.length === PAGE;
  return { operation: "rows.list" as const, columns: repositoryColumns, rows, next: more ? String(page + 1) : null };
}

// An issue by its number, which is what GitHub's REST API changes one by.
const row = (issue: Issue): Row => ({
  id: String(issue.number),
  title: issue.title,
  link: issue.html_url,
  values: {
    number: issue.number,
    state: issue.state,
    labels: issue.labels.map((label) => label.name),
    assignees: (issue.assignees ?? []).map((who) => who.login),
    milestone: issue.milestone?.title ?? null,
    author: issue.user?.login ?? null,
    comments: issue.comments,
    created: issue.created_at,
    updated: issue.updated_at,
  },
});

function repositoryOf(view: string, parameters: Record<string, string>): string {
  const repository = parameters.repository ?? "";
  if (view !== "issues" || !/^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/.test(repository)) {
    throw new AdapterError("invalid_request");
  }
  return repository;
}

// Each condition as GitHub's search writes it: text quoted, with no quotes of its own; a count or
// a day as it is, compared; and negated with a leading minus.
const qualifiers: Record<string, { qualifier: string; kind: "text" | "count" | "day" }> = {
  state: { qualifier: "state", kind: "text" },
  author: { qualifier: "author", kind: "text" },
  milestone: { qualifier: "milestone", kind: "text" },
  labels: { qualifier: "label", kind: "text" },
  assignees: { qualifier: "assignee", kind: "text" },
  comments: { qualifier: "comments", kind: "count" },
  created: { qualifier: "created", kind: "day" },
  updated: { qualifier: "updated", kind: "day" },
};
const compared = { greater: ">", at_least: ">=", less: "<", at_most: "<=" } as const;
function searched({ key, test, value, not }: Condition): string {
  const known = qualifiers[key];
  if (!known) throw new AdapterError("invalid_request");
  const sign = not ? "-" : "";
  if (known.kind === "text" && (test === "is" || test === "has")) {
    if (/["\\]/.test(value)) throw new AdapterError("invalid_request");
    return `${sign}${known.qualifier}:"${value}"`;
  }
  const shaped = known.kind === "count" ? /^\d+$/ : /^\d{4}-\d{2}-\d{2}$/;
  if (test === "is" || test === "has" || !shaped.test(value)) throw new AdapterError("invalid_request");
  return `${sign}${known.qualifier}:${compared[test]}${value}`;
}

await serve({
  "rows.list": async ({ view, parameters, where, words, next }) => {
    if (view === "repositories") return repositories(words, next);
    const repository = repositoryOf(view, parameters);
    const page = next === null ? 1 : Number(next);
    if (!Number.isInteger(page) || page < 1 || page > LAST) throw new AdapterError("invalid_request");
    const url = new URL("https://api.github.com/search/issues");
    const narrowed = where.map(searched).join(" ");
    url.searchParams.set("q", [`repo:${repository} is:issue`, parameters.search, narrowed, words]
      .filter(Boolean).join(" "));
    url.searchParams.set("sort", "updated");
    url.searchParams.set("order", "desc");
    url.searchParams.set("per_page", String(PAGE));
    url.searchParams.set("page", String(page));
    const found = await json(url, credential("GH_TOKEN"), Found);
    const more = page < LAST && page * PAGE < found.total_count && found.items.length === PAGE;
    return {
      operation: "rows.list", columns, rows: found.items.map(row),
      next: more ? String(page + 1) : null, total: found.total_count,
    };
  },
  // An issue, with its labels. GitHub leaves out a label the sign-in may not set rather than
  // refusing the issue, which Ryra reads from the row it answers with.
  "rows.add": async ({ view, parameters, title, values }) => {
    const repository = repositoryOf(view, parameters);
    const given = values.labels ?? [];
    if (!Array.isArray(given)) throw new AdapterError("invalid_request");
    const labels = given;
    const url = new URL(`https://api.github.com/repos/${repository}/issues`);
    const issue = await send(url, credential("GH_TOKEN"), { title, labels }, Issue);
    return { operation: "rows.add", row: row(issue) };
  },
  // GitHub deletes an issue only for a repository's admins, so one taken out is closed as not
  // planned, which anybody who opened it can do and undo.
  "rows.remove": async ({ view, parameters, id }) => {
    await send(issueUrl(repositoryOf(view, parameters), id), credential("GH_TOKEN"),
      { state: "closed", state_reason: "not_planned" }, Issue, "PATCH");
    return { operation: "rows.remove" };
  },
  "rows.change": async ({ view, parameters, id, key, value }) => {
    if (key !== "state" || (value !== "open" && value !== "closed")) throw new AdapterError("invalid_request");
    const issue = await send(issueUrl(repositoryOf(view, parameters), id), credential("GH_TOKEN"),
      { state: value }, Issue, "PATCH");
    return { operation: "rows.change", row: row(issue) };
  },
});

function issueUrl(repository: string, id: string): URL {
  if (!/^[1-9]\d{0,9}$/.test(id)) throw new AdapterError("invalid_request");
  return new URL(`https://api.github.com/repos/${repository}/issues/${id}`);
}
