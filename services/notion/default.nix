{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "notion"; };
  meta = {
    title = "Notion";
    summary = "Pages and databases of a Notion workspace";
    tags = [ "productivity" ];
    url = "https://www.notion.com";
    adapters.notion = {
      label = "Notion";
      command = [ "ryra-adapter-notion" ];
      connection = "notion";
      views.pages = {
        label = "Pages of a database";
        parameters.database = "the database, by its name or its data source's id";
        required = [ "database" ];
        # Chosen among the databases the token reaches, or typed.
        choices.database = "databases";
        # A new page with its title, in the status or select column of a board grouped by one
        # named Status.
        adds = [ "status" ];
        # Notion keeps a page it trashes for a while, where it can be restored.
        removes = "trash";
        changes = [ "status" ];
        # Words found in the pages' titles by Notion itself.
        finds = true;
      };
      views.databases = {
        label = "Databases you can reach";
        parameters = { };
        finds = true;
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.notion = {
      label = "Notion";
      why = "Read, add, move and trash pages in your Notion workspace, with your own access or a connection's.";
      connect = {
        kind = "token";
        page = "https://www.notion.so/developers/tokens";
        scopes = "A personal access token with the Notion API capability reaches what you can. An internal connection's API token works too, for the pages shared with that connection.";
        fields = [ "token" ];
      };
      verify = {
        url = "https://api.notion.com/v1/users/me";
        headers = { Authorization = "Bearer {token}"; Notion-Version = "2026-03-11"; };
        present = [ "/id" ];
        require."/object" = "user";
      };
      # As Notion's own CLI reads it.
      environment.NOTION_API_TOKEN = "token";
    };
  };
}
