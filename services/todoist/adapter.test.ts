import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const project = {
  id: "6XGgm6PHrGgMpCFX", can_assign_tasks: true, can_comment: true, child_order: 1, order_key: "a0",
  is_collapsed: false, color: "charcoal", icon: "lightbulb", creator_uid: "1234567", created_at: "2025-01-15T10:30:00Z",
  is_archived: false, is_deleted: false, is_favorite: false, is_frozen: false, name: "Launch", is_shared: false,
  updated_at: "2025-01-16T10:30:00Z", view_style: "board", default_order: 1, default_order_key: "a1V",
  description: "Tasks for the launch plan", public_key: "550e8400-e29b-41d4-a716-446655440000", access: null,
  role: "READ_WRITE", parent_id: null, inbox_project: false,
};
const section = {
  id: "6fFPHV272WWh3gpW", user_id: "1234567", project_id: "6XGgm6PHrGgMpCFX", added_at: "2025-01-15T10:30:00Z",
  updated_at: "2025-01-16T10:30:00Z", archived_at: null, name: "Groceries", description: null, section_order: 1,
  order_key: "a1V", is_collapsed: false, is_archived: false, is_deleted: false,
};
const task = {
  user_id: "1234567", id: "6XGgmFVcrG5RRjVr", project_id: "6XGgm6PHrGgMpCFX", section_id: "6fFPHV272WWh3gpW",
  parent_id: null, added_by_uid: "1234567", assigned_by_uid: null, responsible_uid: null, labels: ["errand"],
  deadline: null, duration: null, is_collapsed: false, checked: false, is_deleted: false,
  added_at: "2025-01-15T10:30:00Z", completed_at: null, completed_by_uid: null, updated_at: "2025-01-17T10:30:00Z",
  due: { date: "2025-02-12", is_recurring: false, lang: "en", string: "tomorrow" }, priority: 4, child_order: 1,
  order_key: "a1V", content: "Buy milk", description: "", note_count: 0, day_order: 1, completed_count: 0,
  postponed_count: 0,
};
const elsewhere = { ...task, id: "6XGgmFVcrG5RRjVs", project_id: "6Jf8VQXxpwv56VQ7", section_id: null };
const page = (results: unknown[]) => ({ results, next_cursor: null });

const provider = ({ url }: { url: URL }) =>
  url.pathname === "/api/v1/projects" ? page([project])
    : url.pathname === "/api/v1/sections" ? page([section])
    : url.pathname === "/api/v1/tasks" && url.searchParams.size === 0 ? task
    : page([task, elsewhere]);

test("a project's tasks are found through the filter language, and a new one lands in a section", async () => {
  const environment = { TODOIST_API_TOKEN: "private-test-token" };
  const listed = await run("todoist", {
    operation: "rows.list", view: "tasks", parameters: { project: "launch", filter: "today | overdue" },
    where: [{ key: "priority", test: "is", value: "p4", not: true }], words: "milk & (eggs)", next: null,
  }, environment, provider);
  const filtered = listed.asked.find((one) => one.url.pathname === "/api/v1/tasks/filter");
  expect(filtered?.url.searchParams.get("query")).toBe("(today | overdue) & !p4 & search: milk eggs");
  expect(filtered?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.columns[1].kind).toEqual({ choice: ["Groceries"] });
  expect(listed.result.rows).toHaveLength(1);
  expect(listed.result.rows[0].values).toMatchObject({
    project: "Launch", section: "Groceries", priority: "p1", labels: ["errand"], due: "2025-02-12",
  });

  const added = await run("todoist", {
    operation: "rows.add", view: "tasks", parameters: { project: "Launch" },
    title: "Buy milk", values: { labels: ["errand"], priority: "p1", due: "2025-02-12", section: "Groceries" },
  }, environment, provider);
  expect(added.asked.at(-1)?.body).toEqual({
    content: "Buy milk", labels: ["errand"], project_id: "6XGgm6PHrGgMpCFX", section_id: "6fFPHV272WWh3gpW",
    priority: 4, due_date: "2025-02-12",
  });
  expect(added.result.row.values).toMatchObject({ section: "Groceries", priority: "p1" });

  const removed = await run("todoist", {
    operation: "rows.remove", view: "tasks", parameters: { project: "Launch" }, id: task.id,
  }, environment, () => new Response(null, { status: 204 }));
  expect(removed.asked[0]?.method).toBe("DELETE");
  expect(removed.asked[0]?.url.pathname).toBe(`/api/v1/tasks/${task.id}`);
  expect(removed.result).toEqual({ operation: "rows.remove" });

  const changed = await run("todoist", {
    operation: "rows.change", view: "tasks", parameters: { project: "Launch" }, id: elsewhere.id, key: "section", value: "Groceries",
  }, environment, (asked) => asked.url.pathname.endsWith("/move") ? { ...task, id: elsewhere.id } : provider(asked));
  expect(changed.asked.at(-1)?.method).toBe("POST");
  expect(changed.asked.at(-1)?.url.pathname).toBe(`/api/v1/tasks/${elsewhere.id}/move`);
  expect(changed.asked.at(-1)?.body).toEqual({ section_id: section.id });
  expect(changed.result.row.values.section).toBe("Groceries");
  const refused = await run("todoist", {
    operation: "rows.change", view: "tasks", parameters: { project: "Launch" }, id: task.id, key: "priority", value: "p2",
  }, environment, provider);
  expect(refused.asked).toEqual([]);
  expect(refused.result).toEqual({ operation: "error", code: "invalid_request" });
});
