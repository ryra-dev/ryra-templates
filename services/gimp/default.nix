{
  meta = {
    title = "GIMP";
    summary = "Retouch photos and work in layers, which an agent can script without a screen";
    tags = [ "programs" "design" ];
    url = "https://www.gimp.org";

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
      environment.systemPackages = [ pkgs.gimp ];
    };
}
