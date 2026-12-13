{
  meta = {
    title = "FreeCAD";
    summary = "Parametric CAD for parts and assemblies, reading and writing STEP and DXF";
    tags = [ "design" ];
    url = "https://www.freecad.org";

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
      environment.systemPackages = [ pkgs.freecad ];
    };
}
