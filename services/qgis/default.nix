{
  meta = {
    title = "QGIS";
    summary = "Make maps and analyse geographic data, which an agent can script without a screen";
    tags = [ "programs" "design" ];
    url = "https://qgis.org";

    optionRoot = [ ];
    stateless = true;
    needs = [ ];
    provides = [ ];
    secrets = { };
    secretAliases = { };
  };

  module =
    { ... }:
    { lib, pkgs, ... }:
    {
      environment.systemPackages = [
        pkgs.qgis
        (lib.hiPrio (
          pkgs.writeShellScriptBin "qgis_process" ''
            [ -n "$DISPLAY$WAYLAND_DISPLAY" ] || export QT_QPA_PLATFORM=offscreen
            exec ${pkgs.qgis}/bin/qgis_process "$@"
          ''
        ))
      ];
    };
}
