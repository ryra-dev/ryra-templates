# A connection only. An agent gets the token and secret through `ryra integrations run` and
# calls Domeneshop's API itself: https://api.domeneshop.no/docs describes it. The API takes the
# two as HTTP Basic authentication, which Ryra's verify does not send, so nothing is verified.
{
  meta = {
    title = "Domeneshop";
    summary = "Domains and DNS records at the Norwegian registrar, and its invoices";
    tags = [ "network" ];
    url = "https://domene.shop";
    auth.domeneshop = {
      label = "Domeneshop";
      why = "Read your domains and invoices and change DNS records as you. Domeneshop is a registrar in Norway.";
      connect = {
        kind = "token";
        page = "https://www.domeneshop.no/admin?view=api";
        scopes = "A token and its secret reach every domain of the account, DNS records included. Domeneshop offers no narrower one.";
        fields = [ "token" "secret" ];
      };
      environment = {
        DOMENESHOP_API_TOKEN = "token";
        DOMENESHOP_API_SECRET = "secret";
      };
    };
  };
}
