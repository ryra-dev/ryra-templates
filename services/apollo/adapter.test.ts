import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const stages = {
  contact_stages: [
    { id: "6095a710bd01d100a506d4af", team_id: "6095a710bd01d100a506d4ac", display_name: "Approaching", name: "Approaching", display_order: 1, ignore_trigger_override: null, category: "in_progress", is_meeting_set: null },
    { id: "6095a710bd01d100a506d4ae", team_id: "6095a710bd01d100a506d4ac", display_name: "New", name: "New", display_order: 0, ignore_trigger_override: null, category: "in_progress", is_meeting_set: null },
  ],
};
const contact = {
  id: "66e3726977d36c03f2c30afc", first_name: "Walt", last_name: "Whitman", name: "Walt Whitman",
  linkedin_url: null, title: "Associate Writer", contact_stage_id: "6095a710bd01d100a506d4ae",
  organization_name: "Apollo.io", email: "wwhitman@apollo.io", last_activity_date: null,
  created_at: "2024-09-12T22:59:53.423Z", updated_at: "2024-09-12T23:00:41.194Z", label_ids: [], phone_numbers: [],
};

test("contacts are searched by the stage's id and words, and the stages are the board's columns", async () => {
  const listed = await run("apollo", {
    operation: "rows.list", view: "contacts", parameters: {},
    where: [{ key: "stage", test: "is", value: "New", not: false }], words: "writer", next: null,
  }, { APOLLO_API_KEY: "private-test-key" }, ({ url }) => url.pathname === "/api/v1/contact_stages"
    ? stages
    : { contacts: [contact], pagination: { page: 1, per_page: 100, total_entries: 178, total_pages: 2 } });
  const searched = listed.asked.find(({ url }) => url.pathname === "/api/v1/contacts/search");
  expect(searched?.method).toBe("POST");
  expect(searched?.headers.get("x-api-key")).toBe("private-test-key");
  expect(searched?.body).toEqual({
    q_keywords: "writer", contact_stage_ids: ["6095a710bd01d100a506d4ae"],
    sort_by_field: "contact_updated_at", sort_ascending: false, per_page: 100, page: 1,
  });
  expect(listed.result.columns[0].kind).toEqual({ choice: ["New", "Approaching"] });
  expect(listed.result.rows[0].values).toMatchObject({ stage: "New", company: "Apollo.io", job: "Associate Writer" });
  expect(listed.result.next).toBe("2");
  expect(listed.result.total).toBe(178);
});
