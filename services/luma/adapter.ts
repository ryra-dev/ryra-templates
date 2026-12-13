import { AdapterError, credential, serve, z, type Column, type Condition, type Row } from "../../adapters/src/index.ts";
import { json } from "../../adapters/src/http.ts";

// The events the key's calendar manages, as Luma lists them by default.
const Event = z.object({
  id: z.string(),
  name: z.string(),
  start_at: z.string(),
  end_at: z.string(),
  url: z.string(),
  visibility: z.enum(["public", "members-only", "private"]),
  location_type: z.string(),
  geo_address_json: z.object({
    address: z.string().optional(),
    full_address: z.string().nullable().optional(),
    city_state: z.string().nullable().optional(),
  }).nullable(),
  spots_remaining: z.number().nullable(),
});
const Guest = z.object({
  id: z.string(),
  user_email: z.string(),
  user_name: z.string().nullable(),
  approval_status: z.enum(["approved", "session", "pending_approval", "invited", "declined", "waitlist"]),
  registered_at: z.string().nullable(),
  event_tickets: z.array(z.object({ name: z.string(), checked_in_at: z.string().nullable() })),
});
const page = <T extends z.ZodType>(item: T) =>
  z.object({ entries: z.array(item), has_more: z.boolean(), next_cursor: z.string().optional() });

const visibility = ["public", "members-only", "private"];
// A board's columns, from those still to answer to those settled.
const approval = ["pending_approval", "waitlist", "invited", "approved", "declined", "session"];
const eventColumns: Column[] = [
  { key: "start", label: "Starts", kind: "date" },
  { key: "end", label: "Ends", kind: "date" },
  { key: "place", label: "Place", kind: "text" },
  { key: "visibility", label: "Visibility", kind: { choice: visibility } },
  { key: "spots", label: "Spots left", kind: "number" },
];
const guestColumns: Column[] = [
  { key: "approval", label: "Approval", kind: { choice: approval } },
  { key: "email", label: "Email", kind: "text" },
  { key: "registered", label: "Registered", kind: "date" },
  { key: "tickets", label: "Tickets", kind: "list" },
  { key: "checked_in", label: "Checked in", kind: "date" },
];
const LIMIT = 100;
// Events read to find one chosen by name.
const SOUGHT = 10;

const access = () => ({ "x-luma-api-key": credential("LUMA_API_KEY") });
const link = (value: string) => {
  try { return new URL(value).protocol === "https:" ? value : null; } catch { return null; }
};

async function events(next: string | null) {
  const url = new URL("https://public-api.luma.com/v1/calendars/events/list");
  url.searchParams.set("sort_column", "start_at");
  url.searchParams.set("sort_direction", "desc");
  url.searchParams.set("pagination_limit", String(LIMIT));
  if (next !== null) url.searchParams.set("pagination_cursor", next);
  const read = await json(url, access(), page(Event));
  return { entries: read.entries, next: read.has_more && read.next_cursor ? read.next_cursor : null };
}

// A row of the events view gives the guest view its event by name. Of several events with that
// name, as a weekly one has, the next to start is meant, or else the last that did.
async function eventId(given: string | undefined): Promise<string> {
  if (!given) throw new AdapterError("invalid_request");
  if (/^evt-[A-Za-z0-9]+$/.test(given)) return given;
  const named: z.infer<typeof Event>[] = [];
  let next: string | null = null;
  for (let read = 0; read < SOUGHT && (read === 0 || next !== null); read++) {
    const listed: Awaited<ReturnType<typeof events>> = await events(next);
    named.push(...listed.entries.filter((one) => one.name === given));
    next = listed.next;
  }
  const now = Date.now();
  const coming = named.filter((one) => Date.parse(one.start_at) >= now).at(-1);
  const chosen = coming ?? named.find((one) => Date.parse(one.start_at) < now);
  if (!chosen) throw new AdapterError("not_found");
  return chosen.id;
}

// Luma narrows guests to one approval status. One left out is read whole and dropped here.
function narrowed(where: Condition[]): { asked?: string; dropped: string[] } {
  const asked: string[] = [];
  const dropped: string[] = [];
  for (const { key, test, value, not } of where) {
    if (key !== "approval" || test !== "is" || !approval.includes(value)) throw new AdapterError("invalid_request");
    (not ? dropped : asked).push(value);
  }
  if (new Set(asked).size > 1) return { asked: "", dropped };
  return { asked: asked[0], dropped };
}

await serve({
  "rows.list": async ({ view, parameters, where, next }) => {
    if (view === "events") {
      const read = await events(next);
      const rows = read.entries.map((one): Row => ({
        id: one.id,
        title: one.name,
        link: link(one.url),
        values: {
          start: one.start_at,
          end: one.end_at,
          place: one.geo_address_json?.full_address ?? one.geo_address_json?.address
            ?? (one.location_type === "offline" || one.location_type === "missing" ? null : one.location_type),
          visibility: one.visibility,
          spots: one.spots_remaining,
        },
      }));
      return { operation: "rows.list", columns: eventColumns, rows, next: read.next };
    }
    if (view !== "guests") throw new AdapterError("invalid_request");
    const { asked, dropped } = narrowed(where);
    if (asked === "") return { operation: "rows.list", columns: guestColumns, rows: [], next: null };
    const url = new URL("https://public-api.luma.com/v1/events/guests/list");
    url.searchParams.set("event_id", await eventId(parameters.event));
    if (asked) url.searchParams.set("approval_status", asked);
    url.searchParams.set("sort_column", "registered_at");
    url.searchParams.set("sort_direction", "desc nulls last");
    url.searchParams.set("pagination_limit", String(LIMIT));
    if (next !== null) url.searchParams.set("pagination_cursor", next);
    const read = await json(url, access(), page(Guest));
    const rows = read.entries.filter((one) => !dropped.includes(one.approval_status)).map((one): Row => ({
      id: one.id,
      title: one.user_name ?? one.user_email,
      link: null,
      values: {
        approval: one.approval_status,
        email: one.user_email,
        registered: one.registered_at,
        tickets: one.event_tickets.map((ticket) => ticket.name),
        checked_in: one.event_tickets.map((ticket) => ticket.checked_in_at).find((at) => at !== null) ?? null,
      },
    }));
    return { operation: "rows.list", columns: guestColumns, rows, next: read.has_more && read.next_cursor ? read.next_cursor : null };
  },
});
