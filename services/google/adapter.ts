import { z, AdapterError, credential, MAX_DOWNLOAD, serve, type Column, type Condition, type FailureCode, type File, type FileId, type Handlers, type Row } from "../../adapters/src/index.ts";
import { acted, bytes, get, httpsHost, json } from "../../adapters/src/http.ts";
import { described, Part, words as wordsOf } from "./words.ts";

const token = () => credential("GOOGLE_ACCESS_TOKEN");
const base = "https://www.googleapis.com/drive/v3/";
const fields = "id,name,mimeType,size,webViewLink,capabilities(canDownload)";
const Item = z.object({
  id: z.string(), name: z.string(), mimeType: z.string(), size: z.string().optional(),
  webViewLink: z.string().optional(), capabilities: z.object({ canDownload: z.boolean().optional() }).optional(),
});
type Item = z.infer<typeof Item>;

function id(value: FileId): string {
  if (value.drive || !/^[a-zA-Z0-9_-]{1,512}$/.test(value.item)) throw new AdapterError("invalid_request");
  return value.item;
}

function file(item: Item): File {
  const key = { drive: "", item: item.id };
  id(key);
  return {
    id: key, name: item.name, mime: item.mimeType, size: item.size === undefined ? 0 : Number(item.size),
    kind: item.mimeType === "application/vnd.google-apps.folder" ? "folder" : "file",
    source_url: item.webViewLink && httpsHost(item.webViewLink, (h) => ["drive.google.com", "docs.google.com"].includes(h))
      ? item.webViewLink : `https://drive.google.com/file/d/${item.id}/view`,
  };
}

