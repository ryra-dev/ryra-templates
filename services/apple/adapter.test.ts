import { expect, test } from "bun:test";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { run, type Asked } from "../../adapters/test/run.ts";

// A team key as App Store Connect downloads one: a P-256 private key in a .p8 file.
const pair = generateKeyPairSync("ec", {
  namedCurve: "P-256", privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" },
});
const key = (pem = pair.privateKey) => ({
  APP_STORE_CONNECT_API_KEY_ISSUER_ID: "57246542-96fe-1a63-e053-0824d011072a",
  APP_STORE_CONNECT_API_KEY_KEY_ID: "2X9R4HXF34",
  APP_STORE_CONNECT_API_KEY_KEY: pem,
});
// The issuer and key ID travel in every token, so they are not secrets the answer must lack.
const shown = ["APP_STORE_CONNECT_API_KEY_ISSUER_ID", "APP_STORE_CONNECT_API_KEY_KEY_ID"];

// The token of https://developer.apple.com/documentation/appstoreconnectapi/generating-tokens-for-api-requests
function bearer(asked: Asked | undefined) {
  const [header = "", claims = "", signature = ""] = (asked?.headers.get("authorization") ?? "").replace(/^Bearer /, "").split(".");
  const decoded = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  return {
    header: decoded(header), claims: decoded(claims),
    signed: createVerify("SHA256").update(`${header}.${claims}`)
      .verify({ key: pair.publicKey, dsaEncoding: "ieee-p1363" }, signature, "base64url"),
  };
}

// BundleId and BundleIdsResponse of the App Store Connect API:
// https://developer.apple.com/documentation/appstoreconnectapi/bundleidsresponse
const bundle = (id: string, identifier: string, name: string) => ({
  type: "bundleIds", id, attributes: { name, identifier, platform: "IOS", seedId: "LP664SSLRS" },
  relationships: { profiles: { links: { related: `https://api.appstoreconnect.apple.com/v1/bundleIds/${id}/profiles` } } },
  links: { self: `https://api.appstoreconnect.apple.com/v1/bundleIds/${id}` },
});

test("bundle IDs are listed with a token the team's key signed, a page at a time", async () => {
  const began = Math.floor(Date.now() / 1000);
  const following = "https://api.appstoreconnect.apple.com/v1/bundleIds?cursor=Mg&limit=200&sort=identifier";
  // The key with its line breaks lost, as a single-line field keeps it.
  const listed = await run("apple", { operation: "rows.list", view: "bundle-ids", parameters: {}, next: null },
    key(pair.privateKey.replaceAll("\n", " ")), () => ({
      data: [bundle("7RQ6VB2DKS", "com.example.app", "Example")], links: { self: "https://api.appstoreconnect.apple.com/v1/bundleIds", next: following },
      meta: { paging: { total: 2, limit: 200 } },
    }), shown);
  const [asked] = listed.asked;
  expect(asked?.url.href).toBe("https://api.appstoreconnect.apple.com/v1/bundleIds?limit=200&sort=identifier");
  const sent = bearer(asked);
  expect(sent.signed).toBe(true);
  expect(sent.header).toEqual({ alg: "ES256", kid: "2X9R4HXF34", typ: "JWT" });
  expect(sent.claims).toMatchObject({ iss: "57246542-96fe-1a63-e053-0824d011072a", aud: "appstoreconnect-v1" });
  expect(sent.claims.iat).toBeGreaterThanOrEqual(began - 1);
  expect(sent.claims.exp - sent.claims.iat).toBeLessThanOrEqual(1200);
  expect(listed.result.rows).toEqual([{
    id: "7RQ6VB2DKS", title: "com.example.app", link: null, values: { name: "Example", platform: "ios", prefix: "LP664SSLRS" },
  }]);
  expect(listed.result.next).toBe(following);

  const second = await run("apple", { operation: "rows.list", view: "bundle-ids", parameters: {}, next: following }, key(),
    () => ({ data: [], links: { self: following } }), shown);
  expect(second.asked[0]?.url.href).toBe(following);
  expect(second.result.next).toBeNull();
  const elsewhere = await run("apple", { operation: "rows.list", view: "bundle-ids", parameters: {}, next: "https://example.com/v1/bundleIds" },
    key(), () => ({ data: [] }), shown);
  expect(elsewhere.result).toEqual({ operation: "error", code: "invalid_request" });
  expect(elsewhere.asked).toEqual([]);
});

