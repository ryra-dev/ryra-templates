{
  meta = {
    title = "ImageMagick";
    summary = "Crop, resize, convert and combine images from the command line";
    tags = [ "programs" "design" ];
    url = "https://imagemagick.org";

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
      environment.systemPackages = [ pkgs.imagemagick pkgs.ghostscript ];
    };
}
