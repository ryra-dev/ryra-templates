import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

// Shapes and example values from https://raw.githubusercontent.com/hostinger/api/main/openapi.json:
// VPS.V1.VirtualMachine.VirtualMachineResource, VPS.V1.DataCenter.DataCenterResource and
// Domains.V1.Domain.DomainResource, each list a root array. The data centre has the machine's
// `data_center_id` here, where the document's two examples do not meet.
const machine = {
  id: 17923, firewall_group_id: null, subscription_id: "Azz353Uhl1xC54pR0", data_center_id: 521, plan: "KVM 4",
  hostname: "srv17923.hstgr.cloud", state: "stopping_recovery", actions_lock: "unlocked", cpus: 4, memory: 8192, disk: 51200,
  bandwidth: 1073741824, ns1: "1.1.1.1", ns2: "8.8.8.8",
  ipv4: [{ id: 52347, address: "213.331.273.15", ptr: "something.domain.tld" }], ipv6: null,
  template: { id: 6523, name: "Ubuntu 20.04 LTS", description: "Ubuntu 20.04 LTS", documentation: "https://docs.ubuntu.com" },
  created_at: "2024-09-05T07:25:36.00000Z",
};
const center = { id: 521, name: "phx", location: "us", city: "Phoenix", continent: "North America" };
const domain = {
  id: 13632, domain: "mydomain.tld", type: "domain", status: "active", created_at: "2025-02-27T11:54:22Z",
  expires_at: "2025-03-27T11:54:22Z", verification: null, folders: [],
};
const environment = { HOSTINGER_API_TOKEN: "private-test-token" };

test("servers are read whole, each with the city of its data centre", async () => {
  const listed = await run("hostinger", { operation: "rows.list", view: "servers", parameters: {}, next: null },
    environment, ({ url }) => url.pathname.endsWith("/data-centers") ? [center] : [machine, { ...machine, id: 17924, data_center_id: null, ipv4: null, plan: null }]);
  expect(listed.asked.map(({ url }) => url.href).sort()).toEqual([
    "https://developers.hostinger.com/api/vps/v1/data-centers", "https://developers.hostinger.com/api/vps/v1/virtual-machines",
  ]);
  expect(listed.asked.every(({ headers }) => headers.get("authorization") === "Bearer private-test-token")).toBe(true);
  expect(listed.result.rows).toEqual([
    { id: "17923", title: "srv17923.hstgr.cloud", link: null, values: { state: "stopping recovery", plan: "KVM 4", location: "Phoenix", ipv4: "213.331.273.15", created: "2024-09-05T07:25:36Z" } },
    { id: "17924", title: "srv17923.hstgr.cloud", link: null, values: { state: "stopping recovery", plan: null, location: null, ipv4: null, created: "2024-09-05T07:25:36Z" } },
  ]);
  expect(listed.result.next).toBeNull();
});

test("domains come with their expiry, and a free domain nobody has claimed with no name", async () => {
  const unclaimed = { ...domain, id: 13633, domain: null, type: "free_domain", status: "pending_setup", expires_at: null };
  const listed = await run("hostinger", { operation: "rows.list", view: "domains", parameters: {}, next: null },
    environment, () => [domain, unclaimed]);
  expect(listed.asked[0]?.url.href).toBe("https://developers.hostinger.com/api/domains/v1/portfolio");
  expect(listed.result.rows).toEqual([
    { id: "13632", title: "mydomain.tld", link: null, values: { status: "active", type: "domain", expires: "2025-03-27T11:54:22Z", created: "2025-02-27T11:54:22Z" } },
    { id: "13633", title: "Not claimed yet", link: null, values: { status: "pending setup", type: "free domain", expires: null, created: "2025-02-27T11:54:22Z" } },
  ]);
});

test("an account is told by the domains it has held longest, then by its machines, then by nothing", async () => {
  const request = { operation: "rows.list", view: "account", parameters: {}, next: null };
  const older = { ...domain, id: 13631, domain: "first.tld", created_at: "2024-01-05T09:00:00Z" };
  const unclaimed = { ...domain, id: 13633, domain: null, created_at: "2023-01-01T00:00:00Z" };
  const told = await run("hostinger", request, environment, () => [domain, unclaimed, older]);
  expect(told.asked.map(({ url }) => url.pathname)).toEqual(["/api/domains/v1/portfolio"]);
  expect(told.result.rows).toEqual([{ id: "account", title: "Account with first.tld, mydomain.tld", link: null, values: {} }]);

  const machines = await run("hostinger", request, environment, ({ url }) => url.pathname.endsWith("/portfolio") ? [] : [machine]);
  expect(machines.result.rows).toEqual([{ id: "account", title: "Account with srv17923.hstgr.cloud", link: null, values: {} }]);
  const empty = await run("hostinger", request, environment, () => []);
  expect(empty.result.rows).toEqual([]);
});
