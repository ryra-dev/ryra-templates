let
  # PostHog's private API is on the cloud's own address, not on the `.i.` address its snippets
  # send events to, and a personal API key is good in the cloud that made it only.
  cloud = region: name: {
    label = "PostHog ${name}";
    why = "Let your agents read and change your PostHog projects as you, through the API at https://${region}.posthog.com.";
    connect = {
      kind = "token";
      page = "https://${region}.posthog.com/settings/user-api-keys";
      scopes = "Choose the scopes your agents need, and include User: Read so Ryra can check the key. Your PostHog address shows the cloud you are in.";
      fields = [ "api_key" ];
    };
    verify = {
      url = "https://${region}.posthog.com/api/users/@me/";
      headers.Authorization = "Bearer {api_key}";
      present = [ "/uuid" ];
    };
    driver.command = [ "ryra-adapter-posthog" region ];
    environment.POSTHOG_PERSONAL_API_KEY = "api_key";
  };
in
{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "posthog"; };
  meta = {
    title = "PostHog";
    summary = "Product analytics, feature flags and experiments, for your agents to use as you";
    tags = [ "development" ];
    url = "https://posthog.com";
    auth.posthog-us = cloud "us" "US Cloud";
    auth.posthog-eu = cloud "eu" "EU Cloud";
  };
}
