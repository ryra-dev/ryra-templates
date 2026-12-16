{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "apollo"; };
  meta = {
    title = "Apollo";
    summary = "Your team's contacts in Apollo, by stage";
    tags = [ "sales" ];
    url = "https://www.apollo.io";
    adapters.apollo = {
      label = "Apollo";
      command = [ "ryra-adapter-apollo" ];
      connection = "apollo";
      # The contacts the team has saved, which Apollo searches without spending credits.
      views.contacts = {
        label = "Contacts of your team";
        parameters = { };
        filters.stage = [ "is" ];
        finds = true;
        # Beside notes the contacts are read whole and matched by email. Apollo's search takes
        # one string of keywords and no list of addresses, so asking by address would be a
        # search for each, against the few hundred an hour a team is allowed.
        matches.key = "email";
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.apollo = {
      label = "Apollo";
      why = "Read the contacts your team has saved in Apollo. Nothing here spends credits.";
      connect = {
        kind = "token";
        page = "https://developer.apollo.io/#/keys";
        scopes = "Make a scoped key with api/v1/contacts/search and api/v1/contact_stages/index. A master key works too but reaches everything, including endpoints that spend credits.";
        fields = [ "api_key" ];
      };
      verify = {
        url = "https://api.apollo.io/api/v1/auth/health";
        headers.x-api-key = "{api_key}";
        require."/is_logged_in" = true;
      };
      environment.APOLLO_API_KEY = "api_key";
    };
  };
}
