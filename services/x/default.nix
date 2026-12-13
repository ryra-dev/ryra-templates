{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "x"; };
  meta = {
    title = "X";
    summary = "Search and read public posts on X (Twitter)";
    tags = [ "communication" ];
    url = "https://x.com";
    adapters.x = {
      label = "X";
      command = [ "ryra-adapter-x" ];
      connection = "x";
      views.posts = {
        label = "Posts from the last seven days that match a search";
        parameters.search = "what X searches for, such as words, a #hashtag or from:handle";
        required = [ "search" ];
      };
    };
    auth.x = {
      label = "X";
      why = "Search and read public posts using your X developer app.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://console.x.com";
        scopes = "Create a developer app and copy the Bearer Token from its Keys and tokens. X bills that app for every post read, so add credits and set a spending limit there. Timelines, bookmarks and posting are not included.";
        fields = [ "bearer_token" ];
      };
      # The app's own usage count: it answers any working app token and reads no posts.
      verify = {
        url = "https://api.x.com/2/usage/tweets?days=1";
        headers.Authorization = "Bearer {bearer_token}";
        present = [ "/data" ];
      };
      environment.X_BEARER_TOKEN = "bearer_token";
    };
  };
}
