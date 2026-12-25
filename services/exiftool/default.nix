{
  meta = {
    title = "ExifTool";
    summary = "Read, change and remove what a photo's file says about it, such as when and where it was taken";
    tags = [ "design" ];
    url = "https://exiftool.org";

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
      environment.systemPackages = [ pkgs.exiftool ];
    };
}
