let
  clients = builtins.fromJSON (builtins.readFile ./registration.json);
  profile = tenant: {
    authorize = "https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize";
    token = "https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token";
    callback = "localhost";
    parameters.prompt = "select_account";
    implicit_scopes = [ "openid" "profile" "email" ];
  };
  identity = {
    url = "https://graph.microsoft.com/v1.0/me?$select=id,mail,userPrincipalName";
    subject = "/id";
    label = [ "/mail" "/userPrincipalName" ];
  };
  environment = { MICROSOFT_ACCESS_TOKEN = "access_token"; MICROSOFT_ACCOUNT_EMAIL = "account"; };
  aliases = {
    "https://graph.microsoft.com/User.Read" = "User.Read";
    "https://graph.microsoft.com/Mail.Read" = "Mail.Read";
    "https://graph.microsoft.com/Mail.ReadWrite" = "Mail.ReadWrite";
    "https://graph.microsoft.com/Mail.Send" = "Mail.Send";
    "https://graph.microsoft.com/Calendars.Read" = "Calendars.Read";
    "https://graph.microsoft.com/Chat.Read" = "Chat.Read";
    "https://graph.microsoft.com/ChatMessage.Send" = "ChatMessage.Send";
    "https://graph.microsoft.com/Team.ReadBasic.All" = "Team.ReadBasic.All";
    "https://graph.microsoft.com/Channel.ReadBasic.All" = "Channel.ReadBasic.All";
    "https://graph.microsoft.com/ChannelMessage.Read.All" = "ChannelMessage.Read.All";
    "https://graph.microsoft.com/ChannelMessage.Send" = "ChannelMessage.Send";
  };
  chats = [ "https://graph.microsoft.com/Chat.Read" "https://graph.microsoft.com/ChatMessage.Send" ];
  # One of this service's view templates, a folder as in views/.
  example = name: builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
    // { base = builtins.readFile (./views + "/${name}/view.base"); };
in
{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "microsoft"; };
  meta = {
    title = "Microsoft 365";
    summary = "Outlook, Teams and SharePoint";
    tags = [ "productivity" "communication" ];
    url = "https://www.microsoft.com/microsoft-365";
    adapters = {
      microsoft-files = {
        label = "SharePoint files";
        command = [ "ryra-adapter-microsoft" ];
        connection = "microsoft-files";
        files = { start = "site"; hint = "Choose a SharePoint site your administrator has granted to Ryra."; };
      };
      # Views are on adapters of their own, with no `files`: a Ryra older than views refuses the
      # whole catalogue over `views` beside `files`.
      outlook-mail = {
        label = "Outlook mail";
        command = [ "ryra-adapter-microsoft" ];
        connection = "microsoft-mail";
        views.messages = {
          label = "Messages of a folder, the newest first";
          parameters.folder = "the folder, by the name Outlook has for it in every language, such as inbox, archive, drafts or sentitems, or every folder where none is given";
          filters.unread = [ "is" ];
          finds = true;
        };
        examples.outlook-unread = example "outlook-unread";
      };
      outlook-calendar = {
        label = "Outlook calendar";
        command = [ "ryra-adapter-microsoft" ];
        connection = "microsoft-mail";
        views.events = {
          label = "Events of your calendar, from a month back to a year on";
          parameters = { };
          # Graph reads between the days a view's filters on start leave.
          filters.start = [ "greater" "at_least" "less" "at_most" ];
        };
        examples.outlook-calendar-events = example "outlook-calendar-events";
      };
    };
    auth = {
      microsoft-mail = {
        label = "Outlook and Teams";
        why = "Connect your Microsoft mailbox with read access or explicit permission to manage and send mail, and your calendar and your Teams chats and channels where you choose.";
        inherit environment;
        settings."/connect/profile/client_id".env = "RYRA_MICROSOFT_MAIL_CLIENT_ID";
        connect = {
          kind = "oauth2";
          profile = profile "common" // {
            client_id = clients.RYRA_MICROSOFT_MAIL_CLIENT_ID;
            inherit identity;
            scopes = [ "offline_access" "https://graph.microsoft.com/User.Read" ];
            scope_aliases = aliases;
            implicit_scopes = [ "openid" "profile" "email" "Mail.Read" ];
            omitted_scopes = [ "offline_access" ];
            permissions = [ {
              id = "mail"; label = "Outlook mail"; default = "read";
              choices = [
                { id = "read"; label = "Read mail"; scopes = [ "https://graph.microsoft.com/Mail.Read" ]; }
                { id = "write"; label = "Read, manage and send mail"; scopes = [ "https://graph.microsoft.com/Mail.ReadWrite" "https://graph.microsoft.com/Mail.Send" ]; }
              ];
            } {
              # Calendars.Read takes only the person's own consent, in work, school and personal
              # accounts alike.
              id = "calendar"; label = "Outlook calendar"; default = "off";
              choices = [
                { id = "off"; label = "No access"; scopes = [ ]; }
                { id = "read"; label = "Read events"; scopes = [ "https://graph.microsoft.com/Calendars.Read" ]; }
              ];
            } {
              # Teams answers only work and school accounts. Reading a channel's messages takes
              # ChannelMessage.Read.All, which every tenant's administrator must consent to; chats
              # take only the person's own consent.
              id = "teams"; label = "Microsoft Teams"; default = "off";
              choices = [
                { id = "off"; label = "No access"; scopes = [ ]; }
                { id = "read"; label = "Read chats"; scopes = [ "https://graph.microsoft.com/Chat.Read" ]; }
                { id = "write"; label = "Read and send chat messages"; scopes = chats; }
                {
                  id = "channels"; label = "Read and send in chats and channels, with an administrator's consent";
                  scopes = chats ++ [
                    "https://graph.microsoft.com/Team.ReadBasic.All" "https://graph.microsoft.com/Channel.ReadBasic.All"
                    "https://graph.microsoft.com/ChannelMessage.Read.All" "https://graph.microsoft.com/ChannelMessage.Send"
                  ];
                }
              ];
            } ];
          };
        };
      };
      microsoft-files = {
        label = "SharePoint files";
        why = "Use SharePoint sites explicitly granted to this application.";
        inherit environment;
        settings."/connect/profile/client_id".env = "RYRA_MICROSOFT_FILES_CLIENT_ID";
        connect = {
          kind = "oauth2";
          profile = profile "organizations" // {
            client_id = clients.RYRA_MICROSOFT_FILES_CLIENT_ID;
            identity = { url = "https://graph.microsoft.com/oidc/userinfo"; subject = "/sub"; label = [ "/email" "/name" ]; };
            scopes = [ "openid" "profile" "email" "offline_access" "https://graph.microsoft.com/Sites.Selected" ];
            scope_aliases."https://graph.microsoft.com/Sites.Selected" = "Sites.Selected";
            omitted_scopes = [ "offline_access" ];
          };
        };
      };
    };
  };
}
