import { AdapterError, credential, serve, z, type Column, type Condition, type Row } from "../../adapters/src/index.ts";
import { json, send, sent } from "../../adapters/src/http.ts";

const API = "https://api.hubapi.com";
const VERSION = "2026-03";
const token = () => credential("HUBSPOT_ACCESS_TOKEN");
const PAGE = 100;
// HubSpot's search answers at most the first ten thousand results.
const LAST = 10000;

const Item = z.object({
  id: z.string(),
  properties: z.record(z.string(), z.string().nullable()),
  updatedAt: z.string(),
});
type Item = z.infer<typeof Item>;
const Found = z.object({
  total: z.number().int(),
  results: z.array(Item),
  paging: z.object({ next: z.object({ after: z.string() }).optional() }).optional(),
});
type Found = z.infer<typeof Found>;
const Stage = z.object({ id: z.string(), label: z.string(), displayOrder: z.number(), archived: z.boolean() });
const Pipelines = z.object({ results: z.array(Stage.extend({ stages: z.array(Stage) })) });
type Pipeline = z.infer<typeof Pipelines>["results"][number];
const Owners = z.object({
  results: z.array(z.object({
    id: z.string(), email: z.string().nullish(), firstName: z.string().nullish(), lastName: z.string().nullish(),
  })),
  paging: z.object({ next: z.object({ after: z.string() }).optional() }).optional(),
});
const Options = z.object({
  options: z.array(z.object({ label: z.string(), value: z.string(), displayOrder: z.number(), hidden: z.boolean() })),
});
const Account = z.object({ portalId: z.number().int(), uiDomain: z.string() });

const ordered = <T extends { displayOrder: number }>(items: T[]) => [...items].sort((a, b) => a.displayOrder - b.displayOrder);

// Where a record opens in HubSpot, on the account's own app domain.
async function opener(type: string): Promise<(id: string) => string | null> {
  const account = await json(new URL(`${API}/account-info/${VERSION}/details`), token(), Account);
  if (!/^app(-[a-z0-9]+)?\.hubspot\.com$/.test(account.uiDomain)) return () => null;
  return (id) => `https://${account.uiDomain}/contacts/${account.portalId}/record/${type}/${encodeURIComponent(id)}`;
}

// Every owner's name, read whole: a record names its owner only by id.
async function owners(): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  let after: string | undefined;
  for (let page = 0; page < 10; page++) {
    const url = new URL(`${API}/crm/owners/${VERSION}`);
    url.searchParams.set("limit", "500");
    if (after) url.searchParams.set("after", after);
    const found = await json(url, token(), Owners);
    for (const one of found.results) {
      const name = [one.firstName, one.lastName].filter(Boolean).join(" ") || one.email || "";
      if (name) names.set(one.id, name);
    }
    after = found.paging?.next?.after;
    if (!after) break;
  }
  return names;
}

// A deal pipeline as a view names it, by its label or id, or the first of them where it names none.
async function pipelineOf(parameters: Record<string, string>): Promise<Pipeline> {
  const found = await json(new URL(`${API}/crm/pipelines/${VERSION}/deals`), token(), Pipelines);
  const live = ordered(found.results.filter((one) => !one.archived));
  const given = (parameters.pipeline ?? "").trim();
  const pipeline = given ? live.find((one) => one.id === given || one.label === given) : live[0];
  if (!pipeline) throw new AdapterError("not_found");
  return pipeline;
}
const stagesOf = (pipeline: Pipeline) => ordered(pipeline.stages.filter((one) => !one.archived));
const choice = (labels: string[]): Column["kind"] => {
  const kept = [...new Set(labels)].filter((label) => label.length > 0 && label.length <= 256);
  return kept.length <= 64 ? { choice: kept } : "text";
};

const cursorOf = (next: string | null) => {
  if (next === null) return undefined;
  if (!/^\d+$/.test(next) || Number(next) >= LAST) throw new AdapterError("invalid_request");
  return next;
};
const moreOf = (found: Found) => {
  const after = found.paging?.next?.after;
  return after && /^\d+$/.test(after) && Number(after) < LAST ? after : null;
};

async function search(type: string, body: object): Promise<Found> {
  return send(new URL(`${API}/crm/objects/${VERSION}/${type}/search`), token(), body, Found);
}

const DEAL_PROPERTIES = ["dealname", "dealstage", "pipeline", "amount", "closedate", "hubspot_owner_id", "hs_lastmodifieddate"];
const dealColumns = (pipeline: Pipeline): Column[] => [
  { key: "stage", label: "Stage", kind: choice(stagesOf(pipeline).map((one) => one.label)) },
  { key: "amount", label: "Amount", kind: "number" },
  { key: "close", label: "Close date", kind: "date" },
  { key: "owner", label: "Owner", kind: "text" },
  { key: "updated", label: "Updated", kind: "date" },
];
const amountOf = (value: string | null | undefined) => {
  const amount = value ? Number(value) : NaN;
  return Number.isFinite(amount) ? amount : null;
};
function dealRow(deal: Item, pipeline: Pipeline, names: Map<string, string>, link: (id: string) => string | null): Row {
  const held = deal.properties;
  return {
    id: deal.id,
    title: (held.dealname ?? "").slice(0, 4096),
    link: link(deal.id),
    values: {
      stage: pipeline.stages.find((one) => one.id === held.dealstage)?.label ?? held.dealstage ?? null,
      amount: amountOf(held.amount),
      close: held.closedate ?? null,
      owner: held.hubspot_owner_id ? names.get(held.hubspot_owner_id) ?? null : null,
      updated: held.hs_lastmodifieddate ?? deal.updatedAt,
    },
  };
}

