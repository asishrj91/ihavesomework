# Architecture

## Application and tool execution

```mermaid
flowchart LR
    Host["Static host or Nginx"] --> App["React application in the browser"]
    Host --> Locales["Translation JSON"]
    App --> Registry["Tool registry and router"]
    Registry --> Page["Lazy-loaded tool page"]
    Input["Pasted data or local files"] --> Page
    Page --> Service["Tool service or browser API"]
    Page --> Worker["Worker or WASM engine"]
    Page --> Frame["Sandboxed font or Kindle converter"]
    Service --> Result["Preview, copy, or download"]
    Worker --> Result
    Frame --> Result
    App --> Storage["Browser storage for preferences and drafts"]
    CDN["External runtime or model assets"] -.-> Worker
```

`src/index.tsx` mounts the React application. `src/components/App.tsx` sets up routing, localization, themes, and notifications. Static routes live in `src/config/routesConfig.tsx`. The app adds a route for each entry in `src/tools/index.ts`, which also supplies tool metadata for discovery.

Tool pages live under `src/pages/tools/<category>/`. A typical tool has metadata in `meta.ts`, a screen in `index.tsx`, and processing logic in `service.ts`. Category index files register their tools using `defineTool`. Shared controls and result views live in `src/components/`. Reusable processing helpers live in `src/utils/` and `src/lib/`. Translations are served from `public/locales/`.

## Processing boundaries

- Text and structured data transformations generally run in browser JavaScript. Tools that work with media or compressed files can use workers, WebAssembly, or browser codecs.
- Archive Tools runs parsing and conversion in a dedicated worker. FFmpeg tasks share a reusable engine and are queued to avoid overlapping reads and writes.
- The Kindle and advanced font converters are shipped as standalone pages and embedded in sandboxed frames. Their source archives and notices are served alongside them.
- Preferences, bookmarks, and supported editor drafts live in local storage. File inputs are handled in the browser. External requests may fetch runtime assets such as media engines or OCR models.

## Build and hosting

```mermaid
flowchart LR
    Source["Application source and lockfile"] --> CI["CI install, test, and build"]
    Assets["Translations and standalone converter assets"] --> CI
    CI --> Dist["dist/ static bundle"]
    Dist --> Static["Static host with SPA fallback"]
    Dist --> Docker["Nginx container"]
```

Vite bundles the application and copies `public/` to `dist/`, including converter assets and translations. CI installs the npm lockfile, runs Vitest, builds the production bundle, and exercises tool routes with Playwright. Serve static assets directly and fall back to `index.html` for client-side routes such as `/converters/subtitle-converter`.
