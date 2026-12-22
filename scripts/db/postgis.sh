#!/bin/sh
# Builds PostGIS for the PostgreSQL 17 that runs the project's cluster and installs it as an extension.
#
#   sh scripts/db/postgis.sh fetch     download the three source archives and check them
#   sh scripts/db/postgis.sh build     build GEOS and PROJ into var/postgis, then PostGIS against them
#   sh scripts/db/postgis.sh install   copy the PostGIS extension files into PostgreSQL's extension folders
#   sh scripts/db/postgis.sh status    say what is installed
#   sh scripts/db/postgis.sh clean     remove the build tree (keeps var/postgis and the installed extension)
#
# Why from source: the Homebrew "postgis" package is built for PostgreSQL 18 and 19 only, and installing it
# would change 120 other packages on this computer. This script needs cmake and the Xcode command line tools
# and changes nothing else: GEOS and PROJ live in var/postgis inside the project, PostGIS itself goes where
# PostgreSQL looks for extensions ($(pg_config --pkglibdir) and $(pg_config --sharedir)/extension).
#
# Left out on purpose: raster (needs GDAL), protobuf output, GeoJSON input (needs json-c), SFCGAL and the
# address standardizer. BrightMatch uses geography points, distances and radius searches only.
#
# If the project folder moves, run build and install again: PostGIS links to var/postgis by its full path.
set -eu

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PREFIX="$ROOT/var/postgis"
WORK="$ROOT/var/postgis-build"
PG_CONFIG="${PG_CONFIG:-$(command -v pg_config)}"
JOBS="$(sysctl -n hw.ncpu 2>/dev/null || echo 4)"

GEOS=3.14.1
PROJ=9.7.1
POSTGIS=3.6.4
# SHA-256 of the archives as published on download.osgeo.org (checked against the site's MD5 files on 2026-12-22).
GEOS_SHA=3c20919cda9a505db07b5216baa980bacdaa0702da715b43f176fb07eff7e716
PROJ_SHA=6c097dc803c561929cdfcc46e4bf9945ea977611fb31493ad14e88edaeae260f
POSTGIS_SHA=ed8dc6679f1e06f7b113592b04cde2a7e00f1b1e681294c8ca2204058990cec6

need() { command -v "$1" >/dev/null 2>&1 || { echo "Perintah $1 tidak ditemukan." >&2; exit 1; }; }
check() { # file, expected sha256
  got="$(shasum -a 256 "$1" | cut -d' ' -f1)"
  [ "$got" = "$2" ] || { echo "Sidik $1 tidak cocok: $got" >&2; exit 1; }
}

fetch() {
  need curl; need shasum
  mkdir -p "$WORK/src"
  cd "$WORK/src"
  [ -f "geos-$GEOS.tar.bz2" ] || curl -fL --retry 3 -o "geos-$GEOS.tar.bz2" "https://download.osgeo.org/geos/geos-$GEOS.tar.bz2"
  [ -f "proj-$PROJ.tar.gz" ] || curl -fL --retry 3 -o "proj-$PROJ.tar.gz" "https://download.osgeo.org/proj/proj-$PROJ.tar.gz"
  [ -f "postgis-$POSTGIS.tar.gz" ] || curl -fL --retry 3 -o "postgis-$POSTGIS.tar.gz" "https://download.osgeo.org/postgis/source/postgis-$POSTGIS.tar.gz"
  check "geos-$GEOS.tar.bz2" "$GEOS_SHA"
  check "proj-$PROJ.tar.gz" "$PROJ_SHA"
  check "postgis-$POSTGIS.tar.gz" "$POSTGIS_SHA"
  echo "Tiga arsip sumber ada dan sidiknya cocok."
}

