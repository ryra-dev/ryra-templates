# A machine with every app Ryra installs. `whole` builds all of it, and `proxy` what nginx is given
# for each way of reaching the apps, which its own check can refuse only when it is built.
let
  flake = builtins.getFlake ("path:" + toString ../.);
  inherit (flake.inputs.nixpkgs) lib;
  pkgs = flake.inputs.nixpkgs.legacyPackages.${builtins.currentSystem};
  apps = lib.filterAttrs (_: service: service.deployable) flake.index.services;
  named = value: lib.mapAttrs' (name: app: lib.nameValuePair "ryra/${name}" (value name app));
  file = name: value: "echo ${lib.escapeShellArg (builtins.toJSON value)} > $out/modules/ryra/${name}.json";
  machine = reached: (flake.lib.mkMachine {
    self = pkgs.runCommand "ryra-machine-with-apps" {} ''
      cp -r ${../machines/base} $out && chmod -R u+w $out
      ${file "services" (map (name: "ryra/${name}") (builtins.attrNames apps))}
      ${file "web" (named (name: _: reached name) (lib.filterAttrs (_: app: app ? web) apps))}
      ${file "auth" (named (_: _: { mode = "oidc"; })
        (lib.filterAttrs (_: app: builtins.elem "oidc" (app.web.authModes or [])) apps))}
    '';
    modules = [ {
      sops.defaultSopsFile = builtins.toFile "secrets.yaml" "{}";
      sops.validateSopsFiles = false;
      security.acme = { acceptTerms = true; defaults.email = "acme@example.test"; };
    } ];
  }).nixosConfigurations.machine.config;
  homeArpa = name: { privateHttps = true; externalUrl = "https://${name}.machine.home.arpa"; };
in {
  whole = (machine homeArpa).system.build.toplevel;
  proxy = lib.mapAttrsToList (_: reached: (machine reached).systemd.units."nginx.service".unit) {
    inherit homeArpa;
    loopback = _: { access = "private"; };
    public = name: { access = "public"; domain = "${name}.example.com"; };
    gateway = name: { access = "gateway"; domain = "${name}.example.com"; provider = "ryra/cloudflare"; };
    tailnetService = name: { access = "tailnet_service"; domain = "${name}.example.ts.net"; hostTags = [ "tag:ryra" ]; };
  };
}
