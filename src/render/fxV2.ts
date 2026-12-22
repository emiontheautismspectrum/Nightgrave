/**
 * FX_V2: effects and atmosphere of the 0.11.0 look (render-only, docs/ASSETS_SPEC.md "Effects v2"). DARK: while the
 * constant is false a production run creates none of the new objects and draws exactly the old look
 * (tests/fx_v2.test.ts, tests-e2e/fx_compare.cjs), and the whole layer is dead code in the bundle. The cut-over is this
 * one line. The dev preview turns it on with `?fx=2` (src/web/devPreview.ts).
 */
export const FX_V2: boolean = false;
