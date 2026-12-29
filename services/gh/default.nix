# gh: the GitHub CLI, signed in as whoever is using it.
#
# THE FIRST ENTRY THAT IS A TOOL RATHER THAN A SERVICE, and it is here to show that the registry
# needed nothing added to hold one. It serves nothing, listens on no port, wants no certificate,
# no database and no backup: `needs` is empty and every contract requester below it is absent.
# What is left is a package on the machine, which is what a module is for.
#
# That matters because the alternative was a second mechanism. A machine already imports modules
# from here; inventing a separate "tools" list beside it would have been two things doing one job,
# and the one nobody maintained would have been the one somebody needed.
#
# # Why this has `carries` and no `secrets`
#
# A secret is the ORGANIZATION'S: one value, one path, one owner, the same bytes for everybody the
# access groups reach. Right for a database password and wrong for a GitHub sign-in, because when
# Ada pushes from this machine she is pushing as Ada and Ben is pushing as Ben.
#
# `carries` describes the personal credential this tool can import. Delivery is explicitly
# declared on the machine; installing the tool alone does not request anyone's sign-in.
#
{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "gh"; };
  meta = {
    title = "GitHub CLI";
    # Views only, with no `files`: a Ryra older than views passes over an adapter without files
    # and refuses the whole catalogue over a key it does not know on one with them.
    adapters.github = {
      label = "GitHub";
      command = [ "ryra-adapter-gh" ];
      connection = "github";
      views.issues = {
        label = "Issues of a repository";
        parameters = {
          repository = "the repository, as owner/name";
          search = "what GitHub searches for among them, such as is:open label:bug";
        };
        required = [ "repository" ];
        # Chosen among the repositories the sign-in reaches, or typed as owner/name.
        choices.repository = "repositories";
        # A new issue, with labels where they are given.
        adds = [ "labels" ];
        # GitHub opens every new issue and takes no state for one, so a board by state adds
        # under open and under no other column.
        starts.state = "open";
        # Taken out by closing it as not planned: deleting one takes a repository's admin.
        removes = "close";
        # Dragged between open and closed on a board.
        changes = [ "state" ];
        # What GitHub's search narrows by itself, so a view's filter covers every issue, and its
        # filter field searches GitHub.
        filters = let range = [ "greater" "at_least" "less" "at_most" ]; in {
          state = [ "is" ];
          author = [ "is" ];
          milestone = [ "is" ];
          labels = [ "has" ];
          assignees = [ "has" ];
          comments = range;
          created = range;
          updated = range;
        };
        finds = true;
      };
      views.repositories = {
        label = "Repositories you can reach";
        parameters = { };
        # The last pushed to first, found by words in their name or description.
        finds = true;
      };
      # View templates of these views, each a folder as in views/, offered beside those. Here
      # rather than in views/, which a Ryra older than views reads and refuses whole.
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.github = {
      label = "GitHub";
      why = "Read and push repositories as yourself, and create deploy keys for your machines.";
      connect = {
        kind = "token";
        page = "https://github.com/settings/personal-access-tokens/new?name=Ryra&description=Repository%20access%20and%20machine%20deploy%20keys&expires_in=90&contents=write&administration=write";
        scopes = "Use a fine-grained personal access token to select specific repositories. Contents write allows pushing; Administration write allows creating deploy keys.";
        fields = [ "token" ];
      };
      verify = {
        url = "https://api.github.com/user";
        headers.Authorization = "Bearer {token}";
        present = [ "/id" "/login" ];
      };
      environment.GH_TOKEN = "token";
      carries = { at = ".config/gh/hosts.yml"; what = "your own GitHub sign-in"; };
    };
    summary = "The GitHub CLI, signed in as whoever is using it";
    tags = [ "development" ];
    url = "https://cli.github.com";

    # Required by `validate`, and empty on purpose: `optionRoot` is where the mechanism reaches
    # for `.backup` and `.mount`, and a tool that stores nothing has neither. Present rather than
    # absent, because absent means "the author forgot" and this is a decision.
    optionRoot = [ ];
    stateless = true;

    needs = [ ];
    provides = [ ];
    secrets = { };
    secretAliases = { };

    carries = [ "github" ];
  };

  # Service arguments arrive before the NixOS module arguments, including pkgs.
  module =
    { ... }:
    { pkgs, ... }:
    {
      environment.systemPackages = [ pkgs.gh ];
    };
}
