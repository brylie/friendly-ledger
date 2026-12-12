# Release checklists

## Who does what

- The developer holds the Apple Developer ID, and signs and notarizes each release. The certificate is from the developer's personal Apple Developer account (D57). For now the developer builds, signs and notarizes on their own Mac (D60). The release workflow on GitHub does it after the developer approves the run (D58), once GitHub's macOS runners are reliable again.

## Before first install

Do all of these before the editor installs the app for the first time.

- [x] Backup before migration: the app copies the database file before it applies migrations (`SPEC.md` section 9, decisions D10 and D64). Done 11 December 2026 (#17): the copies go to `backups/` next to the database.
- [x] Move the repository to the Western Friend GitHub organization (done 9 December 2026). Update `repository` in `src-tauri/Cargo.toml` (done) and the updater URL (done 12 December 2026, D77).
- [x] Decide which Macs to build for: Apple silicon only, macOS 27 or later (D59). The editor's Mac runs macOS 27.0.1.
- [x] Sign with the Apple Developer ID and notarize. Done 12 December 2026: `v0.2.0` is signed and notarized.
- [x] Tag the release as `v` and a semantic version, such as `v1.0.0`, matching `version` in `tauri.conf.json`. From this tag on, migrations are frozen (decisions D19 and D56). Done 12 December 2026: `v0.1.0`. Test builds use a pre-release tag, such as `v0.1.0-rc.1`, which does not freeze them. A database made by a test build before the freeze is set aside by the app when it starts (D82). Tags never use build metadata (`+build.1`).
- [x] Confirm the open questions in `SPEC.md` section 11 that change stored data: the PayPal Description values, the fee account, and the check date rule. Decided 12 December 2026 by the maintainer: `v0.1.0` freezes migrations with questions 4, 12 and 13 still open. An answer that changes stored data becomes a new migration.

## Making a release

For now, the developer builds, signs and notarizes each release on their own Mac with `scripts/release-local.sh` (D60), because GitHub's macOS runners were unreliable. The release workflow (`.github/workflows/release.yml`) does the same on GitHub, but runs only when started by hand. The one-time setup of the certificate, the secrets and the `release` environment is in issue #2.

1. [ ] Pick the version: `v` and a semantic version, such as `v1.0.0` (D56). For a test build, add a pre-release part, such as `v0.1.0-rc.1`. A test build does not freeze migrations.
2. [ ] Set the same version, without the `v`, in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json`, with their lock files. Merge that change into `main`. The workflow stops if the tag, `tauri.conf.json` and `Cargo.toml` disagree. An agent can do steps 1 and 2 with the `release-prep` skill, which opens the pull request.
3. [ ] Write the release notes in a file outside the repository, such as `notes.md`, in plain language. The editor sees them in the update message in the app (D77), so write what changed for her, not for a developer. The app shows them as plain text, so use no Markdown formatting: no `**` and no `#`. A heading is a line of its own, such as "New:", and each item is a line that starts with "- ". Do not indent items under other items. This reads the same in the app and on GitHub. The script puts the same text in the GitHub release and in `latest.json`, and `latest.json` does not change after the upload. To change the notes, delete the draft and run the script again.
4. [ ] Build, sign and notarize on your Mac (see "Building on the developer's Mac" below):
   ```bash
   scripts/release-local.sh v1.0.0 notes.md
   ```
   The script makes the tag itself: do not tag by hand. It builds the latest commit of `main` and names it at the start. Only after every check passes, including those in "Checking a build", does it ask. On "y" it tags that commit, pushes the tag and uploads to a draft release: the `.dmg` and its checksum, and, once `bundle.createUpdaterArtifacts` is on, the `.app.tar.gz`, its `.sig` file and `latest.json`.
5. [ ] Open the draft release on GitHub. Download the `.dmg` and open it on a Mac. No security warning should appear. Check that the release has `latest.json`, the `.app.tar.gz` and its `.sig` file. Without `latest.json` no installed copy finds the update.
6. [ ] Publish the release. A test build is published as a pre-release.

### Building on the developer's Mac

One-time setup:

- The Developer ID Application certificate and its private key are in your login keychain.
- For updates (D77), the update key file is on your Mac, such as `~/.tauri/friendly-ledger.key`, and its password is in your password manager. The script asks for the password when it starts and checks it before the long build; paste it from the password manager. Never write the password into `release.env` or the repository.
- A folder next to the repository, `../friendly-ledger-certs` (or set `FRIENDLY_LEDGER_CERTS`), holds the notarization key `AuthKey_<KEY ID>.p8` and a file `release.env` with three lines:
  ```bash
  APPLE_SIGNING_IDENTITY=<SHA-1 hash of the certificate>
  APPLE_API_ISSUER=<Issuer ID from App Store Connect>
  TAURI_SIGNING_PRIVATE_KEY=<absolute path of the update key, such as /Users/you/.tauri/friendly-ledger.key>
  ```
  Use the hash, not the name: two certificates can share a name. `security find-identity -v -p codesigning` lists the hashes. Keep the folder readable only by you (`chmod 700`, and `chmod 600` for the files). Never put it in the repository.

The script builds in a clean worktree with its own build folder, so nothing in your working copy changes. A clean build takes a while, and Apple's notarization can add several minutes. The `.dmg` is kept in `release-out/`, which git ignores.

If the tag is on GitHub already, because an earlier run pushed it and then stopped, the script builds that tag again, as long as it is on a commit in `main`. A tag on your Mac that is not on GitHub stops the script: delete it with `git tag -d v1.0.0` and run the script again.

A local build has no build provenance from GitHub, so the release carries the `.dmg`'s SHA-256 checksum instead.

### Checking a build

The script runs these checks itself. To check a downloaded `.dmg` by hand, open it, then run these with the app in the mounted disk image:

```bash
codesign --verify --deep --strict --verbose=2 "/Volumes/Friendly Ledger/Friendly Ledger.app"
```

```bash
spctl --assess --type execute --verbose "/Volumes/Friendly Ledger/Friendly Ledger.app"
```

```bash
lipo -archs "/Volumes/Friendly Ledger/Friendly Ledger.app/Contents/MacOS/friendly-ledger"
```

Expected: "valid on disk", "source=Notarized Developer ID", and "arm64". Then open the app with a double-click. No security warning should appear.