build() {
  need cmake; need make; need clang; need perl; need xml2-config
  [ -x "$PG_CONFIG" ] || { echo "pg_config tidak ditemukan." >&2; exit 1; }
  case "$("$PG_CONFIG" --version)" in "PostgreSQL 17."*) ;; *) echo "Skrip ini untuk PostgreSQL 17, ditemukan: $("$PG_CONFIG" --version)" >&2; exit 1 ;; esac
  fetch
  SDK="$(xcrun --show-sdk-path)"
  cd "$WORK"
  rm -rf "geos-$GEOS" "proj-$PROJ" "postgis-$POSTGIS" build-geos build-proj
  tar xjf "src/geos-$GEOS.tar.bz2"
  tar xzf "src/proj-$PROJ.tar.gz"
  tar xzf "src/postgis-$POSTGIS.tar.gz"

  # Libraries carry their full path as install name, so PostGIS finds them without any environment setting.
  cmake -S "geos-$GEOS" -B build-geos -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$PREFIX" -DCMAKE_INSTALL_NAME_DIR="$PREFIX/lib" \
    -DCMAKE_FIND_FRAMEWORK=NEVER -DBUILD_TESTING=OFF -DBUILD_DOCUMENTATION=OFF -DBUILD_GEOSOP=OFF
  cmake --build build-geos -j "$JOBS"
  cmake --install build-geos

  # PROJ with the system's SQLite; no network grids, no TIFF grids, no command line tools.
  cmake -S "proj-$PROJ" -B build-proj -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$PREFIX" -DCMAKE_INSTALL_NAME_DIR="$PREFIX/lib" \
    -DCMAKE_FIND_FRAMEWORK=NEVER -DCMAKE_IGNORE_PREFIX_PATH=/opt/homebrew -DBUILD_TESTING=OFF -DBUILD_APPS=OFF -DENABLE_CURL=OFF -DENABLE_TIFF=OFF \
    -DEXE_SQLITE3=/usr/bin/sqlite3 -DSQLite3_INCLUDE_DIR="$SDK/usr/include" -DSQLite3_LIBRARY="$SDK/usr/lib/libsqlite3.tbd"
  cmake --build build-proj -j "$JOBS"
  cmake --install build-proj

  cd "postgis-$POSTGIS"
  PKG_CONFIG_PATH="$PREFIX/lib/pkgconfig" ./configure --with-pgconfig="$PG_CONFIG" --with-geosconfig="$PREFIX/bin/geos-config" --with-projdir="$PREFIX" \
    --with-xml2config=/usr/bin/xml2-config --without-raster --without-protobuf --without-json --without-sfcgal --without-address-standardizer \
    --without-gui --without-nls --without-phony-revision
  make -j "$JOBS"
  echo "Selesai dibangun. Lanjutkan dengan: sh scripts/db/postgis.sh install"
}

install() {
  [ -d "$WORK/postgis-$POSTGIS" ] || { echo "Belum dibangun. Jalankan: sh scripts/db/postgis.sh build" >&2; exit 1; }
  cd "$WORK/postgis-$POSTGIS"
  make install
  status
}

status() {
  share="$("$PG_CONFIG" --sharedir)/extension"
  lib="$("$PG_CONFIG" --pkglibdir)"
  if [ -f "$share/postgis.control" ]; then
    echo "PostGIS terpasang untuk $("$PG_CONFIG" --version): $(grep default_version "$share/postgis.control")"
    ls "$lib" | grep -i postgis | sed 's/^/  /'
  else
    echo "PostGIS belum terpasang untuk $("$PG_CONFIG" --version)."
  fi
  [ -d "$PREFIX/lib" ] && echo "GEOS dan PROJ: $PREFIX" || echo "GEOS dan PROJ belum dibangun di $PREFIX."
}

clean() { rm -rf "$WORK"; echo "Folder build dihapus."; }

case "${1:-}" in
  fetch) fetch ;;
  build) build ;;
  install) install ;;
  status) status ;;
  clean) clean ;;
  *) echo "Pemakaian: sh scripts/db/postgis.sh fetch|build|install|status|clean" >&2; exit 1 ;;
esac
