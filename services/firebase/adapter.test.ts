import { expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { run, type Asked } from "../../adapters/test/run.ts";

// A service account's key file, as services/gcp reads one; the exchange is tested there.
const pair = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const key = { FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
  type: "service_account", project_id: "example-app", private_key_id: "0123456789abcdef", private_key: pair.privateKey,
  client_email: "firebase-adminsdk-abc12@example-app.iam.gserviceaccount.com", token_uri: "https://oauth2.googleapis.com/token",
}) };
const granted = { access_token: "ya29.test-access-token", token_type: "Bearer", expires_in: 3599 };
const firebase = (api: (asked: Asked) => unknown) => (asked: Asked) => asked.url.host === "oauth2.googleapis.com" ? granted : api(asked);

test("the key's own project is read list by list, Android then iOS then web", async () => {
  // AndroidApp and ListAndroidAppsResponse of the Firebase Management API:
  // https://firebase.google.com/docs/reference/firebase-management/rest/v1beta1/projects.androidApps
  const android = await run("firebase", { operation: "rows.list", view: "apps", parameters: {}, next: null }, key, firebase(() => ({ apps: [{
    name: "projects/example-app/androidApps/1:996684186007:android:4ebe87b19fec80d86044d2", appId: "1:996684186007:android:4ebe87b19fec80d86044d2",
    displayName: "Example", projectId: "example-app", packageName: "com.example.app", state: "ACTIVE",
  }] })));
  expect(android.asked[1]?.url.href).toBe("https://firebase.googleapis.com/v1beta1/projects/example-app/androidApps?pageSize=100");
  expect(android.asked[1]?.headers.get("authorization")).toBe("Bearer ya29.test-access-token");
  expect(android.result.rows).toEqual([{
    id: "1:996684186007:android:4ebe87b19fec80d86044d2", title: "Example", link: "https://console.firebase.google.com/project/example-app/settings/general",
    values: { platform: "android", identifier: "com.example.app", app: "1:996684186007:android:4ebe87b19fec80d86044d2", project: "example-app", sender: "996684186007" },
  }]);
  // IosApp of .../projects.iosApps, on a list with a second page.
  const ios = await run("firebase", { operation: "rows.list", view: "apps", parameters: {}, next: android.result.next }, key, firebase(() => ({
    apps: [{ appId: "1:996684186007:ios:0a1b2c3d4e5f67890", bundleId: "com.example.ios", projectId: "example-app" }], nextPageToken: "more",
  })));
  expect(ios.asked[1]?.url.pathname).toBe("/v1beta1/projects/example-app/iosApps");
  expect(ios.result.rows[0]).toMatchObject({ title: "com.example.ios", values: { platform: "ios", identifier: "com.example.ios" } });
  const rest = await run("firebase", { operation: "rows.list", view: "apps", parameters: {}, next: ios.result.next }, key, firebase(() => ({})));
  expect(rest.asked[1]?.url.href).toBe("https://firebase.googleapis.com/v1beta1/projects/example-app/iosApps?pageSize=100&pageToken=more");
  const web = await run("firebase", { operation: "rows.list", view: "apps", parameters: {}, next: rest.result.next }, key, firebase(() => ({})));
  expect(web.asked[1]?.url.pathname).toBe("/v1beta1/projects/example-app/webApps");
  expect(web.result.next).toBeNull();
});
