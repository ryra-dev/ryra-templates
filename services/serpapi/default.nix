{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "serpapi"; };
  meta = {
    title = "Google Flights";
    summary = "Search flights and prices as Google Flights shows them, through SerpApi";
    tags = [ "productivity" ];
    url = "https://serpapi.com/google-flights-api";
    adapters.serpapi = {
      label = "SerpApi";
      command = [ "ryra-adapter-serpapi" ];
      connection = "serpapi";
      views.account = {
        label = "Account";
        parameters = { };
      };
    };
    auth.serpapi = {
      label = "SerpApi";
      why = "Search flights and read their prices. Each search counts against your SerpApi plan; connecting counts none.";
      connect = {
        kind = "token";
        page = "https://serpapi.com/manage-api-key";
        scopes = "The key reaches the whole SerpApi account. The free plan covers 250 searches a month.";
        fields = [ "api_key" ];
      };
      # The key is part of the address, so the check is a read through the adapter.
      verify = { adapter = "serpapi"; view = "account"; };
      environment.SERPAPI_API_KEY = "api_key";
    };
  };
}
