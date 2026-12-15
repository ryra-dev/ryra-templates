import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const user = { object: "user", id: "6f9c1a52-31b6-4a8e-9b0f-2d1e4c7a8b90" };
const text = (plain_text: string) => ({
  type: "text", text: { content: plain_text, link: null }, plain_text, href: null,
  annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" },
});
const source = {
  object: "data_source", id: "248104cd-477e-80af-bc30-000bd28de8f9", title: [text("Tasks")], description: [],
  parent: { type: "database_id", database_id: "248104cd-477e-80fd-b757-e945d38000bd" },
  database_parent: { type: "workspace", workspace: true }, is_inline: false, database_type: null, in_trash: false,
  created_time: "2026-01-02T03:04:00.000Z", last_edited_time: "2026-01-03T03:04:00.000Z",
  created_by: user, last_edited_by: user, icon: null, cover: null,
  url: "https://www.notion.so/248104cd477e80fdb757e945d38000bd", public_url: null,
  properties: {
    Name: { id: "title", name: "Name", description: null, type: "title", title: {} },
    Status: {
      id: "Bx%3D", name: "Status", description: null, type: "status",
      status: {
        default_option: "Not started",
        options: [
          { id: "done", name: "Done", color: "green", description: null },
          { id: "todo", name: "Not started", color: "default", description: null },
          { id: "doing", name: "In progress", color: "blue", description: null },
        ],
        groups: [
          { id: "g1", name: "To-do", color: "gray", option_ids: ["todo"] },
          { id: "g2", name: "In progress", color: "blue", option_ids: ["doing"] },
          { id: "g3", name: "Complete", color: "green", option_ids: ["done"] },
        ],
      },
    },
    "Due date": { id: "d%3Ay", name: "Due date", description: null, type: "date", date: {} },
    Tags: { id: "t%3Ag", name: "Tags", description: null, type: "multi_select", multi_select: { options: [] } },
    Related: { id: "r%3Al", name: "Related", description: null, type: "relation", relation: {} },
  },
};
const page = {
  object: "page", id: "59833787-2cf9-4fdf-8782-e53db20768a5",
  created_time: "2026-01-02T03:04:00.000Z", last_edited_time: "2026-01-04T03:04:00.000Z",
  in_trash: false, is_archived: false, is_locked: false,
  url: "https://www.notion.so/Write-the-report-598337872cf94fdf8782e53db20768a5", public_url: null,
  parent: { type: "data_source_id", data_source_id: source.id, database_id: "248104cd-477e-80fd-b757-e945d38000bd" },
  icon: null, cover: null, created_by: user, last_edited_by: user,
  properties: {
    Name: { id: "title", type: "title", title: [text("Write the report")] },
    Status: { id: "Bx%3D", type: "status", status: { id: "doing", name: "In progress", color: "blue" } },
    "Due date": { id: "d%3Ay", type: "date", date: { start: "2026-02-01", end: null, time_zone: null } },
    Tags: { id: "t%3Ag", type: "multi_select", multi_select: [{ id: "a", name: "writing", color: "red" }] },
    Related: { id: "r%3Al", type: "relation", relation: [], has_more: false },
  },
};
const listed = (results: object[]) => ({
  object: "list", type: "page_or_data_source", page_or_data_source: {}, results, next_cursor: null, has_more: false,
});

test("a database named in a view lists its pages with its own columns, and takes a page on its board", async () => {
  const environment = { NOTION_API_TOKEN: "private-test-token" };
  const provider = ({ url }: { url: URL }) =>
    url.pathname === "/v1/search" ? listed([source])
      : url.pathname.endsWith("/query") ? listed([page])
        : page;
  const shown = await run("notion", {
    operation: "rows.list", view: "pages", parameters: { database: "Tasks" }, words: "report", next: null,
  }, environment, provider);
  expect(shown.asked[0]?.body).toMatchObject({ query: "Tasks", filter: { property: "object", value: "data_source" } });
  const query = shown.asked[1];
  expect(query?.url.pathname).toBe(`/v1/data_sources/${source.id}/query`);
  expect(query?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(query?.headers.get("notion-version")).toBe("2026-03-11");
  expect(query?.body).toMatchObject({ filter: { and: [{ property: "title", title: { contains: "report" } }] } });
  expect(shown.result.columns.map((column: { key: string }) => column.key)).toEqual(["status", "due_date", "tags", "edited"]);
  expect(shown.result.columns[0].kind).toEqual({ choice: ["Not started", "In progress", "Done"] });
  expect(shown.result.rows[0]).toMatchObject({
    title: "Write the report",
    values: { status: "In progress", due_date: "2026-02-01", tags: ["writing"] },
  });

  const added = await run("notion", {
    operation: "rows.add", view: "pages", parameters: { database: source.id },
    title: "Write the report", values: { status: "In progress" },
  }, environment, ({ url }) => url.pathname === "/v1/pages" ? page : source);
  expect(added.asked[1]?.body).toEqual({
    parent: { type: "data_source_id", data_source_id: source.id },
    properties: { title: { title: [{ text: { content: "Write the report" } }] }, "Bx%3D": { status: { name: "In progress" } } },
  });
  expect(added.result.row.id).toBe(page.id);

  const removed = await run("notion", {
    operation: "rows.remove", view: "pages", parameters: { database: source.id }, id: page.id,
  }, environment, () => ({ ...page, in_trash: true }));
  expect(removed.asked[0]?.method).toBe("PATCH");
  expect(removed.asked[0]?.url.pathname).toBe(`/v1/pages/${page.id}`);
  expect(removed.asked[0]?.body).toEqual({ in_trash: true });
  expect(removed.result).toEqual({ operation: "rows.remove" });

  const done = { ...page, properties: { ...page.properties, Status: { id: "Bx%3D", type: "status", status: { id: "done", name: "Done", color: "green" } } } };
  const changed = await run("notion", {
    operation: "rows.change", view: "pages", parameters: { database: source.id }, id: page.id, key: "status", value: "Done",
  }, environment, ({ method }) => method === "PATCH" ? done : source);
  expect(changed.asked[1]?.method).toBe("PATCH");
  expect(changed.asked[1]?.url.pathname).toBe(`/v1/pages/${page.id}`);
  expect(changed.asked[1]?.body).toEqual({ properties: { "Bx%3D": { status: { name: "Done" } } } });
  expect(changed.result.row.values.status).toBe("Done");
  const refused = await run("notion", {
    operation: "rows.change", view: "pages", parameters: { database: source.id }, id: page.id, key: "tags", value: ["a"],
  }, environment, () => source);
  expect(refused.asked).toEqual([]);
  expect(refused.result).toEqual({ operation: "error", code: "invalid_request" });
});
