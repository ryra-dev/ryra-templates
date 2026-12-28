{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "hostinger"; };
  meta = {
    title = "Hostinger";
    summary = "The servers, domains and websites of your Hostinger account";
    tags = [ "cloud" "servers" ];
    url = "https://www.hostinger.com";
    adapters.hostinger = {
      label = "Hostinger";
      command = [ "ryra-adapter-hostinger" ];
      connection = "hostinger";
      views.servers = {
        label = "Servers";
        parameters = { };
      };
      views.domains = {
        label = "Domains";
        parameters = { };
      };
      # Whose token it is, for the row of a connected account.
      views.account = {
        label = "Account";
        parameters = { };
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    server = builtins.fromJSON (builtins.readFile ./server.json);
    auth.hostinger = {
      label = "Hostinger";
      why = "Let your agents and tools use your Hostinger account: its servers, domains, DNS and websites.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://hpanel.hostinger.com/profile/api";
        scopes = "A token can do everything its owner can in the account, purchases included, so give it an expiry.";
        fields = [ "token" ];
      };
      verify = {
        url = "https://developers.hostinger.com/api/vps/v1/data-centers";
        headers.Authorization = "Bearer {token}";
        present = [ "/0/id" ];
      };
      driver.command = [ "ryra-adapter-hostinger" "auth" ];
      environment.HOSTINGER_API_TOKEN = "token";
    };
  };
}
