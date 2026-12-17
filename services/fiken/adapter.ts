import { AdapterError, credential, serve, z, type Column, type Condition, type Row } from "../../adapters/src/index.ts";
import { bytes, get } from "../../adapters/src/http.ts";

const Company = z.object({
  name: z.string(), slug: z.string(), organizationNumber: z.string().nullish(), hasApiAccess: z.boolean().nullish(),
});
const Contact = z.object({ name: z.string().nullish() });
const Invoice = z.object({
  invoiceId: z.number(),
  invoiceNumber: z.number().nullish(),
  issueDate: z.string().nullish(),
  dueDate: z.string().nullish(),
  net: z.number().nullish(),
  gross: z.number().nullish(),
  netInNok: z.number().nullish(),
  grossInNok: z.number().nullish(),
  currency: z.string().nullish(),
  customer: Contact.nullish(),
  sale: z.object({
    settled: z.boolean().nullish(), outstandingBalance: z.number().nullish(), deleted: z.boolean().nullish(),
  }).nullish(),
});
const Purchase = z.object({
  purchaseId: z.number(),
  identifier: z.string().nullish(),
  date: z.string(),
  dueDate: z.string().nullish(),
  paid: z.boolean(),
  supplier: Contact.nullish(),
  lines: z.array(z.object({
    description: z.string().nullish(), netPrice: z.number().nullish(), vat: z.number().nullish(), account: z.string().nullish(),
  })),
  deleted: z.boolean().nullish(),
});
const Account = z.object({ code: z.string(), name: z.string().nullish() });
const Balance = Account.extend({ balance: z.number().nullish() });

const companyColumns: Column[] = [
  { key: "number", label: "Organization number", kind: "text" },
  { key: "api", label: "API access", kind: "checkbox" },
];
const invoiceColumns: Column[] = [
  { key: "number", label: "Number", kind: "number" },
  { key: "customer", label: "Customer", kind: "text" },
  { key: "issued", label: "Issued", kind: "date" },
  { key: "due", label: "Due", kind: "date" },
  { key: "amount", label: "Amount", kind: "number" },
  { key: "net", label: "Without VAT", kind: "number" },
  { key: "outstanding", label: "Outstanding", kind: "number" },
  { key: "paid", label: "Paid", kind: "checkbox" },
];
const purchaseColumns: Column[] = [
  { key: "supplier", label: "Supplier", kind: "text" },
  { key: "date", label: "Date", kind: "date" },
  { key: "due", label: "Due", kind: "date" },
  { key: "amount", label: "Amount", kind: "number" },
  { key: "net", label: "Without VAT", kind: "number" },
  { key: "account", label: "Account", kind: "text" },
  { key: "paid", label: "Paid", kind: "checkbox" },
];
const accountColumns: Column[] = [
  { key: "code", label: "Code", kind: "text" },
  { key: "balance", label: "Balance", kind: "number" },
];
// Fiken's most in a page, and how many of its pages make one of Ryra's: a thousand rows.
const SIZE = 100;
const PAGES = 10;
const DAY = /^\d{4}-\d{2}-\d{2}/;

// Fiken counts money in hundredths of a krone.
const kroner = (cents: number | null | undefined) => typeof cents === "number" ? cents / 100 : null;
const text = (value: string | null | undefined) => value?.slice(0, 65536) ?? null;

// One page of a list, which Fiken numbers from nought, and how many pages the list has. Fiken
// allows a sign-in one request at a time, so nothing here is asked for side by side.
async function page<T extends z.ZodType>(path: string, item: T, query: Record<string, string>, number: number) {
  const url = new URL(`https://api.fiken.no/api/v2/${path}`);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  url.searchParams.set("page", String(number));
  url.searchParams.set("pageSize", String(SIZE));
  const response = await get(url, { Authorization: `Bearer ${credential("FIKEN_ACCESS_TOKEN")}`, "X-Request-ID": crypto.randomUUID() });
  if (!response.ok) { await response.body?.cancel(); throw new AdapterError("invalid_response"); }
  const pages = Number(response.headers.get("fiken-api-page-count") ?? "1");
  let listed;
  try { listed = z.array(item).safeParse(JSON.parse((await bytes(response, 20 * 1024 * 1024)).toString("utf8"))); }
  catch { throw new AdapterError("invalid_response"); }
  if (!listed.success || !Number.isInteger(pages) || pages < 0) throw new AdapterError("invalid_response");
  return { items: listed.data, pages };
}

