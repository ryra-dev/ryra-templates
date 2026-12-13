import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const environment = { MICROSOFT_ACCESS_TOKEN: "private-test-token", MICROSOFT_ACCOUNT_EMAIL: "ada@contoso.com" };
// Each answer holds the properties its request selects, with the id and etag Graph always sends.
const message = (id: string, subject: string, isRead: boolean) => ({
  "@odata.etag": "W/\"CQAAABYAAADHcgC8Hl9tRZ/hc1wEUs1TAAAwR4Hg\"", id, subject, isRead,
  receivedDateTime: "2026-12-13T08:15:30Z",
  webLink: `https://outlook.office365.com/owa/?ItemID=${id}&exvsurl=1&viewmodel=ReadMessageItem`,
  from: { emailAddress: { name: "Microsoft Planner", address: "noreply@Planner.Office365.com" } },
});
const context = "https://graph.microsoft.com/v1.0/$metadata#users('bb8775a4-4d8c-42cf-a1d4-4d58c2bb668f')/mailFolders('inbox')/messages(id,subject,from,receivedDateTime,isRead,webLink)";
const next = "https://graph.microsoft.com/v1.0/me/mailFolders('inbox')/messages?%24select=id%2csubject&%24top=100&%24skip=100";

test("unread mail of a folder is filtered and sorted by Graph, and words search it instead with the read left out here", async () => {
  const request = {
    operation: "rows.list", view: "messages", parameters: { folder: "inbox" },
    where: [{ key: "unread", test: "is", value: "true" }], next: null,
  };
  const listed = await run("microsoft", request, environment,
    () => ({ "@odata.context": context, "@odata.nextLink": next, value: [message("AAMkAGUAAAwTW09AAA=", "You have late tasks!", false)] }));
  const asked = listed.asked[0]!;
  expect(asked.url.pathname).toBe("/v1.0/me/mailFolders/inbox/messages");
  expect(Object.fromEntries(asked.url.searchParams)).toEqual({
    $select: "id,subject,from,receivedDateTime,isRead,webLink", $top: "100",
    $filter: "receivedDateTime ge 1900-01-01T00:00:00Z and isRead eq false", $orderby: "receivedDateTime desc",
  });
  expect(asked.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.rows).toEqual([{
    id: "AAMkAGUAAAwTW09AAA=", title: "You have late tasks!",
    link: "https://outlook.office365.com/owa/?ItemID=AAMkAGUAAAwTW09AAA=&exvsurl=1&viewmodel=ReadMessageItem",
    values: { from: "Microsoft Planner", received: "2026-12-13T08:15:30Z", unread: true },
  }]);
  expect(listed.result.next).toBe(next);

  const found = await run("microsoft", { ...request, words: "late \"tasks\"", next }, environment,
    () => ({ "@odata.context": context, value: [message("AAMkAGUAAAwTW09AAA=", "You have late tasks!", false), message("AAMkAGUAAAwTW09BBB=", "Late tasks, done", true)] }));
  expect(found.asked[0]?.url.href).toBe(next);
  expect(found.result.rows.map((row: { id: string }) => row.id)).toEqual(["AAMkAGUAAAwTW09AAA="]);

  const searched = await run("microsoft", { ...request, parameters: {}, words: "late \"tasks\"" }, environment, () => ({ value: [] }));
  expect(searched.asked[0]?.url.pathname).toBe("/v1.0/me/messages");
  expect(Object.fromEntries(searched.asked[0]!.url.searchParams)).toEqual({
    $select: "id,subject,from,receivedDateTime,isRead,webLink", $top: "100", $search: "\"late \\\"tasks\\\"\"",
  });
});

const event = (id: string, subject: string, isAllDay: boolean, start: string, end: string) => ({
  "@odata.etag": "W/\"ZlnW4RIAV06KYYwlrfNZvQAAKGWwbw==\"", id, subject, isAllDay,
  webLink: `https://outlook.office365.com/owa/?itemid=${id}&exvsurl=1&path=/calendar/item`,
  start: { dateTime: start, timeZone: "UTC" }, end: { dateTime: end, timeZone: "UTC" },
  location: { displayName: "Assembly Hall", locationType: "default", uniqueId: "Assembly Hall", uniqueIdType: "private" },
  organizer: { emailAddress: { name: "Samantha Booth", address: "samanthab@contoso.com" } },
});

test("events are read between the days a view's filters leave, a whole day as its days, and a calendar not allowed says so", async () => {
  const request = {
    operation: "rows.list", view: "events", parameters: {},
    where: [{ key: "start", test: "at_least", value: "2026-12-07" }, { key: "start", test: "less", value: "2027-01-01" }], next: null,
  };
  const listed = await run("microsoft", request, environment, () => ({
    "@odata.context": "https://graph.microsoft.com/v1.0/$metadata#users('cd209b0b-3f83-4c35-82d2-d88a61820480')/calendarView(id,subject,start,end,isAllDay,location,organizer,webLink)",
    value: [
      event("AAMkAGIAAAoZDOFAAA=", "Orientation ", false, "2026-12-14T09:00:00.0000000", "2026-12-14T11:00:00.0000000"),
      event("AAMkAGIAAAoZDOFBBB=", "Holiday", true, "2026-12-24T00:00:00.0000000", "2026-12-26T00:00:00.0000000"),
    ],
  }));
  const asked = listed.asked[0]!;
  expect(asked.url.pathname).toBe("/v1.0/me/calendarView");
  expect(Object.fromEntries(asked.url.searchParams)).toEqual({
    startDateTime: "2026-12-06T00:00:00.000Z", endDateTime: "2027-01-03T00:00:00.000Z",
    $select: "id,subject,start,end,isAllDay,location,organizer,webLink", $orderby: "start/dateTime", $top: "100",
  });
  expect(asked.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.rows).toEqual([
    {
      id: "AAMkAGIAAAoZDOFAAA=", title: "Orientation", link: "https://outlook.office365.com/owa/?itemid=AAMkAGIAAAoZDOFAAA=&exvsurl=1&path=/calendar/item",
      values: { start: "2026-12-14T09:00:00Z", end: "2026-12-14T11:00:00Z", place: "Assembly Hall", organizer: "Samantha Booth" },
    },
    {
      id: "AAMkAGIAAAoZDOFBBB=", title: "Holiday", link: "https://outlook.office365.com/owa/?itemid=AAMkAGIAAAoZDOFBBB=&exvsurl=1&path=/calendar/item",
      values: { start: "2026-12-24", end: "2026-12-25", place: "Assembly Hall", organizer: "Samantha Booth" },
    },
  ]);
  expect(listed.result.next).toBeNull();

  const refused = await run("microsoft", { ...request, where: [] }, environment, () => ({
    status: 403, body: { error: { code: "ErrorAccessDenied", message: "Access is denied. Check credentials and try again." } },
  }));
  const span = refused.asked[0]!.url.searchParams;
  expect(Date.parse(span.get("endDateTime")!) - Date.parse(span.get("startDateTime")!)).toBe(366 * 24 * 60 * 60 * 1000);
  expect(refused.result).toEqual({ operation: "error", code: "denied" });
});
