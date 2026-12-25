{
  meta = {
    title = "fal";
    summary = "Make video and images with Kling, Veo, Seedance and other models, paid by use";
    tags = [ "ai" "design" ];
    url = "https://fal.ai";
    auth.fal = {
      label = "fal";
      why = "Make video and images with your fal account. Each one is charged to it.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://fal.ai/dashboard/keys";
        scopes = "Create a key with the API scope, which runs models. Admin is not needed.";
        fields = [ "api_key" ];
      };
      verify = {
        url = "https://api.fal.ai/v1/models?limit=1";
        headers.Authorization = "Key {api_key}";
        present = [ "/models/0/endpoint_id" ];
      };
      environment.FAL_KEY = "api_key";
    };
  };
}
