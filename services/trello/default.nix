{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "trello"; };
  meta = {
    title = "Trello";
    summary = "Your Trello boards and their cards";
    tags = [ "productivity" ];
    url = "https://trello.com";
    adapters.trello = {
      label = "Trello";
      command = [ "ryra-adapter-trello" ];
      connection = "trello";
      views.cards = {
        label = "Cards of a board";
        parameters.board = "the board";
        required = [ "board" ];
        choices.board = "boards";
        adds = [ "list" "labels" "due" ];
        removes = "archive";
        changes = [ "list" ];
      };
      views.boards = {
        label = "Boards";
        parameters = { };
        finds = true;
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.trello = {
      label = "Trello";
      why = "Read your boards, and add, move and archive cards on them.";
      connect = {
        kind = "token";
        page = "https://trello.com/power-ups/admin";
        scopes = "Make a Power-Up for your workspace and copy the API key from its API key tab, then follow the Token link beside it and allow access to make a token.";
        fields = [ "key" "token" ];
      };
      verify = {
        url = "https://api.trello.com/1/members/me?fields=id,username";
        headers.Authorization = "OAuth oauth_consumer_key=\"{key}\", oauth_token=\"{token}\"";
        present = [ "/id" ];
      };
      environment = {
        TRELLO_API_KEY = "key";
        TRELLO_TOKEN = "token";
      };
    };
  };
}
