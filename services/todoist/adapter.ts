import { AdapterError, credential, serve, z, type Column, type Condition, type Row } from "../../adapters/src/index.ts";
import { selfRegistered, serveAuth } from "../../adapters/src/auth.ts";
import { json, send, sent } from "../../adapters/src/http.ts";

const API = "https://api.todoist.com/api/v1";
const PAGE = 200;
// Todoist's own limit on projects is a few hundred, and sections are a few per project.
const NAME_PAGES = 10;

const Cursor = z.string().regex(/^[0-9a-zA-Z_-]+\.[0-9a-zA-Z_-]+$/);
const paged = <T extends z.ZodType>(item: T) => z.object({ results: z.array(item), next_cursor: Cursor.nullable() });

const Task = z.object({
  id: z.string(),
  project_id: z.string(),
  section_id: z.string().nullable(),
  content: z.string(),
  labels: z.array(z.string()),
  // 4 is the most urgent, which Todoist's apps call p1.
  priority: z.number().int().min(1).max(4),
  due: z.object({ date: z.string() }).nullable(),
  added_at: z.string().nullable(),
});
const Project = z.object({
  id: z.string(),
  name: z.string(),
  is_favorite: z.boolean(),
  is_shared: z.boolean(),
  is_archived: z.boolean(),
  inbox_project: z.boolean().optional(),
  created_at: z.string().nullable(),
});
const Section = z.object({ id: z.string(), project_id: z.string(), name: z.string(), section_order: z.number().int() });
type Task = z.infer<typeof Task>;
type Project = z.infer<typeof Project>;
type Section = z.infer<typeof Section>;

const PRIORITIES = ["p1", "p2", "p3", "p4"];
const shown = (priority: number) => PRIORITIES[4 - priority]!;
const token = () => credential("TODOIST_API_TOKEN");

function address(path: string, query: Record<string, string | null | undefined>): URL {
  const url = new URL(`${API}${path}`);
  for (const [key, value] of Object.entries(query)) if (value) url.searchParams.set(key, value);
  url.searchParams.set("limit", String(PAGE));
  return url;
}

async function every<T extends z.ZodType>(path: string, query: Record<string, string | undefined>, item: T) {
  const all: z.output<T>[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < NAME_PAGES; page++) {
    const read: { results: z.output<T>[]; next_cursor: string | null } =
      await json(address(path, { ...query, cursor }), token(), paged(item));
    all.push(...read.results);
    cursor = read.next_cursor;
    if (cursor === null) break;
  }
  return all;
}

// A view names its project as a person reads it, so the name is found among the projects here.
function projectNamed(projects: Project[], name: string): Project {
  const found = projects.find((one) => one.name === name)
    ?? projects.find((one) => one.name.toLowerCase() === name.toLowerCase());
  if (!found) throw new AdapterError("not_found");
  return found;
}

