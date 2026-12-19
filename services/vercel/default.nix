{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "vercel"; };
  meta = {
    title = "Vercel";
    summary = "Deployments and projects of your Vercel account or team";
    tags = [ "development" "cloud" ];
    url = "https://vercel.com";
    adapters.vercel = {
      label = "Vercel";
      command = [ "ryra-adapter-vercel" ];
      connection = "vercel";
      views.deployments = {
        label = "Deployments";
        parameters = {
          project = "the project, by name";
          team = "the team's slug, or the token's own scope when left empty";
        };
        required = [ "project" ];
        choices.project = "projects";
        # Vercel narrows by a set of states, so a negated state is the others.
        filters.state = [ "is" ];
      };
      views.projects = {
        label = "Projects";
        parameters.team = "the team's slug, or the token's own scope when left empty";
        finds = true;
      };
      # Which team or account a token is of, for the row of a connected account.
      views.account = {
        label = "Account";
        parameters = { };
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.vercel = {
      label = "Vercel";
      why = "Read your deployments and projects, and let your agents use the Vercel API as you.";
      connect = {
        kind = "token";
        page = "https://vercel.com/account/tokens";
        scopes = "Choose the scope holding your projects: your own account or one team. A token can do everything its owner can there, so give it an expiry.";
        fields = [ "token" ];
      };
      verify = {
        url = "https://api.vercel.com/v2/user";
        headers.Authorization = "Bearer {token}";
        present = [ "/user/id" ];
      };
      environment.VERCEL_TOKEN = "token";
    };
  };
}
