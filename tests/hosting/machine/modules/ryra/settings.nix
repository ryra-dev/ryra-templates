{
  backup.repositories.nextcloud = {
    path = "s3:https://s3.example.test/backups/nextcloud";
    environmentFile = "/run/secrets/backup-nextcloud";
  };
}
