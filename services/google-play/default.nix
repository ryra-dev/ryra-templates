{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "google-play"; };
  meta = {
    title = "Google Play";
    summary = "Your apps on Google Play: their releases and store listings";
    tags = [ "development" ];
    url = "https://play.google.com/console";
    adapters.google-play = {
      label = "Google Play";
      command = [ "ryra-adapter-google-play" ];
      connection = "google-play";
      views.account = {
        label = "The service account Ryra signs in as";
        parameters = { };
      };
      views.releases = {
        label = "Releases of an app, by track";
        parameters.package = "the app, by its package name, such as com.example.app";
        required = [ "package" ];
      };
      views.listings = {
        label = "Store listing of an app, by language";
        parameters.package = "the app, by its package name, such as com.example.app";
        required = [ "package" ];
        # The listing of the language given as the title, such as en-US: the texts given replace
        # what it had and the change is committed to Play.
        adds = [ "name" "short" "full" ];
      };
    };
    auth.google-play = {
      label = "Google Play";
      why = "Let your agents and tools read and publish your apps on Google Play as a service account of your organization.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://console.cloud.google.com/iam-admin/serviceaccounts";
        scopes = ''
          1. In Google Cloud, enable the Google Play Android Developer API and create a service account for Ryra. It needs no roles there.
          2. Under Keys, add a key of type JSON. Google downloads it as a file. If Google answers that service account key creation is disabled, an organization policy blocks it: under IAM, with the organization selected, grant yourself the role Organization Policy Administrator, then under Organization Policies open iam.managed.disableServiceAccountKeyCreation with this project selected, override the parent's policy with a rule whose enforcement is off, and add the key again.
          3. In Play Console, under Users and permissions, invite the service account's email address and give it only the apps and permissions its work needs, such as releasing to testing tracks and managing the store presence.
          4. Paste the whole contents of the key file below, then delete the file.
        '';
        fields = [ "service_account_key" ];
      };
      # The names fastlane and Gradle Play Publisher read the key itself from, which is how a
      # build is uploaded.
      # Every other view needs an app's package name, which connecting does not have.
      verify = { adapter = "google-play"; view = "account"; };
      environment = {
        SUPPLY_JSON_KEY_DATA = "service_account_key";
        ANDROID_PUBLISHER_CREDENTIALS = "service_account_key";
      };
    };
  };
}
