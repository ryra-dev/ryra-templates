# Services and connections

Services for Ryra, including external accounts and applications you can deploy.
Deployable services use names like `ryra/forgejo`.

Service definitions and operational notes live beside each service.
For Gmail access through a saved connection, see the [Google guide](google/README.md).

## Tags

An entry's `meta.tags` lists what somebody finds it under in Ryra's lists, which a row of
tags narrows. Ryra's own entries use `ai`, `cloud`, `communication`, `design`,
`development`, `finance`, `health`, `network`, `productivity`, `programs`, `sales` and `servers`. An
entry is listed under its first tag; one that is only a program, with nothing to sign in to or
set, has `programs` first. Give an entry a
second tag only where somebody would look for it there too, as Cloudflare is under `network` and
`cloud`. `servers` is for a provider that holds servers: Ryra's setup offers to connect those, and
shows the first of the entry's view templates that asks nothing once it is connected. An adapter
view named `server-types` says the entry can make a server: each row is a type a new one can be
made as, by its name, and its first view template is read in the order it sorts them, so sort it
by price for the cheapest to come first. That view is never the one shown on connecting. Another repository may write its own words, which Ryra shows capitalised.

An adapter view named `account` says which account a connection's credentials reach. It takes
no parameters and answers one row, whose title is what the provider calls that account, said
whole: `Project acme`, `Account acme (123456789012)`, `Subscription Pay-As-You-Go`. Ryra asks it
once, when the credentials are checked, keeps the title with them and shows it wherever the
connected account is listed. Where the provider names nothing to the credentials, as Hetzner
names no project to a token, answer with what stays true of where they point, such as the
oldest things there by name, and with no row rather than something that will stop being true.

## Organizations that help

An organization that helps others with their work, by building, running or advising, is an entry
here like any other, with one key more: `meta.help`, which says how to reach it. Ryra lists it
among the accounts, under Help, and shows its channels where an account has its sign-in. Its
first tag is `help`, and the tags after it say what it delivers. How it charges, by the hour,
at a fixed price or by the month, is words in its description.

```nix
{
  meta = {
    title = "Acme";
    summary = "Sets up and runs your bookkeeping with agents";
    description = builtins.readFile ./README.md;
    tags = [ "help" "finance" ];
    url = "https://acme.example";
    help = {
      channels = {
        email = "hello@acme.example";
        website = "https://acme.example/contact";
      };
      repository = "acme=github:acme/ryra-templates";
    };
  };
}
```

`channels` names at least one. Ryra opens `email` (an address), `website` (an `https://`
address), `x` (a name there), `signal` (a number as `+4712345678`, or a `https://signal.me`
link) and `whatsapp` (a number as `+4712345678`) on the person's own device, and sends nothing
itself. Any other name is shown as text with its value, as `matrix = "@acme:acme.example"`.
`repository` is optional: the organization's own repository of apps, views and machine
templates, as `ryra org catalog add` takes it, which Ryra offers to add.

Such an entry is reached, never installed or signed in to, so it has no `module`, `package`,
`auth` or `adapters`: `.#validate` refuses them beside `help`, and Ryra leaves out an entry
from any repository that has them. Its people get into an organization only by that
organization inviting each of them by address.

## Authentication

An entry's optional `meta.auth` declares its login choices alongside its other
metadata. The flake's `index.services` exposes everything as JSON without building a NixOS
system. It derives `deployable` from the presence of `module`; external services
need no module or `optionRoot`. Google and Microsoft demonstrate OAuth definitions.
An entry with `package` can be installed on a machine without signing in. The
service module adds that package alongside any deployment module. `package` is
for an adapter Ryra itself runs: it is built for every platform Ryra is and
`lib.withServices` puts it on Ryra's PATH. An application a machine runs, such as
Blender, is a `module` that adds it to `environment.systemPackages`. Personal
credential delivery and shared service bindings are separate declaration choices.

```nix
{
  meta = {
    title = "My app";
    summary = "Read my documents";
    tags = [ "productivity" ];
    auth.my-app = {
      label = "My app";
      why = "Read my documents";
      connect = {
        kind = "token";
        page = "https://app.example/account/keys";
        scopes = "Documents: read";
        fields = [ "token" ];
      };
      environment.MY_APP_TOKEN = "token";
    };
  };
}
```

Authentication IDs are unique across the index. Additional repositories have a
namespace: `acme`'s `my-app` becomes `acme.my-app`. `connect.kind` supports `oauth2`
(authorization code with PKCE and refresh), `token` (API keys or bearer tokens),
and `local` (an executable login command and captured credential file).
A token connection's `optional` names what may be given beside its `fields` and left
out, as `voice-server`'s key is.
OAuth profiles declare endpoints, an authenticated identity read and permission
choices. Use `settings` for publisher registration values; user credentials never
belong in metadata or the Nix store. Optional `driver` executables implement other
authentication protocols through typed login and refresh requests. The
[Bun/TypeScript SDK](../adapters/README.md) provides Zod schemas and examples.

