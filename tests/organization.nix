let
  flake = builtins.getFlake ("path:" + toString ../.);
  project = ./organization;
  organization = flake.lib.mkOrganization { self = project; };
  inspect = name:
    let c = organization.nixosConfigurations.${name}.config;
    in
    assert c.networking.hostName == name;
    assert c.environment.etc."shared-content".text == "One shared source.\n";
    assert c.sops.secrets.token.sopsFile == project + "/hosts/common/secrets/vault.yaml";
    assert c.services.ryra-update.reviewedSource == project;
    assert organization.ryraCatalog.${name} ? ryra;
    assert organization.ryraCatalog.${name}.ryra.flake == "path:${flake.outPath}";
    assert organization.ryraCatalog.${name}.ryra.index.services.nextcloud.deployable;
    assert organization.ryraCatalog.${name}.ryra.index.machines.base.directory == "machines/base";
    { host = c.networking.hostName; shared = c.environment.etc."shared-content".text; };
  # A flake of somebody's own: its hosts, one of them a machine the organization declares without
  # a template, and its other outputs.
  own = hostName: flake.inputs.nixpkgs.lib.nixosSystem {
    modules = [ { nixpkgs.hostPlatform = "x86_64-linux"; networking.hostName = hostName; } ];
  };
  composed = flake.lib.mkOrganization {
    self = project;
    outputs = {
      nixosConfigurations = { lab = own "lab"; unmanaged = own "their-own"; };
      packages.x86_64-linux.tool = "kept";
    };
  };
  theirs = composed.nixosConfigurations.unmanaged.config;
  # One name built both by Ryra's template and by the flake's own outputs.
  twice = flake.lib.mkOrganization {
    self = project;
    outputs.nixosConfigurations.two = own "their-two";
  };
in
assert builtins.attrNames organization.nixosConfigurations == [ "one" "two" ];
assert builtins.attrNames organization.checks.x86_64-linux == [ "one" "two" ];
assert organization.checks.x86_64-linux.one.drvPath
  == organization.nixosConfigurations.one.config.system.build.toplevel.drvPath;
assert builtins.attrNames composed.nixosConfigurations == [ "lab" "one" "two" "unmanaged" ];
assert composed.nixosConfigurations.lab.config.networking.hostName == "lab";
assert !(composed.nixosConfigurations.lab.options ? ryra);
assert composed.nixosConfigurations.one.config.networking.hostName == "one";
# Their own host keeps what it set, and takes the apps listed for it and nothing else of Ryra's.
assert theirs.networking.hostName == "their-own";
assert theirs.ryra.services.names == [ "blender" ];
assert builtins.any (package: package.pname or "" == "blender") theirs.environment.systemPackages;
assert builtins.fromJSON theirs.environment.etc."ryra/service-network.json".text
  == { phase = "final"; challenge_hosts = [ ]; managed_apps = [ "ryra/blender" ]; };
assert !(composed.nixosConfigurations.unmanaged.options ? services.ryra-update);
assert builtins.attrNames composed.ryraCatalog == [ "one" "two" "unmanaged" ];
assert composed.ryraCatalog.unmanaged.ryra.index.services.blender.package == "blender";
assert composed.packages.x86_64-linux.tool == "kept";
assert !(builtins.tryEval twice.nixosConfigurations).success;
assert !(builtins.tryEval twice.ryraCatalog).success;
assert twice ? checks;
builtins.mapAttrs (name: _: inspect name) organization.nixosConfigurations
