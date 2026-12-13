{
  meta = {
    title = "Hostinger";
    summary = "The servers, domains and websites of your Hostinger account";
    category = "cloud";
    url = "https://www.hostinger.com";
    auth.hostinger = {
      label = "Hostinger";
      why = "Let your agents and tools use your Hostinger account: its servers, domains, DNS and websites.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://hpanel.hostinger.com/profile/api";
        scopes = "A token can do everything its owner can in the account, purchases included, so give it an expiry.";
        fields = [ "token" ];
      };
      verify = {
        url = "https://developers.hostinger.com/api/vps/v1/data-centers";
        headers.Authorization = "Bearer {token}";
        present = [ "/0/id" ];
      };
      environment.HOSTINGER_API_TOKEN = "token";
    };
  };
}
