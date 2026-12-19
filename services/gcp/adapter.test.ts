import { expect, test } from "bun:test";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { run, type Asked } from "../../adapters/test/run.ts";

// A key file as Google downloads one for a service account, its fields those of
// https://cloud.google.com/iam/docs/keys-create-delete, with a key made here for the test.
const pair = generateKeyPairSync("rsa", {
  modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" },
});
const key = (token_uri = "https://oauth2.googleapis.com/token") => JSON.stringify({
  type: "service_account", project_id: "tokyo-rain-123", private_key_id: "0123456789abcdef0123456789abcdef01234567",
  private_key: pair.privateKey, client_email: "ryra@tokyo-rain-123.iam.gserviceaccount.com", client_id: "123456789012345678901",
  auth_uri: "https://accounts.google.com/o/oauth2/auth", token_uri,
  auth_provider_x509_cert_url: "https://www.googleapis.com/oauth2/v1/certs",
  client_x509_cert_url: "https://www.googleapis.com/robot/v1/metadata/x509/ryra%40tokyo-rain-123.iam.gserviceaccount.com",
  universe_domain: "googleapis.com",
}, null, 2);
// The token exchange of https://developers.google.com/identity/protocols/oauth2/service-account
const granted = { access_token: "ya29.test-access-token", scope: "https://www.googleapis.com/auth/compute.readonly", token_type: "Bearer", expires_in: 3599 };
const google = (api: unknown) => ({ url }: Asked) => url.host === "oauth2.googleapis.com" ? granted : api;

// What the exchange was sent: a form with an assertion in three parts, signed by the key.
function assertion(asked: Asked | undefined) {
  const form = new URLSearchParams(String(asked?.body));
  const [header = "", claims = "", signature = ""] = (form.get("assertion") ?? "").split(".");
  const decoded = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  return {
    grant: form.get("grant_type"), header: decoded(header), claims: decoded(claims),
    signed: createVerify("RSA-SHA256").update(`${header}.${claims}`).verify(pair.publicKey, signature, "base64url"),
  };
}

// Project and SearchProjectsResponse of Resource Manager v3, with the examples its discovery
// document gives: https://cloudresourcemanager.googleapis.com/$discovery/rest?version=v3
const project = {
  name: "projects/415104041262", parent: "folders/876", projectId: "tokyo-rain-123", state: "ACTIVE", displayName: "My Project",
  createTime: "2026-03-01T10:00:00.123Z", updateTime: "2026-03-02T10:00:00.123Z", etag: "W/\"a1b2\"", labels: { color: "red" },
};

test("projects are searched as the service account, with an assertion its key signed", async () => {
  const began = Math.floor(Date.now() / 1000);
  const listed = await run("gcp", { operation: "rows.list", view: "projects", parameters: {}, words: "tokyo proj", next: "page-2" },
    { GOOGLE_CREDENTIALS: key() },
    google({ projects: [project, { ...project, name: "projects/415104041263", projectId: "howl-456", displayName: "Howl", state: "DELETE_REQUESTED" }], nextPageToken: "page-3" }));
  const [exchange, search] = listed.asked;
  expect(exchange?.method).toBe("POST");
  expect(exchange?.url.href).toBe("https://oauth2.googleapis.com/token");
  const sent = assertion(exchange);
  expect(sent.grant).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
  expect(sent.signed).toBe(true);
  expect(sent.header).toEqual({ alg: "RS256", typ: "JWT", kid: "0123456789abcdef0123456789abcdef01234567" });
  expect(sent.claims).toMatchObject({
    iss: "ryra@tokyo-rain-123.iam.gserviceaccount.com", aud: "https://oauth2.googleapis.com/token",
    scope: "https://www.googleapis.com/auth/cloud-platform.read-only https://www.googleapis.com/auth/compute.readonly",
  });
  expect(sent.claims.iat).toBeGreaterThanOrEqual(began - 1);
  expect(sent.claims.exp - sent.claims.iat).toBe(3600);
  expect(search?.url.href).toBe("https://cloudresourcemanager.googleapis.com/v3/projects:search?pageSize=100&pageToken=page-2");
  expect(search?.headers.get("authorization")).toBe("Bearer ya29.test-access-token");
  expect(listed.result.rows).toEqual([{
    id: "projects/415104041262", title: "tokyo-rain-123", link: null,
    values: { name: "My Project", state: "active", parent: "folders/876", created: "2026-03-01T10:00:00Z" },
  }]);
  expect(listed.result.next).toBe("page-3");
});

