# Canva's REST APIs act for a person only through an app registered in Canva's Developer Portal,
# with a client secret, PKCE and a refresh token that works once. The registration is the
# publisher's: Ryra reads its client ID and secret from the environment or the publisher file,
# as it does Google's, and nobody's own credential is ever here.
let
  registration = {
    "/connect/profile/client_id" = {
      env = "RYRA_CANVA_CLIENT_ID";
      file = { env = "RYRA_CANVA_CLIENT_FILE"; config = "ryra/publisher/canva.json"; pointer = "/client_id"; };
    };
    "/connect/profile/client_secret" = {
      env = "RYRA_CANVA_CLIENT_SECRET";
      file = { env = "RYRA_CANVA_CLIENT_FILE"; config = "ryra/publisher/canva.json"; pointer = "/client_secret"; };
    };
  };
in
{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "canva"; };
  meta = {
    title = "Canva";
    summary = "Your Canva designs, the last changed first";
    tags = [ "design" "productivity" ];
    url = "https://www.canva.com";
    adapters.canva = {
      label = "Canva";
      command = [ "ryra-adapter-canva" ];
      connection = "canva";
      views.designs = {
        label = "Designs you own or that are shared with you";
        parameters.ownership = "owned, shared or any, which is the default";
        # Canva's own search of the designs.
        finds = true;
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.canva = {
      label = "Canva";
      why = "See your Canva designs and open them to edit. Ryra cannot change or export them.";
      settings = registration;
      environment.CANVA_ACCESS_TOKEN = "access_token";
      connect = {
        kind = "oauth2";
        profile = {
          authorize = "https://www.canva.com/api/oauth/authorize";
          token = "https://api.canva.com/rest/v1/oauth/token";
          client_id = "";
          client_secret = null;
          identity = {
            url = "https://api.canva.com/rest/v1/oidc/userinfo";
            subject = "/sub";
            label = [ "/email" "/name" ];
          };
          scopes = [ "openid" "email" "profile" "design:meta:read" ];
        };
      };
    };
  };
}
