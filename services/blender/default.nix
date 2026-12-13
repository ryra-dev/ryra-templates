{
  meta = {
    title = "Blender";
    summary = "3D modelling, animation and rendering, which an agent can script and render without a screen";
    category = "design";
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
