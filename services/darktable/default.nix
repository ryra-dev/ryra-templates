{
  meta = {
    title = "darktable";
    summary = "Develop RAW photos, and give a whole folder the same look from the command line";
    tags = [ "programs" "design" ];
    url = "https://www.darktable.org";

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
      environment.systemPackages = [ pkgs.darktable ];
    };
}
