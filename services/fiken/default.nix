# Fiken's API, https://api.fiken.no/api/v2/docs. Fiken allows one request at a time and may ban
# a caller that sends several at once.
#
# Fiken keeps two ways in apart. A personal API key is for a customer's own use, and Fiken's
# terms forbid one in a third-party application: `fiken` is that key, which a person's own agent
# gets through `ryra integrations run` and calls Fiken with itself. An application signs in with
# OAuth2 as an app registered with Fiken, so Ryra's adapter reads through `fiken-signin`: a
# public client with PKCE, as Fiken asks of an app that runs on a person's own device. The
# registration is the publisher's, read from the environment or the publisher file as Canva's
# is, and nobody's own credential is ever here.
{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "fiken"; };
  meta = {
    title = "Fiken";
    summary = "Accounting for small Norwegian businesses: invoices, purchases, contacts and the ledger";
    tags = [ "finance" ];
    url = "https://fiken.no";
    adapters.fiken = {
      label = "Fiken";
      command = [ "ryra-adapter-fiken" ];
      connection = "fiken-signin";
      views.invoices = {
        label = "Invoices you have sent, the newest first";
        parameters.company = "the company, by its name or organization number, needed only where you have several";
        choices.company = "companies";
        # What Fiken narrows by itself: the days a view's filters on these dates leave, and
        # whether an invoice is settled.
        filters = {
          issued = [ "greater" "at_least" "less" "at_most" ];
          due = [ "greater" "at_least" "less" "at_most" ];
          paid = [ "is" ];
        };
      };
      views.purchases = {
        label = "Purchases, the newest first";
        parameters.company = "the company, by its name or organization number, needed only where you have several";
        choices.company = "companies";
        filters = {
          date = [ "greater" "at_least" "less" "at_most" ];
          paid = [ "is" ];
        };
      };
      views.accounts = {
        label = "Accounts of the ledger, with their balances";
        parameters = {
          company = "the company, by its name or organization number, needed only where you have several";
          date = "the day the balances are of, as 2026-12-31, or today where none is given";
        };
        choices.company = "companies";
      };
      views.companies = {
        label = "Companies";
        parameters = { };
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.fiken = {
      label = "Fiken, with an API key";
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
    auth.fiken-signin = {
      label = "Fiken";
      why = "See your company's invoices, purchases and ledger accounts in Ryra, which only reads them. Which of your companies it reaches is yours to change in Fiken, under Rediger konto, Sikkerhet, and Fiken charges each company 99 kr a month for API access, ordered under Innstillinger, Moduler.";
      settings."/connect/profile/client_id" = {
        env = "RYRA_FIKEN_CLIENT_ID";
        file = { env = "RYRA_FIKEN_CLIENT_FILE"; config = "ryra/publisher/fiken.json"; pointer = "/client_id"; };
      };
      environment.FIKEN_ACCESS_TOKEN = "access_token";
      connect = {
        kind = "oauth2";
        profile = {
          authorize = "https://fiken.no/oauth/authorize";
          token = "https://fiken.no/oauth/token";
          client_id = "";
          identity = {
            url = "https://api.fiken.no/api/v2/user";
            subject = "/email";
            label = [ "/email" ];
          };
          # Fiken's sign-in takes no scope: it reaches the companies its person lets the app
          # into. Fiken's own metadata names these three, which a token may come back with unasked.
          implicit_scopes = [ "openid" "email" "offline_access" ];
        };
      };
    };
  };
}
