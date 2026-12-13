{
  meta = {
    title = "OpenSCAD";
    summary = "3D models written as code, exported to STL and 3MF";
    tags = [ "design" ];
    url = "https://openscad.org";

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
      environment.systemPackages = [ pkgs.openscad-unstable ];
    };
}
