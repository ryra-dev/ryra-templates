import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const issue = {
  node_id: "I_1", number: 7, title: "Crash on start", html_url: "https://github.com/acme/app/issues/7",
  state: "open", user: { login: "ada" }, labels: [{ name: "bug" }], assignees: [{ login: "ben" }],
  milestone: null, comments: 2, created_at: "2026-01-02T03:04:05Z", updated_at: "2026-01-03T03:04:05Z",
};

test("issues are searched as the view narrows them, and a new one carries its labels", async () => {
  const environment = { GH_TOKEN: "private-test-token" };
  const listed = await run("gh", {
    operation: "rows.list", view: "issues", parameters: { repository: "acme/app" },
    where: [{ key: "labels", test: "has", value: "bug", not: true }], words: "crash", next: null,
  }, environment, () => ({ total_count: 1, items: [issue] }));
  expect(listed.asked[0]?.url.searchParams.get("q")).toBe('repo:acme/app is:issue -label:"bug" crash');
  expect(listed.asked[0]?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.rows[0].values).toMatchObject({ number: 7, labels: ["bug"], assignees: ["ben"] });
  expect(listed.result.total).toBe(1);

  const added = await run("gh", {
    operation: "rows.add", view: "issues", parameters: { repository: "acme/app" },
    title: "Crash on start", values: { labels: ["bug"] },
  }, environment, () => issue);
  expect(added.asked[0]?.body).toEqual({ title: "Crash on start", labels: ["bug"] });
  expect(added.result.row.id).toBe("7");

  const removed = await run("gh", {
    operation: "rows.remove", view: "issues", parameters: { repository: "acme/app" }, id: "7",
  }, environment, () => ({ ...issue, state: "closed" }));
  expect(removed.asked[0]?.method).toBe("PATCH");
  expect(removed.asked[0]?.url.pathname).toBe("/repos/acme/app/issues/7");
  expect(removed.asked[0]?.body).toEqual({ state: "closed", state_reason: "not_planned" });
  expect(removed.result).toEqual({ operation: "rows.remove" });

  const changed = await run("gh", {
    operation: "rows.change", view: "issues", parameters: { repository: "acme/app" },
    id: "7", key: "state", value: "closed",
  }, environment, () => ({ ...issue, state: "closed" }));
  expect(changed.asked[0]?.body).toEqual({ state: "closed" });
  expect(changed.result.row.values.state).toBe("closed");
  const refused = await run("gh", {
    operation: "rows.change", view: "issues", parameters: { repository: "acme/app" },
    id: "7", key: "labels", value: ["bug"],
  }, environment, () => issue);
  expect(refused.asked).toEqual([]);
  expect(refused.result).toEqual({ operation: "error", code: "invalid_request" });
});
