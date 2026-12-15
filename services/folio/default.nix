# A connection only. An agent gets the key through `ryra integrations run` and calls Folio's
# API itself: https://api.folio.no describes it. A key can prepare a payment and cannot send
# one, since Folio has a person sign each payment with BankID.
{
  meta = {
    title = "Folio";
    summary = "The Norwegian business account: balances, transactions, receipts and payments";
    tags = [ "finance" ];
    url = "https://folio.no";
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
