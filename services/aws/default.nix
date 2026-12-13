{
  meta = {
    title = "AWS";
    summary = "Your organization's Amazon Web Services account";
    category = "cloud";
    url = "https://aws.amazon.com";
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
      environment = {
        AWS_ACCESS_KEY_ID = "access_key_id";
        AWS_SECRET_ACCESS_KEY = "secret_access_key";
      };
    };
  };
}