`lib.withServices { inherit pkgs; package = ryra; index = myRegistry.index; }`
packages one index for both `ryra catalog` and `ryra integrations`.
The equivalent without a wrapper is `RYRA_CATALOG_INDEX=/path/to/index.json`.
The desktop Services page and `ryra catalog --org ORG` read the same organization
repository list. Add repositories without replacing the existing ones:

```sh
ryra org catalog add ORG acme=github:acme/ryra-templates
ryra org catalog add ORG partner=git+https://forge.example/partner/ryra-templates.git
```

All configured repositories are used together, alongside the default
`github:ryra-dev/ryra-templates`. Their namespaces keep identically named services
and accounts separate. Fetched metadata is cached at its Git revision;
`ryra catalog --org ORG --refresh` updates it. There is no separate connection catalog.

Each repository publishes `catalog.json` at the root of its flake. Generate
it from the Nix definitions with `nix eval --json .#index > catalog.json` and
commit it with them. This repository uses `bash scripts/catalog.sh` to
generate it and `bash scripts/catalog.sh --check` to check it. Consumers read
the generated metadata without Nix, including on Windows. Local folders need no
additional tool; remote Git repositories use Git and its configured credentials.
GitHub references, Git URLs and their `ref`, `rev` and `dir` selections are supported.
Never put user credentials in the published index. Nix still builds packages and
deploys NixOS modules; connecting a metadata-only OAuth or token integration does
not require either.

Connections with environment bindings support Ryra's reviewed
`--connection SERVICE=CONNECTION_ID` binding, private systemd credentials and
persistent refresh state. The service
runs `ryra integrations run ID --credentials "$RYRA_CONNECTION_CREDENTIALS"
--state "$RYRA_CONNECTION_STATE" -- COMMAND`. Executable authentication adapters
use that same storage and restart path, keeping opaque refresh state out of the
consumer's environment. They own protocol validation, account identity and grant
checks. Token connections can declare an optional `verify` request: a fixed HTTPS
`url`, `headers` using `{credential_field}` placeholders, and JSON pointers in
`present` or exact values in `require`. An optional `form` sends a POST for token
exchanges; otherwise the request is a GET. Use a harmless authenticated operation
that needs no extra permissions beyond the connection's purpose. Ryra runs it
before saving, records the result with those credentials, and offers verification
again for saved connections. Requests time out after 15 seconds and do not follow
redirects. No check means "Credentials saved", not verified access. These checks
do not refresh credentials or prove that a deployed service is healthy.

Where no fixed request can carry the credentials, because the provider wants them
signed, exchanged or in the address, `verify` names a read through the
connection's own adapter instead:
`verify = { adapter = "aws"; view = "instances"; parameters.region = "us-east-1"; };`.
The adapter must be in the same service index, name this connection and declare
that view, and `parameters` gives the view everything it requires. Ryra asks it
for the view's first page with the typed credentials as its environment. Rows,
none included, verify them, and so does `denied`: a provider that knows the
credentials and refuses the read has answered what a check asks, and what they
may read shows where they are used. `unauthorized` refuses them. Any other
failure or a timeout is "Couldn't verify". The limits are an adapter's own, 120
seconds, after fetching it on first use. A device that has neither the adapter
nor Nix asks nothing and shows "Credentials saved".

## Required credentials

Declare requirements once in a service's `meta.secrets`. Keep values out of this
repository. Ryra uses these declarations to prompt for credentials, show missing
or malformed values, and prepare encrypted machine delivery.

For a single internal secret, use `purpose` and optionally
`generate = { format = "hex"; bytes = 32; };`. For an environment file, expose
labelled fields instead of asking users to write its syntax:

```nix
secrets."app-admin" = {
  purpose = "Administrator account";
  setup = {
    instructions = "Choose the administrator login.";
    # Optional: url = "https://provider.example/account/api-keys";
    fields = [
      { name = "APP_USER"; label = "Username"; secret = false; }
      { name = "APP_PASSWORD"; label = "Password"; secret = true; }
    ];
  };
};
```

Fields are required, single-line values. They are safely quoted into one systemd
EnvironmentFile credential. Do not combine named fields with `generate`, which
creates a single random value. `setup` can also contain instructions and a
provider URL without fields for an ordinary API key. Format checks do not verify
remote API permissions or expiry. Use `owner` and `restart` where the consuming
service needs them; existing secret aliases still share the same stored value.

Linkding demonstrates the form; Forgejo declares generation for its initial
administrator password. This metadata needs a Ryra client
that supports credential forms; it does not change the services' runtime paths.

## Web apps

Linkding and Forgejo use native NixOS modules and nginx. Installing either app
also configures its required database, private credentials and backups. Each app
keeps its own login. Installing it does not sign every machine user into that account.

