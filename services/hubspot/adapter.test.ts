import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

const stage = (id: string, label: string, displayOrder: number) => ({
  id, label, displayOrder, archived: false, metadata: {}, writePermissions: "CRM_PERMISSIONS_ENFORCEMENT",
  createdAt: "2026-01-02T03:04:05Z", updatedAt: "2026-01-02T03:04:05Z",
});
const pipelines = {
  results: [{
    id: "default", label: "Sales Pipeline", displayOrder: 0, archived: false,
    createdAt: "2026-01-02T03:04:05Z", updatedAt: "2026-01-02T03:04:05Z",
    stages: [stage("closedwon", "Closed won", 5), stage("appointmentscheduled", "Appointment scheduled", 0), stage("qualifiedtobuy", "Qualified to buy", 1)],
  }],
};
const deal = {
  id: "512", archived: false, createdAt: "2026-01-02T03:04:05Z", updatedAt: "2026-01-03T03:04:05Z",
  properties: {
    dealname: "Acme renewal", dealstage: "qualifiedtobuy", pipeline: "default", amount: "1200.50",
    closedate: "2026-03-01T00:00:00Z", hubspot_owner_id: "41", hs_lastmodifieddate: "2026-01-03T03:04:05Z",
  },
};
const owners = { results: [{ id: "41", email: "ada@example.com", firstName: "Ada", lastName: "Lovelace", type: "PERSON", archived: false, createdAt: "2026-01-02T03:04:05Z", updatedAt: "2026-01-02T03:04:05Z" }] };
const account = {
  accountType: "STANDARD", additionalCurrencies: [], companyCurrency: "USD", dataHostingLocation: "na1", portalId: 1234,
  timeZone: "US/Eastern", uiDomain: "app.hubspot.com", utcOffset: "-05:00", utcOffsetMilliseconds: -18000000,
};

test("a pipeline's deals are on a board by stage in its order, and a new deal starts where it was added", async () => {
  const environment = { HUBSPOT_ACCESS_TOKEN: "private-test-token" };
  const provider = ({ url }: { url: URL }) =>
    url.pathname.startsWith("/crm/pipelines/") ? pipelines
      : url.pathname.startsWith("/crm/owners/") ? owners
        : url.pathname.startsWith("/account-info/") ? account
          : url.pathname.endsWith("/search") ? { total: 1, results: [deal] }
            : deal;
  const listed = await run("hubspot", {
    operation: "rows.list", view: "deals", parameters: {},
    where: [{ key: "stage", test: "is", value: "Closed won", not: true }], words: "acme", next: null,
  }, environment, provider);
  const search = listed.asked.find((one) => one.url.pathname.endsWith("/search"));
  expect(search?.url.pathname).toBe("/crm/objects/2026-03/0-3/search");
  expect(search?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(search?.body).toMatchObject({
    query: "acme",
    filterGroups: [{ filters: [
      { propertyName: "pipeline", operator: "EQ", value: "default" },
      { propertyName: "dealstage", operator: "NEQ", value: "closedwon" },
    ] }],
  });
  expect(listed.result.columns[0].kind).toEqual({ choice: ["Appointment scheduled", "Qualified to buy", "Closed won"] });
  expect(listed.result.rows[0]).toEqual({
    id: "512", title: "Acme renewal", link: "https://app.hubspot.com/contacts/1234/record/0-3/512",
    values: { stage: "Qualified to buy", amount: 1200.5, close: "2026-03-01T00:00:00Z", owner: "Ada Lovelace", updated: "2026-01-03T03:04:05Z" },
  });

  const added = await run("hubspot", {
    operation: "rows.add", view: "deals", parameters: { pipeline: "Sales Pipeline" }, title: "Acme renewal", values: { stage: "Qualified to buy" },
  }, environment, provider);
  expect(added.asked.find((one) => one.method === "POST")?.body).toEqual({
    properties: { dealname: "Acme renewal", pipeline: "default", dealstage: "qualifiedtobuy" }, associations: [],
  });
  expect(added.result.row.values.stage).toBe("Qualified to buy");

  const removed = await run("hubspot", {
    operation: "rows.remove", view: "deals", parameters: {}, id: "512",
  }, environment, () => new Response(null, { status: 204 }));
  expect(removed.asked[0]?.method).toBe("DELETE");
  expect(removed.asked[0]?.url.pathname).toBe("/crm/objects/2026-03/0-3/512");
  expect(removed.result).toEqual({ operation: "rows.remove" });

  const changed = await run("hubspot", {
    operation: "rows.change", view: "deals", parameters: {}, id: "512", key: "stage", value: "Closed won",
  }, environment, (asked) => asked.method === "PATCH"
    ? { id: "512", properties: { dealstage: "closedwon" }, updatedAt: "2026-01-04T03:04:05Z" }
    : asked.url.pathname.endsWith("/0-3/512") ? { ...deal, properties: { ...deal.properties, dealstage: "closedwon" } }
      : provider(asked));
  const patched = changed.asked.find((one) => one.method === "PATCH");
  expect(patched?.url.pathname).toBe("/crm/objects/2026-03/0-3/512");
  expect(patched?.body).toEqual({ properties: { dealstage: "closedwon" } });
  expect(changed.result.row).toMatchObject({ title: "Acme renewal", values: { stage: "Closed won" } });
  const refused = await run("hubspot", {
    operation: "rows.change", view: "deals", parameters: {}, id: "512", key: "amount", value: 5,
  }, environment, provider);
  expect(refused.asked).toEqual([]);
  expect(refused.result).toEqual({ operation: "error", code: "invalid_request" });
});
