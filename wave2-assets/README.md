# Wave 2 assets from the PC (2026-12-20)

Saved from the local machine so another session can continue. Nothing here is wired into the build.

## reports/

From the wave 2 build workflow run `wf_e859b13f-8e3` (2026-12-18), taken from its journal.

- `wave2-last-reports.json`: the latest build or fix report per package (W2-1 to W2-6, plus W1-X carried over from wave 1). Each report has `done`, `files`, `summary`, `checks`, `exportsForOthers`, `changeRequests`, `notDone` and `openIssues`. Same format as wave 1's `.dev/wave1-last-reports.json`.
- `wave2-all-reports.json`: every build, review and fix result of that run, in order.

## demo-clips/

These are the source clips the demo catalogue uses (`apps/backend/src/cli/content/demo.js` with `--clips C:/project/vyora-lab/episodes/rang-pepel --clips C:/project/vyora-lab/outputs/recipe`). The clips were picked again here with the rules of `DemoCatalogBuilder.findClips`: vertical MP4s of at least 1.5 s, no `still_move*` files, and duplicates removed by sha256, in sorted order. There are 174 eligible clips. The catalogue cycles through the first 59 of them, for 3 titles: 12x3 + 5x3 + 1x8 slots. The paths below `demo-clips/` repeat the paths under `C:/project/vyora-lab/`. To use them, run `demo.js` with `--clips <checkout>/wave2-assets/demo-clips/episodes/rang-pepel --clips <checkout>/wave2-assets/demo-clips/outputs/recipe`. The cinematic kit, `C:/project/vyora-lab/kit-cinematic`, is not included.

Total: 59 files, 349.4 MB.

| Original path | MB |
|---|---|
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_mockA_k2_w1/c2_mockA_k2_w1.mp4` | 5.9 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_mockA_k2_w2/c2_mockA_k2_w2.mp4` | 5.6 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_mockL_k1_w1/c2_mockL_k1_w1.mp4` | 4.8 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_mockL_k1_w2/c2_mockL_k1_w2.mp4` | 4.5 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_s01a_k2_w1/c2_s01a_k2_w1.mp4` | 6.3 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_s09a_k1_w1/c2_s09a_k1_w1.mp4` | 7.5 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_s09a_k2_w1/c2_s09a_k2_w1.mp4` | 8.6 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_s09c_k1_w1/c2_s09c_k1_w1.mp4` | 5.7 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_s09c_k2_w1/c2_s09c_k2_w1.mp4` | 6.6 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_s09c_k2_w2/c2_s09c_k2_w2.mp4` | 6.4 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_s10c_k1_w1/c2_s10c_k1_w1.mp4` | 5.7 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/c2_s10c_k1_w2/c2_s10c_k1_w2.mp4` | 6.6 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s01a_k2_w1/s01a_k2_w1.mp4` | 5.9 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s01a_k2_w2/s01a_k2_w2.mp4` | 5.3 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s01a_k2_w3/s01a_k2_w3.mp4` | 5.5 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s01b_k4_w1/s01b_k4_w1.mp4` | 5.3 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s01b_k4_w2/s01b_k4_w2.mp4` | 5.2 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s02a_k3_w1/s02a_k3_w1.mp4` | 5.8 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s02a_k5_w1/s02a_k5_w1.mp4` | 6.1 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s02b_k3_w1/s02b_k3_w1.mp4` | 6.5 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s02b_k3_w2/s02b_k3_w2.mp4` | 6.5 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s02b_k3_w3/s02b_k3_w3.mp4` | 5.9 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s03a_k4_w2/s03a_k4_w2.mp4` | 4.7 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s03b_k4_w1/s03b_k4_w1.mp4` | 5.2 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s04a_k4_w1/s04a_k4_w1.mp4` | 6.5 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s04a_k4_w2/s04a_k4_w2.mp4` | 5.8 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s04b_k3_w1/s04b_k3_w1.mp4` | 5.4 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s05a_k4_w1/s05a_k4_w1.mp4` | 5.0 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s05b_k1_w1/s05b_k1_w1.mp4` | 5.6 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s06a_k2_w1/s06a_k2_w1.mp4` | 5.3 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s06b_k5_w1/s06b_k5_w1.mp4` | 5.4 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s07a_k5_w1/s07a_k5_w1.mp4` | 5.5 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s07a_k5_w2/s07a_k5_w2.mp4` | 6.0 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s07b_k4_w1/s07b_k4_w1.mp4` | 5.1 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s07b_k4_w2/s07b_k4_w2.mp4` | 4.9 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s08a_k4_w1/s08a_k4_w1.mp4` | 5.7 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s08b_k1_w1/s08b_k1_w1.mp4` | 5.5 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s09a_k1_w1/s09a_k1_w1.mp4` | 6.6 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s09a_k1_w2/s09a_k1_w2.mp4` | 6.0 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s09b_kC_w1/s09b_kC_w1.mp4` | 9.8 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s09b_kC_w2/s09b_kC_w2.mp4` | 7.6 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s09b_kT2V_w1/s09b_kT2V_w1.mp4` | 4.9 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s09c_k1_w1/s09c_k1_w1.mp4` | 5.9 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s09c_k2_w1/s09c_k2_w1.mp4` | 7.8 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s10a_k2_w1/s10a_k2_w1.mp4` | 6.4 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s10a_k2_w2/s10a_k2_w2.mp4` | 5.9 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s10a_k5_w1/s10a_k5_w1.mp4` | 7.0 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s10a_k6_w1/s10a_k6_w1.mp4` | 6.5 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s10a_k6_w2/s10a_k6_w2.mp4` | 6.3 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s10b_k1_w1/s10b_k1_w1.mp4` | 3.8 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s10b_k5_w1/s10b_k5_w1.mp4` | 4.5 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s10b_k7_w1/s10b_k7_w1.mp4` | 4.3 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s10b_k9_w1/s10b_k9_w1.mp4` | 4.3 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s10c_k4_w1/s10c_k4_w1.mp4` | 8.6 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s10c_k4_w3/s10c_k4_w3.mp4` | 5.9 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s11a_k3_w1/s11a_k3_w1.mp4` | 5.1 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s11b_k1_w1/s11b_k1_w1.mp4` | 7.1 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s11b_k1_w2/s11b_k1_w2.mp4` | 5.6 |
| `C:/project/vyora-lab/episodes/rang-pepel/e01/clips/s11b_k1_w3/s11b_k1_w3.mp4` | 5.6 |
