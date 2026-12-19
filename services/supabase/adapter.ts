import { AdapterError, credential, serve, z, type Column, type Row } from "../../adapters/src/index.ts";
import { json } from "../../adapters/src/http.ts";

// Supabase's project states, starting up and running first, as a board would show them.
const Status = z.enum([
  "COMING_UP", "ACTIVE_HEALTHY", "ACTIVE_UNHEALTHY", "UPGRADING", "RESIZING", "RIGHTSIZING", "RESTARTING",
  "RESTORING", "PROMOTING", "PAUSING", "INACTIVE", "GOING_DOWN", "INIT_FAILED", "RESTORE_FAILED",
  "PAUSE_FAILED", "REMOVED", "UNKNOWN",
]);
const said = (status: z.infer<typeof Status>) => status.toLowerCase().replaceAll("_", " ");

const Project = z.object({
  ref: z.string(),
  name: z.string(),
  organization_slug: z.string(),
  region: z.string(),
  created_at: z.string(),
  status: Status,
  database: z.object({ version: z.string() }),
});

const columns: Column[] = [
  { key: "status", label: "Status", kind: { choice: Status.options.map(said) } },
  { key: "organization", label: "Organization", kind: "text" },
  { key: "region", label: "Region", kind: "text" },
  { key: "postgres", label: "Postgres", kind: "text" },
  { key: "created", label: "Created", kind: "date" },
];

// Whose token this is: a personal access token is a person's, in every organization they are
// in, so it is told by who they are. `/v1/profile` is as https://api.supabase.com/api/v1-json
// describes it.
async function account() {
  const read = await json(new URL("https://api.supabase.com/v1/profile"), credential("SUPABASE_ACCESS_TOKEN"),
    z.object({ gotrue_id: z.string(), primary_email: z.string().nullable(), username: z.string() }));
  const who = read.primary_email || read.username;
  const rows: Row[] = who ? [{ id: read.gotrue_id, title: `Account ${who}`, link: null, values: {} }] : [];
  return { operation: "rows.list" as const, columns: [], rows, next: null };
}

// Supabase answers every project at once, so words keep those whose name or reference holds
// each one.
await serve({
  "rows.list": async ({ view, words, next }) => {
    if (view === "account" && next === null) return account();
    if (view !== "projects" || next !== null) throw new AdapterError("invalid_request");
    const listed = await json(new URL("https://api.supabase.com/v1/projects"), credential("SUPABASE_ACCESS_TOKEN"), z.array(Project));
    const wanted = (words ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const rows = listed
      .filter((one) => wanted.every((word) => `${one.name} ${one.ref}`.toLowerCase().includes(word)))
      .map((one): Row => ({
        id: one.ref,
        title: one.name,
        link: `https://supabase.com/dashboard/project/${encodeURIComponent(one.ref)}`,
        values: {
          status: said(one.status),
          organization: one.organization_slug,
          region: one.region,
          postgres: one.database.version,
          created: one.created_at,
        },
      }));
    return { operation: "rows.list", columns, rows, next: null };
  },
});
