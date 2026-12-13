import { AdapterError, credential, serve, z, type Column, type Condition, type Row } from "../../adapters/src/index.ts";
import { bytes, send } from "../../adapters/src/http.ts";

// The GraphQL Admin API, which Shopify asks new work to use, at a stable version.
const VERSION = "2026-10";
const PAGE = 100;

const Financial = z.enum(["PENDING", "AUTHORIZED", "PARTIALLY_PAID", "PAID", "PARTIALLY_REFUNDED", "REFUNDED", "VOIDED", "EXPIRED"]);
// From waiting to done, as a board shows them.
const Fulfilment = z.enum([
  "UNFULFILLED", "SCHEDULED", "ON_HOLD", "PENDING_FULFILLMENT", "OPEN", "IN_PROGRESS", "PARTIALLY_FULFILLED",
  "FULFILLED", "REQUEST_DECLINED", "RESTOCKED", "FULFILLMENT_NOT_REQUIRED",
]);
const ProductStatus = z.enum(["ACTIVE", "DRAFT", "UNLISTED", "ARCHIVED"]);
const said = (value: string) => value.toLowerCase().replaceAll("_", " ");

const Page = z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() });
const Order = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: z.string(),
  displayFinancialStatus: Financial.nullable(),
  displayFulfillmentStatus: Fulfilment,
  currentTotalPriceSet: z.object({ shopMoney: z.object({ amount: z.string() }) }),
  customer: z.object({ displayName: z.string() }).nullable(),
});
const Product = z.object({
  id: z.string(),
  title: z.string(),
  status: ProductStatus,
  vendor: z.string(),
  productType: z.string(),
  totalInventory: z.number().int(),
  updatedAt: z.string(),
});
// A query Shopify refuses or throttles still answers 200, with the reason under `errors`.
const answer = <T extends z.ZodType>(data: T) => z.object({
  data: data.nullable().optional(),
  errors: z.array(z.object({ extensions: z.object({ code: z.string() }).optional() })).optional(),
});
const Orders = z.object({ orders: z.object({ nodes: z.array(Order), pageInfo: Page }) });
const Products = z.object({ products: z.object({ nodes: z.array(Product), pageInfo: Page }) });

const orderColumns: Column[] = [
  { key: "customer", label: "Customer", kind: "text" },
  { key: "total", label: "Total", kind: "number" },
  { key: "financial", label: "Payment", kind: { choice: Financial.options.map(said) } },
  { key: "fulfilment", label: "Fulfilment", kind: { choice: Fulfilment.options.map(said) } },
  { key: "created", label: "Created", kind: "date" },
];
const productColumns: Column[] = [
  { key: "status", label: "Status", kind: { choice: ProductStatus.options.map(said) } },
  { key: "vendor", label: "Vendor", kind: "text" },
  { key: "type", label: "Type", kind: "text" },
  { key: "inventory", label: "Inventory", kind: "number" },
  { key: "updated", label: "Updated", kind: "date" },
];

const ORDERS = `query Orders($first: Int!, $after: String, $query: String) {
  orders(first: $first, after: $after, query: $query, sortKey: CREATED_AT, reverse: true) {
    nodes {
      id name createdAt displayFinancialStatus displayFulfillmentStatus
      currentTotalPriceSet { shopMoney { amount } }
      customer { displayName }
    }
    pageInfo { hasNextPage endCursor }
  }
}`;
const PRODUCTS = `query Products($first: Int!, $after: String, $query: String) {
  products(first: $first, after: $after, query: $query, sortKey: UPDATED_AT, reverse: true) {
    nodes { id title status vendor productType totalInventory updatedAt }
    pageInfo { hasNextPage endCursor }
  }
}`;

function shop(): string {
  const domain = credential("SHOPIFY_STORE_DOMAIN");
  if (!/^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$/.test(domain)) throw new AdapterError("unauthorized");
  return domain;
}

