import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const key = { DOMENESHOP_API_TOKEN: "private-test-token", DOMENESHOP_API_SECRET: "private-test-secret" };

test("domains are read with the token and secret as Basic authentication", async () => {
  // Domain of https://api.domeneshop.no/docs
  const listed = await run("domeneshop", { operation: "rows.list", view: "domains", parameters: {}, words: "shop", next: null }, key, () => [
    {
      id: 1, domain: "example-shop.no", expiry_date: "2027-03-01", registered_date: "2019-03-01", renew: true, registrant: "Example AS",
      status: "active", nameservers: ["ns1.hyp.net", "ns2.hyp.net"], services: { registrar: true, dns: true, email: false, webhotel: "none" },
    },
    { id: 2, domain: "example.com", status: "active" },
  ]);
  expect(listed.asked[0]?.url.href).toBe("https://api.domeneshop.no/v0/domains");
  expect(listed.asked[0]?.headers.get("authorization")).toBe(`Basic ${Buffer.from("private-test-token:private-test-secret").toString("base64")}`);
  expect(listed.result.rows).toEqual([{
    id: "1", title: "example-shop.no", link: null,
    values: { status: "active", expires: "2027-03-01", renews: "yes", registered: "2019-03-01", nameservers: ["ns1.hyp.net", "ns2.hyp.net"] },
  }]);
});

test("a token Domeneshop does not know is unauthorized", async () => {
  const refused = await run("domeneshop", { operation: "rows.list", view: "domains", parameters: {}, next: null }, key,
    () => ({ status: 401, body: { code: "unauthorized" } }));
  expect(refused.result).toEqual({ operation: "error", code: "unauthorized" });
});
