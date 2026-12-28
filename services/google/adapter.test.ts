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
const personal = {
  id: "19b17c2f4a3e5d62", threadId: "19b17c2f4a3e5d62", labelIds: ["INBOX"], internalDate: "1797149730000",
  payload: { headers: [{ name: "From", value: "\"Robin <sales@harbour.example.test>\" <Robin_Vale@Gmail.com>" }, { name: "Subject", value: "Hello" }] },
};
const missing = { status: 404, body: { error: { code: 404, message: "Requested entity was not found.", errors: [{ message: "Requested entity was not found.", domain: "global", reason: "notFound" }], status: "NOT_FOUND" } } };
const limited = { status: 403, body: { error: { code: 403, message: "User Rate Limit Exceeded", errors: [{ message: "User Rate Limit Exceeded", domain: "usageLimits", reason: "userRateLimitExceeded" }], status: "PERMISSION_DENIED" } } };

test("a page of a search's messages is read one by one, and Gmail's limit on requests is not taken for a permission", async () => {
  const environment = { GOOGLE_ACCESS_TOKEN: "private-test-token", GOOGLE_ACCOUNT_EMAIL: "ada@example.com" };
  const list = { messages: [{ id: message.id, threadId: message.threadId }, { id: "19b17c2f4a3e5d61", threadId: "19b17c2f4a3e5d61" }, { id: personal.id, threadId: personal.threadId }], nextPageToken: "09876543210987654321", resultSizeEstimate: 201 };
  const request = {
    operation: "rows.list", view: "messages", parameters: { search: "in:inbox" },
    where: [{ key: "unread", test: "is", value: "true" }], next: null,
  };
  const listed = await run("google", request, environment, ({ url }) =>
    url.pathname === "/gmail/v1/users/me/messages" ? list : [message, personal].find((one) => url.pathname.endsWith(one.id)) ?? missing, ["GOOGLE_ACCOUNT_EMAIL"]);
  expect(Object.fromEntries(listed.asked[0]!.url.searchParams)).toEqual({ maxResults: "50", q: "in:inbox is:unread" });
  const read = listed.asked.find((one) => one.url.pathname === `/gmail/v1/users/me/messages/${message.id}`);
  expect(read?.url.searchParams.get("format")).toBe("metadata");
  expect(read?.url.searchParams.getAll("metadataHeaders")).toEqual(["From", "Subject"]);
  expect(read?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.rows[1].values).toMatchObject({ address: "robin_vale@gmail.com", domain: null });
  expect(listed.result.rows[0]).toEqual({
    id: message.id, title: "Invoice 42", link: "https://mail.google.com/mail/?authuser=ada%40example.com#all/19b17c2f4a3e5d5f",
    values: { from: "Hopper, Grace", received: "2026-12-13T08:15:30Z", unread: true, direction: "received", address: "grace@example.org", domain: "example.org" },
  });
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
    { title: "Re: Kernel", from: "Ada Lovelace", received: "2026-12-15T12:00:00Z", unread: false, direction: "sent", address: "Linus@Example.net", domain: "example.net" },
    { title: "Invoice 42", from: "Hopper, Grace", received: "2026-12-13T08:15:30Z", unread: true, direction: "received", address: "grace@example.org", domain: "example.org" },
  ]);
  expect(asked.result.columns.map((column: { key: string }) => column.key)).toContain("address");
  expect(asked.result.next).toBeNull();

  // Past Gmail's limit at the first address already, which is not a permission it lacks.
  const spent = await run("google", request, environment, () => limited);
  expect(spent.result).toEqual({ operation: "error", code: "rate_limited" });
  const refusal = await run("google", request, environment, () => refused);
  expect(refusal.result).toEqual({ operation: "error", code: "denied" });
});

