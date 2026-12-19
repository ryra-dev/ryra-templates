{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "aws"; };
  meta = {
    title = "AWS";
    summary = "Your organization's Amazon Web Services account";
    tags = [ "cloud" "servers" ];
    url = "https://aws.amazon.com";
    adapters.aws = {
      label = "AWS";
      command = [ "ryra-adapter-aws" ];
      connection = "aws";
      views.instances = {
        label = "EC2 instances of a region";
        parameters.region = "the region, such as eu-north-1";
        required = [ "region" ];
      };
      # Which account a key is of, for the row of a connected account.
      views.account = {
        label = "Account";
        parameters = { };
      };
      examples = builtins.mapAttrs (name: _:
        builtins.fromJSON (builtins.readFile (./views + "/${name}/view.json"))
        // { base = builtins.readFile (./views + "/${name}/view.base"); }
      ) (builtins.readDir ./views);
    };
    auth.aws = {
      label = "AWS";
      why = "Let your agents and tools use Amazon Web Services as an IAM user of your organization's account.";
      organization_owned = true;
      connect = {
        kind = "token";
        page = "https://console.aws.amazon.com/iam/home#/users";
        scopes = ''
          1. In IAM, create a user for Ryra and attach only the policies its work needs, such as AmazonEC2ReadOnlyAccess to look and AmazonEC2FullAccess to change servers.
          2. Under Security credentials, create an access key for that user.
          3. Save the access key ID and the secret access key below. Never use the root account's keys.
        '';
        fields = [ "access_key_id" "secret_access_key" ];
      };
      # A request to AWS is signed with the keys, so the check is a read through the adapter.
      # The keys are the account's in every region, and us-east-1 is one every account has on.
      verify = { adapter = "aws"; view = "instances"; parameters.region = "us-east-1"; };
      environment = {
        AWS_ACCESS_KEY_ID = "access_key_id";
        AWS_SECRET_ACCESS_KEY = "secret_access_key";
      };
    };
  };
}
