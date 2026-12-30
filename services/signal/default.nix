{
  meta = {
    title = "Signal";
    summary = "Read and send Signal messages as yourself, through signal-cli linked to your phone. Signal has no official API, and signal-cli is not made by Signal";
    tags = [ "programs" "communication" ];
    url = "https://github.com/AsamK/signal-cli";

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
      environment.systemPackages = [ pkgs.signal-cli ];
    };
}
