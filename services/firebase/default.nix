{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "firebase"; };
  meta = {
    title = "Firebase";
    summary = "Your Firebase project's apps, and its key for sending push notifications";
    tags = [ "development" ];
    url = "https://firebase.google.com";
    adapters.firebase = {
      label = "Firebase";
      command = [ "ryra-adapter-firebase" ];
      connection = "firebase";
      views.apps = {
        label = "Apps of the project";
        parameters = { };
      };
    };
    auth.firebase = {
      label = "Firebase";
      why = "Let your agents and tools read your Firebase project and send push notifications as its service account.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://console.firebase.google.com/project/_/settings/serviceaccounts/adminsdk";
        scopes = ''
          1. Choose the project, then under Service accounts press Generate new private key. Google downloads it as a file.
          2. Paste the whole contents of that file below, then delete the file.
        '';
        fields = [ "service_account_key" ];
      };
      # The key signs an assertion that is exchanged for a token, which no fixed request can do.
      verify = { adapter = "firebase"; view = "apps"; };
      environment.FIREBASE_SERVICE_ACCOUNT = "service_account_key";
    };
  };
}
