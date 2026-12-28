import { z } from "zod";
export { z };

export const MAX_DOWNLOAD = 25 * 1024 * 1024;
export const FileId = z.strictObject({ drive: z.string().max(2048), item: z.string().min(1).max(2048) });
export const Location = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("root") }),
  z.strictObject({ kind: z.literal("site"), url: z.string().max(8192) }),
  z.strictObject({ kind: z.literal("folder"), id: FileId }),
]);
const name = z.string().regex(/^[a-z][a-z0-9_-]*$/).max(64);
// A condition every row answered must meet, or with `not` must not: the column holds exactly the
// value (is), holds it among others (has), or a number or date past it (greater), at it or past
// (at_least), short of it (less) or at it or short (at_most). A date is YYYY-MM-DD.
export const Test = z.enum(["is", "has", "greater", "at_least", "less", "at_most"]);
export const Condition = z.strictObject({
  key: name, test: Test, value: z.string().max(1024), not: z.boolean().default(false),
});
// What a row holds under a column: text, a number, a checkbox, nothing, or a list of text.
export const Value = z.union([
  z.string().max(65536), z.number(), z.boolean(), z.null(), z.array(z.string().max(1024)).max(256),
]);
export const Request = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("files.list"), location: Location, next: z.string().max(8192).nullable() }),
  z.strictObject({ operation: z.literal("files.download"), id: FileId }),
  // One of the views the adapter declares, with the parameters a view file gave it.
  z.strictObject({
    operation: z.literal("rows.list"), view: name,
    parameters: z.record(name, z.string().max(1024)),
    // Conditions on columns the view declares it filters, each a test it declares there.
    where: z.array(Condition).max(32).default([]),
    // What a person typed to find rows by, for a view that declares it finds.
    words: z.string().max(1024).optional(),
    // What a view of notes reads beside them: the values its notes hold of the column the view
    // declares it `matches` on, only to a view that declares it is `asked`. Answer the rows of
    // these values and no others, each holding under that column the value it is for, the
    // newest first where one value has several. Ryra matches them whatever their case.
    // A view that is the `text_of` another is handed the ids of that view's rows here instead.
    matching: z.array(z.string().min(1).max(1024)).max(50).default([]),
    next: z.string().max(8192).nullable(),
  }),
  // A new row in that view: its title, and values under the columns the view declares it adds.
  z.strictObject({
    operation: z.literal("rows.add"), view: name, parameters: z.record(name, z.string().max(1024)),
    title: z.string().min(1).max(4096), values: z.record(name, Value),
  }),
  // A row of that view taken out of it, as the view declares it removes: deleted, moved to the
  // system's trash, archived or closed.
  z.strictObject({
    operation: z.literal("rows.remove"), view: name, parameters: z.record(name, z.string().max(1024)),
    id: z.string().min(1).max(2048),
  }),
  // One value of a row of that view changed, under a column the view declares it changes.
  z.strictObject({
    operation: z.literal("rows.change"), view: name, parameters: z.record(name, z.string().max(1024)),
    id: z.string().min(1).max(2048), key: name, value: Value,
  }),
  // One of the actions the view declares, done once, with a value under each of its fields.
  // `id` is the row it is done for, where it is done from one of the view's own rows. It is
  // sent only when a person was shown exactly these values and said yes, and never twice: do
  // it once and do not try again.
  z.strictObject({
    operation: z.literal("rows.act"), view: name, parameters: z.record(name, z.string().max(1024)),
    action: name, id: z.string().min(1).max(2048).nullable(), values: z.record(name, Value),
  }),
]);
export const Input = z.strictObject({ version: z.literal(1), request: Request });
const page = z.url().refine((value) => {
  const url = new URL(value);
  return url.protocol === "https:" && !url.username && !url.password;
});
const sourceUrl = z.union([z.literal(""), page]);
export const File = z.strictObject({
  id: FileId,
  name: z.string().min(1).max(4096),
  kind: z.enum(["file", "folder"]),
  size: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  mime: z.string().nullable(),
  source_url: sourceUrl,
});
// A choice lists its values in order, which is the order of a board grouped by it.
export const ColumnKind = z.union([
  z.enum(["text", "number", "date", "checkbox", "list"]),
  z.strictObject({ choice: z.array(z.string().min(1).max(256)).max(64) }),
]);
export const Column = z.strictObject({ key: name, label: z.string().min(1).max(256), kind: ColumnKind });
export const Row = z.strictObject({
  id: z.string().min(1).max(2048),
  title: z.string().max(4096),
  link: sourceUrl.nullable(),
  values: z.record(name, Value),
});
export const FailureCode = z.enum([
  "unauthorized", "denied", "not_found", "rate_limited", "invalid_request",
  "invalid_response", "too_large", "unavailable",
]);
export const Output = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("files.list"), files: z.array(File).max(1000), next: z.string().max(8192).nullable() }),
  z.strictObject({
    operation: z.literal("files.download"), name: z.string().min(1).max(4096),
    mime: z.string().nullable(), source_url: sourceUrl,
    data: z.base64().max(Math.ceil(MAX_DOWNLOAD / 3) * 4),
  }),
  z.strictObject({
    operation: z.literal("rows.list"), columns: z.array(Column).max(64),
    rows: z.array(Row).max(1000), next: z.string().max(8192).nullable(),
    // How many rows the view has in all, where the provider says.
    total: z.number().int().nonnegative().optional(),
    // How many rows it holds for each value of `matching`, by the value as the request wrote
    // it, from a view that declares `matches.counts`: counted as far as that many.
    counts: z.record(z.string().min(1).max(1024), z.number().int().nonnegative()).optional(),
  }),
  z.strictObject({ operation: z.literal("rows.add"), row: Row }),
  z.strictObject({ operation: z.literal("rows.remove") }),
  // The row as the change left it.
  z.strictObject({ operation: z.literal("rows.change"), row: Row }),
  // What became of an action. `done` once the provider answered that it was. `unconfirmed`
  // where it was sent and no answer came back: it may have been done, so it is no error, and
  // Ryra tells its person to look before doing it again. `link` is where what it made is, or
  // null. An error says that nothing was done.
  z.strictObject({ operation: z.literal("rows.act"), outcome: z.enum(["done", "unconfirmed"]), link: page.nullable() }),
  z.strictObject({ operation: z.literal("error"), code: FailureCode }),
]);
export const Response = z.strictObject({ version: z.literal(1), result: Output });
export type FileId = z.infer<typeof FileId>;
export type File = z.infer<typeof File>;
export type Location = z.infer<typeof Location>;
export type Request = z.infer<typeof Request>;
export type Output = z.infer<typeof Output>;
export type FailureCode = z.infer<typeof FailureCode>;
export type Column = z.infer<typeof Column>;
export type Row = z.infer<typeof Row>;
export type Condition = z.infer<typeof Condition>;

