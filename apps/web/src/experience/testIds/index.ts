// experience/testIds/ — central registry of data-testid values used by the
// end-to-end testing agent (qabot) to locate and interact with UI elements
// during automated tests. UI without testids cannot be automatically verified.
//
// Structure: each feature lives in its own file (auth.ts, ...) and
// is re-exported from here, so consumers can do a single import like
// `import { LOGIN } from '@/experience/testIds'` (or relative).
//
// Adding a new feature:
//   1. Create experience/testIds/<feature>.ts
//   2. Export named objects (e.g. `export const PROFILE = { ... }`)
//   3. Re-export here: `export * from './<feature>';`
//
// Note: the reference `home.js` only contained `home-emergent-link`, a
// third-party (emergent.sh) link. It is intentionally not ported.

export * from "./auth";