const numbered = (next: string | null) => {
  const number = next === null ? 0 : Number(next);
  if (!Number.isInteger(number) || number < 0 || (next !== null && !/^\d+$/.test(next))) throw new AdapterError("invalid_request");
  return number;
};

// A list from its first page on, as Fiken orders it.
async function onward<T extends z.ZodType>(path: string, item: T, query: Record<string, string>, next: string | null) {
  const from = numbered(next);
  const items: z.output<T>[] = [];
  for (let number = from; number < from + PAGES; number++) {
    const read = await page(path, item, query, number);
    items.push(...read.items);
    if (number + 1 >= read.pages) return { items, next: null };
  }
  return { items, next: String(from + PAGES) };
}

// A list Fiken gives the oldest first, read from its last page back so the newest come first.
// Its first page says how many pages there are, and is the last one read.
async function newest<T extends z.ZodType>(path: string, item: T, query: Record<string, string>, next: string | null) {
  const first = next === null ? await page(path, item, query, 0) : undefined;
  const from = first ? first.pages - 1 : numbered(next);
  const to = Math.max(from - PAGES + 1, 0);
  const items: z.output<T>[] = [];
  for (let number = from; number >= to; number--) {
    const read = number === 0 && first ? first : await page(path, item, query, number);
    items.push(...read.items.reverse());
  }
  return { items, next: to > 0 ? String(to - 1) : null };
}

// The company a view is of, as Fiken addresses it: found by its name, as choosing one gives it,
// its organization number or that address. With none named it is the sign-in's only company,
// and a sign-in that reaches several has to say which.
async function company(wanted: string | undefined): Promise<string> {
  const all: z.infer<typeof Company>[] = [];
  for (let next: string | null = null, read; ; next = read.next) {
    read = await onward("companies", Company, {}, next);
    all.push(...read.items);
    if (read.next === null) break;
  }
  const asked = wanted?.trim().toLowerCase() ?? "";
  if (asked === "") {
    if (all.length !== 1) throw new AdapterError(all.length === 0 ? "not_found" : "invalid_request");
    return encodeURIComponent(all[0]!.slug);
  }
  const found = all.find((one) =>
    one.name.toLowerCase() === asked || one.slug.toLowerCase() === asked || one.organizationNumber === asked.replace(/\s/g, ""));
  if (!found) throw new AdapterError("not_found");
  return encodeURIComponent(found.slug);
}

// Each condition as the filter Fiken has for it: a date by the field `dates` names for its
// column, past, at or short of a day, and paid by the field `paid` names.
function narrowed(where: Condition[], dates: Record<string, string>, paid: string): Record<string, string> {
  const query: Record<string, string> = {};
  for (const { key, test, value, not } of where) {
    const field = dates[key];
    const day = DAY.exec(value)?.[0];
    if (key === "paid" && test === "is" && (value === "true" || value === "false")) query[paid] = String((value === "true") !== not);
    else if (field && day && test !== "is" && test !== "has") {
      const after = (test === "greater" || test === "at_least") !== not;
      const at = (test === "at_least" || test === "at_most") !== not;
      query[`${field}${after ? "G" : "L"}${at ? "e" : "t"}`] = day;
    } else throw new AdapterError("invalid_request");
  }
  return query;
}