// InstanceAggregatedList, InstancesScopedList, Instance, NetworkInterface and AccessConfig of
// Compute Engine v1: https://compute.googleapis.com/$discovery/rest?version=v1
const instance = {
  kind: "compute#instance", id: "4567890123456789012", name: "web-1", status: "RUNNING",
  creationTimestamp: "2026-01-15T08:30:00.000-08:00",
  zone: "https://www.googleapis.com/compute/v1/projects/tokyo-rain-123/zones/us-central1-f",
  machineType: "https://www.googleapis.com/compute/v1/projects/tokyo-rain-123/zones/us-central1-f/machineTypes/n1-standard-1",
  networkInterfaces: [{
    kind: "compute#networkInterface", name: "nic0", networkIP: "10.128.0.2", stackType: "IPV4_ONLY",
    accessConfigs: [{ kind: "compute#accessConfig", type: "ONE_TO_ONE_NAT", name: "External NAT", natIP: "203.0.113.7", networkTier: "PREMIUM" }],
  }],
  selfLink: "https://www.googleapis.com/compute/v1/projects/tokyo-rain-123/zones/us-central1-f/instances/web-1",
};

test("a project's instances are read from every zone, with and without an external address", async () => {
  const internal = {
    ...instance, id: "4567890123456789013", name: "worker-1", status: "PENDING_STOP",
    zone: "https://www.googleapis.com/compute/v1/projects/tokyo-rain-123/zones/europe-north1-a",
    machineType: "https://www.googleapis.com/compute/v1/projects/tokyo-rain-123/zones/europe-north1-a/machineTypes/e2-medium",
    networkInterfaces: [{ kind: "compute#networkInterface", name: "nic0", networkIP: "10.166.0.5", stackType: "IPV4_ONLY" }],
  };
  const listed = await run("gcp", { operation: "rows.list", view: "instances", parameters: { project: "tokyo-rain-123" }, next: null },
    { GOOGLE_CREDENTIALS: key() }, google({
      kind: "compute#instanceAggregatedList", id: "projects/tokyo-rain-123/aggregated/instances",
      items: {
        "zones/us-central1-f": { instances: [instance] },
        "zones/europe-north1-a": { instances: [internal] },
        "zones/us-central1-a": { warning: { code: "NO_RESULTS_ON_PAGE", message: "There are no results for scope 'zones/us-central1-a' on this page.", data: [{ key: "scope", value: "zones/us-central1-a" }] } },
      },
      selfLink: "https://www.googleapis.com/compute/v1/projects/tokyo-rain-123/aggregated/instances",
    }));
  expect(listed.asked[1]?.url.href).toBe("https://compute.googleapis.com/compute/v1/projects/tokyo-rain-123/aggregated/instances?maxResults=50");
  expect(listed.asked[1]?.headers.get("authorization")).toBe("Bearer ya29.test-access-token");
  expect(listed.result.rows).toEqual([
    { id: "4567890123456789012", title: "web-1", link: null, values: { status: "running", type: "n1-standard-1", zone: "us-central1-f", address: "203.0.113.7", internal: "10.128.0.2", created: "2026-01-15T16:30:00Z" } },
    { id: "4567890123456789013", title: "worker-1", link: null, values: { status: "pending stop", type: "e2-medium", zone: "europe-north1-a", address: null, internal: "10.166.0.5", created: "2026-01-15T16:30:00Z" } },
  ]);
  expect(listed.result.next).toBeNull();
});

test("a key that would be exchanged anywhere but Google, or is no key, asks nobody", async () => {
  const request = { operation: "rows.list", view: "projects", parameters: {}, next: null };
  for (const credentials of [key("https://oauth2.googleapis.com.example.net/token"), key("http://oauth2.googleapis.com/token"), "not a key file"]) {
    const refused = await run("gcp", request, { GOOGLE_CREDENTIALS: credentials }, () => granted);
    expect(refused.asked).toEqual([]);
    expect(refused.result).toEqual({ operation: "error", code: "unauthorized" });
  }
  const path = await run("gcp", { ...request, view: "instances", parameters: { project: "../../other" } }, { GOOGLE_CREDENTIALS: key() }, () => granted);
  expect(path.asked).toEqual([]);
  expect(path.result).toEqual({ operation: "error", code: "invalid_request" });
});

test("the key itself says which project it is of, and nothing is asked for it", async () => {
  const told = await run("gcp", { operation: "rows.list", view: "account", parameters: {}, next: null },
    { GOOGLE_CREDENTIALS: key() }, google({}));
  expect(told.asked).toEqual([]);
  expect(told.result.rows).toEqual([{ id: "tokyo-rain-123", title: "Project tokyo-rain-123", link: null, values: {} }]);
});
