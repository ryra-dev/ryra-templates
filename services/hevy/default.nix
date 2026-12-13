{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "hevy"; };
  meta = {
    title = "Hevy";
    summary = "Your workouts and routines from the gym tracker";
    category = "health";
    url = "https://www.hevyapp.com";
    adapters.hevy = {
      label = "Hevy";
      command = [ "ryra-adapter-hevy" ];
      connection = "hevy";
      views.workouts = {
        label = "Workouts, the newest first";
        parameters = { };
      };
      views.routines = {
        label = "Routines, with their folders";
        parameters = { };
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.hevy = {
      label = "Hevy";
      why = "Read your workouts and routines. The key can also change them, so keep it to yourself.";
      connect = {
        kind = "token";
        page = "https://developers.hevy.com/api-key";
        scopes = "API keys come with Hevy Pro. A key reaches the whole account; Hevy offers no narrower one.";
        fields = [ "api_key" ];
      };
      verify = {
        url = "https://api.hevyapp.com/v1/user/info";
        headers.api-key = "{api_key}";
        present = [ "/data/id" ];
      };
      environment.HEVY_API_KEY = "api_key";
    };
  };
}
