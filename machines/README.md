# Machine configuration

One root flake per organization, with shared NixOS modules and one machine template.
Ryra copies `templates.default` (also named `base`) into `machines/<name>` and
uses its `flake.nix` to seed the organization root once.

What a machine runs on is measured, not chosen. Ryra writes
`modules/ryra/hardware.json` beside the machine's configuration:

```json
{ "system": "aarch64-linux", "platform": "lima" }
```

`mkMachine` sets `nixpkgs.hostPlatform` from `system` and imports the platform's
module, `azure`, `lima`, `qemu` or `confidential`, when there is one. Without one,
the machine gets the disk layout and boot loader Ryra installs. A machine that keeps
its own, such as a cloud's NixOS image or a box installed by hand, is
`"platform": "own"`, the one platform that is chosen rather than measured, and its
disk and boot settings go in its own `modules/`; on AWS that is an import of nixpkgs'
`virtualisation/amazon-image.nix`. A machine without the file states its
architecture itself. The desktop is on by default; the local VM
platforms switch it off, and `ryra.desktop.enable` overrides either way.

The desktop starts on demand through `ryra desktop`, with automatic sign-in
through the machine's authenticated connection. Closing the viewer leaves the
session running. GNOME Shell runs on Wayland with a private VNC socket.
Set `ryra.desktop.enable = false` for a terminal-only machine.
Agents on the machine can see and drive the desktop through Cua Driver, which
needs a monitor while nobody is watching, so the desktop is a fixed 1920x1080
that viewers see scaled. `ryra.desktop.computerControl.enable = false` leaves
both out.

The root flake calls `ryra-template.lib.mkOrganization { inherit self inputs; }`.
It reads `organization.toml` and builds a named output for every machine with a
template or local configuration, using `machines/<name>` or its declared `config` directory. The machine
name also sets its hostname. Login modules, SOPS ciphertext and service settings
stay in the machine directory. Shared stacks are imported from `stacks/<name>`
for the machine and its access or admin groups, preserving relative asset paths.

A flake with hosts of its own passes them along:
`mkOrganization { inherit self inputs; outputs = { ... }; }`. A declared machine
with no template and no `configuration.nix` that names one of those hosts stays
that host, built the flake's own way. It takes the apps listed in its
`modules/ryra/services.json` and nothing else of Ryra's: the service module, and
sops-nix where the host does not import it already. Apps that need secrets or
backups wait for a machine built from the template. A name built both ways is
refused.

A flake of your own keeps its outputs by passing them as `outputs`. Your hosts
build beside the declared machines, and one with a declared machine's name is
built your way:

```nix
outputs = { self, nixpkgs, ryra-template, ... }@inputs:
  ryra-template.lib.mkOrganization {
    inherit self inputs;
    outputs.nixosConfigurations.lab = nixpkgs.lib.nixosSystem {
      modules = [ ./hosts/lab.nix ];
    };
  };
```

Commit the organization's root `flake.lock` to pin dependencies. Adding a machine
preserves the existing flake and lock; custom template inputs must already be
available in that root. Export the whole project and select `.#<name>` to build
an individual machine with its shared sources intact.

The top-level `nixpkgs` input remains available for Ryra's security-update command;
the shared input follows it. Opt-in automatic updates refresh both `nixpkgs` and
`ryra-template`, including the released Ryra runtime and shared machine modules.

Maintain machine behavior in `modules/` and shared input versions in the root
flake and lock. `agent-runtime/` is copied from Ryra's `crates/core/agent-runtime/`
by the release workflow, alongside the released CLI pin. Add machine-specific
configuration in a copied machine's `configuration.nix` or `modules/` directory.
All `.nix` files under that directory are imported except service `settings.nix`,
which is consumed by the service module.

In `modules/ryra/settings.nix`, `auth.provider` maps to the published
`ryra.services.auth.provider` options, including with no enabled apps:

```nix
{
  auth.provider = {
    enable = true;
    issuerUrl = "https://login.example.com";
    cookieDomain = "example.com";
    ldap = {
      baseDn = "dc=example,dc=com";
      bindDn = "uid=authelia,ou=people,dc=example,dc=com";
      adminEmail = "directory-admin@example.com";
    };
    secrets = {
      jwtSecretFile = "/run/secrets/authelia-jwt";
      sessionSecretFile = "/run/secrets/authelia-session";
      storageEncryptionKeyFile = "/run/secrets/authelia-storage";
      oidcHmacSecretFile = "/run/secrets/authelia-hmac";
      oidcIssuerPrivateKeyFile = "/run/secrets/authelia-signing.pem";
      ldapBindPasswordFile = "/run/secrets/lldap-bind";
      ldapAdminPasswordFile = "/run/secrets/lldap-admin";
      ldapJwtSecretFile = "/run/secrets/lldap-jwt";
      ldapKeySeedEnvironmentFile = "/run/secrets/lldap.env";
    };
    clientSecrets.forgejo = {
      clientSecretFile = "/run/secrets/forgejo-oidc";
      secretHashFile = "/run/secrets/forgejo-oidc-hash";
    };
  };
}
```

