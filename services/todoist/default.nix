{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "todoist"; };
  meta = {
    title = "Todoist";
    summary = "Your Todoist tasks and projects, as boards and lists";
    tags = [ "productivity" ];
    url = "https://todoist.com";
    adapters.todoist = {
      label = "Todoist";
      command = [ "ryra-adapter-todoist" ];
      connection = "todoist";
      views.tasks = {
        label = "Tasks";
        parameters = {
          project = "the project they are in, every project where none is given";
          filter = "a Todoist filter they meet, such as today | overdue";
        };
        choices.project = "projects";
        adds = [ "labels" "priority" "due" "section" ];
        removes = "delete";
        changes = [ "section" ];
        filters.priority = [ "is" ];
        finds = true;
      };
      views.projects = {
        label = "Projects";
        parameters = { };
        finds = true;
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.todoist = {
      label = "Todoist";
      why = "Read, add, move and delete tasks in your projects.";
      connect = {
        kind = "token";
        page = "https://app.todoist.com/app/settings/integrations/developer";
        scopes = "Copy the API token. It reaches every project of your account.";
        fields = [ "token" ];
      };
      verify = {
        url = "https://api.todoist.com/api/v1/user";
        headers.Authorization = "Bearer {token}";
        present = [ "/id" "/email" ];
      };
      driver.command = [ "ryra-adapter-todoist" "auth" ];
      environment.TODOIST_API_TOKEN = "token";
    };
  };
}
