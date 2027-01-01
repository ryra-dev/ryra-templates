{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "shopify"; };
  meta = {
    title = "Shopify CLI";
    summary = "The Shopify CLI, and the orders and products of your store";
    tags = [ "sales" ];
    url = "https://www.shopify.com";
    adapters.shopify = {
      label = "Shopify";
      command = [ "ryra-adapter-shopify" ];
      connection = "shopify";
      views.orders = {
        label = "Orders";
        parameters = { };
        # What Shopify's order search narrows by itself. Its fulfilment filter has values of
        # its own rather than the statuses an order shows, so that one stays with Ryra.
        filters.financial = [ "is" ];
        finds = true;
      };
      views.products = {
        label = "Products";
        parameters = { };
        filters = { status = [ "is" ]; vendor = [ "is" ]; type = [ "is" ]; };
        finds = true;
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.shopify = {
      label = "Shopify";
      why = "Read your store's orders and products, and let your agents use its Admin API, through an app of your own installed on the store.";
      connect = {
        kind = "token";
        page = "https://dev.shopify.com/dashboard/";
        scopes = ''
          1. Create an app in the organization that holds your store.
          2. Give its version the access scopes it needs: read_orders and read_products for the views. read_orders shows the last 60 days.
          3. Install it on the store.
          4. Copy its Client ID and Client secret from **Settings**. The shop is your store's address ending in .myshopify.com.
        '';
        fields = [ "shop" "client_id" "client_secret" ];
      };
      # The address holds the shop, so the check is a read through the adapter. An app without
      # read_products is still recognised: the adapter answers that with denied.
      verify = { adapter = "shopify"; view = "products"; };
      environment = {
        SHOPIFY_STORE_DOMAIN = "shop";
        SHOPIFY_CLIENT_ID = "client_id";
        SHOPIFY_CLIENT_SECRET = "client_secret";
      };
    };

    optionRoot = [ ];
    stateless = true;
    needs = [ ];
    provides = [ ];
    secrets = { };
    secretAliases = { };
  };

  module =
    { ... }:
    { pkgs, ... }:
    {
      environment.systemPackages = [ pkgs.shopify-cli ];
    };
}