test("the words of a message are its plain text, or its page as words, in the charset they came in, and never an attachment's", async () => {
  const environment = { GOOGLE_ACCESS_TOKEN: "private-test-token", GOOGLE_ACCOUNT_EMAIL: "ada@example.com" };
  const part = (type: string, bytes: Buffer, more: object = {}) => ({
    mimeType: type.split(";")[0], filename: "", headers: [{ name: "Content-Type", value: type }], body: { data: bytes.toString("base64url") }, ...more,
  });
  const multipart = (kind: string, ...parts: object[]) => ({ mimeType: `multipart/${kind}`, filename: "", headers: [], body: { size: 0 }, parts });
  const attached = part("text/plain", Buffer.from("not this"), { filename: "terms.txt" });
  const page = Buffer.from("<style>p { color: red }</style><div>Bl\xe5b\xe6r til b\xe5ten &amp; m&oslash;te</div><div>Hilsen Robin</div>", "latin1");
  const mails: Record<string, object> = {
    a1: { payload: multipart("mixed", multipart("alternative", part("text/plain; charset=utf-8", Buffer.from("Møte?\r\n\r\nRobin")), part("text/html", page)), attached) },
    a2: { payload: multipart("mixed", multipart("alternative", part("text/plain", Buffer.from(" \r\n")), part('text/html; charset="iso-8859-1"', page)), attached) },
    // Named wrongly, or handed over in UTF-8 already.
    a3: { payload: part("text/plain; charset=iso-8859-1", Buffer.from("Blåbær")) },
    a4: { payload: part("text/plain", Buffer.from(`${"x".repeat(65535)}\u{1f600}`)) },
  };
  const ask = (matching: string[], view = "text", answer?: object) =>
    run("google", { operation: "rows.list", view, parameters: {}, matching, next: null }, environment,
      ({ url }) => answer ?? mails[url.pathname.split("/").at(-1)!] ?? missing);
  const text = async (id: string) => (await ask([id])).result.rows[0].values.text;
  expect(await text("a1")).toBe("Møte?\n\nRobin");
  expect(await text("a2")).toBe("Blåbær til båten & møte\nHilsen Robin");
  expect(await text("a3")).toBe("Blåbær");
  expect(await text("a4")).toBe(`${"x".repeat(65535)}\ufffd`);

  expect((await ask(["gone"])).result).toMatchObject({ operation: "rows.list", rows: [] });
  expect((await ask(["a1"], "text", refused)).result).toEqual({ operation: "error", code: "denied" });
  const bad = await ask(["../threads/a1?x="]);
  expect([bad.asked.length, bad.result]).toEqual([0, { operation: "error", code: "invalid_request" }]);

  const described = await ask(["1g4j1h67ndq7kddrb2bptp2cua"], "description", { status: "confirmed", description: "Agenda:<br>Blåbær &amp; båt\nBring a boat" });
  expect(described.asked[0]?.url.pathname).toBe("/calendar/v3/calendars/primary/events/1g4j1h67ndq7kddrb2bptp2cua");
  expect(described.result.rows[0].values.text).toBe("Agenda:\nBlåbær & båt\nBring a boat");
});

test("a mail is sent once as it was written, and Gmail's answer lost is not a mail that failed", async () => {
  const environment = { GOOGLE_ACCESS_TOKEN: "private-test-token", GOOGLE_ACCOUNT_EMAIL: "ada@example.com" };
  const request = {
    operation: "rows.act", view: "messages", parameters: {}, action: "write", id: null,
    values: { to: "grace@example.org", subject: "Møte på torsdag", body: "Hei Grace,\n\nPasser torsdag?\n" },
  };
  // What Gmail answers a send with: the message it made.
  const made = { id: "19b2f0a1c2d3e4f5", threadId: "19b2f0a1c2d3e4f5", labelIds: ["SENT"] };
  const sent = await run("google", request, environment, () => made, ["GOOGLE_ACCOUNT_EMAIL"]);
  expect(sent.asked.length).toBe(1);
  const asked = sent.asked[0]!;
  expect([asked.method, asked.url.href]).toEqual(["POST", "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"]);
  expect(asked.headers.get("authorization")).toBe("Bearer private-test-token");
  const mail = Buffer.from((asked.body as { raw: string }).raw, "base64url").toString("utf8");
  const [head, text] = mail.split("\r\n\r\n") as [string, string];
  expect(head.split("\r\n")).toEqual([
    "To: grace@example.org", `Subject: =?UTF-8?B?${Buffer.from("Møte på torsdag").toString("base64")}?=`,
    "MIME-Version: 1.0", 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64",
  ]);
  expect(Buffer.from(text, "base64").toString("utf8")).toBe("Hei Grace,\r\n\r\nPasser torsdag?\r\n");
  expect(sent.result).toEqual({
    operation: "rows.act", outcome: "done",
    link: "https://mail.google.com/mail/?authuser=ada%40example.com#all/19b2f0a1c2d3e4f5",
  });

  // Gmail failed while it held the mail: it may have gone, so it is not sent again and is no error.
  const lost = await run("google", request, environment, () => ({ status: 502, body: {} }));
  expect(lost.asked.length).toBe(1);
  expect(lost.result).toEqual({ operation: "rows.act", outcome: "unconfirmed", link: null });

  // A sign-in that may only read, and a header that would begin another: nothing is sent.
  const denied = await run("google", request, environment, () => refused);
  expect(denied.result).toEqual({ operation: "error", code: "denied" });
  const split = await run("google", { ...request, values: { ...request.values, subject: "Hei\r\nBcc: eve@example.net" } }, environment, () => made);
  expect([split.asked.length, split.result]).toEqual([0, { operation: "error", code: "invalid_request" }]);
  const nobody = await run("google", { ...request, values: { ...request.values, to: "grace@example.org, <eve>" } }, environment, () => made);
  expect([nobody.asked.length, nobody.result]).toEqual([0, { operation: "error", code: "invalid_request" }]);
});
