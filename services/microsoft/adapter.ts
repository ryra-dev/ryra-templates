import { z, AdapterError, credential, MAX_DOWNLOAD, serve, type Column, type Condition, type File, type Handlers, type Location, type Row } from "../../adapters/src/index.ts";
import { bytes, continuation, get, httpsHost, json } from "../../adapters/src/http.ts";

const token = () => credential("MICROSOFT_ACCESS_TOKEN");
const base = "https://graph.microsoft.com/v1.0/";
const sharepoint = (h: string) => h.endsWith(".sharepoint.com");
function endpoint(...parts: string[]): URL {
  if (parts.some((p) => !p || p === "." || p === ".." || /[\x00-\x1f\x7f]/.test(p))) throw new AdapterError("invalid_request");
  return new URL(parts.map(encodeURIComponent).join("/"), base);
}

async function listing(location: Location): Promise<URL> {
  if (location.kind === "site") {
    if (!httpsHost(location.url, sharepoint)) throw new AdapterError("invalid_request");
    const site = new URL(location.url);
    if (site.search || site.hash) throw new AdapterError("invalid_request");
    const parts = site.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    const url = endpoint("sites", site.hostname + (parts.length ? ":" : ""), ...parts);
    url.searchParams.set("$select", "id");
    const found = await json(url, token(), z.object({ id: z.string() }));
    return endpoint("sites", found.id, "drives");
  }
  if (location.kind !== "folder") throw new AdapterError("invalid_request");
  const { drive, item } = location.id;
  return item === "root" ? endpoint("drives", drive, "root", "children") : endpoint("drives", drive, "items", item, "children");
}

const Item = z.object({
  id: z.string(), name: z.string(), webUrl: z.string().optional(), size: z.number().int().nonnegative().optional(),
  folder: z.object({}).optional(), file: z.object({ mimeType: z.string().optional() }).optional(),
  parentReference: z.object({ driveId: z.string().optional() }).optional(),
});
type Item = z.infer<typeof Item>;
function file(item: Item, drive: string, library: boolean): File {
  const source_url = item.webUrl && httpsHost(item.webUrl, sharepoint) ? item.webUrl : "";
  return {
    id: { drive: library ? item.id : item.parentReference?.driveId ?? drive, item: library ? "root" : item.id },
    name: item.name, kind: library || item.folder ? "folder" : "file", size: item.size ?? 0,
    mime: item.file?.mimeType ?? null, source_url,
  };
}

// Graph's link to a next page can name the same collection another way, as mailFolders('inbox')
// for mailFolders/inbox, so it is held to Graph and to the collection the first address ends in.
function following(expected: URL, value: string): URL {
  const next = new URL(value);
  const collection = expected.pathname.slice(expected.pathname.lastIndexOf("/")).toLowerCase();
  if (next.origin !== expected.origin || !next.pathname.toLowerCase().endsWith(collection) || next.username || next.password || next.hash) {
    throw new AdapterError("invalid_request");
  }
  return next;
}

// A moment Graph gives in any ISO form, as Ryra reads one: to the second, in UTC.
function stamp(value: string | null | undefined): string | null {
  const at = Date.parse(value ?? "");
  return Number.isNaN(at) ? null : new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z");
}
const web = (value: string | undefined) => value && httpsHost(value, () => true) ? value : null;
const who = (one: { emailAddress?: { name?: string; address?: string } } | null | undefined) =>
  (one?.emailAddress?.name || one?.emailAddress?.address)?.slice(0, 65536) || null;
const Who = z.object({ emailAddress: z.object({ name: z.string().optional(), address: z.string().optional() }).optional() }).nullable().optional();
const paged = <T extends z.ZodType>(item: T) => z.object({ value: z.array(item), "@odata.nextLink": z.string().optional() });

