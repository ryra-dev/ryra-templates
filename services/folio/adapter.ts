import { AdapterError, credential, serve, stamp, z, type Column, type Condition, type Row } from "../../adapters/src/index.ts";
import { json } from "../../adapters/src/http.ts";

const Account = z.object({
  accountNumber: z.string(),
  name: z.string(),
  type: z.string(),
  balance: z.string(),
  balanceUpdatedAt: z.string().optional(),
  completeTransactionsAt: z.string().optional(),
});
const Party = z.object({ name: z.string().optional(), accountNumber: z.string().optional() });
const Transaction = z.object({
  id: z.string(),
  eventId: z.string().optional(),
  creditorEventId: z.string().optional(),
  description: z.string(),
  bookingDate: z.string(),
  message: z.string().optional(),
  creditor: Party,
  debtor: Party,
  transactionAmount: z.object({ amount: z.string() }),
  cardAuthorization: z.object({ merchantId: z.string().optional(), merchantName: z.string().optional() }).optional(),
  purpose: z.string().optional(),
  complete: z.boolean().optional(),
  ledgerCategory: z.object({ id: z.string() }).optional(),
});
type Transaction = z.infer<typeof Transaction>;
const Accounts = z.object({ accounts: z.array(Account) });
const Transactions = z.object({
  transactions: z.object({ booked: z.array(Transaction) }).optional(),
  includes: z.object({ merchants: z.array(z.object({ id: z.string(), name: z.string() })).optional() }).optional(),
});
const Category = z.object({ title: z.string(), accountName: z.string(), accountNumber: z.number(), isIncoming: z.boolean() });
type Category = z.infer<typeof Category>;

const DIRECTIONS = ["In", "Out", "Transfer"];
const transactionColumns: Column[] = [
  { key: "date", label: "Date", kind: "date" },
  { key: "amount", label: "Amount", kind: "number" },
  { key: "direction", label: "Direction", kind: { choice: DIRECTIONS } },
  { key: "counterparty", label: "To or from", kind: "text" },
  { key: "category", label: "Category", kind: "text" },
  { key: "ledger", label: "Ledger account", kind: "text" },
  { key: "account", label: "Account", kind: "text" },
  { key: "purpose", label: "Purpose", kind: "text" },
  { key: "documented", label: "Documented", kind: "checkbox" },
];
const accountColumns: Column[] = [
  { key: "number", label: "Number", kind: "text" },
  { key: "type", label: "Type", kind: { choice: ["Operational", "Card", "Savings", "Tax", "Earmarks"] } },
  { key: "balance", label: "Balance", kind: "number" },
  { key: "changed", label: "Balance changed", kind: "date" },
  { key: "documented", label: "Documented to", kind: "date" },
];
// The most rows Ryra takes in one answer. Folio answers a whole period at once, so a page is a
// slice of it, and the period is asked for again for the next.
const SIZE = 1000;
const DAY = /^\d{4}-\d{2}-\d{2}/;

const apiKey = () => credential("FOLIO_API_KEY");
const at = (path: string) => new URL(`https://api.folio.no/v2/${path}`);
const accounts = async () => (await json(at("accounts"), apiKey(), Accounts)).accounts;
const text = (value: string | undefined) => value?.slice(0, 65536) ?? null;
const money = (value: string) => {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
};

// The days to read, as Folio takes them: whole days, each end included. They are the ones the
// view's parameters name, since and until, narrowed by its filters on date, where past a day is
// from the next and short of one is to the day before. With no first day it is the first of
// this month a year ago, so a view by month has twelve whole months before this one.
function period(parameters: Record<string, string>, where: Condition[]): { since: string; until?: string } {
  const named = (name: string) => {
    const day = parameters[name]?.trim() ?? "";
    if (day !== "" && (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day)))) throw new AdapterError("invalid_request");
    return day === "" ? undefined : day;
  };
  let since = named("since");
  let until = named("until");
  for (const { key, test, value, not } of where) {
    const time = Date.parse(DAY.exec(value)?.[0] ?? "");
    if (key !== "date" || test === "is" || test === "has" || Number.isNaN(time)) throw new AdapterError("invalid_request");
    const first = (test === "greater" || test === "at_least") !== not;
    // A moment within a day leaves that day in, and the view applies the filter itself.
    const beside = value.length === 10 && (test === "greater" || test === "less") !== not;
    const day = new Date(time + (beside ? (first ? 1 : -1) : 0) * 86400000).toISOString().slice(0, 10);
    if (first) since = since === undefined || day > since ? day : since;
    else until = until === undefined || day < until ? day : until;
  }
  const now = new Date();
  return { since: since ?? new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 1)).toISOString().slice(0, 10), until };
}

