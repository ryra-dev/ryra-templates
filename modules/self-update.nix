{ config, lib, pkgs, self, hostName, ryraServicePhase ? "final", ... }:
let
  cfg = config.ryra.updates;
  loader = config.boot.loader;
  kept = {
    PostgreSQL = config.services.postgresql;
    MySQL = config.services.mysql;
    Forgejo = config.services.forgejo;
    Grafana = config.services.grafana;
    LLDAP = config.services.lldap;
  };
  tool = pkgs.writeShellApplication {
    name = "ryra-self-update";
    runtimeInputs = [
      config.nix.package config.systemd.package pkgs.coreutils pkgs.curl pkgs.diffutils pkgs.findutils
      pkgs.gawk pkgs.gitMinimal pkgs.gnugrep pkgs.gnused pkgs.iproute2 pkgs.jq pkgs.procps pkgs.util-linux
    ] ++ lib.optional loader.grub.enable pkgs.grub2
      ++ lib.optional config.services.tailscale.enable config.services.tailscale.package;
    excludeShellChecks = [ "SC2001" "SC2015" "SC2016" "SC2153" ];
    text = builtins.readFile ./self-update.sh;
  };
  environment = config.networking.proxy.envVars // {
    HOME = "/root";
    SSL_CERT_FILE = "/etc/ssl/certs/ca-certificates.crt";
    SOURCE = "${self}";
    MACHINE = hostName;
    VERSIONS = builtins.toJSON cfg.versions;
    SSH_PORT = toString (builtins.head (config.services.openssh.ports ++ [ 22 ]));
    LOADER = if loader.grub.enable then "grub" else if loader.systemd-boot.enable then "systemd-boot" else "other";
    KERNELS = if loader.systemd-boot.enable then loader.efi.efiSysMountPoint else "/boot";
  };
  unchanged = {
    restartIfChanged = false;
    stopIfChanged = false;
    unitConfig.X-StopOnRemoval = false;
  };
in {
  options.ryra.updates = {
    enable = lib.mkEnableOption "updates this server installs by itself at night";
    versions = lib.mkOption {
      type = lib.types.attrsOf lib.types.str;
      internal = true;
      description = "What keeps data here, whose major version only a person changes.";
    };
  };
  config = lib.mkMerge [
    {
      ryra.updates.versions = lib.mapAttrs (_: service: service.package.version)
        (lib.filterAttrs (_: service: service.enable) kept)
        // lib.optionalAttrs (lib.any (server: server.enable) (lib.attrValues config.services.redis.servers)) { Redis = config.services.redis.package.version; };
    }
    (lib.mkIf (cfg.enable && ryraServicePhase == "final") {
      assertions = [
        {
          assertion = !config.boot.isContainer;
          message = "ryra.updates needs a machine that starts its own kernel, and this one is a container.";
        }
        {
          assertion = !config.services.ryra-update.enable && !config.system.autoUpgrade.enable;
          message = "ryra.updates updates this server already. Turn off services.ryra-update and system.autoUpgrade.";
        }
      ];
      # A kernel that cannot start gives the machine back to the version it ran before.
      boot.kernelParams = [ "panic=30" "boot.panic_on_fail" ];
      systemd.services.ryra-self-update = unchanged // {
        description = "Update this server";
        after = [ "network-online.target" "ryra-self-update-restart.service" ];
        wants = [ "network-online.target" ];
        inherit environment;
        serviceConfig = {
          Type = "oneshot";
          ExecStart = "${lib.getExe tool} run";
          ExecStopPost = "${lib.getExe tool} stopped";
          TimeoutStartSec = "6h";
          Nice = 19;
          IOSchedulingClass = "idle";
          CPUWeight = 10;
          OOMScoreAdjust = 900;
        };
      };
      systemd.timers.ryra-self-update = {
        wantedBy = [ "timers.target" ];
        timerConfig = {
          OnCalendar = "03:00";
          RandomizedDelaySec = "45m";
          FixedRandomDelay = true;
        };
      };
      # Its start looks at how a restart went, and its stop readies the one that is coming.
      systemd.services.ryra-self-update-restart = unchanged // {
        description = "Check this server after it restarts for an update";
        wantedBy = [ "multi-user.target" ];
        wants = [ "network-online.target" ];
        after = [ "network-online.target" ];
        unitConfig = unchanged.unitConfig // { RequiresMountsFor = [ "/boot" "/var/lib" environment.KERNELS ]; };
        inherit environment;
        serviceConfig = {
          Type = "exec";
          RemainAfterExit = true;
          ExecStart = "${lib.getExe tool} started";
          ExecStop = "${lib.getExe tool} stopping";
        };
      };
    })
  ];
}