type Operation = Request["operation"];
export type Handlers = {
  [K in Operation]?: (request: Extract<Request, { operation: K }>) =>
    Promise<Extract<Output, { operation: K }>>;
};

export class AdapterError extends Error {
  constructor(readonly code: FailureCode) { super(code); }
}

export function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new AdapterError("unauthorized");
  return value;
}

// A moment a provider gives in any ISO form, as Ryra reads one under a date column: to the
// second, in UTC. Ryra reads neither an offset nor a fraction of a second.
export function stamp(value: string | null | undefined): string | null {
  const at = Date.parse(value ?? "");
  return Number.isNaN(at) ? null : new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export async function serve(handlers: Handlers): Promise<void> {
  let result: Output;
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size > 64 * 1024) throw new AdapterError("invalid_request");
      chunks.push(bytes);
    }
    let decoded: unknown;
    try { decoded = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
    catch { throw new AdapterError("invalid_request"); }
    const input = Input.safeParse(decoded);
    if (!input.success) throw new AdapterError("invalid_request");
    const request = input.data.request;
    switch (request.operation) {
      case "files.list": {
        const handler = handlers[request.operation];
        if (!handler) throw new AdapterError("invalid_request");
        result = await handler(request);
        break;
      }
      case "files.download": {
        const handler = handlers[request.operation];
        if (!handler) throw new AdapterError("invalid_request");
        result = await handler(request);
        break;
      }
      case "rows.list": {
        const handler = handlers[request.operation];
        if (!handler) throw new AdapterError("invalid_request");
        result = await handler(request);
        break;
      }
      case "rows.add": {
        const handler = handlers[request.operation];
        if (!handler) throw new AdapterError("invalid_request");
        result = await handler(request);
        break;
      }
      case "rows.remove": {
        const handler = handlers[request.operation];
        if (!handler) throw new AdapterError("invalid_request");
        result = await handler(request);
        break;
      }
      case "rows.change": {
        const handler = handlers[request.operation];
        if (!handler) throw new AdapterError("invalid_request");
        result = await handler(request);
        break;
      }
      case "rows.act": {
        const handler = handlers[request.operation];
        if (!handler) throw new AdapterError("invalid_request");
        result = await handler(request);
        break;
      }
    }
    const parsed = Output.safeParse(result);
    if (!parsed.success || result.operation !== request.operation) throw new AdapterError("invalid_response");
    if (result.operation === "rows.list") {
      const keys = new Set(result.columns.map((column) => column.key));
      if (result.rows.some((row) => Object.keys(row.values).some((key) => !keys.has(key)))) {
        throw new AdapterError("invalid_response");
      }
    }
    result = parsed.data;
  } catch (error) {
    result = { operation: "error", code: error instanceof AdapterError ? error.code : "invalid_response" };
  }
  // Provider responses and exception text may contain credentials or signed URLs.
  process.stdout.write(JSON.stringify({ version: 1, result }) + "\n");
}
