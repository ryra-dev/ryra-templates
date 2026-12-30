let
  flake = builtins.getFlake ("path:" + toString ../.);
  pkgs = flake.inputs.nixpkgs.legacyPackages.${builtins.currentSystem};
  machine = pkgs.runCommand "ryra-machine" {} ''
    cp -r ${../machines/base} $out && chmod -R u+w $out
    echo '["ryra/nextcloud"]' > $out/modules/ryra/services.json
  '';
in (flake.lib.mkMachine { self = machine; }).nixosConfigurations.machine.config.system.build.toplevel.drvPath
