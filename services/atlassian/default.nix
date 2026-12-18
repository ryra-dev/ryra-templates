{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "atlassian"; };
  meta = {
    title = "Atlassian";
    summary = "Jira and Confluence on an Atlassian cloud site";
    tags = [ "productivity" "development" ];
    url = "https://www.atlassian.com";
    adapters.jira = {
      label = "Jira";
      command = [ "ryra-adapter-atlassian" ];
      connection = "atlassian";
      views.issues = {
        label = "Issues of a project";
        parameters = {
          project = "the project, by its name or key";
          jql = "JQL narrowing them, such as assignee = currentUser(), and an ORDER BY of its own";
        };
        required = [ "project" ];
        choices.project = "projects";
        # A new issue with its summary; Jira's workflow gives it its first status.
        adds = [ ];
        removes = "delete";
        # Moved by the workflow's transition to that status, where one goes there.
        changes = [ "status" ];
        filters = let range = [ "greater" "at_least" "less" "at_most" ]; in {
          status = [ "is" ];
          type = [ "is" ];
          priority = [ "is" ];
          labels = [ "has" ];
          due = range;
          created = range;
          updated = range;
        };
        finds = true;
      };
      views.projects = {
        label = "Projects you can browse";
        parameters = { };
        finds = true;
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    # Basic authentication of the site's own address takes a token made without scopes: one with
    # scopes answers only through Atlassian's gateway. The address holds the site, so there is no
    # fixed address to verify against, and the check is a read of the site's projects.
    auth.atlassian = {
      label = "Atlassian";
      why = "Read, create, move and delete Jira issues and read Confluence as yourself on your Atlassian site.";
      connect = {
        kind = "token";
        page = "https://id.atlassian.com/manage-profile/security/api-tokens";
        scopes = "Your site as NAME.atlassian.net, the email you sign in with, and an API token made with Create API token, without scopes. It reaches what your account can in Jira and Confluence.";
        fields = [ "site" "email" "token" ];
      };
      verify = { adapter = "jira"; view = "projects"; };
      environment = {
        ATLASSIAN_SITE = "site";
        ATLASSIAN_EMAIL = "email";
        ATLASSIAN_API_TOKEN = "token";
      };
    };
  };
}
