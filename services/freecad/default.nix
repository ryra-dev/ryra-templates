{
  meta = {
    title = "FreeCAD";
    summary = "Parametric CAD for parts and assemblies, reading and writing STEP and DXF";
    category = "design";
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
