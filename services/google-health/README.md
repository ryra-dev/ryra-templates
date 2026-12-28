# Google Health

Reads what a Fitbit or Pixel Watch has synced to Google Health. Ryra has no Google client for it
yet: health scopes are restricted ones, which Google reviews before an app may ask everybody for
them. Until then, make a client of your own, for yourself and up to 100 test users:

1. Create a project in the [Google Cloud console](https://console.cloud.google.com/projectcreate)
   and enable the [Google Health API](https://console.cloud.google.com/apis/library/health.googleapis.com) in it.
2. Under [Google Auth Platform](https://console.cloud.google.com/auth/overview), set the audience to
   External, leave it in testing and add your personal Google account as a test user. Google Health
   takes no Workspace accounts.
3. Under Clients, create one of type **Desktop app** and download its JSON to
   `~/.config/ryra/publisher/google-health.json` on the computer you connect from.
4. Restart Ryra there and connect Google Health.

While the project is in testing, Google ends a sign-in after 7 days, and you connect again.