// An app made in the Dev Dashboard has a client ID and secret, which Shopify exchanges for an
// access token good for a day, so each run asks for one. A form, as Shopify's token endpoint
// takes it, and never retried, as every exchange makes a token.
async function token(domain: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(new URL(`https://${domain}/admin/oauth/access_token`), {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(30000),
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: credential("SHOPIFY_CLIENT_ID"),
        client_secret: credential("SHOPIFY_CLIENT_SECRET"),
      }),
    });
  } catch { throw new AdapterError("unavailable"); }
  if (!response.ok) {
    await response.body?.cancel();
    throw new AdapterError(response.status === 400 || response.status === 401 ? "unauthorized" : response.status === 429 ? "rate_limited" : "unavailable");
  }
  const given = z.object({ access_token: z.string().min(1) }).safeParse(JSON.parse((await bytes(response, 64 * 1024)).toString("utf8")));
  if (!given.success) throw new AdapterError("invalid_response");
  return given.data.access_token;
}

async function query<T extends z.ZodType>(text: string, variables: object, data: T): Promise<z.output<T>> {
  const domain = shop();
  const access = { "X-Shopify-Access-Token": await token(domain) };
  const url = new URL(`https://${domain}/admin/api/${VERSION}/graphql.json`);
  const answered = await send(url, access, { query: text, variables }, answer(data));
  const code = answered.errors?.[0]?.extensions?.code;
  if (code === "THROTTLED") throw new AdapterError("rate_limited");
  if (code === "ACCESS_DENIED") throw new AdapterError("denied");
  if (answered.errors?.length || !answered.data) throw new AdapterError("invalid_response");
  return answered.data;
}

// Each condition as Shopify's search writes it: the value quoted, negated with a leading minus.
const searched: Record<string, { field: string; known?: readonly string[] }> = {
  financial: { field: "financial_status", known: Financial.options },
  status: { field: "status", known: ProductStatus.options },
  vendor: { field: "vendor" },
  type: { field: "product_type" },
};
function search(view: string, where: Condition[], words: string | undefined): string {
  const terms = where.map(({ key, test, value, not }) => {
    const known = searched[key];
    const allowed = view === "orders" ? key === "financial" : key !== "financial";
    if (!known || !allowed || test !== "is" || /["\\]/.test(value)) throw new AdapterError("invalid_request");
    const given = known.known ? value.toUpperCase().replaceAll(" ", "_") : value;
    if (known.known && !known.known.includes(given)) throw new AdapterError("invalid_request");
    return `${not ? "-" : ""}${known.field}:"${known.known ? given.toLowerCase() : given}"`;
  });
  return [...terms, words?.trim()].filter(Boolean).join(" ");
}

const admin = (domain: string, kind: string, id: string) =>
  `https://admin.shopify.com/store/${domain.replace(/\.myshopify\.com$/, "")}/${kind}/${id.split("/").pop()}`;

await serve({
  "rows.list": async ({ view, where, words, next }) => {
    const variables = { first: PAGE, after: next, query: search(view, where, words) || null };
    if (view === "orders") {
      const { orders } = await query(ORDERS, variables, Orders);
      const domain = shop();
      const rows = orders.nodes.map((one): Row => ({
        id: one.id,
        title: one.name,
        link: admin(domain, "orders", one.id),
        values: {
          customer: one.customer?.displayName ?? null,
          total: Number(one.currentTotalPriceSet.shopMoney.amount),
          financial: one.displayFinancialStatus === null ? null : said(one.displayFinancialStatus),
          fulfilment: said(one.displayFulfillmentStatus),
          created: one.createdAt,
        },
      }));
      return { operation: "rows.list", columns: orderColumns, rows, next: orders.pageInfo.hasNextPage ? orders.pageInfo.endCursor : null };
    }
    if (view === "products") {
      const { products } = await query(PRODUCTS, variables, Products);
      const domain = shop();
      const rows = products.nodes.map((one): Row => ({
        id: one.id,
        title: one.title,
        link: admin(domain, "products", one.id),
        values: {
          status: said(one.status),
          vendor: one.vendor || null,
          type: one.productType || null,
          inventory: one.totalInventory,
          updated: one.updatedAt,
        },
      }));
      return { operation: "rows.list", columns: productColumns, rows, next: products.pageInfo.hasNextPage ? products.pageInfo.endCursor : null };
    }
    throw new AdapterError("invalid_request");
  },
});
