terraform {
  required_providers {
    hcloud = { source = "hetznercloud/hcloud", version = "~> 1.49" }
  }
}

# The token is read from HCLOUD_TOKEN, which the Hetzner connection sets, so it is in no file.
provider "hcloud" {}

variable "name" { type = string }
variable "server_type" { type = string }
variable "location" { type = string }
variable "ssh_public_key" { type = string }

resource "hcloud_ssh_key" "owner" {
  name       = var.name
  public_key = var.ssh_public_key
}

# Hetzner has no NixOS image: the server starts as Ubuntu and is installed over, once.
resource "hcloud_server" "machine" {
  name        = var.name
  server_type = var.server_type
  location    = var.location
  image       = "ubuntu-24.04"
  ssh_keys    = [hcloud_ssh_key.owner.id]
  lifecycle { ignore_changes = [image, ssh_keys] }
}

module "install" {
  source                 = "github.com/nix-community/nixos-anywhere//terraform/all-in-one"
  nixos_system_attr      = "${path.root}/../..#nixosConfigurations.${var.name}.config.system.build.toplevel"
  nixos_partitioner_attr = "${path.root}/../..#nixosConfigurations.${var.name}.config.system.build.diskoScript"
  target_host            = hcloud_server.machine.ipv4_address
  instance_id            = hcloud_server.machine.id
  # The module builds here and hands nixos-anywhere a store path, so the machine's own
  # nix.settings never reach this build: Ryra's packages come from its cache only if named.
  nix_options = {
    extra-substituters        = "https://pkg.ryra.com/nix"
    extra-trusted-public-keys = "pkg.ryra.dev-1:qEsDonu2htqZKiBtiMH2aBgBDZpCP+LgBtRRxsBv++o="
  }
}

output "address" { value = hcloud_server.machine.ipv4_address }
