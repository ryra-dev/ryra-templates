import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const self = "https://acme.atlassian.net/rest/api/3";
const project = { id: "10000", key: "EX", name: "Example", self: `${self}/project/EX`, simplified: false, style: "classic" };
const issue = {
  expand: "", id: "10002", key: "EX-1", self: `${self}/issue/10002`,
  fields: {
    summary: "Main order flow broken",
    status: { id: "10000", name: "In Progress", statusCategory: { id: 4, key: "indeterminate", name: "In Progress" } },
    issuetype: { id: "3", name: "Task", subtask: false },
    priority: { id: "3", name: "Medium" },
    assignee: { accountId: "5b10a2844c20165700ede21g", displayName: "Mia Krystof", active: true },
    reporter: null, labels: ["checkout"], duedate: null,
    created: "2023-06-24T19:24:50.000+0000", updated: "2023-06-25T19:24:50.000+0000",
  },
};
const statuses = [{
  id: "3", name: "Task", self: `${self}/issueType/3`, subtask: false,
  statuses: [
    { id: "5", name: "Closed", self: `${self}/status/5`, statusCategory: { key: "done" } },
    { id: "10000", name: "In Progress", self: `${self}/status/10000`, statusCategory: { key: "indeterminate" } },
    { id: "1", name: "Open", self: `${self}/status/1`, statusCategory: { key: "new" } },
  ],
}];

test("a project's issues are found by JQL with the view's conditions, and a new one is a task", async () => {
  const environment = { ATLASSIAN_SITE: "Acme.atlassian.net", ATLASSIAN_EMAIL: "ada@example.com", ATLASSIAN_API_TOKEN: "private-test-token" };
  const provider = ({ url }: { url: URL }) =>
    url.pathname.endsWith("/project/search") ? { isLast: true, maxResults: 50, startAt: 0, total: 1, values: [project] }
      : url.pathname.endsWith("/statuses") ? statuses
        : url.pathname.endsWith("/search/jql") ? { isLast: true, issues: [issue] }
          : url.pathname.endsWith("/project/EX") ? { ...project, issueTypes: [
            { id: "1", name: "Epic", subtask: false, hierarchyLevel: 1 },
            { id: "3", name: "Task", subtask: false, hierarchyLevel: 0 },
          ] }
            : url.pathname.endsWith("/issue") ? { id: "10002", key: "EX-1", self: `${self}/issue/10002` }
              : issue;
  const listed = await run("atlassian", {
    operation: "rows.list", view: "issues", parameters: { project: "Example", jql: "assignee = currentUser() ORDER BY rank" },
    where: [{ key: "labels", test: "has", value: "checkout", not: true }], words: "order", next: null,
  }, environment, provider);
  const search = listed.asked.find((one) => one.url.pathname.endsWith("/search/jql"));
  expect(search?.url.host).toBe("acme.atlassian.net");
  expect(search?.headers.get("authorization")).toBe(`Basic ${btoa("ada@example.com:private-test-token")}`);
  expect(search?.url.searchParams.get("jql")).toBe(
    'project = "EX" AND (assignee = currentUser()) AND (labels != "checkout" OR labels IS EMPTY) AND text ~ "order" ORDER BY rank',
  );
  expect(listed.result.columns[1].kind).toEqual({ choice: ["Open", "In Progress", "Closed"] });
  expect(listed.result.rows[0]).toMatchObject({
    title: "Main order flow broken", link: "https://acme.atlassian.net/browse/EX-1",
    values: { key: "EX-1", status: "In Progress", assignee: "Mia Krystof", labels: ["checkout"] },
  });

  const added = await run("atlassian", {
    operation: "rows.add", view: "issues", parameters: { project: "EX" }, title: "Main order flow broken", values: {},
  }, environment, provider);
  expect(added.asked.find((one) => one.method === "POST")?.body).toEqual({
    fields: { project: { key: "EX" }, issuetype: { id: "3" }, summary: "Main order flow broken" },
  });
  expect(added.result.row.id).toBe("10002");

  const elsewhere = await run("atlassian", {
    operation: "rows.list", view: "projects", parameters: {}, next: null,
  }, { ...environment, ATLASSIAN_SITE: "acme.example.com" }, provider);
  expect(elsewhere.result).toEqual({ operation: "error", code: "unauthorized" });
  expect(elsewhere.asked).toEqual([]);
});
