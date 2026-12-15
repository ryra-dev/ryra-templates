# A connection only. An agent gets the key through `ryra integrations run` and calls Fiken's
# API itself: https://api.fiken.no/api/v2/docs describes it. Fiken allows one request at a time
# for a key and may ban one that sends several at once.
#
# Fiken offers personal API keys to customers for their own use and forbids them in third-party
# applications, which are to use OAuth2 with an app Fiken has approved. This is the person's own
# key on their own machine. An adapter of Ryra's that read Fiken with it would be the other case.
{
  meta = {
    title = "Fiken";
    summary = "Accounting for small Norwegian businesses: invoices, purchases, contacts and the ledger";
    tags = [ "finance" ];
    url = "https://fiken.no";
    auth.fiken = {
      label = "Fiken";
      why = "Read and keep your Fiken accounts as you. Fiken is for businesses in Norway.";
      connect = {
        kind = "token";
        page = "https://fiken.no";
        scopes = "The key is under Rediger konto, API, Personlige API-nøkler, and reaches every company you do. Fiken charges each company 99 kr a month for API access, ordered under Innstillinger, Moduler.";
        fields = [ "api_key" ];
      };
      verify = {
        url = "https://api.fiken.no/api/v2/user";
        headers.Authorization = "Bearer {api_key}";
        present = [ "/email" ];
      };
      environment.FIKEN_API_KEY = "api_key";
    };
  };
}
