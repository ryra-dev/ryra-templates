import { expect, test } from "bun:test";
import { run } from "../../adapters/test/run.ts";

// A server as https://docs.hetzner.cloud/cloud.spec.json gives one from GET /servers, with that
// document's example values. Its `public_net.ipv4` is null on a server with no public address.
const server = (id: number, name: string, ipv4: string | null) => ({
  id, name, status: "running", created: "2016-01-30T23:55:00Z",
  public_net: {
    ipv4: ipv4 === null ? null : { id: 42, ip: ipv4, blocked: false, dns_ptr: "server01.example.com" },
    ipv6: { id: 42, ip: "2001:db8::/64", blocked: false, dns_ptr: [{ ip: "2001:db8::1", dns_ptr: "server.example.com" }] },
    floating_ips: [478], firewalls: [{ id: 42, status: "applied" }],
  },
  private_net: [],
  server_type: { id: 1, name: "cpx22", description: "CPX22", cores: 2, memory: 4, disk: 80, storage_type: "local", cpu_type: "shared", architecture: "x86", prices: [], locations: [] },
  location: { id: 42, name: "fsn1", description: "Falkenstein DC Park 1", country: "DE", city: "Falkenstein", latitude: 50.47612, longitude: 12.370071, network_zone: "eu-central" },
  image: null, iso: null, rescue_enabled: false, locked: false, backup_window: "22-02",
  outgoing_traffic: 123456, ingoing_traffic: 123456, included_traffic: 654321,
  protection: { delete: false, rebuild: false }, labels: { environment: "prod" }, volumes: [], load_balancers: [],
  primary_disk_size: 50, placement_group: null,
});
const page = (next_page: number | null) => ({
  servers: [server(42, "my-resource", "1.2.3.4"), server(43, "private-worker", null)],
  meta: { pagination: { page: 1, per_page: 50, previous_page: null, next_page, last_page: next_page, total_entries: 51 } },
});

test("servers are read fifty at a time with the project's token, and found by name or address", async () => {
  const environment = { HCLOUD_TOKEN: "private-test-token" };
  const listed = await run("hetzner", { operation: "rows.list", view: "servers", parameters: {}, next: null },
    environment, () => page(2));
  expect(listed.asked[0]?.url.href).toBe("https://api.hetzner.cloud/v1/servers?page=1&per_page=50");
  expect(listed.asked[0]?.headers.get("authorization")).toBe("Bearer private-test-token");
  expect(listed.result.rows).toEqual([
    { id: "42", title: "my-resource", link: null, values: { status: "running", type: "cpx22", location: "Falkenstein", ipv4: "1.2.3.4", created: "2016-01-30T23:55:00Z" } },
    { id: "43", title: "private-worker", link: null, values: { status: "running", type: "cpx22", location: "Falkenstein", ipv4: null, created: "2016-01-30T23:55:00Z" } },
  ]);
  expect(listed.result.next).toBe("2");
  expect(listed.result.total).toBe(51);

  const found = await run("hetzner", { operation: "rows.list", view: "servers", parameters: {}, words: "1.2.3", next: "2" },
    environment, () => page(null));
  expect(found.asked[0]?.url.searchParams.get("page")).toBe("2");
  expect(found.result.rows.map((row: { title: string }) => row.title)).toEqual(["my-resource"]);
  expect(found.result.next).toBeNull();
  expect(found.result.total).toBeUndefined();
});

// A type as GET /server_types gives one in the same document, with its example values but for
// the name, the price and what is being retired.
const type = (id: number, name: string, monthly: string[], deprecation: object | null) => ({
  id, name, description: name.toUpperCase(), cores: 2, memory: 4, disk: 80,
  prices: monthly.map((net, at) => ({
    location: ["fsn1", "hel1"][at], price_hourly: { net: "1.0000", gross: "1.1900" },
    price_monthly: { net, gross: "1.1900" }, included_traffic: 654321, price_per_tb_traffic: { net: "1.0000", gross: "1.1900" },
  })),
  storage_type: "local", cpu_type: "shared", category: "Shared vCPU", architecture: "x86", deprecation,
  locations: [{ id: 42, name: "fsn1", deprecation: null, recommended: false, available: true }],
});

test("a type says what it costs a month where it is cheapest, and one being retired is left out", async () => {
  const listed = await run("hetzner", { operation: "rows.list", view: "server-types", parameters: {}, next: null },
    { HCLOUD_TOKEN: "private-test-token" }, () => ({
      server_types: [
        type(1, "cpx22", ["6.4900", "5.9900"], null),
        type(2, "cx22", ["3.2900"], { unavailable_after: "2023-09-01T00:00:00Z", announced: "2023-06-01T00:00:00Z" }),
      ],
      meta: { pagination: { page: 1, per_page: 50, previous_page: null, next_page: null, last_page: 1, total_entries: 2 } },
    }));
  expect(listed.asked[0]?.url.href).toBe("https://api.hetzner.cloud/v1/server_types?page=1&per_page=50");
  expect(listed.result.rows).toEqual([
    { id: "1", title: "cpx22", link: null, values: { price: 5.99, cores: 2, memory: 4, disk: 80, cpu: "shared", architecture: "x86", locations: ["fsn1", "hel1"] } },
  ]);
});

test("a project is told by the servers made first in it, and one with none by nothing", async () => {
  const environment = { HCLOUD_TOKEN: "private-test-token" };
  const request = { operation: "rows.list", view: "account", parameters: {}, next: null };
  const told = await run("hetzner", request, environment, () => page(null));
  expect(told.asked.map((one) => one.url.href)).toEqual(["https://api.hetzner.cloud/v1/servers?sort=created:asc&per_page=3"]);
  expect(told.result.rows).toEqual([{ id: "project", title: "Project with my-resource, private-worker", link: null, values: {} }]);

  const empty = await run("hetzner", request, environment, () => ({ ...page(null), servers: [] }));
  expect(empty.result.rows).toEqual([]);
});
