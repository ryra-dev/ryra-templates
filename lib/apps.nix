# What Ryra writes for one machine, read as the service module's arguments: the list of apps in
# modules/ryra/services.json, and beside it the settings an app was installed with, when it has
# any. Every machine Ryra installs apps on reads them through here, whoever builds the rest of it.
{ machineDir, registries }:
let
  file = name: machineDir + "/modules/ryra/${name}";
  json = name: if builtins.pathExists (file name) then builtins.fromJSON (builtins.readFile (file name)) else { };
  web = json "web.json";
  auth = json "auth.json";
  backups = json "backup.json";
in
rec {
  enabled = builtins.fromJSON (builtins.readFile (file "services.json"));
  settings = if builtins.pathExists (file "settings.nix") then import (file "settings.nix") else { };
  provider = settings.auth.provider or null;
  sites = map (name: (settings.${name}.web or { }) // (web.${name} or { })) enabled;
  arguments = {
    inherit registries;
    backupRepositoryFor = name:
      if backups ? ${name} then (if backups.${name} == null then null else {
        path = backups.${name}.repository;
        inherit (backups.${name}) environmentFile;
      }) else settings.backup.repositories.${name} or { path = "/srv/backups/${name}"; };
    services = builtins.listToAttrs (map (name: {
      inherit name;
      value = (settings.${name} or { }) // { web = (settings.${name}.web or { }) // (web.${name} or { }); }
        // (if auth ? ${name} then { auth = (settings.${name}.auth or { }) // auth.${name}; } else { });
    }) enabled);
  };
}
