# Tech Stack — GradeLink

## Core Stack

| Layer | Choice | Version (verified) | Why |
|---|---|---|---|
| Language | TypeScript (strict), Node.js LTS | TypeScript 6.0.3 (exact pin; highest 6.0.x on the registry, checked 2026-11-03); @types/node 26.6.6 (exact pin; highest 26.x published); Node.js 26.13.0 LTS (pin 26.x in CI and in `engines` / `.nvmrc`) | One language across API, client, and shared schemas for a solo builder. TypeScript 6 rather than the latest 7.0.2 because Drizzle and Better Auth compatibility under 7 is unconfirmed and nothing needs 7. |
| API framework | Express | Express 5.3.0, @types/express 5.0.6 | Small, well-known REST layer. Grading and answer keys stay server-side in `apps/api`. |
| Client framework | React + Vite SPA, React Router (library/data router mode) | React 19.3.1, @types/react 19.3.0, @types/react-dom 19.3.0, Vite 8.3.5, @vitejs/plugin-react 6.2.1, React Router 8.5.1 | No SSR need. A static SPA works on phones and is served by Express, so there is one deployable. |
| Database | PostgreSQL with Drizzle ORM | PostgreSQL: managed host's current major (not confirmed); Drizzle ORM 0.45.4, drizzle-kit 0.31.11, pg 8.23.1 | Connected data (questions reused across tests, tags) and analytics aggregates are core features. Typed SQL through Drizzle. |
| Teacher auth | Better Auth, email and password, teachers only | Better Auth 1.7.15 | Avoids owning security-sensitive session code. Students have no accounts. |
| Validation / shared types | Zod | Zod 4.6.7 | One schema source shared by API and client, with separate student-facing and teacher-facing schemas. |
| Hosting / Infra | Railway Hobby with Railway Postgres in the same project | $5/month, includes $5 of usage | One vendor for app and database. Express serves the built client and the API under `/api`. |

### Architecture notes tied to the stack

- **Sessions:** same origin, Better Auth HttpOnly / Secure / SameSite=Lax cookie, no CORS. In dev, Vite `server.proxy` forwards `/api` to Express.
- **Auth mounting:** mount `toNodeHandler(auth)` at `/api/auth/*splat` before `express.json()`. Proven in TASK-003.
- **Repo shape:** single repo, small npm workspace with no Turborepo or Nx:
  - `apps/api`: Express, Drizzle, Better Auth, grading
  - `apps/web`: Vite, React, React Router
  - `packages/shared`: Zod schemas and types, with separate student-facing and teacher-facing schemas
- **Answer-key protection:** grading lives only in `apps/api`. Student routes use explicit response DTOs that return question text and options only. A Vitest test fails on any student payload field that is not allow-listed. Share tokens are random, 128 bits or more.

### Alternative(s) considered

- **Hosting:**
  - Render plus Neon lost: two vendors, Render's free tier sleeps after 15 minutes, and its free Postgres expires after 30 days.
  - Cloudflare for the SPA lost: it splits origins, and Express is a poor fit on Workers.
  - Fly.io and a VPS were not evaluated.
- **Deployment shape:** client on a CDN with the API on a separate origin lost: CORS with credentials and two deploy targets.
- **Repo shape:**
  - Single package with `client/` and `server/` is simpler but blurs the boundary. It is a credible fallback.
  - Two repos lost: versioning overhead and type drift.
- **Type sharing:** tRPC or an OpenAPI-generated client lost: an extra layer on top of REST for a solo project.
- **Client framework:** Next.js, Remix, or React Router framework mode lost: no SSR need, and they add a second server runtime. The first proposal was a single Next.js app on Vercel with Neon, which the user rejected in favor of Express plus a separate React client.
- **Routing:** TanStack Router has stronger typing, but React Router has the longer track record.
- **API framework:** Express 4 lost: old major, no benefit.
- **Auth:** Passport or hand-rolled sessions lost: more security-sensitive code to own.
- **Database:** MongoDB was considered and not chosen. SQLite/Turso lost because Postgres is better for analytics and concurrent submissions.
- **Backend-as-a-service:** Firebase or Supabase lost: answer-key security rules are easy to get wrong.
- **Other frameworks:** SvelteKit lost: smaller ecosystem.