const exports: Record<string, [string, string]> = {
  "application/vnd.google-apps.document": ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  "application/vnd.google-apps.spreadsheet": ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  "application/vnd.google-apps.presentation": ["pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
};

const DAY = 24 * 60 * 60 * 1000;
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

const Moment = z.object({ date: z.string().optional(), dateTime: z.string().optional() });
const Event = z.object({
  id: z.string(), summary: z.string().optional(), htmlLink: z.string().optional(), location: z.string().optional(),
  start: Moment, end: Moment,
  organizer: z.object({ displayName: z.string().optional(), email: z.string().optional() }).optional(),
});
const eventColumns: Column[] = [
  { key: "start", label: "Starts", kind: "date" },
  { key: "end", label: "Ends", kind: "date" },
  { key: "place", label: "Place", kind: "text" },
  { key: "organizer", label: "Organizer", kind: "text" },
];
// A list no filter bounds begins this long ago, which holds the month a calendar opens on.
const BACK = 31 * DAY;

// A moment as Ryra reads a date: a whole day as its day, a time as the day and clock `zone` has
// it at, with the zone's name, which Ryra moves to its reader's own. Ryra reads neither an offset
// nor a fraction of a second. A whole day ends before the day Google names, so its last day is
// the one before.
function written(zone: string): (value: z.infer<typeof Moment>, last?: boolean) => string | null {
  const clock = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  return (value, last = false) => {
    if (value.date !== undefined) {
      const at = /^\d{4}-\d{2}-\d{2}$/.test(value.date) ? Date.parse(`${value.date}T00:00:00Z`) : NaN;
      return Number.isNaN(at) ? null : dayOf(last ? at - DAY : at);
    }
    const at = Date.parse(value.dateTime ?? "");
    if (Number.isNaN(at)) return null;
    const part = Object.fromEntries(clock.formatToParts(at).map((one) => [one.type, one.value]));
    return `${part.year}-${part.month}-${part.day} ${part.hour}:${part.minute}${part.second === "00" ? "" : `:${part.second}`} ${zone}`;
  };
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

function calendar(parameters: Record<string, string>): string {
  const named = parameters.calendar?.trim() || "primary";
  if (named === "." || named === ".." || /[\x00-\x1f\x7f]/.test(named)) throw new AdapterError("invalid_request");
  return `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(named)}/events`;
}

async function events(parameters: Record<string, string>, where: Condition[], words: string | undefined, next: string | null) {
  const url = new URL(calendar(parameters));
  // A page token carries on one list, so it comes with the day that list began from.
  const since = next === null ? dayOf(Date.now() - BACK) : next.slice(0, 10);
  const after = next === null ? null : next.slice(11);
  const floor = /^\d{4}-\d{2}-\d{2}$/.test(since) ? Date.parse(`${since}T00:00:00Z`) : NaN;
  if (Number.isNaN(floor) || (next !== null && (next[10] !== " " || !after))) throw new AdapterError("invalid_request");
  const { from, until } = bounds(where);
  // Filters that end before a month ago are read from the calendar's first event.
  const begin = from ?? (until === undefined || floor < until ? floor : undefined);
  if (begin !== undefined && until !== undefined && begin >= until) {
    return { operation: "rows.list" as const, columns: eventColumns, rows: [], next: null };
  }
  url.search = new URLSearchParams({
    singleEvents: "true", orderBy: "startTime", maxResults: "500",
    fields: "timeZone,nextPageToken,items(id,summary,htmlLink,location,start,end,organizer(displayName,email))",
  }).toString();
  // Every kind but where a person works that day, which Google's own calendar does not draw as an event.
  for (const kind of ["default", "birthday", "focusTime", "fromGmail", "outOfOffice"]) url.searchParams.append("eventTypes", kind);
  if (begin !== undefined) url.searchParams.set("timeMin", new Date(begin).toISOString());
  if (until !== undefined) url.searchParams.set("timeMax", new Date(until).toISOString());
  if (words?.trim()) url.searchParams.set("q", words.trim());
  if (after) url.searchParams.set("pageToken", after);
  const page = await json(url, token(), z.object({ timeZone: z.string(), items: z.array(Event).default([]), nextPageToken: z.string().optional() }));
  const moment = written(page.timeZone);
  const rows = page.items.map((one): Row => ({
    id: one.id,
    title: (one.summary ?? "(No title)").slice(0, 4096),
    link: one.htmlLink && httpsHost(one.htmlLink, (h) => h === "google.com" || h.endsWith(".google.com")) ? one.htmlLink : null,
    values: {
      start: moment(one.start),
      end: moment(one.end, true),
      place: one.location?.slice(0, 65536) ?? null,
      organizer: (one.organizer?.displayName ?? one.organizer?.email)?.slice(0, 65536) ?? null,
    },
  }));
  return { operation: "rows.list" as const, columns: eventColumns, rows, next: page.nextPageToken ? `${since} ${page.nextPageToken}` : null };
}

// Reads what was listed, or nothing where it is gone since.
async function there<T>(asked: Promise<T>): Promise<T | null> {
  try { return await asked; } catch (error) {
    if (error instanceof AdapterError && error.code === "not_found") return null;
    throw error;
  }
}

const Message = z.object({
  id: z.string(), threadId: z.string(), labelIds: z.array(z.string()).optional(), internalDate: z.string().optional(),
  payload: z.object({ headers: z.array(z.object({ name: z.string(), value: z.string() })).optional() }).optional(),
});
const messageColumns: Column[] = [
  { key: "from", label: "From", kind: "text" },
  { key: "received", label: "Received", kind: "date" },
  { key: "unread", label: "Unread", kind: "checkbox" },
  // Whether the account wrote it or was written to.
  { key: "direction", label: "Direction", kind: { choice: ["received", "sent"] } },
  // Who wrote it, or beside notes the address it was asked for.
  { key: "address", label: "Address", kind: "text" },
  // The company's, so none where the address is at a provider of mailboxes.
  { key: "domain", label: "Domain", kind: "text" },
];
// Gmail lists messages by id alone, and reading one for its sender and subject costs 20 of the
// 6000 units a person has each minute. So a page is fifty messages, read ten at a time, and a
// view does not search as words are typed. Gmail only estimates how many a search finds, which
// is not given as how many there are: Ryra would say of the last page that more exist.
const PAGE = 50;
const TOGETHER = 10;
// A list costs 5 units however many ids it holds, as many as 500. So the list that finds the
// newest message of an address is also how many messages there are with it, counted and not
// Gmail's estimate, as far as this many.
const COUNTED = 500;

// Gmail answers a request past its limit as it does one it gave no permission for, with a 403,
// and says which in the reason it writes.
const Refusal = z.object({ error: z.object({ errors: z.array(z.object({ reason: z.string().optional() })).optional() }) });
async function pastLimit(refusal: Response): Promise<FailureCode | undefined> {
  if (refusal.status !== 403) return undefined;
  const said = Refusal.safeParse(await refusal.json().catch(() => undefined));
  return said.success && said.data.error.errors?.some((one) => /LimitExceeded$/.test(one.reason ?? "")) ? "rate_limited" : undefined;
}

// Who a From header names: the name before the address where it gives one, or the address.
function sender(header: string): string | null {
  const named = /^\s*"?([^"<]*?)"?\s*<([^>]*)>\s*$/.exec(header);
  return (named ? named[1] || named[2] : header.trim())?.slice(0, 65536) || null;
}

