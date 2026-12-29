{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "supabase"; };
  meta = {
    title = "Supabase CLI";
    summary = "The Supabase CLI, and the projects of your Supabase account";
    tags = [ "development" "cloud" ];
    url = "https://supabase.com";
    adapters.supabase = {
      label = "Supabase";
      command = [ "ryra-adapter-supabase" ];
      connection = "supabase";
      views.projects = {
        label = "Projects";
        parameters = { };
        finds = true;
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
    auth.supabase = {
      label = "Supabase";
      why = "Manage the projects of your Supabase account through its Management API, as yourself. This reaches projects and their settings, not the rows of their databases.";
      connect = {
        kind = "token";
        page = "https://supabase.com/dashboard/account/tokens";
        scopes = "A personal access token acts as you in every organization you belong to.";
        fields = [ "token" ];
      };
      verify = {
        url = "https://api.supabase.com/v1/profile";
        headers.Authorization = "Bearer {token}";
        present = [ "/gotrue_id" ];
      };
      environment.SUPABASE_ACCESS_TOKEN = "token";
    };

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
      environment.systemPackages = [ pkgs.supabase-cli ];
    };
}
