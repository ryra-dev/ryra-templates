{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "gcp"; };
  meta = {
    title = "Google Cloud";
    summary = "Your organization's Google Cloud projects";
    category = "cloud";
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
          2. Under Keys, add a key of type JSON. Google downloads it as a file.
          3. Paste the whole contents of that file below, then delete the file.
        '';
        fields = [ "service_account_key" ];
      };
      # Terraform and Google's client libraries read the key itself from this name.
      environment.GOOGLE_CREDENTIALS = "service_account_key";
    };
  };
}
