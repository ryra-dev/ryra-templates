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
