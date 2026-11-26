#!/bin/sh
# Brings a Node.js for the launcher into .scanner/runtime and hands over to scripts/launch/main.mjs.
# POSIX sh only; it downloads with whichever of curl, wget or python3 the system has, and the pinned
# checksum decides whether the download is trusted.

VERSION=22.23.3
ROOT=$(cd "$(dirname "$0")/../.." && pwd)

close() {
  if [ -t 0 ]; then
    printf '\nНажмите Enter, чтобы закрыть окно.'
    read -r _ || true
  fi
  exit 1
}

fail() {
  printf '\033[31m✗\033[0m %s\n' "$1"
  shift
  for hint in "$@"; do printf '   %s\n' "$hint"; done
  close
}

have() { command -v "$1" >/dev/null 2>&1; }

fetch() {
  if have curl; then curl -fL --retry 3 --connect-timeout 30 -o "$2" "$1"
  elif have wget; then wget -q -O "$2" "$1"
  elif have python3; then python3 -c 'import sys, urllib.request; urllib.request.urlretrieve(sys.argv[1], sys.argv[2])' "$1" "$2"
  else return 127
  fi
}

sha256() {
  if have sha256sum; then sha256sum "$1" | cut -d ' ' -f 1
  elif have shasum; then shasum -a 256 "$1" | cut -d ' ' -f 1
  elif have openssl; then openssl dgst -sha256 "$1" | sed 's/.*= *//'
  elif have python3; then python3 -c 'import hashlib, sys; print(hashlib.sha256(open(sys.argv[1], "rb").read()).hexdigest())' "$1"
  else return 127
  fi
}

# The command that installs a missing system program, for the package manager this system has.
install_hint() {
  if have apt-get; then echo "Установите: sudo apt-get install $1"
  elif have dnf; then echo "Установите: sudo dnf install $1"
  elif have pacman; then echo "Установите: sudo pacman -S $1"
  elif have zypper; then echo "Установите: sudo zypper install $1"
  else echo "Установите пакетным менеджером системы: $1"
  fi
}

[ -f "$ROOT/pnpm-workspace.yaml" ] || fail "В папке $ROOT нет файлов проекта Scanner." 'Запускайте LAUNCH_* из корня папки проекта.'

case "$(uname -s)" in
  Darwin) platform=darwin ;;
  Linux) platform=linux ;;
  *) fail "Система $(uname -s) не поддерживается этим файлом." 'Для Windows есть LAUNCH_WIN.bat.' ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) fail "Процессор $(uname -m) не поддерживается." 'Поддерживаются x86-64 и ARM64.' ;;
esac
# A Terminal running under Rosetta reports x86_64 on Apple Silicon; the native build is the right one.
if [ "$platform" = darwin ] && [ "$arch" = x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null)" = 1 ]; then
  arch=arm64
fi
if [ "$platform" = linux ] && ldd --version 2>&1 | grep -qi musl; then
  fail 'Linux на musl (Alpine и подобные) не поддерживается.' 'Нужен дистрибутив на glibc: Ubuntu, Debian, Fedora, Mint и т. п.'
fi

case "$platform-$arch" in
  darwin-arm64) SHA256=23b25245dcfb9af7262f8ff142e9e2e0af025368117329e7a7458a51e5922f53 ;;
  darwin-x64) SHA256=8a677b0219178efd6eb0e475457c4afb452b521a92f6e67845a73bd85727f2a8 ;;
  linux-arm64) SHA256=5ced2d48d1d7198739b7f86804de0171aefb6823b684b12341d3321afc3cb0b2 ;;
  linux-x64) SHA256=1084aa36196bba4c3a5e69a1ee388a6e4ff729dad09445fbcd434b28fe3c24af ;;
esac

NAME=node-v$VERSION-$platform-$arch
NODE_DIR=$ROOT/.scanner/runtime/$NAME
NODE=$NODE_DIR/bin/node

if [ ! -x "$NODE" ]; then
  have tar || fail 'Не найдена программа tar.' "$(install_hint tar)" 'Затем запустите снова.'
  have gzip || fail 'Не найдена программа gzip.' "$(install_hint gzip)" 'Затем запустите снова.'
  downloads=$ROOT/.scanner/cache/downloads
  mkdir -p "$downloads" "$ROOT/.scanner/runtime" || fail "Нет доступа на запись в $ROOT/.scanner." 'Переместите папку проекта туда, где у вас есть права записи.'
  archive=$downloads/$NAME.tar.gz
  if [ ! -f "$archive" ] || [ "$(sha256 "$archive" 2>/dev/null)" != "$SHA256" ]; then
    printf '\033[36m›\033[0m Скачиваю Node.js %s…\n' "$VERSION"
    fetch "https://nodejs.org/dist/v$VERSION/$NAME.tar.gz" "$archive.part"
    status=$?
    [ $status -eq 127 ] && fail 'Нечем скачивать файлы: нужна одна из программ curl, wget или python3.' "$(install_hint curl)" 'Затем запустите снова.'
    [ $status -ne 0 ] && { rm -f "$archive.part"; fail 'Не удалось скачать Node.js.' 'Проверьте подключение к интернету и запустите снова.' \
      "Если интернет есть, в системе может не быть корневых сертификатов. $(install_hint ca-certificates)"; }
    actual=$(sha256 "$archive.part") || fail 'Нечем проверить контрольную сумму: нужна одна из программ sha256sum, shasum, openssl или python3.' "$(install_hint coreutils)"
    if [ "$actual" != "$SHA256" ]; then
      rm -f "$archive.part"
      fail 'Скачанный Node.js не совпал с ожидаемой контрольной суммой — файл удалён.' 'Запустите снова.'
    fi
    mv "$archive.part" "$archive"
  fi
  rm -rf "$NODE_DIR.staging"
  mkdir -p "$NODE_DIR.staging"
  tar -xzf "$archive" -C "$NODE_DIR.staging" || fail 'Не удалось распаковать Node.js.' 'Запустите снова.'
  mv "$NODE_DIR.staging/$NAME" "$NODE_DIR" && rm -rf "$NODE_DIR.staging"
  "$NODE" --version >/dev/null 2>&1 || fail 'Node.js распакован, но не запускается.' "Удалите папку $NODE_DIR и запустите снова."
fi

SCANNER_PAUSE_ON_ERROR=1 exec "$NODE" "$ROOT/scripts/launch/main.mjs" "$@"
