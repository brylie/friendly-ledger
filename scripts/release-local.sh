#!/usr/bin/env bash
# Builds, signs and notarizes a release on the developer's Mac and uploads it
# to a draft GitHub release (decision D60). The maintainer runs this; an agent
# never does, because it uses the signing certificate and notarization key.
#
# Usage: scripts/release-local.sh v0.1.0-rc.1 notes.md
#
# notes.md holds the release notes, written in plain language before the build,
# as plain text with no Markdown formatting (docs/release.md, step 3).
# The same text goes into the GitHub release and into latest.json, which the
# editor sees in the app's update message (D77).
#
# The script makes the tag. With no such tag on GitHub, it builds the latest
# commit of origin/main, and only after every check passes and you answer "y"
# does it tag that commit, push the tag and upload. A tag already on GitHub (for
# a run that stopped after pushing it) must be on a commit in origin/main, and
# that commit is built. The build runs in a clean worktree outside this
# checkout, with its own Cargo build folder.
#
# Signing and notarization settings come from the environment, or from
# release.env in the certificates folder (default: ../friendly-ledger-certs,
# or set FRIENDLY_LEDGER_CERTS). release.env holds no secrets:
#
#   APPLE_SIGNING_IDENTITY=<SHA-1 hash of the Developer ID Application certificate>
#   APPLE_API_ISSUER=<Issuer ID from App Store Connect, Users and Access, Integrations>
#   TAURI_SIGNING_PRIVATE_KEY=<absolute path of the update key file (D77)>
#
# The update key's password is asked for when the script starts, unless
# TAURI_SIGNING_PRIVATE_KEY_PASSWORD is already set.
#
# The notarization key is the one AuthKey_<KEY ID>.p8 file in that folder.
# The certificate itself must be in your login keychain.
set -euo pipefail

say() { printf '\n==> %s\n' "$*"; }
fail() {
	printf '\nStopped: %s\n' "$*" >&2
	exit 1
}

