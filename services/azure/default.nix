{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "azure"; };
  meta = {
    title = "Azure";
    summary = "Your organization's Microsoft Azure subscription";
    tags = [ "cloud" "servers" ];
    url = "https://azure.microsoft.com";
    adapters.azure = {
      label = "Azure";
      command = [ "ryra-adapter-azure" ];
      connection = "azure";
      views.resource-groups = {
        label = "Resource groups";
        parameters = { };
      };
      views.virtual-machines = {
        label = "Virtual machines";
        parameters = { };
      };
      # Which subscription the connection names, for the row of a connected account.
      views.account = {
        label = "Subscription";
        parameters = { };
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.azure = {
      label = "Azure";
      why = "Let your agents and tools use Microsoft Azure as an app registration of your organization.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade";
        scopes = ''
          1. Register an app for Ryra. Its overview shows the Application (client) ID and the Directory (tenant) ID.
          2. Under Certificates & secrets, add a client secret and copy its Value.
          3. In the subscription, under Access control (IAM), give the app only the role its work needs, such as Reader to look and Contributor to change resources.
          4. Save the tenant ID, client ID, client secret and the subscription's ID below.
        '';
        fields = [ "tenant_id" "client_id" "client_secret" "subscription_id" ];
      };
      # The token comes from the tenant's own address and the read is of the subscription's, so
      # all four fields are in the check and a fixed request could name neither.
      verify = { adapter = "azure"; view = "resource-groups"; };
      environment = {
        AZURE_TENANT_ID = "tenant_id";
        AZURE_CLIENT_ID = "client_id";
        AZURE_CLIENT_SECRET = "client_secret";
        AZURE_SUBSCRIPTION_ID = "subscription_id";
      };
    };
  };
}
