import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const order = {
  id: "gid://shopify/Order/148977776", name: "#1001", createdAt: "2026-11-02T10:15:00Z",
  displayFinancialStatus: "PARTIALLY_REFUNDED", displayFulfillmentStatus: "UNFULFILLED",
  currentTotalPriceSet: { shopMoney: { amount: "11.94", currencyCode: "EUR" } },
  customer: { displayName: "Ada Lovelace" },
};

test("orders are asked of the GraphQL Admin API with a token the app's credentials are exchanged for", async () => {
  const listed = await run("shopify", {
    operation: "rows.list", view: "orders", parameters: {},
    where: [{ key: "financial", test: "is", value: "paid", not: true }], words: "ada", next: null,
  }, {
    SHOPIFY_STORE_DOMAIN: "acme-store.myshopify.com", SHOPIFY_CLIENT_ID: "private-client-id", SHOPIFY_CLIENT_SECRET: "private-client-secret",
  }, ({ url }) => url.pathname === "/admin/oauth/access_token"
    ? { access_token: "private-access-token", scope: "read_orders", expires_in: 86399 }
    : { data: { orders: { nodes: [order], pageInfo: { hasNextPage: true, endCursor: "eyJsYXN0X2lkIjoxNDg5Nzc3NzZ9" } } } });
  const [exchange, asked] = listed.asked;
  expect(exchange?.url.href).toBe("https://acme-store.myshopify.com/admin/oauth/access_token");
  expect(exchange?.body).toBe("grant_type=client_credentials&client_id=private-client-id&client_secret=private-client-secret");
  expect(asked?.url.href).toBe("https://acme-store.myshopify.com/admin/api/2026-10/graphql.json");
  expect(asked?.headers.get("x-shopify-access-token")).toBe("private-access-token");
  expect((asked?.body as { variables: object }).variables).toEqual({ first: 100, after: null, query: '-financial_status:"paid" ada' });
  expect(listed.result.rows[0]).toEqual({
    id: order.id, title: "#1001", link: "https://admin.shopify.com/store/acme-store/orders/148977776",
    values: { customer: "Ada Lovelace", total: 11.94, financial: "partially refunded", fulfilment: "unfulfilled", created: "2026-11-02T10:15:00Z" },
  });
  expect(listed.result.next).toBe("eyJsYXN0X2lkIjoxNDg5Nzc3NzZ9");
});
