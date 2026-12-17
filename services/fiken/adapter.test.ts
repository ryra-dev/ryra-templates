import { expect, test } from "bun:test";
import { run, type Asked } from "../../adapters/test/run.ts";

// Shaped from Fiken's published description, https://api.fiken.no/api/v2/docs/swagger.yaml:
// money in hundredths, lists a hundred to a page counted in a header, the oldest first.
const environment = { FIKEN_ACCESS_TOKEN: "private-test-token" };
const company = { name: "Swagger test company", slug: "swagger-test-company", organizationNumber: "123456789", hasApiAccess: true };
const invoice = (invoiceId: number, more: object = {}) => ({
  invoiceId, invoiceNumber: invoiceId + 10000, kid: "5855454756", issueDate: "2025-01-02", dueDate: "2025-01-16",
  net: 25000, vat: 5000, gross: 30000, netInNok: 25000, vatInNok: 5000, grossInNok: 30000, currency: "NOK", lines: [],
  customer: { contactId: 2747365, name: "Fiken AS" },
  sale: { saleId: 2888156, settled: false, outstandingBalance: 14500 }, ...more,
});
const counted = (body: unknown, pages: number) => Response.json(body, { headers: { "Fiken-Api-Page-Count": String(pages) } });
const paths = (asked: Asked[]) => asked.map(({ url }) => url.pathname.replace("/api/v2/", "") + url.search);

test("unpaid invoices of the only company are asked for as Fiken narrows them, in kroner", async () => {
  const listed = await run("fiken", {
    operation: "rows.list", view: "invoices", parameters: {}, next: null,
    where: [{ key: "paid", test: "is", value: "true", not: true }, { key: "due", test: "at_least", value: "2025-02-01", not: true }],
  }, environment, ({ url }) => url.pathname.endsWith("/companies") ? counted([company], 1) : counted([
    invoice(1),
    // In euros, with what it comes to in kroner beside it.
    invoice(2, { currency: "EUR", net: 2000, gross: 2500, netInNok: 23400, grossInNok: 29250 }),
    invoice(3, { sale: { saleId: 3, settled: false, outstandingBalance: 0, deleted: true } }),
  ], 1));
  expect(paths(listed.asked)).toEqual([
    "companies?page=0&pageSize=100",
    "companies/swagger-test-company/invoices?settled=false&dueDateLt=2025-02-01&page=0&pageSize=100",
  ]);
  expect(listed.asked[1]?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.asked[1]?.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  expect(listed.result.rows).toEqual([
    { id: "2", title: "Invoice 10002", link: null, values: {
      number: 10002, customer: "Fiken AS", issued: "2025-01-02", due: "2025-01-16", amount: 292.5, net: 234, outstanding: 145, paid: false,
    } },
    { id: "1", title: "Invoice 10001", link: null, values: {
      number: 10001, customer: "Fiken AS", issued: "2025-01-02", due: "2025-01-16", amount: 300, net: 250, outstanding: 145, paid: false,
    } },
  ]);
  expect(listed.result.next).toBeNull();
});

test("a long list is read from its last page back, ten of Fiken's pages at a time", async () => {
  const provider = ({ url }: Asked) => url.pathname.endsWith("/companies") ? counted([company], 1)
    : counted([invoice(Number(url.searchParams.get("page")) * 2), invoice(Number(url.searchParams.get("page")) * 2 + 1)], 12);
  const pages = (asked: Asked[]) => asked.slice(1).map(({ url }) => Number(url.searchParams.get("page")));
  const first = await run("fiken", { operation: "rows.list", view: "invoices", parameters: {}, next: null }, environment, provider);
  expect(pages(first.asked)).toEqual([0, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  expect(first.result.rows.slice(0, 3).map((row: any) => row.id)).toEqual(["23", "22", "21"]);
  expect(first.result.next).toBe("1");
  const rest = await run("fiken", { operation: "rows.list", view: "invoices", parameters: {}, next: "1" }, environment, provider);
  expect(pages(rest.asked)).toEqual([1, 0]);
  expect(rest.result.rows.map((row: any) => row.id)).toEqual(["3", "2", "1", "0"]);
  expect(rest.result.next).toBeNull();
});

test("a sign-in that reaches several companies has to say which, and a purchase names its accounts", async () => {
  const two = [company, { name: "Ravn Holding AS", slug: "ravn-holding-as", organizationNumber: "999888777" }];
  const purchase = {
    purchaseId: 2888156, transactionId: 3458156, identifier: "F-77", date: "2025-02-01", dueDate: "2025-02-15", kind: "supplier",
    paid: false, currency: "NOK", supplier: { contactId: 1, name: "Byggmakker" },
    lines: [{ description: "Skruer", netPrice: 8000, vat: 2000, vatType: "HIGH", account: "6540" }, { description: "Frakt", netPrice: 1000, vatType: "NONE", account: "6100" }],
  };
  const provider = ({ url }: Asked) => url.pathname.endsWith("/companies") ? counted(two, 1)
    : url.pathname.endsWith("/accounts") ? counted([{ code: "6540", name: "Inventar" }], 1)
    : counted([purchase, { ...purchase, purchaseId: 7, deleted: true }], 1);
  const unnamed = await run("fiken", { operation: "rows.list", view: "purchases", parameters: {}, next: null }, environment, provider);
  expect(unnamed.result).toEqual({ operation: "error", code: "invalid_request" });
  const named = await run("fiken", {
    operation: "rows.list", view: "purchases", parameters: { company: "999 888 777" }, next: null,
    where: [{ key: "date", test: "greater", value: "2024-12-31" }],
  }, environment, provider);
  expect(paths(named.asked).slice(1)).toEqual([
    "companies/ravn-holding-as/purchases?dateGt=2024-12-31&page=0&pageSize=100",
    "companies/ravn-holding-as/accounts?range=6540%2C6100&page=0&pageSize=100",
  ]);
  expect(named.result.rows).toEqual([{ id: "2888156", title: "Skruer", link: null, values: {
    supplier: "Byggmakker", date: "2025-02-01", due: "2025-02-15", amount: 110, net: 90, account: "6540 Inventar, 6100", paid: false,
  } }]);
});

test("the ledger's accounts come with their balance on the day asked for", async () => {
  const listed = await run("fiken", { operation: "rows.list", view: "accounts", parameters: { date: "2025-12-31" }, next: null }, environment,
    ({ url }) => url.pathname.endsWith("/companies") ? counted([company], 1) : counted([{ code: "1500:10029", name: "John Lewis", balance: 15200 }], 1));
  expect(paths(listed.asked)[1]).toBe("companies/swagger-test-company/accountBalances?date=2025-12-31&page=0&pageSize=100");
  expect(listed.result.rows).toEqual([{ id: "1500:10029", title: "John Lewis", link: null, values: { code: "1500:10029", balance: 152 } }]);
});
