import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

// Each answer holds the fields its request selects, which is all Google sends of a resource then.
const event = (id: string, summary: string, start: object, end: object) => ({
  id, summary, htmlLink: `https://www.google.com/calendar/event?eid=${id}`, location: "Karl Johans gate 1, Oslo",
  start, end, organizer: { email: "team@group.calendar.google.com", displayName: "Team" },
});
const events = {
  timeZone: "Europe/Oslo", nextPageToken: "CiAKGjBpNDd2Nmp2Zml2cXRwYjBpOXA",
  items: [
    event("1g4j1h67ndq7kddrb2bptp2cua", "Standup", { dateTime: "2026-12-14T10:00:00+01:00", timeZone: "Europe/Oslo" }, { dateTime: "2026-12-14T10:30:00+01:00", timeZone: "Europe/Oslo" }),
    event("3qtlrnpoq2ncpnk8v5jf9nbhfc", "Standup with New York", { dateTime: "2026-12-15T09:00:00-05:00", timeZone: "America/New_York" }, { dateTime: "2026-12-15T09:30:00-05:00", timeZone: "America/New_York" }),
    event("5h2ks9o8btq4rd3jv3rh4fcm6o", "Standup holiday", { date: "2026-12-24" }, { date: "2026-12-26" }),
  ],
};
const refused = {
  status: 403,
  body: { error: { code: 403, message: "Request had insufficient authentication scopes.", errors: [{ message: "Insufficient Permission", domain: "global", reason: "insufficientPermissions" }], status: "PERMISSION_DENIED" } },
};

test("events are read between the days a view's filters leave, each time in the calendar's zone, and a calendar not allowed says so", async () => {
  const environment = { GOOGLE_ACCESS_TOKEN: "private-test-token", GOOGLE_ACCOUNT_EMAIL: "ada@example.com" };
  const listed = await run("google", {
    operation: "rows.list", view: "events", parameters: { calendar: "team@group.calendar.google.com" },
    where: [{ key: "start", test: "at_least", value: "2026-12-07" }, { key: "start", test: "less", value: "2027-01-01" }],
    words: "standup", next: null,
  }, environment, () => events);
  const asked = listed.asked[0]!;
  expect(asked.url.pathname).toBe("/calendar/v3/calendars/team%40group.calendar.google.com/events");
  expect(Object.fromEntries(asked.url.searchParams)).toMatchObject({
    singleEvents: "true", orderBy: "startTime", q: "standup",
    timeMin: "2026-12-06T00:00:00.000Z", timeMax: "2027-01-03T00:00:00.000Z",
  });
  expect(asked.url.searchParams.getAll("eventTypes")).not.toContain("workingLocation");
  expect(asked.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.rows.map((row: { values: object }) => row.values)).toMatchObject([
    { start: "2026-12-14 10:00 Europe/Oslo", end: "2026-12-14 10:30 Europe/Oslo", place: "Karl Johans gate 1, Oslo", organizer: "Team" },
    { start: "2026-12-15 15:00 Europe/Oslo", end: "2026-12-15 15:30 Europe/Oslo" },
    { start: "2026-12-24", end: "2026-12-25" },
  ]);
  expect(listed.result.rows[0]).toMatchObject({ title: "Standup", link: "https://www.google.com/calendar/event?eid=1g4j1h67ndq7kddrb2bptp2cua" });
  expect(listed.result.next).toMatch(/^\d{4}-\d{2}-\d{2} CiAKGjBpNDd2Nmp2Zml2cXRwYjBpOXA$/);

  const more = await run("google", {
    operation: "rows.list", view: "events", parameters: {}, next: "2026-11-12 CiAKGjBpNDd2Nmp2Zml2cXRwYjBpOXA",
  }, environment, () => refused);
  expect(more.asked[0]?.url.pathname).toBe("/calendar/v3/calendars/primary/events");
  expect(Object.fromEntries(more.asked[0]!.url.searchParams)).toMatchObject({ timeMin: "2026-11-12T00:00:00.000Z", pageToken: "CiAKGjBpNDd2Nmp2Zml2cXRwYjBpOXA" });
  expect(more.result).toEqual({ operation: "error", code: "denied" });
});

const message = {
  id: "19b17c2f4a3e5d60", threadId: "19b17c2f4a3e5d5f", labelIds: ["UNREAD", "IMPORTANT", "CATEGORY_PERSONAL", "INBOX"],
  internalDate: "1797149730000",
  payload: { headers: [{ name: "From", value: "\"Hopper, Grace\" <grace@example.org>" }, { name: "Subject", value: "Invoice 42" }] },
};
const missing = { status: 404, body: { error: { code: 404, message: "Requested entity was not found.", errors: [{ message: "Requested entity was not found.", domain: "global", reason: "notFound" }], status: "NOT_FOUND" } } };
const limited = { status: 403, body: { error: { code: 403, message: "User Rate Limit Exceeded", errors: [{ message: "User Rate Limit Exceeded", domain: "usageLimits", reason: "userRateLimitExceeded" }], status: "PERMISSION_DENIED" } } };

