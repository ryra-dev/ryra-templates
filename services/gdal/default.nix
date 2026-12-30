{
  meta = {
    title = "GDAL";
    summary = "Convert, reproject and cut map data between formats such as GeoPackage, Shapefile, GeoJSON and GeoTIFF";
    tags = [ "programs" "design" ];
    url = "https://gdal.org";

    optionRoot = [ ];
    stateless = true;
    needs = [ ];
    provides = [ ];
    secrets = { };
    secretAliases = { };
  };

  module =
    { ... }:
    { pkgs, ... }:
    {
      environment.systemPackages = [ pkgs.gdal ];
    };
}
