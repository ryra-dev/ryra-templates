{
  package = pkgs: import ../../adapters/package.nix { inherit pkgs; service = "telegram"; };
  meta = {
    title = "Telegram";
    summary = "Read what people write to a Telegram bot of yours, and answer them";
    tags = [ "communication" ];
    url = "https://telegram.org";
    adapters.telegram = {
      label = "Telegram";
      command = [ "ryra-adapter-telegram" ];
      connection = "telegram";
      views.account = {
        label = "Bot";
        parameters = { };
      };
    };
    auth.telegram = {
      label = "Telegram";
      why = "Read the messages sent to one Telegram bot of yours, and send messages as that bot to people who have written to it and to groups it is in. Your own chats are not reached.";
      connect = {
        kind = "token";
        page = "https://t.me/BotFather";
        scopes = "Send /newbot to BotFather, name the bot and paste the token it answers with. In a group the bot sees only what is addressed to it until you turn that off with /setprivacy.";
        fields = [ "token" ];
      };
      # The token is part of the address, so the check is a read through the adapter.
      verify = { adapter = "telegram"; view = "account"; };
      environment.TELEGRAM_BOT_TOKEN = "token";
    };
  };
}
