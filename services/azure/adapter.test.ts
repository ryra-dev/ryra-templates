import { expect, test } from "bun:test";
import { run, type Asked } from "../../adapters/test/run.ts";

const subscription = "00000000-0000-0000-0000-000000000000";
const environment = {
  AZURE_TENANT_ID: "11111111-2222-3333-4444-555555555555", AZURE_CLIENT_ID: "66666666-7777-8888-9999-aaaaaaaaaaaa",
  AZURE_CLIENT_SECRET: "private~test.secret", AZURE_SUBSCRIPTION_ID: subscription,
};
// A row is known by its resource ID, which holds the subscription's. That one is no secret.
const shown = ["AZURE_SUBSCRIPTION_ID"];
// The client credentials exchange of
// https://learn.microsoft.com/entra/identity-platform/v2-oauth2-client-creds-grant-flow
const granted = { token_type: "Bearer", expires_in: 3599, access_token: "eyJ0eXAi.test-access-token" };
const azure = (api: (asked: Asked) => unknown) => (asked: Asked) => asked.url.host === "login.microsoftonline.com" ? granted : api(asked);

// ResourceGroup and ResourceGroupListResult of Microsoft.Resources 2021-04-01, with the body of
// its CreateResourceGroup example:
// https://github.com/Azure/azure-rest-api-specs/tree/main/specification/resources/resource-manager/Microsoft.Resources/resources/stable/2021-04-01
const group = {
  id: `/subscriptions/${subscription}/resourceGroups/my-resource-group`, name: "my-resource-group",
  type: "Microsoft.Resources/resourceGroups", location: "eastus", properties: { provisioningState: "Succeeded" },
};

test("a computer's Azure sign-in is used as it is, with no exchange", async () => {
  const listed = await run("azure", { operation: "rows.list", view: "resource-groups", parameters: {}, next: null },
    { AZURE_ACCESS_TOKEN: "eyJ0eXAi.signed-in-token", AZURE_SUBSCRIPTION_ID: subscription, AZURE_TENANT_ID: environment.AZURE_TENANT_ID },
    () => ({ value: [group] }), shown);
  expect(listed.asked.map((asked) => asked.url.host)).toEqual(["management.azure.com"]);
  expect(listed.asked[0]?.headers.get("authorization")).toBe("Bearer eyJ0eXAi.signed-in-token");
  expect(listed.result.rows.map((row: { title: string }) => row.title)).toEqual(["my-resource-group"]);
});

test("resource groups are listed as a machine's service principal, a page at a time", async () => {
  const more = `https://management.azure.com/subscriptions/${subscription}/resourcegroups?api-version=2021-04-01&%24skiptoken=abc`;
  const listed = await run("azure", { operation: "rows.list", view: "resource-groups", parameters: {}, next: null }, environment,
    azure(() => ({ value: [group, { ...group, id: `${group.id}-2`, name: "my-resource-group-2", tags: { environment: "production", owner: "" }, managedBy: "aks" }], nextLink: more })), shown);
  const [exchange, list] = listed.asked;
  expect(exchange?.method).toBe("POST");
  expect(exchange?.url.href).toBe("https://login.microsoftonline.com/11111111-2222-3333-4444-555555555555/oauth2/v2.0/token");
  expect(Object.fromEntries(new URLSearchParams(String(exchange?.body)))).toEqual({
    grant_type: "client_credentials", client_id: "66666666-7777-8888-9999-aaaaaaaaaaaa",
    client_secret: "private~test.secret", scope: "https://management.azure.com/.default",
  });
  expect(list?.url.href).toBe(`https://management.azure.com/subscriptions/${subscription}/resourcegroups?api-version=2021-04-01`);
  expect(list?.headers.get("authorization")).toBe("Bearer eyJ0eXAi.test-access-token");
  expect(listed.result.rows).toEqual([
    { id: group.id, title: "my-resource-group", link: null, values: { location: "eastus", state: "Succeeded", tags: [] } },
    { id: `${group.id}-2`, title: "my-resource-group-2", link: null, values: { location: "eastus", state: "Succeeded", tags: ["environment=production", "owner"] } },
  ]);
  expect(listed.result.next).toBe(more);

  const second = await run("azure", { operation: "rows.list", view: "resource-groups", parameters: {}, next: more }, environment,
    azure(() => ({ value: [] })), shown);
  expect(second.asked[1]?.url.href).toBe(more);
  expect(second.result.next).toBeNull();

  // What Ryra's check of the connection makes its answer from: `unauthorized` for a secret
  // Entra refuses, `denied` for an app Entra knows that has no role in the subscription, which
  // Ryra takes as credentials that work, and `unavailable` for a token endpoint that fails,
  // which says nothing of them. The bodies are those of
  // https://learn.microsoft.com/entra/identity-platform/reference-error-codes and
  // https://learn.microsoft.com/azure/role-based-access-control/troubleshooting
  const refused = async (provider: (asked: Asked) => unknown) =>
    (await run("azure", { operation: "rows.list", view: "resource-groups", parameters: {}, next: null }, environment, provider, shown)).result;
  expect(await refused(() => ({ status: 401, body: { error: "invalid_client", error_codes: [7000215] } })))
    .toEqual({ operation: "error", code: "unauthorized" });
  expect(await refused(azure(() => ({ status: 403, body: { error: { code: "AuthorizationFailed" } } }))))
    .toEqual({ operation: "error", code: "denied" });
  expect(await refused(() => ({ status: 503, body: { error: "temporarily_unavailable" } })))
    .toEqual({ operation: "error", code: "unavailable" });
});

