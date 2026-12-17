{
  meta = {
    title = "Voice server";
    summary = "Talk with Ryra through a voice server you run yourself";
    tags = [ "ai" ];
    url = "https://github.com/huggingface/speech-to-speech";
    auth.voice-server = {
      label = "Voice server";
      why = "Talk with Ryra through a voice server you run yourself, with nothing sent to OpenAI.";
      connect = {
        kind = "token";
        page = "https://github.com/huggingface/speech-to-speech";
        scopes = ''
          Run a server that answers the OpenAI Realtime API over WebRTC, such as Hugging Face speech-to-speech.
          Give its address as this machine reaches it, like http://localhost:8765.
          Give a key only where the server asks for one.
        '';
        fields = [ "address" ];
        optional = [ "key" ];
      };
    };
  };
}
