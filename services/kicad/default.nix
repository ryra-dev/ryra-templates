{
  meta = {
    title = "KiCad";
    summary = "Schematics and circuit boards, with exports from the command line";
    category = "design";
    url = "https://www.kicad.org";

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
      environment.systemPackages = [ pkgs.kicad ];
    };
}
