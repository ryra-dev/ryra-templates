{
  meta = {
    title = "Blender";
    summary = "3D modelling, animation and rendering, which an agent can script and render without a screen. Renders much faster with a GPU";
    tags = [ "programs" "design" ];
    url = "https://www.blender.org";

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
      environment.systemPackages = [ pkgs.blender ];
    };
}
