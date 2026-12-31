{ config, lib, pkgs, ... }:
{
  disko.devices.disk.main.device = "/dev/vda";
  disko.devices.disk.main.imageSize = "40G";
  disko.imageBuilder.imageFormat = "qcow2";
  disko.memSize = 4096;
  boot.kernelParams = [ "console=ttyS0" ];
  networking.hosts."10.0.2.100" = [ "github.com" ];
  security.pki.certificateFiles = [ ./ca.pem ];
  services.timesyncd.enable = lib.mkForce false;
  systemd.timers.ryra-self-update = lib.mkIf config.ryra.updates.enable {
    timerConfig.RandomizedDelaySec = lib.mkForce 0;
  };
  users.users.root.openssh.authorizedKeys.keyFiles = [ ./ssh.pub ];
  sops = {
    defaultSopsFile = ./secrets.yaml;
    age.keyFile = "/var/lib/test/age-key.txt";
    age.sshKeyPaths = [ ];
  };
  system.activationScripts.testKey = "${pkgs.coreutils}/bin/install -Dm600 ${./age-key.txt} /var/lib/test/age-key.txt";
  system.activationScripts.setupSecrets.deps = [ "testKey" ];
  services.restic.backups = {
    forgejo = { repository = lib.mkForce "/srv/backups/forgejo"; environmentFile = lib.mkForce null; };
    grafana.repository = lib.mkForce "/srv/backups/grafana";
  };
  environment.systemPackages = [ pkgs.curl pkgs.jq ];
}
