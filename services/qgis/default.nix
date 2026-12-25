{
  meta = {
    title = "QGIS";
    summary = "Make maps and analyse geographic data, which an agent can script without a screen";
    tags = [ "design" ];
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
    { pkgs, ... }:
    {
      environment.systemPackages = [ pkgs.qgis ];
    };
}
