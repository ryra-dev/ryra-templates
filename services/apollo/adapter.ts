import { AdapterError, credential, serve, z, type Column, type Condition, type Row } from "../../adapters/src/index.ts";
import { json, send } from "../../adapters/src/http.ts";

// The contacts saved in the team's Apollo account. Searching them spends no credits, unlike
// searching Apollo's own database of people, which this never does.
const Contact = z.object({
  id: z.string(),
  name: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  organization_name: z.string().nullable().optional(),
  contact_stage_id: z.string().nullable().optional(),
  last_activity_date: z.string().nullable().optional(),
  updated_at: z.string().nullable().optional(),
});
const Found = z.object({
  contacts: z.array(Contact),
  pagination: z.object({ page: z.number().int(), total_entries: z.number().int(), total_pages: z.number().int() }),
});
const Stage = z.object({ id: z.string(), name: z.string(), display_order: z.number().nullable().optional() });
const Stages = z.object({ contact_stages: z.array(Stage) });

const PAGE = 100;
// Apollo shows at most five hundred pages of a search.
const LAST = 500;

const access = () => ({ "x-api-key": credential("APOLLO_API_KEY") });

// The team's own stages in its own order, which is the board's.
async function stages() {
  const read = await json(new URL("https://api.apollo.io/api/v1/contact_stages"), access(), Stages);
  return [...read.contact_stages].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
}

function narrowed(where: Condition[], known: z.infer<typeof Stage>[]) {
  const id = (name: string) => {
    const found = known.find((stage) => stage.name === name);
    if (!found) throw new AdapterError("invalid_request");
    return found.id;
  };
  const asked: string[] = [];
  const dropped: string[] = [];
  for (const { key, test, value, not } of where) {
    if (key !== "stage" || test !== "is") throw new AdapterError("invalid_request");
    (not ? dropped : asked).push(id(value));
  }
  return { asked: [...new Set(asked)], dropped };
}

await serve({
  "rows.list": async ({ view, where, words, next }) => {
    if (view !== "contacts") throw new AdapterError("invalid_request");
    const page = next === null ? 1 : Number(next);
    if (!Number.isInteger(page) || page < 1 || page > LAST) throw new AdapterError("invalid_request");
    const known = await stages();
    const { asked, dropped } = narrowed(where, known);
    const columns: Column[] = [
      { key: "stage", label: "Stage", kind: { choice: known.map((stage) => stage.name).slice(0, 64) } },
      { key: "job", label: "Job title", kind: "text" },
      { key: "company", label: "Company", kind: "text" },
      { key: "email", label: "Email", kind: "text" },
      { key: "activity", label: "Last activity", kind: "date" },
      { key: "updated", label: "Updated", kind: "date" },
    ];
    // Two stages both asked for at once is no contact.
    if (asked.length > 1) return { operation: "rows.list", columns, rows: [], next: null, total: 0 };
    const body = {
      ...(words ? { q_keywords: words } : {}),
      ...(asked.length ? { contact_stage_ids: asked } : {}),
      sort_by_field: "contact_updated_at", sort_ascending: false, per_page: PAGE, page,
    };
    const found = await send(new URL("https://api.apollo.io/api/v1/contacts/search"), access(), body, Found);
    const named = new Map(known.map((stage) => [stage.id, stage.name]));
    const rows = found.contacts
      .filter((one) => !dropped.includes(one.contact_stage_id ?? ""))
      .map((one): Row => ({
        id: one.id,
        title: one.name ?? one.email ?? "",
        link: `https://app.apollo.io/#/contacts/${encodeURIComponent(one.id)}`,
        values: {
          stage: one.contact_stage_id ? named.get(one.contact_stage_id) ?? null : null,
          job: one.title ?? null,
          company: one.organization_name ?? null,
          email: one.email ?? null,
          activity: one.last_activity_date ?? null,
          updated: one.updated_at ?? null,
        },
      }));
    const more = page < Math.min(found.pagination.total_pages, LAST);
    return {
      operation: "rows.list", columns, rows, next: more ? String(page + 1) : null,
      ...(dropped.length ? {} : { total: found.pagination.total_entries }),
    };
  },
});
