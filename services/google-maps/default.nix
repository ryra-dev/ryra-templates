# A connection only. Places, routes and geocoding answer a question asked of them and keep
# nothing of the account's own, so there is nothing a view could list. An agent gets the key
# through `ryra integrations run` and calls the Maps Platform APIs itself.
{
  meta = {
    title = "Google Maps";
    summary = "Find places, addresses, routes and travel times with Google Maps";
    tags = [ "productivity" ];
    url = "https://mapsplatform.google.com";
    auth.google-maps = {
      label = "Google Maps";
      why = "Look up places, addresses and routes with your Google Maps Platform key. Google bills its project for what is asked beyond the free monthly use.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://console.cloud.google.com/google/maps-apis/credentials";
        scopes = "Create an API key in a Google Cloud project with billing, and enable Places API (New) there along with what else you want asked, such as Routes API and Geocoding API. Restrict the key to those APIs.";
        fields = [ "api_key" ];
      };
      # A place's own ID, asked for by ID: the one Places request Google never bills. The place is
      # the one Google's reference uses as its example.
      verify = {
        url = "https://places.googleapis.com/v1/places/ChIJj61dQgK6j4AR4GeTYWZsKWw";
        headers = {
          X-Goog-Api-Key = "{api_key}";
          X-Goog-FieldMask = "id";
        };
        present = [ "/id" ];
      };
      environment.GOOGLE_MAPS_API_KEY = "api_key";
    };
  };
}
