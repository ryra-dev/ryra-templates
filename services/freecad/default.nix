{
  meta = {
    title = "FreeCAD";
    summary = "Architecture (BIM) and parametric CAD, for buildings and parts, reading and writing IFC, STEP and DXF";
    tags = [ "programs" "design" ];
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
