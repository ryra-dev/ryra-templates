# Beyond its view of domains, an agent gets the token and secret through `ryra integrations run`
# and calls Domeneshop's API itself: https://api.domeneshop.no/docs describes it.
{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "domeneshop"; };
  meta = {
    title = "Domeneshop";
    summary = "Domains and DNS records at the Norwegian registrar, and its invoices";
    tags = [ "network" ];
    url = "https://domene.shop";
    adapters.domeneshop = {
      label = "Domeneshop";
      command = [ "ryra-adapter-domeneshop" ];
      connection = "domeneshop";
      views.domains = {
        label = "Your domains";
        parameters = { };
        finds = true;
      };
    };
    auth.domeneshop = {
      label = "Domeneshop";
      why = "Read your domains and invoices and change DNS records as you. Domeneshop is a registrar in Norway.";
      connect = {
        kind = "token";
        page = "https://www.domeneshop.no/admin?view=api";
        scopes = "A token and its secret reach every domain of the account, DNS records included. Domeneshop offers no narrower one.";
        fields = [ "token" "secret" ];
      };
      # The API takes the two as HTTP Basic authentication, which a fixed request cannot send.
      verify = { adapter = "domeneshop"; view = "domains"; };
      environment = {
        DOMENESHOP_API_TOKEN = "token";
        DOMENESHOP_API_SECRET = "secret";
      };
    };
  };
}
