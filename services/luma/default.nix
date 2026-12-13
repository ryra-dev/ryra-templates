{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "luma"; };
  meta = {
    title = "Luma";
    summary = "The events of your Luma calendar and who is coming";
    tags = [ "productivity" ];
    url = "https://luma.com";
    adapters.luma = {
      label = "Luma";
      command = [ "ryra-adapter-luma" ];
      connection = "luma";
      views.events = {
        label = "Events of the calendar";
        parameters = { };
      };
      views.guests = {
        label = "Guests of an event";
        parameters.event = "the event, by its name or its evt- id";
        required = [ "event" ];
        # Chosen among the calendar's events. Of several with one name, the next to start.
        choices.event = "events";
        # Luma lists one approval status at a time.
        filters.approval = [ "is" ];
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.luma = {
      label = "Luma";
      why = "Read your calendar's events and their guests. The key can also change them, so keep it to yourself.";
      connect = {
        kind = "token";
        page = "https://luma.com/calendar/manage/api-keys";
        scopes = "The API needs Luma Plus. Make the key on the calendar you want: a key reaches that one calendar in full. An organization key is not supported here.";
        fields = [ "api_key" ];
      };
      verify = {
        url = "https://public-api.luma.com/v1/api-keys/get-self";
        headers.x-luma-api-key = "{api_key}";
        present = [ "/id" "/calendar/id" ];
      };
      environment.LUMA_API_KEY = "api_key";
    };
  };
}