const Mail = z.object({
  id: z.string(), subject: z.string().nullable().optional(), webLink: z.string().optional(),
  receivedDateTime: z.string().nullable().optional(), isRead: z.boolean().optional(), from: Who,
});
const messageColumns: Column[] = [
  { key: "from", label: "From", kind: "text" },
  { key: "received", label: "Received", kind: "date" },
  { key: "unread", label: "Unread", kind: "checkbox" },
];
// The folders Graph addresses by a name of its own, the same in every language. Any other is
// addressed by its id.
const KNOWN = [
  "archive", "clutter", "conflicts", "conversationhistory", "deleteditems", "drafts", "inbox", "junkemail", "localfailures",
  "msgfolderroot", "outbox", "recoverableitemsdeletions", "scheduled", "searchfolders", "sentitems", "serverfailures", "syncissues",
];

async function messages(parameters: Record<string, string>, where: Condition[], words: string | undefined, next: string | null) {
  const unread = where.map(({ key, test, value, not }) => {
    if (key !== "unread" || test !== "is" || (value !== "true" && value !== "false")) throw new AdapterError("invalid_request");
    return (value === "true") !== not;
  });
  const named = parameters.folder?.trim() ?? "";
  const folder = KNOWN.includes(named.toLowerCase()) ? named.toLowerCase() : named;
  // Graph answers a name it cannot address with 400, which reads here as Graph not being reached.
  if (folder && !KNOWN.includes(folder) && !/^[A-Za-z0-9_=-]{16,}$/.test(folder)) throw new AdapterError("invalid_request");
  const expected = folder ? endpoint("me", "mailFolders", folder, "messages") : endpoint("me", "messages");
  expected.searchParams.set("$select", "id,subject,from,receivedDateTime,isRead,webLink");
  expected.searchParams.set("$top", "100");
  const sought = words?.trim();
  if (sought) {
    // Graph searches or filters, never both, and gives what it finds by when it was sent.
    expected.searchParams.set("$search", `"${sought.replace(/[\\"]/g, "\\$&")}"`);
  } else {
    // Graph sorts filtered messages only by what the filter names first.
    expected.searchParams.set("$filter", ["receivedDateTime ge 1900-01-01T00:00:00Z", ...unread.map((wanted) => `isRead eq ${!wanted}`)].join(" and "));
    expected.searchParams.set("$orderby", "receivedDateTime desc");
  }
  const page = await json(next ? following(expected, next) : expected, token(), paged(Mail));
  const more = page["@odata.nextLink"];
  if (more) following(expected, more);
  const rows = page.value.filter((one) => !sought || unread.every((wanted) => (one.isRead === false) === wanted)).map((one): Row => ({
    id: one.id,
    title: (one.subject?.trim() || "(No subject)").slice(0, 4096),
    link: web(one.webLink),
    values: { from: who(one.from), received: stamp(one.receivedDateTime), unread: one.isRead === false },
  }));
  return { operation: "rows.list" as const, columns: messageColumns, rows, next: more ?? null };
}

const DAY = 24 * 60 * 60 * 1000;
// A list no filter bounds begins this long ago, which holds the month a calendar opens on, and
// Graph reads a calendar only between two moments, so one without an end runs a year.
const BACK = 31 * DAY;
const YEAR = 366 * DAY;
const Moment = z.object({ dateTime: z.string(), timeZone: z.string() });
const Event = z.object({
  id: z.string(), subject: z.string().nullable().optional(), webLink: z.string().optional(),
  start: Moment, end: Moment, isAllDay: z.boolean().optional(),
  location: z.object({ displayName: z.string().optional() }).nullable().optional(), organizer: Who,
});
const eventColumns: Column[] = [
  { key: "start", label: "Starts", kind: "date" },
  { key: "end", label: "Ends", kind: "date" },
  { key: "place", label: "Place", kind: "text" },
  { key: "organizer", label: "Organizer", kind: "text" },
];

// A moment as Ryra reads a date: a whole day as its day, a time to the second in UTC, which is
// the zone Graph answers in unless asked for another. A whole day ends at the midnight after it,
// so its last day is the one before.
function moment(value: z.infer<typeof Moment>, whole: boolean, last = false): string | null {
  const at = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(value.dateTime) ? Date.parse(`${value.dateTime.slice(0, 19)}Z`) : NaN;
  if (Number.isNaN(at)) return null;
  if (whole) return new Date(last ? at - DAY : at).toISOString().slice(0, 10);
  return value.timeZone === "UTC" ? new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z") : null;
}

