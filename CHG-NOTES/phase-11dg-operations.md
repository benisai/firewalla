# Phase 11D–11G — Recovery, operator guide and release preparation

- **11D** added `--recovery-check FILE` to compare portable settings with the target router, including FireRouter role mapping and DNS prerequisites. New encrypted backups and pre-restore recovery copies are read back before success. The restore still requires explicit confirmation.
- **11E** added [operator instructions](../standalone/OPERATIONS.md), offline Openwalla maintenance panels and `--operations` for dashboard upgrades.
- **11F** added a read-only `--upstream-review` command and a documented process for separate Firewalla and FireRouter changes. No upstream merge occurred.
- **11G** added the local `--release-check` command. It verifies a clean candidate against selected packaged sources and runs existing hardware, dashboard and installed audit checks. It cannot publish a release.
- A short development-host run completed 2,067 HTTP requests over three minutes using 512 simulated clients. The 95th percentile for three sequential report requests was 14.3 ms. This does not qualify an Ubuntu router for extended operation.
- The [release checklist](../standalone/README.md#phase-11-release-checklist) keeps hardware, continuous operation, deployment, recovery and release sign-off pending.
