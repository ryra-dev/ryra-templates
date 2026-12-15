import { AdapterError, credential, serve, z, type Column, type Row } from "../../adapters/src/index.ts";
import { json, send, sent } from "../../adapters/src/http.ts";

// 2026-12-01 answers only a page's title in a list unless every property is named, so this
// version, which answers them all, is pinned.
const VERSION = "2026-03-11";
const API = "https://api.notion.com/v1";
const PAGE = 100;

const access = () => ({ Authorization: `Bearer ${credential("NOTION_API_TOKEN")}`, "Notion-Version": VERSION });

const Text = z.array(z.object({ plain_text: z.string() }));
const plain = (text: z.infer<typeof Text>) => text.map((part) => part.plain_text).join("");

const Option = z.object({ id: z.string(), name: z.string() });
const Property = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  select: z.object({ options: z.array(Option) }).optional(),
  status: z.object({
    options: z.array(Option),
    groups: z.array(z.object({ option_ids: z.array(z.string()) })),
  }).optional(),
});
type Property = z.infer<typeof Property>;
const DataSource = z.object({
  object: z.literal("data_source"),
  id: z.string(),
  title: Text,
  url: z.string(),
  last_edited_time: z.string(),
  properties: z.record(z.string(), Property),
});
type DataSource = z.infer<typeof DataSource>;

const Person = z.object({ name: z.string().nullish() });
const Day = z.object({ start: z.string() }).nullable();
// A page's value under a property, by the property's type; a type read here as nothing else is
// left out of the row.
const Held = z.union([
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("title"), title: Text }),
    z.object({ type: z.literal("rich_text"), rich_text: Text }),
    z.object({ type: z.literal("number"), number: z.number().nullable() }),
    z.object({ type: z.literal("select"), select: Option.nullable() }),
    z.object({ type: z.literal("status"), status: Option.nullable() }),
    z.object({ type: z.literal("multi_select"), multi_select: z.array(Option) }),
    z.object({ type: z.literal("date"), date: Day }),
    z.object({ type: z.literal("checkbox"), checkbox: z.boolean() }),
    z.object({ type: z.literal("people"), people: z.array(Person) }),
    z.object({ type: z.literal("url"), url: z.string().nullable() }),
    z.object({ type: z.literal("email"), email: z.string().nullable() }),
    z.object({ type: z.literal("phone_number"), phone_number: z.string().nullable() }),
    z.object({ type: z.literal("created_time"), created_time: z.string() }),
    z.object({ type: z.literal("last_edited_time"), last_edited_time: z.string() }),
    z.object({ type: z.literal("created_by"), created_by: Person }),
    z.object({ type: z.literal("last_edited_by"), last_edited_by: Person }),
    z.object({
      type: z.literal("unique_id"),
      unique_id: z.object({ prefix: z.string().nullable(), number: z.number().nullable() }),
    }),
    z.object({
      type: z.literal("formula"),
      formula: z.union([
        z.object({ type: z.literal("string"), string: z.string().nullable() }),
        z.object({ type: z.literal("number"), number: z.number().nullable() }),
        z.object({ type: z.literal("boolean"), boolean: z.boolean().nullable() }),
        z.object({ type: z.literal("date"), date: Day }),
        z.object({ type: z.string() }),
      ]),
    }),
  ]),
  z.object({ type: z.string() }),
]);
const Page = z.object({
  object: z.literal("page"),
  id: z.string(),
  url: z.string(),
  last_edited_time: z.string(),
  properties: z.record(z.string(), Held),
});
type Page = z.infer<typeof Page>;
// What a list holds of an object the token may only name.
const Partial = z.strictObject({ object: z.string(), id: z.string() });
const Listed = <T extends z.ZodType>(item: T) => z.object({
  results: z.array(z.union([item, Partial])),
  next_cursor: z.string().nullable(),
  has_more: z.boolean(),
});

// What each property's values are, as Ryra holds them. The title is each row's own; relations,
// rollups, files and buttons say nothing a row can show by itself.
function kindOf(property: Property): Column["kind"] | null {
  switch (property.type) {
    case "rich_text": case "url": case "email": case "phone_number": case "created_by":
    case "last_edited_by": case "unique_id": case "formula": return "text";
    case "number": return "number";
    case "date": case "created_time": case "last_edited_time": return "date";
    case "checkbox": return "checkbox";
    case "multi_select": case "people": return "list";
    case "select": return choice((property.select?.options ?? []).map((option) => option.name));
    case "status": {
      const options = property.status?.options ?? [];
      const grouped = (property.status?.groups ?? []).flatMap((group) => group.option_ids);
      const ordered = [...grouped, ...options.map((option) => option.id)];
      const names = [...new Set(ordered)].flatMap((id) => options.filter((option) => option.id === id).map((option) => option.name));
      return choice(names);
    }
    default: return null;
  }
}
// A board has a column per choice, up to as many as Ryra holds; more than that are read as text.
function choice(names: string[]): Column["kind"] {
  const kept = [...new Set(names)].filter((name) => name.length > 0 && name.length <= 256);
  return kept.length <= 64 ? { choice: kept } : "text";
}