// VirtualMachine and VirtualMachineListResult of Microsoft.Compute 2024-11-01, with values of its
// VirtualMachine_ListAll_MaximumSet_Gen example:
// https://github.com/Azure/azure-rest-api-specs/tree/main/specification/compute/resource-manager/Microsoft.Compute/Compute/stable/2024-11-01
const machine = (name: string, groupName: string) => ({
  id: `/subscriptions/${subscription}/resourceGroups/${groupName}/providers/Microsoft.Compute/virtualMachines/${name}`,
  name, type: "Microsoft.Compute/virtualMachines", location: "eastus", zones: ["1"], tags: {},
  properties: {
    hardwareProfile: { vmSize: "Standard_A0", vmSizeProperties: { vCPUsAvailable: 7, vCPUsPerCore: 14 } },
    provisioningState: "Succeeded", timeCreated: "2022-01-14T16:43:41.683Z", vmId: "b7a098cc-b0b8-46e8-a205-62f301a62a8f",
    networkProfile: { networkInterfaces: [{ id: `/subscriptions/${subscription}/resourceGroups/${groupName}/providers/Microsoft.Network/networkInterfaces/${name}-nic`, properties: { primary: true, deleteOption: "Delete" } }] },
  },
});
// The specification publishes no answer to `statusOnly=true`. This is the same resource holding
// only the statuses of its VirtualMachine_Get_InstanceView example where VirtualMachineProperties
// puts them, its ID written as another request might case it.
const status = (name: string, groupName: string, code: string) => ({
  id: machine(name, groupName).id.toUpperCase(), name, type: "Microsoft.Compute/virtualMachines", location: "eastus",
  properties: { instanceView: { statuses: [
    { code: "ProvisioningState/succeeded", level: "Info", displayStatus: "Provisioning succeeded", time: "2019-10-14T21:30:12.8051917+00:00" },
    { code, level: "Info", displayStatus: "VM running" },
  ] } },
});

test("virtual machines are joined with whether each one runs, read from every page of the statuses", async () => {
  const list = `https://management.azure.com/subscriptions/${subscription}/providers/Microsoft.Compute/virtualMachines`;
  const further = `${list}?api-version=2024-11-01&statusOnly=true&%24skiptoken=second`;
  const listed = await run("azure", { operation: "rows.list", view: "virtual-machines", parameters: {}, next: null }, environment, azure(({ url }) => {
    if (url.searchParams.get("statusOnly") !== "true") return { value: [machine("web", "shop"), machine("worker", "shop"), machine("new", "lab")] };
    return url.searchParams.has("$skiptoken")
      ? { value: [status("web", "shop", "PowerState/running")] }
      : { value: [status("worker", "shop", "PowerState/deallocated")], nextLink: further };
  }), shown);
  expect(listed.asked.slice(1).map(({ url }) => url.href)).toEqual([
    `${list}?api-version=2024-11-01`, `${list}?api-version=2024-11-01&statusOnly=true`, further,
  ]);
  expect(listed.asked.slice(1).every(({ headers }) => headers.get("authorization") === "Bearer eyJ0eXAi.test-access-token")).toBe(true);
  expect(listed.result.rows.map((row: { title: string; values: object }) => ({ title: row.title, ...row.values }))).toEqual([
    { title: "web", state: "running", group: "shop", location: "eastus", size: "Standard_A0", created: "2022-01-14T16:43:41Z" },
    { title: "worker", state: "deallocated", group: "shop", location: "eastus", size: "Standard_A0", created: "2022-01-14T16:43:41Z" },
    { title: "new", state: null, group: "lab", location: "eastus", size: "Standard_A0", created: "2022-01-14T16:43:41Z" },
  ]);
  expect(listed.result.rows[0].id).toBe(machine("web", "shop").id);
  expect(listed.result.next).toBeNull();
});

test("a next page anywhere but the same list on Resource Manager, or a tenant that is no ID, is not asked for", async () => {
  const request = { operation: "rows.list", view: "resource-groups", parameters: {} };
  for (const view of ["resource-groups", "virtual-machines"]) {
    for (const next of [
      `https://management.azure.com.example.net/subscriptions/${subscription}/resourcegroups?api-version=2021-04-01`,
      `https://management.azure.com/subscriptions/${subscription}/providers/Microsoft.Authorization/roleAssignments?api-version=2022-04-01`,
    ]) {
      const refused = await run("azure", { ...request, view, next }, environment, azure(() => ({ value: [] })), shown);
      expect(refused.asked).toEqual([]);
      expect(refused.result).toEqual({ operation: "error", code: "invalid_request" });
    }
  }
  const tenant = await run("azure", { ...request, next: null }, { ...environment, AZURE_TENANT_ID: "common/../evil" }, azure(() => ({ value: [] })), shown);
  expect(tenant.asked).toEqual([]);
  expect(tenant.result).toEqual({ operation: "error", code: "unauthorized" });
});

// Subscription of Subscriptions - Get, api-version 2022-12-01, with its example's values:
// https://learn.microsoft.com/rest/api/resources/subscriptions/get
test("the subscription is told by the name Azure gives it", async () => {
  const told = await run("azure", { operation: "rows.list", view: "account", parameters: {}, next: null }, environment,
    azure(() => ({
      id: `/subscriptions/${subscription}`, subscriptionId: subscription, tenantId: environment.AZURE_TENANT_ID,
      displayName: "Example Subscription", state: "Enabled", authorizationSource: "RoleBased",
    })), shown);
  expect(told.asked[1]?.url.href).toBe(`https://management.azure.com/subscriptions/${subscription}?api-version=2022-12-01`);
  expect(told.asked[1]?.headers.get("authorization")).toBe("Bearer eyJ0eXAi.test-access-token");
  expect(told.result.rows).toEqual([{ id: subscription, title: "Subscription Example Subscription", link: null, values: {} }]);
});