test("a page of a search's messages is read one by one, and Gmail's limit on requests is not taken for a permission", async () => {
  const environment = { GOOGLE_ACCESS_TOKEN: "private-test-token", GOOGLE_ACCOUNT_EMAIL: "ada@example.com" };
  const list = { messages: [{ id: message.id, threadId: message.threadId }, { id: "19b17c2f4a3e5d61", threadId: "19b17c2f4a3e5d61" }], nextPageToken: "09876543210987654321", resultSizeEstimate: 201 };
  const request = {
    operation: "rows.list", view: "messages", parameters: { search: "in:inbox" },
    where: [{ key: "unread", test: "is", value: "true" }], next: null,
  };
  const listed = await run("google", request, environment, ({ url }) =>
    url.pathname === "/gmail/v1/users/me/messages" ? list : url.pathname.endsWith(message.id) ? message : missing, ["GOOGLE_ACCOUNT_EMAIL"]);
  expect(Object.fromEntries(listed.asked[0]!.url.searchParams)).toEqual({ maxResults: "50", q: "in:inbox is:unread" });
  const read = listed.asked.find((one) => one.url.pathname === `/gmail/v1/users/me/messages/${message.id}`);
  expect(read?.url.searchParams.get("format")).toBe("metadata");
  expect(read?.url.searchParams.getAll("metadataHeaders")).toEqual(["From", "Subject"]);
  expect(read?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.rows).toEqual([{
    id: message.id, title: "Invoice 42", link: "https://mail.google.com/mail/?authuser=ada%40example.com#all/19b17c2f4a3e5d5f",
    values: { from: "Hopper, Grace", received: "2026-12-13T08:15:30Z", unread: true, direction: "received" },
  }]);
  expect(listed.result.next).toBe("09876543210987654321");
  expect(listed.result.total).toBeUndefined();

  const spent = await run("google", { ...request, next: "09876543210987654321" }, environment,
    ({ url }) => url.pathname === "/gmail/v1/users/me/messages" ? list : limited);
  expect(spent.asked[0]?.url.searchParams.get("pageToken")).toBe("09876543210987654321");
  expect(spent.result).toEqual({ operation: "error", code: "rate_limited" });
});

test("a view of people is answered the newest message to or from each address it asks for, whoever wrote it", async () => {
  const environment = { GOOGLE_ACCESS_TOKEN: "private-test-token", GOOGLE_ACCOUNT_EMAIL: "ada@example.com" };
  const sent = {
    id: "19b2a1d0c3b4e5f6", threadId: "19b2a1d0c3b4e5f6", labelIds: ["SENT"], internalDate: "1797336000000",
    payload: { headers: [{ name: "From", value: "Ada Lovelace <ada@example.com>" }, { name: "Subject", value: "Re: Kernel" }] },
  };
  // What Gmail lists for a search with only the ids selected: the newest first, or nothing where
  // it finds none.
  const found: Record<string, object> = {
    "{from:grace@example.org to:grace@example.org} in:anywhere": { messages: [{ id: message.id }, { id: "19b17c2f4a3e5d50" }, { id: "19b17c2f4a3e5d40" }] },
    "{from:Linus@Example.net to:Linus@Example.net} in:anywhere": { messages: [{ id: sent.id }] },
    "{from:nobody@example.com to:nobody@example.com} in:anywhere": {},
  };
  const request = {
    operation: "rows.list", view: "messages", parameters: { search: "in:anywhere" },
    matching: ["grace@example.org", "Linus@Example.net", "nobody@example.com", "is:starred"], next: null,
  };
  const asked = await run("google", request, environment, ({ url }) =>
    url.pathname === "/gmail/v1/users/me/messages" ? found[url.searchParams.get("q") ?? ""] ?? missing
      : url.pathname.endsWith(sent.id) ? sent : url.pathname.endsWith(message.id) ? message : missing, ["GOOGLE_ACCOUNT_EMAIL"]);
  // One list for each address, of ids alone and as many as a list holds, and none for what is
  // not an address. Only the newest of each is read.
  const searches = asked.asked.filter((one) => one.url.pathname === "/gmail/v1/users/me/messages");
  expect(searches.map((one) => one.url.searchParams.get("q")).sort()).toEqual(Object.keys(found).sort());
  expect(searches.every((one) => one.url.searchParams.get("maxResults") === "500" && one.url.searchParams.get("fields") === "messages/id")).toBe(true);
  expect(asked.asked.length).toBe(5);
  // How many messages there are with each address is how many its list held, none included,
  // and nothing is said of what was not searched for.
  expect(asked.result.counts).toEqual({ "grace@example.org": 3, "Linus@Example.net": 1, "nobody@example.com": 0 });
  // Each row says which address it is for, as it was asked, and who wrote it, the newest first.
  expect(asked.result.rows.map((row: { title: string; values: object }) => ({ title: row.title, ...row.values }))).toEqual([
    { title: "Re: Kernel", from: "Ada Lovelace", received: "2026-12-15T12:00:00Z", unread: false, direction: "sent", address: "Linus@Example.net" },
    { title: "Invoice 42", from: "Hopper, Grace", received: "2026-12-13T08:15:30Z", unread: true, direction: "received", address: "grace@example.org" },
  ]);
  expect(asked.result.columns.map((column: { key: string }) => column.key)).toContain("address");
  expect(asked.result.next).toBeNull();

  // Past Gmail's limit at the first address already, which is not a permission it lacks.
  const spent = await run("google", request, environment, () => limited);
  expect(spent.result).toEqual({ operation: "error", code: "rate_limited" });
  const refusal = await run("google", request, environment, () => refused);
  expect(refusal.result).toEqual({ operation: "error", code: "denied" });
});
