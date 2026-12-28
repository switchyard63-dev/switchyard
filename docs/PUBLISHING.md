# Publishing to the JetBrains Marketplace

Secrets (signing key, upload token) never go in the repo. If the C: drive is short of space, set `$env:GRADLE_USER_HOME = "D:\gradle-home"` first (Gradle's cache and the downloaded IDEs are large). They are read from environment variables.

## One time

1. Create a vendor profile at https://plugins.jetbrains.com (Individual is fine).
2. Create a permanent upload token on your profile page (Hub permanent token).
3. Generate a signing key and certificate (Git for Windows ships `openssl` in `C:\Program Files\Git\usr\bin`), in a folder OUTSIDE the project:

```
openssl genpkey -aes-256-cbc -algorithm RSA -out private_encrypted.pem -pkeyopt rsa_keygen_bits:4096
openssl rsa -in private_encrypted.pem -out private.pem
openssl req -key private.pem -new -x509 -days 365 -out chain.crt
```

Keep these files safe and never commit them. Sign with the unprotected `private.pem`: the signing tool cannot open the password-protected key that OpenSSL 3 writes (it fails with "Cannot find any provider supporting AES/CBC/PKCS7Padding"). `private.pem` has no password, so guard it like one.

## Before every release: secret and personal-data scan

```
winget install gitleaks          # or: scoop install gitleaks
gitleaks detect --source . --log-opts="--all" -v     # whole git history
gitleaks detect --source . --no-git -v                # working folder
```

First run the built-in scan from the project folder (needs only Node): `node scripts/secret-scan.mjs yourname`. It checks keys, tokens, passwords, key files, emails and local paths, and exits 1 on any finding.

Also search for your own name and paths: `git grep -niE "yourname|C:\\Users"` and `git log --all -p | Select-String -Pattern "yourname"`. Nothing should appear. If the history does, publish from a fresh history (`git checkout --orphan release`, commit, push that as `main`).

## Every release

PowerShell, from the project folder:

```
$env:CERTIFICATE_CHAIN    = Get-Content C:\keys\chain.crt -Raw
$env:PRIVATE_KEY          = Get-Content C:\keys\private.pem -Raw
$env:PUBLISH_TOKEN        = "your upload token"

.\gradlew selfTest verifyPlugin buildPlugin signPlugin
```

The signed zip is in `build\distributions` (`*-signed.zip`). Install it from disk in a clean WebStorm and try a real task first.

**First release:** upload the signed zip by hand at https://plugins.jetbrains.com/plugin/add (fill in name, description, licence, category, repository URL, screenshots), then wait for JetBrains review.
**Later releases:** bump `version` in `gradle.properties`, give the UI the same one (in `ui/`: `npm version 1.2.3 --no-git-tag-version`; CI checks that they match), update `changeNotes` in `build.gradle.kts`, then `.\gradlew publishPlugin`.

## Before the first upload

- Employment contract: confirm you may publish this, and put the correct owner in `LICENSE`.
- Search the Marketplace for the name "Switchyard".
- Vendor name on your Marketplace profile (this is public).
- Screenshots (at least 2, 1280x800 or similar) and the repository URL. Regenerate them with `cd ui && npm run build:mock && npm run screenshots`; they are written to `marketplace/screenshots/`.
