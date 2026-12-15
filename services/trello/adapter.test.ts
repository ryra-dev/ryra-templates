import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const board = {
  id: "5abbe4b7ddc1b351ef961414", name: "Trello Platform Changes", desc: "Track changes to Trello's Platform on this board.",
  shortUrl: "https://trello.com/b/dQHqCohZ", starred: false, dateLastActivity: "2019-09-16T16:19:17.156Z",
};
const lists = [
  { id: "5abbe4b7ddc1b351ef961402", name: "Done", pos: 3 },
  { id: "5abbe4b7ddc1b351ef961401", name: "Doing", pos: 2 },
  { id: "5abbe4b7ddc1b351ef961400", name: "To do", pos: 1 },
];
const label = { id: "5abbe4b7ddc1b351ef961420", idBoard: board.id, name: "Overdue", color: "red" };
const member = { id: "5abbe4b7ddc1b351ef961430", fullName: "Bentley Cook" };
const card = {
  id: "5abbe4b7ddc1b351ef961440", name: "👋 What? Why? How?", idBoard: board.id, idList: lists[1]!.id,
  idLabels: [label.id], idMembers: [member.id], due: "2019-09-20T16:00:00.000Z", dueComplete: false,
  dateLastActivity: "2019-09-16T16:19:17.156Z", shortUrl: "https://trello.com/c/H0TZyzbK",
  url: "https://trello.com/c/H0TZyzbK/4-%F0%9F%91%8B-what-why-how", closed: false, pos: 65535,
};

const provider = ({ url, method }: { url: URL; method: string }) =>
  method === "POST" ? { ...card, idList: lists[2]!.id }
    : url.pathname === "/1/members/me/boards" ? [board]
    : url.pathname.endsWith("/lists") ? lists
    : url.pathname.endsWith("/labels") ? [label]
    : url.pathname.endsWith("/members") ? [member]
    : [card];

test("a board's cards are in its lists' order, and a new card goes to its first list, signed in a header", async () => {
  const environment = { TRELLO_API_KEY: "private-test-key", TRELLO_TOKEN: "private-test-token" };
  const listed = await run("trello", {
    operation: "rows.list", view: "cards", parameters: { board: "trello platform changes" }, where: [], next: null,
  }, environment, provider);
  expect(listed.result.columns[0].kind).toEqual({ choice: ["To do", "Doing", "Done"] });
  expect(listed.result.rows[0].values).toMatchObject({
    list: "Doing", labels: ["Overdue"], members: ["Bentley Cook"], done: false,
  });

  const added = await run("trello", {
    operation: "rows.add", view: "cards", parameters: { board: "Trello Platform Changes" },
    title: "Ship it", values: { labels: ["Overdue", "Unknown"] },
  }, environment, provider);
  const made = added.asked.find((one) => one.method === "POST");
  expect(Object.fromEntries(made!.url.searchParams)).toEqual({
    idList: lists[2]!.id, name: "Ship it", pos: "bottom", idLabels: label.id,
  });
  expect(made?.headers.get("authorization")).toBe('OAuth oauth_consumer_key="private-test-key", oauth_token="private-test-token"');
  for (const one of [...listed.asked, ...added.asked]) expect(one.url.search).not.toContain("private-test");
  expect(added.result.row.values.list).toBe("To do");

  const removed = await run("trello", {
    operation: "rows.remove", view: "cards", parameters: { board: "Trello Platform Changes" }, id: card.id,
  }, environment, () => ({ ...card, closed: true }));
  expect(removed.asked[0]?.method).toBe("PUT");
  expect(removed.asked[0]?.url.pathname).toBe(`/1/cards/${card.id}`);
  expect(Object.fromEntries(removed.asked[0]!.url.searchParams)).toEqual({ closed: "true" });
  expect(removed.result).toEqual({ operation: "rows.remove" });

  const changed = await run("trello", {
    operation: "rows.change", view: "cards", parameters: { board: "Trello Platform Changes" }, id: card.id, key: "list", value: "Done",
  }, environment, (asked) => asked.method === "PUT" ? { ...card, idList: lists[0]!.id } : provider(asked));
  const moved = changed.asked.find((one) => one.method === "PUT");
  expect(moved?.url.pathname).toBe(`/1/cards/${card.id}`);
  expect(Object.fromEntries(moved!.url.searchParams)).toEqual({ idList: lists[0]!.id, pos: "bottom" });
  expect(changed.result.row.values.list).toBe("Done");
  const refused = await run("trello", {
    operation: "rows.change", view: "cards", parameters: { board: "Trello Platform Changes" }, id: card.id, key: "due", value: "2026-01-01",
  }, environment, provider);
  expect(refused.asked).toEqual([]);
  expect(refused.result).toEqual({ operation: "error", code: "invalid_request" });
});