function author(header: string): string | null {
  const bare = header.replace(/"(?:[^"\\]|\\.)*"/g, "");
  const found = (/<([^<>]*)>/.exec(bare)?.[1] ?? bare).trim().toLowerCase();
  return /^[^\s<>@]{1,256}@[^\s<>@]{1,256}$/.test(found) ? found : null;
}

const mailboxes = /^(?:(?:gmail|googlemail|msn|ymail|aol|icloud|me|mac|protonmail)\.com|proton\.me|pm\.me|online\.no|(?:outlook|hotmail|live|yahoo|gmx)\.(?:com|net|[a-z]{2}|com?\.[a-z]{2}))$/;
function domainOf(address: string | null): string | null {
  const domain = address?.slice(address.lastIndexOf("@") + 1).toLowerCase();
  return domain && !mailboxes.test(domain) ? domain : null;
}

const gmail = "https://gmail.googleapis.com/gmail/v1/users/me/";

// Ten at a time, each a request or two of Google.
async function each<T>(of: T[], one: (given: T) => Promise<Row | null>): Promise<Row[]> {
  const rows: Row[] = [];
  for (let at = 0; at < of.length; at += TOGETHER) {
    const some = await Promise.all(of.slice(at, at + TOGETHER).map(one));
    rows.push(...some.filter((row) => row !== null));
  }
  return rows;
}

const Listed = z.object({
  messages: z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/) })).optional(),
  nextPageToken: z.string().optional(),
});