## Nice-to-haves

| Category | Choice | Why |
|---|---|---|
| UI / CSS library | Tailwind CSS 4.3.3, @tailwindcss/vite 4.3.3, shadcn/ui (CLI 4.23.0, Radix base, `nova` preset) with radix-ui 1.8.1, class-variance-authority 0.7.1, cn 0.5.2, lucide-react 1.77.0, tw-animate-css 1.4.0 | Fast, mobile-friendly UI without hand-rolling components. Proven in TASK-004. |
| Charts | Recharts 3.11.0 (proven in a scratch project in TASK-004; not installed in the repo) | Class-score and per-question analytics charts. |
| Testing library | Vitest 5.0.5; Playwright 1.64.1; web component tests: @testing-library/react 16.3.3, @testing-library/dom 10.4.2, @testing-library/user-event 14.6.13, jsdom 31.0.1 (TASK-010) | Vitest for unit and API tests, including the answer-key allow-list test, and for web component tests under jsdom. Playwright for the teacher-creates, student-submits flow on a mobile viewport. |
| Linter / formatter | Biome 2.6.4 | One fast tool for lint and format. |
| Dev runner | tsx 4.23.15 | Runs the TypeScript API in development without a build step. |
| API hardening | express-rate-limit 8.7.3, helmet 8.3.0 (exact pins in `apps/api`; proven on Express 5.3.0 in TASK-005) | Rate limits and security headers for the public, unauthenticated routes. Accepted by the user during second-wave review. |
| CI provider | GitHub Actions | Typecheck, Biome, Vitest, build, then Playwright against a Postgres service container. |

## Notes

- **Verification:** versions listed above were confirmed by the advisor during the Propose phase, except where marked as unconfirmed. This Record phase did not re-check them.
- **Not confirmed (prove in early setup tasks):**
  - express-rate-limit and helmet compatibility with Express 5: proven, TASK-005 (below).
  - Recharts compatibility with React 19.3: proven, TASK-004 (below).
  - shadcn/ui setup with Tailwind 4.3 and React 19.3: proven, TASK-004 (below).
  - React Router 8 API in SPA mode: proven, TASK-004 (below).
- **Proven in TASK-001 (2026-11-03, Node 26.13.0, npm 11.20.0):**
  - Registry recheck: every pinned version in this file exists. All are the latest except Tailwind and @tailwindcss/vite (4.3.4 is out) and Vitest (5.1.0 is out). The pins stay; TypeScript's latest is 7.0.2, kept at 6.0.3 as decided above.
  - `@types/node` has no 26.13.x release, so it pins the highest 26.x, 26.6.6. `npm ls` shows one version of it and of TypeScript.
  - `npm run typecheck`, `npm run lint` (`biome check`), and `npm run build` exit 0. `npm test` runs one real Vitest test against Express 5 and passes.
  - `tsx apps/api/src/index.ts` starts Express 5, and `GET /api/hello` returns 200.
  - `npm ci` succeeds after clearing `node_modules`, leaves `package-lock.json` unchanged, and all the checks above pass on that install.
  - `apps/web` needs @types/react and @types/react-dom to typecheck, so they are added as exact pins (not in the original stack list).
  - TypeScript 6 includes no global types by default, so `apps/api` sets `types: ["node"]` and `apps/web` sets `types: ["vite/client"]`.
- **Proven in TASK-002 (2026-11-03, local PostgreSQL 18.4):**
  - Peers: `drizzle-orm@0.45.4` lists `pg >=8` and `@types/pg *`, among optional drivers; `drizzle-kit@0.31.11` lists none; `pg@8.23.1` lists only the optional `pg-native`. `npm ls` shows none invalid. `@types/pg` 8.23.1 is added as an exact pin because the `pg` pool needs its types.
  - Migrations: `npm run db:generate -w @gradelink/api` wrote the SQL, `npm run db:migrate -w @gradelink/api` applied it, and a second run changed nothing. `0000` creates a throwaway `stack_proof` table and `0001` drops it, so the first real schema starts empty. *Superseded by the TASK-007 squash below.*
  - A parameterized query through Drizzle succeeds (`apps/api/test/db.test.ts`). The pool `max` is 5, provisional until TASK-039 checks Railway's connection limit.
