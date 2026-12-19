import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

// The account's ID is typed beside the token and is no secret: a row is known by it.
const environment = { CLOUDFLARE_ACCOUNT_ID: "023e105f4ecef8ad9ca31a8372d0c353", CLOUDFLARE_API_TOKEN: "private-test-token" };

// Account Details of https://github.com/cloudflare/api-schemas, with its example values.
test("an account is told by the name Cloudflare gives it", async () => {
  const told = await run("cloudflare", { operation: "rows.list", view: "account", parameters: {}, next: null }, environment,
    () => ({ success: true, errors: [], messages: [], result: { id: "023e105f4ecef8ad9ca31a8372d0c353", name: "Demo Account", type: "standard" } }),
    ["CLOUDFLARE_ACCOUNT_ID"], ["rows"]);
  expect(told.asked.map((one) => one.url.href)).toEqual(["https://api.cloudflare.com/client/v4/accounts/023e105f4ecef8ad9ca31a8372d0c353"]);
  expect(told.asked[0]?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(told.result.rows).toEqual([{ id: "023e105f4ecef8ad9ca31a8372d0c353", title: "Account Demo Account", link: null, values: {} }]);
});