// What a view's filters on start leave to read, each bound a day or two wide of its filter: the
// filter's day is its reader's, in a zone not known here, and the view applies the filter itself
// to what it reads.
function bounds(where: Condition[]): { from?: number; until?: number } {
  let from: number | undefined;
  let until: number | undefined;
  for (const { key, test, value, not } of where) {
    const at = /^\d{4}-\d{2}-\d{2}([ T].*)?$/.test(value) ? Date.parse(`${value.slice(0, 10)}T00:00:00Z`) : NaN;
    if (key !== "start" || test === "is" || test === "has" || Number.isNaN(at)) throw new AdapterError("invalid_request");
    if ((test === "greater" || test === "at_least") !== not) from = Math.max(from ?? -Infinity, at - DAY);
    else until = Math.min(until ?? Infinity, at + 2 * DAY);
  }
  return { from, until };
}

async function events(where: Condition[], next: string | null) {
  const expected = endpoint("me", "calendarView");
  const { from, until } = bounds(where);
  const floor = Math.floor((Date.now() - BACK) / DAY) * DAY;
  // Filters that end before a month ago are read for the year before they end.
  const begin = from ?? (until === undefined || floor < until ? floor : until - YEAR);
  const end = until ?? begin + YEAR;
  if (begin >= end) return { operation: "rows.list" as const, columns: eventColumns, rows: [], next: null };
  expected.searchParams.set("startDateTime", new Date(begin).toISOString());
  expected.searchParams.set("endDateTime", new Date(end).toISOString());
  expected.searchParams.set("$select", "id,subject,start,end,isAllDay,location,organizer,webLink");
  expected.searchParams.set("$orderby", "start/dateTime");
  expected.searchParams.set("$top", "100");
  const page = await json(next ? following(expected, next) : expected, token(), paged(Event));
  const more = page["@odata.nextLink"];
  if (more) following(expected, more);
  const rows = page.value.map((one): Row => ({
    id: one.id,
    title: (one.subject?.trim() || "(No title)").slice(0, 4096),
    link: web(one.webLink),
    values: {
      start: moment(one.start, one.isAllDay === true),
      end: moment(one.end, one.isAllDay === true, true),
      place: one.location?.displayName?.slice(0, 65536) || null,
      organizer: who(one.organizer),
    },
  }));
  return { operation: "rows.list" as const, columns: eventColumns, rows, next: more ?? null };
}

const handlers: Handlers = {
  "rows.list": async ({ view, parameters, where, words, next }) => {
    if (view === "messages") return messages(parameters, where, words, next);
    if (view !== "events") throw new AdapterError("invalid_request");
    return events(where, next);
  },
  "files.list": async ({ location, next }) => {
    const expected = await listing(location);
    expected.searchParams.set("$top", "100");
    const url = next ? continuation(expected, next) : expected;
    const page = await json(url, token(), z.object({ value: z.array(Item), "@odata.nextLink": z.string().optional() }));
    const following = page["@odata.nextLink"];
    if (following) continuation(expected, following);
    return {
      operation: "files.list", next: following ?? null,
      files: page.value.map((item) => file(item, location.kind === "folder" ? location.id.drive : "", location.kind === "site")),
    };
  },
  "files.download": async ({ id }) => {
    const meta = endpoint("drives", id.drive, "items", id.item);
    const item = await json(meta, token(), Item);
    if (item.id !== id.item || !item.file || item.folder) throw new AdapterError("invalid_response");
    const selected = file(item, id.drive, false);
    if (selected.size > MAX_DOWNLOAD) throw new AdapterError("too_large");
    let response = await get(endpoint("drives", id.drive, "items", id.item, "content"), token());
    for (let redirects = 0; response.status >= 300 && response.status < 400; redirects++) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (redirects >= 3 || !location || !httpsHost(location, (h) => sharepoint(h) || h.endsWith(".files.1drv.com"))) throw new AdapterError("invalid_response");
      response = await get(new URL(location));
    }
    return { operation: "files.download", name: selected.name, mime: selected.mime, source_url: selected.source_url, data: (await bytes(response, MAX_DOWNLOAD)).toString("base64") };
  },
};

await serve(handlers);