test("a capability is turned on for the bundle ID with exactly that identifier", async () => {
  // BundleIdCapabilityCreateRequest and BundleIdCapabilityResponse:
  // https://developer.apple.com/documentation/appstoreconnectapi/bundleidcapabilitycreaterequest
  const added = await run("apple", {
    operation: "rows.add", view: "capabilities", parameters: { bundle: "com.example.app" }, title: "push notifications", values: {},
  }, key(), ({ method }) => method === "GET"
    ? { data: [bundle("AAAAAAAAAA", "com.example.app.widget", "Widget"), bundle("7RQ6VB2DKS", "com.example.app", "Example")] }
    : { status: 201, body: { data: { type: "bundleIdCapabilities", id: "7RQ6VB2DKS_PUSH_NOTIFICATIONS", attributes: { capabilityType: "PUSH_NOTIFICATIONS", settings: null } } } },
  shown);
  const [found, made] = added.asked;
  expect(found?.url.searchParams.get("filter[identifier]")).toBe("com.example.app");
  expect(made?.method).toBe("POST");
  expect(made?.url.href).toBe("https://api.appstoreconnect.apple.com/v1/bundleIdCapabilities");
  expect(made?.body).toEqual({ data: {
    type: "bundleIdCapabilities", attributes: { capabilityType: "PUSH_NOTIFICATIONS" },
    relationships: { bundleId: { data: { type: "bundleIds", id: "7RQ6VB2DKS" } } },
  } });
  expect(added.result.row).toEqual({ id: "7RQ6VB2DKS_PUSH_NOTIFICATIONS", title: "push notifications", link: null, values: {} });

  // Listed without `limit`, which Apple answers this one relationship's list with a 400 for.
  const listed = await run("apple", { operation: "rows.list", view: "capabilities", parameters: { bundle: "com.example.app" }, next: null }, key(),
    ({ url }) => url.pathname === "/v1/bundleIds" ? { data: [bundle("7RQ6VB2DKS", "com.example.app", "Example")] }
      : { data: [{ type: "bundleIdCapabilities", id: "7RQ6VB2DKS_IN_APP_PURCHASE", attributes: { settings: null, capabilityType: "IN_APP_PURCHASE" } }] },
    shown);
  expect(listed.asked[1]?.url.href).toBe("https://api.appstoreconnect.apple.com/v1/bundleIds/7RQ6VB2DKS/bundleIdCapabilities");
  expect(listed.result.rows.map((row: { title: string }) => row.title)).toEqual(["in app purchase"]);
});

test("a profile is made for a bundle ID and its certificates, one Apple refuses says so, and one is deleted", async () => {
  // ProfileCreateRequest and ProfileResponse:
  // https://developer.apple.com/documentation/appstoreconnectapi/profilecreaterequest
  const request = {
    operation: "rows.add", view: "profiles", parameters: {}, title: "Example App Store",
    values: { type: "ios app store", bundle: "com.example.app", certificates: ["3KD7Q2M9XA"] },
  };
  const profile = { data: { type: "profiles", id: "9XTL4B7Q2C", attributes: {
    name: "Example App Store", platform: "IOS", profileType: "IOS_APP_STORE", profileState: "ACTIVE", profileContent: "TUlJ",
    uuid: "0f2c4d0e-6c1b-4e0a-9d43-0c6c2f1e7a55", createdDate: "2026-12-14T09:30:00.000+00:00", expirationDate: "2027-12-14T09:30:00.000+00:00",
  } } };
  const found = { data: [bundle("7RQ6VB2DKS", "com.example.app", "Example")] };
  const added = await run("apple", request, key(), ({ method }) => method === "GET" ? found : { status: 201, body: profile }, shown);
  expect(added.asked[1]?.url.href).toBe("https://api.appstoreconnect.apple.com/v1/profiles");
  expect(added.asked[1]?.body).toEqual({ data: {
    type: "profiles", attributes: { name: "Example App Store", profileType: "IOS_APP_STORE" },
    relationships: {
      bundleId: { data: { type: "bundleIds", id: "7RQ6VB2DKS" } },
      certificates: { data: [{ type: "certificates", id: "3KD7Q2M9XA" }] },
    },
  } });
  expect(added.result.row).toEqual({ id: "9XTL4B7Q2C", title: "Example App Store", link: null, values: {
    type: "ios app store", state: "active", bundle: "com.example.app", certificates: ["3KD7Q2M9XA"],
    uuid: "0f2c4d0e-6c1b-4e0a-9d43-0c6c2f1e7a55", created: "2026-12-14T09:30:00Z", expires: "2027-12-14T09:30:00Z",
  } });
  // A name already taken is a conflict, which is the request's fault and not Apple being away.
  const refused = await run("apple", request, key(), ({ method }) => method === "GET" ? found : { status: 409, body: { errors: [] } }, shown);
  expect(refused.result).toEqual({ operation: "error", code: "invalid_request" });

  const removed = await run("apple", { operation: "rows.remove", view: "profiles", parameters: {}, id: "9XTL4B7Q2C" }, key(),
    () => new Response(null, { status: 204 }), shown);
  expect(removed.asked[0]?.method).toBe("DELETE");
  expect(removed.asked[0]?.url.href).toBe("https://api.appstoreconnect.apple.com/v1/profiles/9XTL4B7Q2C");
  expect(removed.result).toEqual({ operation: "rows.remove" });
  // A certificate is revoked rather than deleted, which this view does not offer.
  const kept = await run("apple", { operation: "rows.remove", view: "certificates", parameters: {}, id: "3KD7Q2M9XA" }, key(),
    () => new Response(null, { status: 204 }), shown);
  expect(kept.asked).toEqual([]);
  expect(kept.result).toEqual({ operation: "error", code: "invalid_request" });
});