Supply runtime secret files through the declaration's existing secrets flow,
including each OIDC app's plaintext client-secret file and matching hash file.
Never put secret contents in settings or the Nix store. Enabled supported apps
automatically select OIDC; set `"ryra/forgejo".auth.mode = "none"` to opt out.
Declare stable HTTPS app origins through the existing web configuration, and
declare directory bootstrap, access policy and HTTPS routing in machine modules.

The shared defaults include zram, earlyoom, SSH scheduling and memory protection,
lower build scheduling weights, low-disk Nix garbage collection and a journal cap.
The disk layout Ryra installs adds a snapshot before each switch and daily pruning
of those older than 30 days, retaining the newest three per directory. Nix defaults
to one build job and two compiler cores;
dedicated builders can override `nix.settings.max-jobs` and `nix.settings.cores`.
Workloads have no hard CPU or RAM quotas.
See [Machine networking](../NETWORKING.md) for optional Tailscale and private SSH.

Validation:

```sh
bash scripts/check.sh
```

The template check also initializes a configuration in a temporary directory and
verifies hostname selection, generated-module discovery, and the input structure
used by updates. Live boot, overload, and Tailscale enrollment tests still require
Linux machines. Existing machines made from older copied templates are unchanged.

See [Service credentials and machine delivery](../SECRETS.md) for how service setup
uses the generated SOPS/age module without duplicating required keys in templates.

Deployment checks are ordinary executable hooks under `/etc/ryra/deploy/`.
Ryra runs the candidate's `preflight` before activation and `health` before
cancelling rollback, including health verification when the generation is already
active. Existing service backup contracts run during preflight. Templates can add
`ryra.deployment.beforeSwitch`, `requiredUnits`, and `healthChecks`; those scripts
also remain usable without a Ryra account. A failed backup or health check is a
failed deployment, not a successful SSH connection.

## A server that updates itself

`"updates": true` in `modules/ryra/hardware.json`, or `ryra.updates.enable`, lets a server
take newer versions of this repository at night, without Git credentials or a changed
folder. It follows the branch `checked`, which the weekly update workflow moves to a commit
once all its checks passed, and never goes to an older version or to another major version
of what keeps data. It builds from the source it was deployed from, takes the backups, switches, and
goes back when something that worked no longer does. A new kernel is started once, and stays
only when the server works with it. `/var/lib/ryra/updates` says what it did and why not.
[tests/self-update/run.sh](../tests/self-update/run.sh) does this to a virtual machine:

```sh
KEEP=/var/tmp/self-update bash tests/self-update/run.sh OLD NEW night power_cut_in_the_switch
```

A folder's `deploy` script brings the newer version into `flake.lock` first. A machine whose
folder follows a fork or its own copy keeps the updates below instead.

## Updates that commit to the repository

Updates are opt-in and use NixOS's upgrade timer, Git and SOPS. No Ryra session,
GitHub API, or laptop scheduler is needed. In a copied machine configuration:

```nix
{ config, ... }: {
  sops.secrets.update-git = {}; # Add the scoped SSH key to the machine's SOPS file.
  services.ryra-update = {
    enable = true;
    repository = "ssh://git@forge.example/team/infrastructure.git";
    gitKeyFile = config.sops.secrets.update-git.path;
    authorEmail = "updates@example.com";
  };
  programs.ssh.knownHosts."forge.example".publicKey = "ssh-ed25519 REPLACE_WITH_VERIFIED_HOST_KEY";
}
```

The key needs write access only to this repository. Register its public half for
SSH commit-signature verification on your forge. Only changed pins create a
commit. By default, `nixpkgs` and `ryra-template` update daily at 03:10 with up to ten minutes of
jitter. Set `inputs = [ "nixpkgs" ];` to retain the
current template and Ryra version. Machines share the organization's root lockfile;
each updater builds its own named configuration.
Like ryra-org, missed update windows do not trigger catch-up builds when a stopped
machine starts; updates wait for the next scheduled window.

Ryra's release workflows already update `modules/ryra-cli.nix` here after publishing:
`scripts/release-macos.sh templates` computes hashes from the release artifacts
and commits the versioned pin. Machines never fetch an unverified `latest` binary.
Existing deployments need a reviewed template update once to receive this updater
default; existing explicit `inputs` settings remain authoritative.

Only lockfile changes are automatic. Other source changes must first be reviewed
and deployed, after which the updater uses that deployed source as its baseline.
It checks protected package major versions, releases evaluation memory before
building, runs backup/preflight hooks,
and pushes without overwriting concurrent commits before NixOS activates the
candidate. PostgreSQL and Grafana major changes stop for manual migration;
`protectedPackages` can name additional package options.

Reboots are allowed between 01:00 and 06:00. Set `system.autoUpgrade.allowReboot`
or `rebootWindow` to change that policy. Health checks run after activation and
after boot; failure restores the previous system generation. A boot failure still
needs external recovery, and system rollback does not restore application data.

Validate the module and its Git/health guards without changing a machine:

```sh
nix eval --impure --json --file tests/updates.nix
nix build --impure --no-link --file tests/update-runtime.nix
```
