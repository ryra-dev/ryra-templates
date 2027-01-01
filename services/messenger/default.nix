{
  meta = {
    title = "Messenger";
    summary = "Read and answer what people write to your Facebook Page and its Instagram account";
    tags = [ "communication" "sales" ];
    url = "https://www.messenger.com";
    auth.messenger = {
      label = "Messenger";
      why = "Read the conversations of one Facebook Page, and of the Instagram account linked to it, and answer within 24 hours of a person writing. A personal account cannot be connected.";
      connect = {
        kind = "token";
        page = "https://developers.facebook.com/apps";
        scopes = ''
          1. Create an app for engaging with customers on Messenger and connect your Page in its Messenger settings.
          2. Generate the Page's token with pages_messaging, pages_manage_metadata and pages_read_engagement. For Instagram add instagram_basic and instagram_manage_messages.
          3. Paste the token below. Until Meta approves the app for Advanced Access, it reaches only conversations with people who have a role on it or your business.
        '';
        fields = [ "token" ];
      };
      # Only a Page has a category, so a person's own token is refused.
      verify = {
        url = "https://graph.facebook.com/v26.0/me?fields=id,name,category";
        headers.Authorization = "Bearer {token}";
        present = [ "/id" "/category" ];
      };
      environment.MESSENGER_PAGE_ACCESS_TOKEN = "token";
    };
  };
}
