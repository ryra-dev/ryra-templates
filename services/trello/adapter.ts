import { AdapterError, credential, serve, z, type Column, type Row } from "../../adapters/src/index.ts";
import { json, send } from "../../adapters/src/http.ts";

const API = "https://api.trello.com/1";
// Trello answers every open card of a board at once, which is handed on this many at a time.
const PAGE = 500;

// In a header rather than the query string Trello documents, so neither is part of an address.
const access = () => ({
  Authorization: `OAuth oauth_consumer_key="${credential("TRELLO_API_KEY")}", oauth_token="${credential("TRELLO_TOKEN")}"`,
});
const read = <T extends z.ZodType>(path: string, query: Record<string, string>, shape: T) => {
  const url = new URL(`${API}${path}`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return json(url, access(), shape);
};

const Id = z.string().regex(/^[0-9a-fA-F]{24}$/);
const Board = z.object({
  id: Id,
  name: z.string(),
  desc: z.string(),
  shortUrl: z.string(),
  starred: z.boolean().optional(),
  dateLastActivity: z.string().nullable(),
});
const List = z.object({ id: Id, name: z.string(), pos: z.number() });
const Label = z.object({ id: Id, name: z.string(), color: z.string().nullable() });
const Member = z.object({ id: Id, fullName: z.string() });
const Card = z.object({
  id: Id,
  name: z.string(),
  idList: Id,
  idLabels: z.array(Id),
  idMembers: z.array(Id),
  due: z.string().nullable(),
  dueComplete: z.boolean(),
  dateLastActivity: z.string(),
  shortUrl: z.string(),
});
type Board = z.infer<typeof Board>;
type Card = z.infer<typeof Card>;

const boards = () => read("/members/me/boards", { filter: "open", fields: "id,name,desc,shortUrl,starred,dateLastActivity" }, z.array(Board));

// A view names its board as a person reads it, so the name is found among the boards here.
async function boardNamed(name: string | undefined): Promise<Board> {
  if (!name) throw new AdapterError("invalid_request");
  const all = await boards();
  const found = all.find((one) => one.name === name)
    ?? all.find((one) => one.name.toLowerCase() === name.toLowerCase());
  if (!found) throw new AdapterError("not_found");
  return found;
}

// What a board's cards are read with: its lists in the board's order, its labels and members.
async function parts(board: Board) {
  const [lists, labels, members] = await Promise.all([
    read(`/boards/${board.id}/lists`, { filter: "open", fields: "id,name,pos" }, z.array(List)),
    read(`/boards/${board.id}/labels`, { fields: "id,name,color", limit: "1000" }, z.array(Label)),
    read(`/boards/${board.id}/members`, { fields: "id,fullName" }, z.array(Member)),
  ]);
  const ordered = [...lists].sort((a, b) => a.pos - b.pos);
  const names = [...new Set(ordered.map((one) => one.name).filter((name) => name.length > 0 && name.length <= 256))];
  const columns: Column[] = [
    { key: "list", label: "List", kind: names.length > 0 && names.length <= 64 ? { choice: names } : "text" },
    { key: "labels", label: "Labels", kind: "list" },
    { key: "members", label: "Members", kind: "list" },
    { key: "due", label: "Due", kind: "date" },
    { key: "done", label: "Done", kind: "checkbox" },
    { key: "activity", label: "Last activity", kind: "date" },
  ];
  const listName = new Map(ordered.map((one) => [one.id, one.name]));
  // A label may have only a colour, which is then what it is called.
  const labelName = new Map(labels.map((one) => [one.id, one.name || one.color || ""]));
  const memberName = new Map(members.map((one) => [one.id, one.fullName]));
  const row = (card: Card): Row => ({
    id: card.id,
    title: card.name,
    link: card.shortUrl,
    values: {
      list: listName.get(card.idList) ?? null,
      labels: card.idLabels.map((id) => labelName.get(id)).filter((name): name is string => !!name),
      members: card.idMembers.map((id) => memberName.get(id)).filter((name): name is string => !!name),
      due: card.due,
      done: card.dueComplete,
      activity: card.dateLastActivity,
    },
  });
  return { ordered, labels, columns, row };
}

async function cards(parameters: Record<string, string>, next: string | null) {
  const start = next === null ? 0 : Number(next);
  if (!Number.isInteger(start) || start < 0) throw new AdapterError("invalid_request");
  const board = await boardNamed(parameters.board);
  const [{ columns, row }, all] = await Promise.all([parts(board), read(`/boards/${board.id}/cards`, {}, z.array(Card))]);
  const end = start + PAGE;
  return {
    operation: "rows.list" as const, columns, rows: all.slice(start, end).map(row),
    next: end < all.length ? String(end) : null, total: all.length,
  };
}

// Every open board the sign-in is a member of, the last active first. Trello lists them without
// finding by words, so words keep those whose name or description holds each one.
async function boardRows(words: string | undefined) {
  const wanted = (words ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const columns: Column[] = [
    { key: "description", label: "Description", kind: "text" },
    { key: "starred", label: "Starred", kind: "checkbox" },
    { key: "activity", label: "Last activity", kind: "date" },
  ];
  const rows = (await boards())
    .filter((one) => wanted.every((word) => `${one.name} ${one.desc}`.toLowerCase().includes(word)))
    .sort((a, b) => (b.dateLastActivity ?? "").localeCompare(a.dateLastActivity ?? ""))
    .slice(0, 1000)
    .map((one): Row => ({
      id: one.id,
      title: one.name,
      link: one.shortUrl,
      values: { description: one.desc, starred: one.starred ?? false, activity: one.dateLastActivity },
    }));
  return { operation: "rows.list" as const, columns, rows, next: null };
}

await serve({
  "rows.list": async ({ view, parameters, words, next }) => {
    if (view === "boards") return boardRows(words);
    if (view !== "cards") throw new AdapterError("invalid_request");
    return cards(parameters, next);
  },
  // A card at the bottom of the list named, or of the board's first list. A label the board
  // does not have is left out, which Ryra reads from the row it answers with.
  "rows.add": async ({ view, parameters, title, values }) => {
    if (view !== "cards") throw new AdapterError("invalid_request");
    const { list, labels = [], due } = values;
    if (!Array.isArray(labels)) throw new AdapterError("invalid_request");
    if (list != null && typeof list !== "string") throw new AdapterError("invalid_request");
    if (due != null && (typeof due !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(due))) throw new AdapterError("invalid_request");
    const board = await boardNamed(parameters.board);
    const { ordered, labels: known, row } = await parts(board);
    const into = list ? ordered.find((one) => one.name === list) : ordered[0];
    if (!into) throw new AdapterError("not_found");
    const url = new URL(`${API}/cards`);
    url.searchParams.set("idList", into.id);
    url.searchParams.set("name", title);
    url.searchParams.set("pos", "bottom");
    const idLabels = known.filter((one) => labels.includes(one.name)).map((one) => one.id);
    if (idLabels.length > 0) url.searchParams.set("idLabels", idLabels.join(","));
    if (due) url.searchParams.set("due", due);
    const card = await send(url, access(), {}, Card);
    return { operation: "rows.add", row: row(card) };
  },
  "rows.remove": async ({ view, id }) => {
    const url = cardUrl(view, id);
    url.searchParams.set("closed", "true");
    await send(url, access(), {}, Card, "PUT");
    return { operation: "rows.remove" };
  },
  // To the bottom of the board's list by that name.
  "rows.change": async ({ view, parameters, id, key, value }) => {
    const url = cardUrl(view, id);
    if (key !== "list" || typeof value !== "string") throw new AdapterError("invalid_request");
    const { ordered, row } = await parts(await boardNamed(parameters.board));
    const into = ordered.find((one) => one.name === value);
    if (!into) throw new AdapterError("invalid_request");
    url.searchParams.set("idList", into.id);
    url.searchParams.set("pos", "bottom");
    return { operation: "rows.change", row: row(await send(url, access(), {}, Card, "PUT")) };
  },
});

function cardUrl(view: string, id: string): URL {
  if (view !== "cards" || !Id.safeParse(id).success) throw new AdapterError("invalid_request");
  return new URL(`${API}/cards/${id}`);
}
