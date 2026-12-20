{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "azure"; };
  meta = {
    title = "Azure";
    summary = "The Microsoft Azure subscription you are signed in to";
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
    # On a computer the connection is the Azure CLI's own sign-in, asked of it each time and
    # kept nowhere else. A machine nobody signs in on gets a service principal made from that
    # sign-in instead, as `ryra org secret needs ... --mint azure` declares it.
    auth.azure = {
      label = "Azure";
      why = "Let your agents and tools use the Microsoft Azure subscription you are signed in to.";
      connect = {
        kind = "local";
        command = [ "az" "login" ];
        reads = [ "az" "account" "show" "--output" "json" ];
        token = [ "az" "account" "get-access-token" "--resource" "https://management.azure.com/" "--output" "json" ];
        leaves = [ "az" "logout" ];
        page = "https://aka.ms/installazurecli";
      };
      # `id` and `tenantId` are the subscription and tenant of `az account show`, and
      # `accessToken` the token of `az account get-access-token`. The ARM names are the ones
      # OpenTofu's azurerm provider reads, which takes its token from the Azure CLI itself.
      environment = {
        AZURE_ACCESS_TOKEN = "accessToken";
        AZURE_SUBSCRIPTION_ID = "id";
        AZURE_TENANT_ID = "tenantId";
        ARM_SUBSCRIPTION_ID = "id";
        ARM_TENANT_ID = "tenantId";
      };
    };
  };
}
