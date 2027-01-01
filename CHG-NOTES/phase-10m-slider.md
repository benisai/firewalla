# Phase 10M — Interface size slider

Settings → System → Interface size now previews 85–115% in one percentage
point steps. Compact defaults to 95%. Normal stays at 100%. To restore the
previous Compact size, select 85%.

Existing Compact and Normal preferences map to the revised presets.
Custom sizes use the same browser storage key. If storage is unavailable,
the choice lasts until reload. Small phone screens give longer navigation
labels additional space.

Fresh installs include the slider. Run the new installer with `--dashboard`
to upgrade. It checks for the slider and verifies the served stylesheet.

Chrome checks cover preset selection, keyboard adjustments, saved custom
sizes and the Devices layout. Settings and Devices were previewed at
320px, 390px and 1366px. Live router verification remains open.
