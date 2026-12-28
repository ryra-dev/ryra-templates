{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "hetzner"; };
  meta = {
    title = "Hetzner";
    summary = "The servers of a Hetzner Cloud project";
    tags = [ "cloud" "servers" ];
    url = "https://www.hetzner.com/cloud";
    adapters.hetzner = {
      label = "Hetzner";
      command = [ "ryra-adapter-hetzner" ];
      connection = "hetzner";
      views.servers = {
        label = "Servers";
        parameters = { };
        # Found by words in a server's name or address.
        finds = true;
      };
      views.server-types = {
        label = "Server types";
        parameters = { };
        # Found by words in a type's name.
        finds = true;
      };
      # Which project a token reaches, for the row of a connected account.
      views.account = {
        label = "Project";
        parameters = { };
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    server = builtins.fromJSON (builtins.readFile ./server.json);
    auth.hetzner = {
      label = "Hetzner";
      why = "Let your agents and tools use one Hetzner Cloud project: its servers, networks, volumes and firewalls.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://console.hetzner.cloud/projects";
        scopes = "Open the project, then Security, API tokens. A token reaches that one project: choose Read to look, Read & Write to create and change servers.";
        fields = [ "token" ];
      };
      verify = {
        url = "https://api.hetzner.cloud/v1/locations";
        headers.Authorization = "Bearer {token}";
        present = [ "/locations/0/id" ];
      };
      environment.HCLOUD_TOKEN = "token";
    };
  };
}
