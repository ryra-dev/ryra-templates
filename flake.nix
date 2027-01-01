{
  description = "Ryra machines, services and organization configuration";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    cua = {
      url = "github:trycua/cua/e88e9d899ac5effaeae38619527ebaa46b26ce72";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    lima = {
      url = "github:nixos-lima/nixos-lima/24916c8e8719298499593e94a63f26eba839711b";
      flake = false;
    };
    disko = {
      url = "github:nix-community/disko";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    sops-nix = {
      url = "github:Mic92/sops-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = { self, nixpkgs, disko, sops-nix, ... }@sharedInputs:
    let
      directories = path:
        let entries = if builtins.pathExists path then builtins.readDir path else {};
        in builtins.filter (name: entries.${name} == "directory") (builtins.attrNames entries);
      serviceIndex = services: builtins.mapAttrs (name: svc: svc.meta
        // { deployable = svc ? module; }
        // (if svc ? package then { package = name; } else {})) services;
      # The registries a machine installs apps from, by namespace: what its registries.nix names
      # among the flake's inputs, and Ryra's own where it has no such file.
      registriesOf = { machineDir, inputs }:
        let
          sources = sharedInputs // { ryra-template = sharedInputs.self; } // inputs;
          file = machineDir + "/registries.nix";
        in if builtins.pathExists file then import file sources else { ryra = sharedInputs.self; };
      # What Ryra reads to know which apps a machine can install, and that its flake builds it.
      catalogOf = builtins.mapAttrs (_: source: {
        flake = "path:${source.outPath}";
        index = source.index;
      });
      # A machine with a secret needs sops.package, and cache.nixos.org does not hold it.
      cached = system: (mkMachine {
        self = ./machines/base;
        modules = [ ({ config, ... }: {
          nixpkgs.hostPlatform = nixpkgs.lib.mkForce system;
          system.extraDependencies = [ config.sops.package ];
        }) ];
      }).nixosConfigurations.machine.config.system.build.toplevel;
      # A host somebody builds their own way, taking the apps Ryra lists for it and nothing else of
      # Ryra's. sops-nix comes with them, since the service module declares secrets through it,
      # unless the host imports it already: two copies declare every one of its options twice.
      withApps = { host, machineDir, inputs }:
        let
          registries = registriesOf { inherit machineDir inputs; };
          apps = import ./lib/apps.nix { inherit machineDir registries; };
        in {
          nixosConfiguration = host.extendModules {
            modules = [ {
              environment.etc."ryra/service-network.json".text = builtins.toJSON {
                phase = "final"; challenge_hosts = []; managed_apps = apps.enabled;
              };
            } ] ++ nixpkgs.lib.optionals (apps.enabled != [] || apps.provider != null) (
              [ (import ./lib/services-module.nix apps.arguments) ]
              ++ nixpkgs.lib.optional (apps.provider != null) { ryra.services.auth.provider = apps.provider; }
              ++ nixpkgs.lib.optional (!(host.options ? sops)) sops-nix.nixosModules.sops
            );
          };
          ryraCatalog = catalogOf registries;
        };
      mkMachine = { self, inputs ? {}, machineDir ? self, hostName ? "machine", modules ? [], specialArgs ? {} }:
        let
          sources = sharedInputs // { ryra-template = sharedInputs.self; } // inputs;
          registries = registriesOf { inherit machineDir inputs; };
          # What the machine is, as Ryra measured it: its architecture, and the platform it runs on
          # when that needs its own module. A machine without the file states both itself. Beside
          # them, what was chosen for it in Ryra: at the priority of a plain setting, so a
          # configuration.nix that says otherwise is a conflict nixos-rebuild names.
          hardwareFile = machineDir + "/modules/ryra/hardware.json";
          hardware = if builtins.pathExists hardwareFile then builtins.fromJSON (builtins.readFile hardwareFile) else {};
          platform = { nixpkgs.hostPlatform = nixpkgs.lib.mkIf (hardware ? system) hardware.system; }
            // nixpkgs.lib.optionalAttrs (hardware ? platform) { imports = [ sharedInputs.self.nixosModules.${hardware.platform} ]; }
            // { ryra = builtins.mapAttrs (_: enable: { inherit enable; })
                (builtins.intersectAttrs { desktop = null; tailscale = null; updates = null; } hardware); }
            // nixpkgs.lib.optionalAttrs (hardware ? time_zone) { time.timeZone = nixpkgs.lib.mkOverride 900 hardware.time_zone; };
          bootstrapPorts = machineDir + "/modules/ryra/https-bootstrap-ports.nix";
          make = phase: extraModules: nixpkgs.lib.nixosSystem {
            specialArgs = specialArgs // {
              inherit self hostName machineDir;
              ryraServicePhase = phase;
              ryraModules = sharedInputs.self.nixosModules;
              serviceRegistries = registries;
              serviceModule = sharedInputs.self.nixosModules.services;
            };
            modules = [
              sharedInputs.self.nixosModules.default
              platform
              (machineDir + "/configuration.nix")
              ({ config, ... }: {
                _module.args.cuaDriver = sources.cua.packages.${config.nixpkgs.hostPlatform.system}.cua-driver;
                # By itself, or the whole repository goes to every machine with it.
                _module.args.cuaGnomeExtension = builtins.path {
                  name = "winrects-cua";
                  path = sources.cua + "/libs/cua-driver/wayland-helper/winrects@cua";
                };
                # In the closure, so garbage collection keeps the locked revision and a rebuild
                # from /etc/nixos finds it in the store rather than on GitHub. nixpkgs keeps its
                # own source the same way, through the flake registry.
                # A server that updates itself reads the other inputs too, and may have no way to fetch one.
                system.extraDependencies = [ sharedInputs.self.outPath ]
                  ++ nixpkgs.lib.optionals config.ryra.updates.enable
                    (map (input: input.outPath) (builtins.filter (input: input ? outPath) (builtins.attrValues inputs)));
              })
            ] ++ modules ++ extraModules ++ builtins.filter
              (path: path != machineDir + "/modules/ryra/settings.nix"
                && path != bootstrapPorts
                && (phase != "https_bootstrap" || path != machineDir + "/modules/ryra-ports.nix")
                && nixpkgs.lib.hasSuffix ".nix" (toString path))
              (nixpkgs.lib.filesystem.listFilesRecursive (machineDir + "/modules"));
          };
          machine = make "final" [];
          bootstrap = make "https_bootstrap" [ bootstrapPorts ({ config, lib, ... }: {
            environment.etc."ryra/deploy/preflight".source = lib.mkForce machine.config.environment.etc."ryra/deploy/preflight".source;
            assertions = [ {
              assertion = (builtins.fromJSON config.environment.etc."ryra/service-network.json".text).challenge_hosts
                == (builtins.fromJSON machine.config.environment.etc."ryra/service-network.json".text).challenge_hosts;
              message = "Custom service settings changed the private HTTPS challenge hosts. Review explicit origins before preparing ingress.";
            } ];
            # Native account defaults win for users already declared by the base.
            users.users = nixpkgs.lib.mapAttrs (_: user: lib.mapAttrs (_: lib.mkOverride 1400) {
              inherit (user) isSystemUser uid group extraGroups home createHome homeMode shell;
            }) (nixpkgs.lib.filterAttrs (_: user: !user.isNormalUser) machine.config.users.users);
            users.groups = nixpkgs.lib.mapAttrs (_: group: lib.mapAttrs (_: lib.mkOverride 1400) {
              inherit (group) gid members;
            }) machine.config.users.groups;
          }) ];
        in {
          nixosConfigurations = { ${hostName} = machine; }
            // nixpkgs.lib.optionalAttrs (builtins.pathExists bootstrapPorts) {
              "${hostName}-https-bootstrap" = bootstrap;
            };
          ryraCatalog = catalogOf registries;
        };
      # The machines organization.toml declares, beside a flake's own `outputs`. One with a template,
      # or a configuration.nix in its directory, is built whole by `mkMachine`. One that the flake's
      # own outputs build under the same name stays theirs, and takes only the apps Ryra lists for it
      # in modules/ryra/services.json.
      mkOrganization = { self, inputs ? {}, outputs ? {} }:
        let
          declaration = builtins.fromTOML (builtins.readFile (self + "/organization.toml"));
          declared = declaration.machines or [];
          directory = machine: self + "/${machine.config or "machines/${machine.name}"}";
          whole = machine: machine ? template || builtins.pathExists (directory machine + "/configuration.nix");
          onTailscale = host: nixpkgs.lib.hasSuffix ".ts.net" host || nixpkgs.lib.hasPrefix "fd7a:115c:a1e0:" host
            || builtins.match "100\\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\\..*" host != null;
          own = outputs.nixosConfigurations or {};
          twice = map (machine: machine.name) (builtins.filter (machine: whole machine && own ? ${machine.name}) declared);
          machines = builtins.listToAttrs (map (machine: {
            name = machine.name;
            value = mkMachine {
              inherit self inputs;
              hostName = machine.name;
              specialArgs = { inherit machine declaration; };
              machineDir = directory machine;
              modules = nixpkgs.lib.optional (onTailscale (machine.host or "")) { ryra.tailscale.joined = true; }
              ++ nixpkgs.lib.concatMap (stack:
                builtins.filter (path: nixpkgs.lib.hasSuffix ".nix" (toString path))
                  (nixpkgs.lib.filesystem.listFilesRecursive (self + "/stacks/${stack}"))
              ) (nixpkgs.lib.unique ((machine.stacks or []) ++ nixpkgs.lib.concatMap
                (group: group.stacks or [])
                (builtins.filter (group: builtins.elem group.name
                  ((machine.access or []) ++ (machine.admin or []))) (declaration.groups or []))));
            };
          }) (builtins.filter whole declared));
          theirs = builtins.listToAttrs (map (machine: {
            name = machine.name;
            value = withApps { inherit inputs; host = own.${machine.name}; machineDir = directory machine; };
          }) (builtins.filter (machine: !whole machine && own ? ${machine.name}
            && builtins.pathExists (directory machine + "/modules/ryra/services.json")) declared));
          # Refused in each output that names machines rather than around them all: a flake's
          # outputs have to be an attribute set before `self` exists to read organization.toml from.
          once = built: if twice == [] then built else throw ''
            organization.toml declares ${builtins.concatStringsSep ", " twice} with Ryra's machine template, and this flake's own outputs build nixosConfigurations of the same name, so there are two machines for one name.
            To keep your own host, which then takes only the apps Ryra lists for it, remove the template from its entry in organization.toml and the configuration.nix from its directory there. To have Ryra's template build it, remove your own host.'';
        in outputs // {
          nixosConfigurations = once (nixpkgs.lib.foldl' (built: machine:
            if builtins.any (name: built ? ${name}) (builtins.attrNames machine.nixosConfigurations)
            then throw "Ryra machine names collide with a generated HTTPS bootstrap output. Rename the conflicting machine."
            else built // machine.nixosConfigurations
          ) {} (builtins.attrValues machines) // own
            // builtins.mapAttrs (_: machine: machine.nixosConfiguration) theirs);
          ryraCatalog = once (builtins.mapAttrs (_: machine: machine.ryraCatalog) (machines // theirs)
            // outputs.ryraCatalog or {});
          # `nix flake check` builds every declared machine, which is what an organization's CI runs.
          checks = nixpkgs.lib.recursiveUpdate (nixpkgs.lib.foldl' (checks: name:
            let toplevel = machines.${name}.nixosConfigurations.${name}.config.system.build.toplevel;
            in nixpkgs.lib.recursiveUpdate checks { ${toplevel.system}.${name} = toplevel; }
          ) {} (builtins.attrNames machines)) (outputs.checks or {});
        };
    in {
      lib = {
        inherit mkMachine mkOrganization;
        mkAdapter = { pkgs, name, src }: import ./adapters/package.nix { inherit pkgs src; service = name; };
        checkAuth = import ./checks/auth.nix;
        authLiveTest = import ./checks/auth-live.nix;
        withServices = { pkgs, package, services ? self.ryraServices, index ? self.index // { services = serviceIndex services; } }:
          let adapters = map (svc: svc.package pkgs)
            (builtins.filter (svc: svc ? package) (builtins.attrValues services));
          in pkgs.symlinkJoin {
            name = "ryra-with-catalog";
            paths = [ package ] ++ adapters;
            nativeBuildInputs = [ pkgs.makeWrapper ];
            postBuild = ''
              wrapProgram "$out/bin/ryra" \
                --set RYRA_CATALOG_INDEX ${pkgs.writeText "catalog.json" (builtins.toJSON index)} \
                --prefix PATH : ${pkgs.lib.makeBinPath adapters}
            '';
          };
      };
      nixosModules = {
        services = import ./lib/services-module.nix;
        auth-authelia-lldap = import ./lib/auth-provider.nix;
        backup-restic = import ./lib/backup-providers/restic.nix;
        default = {
          imports = [
            disko.nixosModules.disko
            sops-nix.nixosModules.sops
            ./modules/default.nix
          ];
        };
        azure = import ./modules/azure.nix;
        azure-guest = import ./modules/azure-guest.nix;
        own = import ./modules/own.nix;
        confidential = import ./modules/confidential.nix;
        azure-image = import ./modules/azure-image;
        cloud-init = import ./modules/cloud-init.nix;
        qemu = import ./modules/qemu.nix;
        lima-boot = import ./modules/lima-boot.nix;
        lima = {
          imports = [
            (sharedInputs.lima + "/lima-init.nix")
            ./modules/lima.nix
          ];
        };
      };
      ryraServices = builtins.listToAttrs (map (name: {
        inherit name; value = import (./services + "/${name}");
      }) (directories ./services));
      index = {
        services = serviceIndex self.ryraServices;
        machines = builtins.listToAttrs (map (name: {
          inherit name;
          value = (import (./machines + "/${name}/catalog.nix")) // { directory = "machines/${name}"; };
        }) (directories ./machines));
      };
      templates = builtins.mapAttrs (name: meta: {
        path = ./machines + "/${name}";
        description = meta.summary;
        welcomeText = meta.description;
      }) self.index.machines // nixpkgs.lib.optionalAttrs (self.index.machines ? base) { default = self.templates.base; };
      packages = nixpkgs.lib.genAttrs [ "aarch64-darwin" "aarch64-linux" "x86_64-linux" ] (system:
        builtins.mapAttrs (_: svc: svc.package nixpkgs.legacyPackages.${system})
          (nixpkgs.lib.filterAttrs (_: svc: svc ? package) self.ryraServices));
      validate = builtins.concatLists (builtins.attrValues (builtins.mapAttrs (name: svc:
        let
          meta = svc.meta or {};
          missing = field: if meta ? ${field} then [] else [ "${name}: missing meta.${field}." ];
          # An organization that helps is reached, never installed or signed in to: it brings no code of its own.
          beside = builtins.filter (part: part != null) [
            (if svc ? module then "a module" else null)
            (if svc ? package then "a package" else null)
            (if meta ? auth then "meta.auth" else null)
            (if meta ? adapters then "meta.adapters" else null)
          ];
          helps = nixpkgs.lib.optional (beside != [])
              "${name}: meta.help stands beside ${builtins.concatStringsSep ", " beside}. An organization that helps is nothing to install or sign in to."
            ++ nixpkgs.lib.optional (!nixpkgs.lib.hasPrefix "https://" (meta.help.website or ""))
              "${name}: meta.help.website is no https:// address."
            ++ nixpkgs.lib.optional (nixpkgs.lib.take 1 (meta.tags or []) != [ "help" ])
              "${name}: the first of meta.tags is help for an organization that helps.";
        in missing "summary" ++ (if svc ? module then missing "optionRoot" else [])
          ++ (if meta ? help then helps
            else nixpkgs.lib.optional (builtins.elem "help" (meta.tags or []))
              "${name}: the tag help is for an entry with meta.help.")
      ) self.ryraServices));
      checks.x86_64-linux.computer-control = import ./tests/computer-control.nix {
        desktop = (mkMachine { self = ./machines/base; }).nixosConfigurations.machine;
      };
      checks.x86_64-linux.deployment-health = import ./tests/deployment.nix {
        pkgs = nixpkgs.legacyPackages.x86_64-linux;
        machine = mkMachine { self = ./tests/guided-network/machine; };
      };
      # What Ryra's package cache publishes: a machine of this template shares its packages.
      checks.x86_64-linux.base-machine = cached "x86_64-linux";
      checks.aarch64-linux.base-machine = cached "aarch64-linux";
    };
}
