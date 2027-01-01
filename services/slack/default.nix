let
  # The app a person makes in their own workspace to hold the token: user scopes only, so the
  # token acts as them, and no rotation, so it does not expire after twelve hours.
  manifest = builtins.toJSON {
    display_information.name = "Ryra";
    oauth_config.scopes.user = [
      "channels:history" "channels:read" "groups:history" "groups:read" "im:history" "im:read"
      "mpim:history" "mpim:read" "users:read" "search:read" "chat:write"
    ];
    settings = { org_deploy_enabled = false; socket_mode_enabled = false; token_rotation_enabled = false; };
  };
  encoded = builtins.replaceStrings
    [ "{" "}" "\"" ":" "," "[" "]" ] [ "%7B" "%7D" "%22" "%3A" "%2C" "%5B" "%5D" ] manifest;
in
{
  meta = {
    title = "Slack";
    summary = "Read and send messages in a Slack workspace as yourself";
    tags = [ "communication" ];
    url = "https://slack.com";
    auth.slack = {
      label = "Slack";
      why = "Read your channels and messages, search them and send messages as yourself in one Slack workspace.";
      connect = {
        kind = "token";
        page = "https://api.slack.com/apps?new_app=1&manifest_json=${encoded}";
        scopes = ''
          1. Create the app this page fills in and choose your workspace. A workspace that approves apps asks an admin first.
          2. Install it under **Install App**.
          3. Paste its **User OAuth Token** below, which starts xoxp-.
        '';
        fields = [ "token" ];
      };
      verify = {
        url = "https://slack.com/api/auth.test";
        form.token = "{token}";
        present = [ "/user_id" "/team_id" ];
        require."/ok" = true;
      };
      environment.SLACK_TOKEN = "token";
    };
  };
}
