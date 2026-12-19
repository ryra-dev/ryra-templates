{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "gcp"; };
  meta = {
    title = "Google Cloud";
    summary = "Your organization's Google Cloud projects";
    tags = [ "cloud" "servers" ];
    url = "https://cloud.google.com";
    adapters.gcp = {
      label = "Google Cloud";
      command = [ "ryra-adapter-gcp" ];
      connection = "gcp";
      views.projects = {
        label = "Projects";
        parameters = { };
        # Found by words in a project's ID or name.
        finds = true;
      };
      views.instances = {
        label = "Instances of a project";
        parameters.project = "the project, by its ID";
        required = [ "project" ];
        choices.project = "projects";
      };
      # Which project a key is of, for the row of a connected account.
      views.account = {
        label = "Project";
        parameters = { };
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.gcp = {
      label = "Google Cloud";
      why = "Let your agents and tools use Google Cloud as a service account of your organization.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://console.cloud.google.com/iam-admin/serviceaccounts";
        scopes = ''
          1. Create a service account for Ryra and grant it only the roles its work needs, such as Viewer to look and Compute Admin to change servers.
          2. In the service account's project, enable the Cloud Resource Manager API and the Compute Engine API. Google refuses reads from a service account whose project has them off.
          3. Under Keys, add a key of type JSON. Google downloads it as a file.
          4. Paste the whole contents of that file below, then delete the file.
        '';
        fields = [ "service_account_key" ];
      };
      # The key signs an assertion that is exchanged for a token, which no fixed request can do.
      verify = { adapter = "gcp"; view = "projects"; };
      # Terraform and Google's client libraries read the key itself from this name.
      environment.GOOGLE_CREDENTIALS = "service_account_key";
    };
  };
}
