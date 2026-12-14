import { AdapterError, credential, serve, z, type Column, type Row } from "../../adapters/src/index.ts";
import { serviceAccount } from "../../adapters/src/auth.ts";
import { json } from "../../adapters/src/http.ts";

const SCOPES = "https://www.googleapis.com/auth/firebase.readonly https://www.googleapis.com/auth/cloud-platform.read-only";
const PAGE = 100;

// The project is the one the key belongs to, which the key file names.
function project(): string {
  let id: unknown;
  try { id = JSON.parse(credential("FIREBASE_SERVICE_ACCOUNT")).project_id; } catch { throw new AdapterError("unauthorized"); }
  if (typeof id !== "string" || !/^[a-z0-9-]{4,40}$/.test(id)) throw new AdapterError("unauthorized");
  return id;
}

// AndroidApp, IosApp and WebApp of the Firebase Management API share these; each names what it
// is installed as in a field of its own.
const App = z.object({
  appId: z.string().min(1),
  displayName: z.string().optional(),
  state: z.string().optional(),
  packageName: z.string().optional(),
  bundleId: z.string().optional(),
  appUrls: z.array(z.string()).optional(),
});
const Apps = z.object({ apps: z.array(App).optional(), nextPageToken: z.string().optional() });
// The three lists one after another, each a page at a time.
const platforms = [["android", "androidApps"], ["ios", "iosApps"], ["web", "webApps"]] as const;
const Next = z.object({ platform: z.number().int().min(0).max(platforms.length - 1), token: z.string().max(4096).nullable() });

const columns: Column[] = [
  { key: "platform", label: "Platform", kind: { choice: platforms.map(([name]) => name) } },
  { key: "identifier", label: "Package or bundle ID", kind: "text" },
  { key: "app", label: "App ID", kind: "text" },
  { key: "project", label: "Project", kind: "text" },
  { key: "sender", label: "Sender ID", kind: "text" },
];

await serve({
  "rows.list": async ({ view, next }) => {
    if (view !== "apps") throw new AdapterError("invalid_request");
    let at = { platform: 0, token: null as string | null };
    if (next !== null) {
      const read = Next.safeParse((() => { try { return JSON.parse(next); } catch { return null; } })());
      if (!read.success) throw new AdapterError("invalid_request");
      at = read.data;
    }
    const id = project();
    const [name, list] = platforms[at.platform]!;
    const url = new URL(`https://firebase.googleapis.com/v1beta1/projects/${id}/${list}`);
    url.searchParams.set("pageSize", String(PAGE));
    if (at.token !== null) url.searchParams.set("pageToken", at.token);
    const listed = await json(url, await serviceAccount(credential("FIREBASE_SERVICE_ACCOUNT"), SCOPES), Apps);
    const rows = (listed.apps ?? []).map((one): Row => ({
      id: one.appId,
      title: one.displayName || one.packageName || one.bundleId || one.appId,
      link: `https://console.firebase.google.com/project/${id}/settings/general`,
      values: {
        platform: name,
        identifier: one.packageName ?? one.bundleId ?? one.appUrls?.[0] ?? null,
        app: one.appId,
        project: id,
        // An app ID is 1:SENDER:platform:hash, and the sender is the project's number.
        sender: one.appId.split(":")[1] ?? null,
      },
    }));
    const following = listed.nextPageToken ? { platform: at.platform, token: listed.nextPageToken }
      : at.platform + 1 < platforms.length ? { platform: at.platform + 1, token: null } : null;
    return { operation: "rows.list", columns, rows, next: following ? JSON.stringify(following) : null };
  },
});
