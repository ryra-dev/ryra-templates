# Enrollment uses the per-machine key delivered by Ryra's SOPS/age flow, or without one the link
# the deploy asks for.
{ config, lib, pkgs, ... }:
let
  cfg = config.ryra.tailscale;
  secret = config.sops.secrets.${cfg.authKeySecret} or null;
  # Ryra uses OpenSSH certificates. Do not replace OpenSSH with Tailscale SSH.
  # Tailscale's default netfilter rules accept all traffic on tailscale0.
  # NixOS owns the interface-specific port policy instead.
  flags = [ "--ssh=false" "--netfilter-mode=off" ];
  join = pkgs.writeShellApplication {
    name = "ryra-deploy-join";
    runtimeInputs = [ config.services.tailscale.package pkgs.coreutils pkgs.gnugrep ];
    text = ''
      status=$(tailscale status --json --peers=false || true)
      if [[ $status == *'"BackendState": "Running"'* ]]; then exit 0; fi
      if [ "$(id -u)" != 0 ]; then exec sudo "$0"; fi
      echo "Let ${config.networking.hostName} into your Tailscale with the link below. This goes on by itself once you have."
      # Tailscale tells whoever has netfilter off to set up iptables. NixOS has.
      exec tailscale up ${lib.escapeShellArgs flags} 2> >(grep --line-buffered -v '^Warning: netfilter' >&2)
    '';
  };
in
{
  config = lib.mkIf cfg.enable {
    assertions = [
      {
        assertion = secret == null || ((secret.owner == "root" || (secret.owner == null && secret.uid == 0)) && secret.mode == "0400" && !secret.neededForUsers);
        message = "The Tailscale enrollment secret must be owned by root with mode 0400.";
      }
    ];

    services.tailscale = {
      enable = true;
      authKeyFile = if secret == null then null else secret.path;
      # Enables direct encrypted transport; this is not an application port.
      openFirewall = true;
      extraUpFlags = flags;
      extraSetFlags = flags;
    };
    environment.etc."ryra/deploy/join" = lib.mkIf (secret == null) { source = lib.getExe join; };
    systemd.services.tailscaled-autoconnect = lib.mkIf (secret != null) {
      # Older configurations decrypt in activation scripts, before units start.
      # Do not require a nonexistent systemd unit in that mode.
      requires = lib.optional config.sops.useSystemdActivation "sops-install-secrets.service";
      after = lib.optional config.sops.useSystemdActivation "sops-install-secrets.service";
      serviceConfig = {
        Restart = "on-failure";
        RestartSec = "10s";
        TimeoutStartSec = "60s";
      };
    };

    # This daemon is part of the way in, so protect it like SSH under load.
    systemd.services.tailscaled.serviceConfig = {
      CPUWeight = 1000;
      IOWeight = 1000;
      MemoryLow = "64M";
    };
    systemd.slices.system.sliceConfig.MemoryLow = "128M";
  };
}