// Each property's key in Ryra: its name in lowercase letters, digits and underscores.
function slug(name: string): string {
  const plain = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return (/^[a-z]/.test(plain) ? plain : `p_${plain}`).slice(0, 56).replace(/_+$/, "");
}

type Shown = { column: Column; property: Property };
// The data source's properties as columns, in its own order, after the page's last edit, which
// every page has. Two names that read alike get the later one numbered.
function columnsOf(source: DataSource): Shown[] {
  const taken = new Set(["edited"]);
  const shown: Shown[] = [];
  for (const property of Object.values(source.properties)) {
    const kind = kindOf(property);
    if (kind === null || shown.length >= 63) continue;
    const base = slug(property.name);
    let key = base;
    for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
    taken.add(key);
    shown.push({ column: { key, label: property.name.slice(0, 256) || key, kind }, property });
  }
  return shown;
}
const edited: Column = { key: "edited", label: "Edited", kind: "date" };

const person = (who: z.infer<typeof Person>) => who.name ?? "";
function valueOf(held: z.infer<typeof Held> | undefined): Row["values"][string] {
  if (!held) return null;
  const text = (value: string | null) => value === null ? null : value.slice(0, 65536);
  const list = (values: string[]) => values.filter(Boolean).slice(0, 256).map((value) => value.slice(0, 1024));
  if ("title" in held) return text(plain(held.title));
  if ("rich_text" in held) return text(plain(held.rich_text));
  if ("number" in held && held.type === "number") return held.number;
  if ("select" in held) return held.select?.name ?? null;
  if ("status" in held) return held.status?.name ?? null;
  if ("multi_select" in held) return list(held.multi_select.map((option) => option.name));
  if ("date" in held && held.type === "date") return held.date?.start ?? null;
  if ("checkbox" in held) return held.checkbox;
  if ("people" in held) return list(held.people.map(person));
  if ("url" in held) return text(held.url);
  if ("email" in held) return text(held.email);
  if ("phone_number" in held) return text(held.phone_number);
  if ("created_time" in held) return held.created_time;
  if ("last_edited_time" in held) return held.last_edited_time;
  if ("created_by" in held) return person(held.created_by) || null;
  if ("last_edited_by" in held) return person(held.last_edited_by) || null;
  if ("unique_id" in held) {
    const { prefix, number } = held.unique_id;
    return number === null ? null : prefix ? `${prefix}-${number}` : String(number);
  }
  if ("formula" in held) {
    const result = held.formula;
    if ("string" in result) return text(result.string);
    if ("number" in result) return result.number;
    if ("boolean" in result) return result.boolean;
    if ("date" in result) return result.date?.start ?? null;
  }
  return null;
}

const titleOf = (page: Page) => {
  const title = Object.values(page.properties).find((held) => held.type === "title");
  return title && "title" in title ? plain(title.title).slice(0, 4096) : "";
};
const rowOf = (page: Page, shown: Shown[]): Row => ({
  id: page.id,
  title: titleOf(page),
  link: page.url.startsWith("https://") ? page.url : null,
  values: Object.fromEntries([
    ...shown.map(({ column, property }) => [column.key, valueOf(page.properties[property.name])]),
    ["edited", page.last_edited_time],
  ]),
});

const ID = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const cursorOf = (next: string | null) => {
  if (next !== null && !ID.test(next)) throw new AdapterError("invalid_request");
  return next ?? undefined;
};

// The data sources the token reaches, the last edited first, found by words in their titles.
async function sources(words: string | undefined, next: string | null) {
  const found = await send(new URL(`${API}/search`), access(), {
    filter: { property: "object", value: "data_source" },
    sort: { timestamp: "last_edited_time", direction: "descending" },
    ...(words?.trim() ? { query: words.trim() } : {}),
    start_cursor: cursorOf(next), page_size: PAGE,
  }, Listed(DataSource));
  return { sources: found.results.filter((one): one is DataSource => "properties" in one), found };
}

