import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

// Shaped from Folio's published description, https://api.folio.no/v2/api.yml: an amount has no
// sign, both ends of a transaction are named, and a category is an id answered on its own.
const environment = { FOLIO_API_KEY: "private-test-key" };
const accounts = { accounts: [
  { accountNumber: "36060000000", name: "Drift", type: "Operational", balance: "1000.50",
    balanceUpdatedAt: "2025-01-13T13:37:00.123Z", matchingTransactionsAt: "2025-01-13T13:37:00Z", completeTransactionsAt: "2025-01-10T00:00:00Z" },
  { accountNumber: "36060000001", name: "Skatt", type: "Tax", balance: "250.00",
    balanceUpdatedAt: "2025-01-12T08:00:00Z", matchingTransactionsAt: "2025-01-12T08:00:00Z", completeTransactionsAt: "2025-01-12T08:00:00Z" },
] };
const transaction = (id: string, bookingDate: string, debtor: string | null, creditor: string | null, more: object = {}) => ({
  id, eventId: `event-${id}`, description: `Betaling ${id}`, bookingDate,
  transactionAmount: { amount: "199.00", currency: "NOK" }, currencyAmount: { amount: "199.00", currency: "NOK" },
  debtor: debtor === null ? {} : { name: `Fra ${debtor}`, accountNumber: debtor },
  creditor: creditor === null ? {} : { name: `Til ${creditor}`, accountNumber: creditor },
  attachments: [], complete: false, ...more,
});
const advertising = {
  accountName: "Reklamekostnad", accountNumber: 7320, isIncoming: false, requiresAttachment: true, requiresParticipants: false,
  requiresPurpose: false, requiresReview: false, title: "Annonsering (Markedsføring)", vatCode: 1, vatRate: 25, vatTitle: "Inngående mva, høy sats",
};
const category = { id: "Ue2QvIr9cu0xUyiKrO5Hhv", eTag: "XhhimrTyxEmgdYDSTg5vJ58rqSQSn-ANli012oLlNPE" };
const booked = [
  transaction("a", "2025-01-02", "36060000000", "15030000000", { purpose: "Annonse i avisa", complete: true, ledgerCategory: category }),
  transaction("b", "2025-01-05", "15030000000", "36060000000"),
  // One move between the company's accounts, as each of them has it.
  transaction("c", "2025-01-03", "36060000000", "36060000001", { creditorEventId: "event-d" }),
  transaction("d", "2025-01-03", "36060000000", "36060000001", { creditorEventId: "event-d" }),
  // A card purchase that names no account, with the merchant Folio knows it by.
  transaction("e", "2025-01-04", null, null, {
    ledgerCategory: category,
    cardAuthorization: {
      cardId: "8f1fc8d3-7900-4c05-8d67-f513ef760111", merchantId: "285f4fe1-00aa-40cf-8d22-d7b024473bbb", merchantName: "KAFFEBRENNERIET",
      mcc: 5542, terminalId: "14655964", physicalTerminal: true, currencyAmount: { amount: "199.00", currency: "NOK" },
    },
  }),
];
const provider = (transactions: object[]) => ({ url }: { url: URL }) =>
  url.pathname === "/v2/accounts" ? accounts
    : url.pathname.startsWith("/v2/categories/") ? (url.pathname.endsWith(category.id) ? advertising : { status: 404, body: {} })
    : { transactions: { booked: transactions }, includes: { merchants: [{ id: "285f4fe1-00aa-40cf-8d22-d7b024473bbb", name: "Kaffebrenneriet Torshov" }] } };

test("transactions are asked for between the days the filters leave, and say which way the money went", async () => {
  const listed = await run("folio", {
    operation: "rows.list", view: "transactions", parameters: {}, next: null,
    where: [{ key: "date", test: "greater", value: "2024-12-31" }, { key: "date", test: "greater", value: "2025-01-31", not: true }],
  }, environment, provider(booked));
  expect(listed.asked.map(({ url }) => url.pathname + url.search)).toEqual([
    "/v2/accounts", "/v2/transactions?startDate=2025-01-01&endDate=2025-01-31&includeMerchants=true", `/v2/categories/${category.id}`,
  ]);
  expect(listed.asked.every(({ headers }) => headers.get("authorization") === "Bearer private-test-key")).toBe(true);
  expect(listed.result.rows.map(({ id, values }: any) => [id, values.direction, values.account, values.counterparty])).toEqual([
    ["b", "In", "Drift", "Fra 15030000000"],
    ["e", "Out", null, "Kaffebrenneriet Torshov"],
    ["c", "Transfer", "Drift", "Skatt"],
    ["d", "Transfer", "Skatt", "Drift"],
    ["a", "Out", "Drift", "Til 15030000000"],
  ]);
  expect(listed.result.rows[4]).toEqual({ id: "a", title: "Betaling a", link: null, values: {
    date: "2025-01-02", amount: 199, direction: "Out", counterparty: "Til 15030000000", category: "Annonsering (Markedsføring)",
    ledger: "7320 Reklamekostnad", account: "Drift", purpose: "Annonse i avisa", documented: true,
  } });
  expect(listed.result.total).toBe(5);

  // The days a parameter names, which a filter narrows and never widens.
  const out = await run("folio", {
    operation: "rows.list", view: "transactions", parameters: { direction: "out", account: "drift", since: "2025-01-01", until: "2025-01-31" }, next: null,
    where: [{ key: "date", test: "at_least", value: "2024-06-01" }, { key: "date", test: "less", value: "2025-01-16" }],
  }, environment, provider(booked));
  expect(out.asked.map(({ url }) => url.pathname + url.search)[1]).toBe("/v2/accounts/36060000000/transactions?startDate=2025-01-01&endDate=2025-01-15");
  expect(out.result.rows.map((row: any) => row.id)).toEqual(["e", "a"]);
  const missing = await run("folio", { operation: "rows.list", view: "transactions", parameters: { account: "Ferie" }, next: null },
    environment, provider(booked));
  expect(missing.result).toEqual({ operation: "error", code: "not_found" });
  expect(missing.asked.length).toBe(1);
});

test("a period of more than a page carries on after the last row it gave", async () => {
  const many = Array.from({ length: 1001 }, (_, at) =>
    transaction(String(at).padStart(4, "0"), at < 600 ? "2025-01-02" : "2025-01-01", "36060000000", "15030000000"));
  const first = await run("folio", { operation: "rows.list", view: "transactions", parameters: {}, next: null }, environment, provider(many));
  expect(first.result.rows.length).toBe(1000);
  expect(first.result.next).toBe("2025-01-01 0999");
  // A transaction booked since, which is before the page asked for and so not in it.
  const since = [...many, transaction("new", "2025-01-03", "36060000000", "15030000000")];
  const second = await run("folio", { operation: "rows.list", view: "transactions", parameters: {}, next: first.result.next }, environment, provider(since));
  expect(second.result.rows.map((row: any) => row.id)).toEqual(["1000"]);
  expect(second.result.next).toBeNull();
});

test("accounts carry their balance as a number and their moments as Ryra reads them", async () => {
  const listed = await run("folio", { operation: "rows.list", view: "accounts", parameters: {}, next: null }, environment, provider([]));
  expect(listed.result.rows[0]).toEqual({ id: "36060000000", title: "Drift", link: null, values: {
    number: "36060000000", type: "Operational", balance: 1000.5, changed: "2025-01-13T13:37:00Z", documented: "2025-01-10T00:00:00Z",
  } });
});
