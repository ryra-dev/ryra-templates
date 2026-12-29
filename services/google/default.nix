let
  registration = {
    "/connect/profile/client_id" = {
      env = "RYRA_GOOGLE_CLIENT_ID";
      file = { env = "RYRA_GOOGLE_CLIENT_FILE"; config = "ryra/publisher/google-desktop.json"; pointer = "/installed/client_id"; };
    };
    "/connect/profile/client_secret" = {
      env = "RYRA_GOOGLE_CLIENT_SECRET";
      file = { env = "RYRA_GOOGLE_CLIENT_FILE"; config = "ryra/publisher/google-desktop.json"; pointer = "/installed/client_secret"; };
    };
  };
  profile = {
    authorize = "https://accounts.google.com/o/oauth2/v2/auth";
    token = "https://oauth2.googleapis.com/token";
    client_id = "";
    client_secret = null;
    identity = {
      url = "https://openidconnect.googleapis.com/v1/userinfo";
      subject = "/sub";
      label = [ "/email" ];
      require."/email_verified" = true;
    };
    scope_aliases."https://www.googleapis.com/auth/userinfo.email" = "email";
  };
  # One of this service's view templates, a folder as in views/.
  example = name: builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
    // { base = builtins.readFile (./views + "/${name}/view.base"); };
in
{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "google"; };
  meta = {
    title = "Google Workspace";
    summary = "Gmail, Calendar and Drive";
    tags = [ "productivity" "communication" ];
    url = "https://workspace.google.com";
    adapters = {
      google-files = {
        label = "Google Drive";
        command = [ "ryra-adapter-google" ];
        connection = "google";
        files = {
          start = "root";
          permission = { id = "drive"; choices = [ "read" "write" ]; };
          hint = "Browse Drive with this account's granted access. Google Docs, Sheets and Slides are exported as Word, Excel and PowerPoint files.";
        };
      };
      google-chosen-files = {
        label = "Google Drive, chosen files";
        command = [ "ryra-adapter-google" ];
        connection = "google-chosen-files";
        files = {
          start = "root";
          hint = "Browse the Drive files you chose when connecting. Connect again to choose others. Google Docs, Sheets and Slides are exported as Word, Excel and PowerPoint files.";
        };
      };
      # Views are on adapters of their own, with no `files`: a Ryra older than views refuses the
      # whole catalogue over `views` beside `files`, and Ryra holds every request of an adapter to
      # its `files.permission`, which would ask for Drive before reading mail.
      google-calendar = {
        label = "Google Calendar";
        command = [ "ryra-adapter-google" ];
        connection = "google";
        views.events = {
          label = "Events of a calendar, from a month back";
          parameters.calendar = "the calendar, by its address, such as team@group.calendar.google.com, or your own where none is given";
          # Google reads between the days a view's filters on start leave, and finds by words in
          # an event's title, description, place and people.
          filters.start = [ "greater" "at_least" "less" "at_most" ];
          finds = true;
        };
        views.description = {
          label = "The description of an event";
          parameters.calendar = "the calendar the event is in, or your own where none is given";
          text_of = "events";
        };
        examples.google-calendar-events = example "google-calendar-events";
      };
      gmail = {
        label = "Gmail";
        command = [ "ryra-adapter-google" ];
        connection = "google";
        views.messages = {
          label = "Messages, the newest first";
          parameters.search = "what Gmail searches for among them, such as in:inbox from:ada";
          filters.unread = [ "is" ];
          # Beside notes it is handed their addresses, and answers the newest message to or
          # from each, since reading all mail to match it would be a request for every message.
          # The list that finds it counts the messages too, as far as the 500 one list holds.
          matches = { key = "address"; asked = true; counts = 500; };
          # Done only when a person was shown the mail and said yes. Reading mail is not
          # enough for it: Ryra says so, and offers to connect again, before anything is typed.
          actions.write = {
            label = "Write to";
            does = "Sends a mail from your Gmail address";
            act = "Send";
            done = "Mail sent";
            fields = [
              { key = "to"; label = "To"; kind = "text"; }
              { key = "subject"; label = "Subject"; kind = "text"; }
              { key = "body"; label = "Message"; kind = "text"; long = true; }
            ];
            matched = "to";
            permission = { id = "gmail"; choices = [ "write" ]; };
          };
        };
        # Messages are listed without their words. Ryra asks for those of one, by its id, when a
        # routine is at work on it.
        views.text = {
          label = "The words of a message";
          parameters = { };
          text_of = "messages";
        };
        examples.gmail-unread = example "gmail-unread";
      };
    };
    auth = {
      google = {
        label = "Google Workspace";
        why = "Connect your Gmail, Calendar and Drive with the access you choose.";
        settings = registration;
        environment = { GOOGLE_ACCESS_TOKEN = "access_token"; GOOGLE_ACCOUNT_EMAIL = "account"; };
        connect = {
          kind = "oauth2";
          profile = profile // {
            parameters = { access_type = "offline"; prompt = "consent select_account"; include_granted_scopes = "false"; };
            scopes = [ "openid" "email" ];
            permissions = [
              {
                id = "drive"; label = "Google Drive"; default = "off";
                choices = [
                  { id = "off"; label = "No access"; scopes = [ ]; }
                  { id = "read"; label = "Read files"; scopes = [ "https://www.googleapis.com/auth/drive.readonly" ]; }
                  { id = "write"; label = "Read and change files"; scopes = [ "https://www.googleapis.com/auth/drive" ]; }
                ];
              }
              {
                id = "gmail"; label = "Gmail"; default = "read";
                choices = [
                  { id = "off"; label = "No access"; scopes = [ ]; }
                  { id = "read"; label = "Read mail"; scopes = [ "https://www.googleapis.com/auth/gmail.readonly" ]; }
                  { id = "write"; label = "Read, manage and send mail"; scopes = [ "https://www.googleapis.com/auth/gmail.modify" ]; }
                ];
              }
              {
                id = "calendar"; label = "Google Calendar"; default = "off";
                choices = [
                  { id = "off"; label = "No access"; scopes = [ ]; }
                  { id = "read"; label = "Read events"; scopes = [ "https://www.googleapis.com/auth/calendar.events.readonly" ]; }
                  { id = "write"; label = "Read and change events"; scopes = [ "https://www.googleapis.com/auth/calendar.events" ]; }
                ];
              }
            ];
          };
        };
      };
      # Google shows its file picker in the consent page only where drive.file is the one scope
      # asked for, and refuses it beside any other with "The provided scope combination cannot be
      # used together", openid and email included by its wording. So chosen files are a
      # connection of their own, and the account is read from Drive rather than from userinfo.
      google-chosen-files = {
        label = "Google Drive, chosen files";
        why = "Choose the Drive files to share, and nothing else in the account.";
        settings = registration;
        environment = { GOOGLE_ACCESS_TOKEN = "access_token"; GOOGLE_ACCOUNT_EMAIL = "account"; };
        connect = {
          kind = "oauth2";
          profile = profile // {
            identity = {
              url = "https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)";
              subject = "/user/permissionId";
              label = [ "/user/emailAddress" ];
            };
            parameters = { access_type = "offline"; prompt = "consent select_account"; include_granted_scopes = "false"; trigger_onepick = "true"; allow_multiple = "true"; };
            scopes = [ "https://www.googleapis.com/auth/drive.file" ];
          };
        };
      };
    };
  };
}
