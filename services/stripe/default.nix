# A connection only. An agent gets the key through `ryra integrations run` and calls Stripe's
# API, or Stripe's own CLI, which reads STRIPE_API_KEY, itself. There is no fixed address to
# verify against: a restricted key answers only the resources it was given, and which those are
# is the person's choice.
{
  meta = {
    title = "Stripe";
    summary = "Payments, customers, subscriptions, invoices and payouts of your Stripe account";
    tags = [ "finance" ];
    url = "https://stripe.com";
    auth.stripe = {
      label = "Stripe";
      why = "Read your payments, customers and payouts, and change what the key you make allows.";
      connect = {
        kind = "token";
        page = "https://dashboard.stripe.com/apikeys";
        scopes = "Create a restricted key and give it Read on what an agent should see, and Write only where it should change something. A secret key reaches the whole account, refunds and payouts included.";
        fields = [ "api_key" ];
      };
      environment.STRIPE_API_KEY = "api_key";
    };
  };
}