// The filter language reads these as its own operators, and search words need none of them.
const plain = (words: string) => words.replace(/[&|!(),\\*:#@%/]/g, " ").replace(/\s+/g, " ").trim();

function narrowed({ key, test, value, not }: Condition): string {
  if (key !== "priority" || test !== "is" || !PRIORITIES.includes(value)) throw new AdapterError("invalid_request");
  return `${not ? "!" : ""}${value}`;
}

const taskRow = (task: Task, projectName: Map<string, string>, sectionName: Map<string, string>): Row => ({
  id: task.id,
  title: task.content,
  link: `https://app.todoist.com/app/task/${encodeURIComponent(task.id)}`,
  values: {
    project: projectName.get(task.project_id) ?? null,
    section: task.section_id ? sectionName.get(task.section_id) ?? null : null,
    priority: shown(task.priority),
    labels: task.labels,
    due: task.due?.date ?? null,
    created: task.added_at,
  },
});

async function tasks(parameters: Record<string, string>, where: Condition[], words: string | undefined, next: string | null) {
  if (next !== null && !Cursor.safeParse(next).success) throw new AdapterError("invalid_request");
  const projects = await every("/projects", {}, Project);
  const project = parameters.project ? projectNamed(projects, parameters.project) : null;
  const sections: Section[] = await every("/sections", { project_id: project?.id }, Section);
  const query = [
    parameters.filter ? `(${parameters.filter})` : "",
    ...where.map(narrowed),
    words && plain(words) ? `search: ${plain(words)}` : "",
  ].filter(Boolean).join(" & ");
  // A filter is over every project, so one project's tasks are kept from what it answers.
  const read = query
    ? await json(address("/tasks/filter", { query, cursor: next }), token(), paged(Task))
    : await json(address("/tasks", { project_id: project?.id, cursor: next }), token(), paged(Task));
  const kept = read.results.filter((task) => !project || task.project_id === project.id);

  const projectName = new Map(projects.map((one) => [one.id, one.name]));
  const sectionName = new Map(sections.map((one) => [one.id, one.name]));
  // In one project its sections are a board's columns, in the project's order.
  const ordered = [...new Set([...sections].sort((a, b) => a.section_order - b.section_order)
    .map((one) => one.name).filter((name) => name.length > 0 && name.length <= 256))];
  const section: Column["kind"] = project && ordered.length > 0 && ordered.length <= 64 ? { choice: ordered } : "text";
  const columns: Column[] = [
    { key: "project", label: "Project", kind: "text" },
    { key: "section", label: "Section", kind: section },
    { key: "priority", label: "Priority", kind: { choice: PRIORITIES } },
    { key: "labels", label: "Labels", kind: "list" },
    { key: "due", label: "Due", kind: "date" },
    { key: "created", label: "Created", kind: "date" },
  ];
  return { operation: "rows.list" as const, columns, rows: kept.map((task) => taskRow(task, projectName, sectionName)), next: read.next_cursor };
}

// Todoist finds projects by name only with a wildcard, and reads `*` and `\` as its own.
async function projects(words: string | undefined, next: string | null) {
  if (next !== null && !Cursor.safeParse(next).success) throw new AdapterError("invalid_request");
  const wanted = (words ?? "").trim();
  const read = wanted
    ? await json(address("/projects/search", { query: `*${wanted.replace(/[\\*]/g, (c) => `\\${c}`)}*`, cursor: next }), token(), paged(Project))
    : await json(address("/projects", { cursor: next }), token(), paged(Project));
  const columns: Column[] = [
    { key: "favorite", label: "Favorite", kind: "checkbox" },
    { key: "shared", label: "Shared", kind: "checkbox" },
    { key: "created", label: "Created", kind: "date" },
  ];
  const rows = read.results.filter((one) => !one.is_archived).map((one): Row => ({
    id: one.id,
    title: one.name,
    link: `https://app.todoist.com/app/project/${encodeURIComponent(one.id)}`,
    values: { favorite: one.is_favorite, shared: one.is_shared, created: one.created_at },
  }));
  return { operation: "rows.list" as const, columns, rows, next: read.next_cursor };
}

const signIn = selfRegistered({
  register: "https://api.todoist.com/oauth/register", authorize: "https://app.todoist.com/oauth/authorize",
  token: "https://api.todoist.com/oauth/access_token", field: "token", scope: "data:read_write",
  check: (access) => json(new URL(`${API}/user`), access, z.object({ id: z.string() })),
});

await (process.argv[2] === "auth" ? serveAuth(signIn) : serve({
  "rows.list": async ({ view, parameters, where, words, next }) => {
    if (view === "projects") return projects(words, next);
    if (view !== "tasks") throw new AdapterError("invalid_request");
    return tasks(parameters, where, words, next);
  },
  // A task in the view's project, or the inbox where it has none, in a section of that project
  // where one is named.
  "rows.add": async ({ view, parameters, title, values }) => {
    if (view !== "tasks") throw new AdapterError("invalid_request");
    const { labels = [], priority, due, section } = values;
    if (!Array.isArray(labels)) throw new AdapterError("invalid_request");
    if (priority != null && (typeof priority !== "string" || !PRIORITIES.includes(priority))) throw new AdapterError("invalid_request");
    if (due != null && (typeof due !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(due))) throw new AdapterError("invalid_request");
    if (section != null && typeof section !== "string") throw new AdapterError("invalid_request");
    const projects = await every("/projects", {}, Project);
    const project = parameters.project ? projectNamed(projects, parameters.project) : null;
    let section_id: string | undefined;
    if (section) {
      if (!project) throw new AdapterError("invalid_request");
      const sections = await every("/sections", { project_id: project.id }, Section);
      section_id = sections.find((one) => one.name === section)?.id;
      if (!section_id) throw new AdapterError("not_found");
    }
    const body = {
      content: title, labels,
      ...(project ? { project_id: project.id } : {}),
      ...(section_id ? { section_id } : {}),
      ...(priority ? { priority: 4 - PRIORITIES.indexOf(priority) } : {}),
      ...(due ? { due_date: due } : {}),
    };
    const task = await send(new URL(`${API}/tasks`), token(), body, Task);
    const projectName = new Map(projects.map((one) => [one.id, one.name]));
    const sectionName = new Map(section_id && typeof section === "string" ? [[section_id, section]] : []);
    return { operation: "rows.add", row: taskRow(task, projectName, sectionName) };
  },
  "rows.remove": async ({ view, id }) => {
    await sent(taskUrl(view, id), token(), "DELETE");
    return { operation: "rows.remove" };
  },
  // To the section by that name in the view's project, which a board of one project is grouped by.
  "rows.change": async ({ view, parameters, id, key, value }) => {
    const url = taskUrl(view, id, "/move");
    if (key !== "section" || typeof value !== "string" || !parameters.project) throw new AdapterError("invalid_request");
    const projects = await every("/projects", {}, Project);
    const project = projectNamed(projects, parameters.project);
    const sections = await every("/sections", { project_id: project.id }, Section);
    const section = sections.find((one) => one.name === value);
    if (!section) throw new AdapterError("invalid_request");
    const task = await send(url, token(), { section_id: section.id }, Task);
    const projectName = new Map(projects.map((one) => [one.id, one.name]));
    const sectionName = new Map(sections.map((one) => [one.id, one.name]));
    return { operation: "rows.change", row: taskRow(task, projectName, sectionName) };
  },
}));

function taskUrl(view: string, id: string, rest = ""): URL {
  if (view !== "tasks" || !/^[0-9A-Za-z_-]{1,64}$/.test(id)) throw new AdapterError("invalid_request");
  return new URL(`${API}/tasks/${id}${rest}`);
}
