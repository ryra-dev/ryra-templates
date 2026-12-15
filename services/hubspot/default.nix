{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "hubspot"; };
  meta = {
    title = "HubSpot";
    summary = "Deals and contacts of a HubSpot account";
    tags = [ "sales" ];
    url = "https://www.hubspot.com";
    adapters.hubspot = {
      label = "HubSpot";
      command = [ "ryra-adapter-hubspot" ];
      connection = "hubspot";
      views.deals = {
        label = "Deals of a pipeline";
        parameters.pipeline = "the deal pipeline, by its name, or the first where none is given";
        # A new deal, at the stage of the board's column it was added under.
        adds = [ "stage" ];
        # HubSpot's delete moves a deal to its recycling bin, where it can be restored.
        removes = "trash";
        changes = [ "stage" ];
        filters.stage = [ "is" ];
        finds = true;
      };
      views.contacts = {
        label = "Contacts";
        parameters = { };
        finds = true;
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.hubspot = {
      label = "HubSpot";
      why = "Read deals and contacts, and create, move and trash deals in your HubSpot account.";
      connect = {
        kind = "token";
        page = "https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys";
        scopes = "A service key, made in HubSpot under Development, Keys, Service keys, with crm.objects.deals.read, crm.objects.deals.write, crm.objects.contacts.read and crm.objects.owners.read. A legacy private app's access token with the same scopes works too.";
        fields = [ "token" ];
      };
      verify = {
        url = "https://api.hubapi.com/account-info/2026-03/details";
        headers.Authorization = "Bearer {token}";
        present = [ "/portalId" ];
      };
      environment.HUBSPOT_ACCESS_TOKEN = "token";
    };
  };
}
