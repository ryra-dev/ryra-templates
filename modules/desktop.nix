{ config, lib, pkgs, ... }:
let
  common = builtins.readFile ./desktop/common.sh;
  wallpaper = pkgs.runCommand "ryra-wallpapers" {} ''
    install -Dm444 ${./desktop/horizon-light.svg} "$out/share/backgrounds/ryra/horizon-light.svg"
    mkdir -p "$out/share/gnome-background-properties"
    cat > "$out/share/gnome-background-properties/ryra.xml" <<EOF
    <?xml version="1.0" encoding="UTF-8"?>
    <!DOCTYPE wallpapers SYSTEM "gnome-wp-list.dtd">
    <wallpapers>
      <wallpaper deleted="false">
        <name>Ryra Horizon light</name>
        <filename>$out/share/backgrounds/ryra/horizon-light.svg</filename>
        <filename-dark>$out/share/backgrounds/ryra/horizon-light.svg</filename-dark>
        <options>zoom</options>
        <pcolor>#121213</pcolor>
        <scolor>#121213</scolor>
      </wallpaper>
    </wallpapers>
    EOF
  '';
  # A mirrored screen keeps its size: gnome-remote-desktop ignores SetDesktopSize in
  # mirror-primary mode, and noVNC then draws it 1:1 behind scrollbars. mandatory.json
  # wins over the resize the viewer's address asks for.
  novnc = if config.ryra.desktop.computerControl.enable
    then pkgs.runCommand "ryra-novnc" {} ''
      mkdir -p "$out"
      printf '%s\n' '{"resize":"scale"}' > "$out/mandatory.json"
      cp -r ${pkgs.novnc}/share/webapps/novnc/. "$out/"
    ''
    else "${pkgs.novnc}/share/webapps/novnc";
  helper = pkgs.writeShellApplication {
    name = "ryra-desktop";
    runtimeInputs = with pkgs; [ coreutils systemd curl jq tigervnc gawk ];
    text = ''
      ${common}
      ${builtins.readFile ./desktop/control.sh}
    '';
  };
  session = pkgs.writeShellApplication {
    name = "ryra-desktop-session";
    runtimeInputs = with pkgs; [ coreutils systemd gnome-session gnome-remote-desktop dbus openssl python3Packages.websockify ];
    text = ''
      ${common}
      export RYRA_NOVNC=${novnc}
      export RYRA_GNOME_REMOTE_DESKTOP=${pkgs.gnome-remote-desktop}/libexec/gnome-remote-desktop-daemon
      ${builtins.readFile ./desktop/session.sh}
    '';
  };
in {
  options.ryra.desktop.enable = lib.mkEnableOption "the Ryra virtual desktop" // { default = true; };
  config = lib.mkIf config.ryra.desktop.enable {
    # Cloud images such as nixpkgs' amazon-image turn udisks2 off, and GNOME needs it.
    services.udisks2.enable = lib.mkForce true;
    environment.systemPackages = with pkgs; [
      helper wallpaper firefox gnome-console gnome-control-center
    ];
    nixpkgs.overlays = [(final: prev: {
      gnome-remote-desktop = prev.gnome-remote-desktop.overrideAttrs (old: {
        buildInputs = old.buildInputs ++ [ final.libvncserver ];
        mesonFlags = old.mesonFlags ++ [ "-Dvnc=true" ];
        # GNOME's VNC listener is otherwise public TCP. The patch also fixes
        # cleanup of absent GPU resources closing descriptor 0 on headless hosts.
        patches = (old.patches or []) ++ [ ./desktop/gnome-remote-desktop.patch ]
          ++ lib.optional config.ryra.desktop.computerControl.enable ./desktop/gnome-remote-desktop-mirror.patch;
      });
    })];
    services.desktopManager.gnome = {
      enable = true;
      extraGSettingsOverridePackages = [ pkgs.gnome-remote-desktop ];
      extraGSettingsOverrides = ''
        [org.gnome.shell]
        favorite-apps=['firefox.desktop', 'org.gnome.Console.desktop', 'org.gnome.Nautilus.desktop', 'org.gnome.Settings.desktop']
        [org.gnome.desktop.remote-desktop.vnc.headless]
        enable=true
        [org.gnome.desktop.background]
        picture-uri='file://${wallpaper}/share/backgrounds/ryra/horizon-light.svg'
        picture-uri-dark='file://${wallpaper}/share/backgrounds/ryra/horizon-light.svg'
        picture-options='zoom'
        [org.gnome.desktop.lockdown]
        disable-lock-screen=true
        [org.gnome.desktop.session]
        idle-delay=uint32 0
      '';
    };
    # Enabling a desktop must not change the server's network configuration.
    networking.networkmanager.enable = lib.mkOverride 900 false;
    services.avahi.enable = lib.mkOverride 900 false;
    services.gnome.gnome-user-share.enable = lib.mkOverride 900 false;
    services.gnome.rygel.enable = lib.mkOverride 900 false;
    services.gnome.gnome-initial-setup.enable = false;
    hardware.graphics.enable = true;
    fonts.enableDefaultPackages = true;
    systemd.user.services."org.gnome.Shell@" = {
      overrideStrategy = "asDropin";
      # Inherit the login PATH. NixOS's generated service PATH hides desktop apps.
      path = lib.mkForce [];
      serviceConfig.ExecStart = [ "" ("${pkgs.gnome-shell}/bin/gnome-shell --headless --wayland-display=wayland-ryra --mode=%i"
        + lib.optionalString config.ryra.desktop.computerControl.enable " --virtual-monitor 1920x1080") ];
    };
    security.pam.services.ryra-desktop.startSession = true;
    security.polkit.extraConfig = ''
      polkit.addRule(function(action, subject) {
        if (action.id === "org.freedesktop.systemd1.manage-units"
            && action.lookup("unit") === "ryra-desktop@" + subject.user + ".service"
            && ["start", "stop", "restart", "reset-failed"].indexOf(action.lookup("verb")) !== -1) {
          return polkit.Result.YES;
        }
      });
    '';

    systemd.services."ryra-desktop@" = {
      description = "Ryra desktop session";
      after = [ "systemd-logind.service" ];
      requires = [ "systemd-logind.service" ];
      environment = {
        XDG_SESSION_TYPE = "wayland";
        XDG_SESSION_CLASS = "user";
      };
      serviceConfig = {
        ExecStart = "${session}/bin/ryra-desktop-session";
        User = "%i";
        PAMName = "ryra-desktop";
        WorkingDirectory = "~";
        UMask = "0077";
        KillMode = "mixed";
        TimeoutStopSec = 10;
        NoNewPrivileges = true;
      };
    };
  };
}