await serve({
  "rows.list": async ({ view, parameters, where, next }) => {
    if (view === "invoices") {
      const query = narrowed(where, { issued: "issueDate", due: "dueDate" }, "settled");
      const read = await newest(`companies/${await company(parameters.company)}/invoices`, Invoice, query, next);
      const rows = read.items.filter((one) => !one.sale?.deleted).map((one): Row => {
        // An amount is summed with the others only in kroner, which an invoice in another
        // currency has beside its own.
        const own = (one.currency ?? "NOK") === "NOK";
        return {
          id: String(one.invoiceId),
          title: `Invoice ${one.invoiceNumber ?? one.invoiceId}`,
          link: null,
          values: {
            number: one.invoiceNumber ?? null,
            customer: text(one.customer?.name),
            issued: one.issueDate ?? null,
            due: one.dueDate ?? null,
            amount: kroner(one.grossInNok ?? (own ? one.gross : null)),
            net: kroner(one.netInNok ?? (own ? one.net : null)),
            outstanding: kroner(one.sale?.outstandingBalance),
            paid: one.sale?.settled ?? null,
          },
        };
      });
      return { operation: "rows.list", columns: invoiceColumns, rows, next: read.next };
    }
    if (view === "purchases") {
      const query = narrowed(where, { date: "date" }, "paid");
      const slug = await company(parameters.company);
      const read = await newest(`companies/${slug}/purchases`, Purchase, query, next);
      const kept = read.items.filter((one) => !one.deleted);
      // A line names its account by code alone, so the names are asked for once, for the codes
      // these purchases use.
      const codes = [...new Set(kept.flatMap((one) => one.lines.flatMap((line) => line.account?.split(":")[0] ?? [])))]
        .filter((code) => /^\d{4}$/.test(code));
      const names = new Map<string, string>();
      for (let more: string | null = null, listed; codes.length > 0; more = listed.next) {
        listed = await onward(`companies/${slug}/accounts`, Account, { range: codes.join(",") }, more);
        for (const one of listed.items) if (one.name) names.set(one.code, one.name);
        if (listed.next === null) break;
      }
      const rows = kept.map((one): Row => {
        const accounts = [...new Set(one.lines.flatMap((line) => line.account ?? []))];
        return {
          id: String(one.purchaseId),
          title: (one.lines.find((line) => line.description?.trim())?.description ?? one.identifier ?? `Purchase ${one.purchaseId}`).slice(0, 4096),
          link: null,
          values: {
            supplier: text(one.supplier?.name),
            date: one.date,
            due: one.dueDate ?? null,
            amount: kroner(one.lines.reduce((sum, line) => sum + (line.netPrice ?? 0) + (line.vat ?? 0), 0)),
            net: kroner(one.lines.reduce((sum, line) => sum + (line.netPrice ?? 0), 0)),
            account: text(accounts.map((code) => names.has(code) ? `${code} ${names.get(code)}` : code).join(", ")) || null,
            paid: one.paid,
          },
        };
      });
      return { operation: "rows.list", columns: purchaseColumns, rows, next: read.next };
    }
    if (where.length > 0) throw new AdapterError("invalid_request");
    if (view === "accounts") {
      const date = parameters.date?.trim() || new Date().toISOString().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new AdapterError("invalid_request");
      const read = await onward(`companies/${await company(parameters.company)}/accountBalances`, Balance, { date }, next);
      const rows = read.items.map((one): Row => ({
        id: one.code, title: (one.name ?? one.code).slice(0, 4096), link: null,
        values: { code: one.code, balance: kroner(one.balance) },
      }));
      return { operation: "rows.list", columns: accountColumns, rows, next: read.next };
    }
    if (view !== "companies") throw new AdapterError("invalid_request");
    const read = await onward("companies", Company, {}, next);
    const rows = read.items.map((one): Row => ({
      id: one.slug, title: one.name.slice(0, 4096), link: null,
      values: { number: one.organizationNumber ?? null, api: one.hasApiAccess ?? null },
    }));
    return { operation: "rows.list", columns: companyColumns, rows, next: read.next };
  },
});
