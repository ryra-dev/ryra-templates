let
  # A Google project of its own: health scopes are restricted ones, and asking for them in the
  # project behind the Google Workspace connection would put that one under their review too.
  registered = field: {
    env = "RYRA_GOOGLE_HEALTH_${if field == "client_id" then "CLIENT_ID" else "CLIENT_SECRET"}";
    file = { env = "RYRA_GOOGLE_HEALTH_CLIENT_FILE"; config = "ryra/publisher/google-health.json"; pointer = "/installed/${field}"; };
  };
in
{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "google-health"; };
  meta = {
    title = "Google Health";
    summary = "Your days, sleep and workouts from a Fitbit or Pixel Watch";
    tags = [ "health" ];
    url = "https://health.google";
    adapters.google-health = {
      label = "Google Health";
      command = [ "ryra-adapter-google-health" ];
      connection = "google-health";
      views.days = {
        label = "Days, with steps, heart and weight, the newest first";
        parameters = { };
      };
      views.sleep = {
        label = "Sleep, the newest first";
        parameters = { };
      };
      views.workouts = {
        label = "Workouts, the newest first";
        parameters = { };
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.google-health = {
      label = "Google Health";
      why = "Read your activity, sleep, heart and weight. Nothing can be changed. For now it needs a Google client of your own.";
      settings = {
        "/connect/profile/client_id" = registered "client_id";
        "/connect/profile/client_secret" = registered "client_secret";
      };
      environment.GOOGLE_HEALTH_ACCESS_TOKEN = "access_token";
      connect = {
        kind = "oauth2";
        profile = {
          authorize = "https://accounts.google.com/o/oauth2/v2/auth";
          token = "https://oauth2.googleapis.com/token";
          client_id = "";
          client_secret = null;
          identity = {
            url = "https://openidconnect.googleapis.com/v1/userinfo";
            subject = "/sub";
            label = [ "/email" ];
            require."/email_verified" = true;
          };
          scope_aliases."https://www.googleapis.com/auth/userinfo.email" = "email";
          parameters = { access_type = "offline"; prompt = "consent select_account"; include_granted_scopes = "false"; };
          scopes = [
            "openid"
            "email"
            "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly"
            "https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly"
            "https://www.googleapis.com/auth/googlehealth.sleep.readonly"
          ];
        };
      };
    };
  };
}
