{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "whatsapp"; };
  meta = {
    title = "WhatsApp Business";
    summary = "Send WhatsApp messages from your business number";
    tags = [ "communication" "sales" ];
    url = "https://business.whatsapp.com";
    adapters.whatsapp = {
      label = "WhatsApp Business";
      command = [ "ryra-adapter-whatsapp" ];
      connection = "whatsapp";
      views.account = {
        label = "Number";
        parameters = { };
      };
    };
    auth.whatsapp = {
      label = "WhatsApp Business";
      why = "Send messages from one WhatsApp business number: freely for 24 hours after a customer writes, and with a template Meta approved otherwise. WhatsApp hands incoming messages only to a web address of yours, and a personal account cannot be connected.";
      connect = {
        kind = "token";
        page = "https://developers.facebook.com/apps";
        scopes = ''
          1. Create an app for connecting with customers through WhatsApp and copy the phone number ID from **API Setup**.
          2. In Meta Business Settings, under **System users**, give a system user the app and the WhatsApp account.
          3. Generate a token with whatsapp_business_messaging and whatsapp_business_management, and paste it below.
        '';
        fields = [ "phone_number_id" "token" ];
      };
      # The number is part of the address, so the check is a read through the adapter.
      verify = { adapter = "whatsapp"; view = "account"; };
      environment = {
        WHATSAPP_ACCESS_TOKEN = "token";
        WHATSAPP_PHONE_NUMBER_ID = "phone_number_id";
      };
    };
  };
}
