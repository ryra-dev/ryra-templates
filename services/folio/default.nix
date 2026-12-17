# Folio's API, https://api.folio.no, read with a key the company makes in the bank. A key can
# prepare a payment and cannot send one, since Folio has a person sign each payment with BankID.
# The adapter only reads: an agent that is to attach a receipt or prepare a payment gets the key
# through `ryra integrations run` and calls the API itself.
{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "folio"; };
  meta = {
    title = "Folio";
    summary = "The Norwegian business account: balances, transactions, receipts and payments";
    tags = [ "finance" ];
    url = "https://folio.no";
    adapters.folio = {
      label = "Folio";
      command = [ "ryra-adapter-folio" ];
      connection = "folio";
      views.transactions = {
        label = "Transactions, the newest first, from the month a year back";
        parameters = {
          account = "the account they are on, by its name or number, or every account where none is given";
          direction = "in for money that came in, out for money that went out, transfer for what moved between your own accounts, or all three where none is given";
          since = "the first day, as 2026-01-31, or the first of this month a year ago where none is given";
          until = "the last day, as 2026-12-31, or today where none is given";
        };
        choices.account = "accounts";
        # Folio reads between the days a view's filters on date leave, within since and until.
        # A list that reads this beside its notes hands on no filter, so there the two say it.
        filters.date = [ "greater" "at_least" "less" "at_most" ];
      };
      views.accounts = {
        label = "Accounts, with their balances";
        parameters = { };
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.folio = {
      label = "Folio";
      why = "Read your company's accounts and transactions, attach receipts and prepare payments. Folio is for companies in Norway, and a payment is sent only once you sign it with BankID.";
      connect = {
        kind = "token";
        page = "https://app.folio.no/til/api-tilgang";
        scopes = "A key reaches the whole company's account.";
        fields = [ "api_key" ];
      };
      verify = {
        url = "https://api.folio.no/v2/accounts";
        headers.Authorization = "Bearer {api_key}";
        present = [ "/accounts" ];
      };
      environment.FOLIO_API_KEY = "api_key";
    };
  };
}
