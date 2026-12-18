import { expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { run, type Asked } from "../../adapters/test/run.ts";

// A service account's key file, as services/gcp reads one; the exchange is tested there.
const pair = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const key = { SUPPLY_JSON_KEY_DATA: JSON.stringify({
  type: "service_account", private_key_id: "0123456789abcdef", private_key: pair.privateKey,
  client_email: "ryra@example-123.iam.gserviceaccount.com", token_uri: "https://oauth2.googleapis.com/token",
}) };
const granted = { access_token: "ya29.test-access-token", token_type: "Bearer", expires_in: 3599 };
const edits = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/com.example.app/edits";
// AppEdit of https://developers.google.com/android-publisher/api-ref/rest/v3/edits
const opened = { id: "0123456789", expiryTimeSeconds: "1765710000" };
const play = (answer: (asked: Asked) => unknown) => (asked: Asked) =>
  asked.url.host === "oauth2.googleapis.com" ? granted
    : asked.method === "DELETE" ? new Response(null, { status: 204 })
    : asked.url.href === edits || asked.url.href.endsWith(":commit") ? opened : answer(asked);
const calls = (asked: Asked[]) => asked.slice(1).map((one) => `${one.method} ${one.url.href.replace(edits, "")}`);

test("releases are read by track inside an edit that is thrown away", async () => {
  // TracksListResponse of https://developers.google.com/android-publisher/api-ref/rest/v3/edits.tracks
  const listed = await run("google-play", { operation: "rows.list", view: "releases", parameters: { package: "com.example.app" }, next: null }, key,
    play(() => ({ kind: "androidpublisher#tracksListResponse", tracks: [
      { track: "production", releases: [{ name: "1.4.0", versionCodes: ["41"], status: "inProgress", userFraction: 0.2, releaseNotes: [{ language: "en-US", text: "Faster" }] }] },
      { track: "internal", releases: [{ name: "1.5.0", versionCodes: ["42", "43"], status: "completed" }] },
      { track: "beta" },
    ] })));
  expect(listed.asked[0]?.body).toContain("grant_type=");
  expect(calls(listed.asked)).toEqual(["POST ", "GET /0123456789/tracks", "DELETE /0123456789"]);
  expect(listed.asked[2]?.headers.get("authorization")).toBe("Bearer ya29.test-access-token");
  expect(listed.result.rows).toEqual([
    { id: "production/41", title: "1.4.0", link: null, values: { track: "production", status: "in progress", versions: ["41"], rollout: 0.2 } },
    { id: "internal/42,43", title: "1.5.0", link: null, values: { track: "internal", status: "completed", versions: ["42", "43"], rollout: null } },
  ]);
});

test("the account is read by exchanging the key, and a key Google refuses is unauthorized", async () => {
  const request = { operation: "rows.list", view: "account", parameters: {}, next: null };
  const read = await run("google-play", request, key, play(() => ({})));
  expect(read.asked.map((one) => one.url.host)).toEqual(["oauth2.googleapis.com"]);
  expect(read.result.rows).toEqual([{
    id: "ryra@example-123.iam.gserviceaccount.com", title: "ryra@example-123.iam.gserviceaccount.com", link: null, values: { project: "example-123" },
  }]);
  const refused = await run("google-play", request, key, () => ({ status: 400, body: { error: "invalid_grant" } }));
  expect(refused.result).toEqual({ operation: "error", code: "unauthorized" });
});

test("a listing's texts are changed and committed, and nothing is committed when Play refuses them", async () => {
  // Listing of https://developers.google.com/android-publisher/api-ref/rest/v3/edits.listings
  const request = {
    operation: "rows.add", view: "listings", parameters: { package: "com.example.app" }, title: "en-US", values: { short: "Your machines, from anywhere" },
  };
  const changed = await run("google-play", request, key,
    play(() => ({ language: "en-US", title: "Example", shortDescription: "Your machines, from anywhere", fullDescription: "All of it." })));
  expect(calls(changed.asked)).toEqual(["POST ", "PATCH /0123456789/listings/en-US", "POST /0123456789:commit"]);
  expect(changed.asked[2]?.body).toEqual({ language: "en-US", shortDescription: "Your machines, from anywhere" });
  expect(changed.result.row).toEqual({
    id: "en-US", title: "en-US", link: null, values: { name: "Example", short: "Your machines, from anywhere", full: "All of it." },
  });
  const refused = await run("google-play", request, key, play(() => ({ status: 400, body: { error: { code: 400 } } })));
  expect(calls(refused.asked)).toEqual(["POST ", "PATCH /0123456789/listings/en-US", "DELETE /0123456789"]);
  expect(refused.result).toEqual({ operation: "error", code: "invalid_request" });
});
