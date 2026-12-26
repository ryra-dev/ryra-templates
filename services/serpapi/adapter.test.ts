import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const request = { operation: "rows.list", view: "account", parameters: {}, next: null };
const environment = { SERPAPI_API_KEY: "a key&more" };

test("an account is told by its address, and a key SerpApi does not know is refused", async () => {
  // As SerpApi's Account API page shows it, which repeats the key.
  const told = await run("serpapi", request, environment,
    () => ({ account_id: "5ac54d6adefb2f1dba1663f5", api_key: "SECRET_API_KEY", account_email: "demo@serpapi.com", plan_name: "Big Data Plan" }));
  expect(told.asked.length).toBe(1);
  expect(told.asked[0]?.url.pathname).toBe("/account.json");
  expect(told.asked[0]?.url.searchParams.get("api_key")).toBe("a key&more");
  expect(told.result.rows).toEqual([{ id: "5ac54d6adefb2f1dba1663f5", title: "Account demo@serpapi.com", link: null, values: {} }]);

  // As serpapi.com answered on 2026-12-26.
  const refused = await run("serpapi", request, environment, () => ({ status: 401, body: { error: "Invalid API key. Your API key should be here: https://serpapi.com/manage-api-key" } }));
  expect(refused.result).toEqual({ operation: "error", code: "unauthorized" });
});
