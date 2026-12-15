import { expect, test } from "bun:test";
import { run, type Asked } from "../../adapters/test/run.ts";

const issue = {
  id: "9cfb482a-81e3-4154-b5b9-2c805e70a02d", identifier: "ENG-7", title: "Crash on start",
  url: "https://linear.app/acme/issue/ENG-7/crash-on-start", priority: 1, estimate: 3, dueDate: "2026-01-09",
  createdAt: "2026-01-02T03:04:05.000Z", updatedAt: "2026-01-03T03:04:05.000Z",
  state: { name: "In Progress" }, assignee: { name: "Ada Lovelace" }, project: null,
  labels: { nodes: [{ name: "Bug" }] },
};
const team = {
  id: "72b2a2dc-6f4f-4423-9d34-24b5bd10634a",
  states: { nodes: [
    { id: "s-done", name: "Done", type: "completed", position: 0 },
    { id: "s-progress", name: "In Progress", type: "started", position: 1 },
    { id: "s-todo", name: "Todo", type: "unstarted", position: 0 },
    { id: "s-backlog", name: "Backlog", type: "backlog", position: 0 },
  ] },
};
const variables = (asked: Asked | undefined) => JSON.parse(asked?.url.searchParams.get("variables") ?? "null");

test("a team's issues are narrowed by Linear in its workflow's order, and a new one takes its status", async () => {
  const environment = { LINEAR_API_KEY: "lin_api_private-test-key" };
  const listed = await run("linear", {
    operation: "rows.list", view: "issues", parameters: { team: "ENG" },
    where: [
      { key: "labels", test: "has", value: "Bug", not: false },
      { key: "created", test: "greater", value: "2026-01-01", not: true },
    ],
    words: "crash", next: null,
  }, environment, () => ({
    data: { teams: { nodes: [team] }, issues: { nodes: [issue], pageInfo: { hasNextPage: true, endCursor: "c1" } } },
  }));
  const named = { or: [{ name: { eqIgnoreCase: "ENG" } }, { key: { eqIgnoreCase: "ENG" } }] };
  expect(listed.asked[0]?.headers.get("authorization")).toBe("lin_api_private-test-key");
  expect(variables(listed.asked[0])).toEqual({
    team: named,
    filter: { and: [
      { team: named },
      { labels: { some: { name: { eq: "Bug" } } } },
      { createdAt: { lt: "2026-01-02T00:00:00.000Z" } },
      { searchableContent: { contains: "crash" } },
    ] },
    after: null,
  });
  expect(listed.result.columns[1].kind).toEqual({ choice: ["Backlog", "Todo", "In Progress", "Done"] });
  expect(listed.result.rows[0].values).toMatchObject({ identifier: "ENG-7", state: "In Progress", priority: "Urgent", labels: ["Bug"] });
  expect(listed.result.next).toBe("c1");

  const added = await run("linear", {
    operation: "rows.add", view: "issues", parameters: { team: "ENG" },
    title: "Crash on start", values: { state: "Todo", priority: "Urgent", labels: ["Bug"] },
  }, environment, ({ method }) => method === "GET"
    ? { data: { teams: { nodes: [team] }, issueLabels: { nodes: [{ id: "l-bug", name: "Bug", team: null }] } } }
    : { data: { issueCreate: { success: true, issue: { ...issue, state: { name: "Todo" } } } } });
  expect((added.asked[1]?.body as { variables: unknown }).variables).toEqual({
    input: { teamId: team.id, title: "Crash on start", labelIds: ["l-bug"], stateId: "s-todo", priority: 1 },
  });
  expect(added.result.row.values.state).toBe("Todo");

  const removed = await run("linear", {
    operation: "rows.remove", view: "issues", parameters: { team: "ENG" }, id: issue.id,
  }, environment, () => ({ data: { issueDelete: { success: true } } }));
  expect(removed.asked[0]?.method).toBe("POST");
  expect((removed.asked[0]?.body as { query: string }).query).toContain("issueDelete(id: $id)");
  expect((removed.asked[0]?.body as { variables: unknown }).variables).toEqual({ id: issue.id });
  expect(removed.result).toEqual({ operation: "rows.remove" });

  const changed = await run("linear", {
    operation: "rows.change", view: "issues", parameters: { team: "ENG" }, id: issue.id, key: "state", value: "Done",
  }, environment, ({ method }) => method === "GET"
    ? { data: { issue: { team: { states: team.states } } } }
    : { data: { issueUpdate: { success: true, issue: { ...issue, state: { name: "Done" } } } } });
  expect(variables(changed.asked[0])).toEqual({ id: issue.id });
  expect((changed.asked[1]?.body as { variables: unknown }).variables).toEqual({ id: issue.id, input: { stateId: "s-done" } });
  expect(changed.result.row.values.state).toBe("Done");
  const refused = await run("linear", {
    operation: "rows.change", view: "issues", parameters: { team: "ENG" }, id: issue.id, key: "priority", value: "High",
  }, environment, () => ({}));
  expect(refused.asked).toEqual([]);
  expect(refused.result).toEqual({ operation: "error", code: "invalid_request" });
});
