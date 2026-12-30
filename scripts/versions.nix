# The version of every service that keeps people's data, for each stateVersion a server can have
# been made with. check-majors.sh compares two of these.
let
  inherit ((builtins.getFlake ("path:" + toString ../.)).inputs) nixpkgs;
  at = stateVersion:
    let
      inherit (nixpkgs.lib.nixosSystem {
        system = "x86_64-linux";
        modules = [ { system.stateVersion = stateVersion; services.postgresql.enable = true; } ];
      }) config pkgs;
    in builtins.mapAttrs (_: package: package.version) {
      postgresql = config.services.postgresql.package;
      redis = config.services.redis.package;
      forgejo = config.services.forgejo.package;
      grafana = config.services.grafana.package;
      inherit (pkgs) authelia linkding lldap mariadb;
    };
in nixpkgs.lib.genAttrs [ "25.05" "25.11" "26.05" "26.11" ] at
