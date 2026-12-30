{ config, lib, pkgs, cuaDriver, cuaGnomeExtension, ... }:
let
  cfg = config.ryra.desktop.computerControl;
  extension = pkgs.runCommand "cua-gnome-extension" {} ''
    mkdir -p "$out/share/gnome-shell/extensions"
    cp -r ${cuaGnomeExtension} "$out/share/gnome-shell/extensions/winrects@cua"
  '';
  # The libspa crate it pins does not compile against the bindings clang 23 makes of PipeWire.
  clang21 = pkgs.rustPlatform.bindgenHook.overrideAttrs {
    clang = pkgs.llvmPackages_21.clang;
    libclang = lib.getLib pkgs.llvmPackages_21.clang.cc;
  };
  driver = pkgs.writeShellApplication {
    name = "cua-driver";
    runtimeInputs = with pkgs; [ coreutils systemd imagemagick glib ];
    text = ''
      export RYRA_CUA_DRIVER=${lib.getExe cfg.package}
      ${builtins.readFile ./desktop/computer-control.sh}
    '';
  };
in {
  options.ryra.desktop.computerControl = {
    enable = lib.mkEnableOption "local agent control of the Ryra virtual desktop" // {
      default = config.ryra.desktop.enable;
      defaultText = lib.literalExpression "config.ryra.desktop.enable";
    };
    package = lib.mkOption {
      type = lib.types.package;
      default = cuaDriver.overrideAttrs (old: {
        buildInputs = old.buildInputs ++ [ pkgs.zstd ];
        nativeBuildInputs = map (input: if input == pkgs.rustPlatform.bindgenHook then clang21 else input)
          old.nativeBuildInputs;
        patches = (old.patches or []) ++ [ ./desktop/cua-gnome-shell.patch ];
      });
      description = "Cua Driver package wrapped to use the current user's Ryra desktop.";
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = [{
      assertion = config.ryra.desktop.enable;
      message = "Computer control requires ryra.desktop.enable.";
    }];
    environment.systemPackages = [ driver extension ];
    programs.dconf.profiles.user.databases = [{
      settings."org/gnome/shell".enabled-extensions = [ "winrects@cua" ];
    }];
    services.gnome.at-spi2-core.enable = true;
    # A long-lived user manager may still carry the accessibility-disabled
    # environment from before this option was enabled.
    systemd.services."ryra-desktop@".environment = {
      NO_AT_BRIDGE = "0";
      GTK_A11Y = "atspi";
    };
    # No Cua daemon, listener, or automatic desktop startup. Ryra starts the
    # local stdio process beside each agent it launches.
  };
}
