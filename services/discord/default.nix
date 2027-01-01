{
  meta = {
    title = "Discord";
    summary = "Read and send messages in your Discord servers through a bot of yours";
    tags = [ "communication" ];
    url = "https://discord.com";
    auth.discord = {
      label = "Discord";
      why = "Read the channels and messages of the Discord servers you add your bot to, and send messages there as the bot. Your own direct messages are not reached.";
      connect = {
        kind = "token";
        page = "https://discord.com/developers/applications";
        scopes = ''
          1. Create an application.
          2. Under **Bot**, turn on **Message Content Intent**, without which messages read as empty, and copy the token from **Reset Token**.
          3. Under **OAuth2**, make a link with the scope bot and the permissions View Channels, Send Messages and Read Message History, and open it to add the bot to your server.
          4. Paste the token below.
        '';
        fields = [ "token" ];
      };
      verify = {
        url = "https://discord.com/api/v10/users/@me";
        headers.Authorization = "Bot {token}";
        present = [ "/id" ];
        require."/bot" = true;
      };
      environment.DISCORD_BOT_TOKEN = "token";
    };
  };
}
