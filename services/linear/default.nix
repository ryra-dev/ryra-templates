{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "linear"; };
  meta = {
    title = "Linear";
    summary = "Your Linear teams' issues, as boards and lists";
    tags = [ "productivity" "development" ];
    url = "https://linear.app";
    adapters.linear = {
      label = "Linear";
      command = [ "ryra-adapter-linear" ];
      connection = "linear";
      views.issues = {
        label = "Issues of a team";
        parameters.team = "the team, by its name or key";
        required = [ "team" ];
        choices.team = "teams";
        adds = [ "state" "priority" "labels" "due" ];
        # Linear's delete moves an issue to its trash, where it can be restored.
        removes = "trash";
        changes = [ "state" ];
        filters = let range = [ "greater" "at_least" "less" "at_most" ]; in {
          state = [ "is" ];
          assignee = [ "is" ];
          labels = [ "has" ];
          priority = [ "is" ];
          due = range;
          created = range;
          updated = range;
        };
        finds = true;
        # Beside notes a team's issues are read whole and matched by the name of their project.
        matches.key = "project";
      };
      views.teams = {
        label = "Teams";
        parameters = { };
        finds = true;
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.linear = {
      label = "Linear";
      why = "Read, create, move and trash issues in your teams.";
      connect = {
        kind = "token";
        page = "https://linear.app/settings/account/security";
        scopes = "Create a personal API key. Read access shows boards, adding issues needs permission to create them too, and a key can be limited to some teams.";
        fields = [ "key" ];
      };
      # The query is { viewer { id } }. Linear refuses a GET without this second header.
      verify = {
        url = "https://api.linear.app/graphql?query=%7Bviewer%7Bid%7D%7D";
        headers = {
          Authorization = "{key}";
          apollo-require-preflight = "true";
        };
        present = [ "/data/viewer/id" ];
      };
      environment.LINEAR_API_KEY = "key";
    };
  };
}
