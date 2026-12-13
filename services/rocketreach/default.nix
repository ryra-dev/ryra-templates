# A connection only. RocketReach's API finds and looks up people and companies, each lookup
# spending the account's credits, and lists nothing the account keeps, so there is no view that
# could open without spending them. An agent gets the key through `ryra integrations run` and
# calls the API, or RocketReach's own CLI, which reads ROCKETREACH_API_KEY, itself.
{
  meta = {
    title = "RocketReach";
    summary = "Find people's and companies' contact details with your RocketReach credits";
    category = "sales";
    url = "https://rocketreach.co";
    auth.rocketreach = {
      label = "RocketReach";
      why = "Look up people and companies as your account. Each lookup spends your RocketReach credits; connecting spends none.";
      connect = {
        kind = "token";
        page = "https://rocketreach.co/account?section=nav_gen_api";
        scopes = "The key is under My API Key on the API account page and reaches the whole account and its credits.";
        fields = [ "api_key" ];
      };
      verify = {
        url = "https://api.rocketreach.co/api/v2/account/";
        headers.Api-Key = "{api_key}";
        present = [ "/id" ];
      };
      environment.ROCKETREACH_API_KEY = "api_key";
    };
  };
}
