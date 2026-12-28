# Estructura: site and CDN

**English** · [Español](README.es.md)

Repository of the [estructura.okzgn.com](https://estructura.okzgn.com/) site: documentation, examples, and CDN distribution of **Estructura** and its extensions.

Estructura is a lightweight, dependency-free JavaScript framework that assigns functions to data types (native, custom, or extended) and resolves them through multiple dispatch based on the types of one or more arguments. The canonical documentation of the core and the npm package are at [github.com/okzgn/estructura](https://github.com/okzgn/estructura) and [npmjs.com/estructura-js](https://npmjs.com/estructura-js).

## Repository structure

| Path | Contents |
|---|---|
| `index.html` | Site home page (in English) |
| `es/` | Spanish version of the site, with the same folder structure; it shares the root's styles, scripts, and extensions |
| `estructura.umd.js` | Core (UMD, ES3+) served by the CDN |
| `guide/` | Guide of the core: type sequences, subtypes, handlers, API reference, console messages, and TypeScript |
| `extensions/<name>/` | Each extension: `estructura.<name>.js` and its `index.html` documentation |
| `examples/` | Example implementations; `examples/shared/` contains the common code |
| `shared/` | Styles and scripts of the documentation pages (`docs.js` in all of them, `docs.home.js` on the home page, and `docs.search.js` when the search is opened); `shared/demos/` contains their live demos |
| `404.html`, `robots.txt`, `sitemap.xml` | Error page and files for search engines |
| `tests/` | Tests of the core, the extensions, the examples, and the site (not published) |
| `package.json`, `package-lock.json`, `.github/workflows/tests.yml` | Commands, pinned version of the deployment tool, and automatic run of the tests |
| `wrangler.jsonc`, `.assetsignore`, `_headers` | Deployment to Cloudflare Workers (static assets): configuration, files that are not published, and HTTP headers |

## Extensions and load order

The core (`estructura.umd.js`, which exposes `_e`) is loaded first, and then the extensions. Each one uses its own isolated instance (`_e.instance(...)`) created from the global variable `_e`, so the core must be loaded as a UMD script: if it is imported as an ES module (`https://unpkg.com/estructura-js/dist/estructura.esm.mjs`), it does not create that global and the extensions do not work, unless it is assigned before loading them (`globalThis._e = _e`; see below).

| Extension | Global | Requires |
|---|---|---|
| HTTP | `_http` | — |
| DOM | `_dom` | — |
| Events | `_events` | — |
| Reactive | `_reactive` | — |
| Routing | `_routing` | — |
| SQLite Frontend | `_sqlite_frontend` | Self-hosted (see note) |
| Components | `_components` | `_http` |
| Handlers | `_handlers` | `_events` |

```html
<script src="https://estructura.okzgn.com/estructura.umd.js"></script>
<script src="https://estructura.okzgn.com/extensions/events/estructura.events.js"></script>
<script src="https://estructura.okzgn.com/extensions/handlers/estructura.handlers.js"></script>
```

Loading an extension again (a repeated `<script>`) has no effect: the first load is kept, and the second one is ignored with a warning in the console. The core, however, must be loaded only once per page: another load creates a new `_e`, and the extensions loaded after it start from scratch, without what was registered in the previous ones.

### Version pinning

The addresses above always serve the latest version: each deployment changes the code of the sites that use them. To choose when to update, use the address of the tag of a version, which always returns the same content, and the same one for the core and the extensions:

```html
<script src="https://cdn.jsdelivr.net/gh/estructura-js/estructura-js.github.io@v1.24.2/estructura.umd.min.js"></script>
<script src="https://cdn.jsdelivr.net/gh/estructura-js/estructura-js.github.io@v1.24.2/extensions/events/estructura.events.min.js"></script>
```

`v1.24.2` is the tag of that version in this repository. Its core is the one of the npm package `estructura-js@1.24.2`, which Unpkg and the `/npm/` addresses of jsDelivr serve. With `.min.js`, jsDelivr serves the file minified; with `.js`, as it is in the repository, with its version in its first lines. Each extension is tested with the core of the same version.

**Note on SQLite Frontend:** its Web Worker is created with a path relative to the page (`./estructura.sqlite.frontend.wasm.worker.js`), and Workers cannot be loaded from another origin. That is why the CDN is not enough: copy `estructura.sqlite.frontend.js`, `estructura.sqlite.frontend.wasm.worker.js`, and `_dependencies/_sqlite/` into the same directory as the page that uses it.

### Build tools, `require()`, and ES modules

Each extension reads the core from the global object (`globalThis._e`) when it is evaluated, and always creates its global from the table above; with `require()` or AMD, it also exports it. Handlers and Components read `_events` and `_http` from the global object in the same way, so the load order still applies. Without the core, an extension throws an error that says how to load it.

With a build tool (Vite, Rollup, webpack…) or with ES modules in the browser, assign the core before any extension is evaluated. The static imports of a module are evaluated before its code, so the assignment goes in a module of its own, imported first:

```js
// estructura-setup.js
import _e from 'estructura-js'; // or the URL of the ESM build
globalThis._e = _e;
```

```js
// main.js: the imports are evaluated in this order
import './estructura-setup.js';
import './estructura.events.js';
import './estructura.handlers.js';
```

If a page can receive more than one bundle with its own copy of the core, keep the first one with `globalThis._e = globalThis._e || _e;`: the extensions of the second bundle are ignored, with a warning, and the ones that were already there are used.

With CommonJS, `globalThis._e = require('estructura-js');` goes before the first `require()` of an extension, which returns the same object as its global. With AMD, the core does not create the global either: assign it in the same way before loading an extension.

### Reserved instance names

Each extension keeps its functions and options in a named instance of the core: `http`, `dom`, `events`, `handlers`, `components`, `reactive`, `routing`, and `sqlite_frontend`. `_e.instance(name)` returns that same instance to any script, so do not use these names for your own instances.

All of them need `args: 'array'`, `handlers: 'hidden'`, and `collision: 'general'`. When an extension loads, it sets these values again, with a warning if the instance already existed with other ones. From then on, `.config()` on its instance (`_dom.config(...)` or `_e.instance('dom').config(...)`) ignores them with a warning and applies the other options (`errors`) as usual; without arguments, it still returns a copy of the options. In HTTP, `errors` also stays `'console'`: Components calls `_http()` and expects options that are not valid to be reported in the console. With `'throw'`, that exception would interrupt `_components.scan()`, and the components after it would not load. A request that the browser cannot start (for example, with an invalid URL) does not depend on this option: it reaches `onError` and the promise, like any other failure.

## Performance

Each call to the dispatcher costs on the order of microseconds. The cost grows with:

- the number of arguments of `_e(...)`;
- the number of types detected per argument (base type + subtypes + aliases);
- subtype functions (`_e.subtype({ String: { Email: function (input) { ... } } })`), which run on **every** call with an argument of their parent type.

Recommendations:

- Reuse the result of `_e(value)` if you are going to call several of its methods.
- Keep subtype functions lightweight; string aliases (`Array: 'Collection'`) do not run any code.
- Avoid unnecessarily deep subtype chains.

## Security

- **DOM and Reactive** include a replaceable sanitizer (`_dom.sanitize` and `_reactive.sanitize`; in Reactive, also the per-instance `sanitizer` option). By default, it neutralizes dangerous schemes (`javascript:`, `vbscript:`, non-media `data:`, and any `data:` in `<iframe>`, `<frame>`, `<embed>`, and `<object>`) in URL attributes and properties, and in Reactive it blocks interpolation in `on*` attributes. It does not modify text, `value`/`checked`, or HTML sinks (`innerHTML`, `outerHTML`, `srcdoc`): for the latter, plug in a library such as DOMPurify by replacing the `sanitize` function. Details in `extensions/dom/` and `extensions/reactive/`.
- **Components** downloads and runs CSS, HTML, and JS. If the DOM can contain user HTML, the `data-e-components-origin` attributes would allow loading third-party code: configure the `allowedOrigins` allowlist in production (it also checks the final URL after redirects). With a Content Security Policy (CSP), it needs `script-src blob:` and `style-src 'unsafe-inline'`. Details in `extensions/components/`.
- **Pages of this site:** each one declares its CSP in a `<meta>`, limited to its own files, to the script of highlight.js, to what its live demo needs (Components), and to the analytics that Cloudflare adds to the page (`static.cloudflareinsights.com`, which reports to `/cdn-cgi/rum` of the site itself). It does not allow inline scripts: the live demos are in `shared/demos/`, and the inline script that Cloudflare adds with "JavaScript Detections" (`/cdn-cgi/challenge-platform/`) is blocked and leaves an error in the console unless that option is turned off in the Cloudflare dashboard. `_headers` adds what a `<meta>` cannot declare: other sites cannot show the pages in a frame (`frame-ancestors 'self'`), and browsers only use HTTPS with this domain for a year after each visit (HSTS).

## Tests

They need Node.js 22.19 or later, and Chrome or Edge for the ones that run in a browser (`CHROME_PATH` sets another location, or the one of Firefox to run them in it). They use no package, so there is nothing to install:

```bash
npm test
```

`npm run test:node` and `npm run test:browser` run one of the two parts, and `node tests/browser/run.js sqlite` runs only the browser tests whose name contains that text. GitHub runs all of them, in Chrome and in Firefox, on each push and pull request.

## Documentation conventions

There is no build: each page is written by hand, once in each language, and the tests check that both have the same structure and that the links lead somewhere. `shared/docs.js` does the rest from the HTML, so nothing has to be repeated or registered:

- **Sections:** an `<h2 id>` or `<h3 id>` goes into “On this page”, gets its link, and can be found with the search.
- **Options, methods, and messages:** each one is an `<li id>` of a `<ul class="docs-api">`, with its name in `<p class="docs-term"><code>`. It is a result of the search with its own address.
- **Code:** `<pre><code class="language-javascript">` (or `html`, `typescript`, `bash`) and its copy button. In the guide, `//>` says what a line returns, and `npm test` runs it to check it.
- **Alternatives:** a `<ul class="docs-options">` becomes tabs.
- **Style sheets:** `shared/docs.css` imports the others, and each page preloads them so that the browser asks for all of them at once: a new one goes in both places.
- **New pages:** add each one to the side navigation and the footer of the others, to `sitemap.xml`, and to the list of pages of `shared/docs.search.js`.

The colors, sizes, and times are in `shared/docs.tokens.css`, which the examples use too. The mustard fill marks only the main action or what is selected.

## Deployment

The site is published as static assets on Cloudflare Workers. Each push to `main` deploys it, and the copy on GitHub Pages too, without waiting for the tests on GitHub to finish: run `npm test` first. It can also be deployed by hand: `npm ci` installs the version of the deployment tool that `package-lock.json` pins, and `npm run deploy` runs the tests first and publishes only if they pass:

```bash
npm ci
npm run deploy
```

To serve it locally:

```bash
npm run dev
```

`.assetsignore` excludes from deployment the files that must not be published (git, configuration, the READMEs, `tests/`, and the parts of the SQLite package that the browser does not load). `_headers` adds the HTTP headers: access from other origins and the security ones in every file, and the isolation (COOP and COEP) that SQLite Frontend needs in its pages. GitHub Pages uses neither of them: there, `.nojekyll` makes it publish also the files whose name starts with `_` or with a dot, which the demos of SQLite Frontend and Components need.

### Publishing a version

1. Change the version in `package.json` and in the places that `npm run test:node` lists: `package-lock.json`, the core, the header of each extension, the pages, the news of the home page, and the addresses of “Version pinning”, here and on the home page. If the code of the extensions has changed, increase also their RC number, on the home page and on the page of each one.
2. Publish the same core on npm from [its repository](https://github.com/okzgn/estructura): copy `estructura.umd.js` to its `dist/` folder and make the same changes in the ESM build and in its READMEs. There, `npm run check` verifies that both builds have the same code and version.
3. Create the tag on the commit of the version and push it together with the branch, because the pages already point to it: `git tag v1.24.2` and `git push origin main v1.24.2`, for example.

## Licenses

- **Core** (`estructura.umd.js`): MIT. See [`LICENSE`](LICENSE).
- **Site, examples, and tests** (the root, `es/`, `examples/`, `shared/`, and `tests/`, except what is under `extensions/`): MIT, the license of the repository. See [`LICENSE`](LICENSE).
- **Extensions** (`extensions/`): GNU AGPL v3.0. See [`extensions/LICENSE`](extensions/LICENSE). Commercial licenses are available at [okzgn.com/#contact](https://okzgn.com/#contact) or [okzgn.github.io/#contact](https://okzgn.github.io/#contact).
- **Third-party components**, each one with its own license:
  - The Karla typeface (`fr.ttf` and `fb.ttf`), by Jonathan Pinhorn: [SIL Open Font License 1.1](https://openfontlicense.org/).
  - SQLite for WebAssembly (`extensions/sqlite.frontend/_dependencies/_sqlite/`): SQLite is in the [public domain](https://sqlite.org/copyright.html), and the code that Emscripten generates has the MIT and University of Illinois/NCSA licenses (see the notice in `index.mjs`).
  - [highlight.js](https://github.com/highlightjs/highlight.js) (BSD 3-Clause), which the documentation pages load from jsDelivr.

© OKZGN