// Folio names a transaction's category by an id and answers what it is one at a time, so each
// is asked for once, a few side by side. One Folio no longer has leaves its rows without.
async function categories(ids: string[]): Promise<Map<string, Category>> {
  const found = new Map<string, Category>();
  const waiting = [...new Set(ids)];
  const worker = async () => {
    for (let id = waiting.pop(); id !== undefined; id = waiting.pop()) {
      try { found.set(id, await json(at(`categories/${encodeURIComponent(id)}`), apiKey(), Category)); }
      catch (error) { if (!(error instanceof AdapterError) || error.code !== "not_found") throw error; }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return found;
}

async function transactions(parameters: Record<string, string>, where: Condition[], next: string | null) {
  const { since, until } = period(parameters, where);
  const wanted = (parameters.direction ?? "").trim().toLowerCase();
  const narrowed = wanted === "" ? null : DIRECTIONS.find((one) => one.toLowerCase() === wanted);
  if (narrowed === undefined || (next !== null && !/^\d{4}-\d{2}-\d{2} .+$/.test(next))) throw new AdapterError("invalid_request");
  const own = await accounts();
  const names = new Map(own.map((one) => [one.accountNumber, one.name]));
  // An account is its name, as choosing one gives it, or its number as somebody writes it.
  const named = (parameters.account ?? "").trim();
  const account = named === "" ? null : own.find((one) =>
    one.name.toLowerCase() === named.toLowerCase() || one.accountNumber === named.replace(/[\s.]/g, ""));
  if (account === undefined) throw new AdapterError("not_found");
  if (until !== undefined && until < since) return { operation: "rows.list" as const, columns: transactionColumns, rows: [], next: null, total: 0 };
  const url = at(account ? `accounts/${encodeURIComponent(account.accountNumber)}/transactions` : "transactions");
  url.searchParams.set("startDate", since);
  if (until !== undefined) url.searchParams.set("endDate", until);
  if (!account) url.searchParams.set("includeMerchants", "true");
  const answered = await json(url, apiKey(), Transactions, 30 * 1024 * 1024);
  const booked = answered.transactions?.booked ?? [];
  const merchants = new Map((answered.includes?.merchants ?? []).map((one) => [one.id, one.name]));
  const known = await categories(booked.flatMap((one) => one.ledgerCategory?.id ?? []));

  // A transaction names who paid and who was paid and not which of them is the company, so the
  // company's own account numbers say whether money came in, went out or moved between its
  // accounts. Folio marks both sides of such a move with the event that received it. Where
  // neither end is an account of the company, the category says which way the money went.
  const sided = (one: Transaction) => {
    const from = names.get(one.debtor.accountNumber ?? "");
    const to = names.get(one.creditor.accountNumber ?? "");
    if (one.creditorEventId !== undefined || (from !== undefined && to !== undefined)) {
      const received = one.creditorEventId !== undefined && one.eventId === one.creditorEventId;
      return { direction: "Transfer", on: received ? to : from, other: received ? from ?? one.debtor.name : to ?? one.creditor.name };
    }
    if (from !== undefined) return { direction: "Out", on: from, other: one.creditor.name };
    if (to !== undefined) return { direction: "In", on: to, other: one.debtor.name };
    const incoming = known.get(one.ledgerCategory?.id ?? "")?.isIncoming;
    if (incoming === undefined) return { direction: null, on: undefined, other: undefined };
    return incoming ? { direction: "In", on: undefined, other: one.debtor.name } : { direction: "Out", on: undefined, other: one.creditor.name };
  };
  const kept = booked.map((one) => ({ one, ...sided(one) }))
    .filter((row) => narrowed === null || row.direction === narrowed)
    .sort((a, b) => b.one.bookingDate.localeCompare(a.one.bookingDate) || a.one.id.localeCompare(b.one.id));
  // The next page starts after the last row of this one, by its day and id, so a transaction
  // booked between two pages moves nothing.
  const start = next === null ? 0 : kept.findIndex(({ one }) =>
    one.bookingDate < next.slice(0, 10) || (one.bookingDate === next.slice(0, 10) && one.id > next.slice(11)));
  const page = start < 0 ? [] : kept.slice(start, start + SIZE);
  const rows = page.map(({ one, direction, on, other }): Row => {
    const category = known.get(one.ledgerCategory?.id ?? "");
    const merchant = merchants.get(one.cardAuthorization?.merchantId ?? "") ?? one.cardAuthorization?.merchantName;
    return {
      id: one.id,
      title: one.description.slice(0, 4096),
      link: null,
      values: {
        date: one.bookingDate,
        amount: money(one.transactionAmount.amount),
        direction,
        counterparty: text(merchant ?? other),
        category: text(category?.title),
        ledger: text(category && `${category.accountNumber} ${category.accountName}`),
        account: text(account?.name ?? on),
        purpose: text(one.purpose ?? one.message),
        documented: one.complete ?? null,
      },
    };
  });
  const last = page[page.length - 1];
  return {
    operation: "rows.list" as const, columns: transactionColumns, rows,
    next: last !== undefined && start + SIZE < kept.length ? `${last.one.bookingDate} ${last.one.id}` : null,
    total: kept.length,
  };
}

await serve({
  "rows.list": async ({ view, parameters, where, next }) => {
    if (view === "transactions") return transactions(parameters, where, next);
    if (view !== "accounts" || where.length > 0) throw new AdapterError("invalid_request");
    const rows = (await accounts()).map((one): Row => ({
      id: one.accountNumber,
      title: one.name,
      link: null,
      values: {
        number: one.accountNumber,
        type: one.type,
        balance: money(one.balance),
        changed: stamp(one.balanceUpdatedAt),
        documented: stamp(one.completeTransactionsAt),
      },
    }));
    return { operation: "rows.list", columns: accountColumns, rows, next: null };
  },
});