async function messages(parameters: Record<string, string>, where: Condition[], matching: string[], next: string | null) {
  if (next !== null && !/^[A-Za-z0-9_-]{1,512}$/.test(next)) throw new AdapterError("invalid_request");
  const narrowed = where.map(({ key, test, value, not }) => {
    if (key !== "unread" || test !== "is" || (value !== "true" && value !== "false")) throw new AdapterError("invalid_request");
    return (value === "true") !== not ? "is:unread" : "-is:unread";
  });
  const q = [parameters.search?.trim(), ...narrowed].filter(Boolean).join(" ");
  const account = encodeURIComponent(credential("GOOGLE_ACCOUNT_EMAIL"));
  const read = async (id: string): Promise<Row | null> => {
    const url = new URL(`messages/${id}`, gmail);
    url.search = new URLSearchParams({ format: "metadata", fields: "id,threadId,labelIds,internalDate,payload/headers" }).toString();
    for (const name of ["From", "Subject"]) url.searchParams.append("metadataHeaders", name);
    const one = await there(json(url, token(), Message, undefined, pastLimit));
    if (!one) return null;
    const header = (name: string) => one.payload?.headers?.find((each) => each.name.toLowerCase() === name)?.value;
    const received = new Date(one.internalDate ? Number(one.internalDate) : NaN);
    const labels = one.labelIds ?? [];
    const address = author(header("from") ?? "");
    return {
      id: one.id,
      title: (header("subject")?.trim() || "(no subject)").slice(0, 4096),
      // The conversation among all mail, in the browser's sign-in of this account where it has several.
      link: `https://mail.google.com/mail/?authuser=${account}#all/${encodeURIComponent(one.threadId)}`,
      values: {
        from: sender(header("from") ?? ""),
        received: Number.isNaN(received.getTime()) ? null : received.toISOString().replace(/\.\d{3}Z$/, "Z"),
        unread: labels.includes("UNREAD"),
        direction: labels.includes("SENT") ? "sent" : "received",
        address, domain: domainOf(address),
      },
    };
  };
  if (matching.length > 0) {
    // What a view of people asks: the newest message to or from each address, and how many
    // there are. Reading all mail to find them would be a request for every message, and this
    // is one list and a read of its first, 25 units an address, so the fifty a request may
    // hold stay inside a minute.
    if (next !== null) throw new AdapterError("invalid_request");
    const counts: Record<string, number> = {};
    const newest = async (address: string): Promise<Row | null> => {
      // Only an address is searched for: Gmail would read anything else as a search of its own.
      if (!/^[^\s"'(){}<>,;:\\@]+@[^\s"'(){}<>,;:\\@]+$/.test(address)) return null;
      const list = new URL("messages", gmail);
      list.searchParams.set("maxResults", String(COUNTED));
      list.searchParams.set("fields", "messages/id");
      list.searchParams.set("q", [`{from:${address} to:${address}}`, q].filter(Boolean).join(" "));
      const listed = (await json(list, token(), Listed, undefined, pastLimit)).messages ?? [];
      counts[address] = listed.length;
      const row = listed[0] ? await read(listed[0].id) : null;
      return row && { ...row, values: { ...row.values, address, domain: domainOf(address) } };
    };
    const rows = await each(matching, newest);
    rows.sort((a, b) => String(b.values.received ?? "").localeCompare(String(a.values.received ?? "")));
    return { operation: "rows.list" as const, columns: messageColumns, rows, next: null, counts };
  }
  const list = new URL("messages", gmail);
  list.searchParams.set("maxResults", String(PAGE));
  if (next !== null) list.searchParams.set("pageToken", next);
  if (q) list.searchParams.set("q", q);
  const listed = await json(list, token(), Listed, undefined, pastLimit);
  const rows = await each((listed.messages ?? []).map((one) => one.id), read);
  return { operation: "rows.list" as const, columns: messageColumns, rows, next: listed.nextPageToken ?? null };
}

// The words of each row asked for by its id, which a view lists without them. One that is gone
// is no row.
async function texts(ids: string[], next: string | null, read: (id: string) => Promise<Row | null>) {
  if (next !== null || ids.length === 0 || !ids.every((id) => /^[A-Za-z0-9_-]{1,1024}$/.test(id))) throw new AdapterError("invalid_request");
  const columns: Column[] = [{ key: "text", label: "Text", kind: "text" }];
  return { operation: "rows.list" as const, columns, rows: await each(ids, read), next: null };
}

async function message(id: string): Promise<Row | null> {
  const url = new URL(`messages/${id}`, gmail);
  url.search = new URLSearchParams({ format: "full", fields: "payload" }).toString();
  const one = await there(json(url, token(), z.object({ payload: Part.optional() }), MAX_DOWNLOAD, pastLimit));
  return one && { id, title: "", link: null, values: { text: wordsOf(one.payload ?? {}) } };
}

const Described = z.object({ status: z.string().optional(), description: z.string().optional() });
async function description(parameters: Record<string, string>, id: string): Promise<Row | null> {
  const url = new URL(`${calendar(parameters)}/${id}`);
  url.searchParams.set("fields", "status,description");
  const one = await there(json(url, token(), Described, undefined, pastLimit));
  if (!one || one.status === "cancelled") return null;
  return { id, title: "", link: null, values: { text: described(one.description ?? "") } };
}

// What a header carries of words that are not plain ASCII: RFC 2047 encoded words, each short
// enough for a line of its own.
function encoded(words: string): string {
  if (/^[\x20-\x7e]*$/.test(words)) return words;
  const parts: string[] = [];
  let part = "";
  for (const letter of words) {
    if (Buffer.byteLength(part + letter, "utf8") > 45) { parts.push(part); part = ""; }
    part += letter;
  }
  if (part) parts.push(part);
  return parts.map((one) => `=?UTF-8?B?${Buffer.from(one, "utf8").toString("base64")}?=`).join("\r\n ");
}

const address = /^[^\s"'(){}<>,;:\\@]+@[^\s"'(){}<>,;:\\@]+$/;
const Sent = z.object({ id: z.string(), threadId: z.string() });

// One mail from the account, sent once. Gmail names who it is from, which is the account's own
// address. Its answer lost, the mail may have gone, so that is `unconfirmed` and never a retry.
async function write(values: Record<string, unknown>) {
  const given = (key: string): string => {
    const value = values[key];
    if (typeof value !== "string" || !value.trim()) throw new AdapterError("invalid_request");
    return value;
  };
  const to = given("to").split(",").map((one) => one.trim()).filter(Boolean);
  const subject = given("subject").trim();
  // A line break in a header would begin another header.
  if (to.length === 0 || to.length > 50 || !to.every((one) => address.test(one)) || /[\r\n]/.test(subject)) throw new AdapterError("invalid_request");
  const body = Buffer.from(given("body").replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").replace(/.{76}/g, "$&\r\n");
  const mail = [
    `To: ${to.join(", ")}`, `Subject: ${encoded(subject)}`,
    "MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64",
    "", body,
  ].join("\r\n");
  // Read before anything is sent: nothing that can fail stands between the send and its answer.
  const account = encodeURIComponent(credential("GOOGLE_ACCOUNT_EMAIL"));
  const sent = await acted(new URL("messages/send", gmail), token(), { raw: Buffer.from(mail, "utf8").toString("base64url") }, Sent);
  if (!sent) return { operation: "rows.act" as const, outcome: "unconfirmed" as const, link: null };
  return { operation: "rows.act" as const, outcome: "done" as const, link: `https://mail.google.com/mail/?authuser=${account}#all/${encodeURIComponent(sent.threadId)}` };
}

const handlers: Handlers = {
  "rows.act": async ({ view, action, values }) => {
    if (view !== "messages" || action !== "write") throw new AdapterError("invalid_request");
    return write(values);
  },
  "rows.list": async ({ view, parameters, where, words, matching, next }) => {
    switch (view) {
      case "events": return events(parameters, where, words, next);
      case "description": return texts(matching, next, (id) => description(parameters, id));
      case "messages": return messages(parameters, where, matching, next);
      case "text": return texts(matching, next, message);
      default: throw new AdapterError("invalid_request");
    }
  },
  "files.list": async ({ location, next }) => {
    let q: string;
    switch (location.kind) {
      case "root": q = "trashed = false"; break;
      case "folder": q = `trashed = false and '${id(location.id)}' in parents`; break;
      default: throw new AdapterError("invalid_request");
    }
    const url = new URL("files", base);
    url.search = new URLSearchParams({ q, fields: `nextPageToken,files(${fields})`, pageSize: "100", spaces: "drive", supportsAllDrives: "true", includeItemsFromAllDrives: "true" }).toString();
    if (next) url.searchParams.set("pageToken", next);
    const page = await json(url, token(), z.object({ files: z.array(Item), nextPageToken: z.string().optional() }));
    return { operation: "files.list", files: page.files.map(file), next: page.nextPageToken ?? null };
  },
  "files.download": async ({ id: key }) => {
    const itemId = id(key);
    const meta = new URL(`files/${itemId}`, base);
    meta.search = new URLSearchParams({ fields, supportsAllDrives: "true" }).toString();
    const item = await json(meta, token(), Item);
    if (item.id !== itemId) throw new AdapterError("invalid_response");
    if (item.capabilities?.canDownload !== true) throw new AdapterError("denied");
    const selected = file(item);
    if (selected.size > MAX_DOWNLOAD) throw new AdapterError("too_large");
    const conversion = exports[item.mimeType];
    if (!conversion && item.mimeType.startsWith("application/vnd.google-apps.")) throw new AdapterError("invalid_request");
    const url = new URL(`files/${itemId}${conversion ? "/export" : ""}`, base);
    if (conversion) {
      const [extension, mime] = conversion;
      url.searchParams.set("mimeType", mime);
      selected.mime = mime;
      if (!selected.name.toLowerCase().endsWith(`.${extension}`)) selected.name += `.${extension}`;
    } else {
      url.searchParams.set("alt", "media");
      url.searchParams.set("supportsAllDrives", "true");
    }
    const response = await get(url, token());
    if (!response.ok) { await response.body?.cancel(); throw new AdapterError("invalid_response"); }
    return { operation: "files.download", name: selected.name, mime: selected.mime, source_url: selected.source_url, data: (await bytes(response, MAX_DOWNLOAD)).toString("base64") };
  },
};

await serve(handlers);
