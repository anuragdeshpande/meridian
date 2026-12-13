# Repositories & Upstream Sync

This repository is a fork of the upstream Asyar project.

## Remotes

| Remote     | URL                                               | Purpose                                                |
| ---------- | ------------------------------------------------- | ------------------------------------------------------ |
| `origin`   | `https://github.com/anuragdeshpande/meridian.git` | Current fork repository (fetch & push)                 |
| `upstream` | `https://github.com/anuragdeshpande/meridian.git` | Upstream Asyar repository (`anuragdeshpande/meridian`) |

## Configuring `upstream` Locally

If `upstream` is not yet configured in your local clone:

```bash
git remote add upstream https://github.com/anuragdeshpande/meridian.git
git remote -v
```

## Pulling Updates from Upstream `main`

To fetch and integrate new commits from `upstream/main`:

```bash
git fetch upstream
git checkout main
git merge upstream/main
```

Alternatively, if you prefer a linear history on a feature branch:

```bash
git fetch upstream
git rebase upstream/main
```

After syncing `main`, push the updated branch to `origin`:

```bash
git push origin main
```

## App Updates & Release Pipeline (`origin`)

- **Update Endpoint**: Asyar checks `anuragdeshpande/meridian` GitHub Releases (`stable` → `/releases/latest/download/latest.json`, `beta` → newest non-draft release `latest.json` via GitHub API), signed by the fork's Tauri updater keypair (`~/.tauri/asyar-updater.key` / `TAURI_SIGNING_PRIVATE_KEY` repository secret).
- **CI Releases (`.github/workflows/release-launcher.yml`)**: Pushing a `v*` tag builds macOS (`arm64`, `x64`), Windows (`x64`, `arm64`), and Linux (`amd64`, `arm64`) packages, generates `latest.json`, and creates the GitHub Release. macOS artifacts build unsigned/ad-hoc cleanly when Apple certificate secrets are absent, and sign/notarize automatically if `APPLE_CERTIFICATE` / `APPLE_SIGNING_IDENTITY` are set.
- **Local Signed/Unsigned macOS Packaging**:
  ```bash
  node scripts/package-local-release.mjs            # sign with local Apple Development cert + updater key
  node scripts/package-local-release.mjs --unsigned # ad-hoc unsigned + updater key
  node scripts/package-local-release.mjs --publish  # build + create GitHub Release via gh CLI
  ```
