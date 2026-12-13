{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "dropbox"; };
  meta = {
    title = "Dropbox";
    summary = "Browse and download your Dropbox files";
    category = "productivity";
    url = "https://www.dropbox.com";
    adapters.dropbox-files = {
      label = "Dropbox";
      command = [ "ryra-adapter-dropbox" ];
      connection = "dropbox";
      files = { start = "root"; hint = "Browse your Dropbox, read only."; };
    };
    auth.dropbox = {
      label = "Dropbox";
      why = "Browse and download your Dropbox files, and let your agents read them as you. Ryra cannot change or delete anything there.";
      connect = {
        kind = "token";
        page = "https://www.dropbox.com/account/connected_apps";
        scopes = "Sign in with Dropbox in your browser. Ryra asks to read your account's name and email and your files, and nothing more; you can disconnect it under Connected apps.";
        fields = [ "access_token" "account" ];
      };
      # Dropbox reads an account only through a POST, which an OAuth profile's identity check
      # does not make, so an adapter signs in. It also keeps the refresh token, which Dropbox's
      # four-hour access tokens need.
      driver = {
        command = [ "ryra-adapter-dropbox" "auth" ];
        configuration = { client_id = ""; scopes = "account_info.read files.metadata.read files.content.read"; };
        required = [ "client_id" ];
      };
      settings."/driver/configuration/client_id" = {
        env = "RYRA_DROPBOX_CLIENT_ID";
        file = { env = "RYRA_DROPBOX_CLIENT_FILE"; config = "ryra/publisher/dropbox.json"; pointer = "/client_id"; };
      };
      environment = { DROPBOX_ACCESS_TOKEN = "access_token"; DROPBOX_ACCOUNT_EMAIL = "account"; };
    };
  };
}
