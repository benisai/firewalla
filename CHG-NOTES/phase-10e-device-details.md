# Phase 10E — Device detail pages

- Linked device names to responsive, bookmarkable Openwalla pages. Returning to Devices preserves the list filters and page.
- Reused Firewalla preferred names, local fingerprint evidence, group membership, policy actions and FireRouter interface UUIDs. Shared controls retain their existing confirmations.
- Added per-MAC summaries and links to Traffic History, Application Usage and the Security Timeline using the existing authenticated local APIs. No Encipher, cloud service, new packages or policy migrations.
- Included the pages in interactive setup and added `--device-details` to the report upgrade path. Phase 10A and later restart only FireApi and require a fresh sign-in.
- Browser coverage includes literal rendering of device names, scoped report navigation, missing devices, internet blocking and returning to a filtered list. [Ubuntu verification](../standalone/README.md#project-checklist-through-phase-10f) remains pending.