// A stage condition by its label, as the board shows it; a deal always has a stage, so its
// negation needs nothing more.
function stageFilter(pipeline: Pipeline, { key, test, value, not }: Condition) {
  const stage = pipeline.stages.find((one) => one.label === value);
  if (key !== "stage" || test !== "is" || !stage) throw new AdapterError("invalid_request");
  return { propertyName: "dealstage", operator: not ? "NEQ" : "EQ", value: stage.id };
}

const CONTACT_PROPERTIES = ["firstname", "lastname", "email", "company", "phone", "lifecyclestage", "hubspot_owner_id", "lastmodifieddate"];

await serve({
  "rows.list": async ({ view, parameters, where, words, next }) => {
    const after = cursorOf(next);
    const query = words?.trim() ? { query: words.trim().slice(0, 3000) } : {};
    if (view === "deals") {
      const pipeline = await pipelineOf(parameters);
      const [found, names, link] = await Promise.all([
        search("0-3", {
          ...query,
          filterGroups: [{ filters: [{ propertyName: "pipeline", operator: "EQ", value: pipeline.id }, ...where.map((one) => stageFilter(pipeline, one))] }],
          sorts: [{ propertyName: "hs_lastmodifieddate", direction: "DESCENDING" }],
          properties: DEAL_PROPERTIES, limit: PAGE, ...(after ? { after } : {}),
        }),
        owners(),
        opener("0-3"),
      ]);
      return {
        operation: "rows.list", columns: dealColumns(pipeline),
        rows: found.results.map((deal) => dealRow(deal, pipeline, names, link)), next: moreOf(found), total: found.total,
      };
    }
    if (view !== "contacts" || where.length > 0) throw new AdapterError("invalid_request");
    const stages = new URL(`${API}/crm/properties/${VERSION}/contacts/lifecyclestage`);
    const [found, names, link, lifecycle] = await Promise.all([
      search("contacts", {
        ...query,
        sorts: [{ propertyName: "lastmodifieddate", direction: "DESCENDING" }],
        properties: CONTACT_PROPERTIES, limit: PAGE, ...(after ? { after } : {}),
      }),
      owners(),
      opener("0-1"),
      json(stages, token(), Options),
    ]);
    const options = ordered(lifecycle.options.filter((one) => !one.hidden));
    return {
      operation: "rows.list",
      columns: [
        { key: "email", label: "Email", kind: "text" },
        { key: "company", label: "Company", kind: "text" },
        { key: "phone", label: "Phone", kind: "text" },
        { key: "lifecycle", label: "Lifecycle stage", kind: choice(options.map((one) => one.label)) },
        { key: "owner", label: "Owner", kind: "text" },
        { key: "updated", label: "Updated", kind: "date" },
      ],
      rows: found.results.map(({ id, properties: held, updatedAt }): Row => ({
        id,
        title: ([held.firstname, held.lastname].filter(Boolean).join(" ") || held.email || "").slice(0, 4096),
        link: link(id),
        values: {
          email: held.email ?? null,
          company: held.company ?? null,
          phone: held.phone ?? null,
          lifecycle: lifecycle.options.find((one) => one.value === held.lifecyclestage)?.label ?? held.lifecyclestage ?? null,
          owner: held.hubspot_owner_id ? names.get(held.hubspot_owner_id) ?? null : null,
          updated: held.lastmodifieddate ?? updatedAt,
        },
      })),
      next: moreOf(found), total: found.total,
    };
  },
  // A deal in the pipeline, at the stage it was added under, or the pipeline's first.
  "rows.add": async ({ view, parameters, title, values }) => {
    if (view !== "deals" || Object.keys(values).some((key) => key !== "stage")) throw new AdapterError("invalid_request");
    const pipeline = await pipelineOf(parameters);
    const given = values.stage;
    const stage = given === undefined || given === null ? stagesOf(pipeline)[0]
      : stagesOf(pipeline).find((one) => one.label === given);
    if (!stage) throw new AdapterError("invalid_request");
    const made = await send(new URL(`${API}/crm/objects/${VERSION}/0-3`), token(), {
      properties: { dealname: title, pipeline: pipeline.id, dealstage: stage.id }, associations: [],
    }, Item);
    const [names, link] = await Promise.all([owners(), opener("0-3")]);
    return { operation: "rows.add", row: dealRow(made, pipeline, names, link) };
  },
  "rows.remove": async ({ view, id }) => {
    await sent(dealUrl(view, id), token(), "DELETE");
    return { operation: "rows.remove" };
  },
  // To the stage of the view's pipeline by its label. HubSpot answers an update with only the
  // properties it set and its own, so the deal is read again for its row.
  "rows.change": async ({ view, parameters, id, key, value }) => {
    const url = dealUrl(view, id);
    if (key !== "stage" || typeof value !== "string") throw new AdapterError("invalid_request");
    const pipeline = await pipelineOf(parameters);
    const stage = stagesOf(pipeline).find((one) => one.label === value);
    if (!stage) throw new AdapterError("invalid_request");
    await sent(url, token(), "PATCH", { properties: { dealstage: stage.id } });
    url.searchParams.set("properties", DEAL_PROPERTIES.join(","));
    const [deal, names, link] = await Promise.all([json(url, token(), Item), owners(), opener("0-3")]);
    return { operation: "rows.change", row: dealRow(deal, pipeline, names, link) };
  },
});

function dealUrl(view: string, id: string): URL {
  if (view !== "deals" || !/^\d{1,20}$/.test(id)) throw new AdapterError("invalid_request");
  return new URL(`${API}/crm/objects/${VERSION}/0-3/${id}`);
}
