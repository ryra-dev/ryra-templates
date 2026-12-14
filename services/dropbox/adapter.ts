import { z, AdapterError, credential, MAX_DOWNLOAD, serve, type File, type FileId } from "../../adapters/src/index.ts";
import { authorize, post, required, serveAuth, type Authorization } from "../../adapters/src/auth.ts";
import { bytes, get, httpsHost, send } from "../../adapters/src/http.ts";

const API = "https://api.dropboxapi.com/";
// Dropbox takes only a redirect address registered with the app, so the sign-in listens on one
// port rather than any free one: the port Cloudflare's does, with its own path.
const RETURN = { port: 8977, host: "localhost", path: "/oauth/dropbox/callback" } as const;

const Entry = z.discriminatedUnion(".tag", [
  z.object({ ".tag": z.literal("file"), id: z.string(), name: z.string(), path_display: z.string().optional(), size: z.number().int().nonnegative(), is_downloadable: z.boolean().optional() }),
  z.object({ ".tag": z.literal("folder"), id: z.string(), name: z.string(), path_display: z.string().optional() }),
  z.object({ ".tag": z.literal("deleted"), name: z.string() }),
]);
const Listing = z.object({ entries: z.array(Entry), cursor: z.string(), has_more: z.boolean() });
const Account = z.object({ account_id: z.string().min(1), email: z.string().min(1) });
const Tokens = z.object({
  access_token: z.string().min(1), token_type: z.string(), expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1).optional(), scope: z.string().optional(), account_id: z.string().optional(),
});
const Saved = z.object({ client_id: z.string().min(1), scopes: z.string().min(1), refresh_token: z.string().min(1), account_id: z.string().min(1) });

const token = () => credential("DROPBOX_ACCESS_TOKEN");

function item(id: FileId): string {
  if (id.drive || !/^id:[A-Za-z0-9_-]{1,256}$/.test(id.item)) throw new AdapterError("invalid_request");
  return id.item;
}

// Where Dropbox's own site shows it: a folder at its path, a file previewed in its folder.
function web(path: string | undefined, folder: boolean): string {
  if (!path) return "";
  const at = (value: string) => `https://www.dropbox.com/home${value.split("/").map(encodeURIComponent).join("/")}`;
  if (folder) return at(path);
  const cut = path.lastIndexOf("/");
  return `${at(path.slice(0, cut))}?preview=${encodeURIComponent(path.slice(cut + 1))}`;
}

function file(entry: z.infer<typeof Entry>): File[] {
  if (entry[".tag"] === "deleted") return [];
  const folder = entry[".tag"] === "folder";
  return [{
    id: { drive: "", item: entry.id }, name: entry.name, kind: folder ? "folder" : "file",
    size: folder ? 0 : entry.size, mime: null, source_url: web(entry.path_display, folder),
  }];
}

async function files(): Promise<void> {
  await serve({
    "files.list": async ({ location, next }) => {
      if (location.kind === "site") throw new AdapterError("invalid_request");
      const page = next
        ? await send(new URL("2/files/list_folder/continue", API), token(), { cursor: next }, Listing)
        : await send(new URL("2/files/list_folder", API), token(), { path: location.kind === "root" ? "" : item(location.id), limit: 100 }, Listing);
      return { operation: "files.list", files: page.entries.flatMap(file), next: page.has_more ? page.cursor : null };
    },
    // A temporary link carries no credential, so the download is asked of it with none.
    "files.download": async ({ id }) => {
      const found = await send(new URL("2/files/get_temporary_link", API), token(), { path: item(id) },
        z.object({ metadata: Entry, link: z.string() }));
      const [selected] = file(found.metadata);
      if (!selected || selected.kind !== "file" || selected.id.item !== id.item) throw new AdapterError("invalid_response");
      if (selected.size > MAX_DOWNLOAD) throw new AdapterError("too_large");
      const content = (host: string) => host === "content.dropboxapi.com" || host.endsWith(".dropboxusercontent.com");
      if (!httpsHost(found.link, content)) throw new AdapterError("invalid_response");
      let response = await get(new URL(found.link));
      for (let redirects = 0; response.status >= 300 && response.status < 400; redirects++) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (redirects >= 3 || !location || !httpsHost(location, content)) throw new AdapterError("invalid_response");
        response = await get(new URL(location));
      }
      return { operation: "files.download", name: selected.name, mime: null, source_url: selected.source_url, data: (await bytes(response, MAX_DOWNLOAD)).toString("base64") };
    },
  });
}

// A grant answers with the scopes Dropbox granted, which must be exactly those asked for; a
// refresh may leave them out, keeping the grant's.
async function exchange(client_id: string, scopes: string, form: Record<string, string>) {
  const tokens = await post(new URL("oauth2/token", API).href, new URLSearchParams({ client_id, ...form }), Tokens);
  if (tokens.token_type.toLowerCase() !== "bearer") throw new AdapterError("invalid_response");
  if (tokens.scope === undefined && form.grant_type === "refresh_token") return tokens;
  const wanted = new Set(scopes.split(/\s+/));
  const got = new Set((tokens.scope ?? "").split(/\s+/).filter(Boolean));
  if (got.size !== wanted.size || [...wanted].some((scope) => !got.has(scope))) throw new AdapterError("denied");
  return tokens;
}

// An account route takes no arguments and is a POST with no body.
async function account(access_token: string): Promise<z.infer<typeof Account>> {
  let response: Response;
  try {
    response = await fetch(new URL("2/users/get_current_account", API), {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${access_token}` },
    });
  } catch { throw new AdapterError("unavailable"); }
  if (!response.ok) { await response.body?.cancel(); throw new AdapterError("unauthorized"); }
  const found = Account.safeParse(JSON.parse((await bytes(response, 65536)).toString("utf8")));
  if (!found.success) throw new AdapterError("invalid_response");
  return found.data;
}

const connected = (tokens: z.infer<typeof Tokens>, email: string, saved: z.infer<typeof Saved>): Authorization => ({
  fields: { access_token: tokens.access_token, account: email }, state: saved,
  expires_at: Math.floor(Date.now() / 1000) + tokens.expires_in,
});

async function signIn(): Promise<void> {
  await serveAuth({
    async login(configuration) {
      const client_id = required(configuration, "client_id");
      const scopes = required(configuration, "scopes").split(/\s+/).filter(Boolean).join(" ");
      const url = new URL("https://www.dropbox.com/oauth2/authorize");
      url.search = new URLSearchParams({ client_id, response_type: "code", token_access_type: "offline", scope: scopes }).toString();
      return authorize(url, async ({ code, verifier, redirect }) => {
        const tokens = await exchange(client_id, scopes, { grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect });
        if (!tokens.refresh_token) throw new AdapterError("unauthorized");
        const who = await account(tokens.access_token);
        return connected(tokens, who.email, { client_id, scopes, refresh_token: tokens.refresh_token, account_id: who.account_id });
      }, RETURN);
    },
    async refresh(state) {
      const saved = Saved.safeParse(state);
      if (!saved.success) throw new AdapterError("invalid_request");
      const { client_id, scopes, refresh_token } = saved.data;
      const tokens = await exchange(client_id, scopes, { grant_type: "refresh_token", refresh_token });
      const who = await account(tokens.access_token);
      if (who.account_id !== saved.data.account_id) throw new AdapterError("denied");
      return connected(tokens, who.email, saved.data);
    },
  });
}

await (process.argv[2] === "auth" ? signIn() : files());
