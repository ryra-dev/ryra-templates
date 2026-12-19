import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const project = (ref: string, name: string) => ({
  id: ref, ref, organization_id: "tsrqponmlkjihgfedcba", organization_slug: "tsrqponmlkjihgfedcba", name,
  region: "eu-central-1", created_at: "2026-03-01T10:00:00.000Z", status: "ACTIVE_HEALTHY",
  database: { host: `db.${ref}.supabase.co`, version: "17.4.1.054", postgres_engine: "17", release_channel: "ga" },
});

test("projects are read with the access token and found by words in their name", async () => {
  const listed = await run("supabase", {
    operation: "rows.list", view: "projects", parameters: {}, words: "shop", next: null,
  }, { SUPABASE_ACCESS_TOKEN: "sbp_private-test-token" }, () => [project("abcdefghijklmnopqrst", "Shop"), project("zyxwvutsrqponmlkjihg", "Blog")]);
  expect(listed.asked[0]?.url.href).toBe("https://api.supabase.com/v1/projects");
  expect(listed.asked[0]?.headers.get("authorization")).toBe("Bearer sbp_private-test-token");
  expect(listed.result.rows).toEqual([{
    id: "abcdefghijklmnopqrst", title: "Shop", link: "https://supabase.com/dashboard/project/abcdefghijklmnopqrst",
    values: { status: "active healthy", organization: "tsrqponmlkjihgfedcba", region: "eu-central-1", postgres: "17.4.1.054", created: "2026-03-01T10:00:00.000Z" },
  }]);
});

// V1ProfileResponse of https://api.supabase.com/api/v1-json, every field of it.
test("a token is told by whose it is", async () => {
  const told = await run("supabase", { operation: "rows.list", view: "account", parameters: {}, next: null },
    { SUPABASE_ACCESS_TOKEN: "sbp_private-test-token" },
    () => ({ gotrue_id: "8ab8ca85-6e2a-4bd2-b7a1-1c2a2d3e4f5a", primary_email: "ada@example.com", username: "ada" }));
  expect(told.asked.map((one) => one.url.href)).toEqual(["https://api.supabase.com/v1/profile"]);
  expect(told.result.rows).toEqual([{ id: "8ab8ca85-6e2a-4bd2-b7a1-1c2a2d3e4f5a", title: "Account ada@example.com", link: null, values: {} }]);
});
