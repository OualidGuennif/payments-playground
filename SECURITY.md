# Security Policy

## Supply Chain Security & 14-Day Quarantine Policy

To defend against cascading supply-chain compromises across PyPI, npm, Docker Hub, and GitHub Actions:

1. **Mandatory 14-Day Quarantine (Cooldown)**:
   - Every new dependency version, container image digest, or GitHub Action update must age at least **14 days** after publication before adoption.
   - Enforced automatically via `.github/renovate.json` (`minimumReleaseAge: "14 days"`, `internalChecksFilter: "strict"`).
2. **Strict Pinning & Frozen Lockfiles**:
   - CI and container builds must use frozen lockfiles (`--frozen-lockfile`, `--frozen`, `npm ci --ignore-scripts`, or `pip install --require-hashes`) and immutable digests (40-char commit SHAs for GitHub Actions, `@sha256:` digests for Docker base images).
   - Never run floating `pip install <pkg>` or `npm install <pkg>` in CI or Dockerfiles.
3. **Adding or Updating a Dependency**:
   - Prefer Renovate PRs after the 14-day window.
   - For manual additions, verify package age (≥ 14 days), update the lockfile with hashes, and confirm CI passes before merge.
4. **Critical CVE Fast-Lane Exception**:
   - The 14-day quarantine may be bypassed **only** for a verified critical security vulnerability (CVE / GHSA / CISA KEV matching our SBOM).
   - Document the exact CVE/GHSA ID in the PR description, apply a targeted version pin (or Renovate `cve-fast-lane` PR), and require explicit owner approval before merge.
