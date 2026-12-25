{
  meta = {
    title = "FFmpeg";
    summary = "Cut, join, convert and export video and sound from the command line";
    tags = [ "design" ];
    url = "https://ffmpeg.org";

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
      environment.systemPackages = [ pkgs.ffmpeg ];
    };
}
