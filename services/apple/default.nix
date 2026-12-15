{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "apple"; };
  meta = {
    title = "Apple Developer";
    summary = "Your team's apps, bundle IDs, certificates and provisioning profiles";
    tags = [ "development" ];
    url = "https://developer.apple.com";
    adapters.apple = {
      label = "Apple Developer";
      command = [ "ryra-adapter-apple" ];
      connection = "apple";
      views.apps = {
        label = "Apps in App Store Connect";
        parameters = { };
      };
      views.bundle-ids = {
        label = "Bundle IDs";
        parameters = { };
        # A new one is registered under the identifier given as its title.
        adds = [ "name" ];
        removes = "delete";
      };
      views.capabilities = {
        label = "Capabilities of a bundle ID";
        parameters.bundle = "the bundle ID, by its identifier, such as com.example.app";
        required = [ "bundle" ];
        choices.bundle = "bundle-ids";
        # Turned on by its name as its title, such as push notifications.
        adds = [ ];
        removes = "delete";
      };
      views.certificates = {
        label = "Signing certificates";
        parameters = { };
      };
      views.profiles = {
        label = "Provisioning profiles";
        parameters = { };
        # A new one takes a `type` such as ios app store or mac app direct (Developer ID), the
        # identifier of its bundle ID and the IDs of its certificates.
        adds = [ "type" "bundle" "certificates" ];
        removes = "delete";
      };
    };
    auth.apple = {
      label = "Apple Developer";
      why = "Let your agents and tools manage your team's apps, bundle IDs and signing with an App Store Connect API key.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://appstoreconnect.apple.com/access/integrations/api";
        scopes = ''
          1. Under Team Keys, generate a key for Ryra. App Manager covers apps, bundle IDs and profiles; Developer is enough to look.
          2. Save the Issuer ID shown above the keys and the new key's Key ID below.
          3. Download the key, which Apple offers once, and paste the whole contents of the .p8 file below.
        '';
        fields = [ "issuer_id" "key_id" "private_key" ];
      };
      # The key signs each request's token, which no fixed request can do.
      verify = { adapter = "apple"; view = "bundle-ids"; };
      # The names fastlane reads the same key from.
      environment = {
        APP_STORE_CONNECT_API_KEY_ISSUER_ID = "issuer_id";
        APP_STORE_CONNECT_API_KEY_KEY_ID = "key_id";
        APP_STORE_CONNECT_API_KEY_KEY = "private_key";
      };
    };
  };
}
