{
  backup.repositories.forgejo = {
    path = "s3:https://s3.example.test/backups/forgejo";
    environmentFile = "/run/secrets/backup-forgejo";
  };
}