Apps are private by default. Their loopback addresses in `/etc/ryra/apps.json`
are reachable through an encrypted Ryra machine connection. Public access is an
explicit configuration choice: give the app a DNS name and nginx requests and
renews its ACME certificate. Direct HTTPS terminates TLS on the machine. DNS must
point to it without a proxy; Cloudflare DNS-only works. Ryra coordinates the
declared ports on supported cloud firewalls and NixOS. HTTPS needs TCP 443;
HTTP-01 certificates also need TCP 80, while DNS-01 or supplied certificates do
not. Public HTTPS does not remove the app's login.

Ryra stages these choices in `modules/ryra/web.json`, alongside `services.json`:

```json
{ "ryra/linkding": { "access": "public", "domain": "bookmarks.example.com" } }
```

Private access can specify a different port with
`{ "access": "private", "port": 8083 }`. Duplicate app addresses are refused.
The file is part of the organization configuration and its Git export. Credentials
remain in the vault and encrypted machine secrets, never in this file.

Gateway access uses `{ "access": "gateway", "provider": "ryra/cloudflare",
"domain": "bookmarks.example.com" }`. The enabled provider owns DNS, the outbound
tunnel and edge HTTPS. Cloudflare terminates TLS and can read HTTP traffic, so
choose this only if you want that tradeoff. Direct HTTPS needs no tunnel or
proxy. App ports behind a gateway remain on loopback. Other registries can provide
`web-gateway` and declare `serviceConnections` without app-specific client code.
Cloudflare needs a connected account with Tunnel Edit and zone-scoped DNS Edit,
Zone Read, SSL and Certificates Read, and Zone Settings Read. Automatic edge TLS
supports an active full zone's apex or one subdomain label. Before removing the
provider or its credential, deploy removal of its gateway routes so owned DNS and
tunnels can be deleted. The shared backup system includes gateway ownership state.
Backup and restore briefly stop its connectors; restore that state before
recreating the same host's routes.

Certificates are automatic. For your own certificate, set
`"ryra/linkding".web.certificate.mode = "supplied";` in
`modules/ryra/settings.nix` (Configuration in the desktop). On the service machine,
place `fullchain.pem` (leaf first, then intermediates) and `key.pem` in
`/var/lib/ryra/certificates/<hostname>/` before applying. You can use `ryra files`
to reach that machine. With the default nginx user/group, use root:nginx ownership,
0750 for the directory and 0640 for the files. Create the directory with those
permissions if this is the first deployment. To keep files elsewhere, set
`certificateFile` and `keyFile` to their absolute runtime paths. Nginx cannot read
home directories in its service sandbox. Never put private keys in Nix or git.

Nginx validates supplied files before starting or reloading. For replacement,
put both new files in place, run `sudo -u nginx ryra-check-certificates`, then
`sudo systemctl reload nginx` if it succeeds. `ryra-check-certificates --help`
lists the configured paths. Validation checks the hostname, dates and matching
unencrypted key; it does not establish browser trust. Renew supplied certificates
yourself. Cloudflare Origin CA certificates need Cloudflare in front of them.

For automatic DNS validation without opening port 80, set `web.certificate` to
`{ mode = "dns"; dnsProvider = "cloudflare"; credentialsFile = "/run/secrets/acme-dns"; }`.
The provider credentials stay outside Nix and git. These advanced settings apply
to direct HTTPS; gateways and Tailscale manage their own certificates.

## Icons

A service's `icon.svg` is its own mark, unchanged from its owner, and `scripts/catalog.sh`
puts it in the published catalog for Ryra and the website to draw. Add one only where its owner
lets anyone show the mark to say that something works with their service, and record the source
and terms below; a mark that needs the owner's permission stays out, and the service has no icon.
Ryra draws an SVG of at most 256 KiB and nothing else.

| Service | Source | Terms |
| --- | --- | --- |
| `authelia` | [Authelia branding](https://www.authelia.com/reference/guides/branding/), `logo.svg` | Apache 2.0, as the rest of Authelia's repository. Do not alter the design or imply Authelia's endorsement. |
| `forgejo` | [Forgejo branding](https://codeberg.org/forgejo/governance/src/branch/main/branding/README.md), `logo/forgejo.svg` | By Caesar Schinas, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The credit is in `icon-credit.txt` and travels with the icon as `iconCredit`, to be shown with it. |
| `ryra` | Ryra's own mark, `apps/web/public/favicon.svg` in its repository | Ours. |
| `gh` | [GitHub logos](https://brand.github.com/foundations/logo), `GitHub_Invertocat_White_Clearspace.svg` | GitHub permits its logo "to inform others that your project integrates with GitHub". White, unchanged, and no more prominent than Ryra's own name. |

Not included, because their owners require permission or do not say: Claude, Cloudflare, Codex
and OpenAI, Gemini and Google, Grafana, Linkding, Microsoft, Resend, Tailscale, Vexa
and X.
