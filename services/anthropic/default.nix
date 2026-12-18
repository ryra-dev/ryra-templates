{
  meta = {
    title = "Anthropic";
    summary = "Use your organization's Anthropic API account";
    tags = [ "ai" ];
    url = "https://console.anthropic.com";
    auth.anthropic = {
      label = "Anthropic API";
      why = "Use your organization's Anthropic API key from this machine.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://console.anthropic.com/settings/keys";
        scopes = "Create a key in the Anthropic workspace you want to use.";
        fields = [ "api_key" ];
      };
      verify = {
        url = "https://api.anthropic.com/v1/models";
        headers.x-api-key = "{api_key}";
        headers.anthropic-version = "2023-06-01";
        present = [ "/data/0/id" ];
      };
      environment.ANTHROPIC_API_KEY = "api_key";
    };
  };
}