- **Proven in TASK-003 (2026-11-03, Better Auth 1.7.15):**
  - Every option `SECURITY.md` names exists and works; `apps/api/test/auth.test.ts` covers them against a real server and database.
  - `toNodeHandler` and `fromNodeHeaders` come from `better-auth/node`, and the Drizzle adapter from `better-auth/adapters/drizzle`.
  - The `@better-auth/cli` tool isn't needed. `db/schema.ts` matches what `getAuthTables` reports, and `drizzle-kit` generates the migration.
  - Better Auth's `user` table requires `name`, so sign-up must send one.
  - Under `NODE_ENV=test`, Better Auth turns its origin check off by default, so `auth.ts` sets `disableOriginCheck: false`.
  - Better Auth trusts `x-forwarded-for` only when it holds one address, unless `advanced.ipAddress.trustedProxies` is set. Otherwise all clients share one rate-limit bucket.
  - Tests run against the database in `DATABASE_URL`, so CI runs `db:migrate` first. They use fabricated `@auth-test.gradelink.example` accounts and delete them afterward.
- **Proven in TASK-004 (2026-11-21, Node 26.13.0):**
  - **React Router 8.5.1, library/data mode:** `createBrowserRouter` comes from `react-router` and the DOM `RouterProvider` from `react-router/dom` (the root export has one too). Route objects take `Component`, `loader`, `action`, `HydrateFallback` and `ErrorBoundary`; `useLoaderData<typeof loader>()` and `useActionData<typeof action>()` infer their types with no generated types. Peers: `react`/`react-dom` `>=19.2.7`. With a `HydrateFallback` on the loader route, the browser console shows no warnings. A `path: "*"` route renders a page for unknown client paths.
  - **Tailwind 4.3:** `@tailwindcss/vite`, `@import "tailwindcss"` and an `@theme inline` block mapping the DESIGN.md palette (as shadcn CSS variables on `:root`) is enough. No `tailwind.config.js` or PostCSS config. The built CSS holds `--primary:#4f46e5`, and the page renders it as `rgb(79, 70, 229)`.
  - **shadcn/ui:** `npx shadcn@4.23.0 init --base radix --preset nova --no-monorepo --no-rtl` works non-interactively in `apps/web`, and it accepts the `@/*` alias from tsconfig `paths` with no `baseUrl`. `add button dialog sheet` generated the components. Version 4.23.0 differs from older guides: components import `cn` from the `cn` package (shadcn's compiled replacement for clsx + tailwind-merge, no dependencies or install scripts) and `@import "shadcn/tailwind.css"` supplies the `data-open`/`data-closed` variants, so `shadcn` stays as a devDependency. The `nova` preset added the Geist web font; it was removed for the DESIGN.md system font stack. The CLI wrote caret ranges; they were pinned exactly. Biome formats the generated files (its CSS parser needs `tailwindDirectives: true`). Peers: `radix-ui` and `lucide-react` accept React 19.
  - **Browser checks** (Edge via Playwright's `msedge` channel, 360 px viewport), against `npm run dev:web` + `dev:api`, and again against the built SPA served by the built API: the loader reaches `/api/auth/get-session` through `lib/api.ts`; the action validates and saves; Dialog and Sheet open with focus inside, close with Escape, and Dialog restores focus; an unknown client path renders "Page not found"; no horizontal scroll; no console errors or warnings except the check's own deliberate `/api` 404.
  - **Vite proxy:** reads `PORT` from the root `.env` with `loadEnv` (fallback 3000, a BP-044 exception) and uses `strictPort` on 5173. A request through it reaches the API's JSON 404. Sign-in through the proxy (TASK-004 criterion 6) was **not** checked: no local Postgres was available on this machine. The Vitest case for the development origin is written but also needs the database.
  - **Express serving:** proven by `apps/api/test/app.test.ts` against a fixture build, and by hand against the real build (`/`, `/t/<token>`, HEAD, missing `/assets/*` → 404, unknown `/api/*` → JSON 404).
  - **Bundle:** the app shell is 685 kB minified (212 kB gzip), almost all react-dom, react-router and zod. Teacher routes and charts must be lazy-loaded (BP-024).
  - **Recharts 3.11.0** (registry latest; 3.10.1 was recorded earlier): installed with React 19.3.1, react-dom 19.3.1 and react-is 19.3.1 in a scratch Vite project outside the repo. `npm ls` shows one React, no invalid peers. A `BarChart` with three bars, axes, grid and `accessibilityLayer` rendered with no React warnings. Peers: `react`, `react-dom`, `react-is` `^16.8 || ... || ^19.0.0`. Its bundle with React was 627 kB, so it must be lazy-loaded (BP-024).
  - `npm audit` after these installs: 8 moderate, no high or critical. The 4 new ones come through `shadcn` → `ts-morph` → `minimatch` (dev CLI only); the 4 `drizzle-kit` ones are unchanged.
- **Proven in TASK-005 (2026-11-25, Node 26.13.0, Express 5.3.0):**
  - `npm install --save-exact helmet@8.3.0 express-rate-limit@8.7.3 -w @gradelink/api` succeeded. `npm ls` shows `express-rate-limit` deduped onto `express@5.3.0` and no invalid peers (express-rate-limit peers `express >= 4.11`; helmet has none). npm reported 4 moderate findings after the install and no high or critical ones. TASK-006 audits them in CI.
  - helmet: a real request through `createApp()` returns its headers on API responses, Better Auth responses and the SPA fallback (`apps/api/test/hardening.test.ts`). The CSP is listed in full (`useDefaults: false`), because helmet's default `style-src` includes `'unsafe-inline'` and `https:`.
  - express-rate-limit: `rateLimit` from the named export works as Express 5 middleware. Over-limit requests reach a custom `handler`, which returns the shared 429 body. The factory (`middleware/rate-limit.ts`) is unmounted until TASK-022.
  - `packages/shared` now uses explicit `.ts` relative imports, and `allowImportingTsExtensions` moved to `tsconfig.base.json`. The API build (`NodeNext`) needs the extensions, and Node 26 can load the package directly. Today the API imports only types from it, so the built `dist` doesn't load it at runtime.
- **Proven in TASK-006 (2026-11-25):**
  - Secret scanning runs the gitleaks CLI image `ghcr.io/gitleaks/gitleaks:v8.30.1`, pinned by digest in `secret-scan.yml`, not gitleaks-action. On push and pull_request events the action scans only that event's commits, and the task requires the full history on every run. The owner chose this on 2026-11-25. gitleaks-action needs no licence key for personal accounts, but it was checked and not used. Its v2 (Node 20) stopped working on 2026-09-16; its latest major is v3.
  - The scan takes `.gitleaks.toml` from the default branch (`git fetch` with no `--depth`, then `git show FETCH_HEAD:`), falling back to the default rules when `main` has none, and passes it with `--config`. Without that, a branch adding an allow-list entry for its own fabricated token passed (exit 0) in a scratch repo; with it, the same branch failed (exit 1) both with main's config and with the fallback (validation fix, 2026-11-25).
  - A `--depth=1` fetch made the full clone shallow, so gitleaks scanned 2 of 6 commits and missed a leak in old history (re-validation, 2026-11-25). The step now fetches with no depth limit and fails if `git rev-parse --is-shallow-repository` is not `false`. Run verbatim from the workflow against a scratch repo: the clone stayed full, all 5 commits were scanned and the old leak was found. On a shallow clone the guard failed the step.
  - Allow-list entries must leave `regexTarget` unset. In a local test, an anchored-value entry with `regexTarget = "match"` did not suppress a `generic-api-key` finding (exit 1), while the same entry with the default `secret` target did (exit 0). The `.gitleaks.toml` template follows this.
  - The image runs as root with `safe.directory=*`, so it reads the runner's checkout with no ownership errors. Locally, the full history (12 commits with content) found no leaks with the default rules. A fabricated `ghp_` token committed on a throwaway branch in a local scratch clone (not on GitHub) failed the scan (exit 1, 1 leak).
  - `npm audit --audit-level=high` runs in CI after `npm ci`. Locally today: 8 moderate, 0 high, 0 critical. These are GHSA-67mh-4wv8-2f99 (esbuild via `drizzle-kit`, 4 entries) and GHSA-g3hv-75wg-m249 (minimatch via `shadcn` → `ts-morph`, 4 entries), both dev-only.
  - Actions are pinned to major tags (`actions/checkout@v4`, `actions/setup-node@v4`). They are GitHub-maintained, and with no automated update tooling (RULES.md), SHA pins would go stale silently. The one third-party piece, the gitleaks image, is pinned by digest. Both workflows set `permissions: contents: read`.
  - `--passWithNoTests` was dropped from `apps/api`. `apps/web` and `packages/shared` have no `test` script, so the root `npm test --if-present` skips them and doesn't need the flag.
- **Proven in TASK-007 (2026-11-26, local `postgres:17`, Drizzle 0.45.4, drizzle-kit 0.31.11):**
  - **Migration squash:** the old `0000`/`0001` (`stack_proof` create and drop) and `0002` (auth) were deleted and regenerated as one baseline, `0000_useful_lester.sql` (Better Auth's tables only). This was allowed only because no shared or Railway database had applied them (owner confirmed 2026-11-25). The local database was reset (`DROP SCHEMA drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;`) and re-migrated. **Any other existing local database must be reset the same way** (or `docker compose down -v`), because its `drizzle.__drizzle_migrations` holds hashes for the deleted files.
  - `0001_glamorous_overlord.sql` adds the six app tables. Both migrations applied cleanly to a brand-new scratch database, and `db:generate` afterwards reported no schema changes.
  - `numeric(..., { mode: "number" })` reads `0.5` back as the number `0.5` (`apps/api/test/schema.test.ts`). `check()` from `drizzle-orm/pg-core` generates the CHECK inline in `CREATE TABLE`, with the values inlined through `sql.raw` from the shared enums.
  - Zod 4's `z.enum(...).options` is typed as a plain array, which Drizzle's `text(..., { enum })` rejects (it needs a non-empty tuple), so `type` and `status` use `.$type<QuestionType>()` / `.$type<TestStatus>()` instead.
  - Drizzle 0.45 wraps driver errors, so the Postgres error code (`23514`, `23505`) is on the error's `cause`.
- **Proven in TASK-010 part A (2026-11-26, React Router 8.5.1, Vitest 5.0.5):**
  - `npm install --save-exact -w @gradelink/web --save-dev` added `@testing-library/react@16.3.3`, `@testing-library/dom@10.4.2` (its required peer), `@testing-library/user-event@14.6.13` and `jsdom@31.0.1`, the registry latest on 2026-11-26. `npm audit` is unchanged: 8 moderate, no high or critical.
  - Web tests run with the hoisted Vitest (`node ../../node_modules/vitest/vitest.mjs run`, like `packages/shared`), configured in `vite.config.ts` under `test` with `environment: "jsdom"`. `src/test/setup.ts` calls Testing Library's `cleanup` (globals are off) and stubs `ResizeObserver`, `hasPointerCapture`, `releasePointerCapture` and `scrollIntoView`, which Radix menus and sheets call and jsdom lacks.
  - `vi.spyOn` on an ES module namespace doesn't replace a binding another module already imported, so router tests replace `@/lib/api` with `vi.mock(..., importOriginal)`.
  - React Router 8 deletes each `lazy` entry from the route object once it loads, so one route list can back only one router. `router.tsx` exports `createRoutes()`, and tests build a fresh list per router. Biome's `noComponentHookFactories` flags `Component: async () => ...` inside that factory, so the lazy loaders are module-level constants.
  - `npx shadcn@4.23.0 add dropdown-menu` works as in TASK-004.
  - **Bundle:** the entry chunk went from 717 kB minified (221 kB gzip) to 665 kB (206 kB gzip). The teacher shell (104 kB, mostly the Radix dropdown and sheet) and each screen are now their own lazy chunks. What's left in the entry is react-dom, react-router and zod. TASK-021 checks what the student route pulls in, and `zod/mini` is still the option for it.
- **Proven in TASK-010 part B (2026-11-26, Playwright 1.64.1, Better Auth 1.7.15):**
  - `npx shadcn@4.23.0 add input label` works. The generated Input is `h-8` and drops to 14 px text at `md`. It's edited to `h-11`, 16 px at every width, and the app's 2 px focus ring, as DESIGN.md requires.
  - `npx playwright install chromium` downloads the browser to the user's `ms-playwright` folder (nothing in the repo). `npm run e2e -w @gradelink/web` runs `apps/web/playwright.config.ts`: it builds everything, starts the built API on port 3100 with the root `.env` (variables set in the config win, since `--env-file` never overrides the environment), and runs a 360 x 740 mobile Chromium with one worker. It needs local Postgres. The API is preloaded with `e2e/support/stub-breach-check.mjs`, which answers the Have I Been Pwned range call locally so automated runs stay off the network. The real call was checked by hand.
  - `apps/web/e2e/tsconfig.json` typechecks the specs and the config. The web `typecheck` script runs it after the app's own check.
  - A layout box can come out as 43.99998 px for `h-11`, so the 44 px check compares whole pixels.
  - Zod 4 probes for `eval` with `new Function` when a schema is built. Under `script-src 'self'` that raises a CSP violation report even though Zod catches it, so `apps/web/src/zod-config.ts` sets `z.config({ jitless: true })` and is `main.tsx`'s first import.
  - Radix's scroll lock needs a nonce'd `<style>`. See SECURITY.md Input Validation for the per-response nonce.
  - **Bundle:** the entry chunk is 667 kB (206 kB gzip), about the same as after part A. The sign-in, create-account and shared form chunks are lazy (2-5 kB each).
- **Local Postgres:** `docker compose up -d` starts `postgres:17` from the root `compose.yaml`, the same major as CI, bound to `127.0.0.1:5432` with throwaway credentials and the `gradelink` database already created. Set `DATABASE_URL=postgres://gradelink:gradelink-local-throwaway@localhost:5432/gradelink` in `.env`, then run `npm run db:migrate -w @gradelink/api`. Data persists in the `postgres-data` volume; `docker compose down -v` wipes it. (TASK-002 originally used an installed Windows service, PostgreSQL 18.4; that machine setup is gone.) Railway's major version is unconfirmed.
- **pgAdmin (local only):** the same `compose.yaml` also starts `dpage/pgadmin4:9` at `http://localhost:5050` (loopback only, desktop mode, no pgAdmin login), with the local server preloaded from `docker/pgadmin/servers.json`; the first connect asks for the Postgres password. Its settings live in the `pgadmin-data` volume. `docker compose up -d postgres` starts the database alone.
- **Environment:** `apps/api/src/env.ts` also requires `NODE_ENV` (`development`, `test`, or `production`; Vitest sets `test` itself) and accepts an optional `PORT` (default 3000) and `TRUST_PROXY` (proxy hops Express trusts, a non-negative integer, default 0; TASK-038 sets Railway's value). The API's npm scripts load the root `.env` with Node's `--env-file-if-exists`, so no `dotenv` dependency is needed and CI and production use real environment variables.
- **Install notes (2026-11-03):**
  - `npm install` on Node 22.23.2 / npm 10.9.8 crashed with `Cannot read properties of null (reading 'edgesOut')` while resolving Vitest's peers. Cause unverified, not reproduced on Node 26.13.0 / npm 11.20.0. Use Node 26 per `.nvmrc`.
  - npm 11.20.0 warns that esbuild's postinstall scripts were not run. tsx, Vite, and the build still work without them.
  - `npm audit`: 4 moderate, no high or critical. All come through `drizzle-kit` (old esbuild, dev server only). The suggested fix downgrades `drizzle-kit` to 0.18.1, so it is not applied.
  - Biome reports `linter.rules.recommended` as deprecated (info only; `biome migrate` replaces it).
  - Biome skips `docs/`, `.claude/`, and Markdown files. Generated shadcn files in `components/ui/` are not skipped (TASK-004 decision).
- **Railway risks accepted:**
  - Monthly cost.
  - Hobby is described as "for personal projects"; commercial-use terms are unconfirmed.
  - Backups, pricing, and Postgres major version are unconfirmed. Check these before storing real student data.
- **Database detail (suggestion only, not a decision):** JSONB columns for type-specific question options and for published test snapshots could cover most of what MongoDB's flexible documents would offer. ARCHITECTURE.md owns this. MongoDB's version and adapter specifics were not checked.
- **TypeScript 7:** try later by bumping the version and running `tsc --noEmit`.
