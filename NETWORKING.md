# Machine networking

Use the same machine template with either public SSH or Tailscale. All compatibility presets use the same shared networking module; there is no
separate Tailscale machine type. Set these options in `configuration.nix` or a
module in the machine's own `modules/` directory.

With the defaults, the firewall permits inbound TCP 22 for OpenSSH. Tailscale is
the machine's Tailscale switch in Ryra's organization overview, or
`ryra org overview --machine NAME --set tailscale=on`, which writes
`"tailscale": true` into the machine's `modules/ryra/hardware.json`. `mkMachine`
reads it as:

```nix
{ ... }: {
  ryra.tailscale.enable = true;
}
```

A machine without the key in `hardware.json` may set the option itself, in a
module in its `modules/` directory.

The machine then takes SSH on `tailscale0`, and closes public SSH once it is in
the network: with a key of its own at the deploy that brings the key, and without
one once `organization.toml` has its Tailscale address as `host`. The interface is not globally
trusted: other private services need their own interface-specific port rules.
Tailscale's automatic netfilter rules are disabled so they cannot bypass the
NixOS port policy. Exit-node and subnet-router forwarding are not enabled by
this setting.
UDP 41641 is opened for Tailscale's encrypted transport. Tailscale SSH is disabled;
Ryra continues using OpenSSH and its existing certificate authentication.
Outbound connections, loopback and established connections retain normal NixOS
behavior. Azure also retains its DHCP client rule (UDP 68).

An explicitly configured public web service may still open its own ports. This
setting controls SSH reachability; it does not erase an application's deliberate
firewall rules. Conflicting rules exposing SSH through public interfaces, port
ranges, or trusted interfaces fail evaluation in private mode.

## Joining with a link

A machine without a key of its own is let in by a person. The deploy that turns
Tailscale on ends in `/etc/ryra/deploy/join`, which prints Tailscale's link and waits
until it is pressed. Public SSH is still open then. Once this computer reaches the
machine over Tailscale under the same SSH host identity, `ryra org deploy` writes that
address into `organization.toml` and deploys once more, there, which closes public SSH.

Tailscale ends a machine's login after 180 days unless "Disable key expiry" is chosen
for it, which would leave no way in. `ryra org deploy` therefore asks for that first and
waits, with public SSH open until it is done. A machine let in this way has no tag, which
an app with a Tailscale address of its own needs.

## Enrollment through Ryra, SOPS and age

Connect Tailscale in Ryra with an OAuth client authorized to create auth keys
for the tag the machines join with, `tag:ryra` unless the declaration names
another. Configure that tag and access policy in Tailscale. Turning the switch
on then declares the key in `organization.toml`; written by hand it is:

```toml
[[secrets]]
name = "tailscale-auth"
machines = ["office"]
access = ["everyone"]
path = "/run/secrets/tailscale-auth"
restart = ["tailscaled-autoconnect.service"]
mint = { from = "tailscale", tags = ["tag:ryra"] }
```

Ryra mints a separate single-use key for each machine and generates its SOPS
module. In an organization that is a folder, `ryra org deploy` makes the key
just before it runs the folder's deploy script, from the Tailscale connection on
that computer, into `machines/NAME/secrets/_minted.yaml`, encrypted to the
person and to the machine's age recipient. A key is good for a week, which is
why it is made then and not when the switch is turned: a machine with no host
key yet has none until it is given one and deployed. In an organization in an
account, `ryra machine export-secrets NAME` makes it, encrypted to the machine
alone. The template waits for SOPS to install that root-only secret before
enrollment. The OAuth credential is not copied to the machine or the Nix store.
If the secret already has another name, set
`ryra.tailscale.authKeySecret = "that-name"`.

The machine's Tailscale identity persists in `/var/lib/tailscale` across reboots.
If that state is lost or the device is revoked, a spent enrollment key cannot
register it again: deploy a fresh key. Login failures retry and remain visible in
`tailscaled-autoconnect.service` rather than being reported as enrollment success.

## Moving a machine to private SSH

With a key, the deploy that turns Tailscale on arrives over public SSH and closes it as
it activates, so nothing checks that the machine can be reached over the tailnet
before the public way in is gone. The deploying computer must be on the tailnet,
and its policy must permit SSH to the machine's tag. To keep the public way
until that is seen to work, hold it open for the first deploy:

```nix
{ ... }: {
  ryra.access.publicSSH = true; # Until the machine answers over Tailscale.
}
```

After enrollment, use the machine's Tailscale IP or MagicDNS name as its `host`
in `organization.toml`, verify access with the same SSH host identity, then
remove the override and deploy again through that address. The setting does not
change a cloud provider firewall or enroll your laptop or phone into Tailscale.

To restore public SSH, set `ryra.access.publicSSH = true` while you still have
private access and deploy. Tailscale can then be turned off in a later change.

## App access

Catalog web apps use nginx and listen on loopback by default. Open their address
from `/etc/ryra/apps.json` through Ryra's encrypted connection to the machine.
Public access is explicit in `modules/ryra/web.json`:

```json
{ "ryra/linkding": { "access": "public", "domain": "bookmarks.example.com" } }
```

Point the domain at the machine and allow ports 80 and 443 through the hosting
provider's firewall. NixOS opens its own web ports, configures the app route,
requests the certificate and renews it automatically. Application logins remain
enabled. Private apps can choose a different loopback port with
`{ "access": "private", "port": 8083 }`; ports 80 and 443 are reserved for public
web access. These choices are part of the exported organization configuration.

`nix eval --impure --json --expr 'import ./tests/hosting.nix {}'` checks routing and
HTTPS configuration without building a VM. On a Linux x86-64 host with Nix and
KVM, `bash tests/hosting/run.sh` tests real sign-in, backup restore, HTTPS issuance
and renewal against a disposable ACME server, and cold boot. An optional flake
reference selects a local service checkout, for example `path:/work/ryra-templates`.
The test generates its own credentials and removes its VM and disk on exit.

## Network policy checks

`python3 tests/check_access.py` evaluates all four templates in public, private,
and enrollment modes and checks that unsafe SSH rules are rejected. These are configuration checks, not a live tailnet test.