tag="${1:-}"
[[ "$tag" =~ ^v(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$ ]] ||
	fail "give a release tag, such as v1.0.0 or v0.1.0-rc.1 (D56)."
version="${tag#v}"
notes="${2:-}"
[[ -s "$notes" ]] || fail "give the release notes file, written before the build (docs/release.md)."
notes="$(cd "$(dirname "$notes")" && pwd -P)/$(basename "$notes")"

repo="$(git rev-parse --show-toplevel)"
certs="${FRIENDLY_LEDGER_CERTS:-$repo/../friendly-ledger-certs}"
[[ -d "$certs" ]] || fail "no certificates folder at $certs. Set FRIENDLY_LEDGER_CERTS."
# Absolute, because the build runs in another directory.
certs="$(cd "$certs" && pwd -P)"
if [[ -f "$certs/release.env" ]]; then
	# shellcheck disable=SC1091 # The file is outside the repository.
	source "$certs/release.env"
fi

say "Checking the signing and notarization settings"
[[ -n "${APPLE_SIGNING_IDENTITY:-}" ]] || fail "set APPLE_SIGNING_IDENTITY to the SHA-1 hash of the certificate."
[[ -n "${APPLE_API_ISSUER:-}" ]] || fail "set APPLE_API_ISSUER to the App Store Connect Issuer ID."
[[ "$APPLE_SIGNING_IDENTITY" =~ ^[0-9A-F]{40}$ ]] ||
	fail "APPLE_SIGNING_IDENTITY must be the certificate's 40-character SHA-1 hash, because two certificates can share a name."
security find-identity -v -p codesigning | grep -q "$APPLE_SIGNING_IDENTITY" ||
	fail "the certificate $APPLE_SIGNING_IDENTITY is not in your keychain."
shopt -s nullglob
keys=("$certs"/AuthKey_*.p8)
shopt -u nullglob
[[ ${#keys[@]} -eq 1 ]] || fail "expected exactly one AuthKey_*.p8 in $certs, found ${#keys[@]}."
APPLE_API_KEY_PATH="${keys[0]}"
APPLE_API_KEY="$(basename "$APPLE_API_KEY_PATH" .p8)"
APPLE_API_KEY="${APPLE_API_KEY#AuthKey_}"
export APPLE_SIGNING_IDENTITY APPLE_API_ISSUER APPLE_API_KEY APPLE_API_KEY_PATH
# Tauri would import a certificate from these into a temporary keychain.
# Locally the login keychain has it already.
unset APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD

say "Checking the tag $tag"
# The release goes to WesternFriend/friendly-ledger, so the tag and main must
# come from there too, not from a fork.
origin_url="$(git -C "$repo" remote get-url origin)"
[[ "$origin_url" =~ ^(git@github\.com:|ssh://git@github\.com/|https://github\.com/)WesternFriend/friendly-ledger(\.git)?$ ]] ||
	fail "origin is $origin_url, not github.com/WesternFriend/friendly-ledger."
git -C "$repo" fetch --quiet origin main || fail "could not fetch main from GitHub."
remote_tag="$(git -C "$repo" ls-remote --tags origin "refs/tags/$tag")" ||
	fail "could not read the tags on GitHub."
if [[ -n "$remote_tag" ]]; then
	# A run that pushed the tag and then stopped: build that tag again.
	git -C "$repo" fetch --quiet origin "refs/tags/$tag:refs/tags/$tag" ||
		fail "the tag $tag on this Mac is not the one on GitHub. Delete it here with: git tag -d $tag"
	commit="$(git -C "$repo" rev-parse "$tag^{commit}")"
	git -C "$repo" merge-base --is-ancestor "$commit" origin/main ||
		fail "$tag is not on a commit in origin/main."
	new_tag=""
	say "The tag $tag is on GitHub already, on $(git -C "$repo" log -1 --format='%h %s' "$commit")."
else
	git -C "$repo" rev-parse --quiet --verify "refs/tags/$tag" >/dev/null &&
		fail "the tag $tag is on this Mac but not on GitHub. Delete it with: git tag -d $tag. The script makes the tag itself."
	commit="$(git -C "$repo" rev-parse "origin/main^{commit}")"
	new_tag="yes"
	say "No tag $tag on GitHub yet. The script builds the latest commit of main, $(git -C "$repo" log -1 --format='%h %s' "$commit"), and tags it only after every check passes."
fi
if mise exec -- gh release view "$tag" --repo WesternFriend/friendly-ledger >/dev/null 2>&1; then
	fail "a GitHub release for $tag already exists. Check it on GitHub first."
fi

work="$(mktemp -d "${TMPDIR:-/tmp}/friendly-ledger-release.XXXXXX")"
# The real path: mise compares trusted paths without following the /var link.
work="$(cd "$work" && pwd -P)"
mounted=""
cleanup() {
	[[ -n "$mounted" ]] && hdiutil detach -quiet "$mounted" || true
	git -C "$repo" worktree remove --force "$work/src" 2>/dev/null || true
	# Only ever the folder mktemp made above.
	case "$work" in
	*/friendly-ledger-release.??????) rm -rf "$work" ;;
	esac
}
trap cleanup EXIT

say "Making a clean worktree of $tag (${commit:0:7})"
git -C "$repo" worktree add --quiet --detach "$work/src" "$commit"
cd "$work/src"
export MISE_TRUSTED_CONFIG_PATHS="$work/src"
export CARGO_TARGET_DIR="$work/target"

app_version="$(mise exec -- node -p 'require("./src-tauri/tauri.conf.json").version')"
crate_version="$(grep -m1 '^version' src-tauri/Cargo.toml | sed -E 's/.*"(.*)".*/\1/')"
[[ "$app_version" == "$version" && "$crate_version" == "$version" ]] ||
	fail "tag $tag, tauri.conf.json $app_version and Cargo.toml $crate_version must agree."

# The update key (D77). Needed once bundle.createUpdaterArtifacts is on in the tagged
# tauri.conf.json.
updater="$(mise exec -- node -p 'require("./src-tauri/tauri.conf.json").bundle.createUpdaterArtifacts === true')"
if [[ "$updater" == "true" ]]; then
	[[ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]] ||
		fail "set TAURI_SIGNING_PRIVATE_KEY to the update key's path, in release.env or the environment."
	[[ "$TAURI_SIGNING_PRIVATE_KEY" != /* || -f "$TAURI_SIGNING_PRIVATE_KEY" ]] ||
		fail "no update key at $TAURI_SIGNING_PRIVATE_KEY."
	# The password is a secret, so it is never in release.env: paste it from the password manager.
	if [[ -z "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" ]]; then
		read -rsp "Update key password (from the password manager): " TAURI_SIGNING_PRIVATE_KEY_PASSWORD
		echo
	fi
	[[ -n "$TAURI_SIGNING_PRIVATE_KEY_PASSWORD" ]] || fail "no update key password given."
	export TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD
fi

say "Installing and checking (npm ci, build, hk check --all)"
mise install --quiet
mise exec -- npm ci --no-audit --no-fund
mise exec -- npm run build
mise exec -- hk check --all

if [[ "$updater" == "true" ]]; then
	say "Checking the update key and its password"
	# Sign a scratch file now, so a wrong password stops here and not after notarization.
	echo "key check" >"$work/key-check.txt"
	# `signer sign` reads TAURI_SIGNING_PRIVATE_KEY as the key itself, while `tauri build` also
	# takes a path. So a path is passed with -f.
	if [[ "$TAURI_SIGNING_PRIVATE_KEY" == /* ]]; then
		key_ok() { env -u TAURI_SIGNING_PRIVATE_KEY mise exec -- npx tauri signer sign -f "$TAURI_SIGNING_PRIVATE_KEY" "$1"; }
	else
		key_ok() { mise exec -- npx tauri signer sign "$1"; }
	fi
	key_ok "$work/key-check.txt" >/dev/null 2>&1 || fail "the update key or its password is wrong."
fi

say "Building, signing and notarizing (Apple's notarization can take several minutes)"
mise exec -- npx tauri build --target aarch64-apple-darwin

bundle="$CARGO_TARGET_DIR/aarch64-apple-darwin/release/bundle"
dmg="$bundle/dmg/Friendly Ledger_${version}_aarch64.dmg"
[[ -f "$dmg" ]] || fail "no .dmg at $dmg."

say "Checking the app in the .dmg (docs/release.md, Checking a build)"
mounted="$work/mnt"
mkdir -p "$mounted"
hdiutil attach -quiet -nobrowse -readonly -mountpoint "$mounted" "$dmg"
app="$mounted/Friendly Ledger.app"
codesign --verify --deep --strict --verbose=2 "$app"
xcrun stapler validate "$app" || fail "the app has no notarization ticket. Was it notarized?"
spctl --assess --type execute --verbose "$app" 2>&1 | tee "$work/spctl.txt"
grep -q 'source=Notarized Developer ID' "$work/spctl.txt" || fail "Gatekeeper does not see a notarized Developer ID app."
archs="$(lipo -archs "$app/Contents/MacOS/friendly-ledger")"
[[ "$archs" == "arm64" ]] || fail "expected arm64 only (D59), got: $archs"
minimum="$(/usr/libexec/PlistBuddy -c 'Print :LSMinimumSystemVersion' "$app/Contents/Info.plist")"
[[ "$minimum" == "27.0" ]] || fail "expected minimum macOS 27.0 (D59), got: $minimum"
hdiutil detach -quiet "$mounted"
mounted=""

# Keep the .dmg after the worktree is removed. release-out/ is in .gitignore.
out="$repo/release-out/$tag"
mkdir -p "$out"
# GitHub turns spaces in asset names into dots, so name it that way here, and
# the checksum file names the file people download.
cp "$dmg" "$out/Friendly.Ledger_${version}_aarch64.dmg"
dmg="$out/Friendly.Ledger_${version}_aarch64.dmg"
# There is no build provenance from GitHub Actions for a local build, so the
# release carries the checksum instead.
(cd "$out" && shasum -a 256 "$(basename "$dmg")") >"$dmg.sha256"
# The update for installed copies (D77): the signed .app.tar.gz and latest.json,
# which names it. The plugin reads the signature from latest.json.
assets=("$dmg" "$dmg.sha256")
if [[ "$updater" == "true" ]]; then
	archive="$out/Friendly.Ledger_${version}_aarch64.app.tar.gz"
	cp "$bundle/macos/Friendly Ledger.app.tar.gz" "$archive"
	cp "$bundle/macos/Friendly Ledger.app.tar.gz.sig" "$archive.sig"
	url="https://github.com/WesternFriend/friendly-ledger/releases/download/$tag/$(basename "$archive")"
	VERSION="$version" NOTES="$notes" SIG="$archive.sig" URL="$url" mise exec -- node -e '
		const fs = require("fs");
		const e = process.env;
		console.log(JSON.stringify({
			version: e.VERSION,
			notes: fs.readFileSync(e.NOTES, "utf8").trim(),
			pub_date: new Date().toISOString(),
			platforms: { "darwin-aarch64": { signature: fs.readFileSync(e.SIG, "utf8").trim(), url: e.URL } }
		}, null, 2));
	' >"$out/latest.json"
	assets+=("$archive" "$archive.sig" "$out/latest.json")
else
	say "No update files: bundle.createUpdaterArtifacts is off, so installed copies will not see this release."
fi
say "Every check passed. The .dmg is in $out. SHA-256:"
cat "$dmg.sha256"

prerelease=""
[[ "$version" == *-* ]] && prerelease="--prerelease"
if [[ -n "$new_tag" ]]; then
	printf '\nTag %s as %s, push the tag, and upload to a DRAFT release on GitHub? [y/N] ' "${commit:0:7}" "$tag"
else
	printf '\nUpload to a DRAFT release for %s on GitHub? [y/N] ' "$tag"
fi
read -r answer
[[ "$answer" == "y" ]] || fail "not uploaded. Nothing was changed on GitHub."
if [[ -n "$new_tag" ]]; then
	say "Tagging ${commit:0:7} as $tag and pushing the tag"
	git -C "$repo" tag -a "$tag" "$commit" -m "Friendly Ledger $tag"
	if ! git -C "$repo" push --quiet origin "refs/tags/$tag"; then
		git -C "$repo" tag -d "$tag" >/dev/null
		fail "could not push the tag $tag. Nothing was uploaded, and the tag was removed from this Mac."
	fi
fi
# shellcheck disable=SC2086 # Empty when not a pre-release.
mise exec -- gh release create "$tag" --repo WesternFriend/friendly-ledger --draft $prerelease \
	--verify-tag --title "Friendly Ledger $tag" --notes-file "$notes" \
	"${assets[@]}"
say "Uploaded as a draft. Check it and publish it on GitHub (docs/release.md)."