// A data source as a view names it: its title, as the chooser gave it, or its id. A title two
// data sources share is the last edited of them.
async function sourceOf(view: string, parameters: Record<string, string>): Promise<DataSource> {
  const given = (parameters.database ?? "").trim();
  if (view !== "pages" || !given) throw new AdapterError("invalid_request");
  const named = ID.test(given)
    ? await json(new URL(`${API}/data_sources/${given.replaceAll("-", "")}`), access(), DataSource)
    : (await sources(given, null)).sources.find((one) => plain(one.title) === given);
  if (!named) throw new AdapterError("not_found");
  if (!ID.test(named.id)) throw new AdapterError("invalid_response");
  return named;
}

await serve({
  "rows.list": async ({ view, parameters, words, next }) => {
    if (view === "databases") {
      const { sources: found, found: answer } = await sources(words, next);
      return {
        operation: "rows.list",
        columns: [edited],
        rows: found.map((one): Row => ({
          id: one.id,
          title: plain(one.title).slice(0, 4096),
          link: one.url.startsWith("https://") ? one.url : null,
          values: { edited: one.last_edited_time },
        })),
        next: answer.has_more ? answer.next_cursor : null,
      };
    }
    const source = await sourceOf(view, parameters);
    const shown = columnsOf(source);
    const title = Object.values(source.properties).find((property) => property.type === "title");
    const wanted = (words ?? "").split(/\s+/).filter(Boolean).slice(0, 8);
    const filter = title && wanted.length
      ? { and: wanted.map((word) => ({ property: title.id, title: { contains: word } })) }
      : undefined;
    const found = await send(new URL(`${API}/data_sources/${source.id}/query`), access(), {
      sorts: [{ timestamp: "last_edited_time", direction: "descending" }],
      result_type: "page", filter, start_cursor: cursorOf(next), page_size: PAGE,
    }, Listed(Page));
    const pages = found.results.filter((one): one is Page => "properties" in one);
    return {
      operation: "rows.list",
      columns: [...shown.map((one) => one.column), edited],
      rows: pages.map((page) => rowOf(page, shown)),
      next: found.has_more ? found.next_cursor : null,
    };
  },
  // A page with its title, and on a board grouped by a select or status, in the column it was
  // added under.
  "rows.add": async ({ view, parameters, title, values }) => {
    const source = await sourceOf(view, parameters);
    const shown = columnsOf(source);
    const titled = Object.values(source.properties).find((property) => property.type === "title");
    if (!titled) throw new AdapterError("invalid_request");
    const properties: Record<string, object> = { [titled.id]: { title: [{ text: { content: title } }] } };
    for (const [key, value] of Object.entries(values)) {
      const one = shown.find((each) => each.column.key === key);
      const kind = one?.property.type;
      if (!one || (kind !== "select" && kind !== "status") || typeof value !== "string") {
        throw new AdapterError("invalid_request");
      }
      properties[one.property.id] = { [kind]: { name: value } };
    }
    const made = await send(new URL(`${API}/pages`), access(), {
      parent: { type: "data_source_id", data_source_id: source.id }, properties,
    }, z.union([Page, Partial]));
    if (!("properties" in made) && !ID.test(made.id)) throw new AdapterError("invalid_response");
    const page = "properties" in made ? made : await json(new URL(`${API}/pages/${made.id}`), access(), Page);
    return { operation: "rows.add", row: rowOf(page, shown) };
  },
  "rows.remove": async ({ view, id }) => {
    await sent(pageUrl(view, id), access(), "PATCH", { in_trash: true });
    return { operation: "rows.remove" };
  },
  // The select or status a board is grouped by, by the option's name.
  "rows.change": async ({ view, parameters, id, key, value }) => {
    const url = pageUrl(view, id);
    if (key !== "status" || typeof value !== "string") throw new AdapterError("invalid_request");
    const shown = columnsOf(await sourceOf(view, parameters));
    const one = shown.find((each) => each.column.key === key);
    const kind = one?.property.type;
    if (!one || (kind !== "select" && kind !== "status")) throw new AdapterError("invalid_request");
    const changed = await send(url, access(), { properties: { [one.property.id]: { [kind]: { name: value } } } },
      z.union([Page, Partial]), "PATCH");
    const page = "properties" in changed ? changed : await json(url, access(), Page);
    return { operation: "rows.change", row: rowOf(page, shown) };
  },
});

function pageUrl(view: string, id: string): URL {
  if (view !== "pages" || !ID.test(id)) throw new AdapterError("invalid_request");
  return new URL(`${API}/pages/${id}`);
}
