# Estructura: site and CDN

**English** · [Español](README.es.md)

Repository of [estructura.okzgn.com](https://estructura.okzgn.com/): the documentation, the examples, and the CDN of **Estructura** and its extensions. The npm package and the reference of the core are in [github.com/okzgn/estructura](https://github.com/okzgn/estructura).

## Repository structure

| Path | Contents |
|---|---|
| `index.html`, `guide/` | Home page, and guide of the core |
| `es/` | The same pages in Spanish; everything else is shared |
| `estructura.umd.js` | The core (UMD, ES3+) |
| `extensions/<name>/` | Each extension, `estructura.<name>.js`, and its documentation |
| `examples/` | Example applications, with their common code in `examples/shared/` |
| `shared/` | Styles and scripts of the documentation pages, and of their live demos in `shared/demos/` |
| `404.html`, `robots.txt`, `sitemap.xml` | Error page, and files for search engines |
| `tests/`, `.github/workflows/tests.yml` | Tests, and their automatic run |
| `package.json`, `package-lock.json` | Commands, and pinned version of the deployment tool |
| `wrangler.jsonc`, `.assetsignore`, `_headers` | Deployment to Cloudflare Workers: configuration, files that are not published, and HTTP headers |

## Extensions and load order

| Extension | Global | Requires |
|---|---|---|
| HTTP | `_http` | — |
| DOM | `_dom` | — |
| Events | `_events` | — |
| Reactive | `_reactive` | — |
| Routing | `_routing` | — |
| SQLite Frontend | `_sqlite_frontend` | Self-hosting |
| Components | `_components` | `_http` |
| Handlers | `_handlers` | `_events` |

```html
<script src="https://estructura.okzgn.com/estructura.umd.js"></script>
<script src="https://estructura.okzgn.com/extensions/events/estructura.events.js"></script>
<script src="https://estructura.okzgn.com/extensions/handlers/estructura.handlers.js"></script>
```

- **The core is loaded first, and only once per page:** another load creates a new `_e`, and the extensions loaded after it start from scratch. An extension that is loaded again is ignored with a warning.
- **SQLite Frontend must be self-hosted,** because a Worker cannot be loaded from another origin: copy `estructura.sqlite.frontend.js`, `estructura.sqlite.frontend.wasm.worker.js`, and `_dependencies/_sqlite/` into the folder of the page that uses it.
- **Reserved instance names:** `http`, `dom`, `events`, `handlers`, `components`, `reactive`, `routing`, and `sqlite_frontend` are the instances of the core that the extensions use. Do not use those names for yours. Of their options, only `errors` can be changed, and in HTTP not even that one.

### Version pinning

The addresses above always serve the latest version. The ones of a tag always return the same content. Use the same tag for the core and the extensions, which are tested together:

```html
<script src="https://cdn.jsdelivr.net/gh/estructura-js/estructura-js.github.io@v1.24.3/estructura.umd.min.js"></script>
<script src="https://cdn.jsdelivr.net/gh/estructura-js/estructura-js.github.io@v1.24.3/extensions/events/estructura.events.min.js"></script>
```

`v1.24.3` is the tag of that version in this repository. Its core is the one of the npm package `estructura-js@1.24.3`, which Unpkg also serves. Without `.min`, jsDelivr serves the file as it is in the repository.

### Build tools, `require()`, and ES modules

The extensions read the core from `globalThis._e` when they are evaluated, and throw an error if it is not there. With a build tool or ES modules, assign it in a module of its own, imported first, because the `import` statements of a module are evaluated before its code:

```js
// estructura-setup.js
import _e from 'estructura-js'; // or the URL of the ESM build
globalThis._e = globalThis._e || _e; // if there are several bundles, they share the first core
```

```js
// main.js
import './estructura-setup.js';
import './estructura.events.js';
import './estructura.handlers.js';
```

With CommonJS or AMD, assign `globalThis._e` in the same way before loading an extension, which returns the same object as its global.

## Security

- **DOM and Reactive** sanitize the URLs of attributes and properties, and Reactive also blocks the interpolation in `on*` attributes. They do not filter HTML (`innerHTML`, `outerHTML`, `srcdoc`): for that, replace their `sanitize` function with one that uses a library such as DOMPurify.
- **Components** downloads and runs code: if the DOM can contain HTML from users, configure `allowedOrigins` in production. With a Content Security Policy (CSP), it needs `script-src blob:` and `style-src 'unsafe-inline'`.
- **The pages of this site** declare their CSP in a `<meta>`, without inline scripts. The one that Cloudflare adds with “JavaScript Detections” is blocked and leaves an error in the console, unless that option is turned off in its dashboard.

## Tests

They need Node.js 22.19 or later, and Chrome or Edge (or the browser of `CHROME_PATH`, which can be Firefox). There is nothing to install:

```bash
npm test
```

`npm run test:node` and `npm run test:browser` run one of the two parts, and `node tests/browser/run.js sqlite` only the browser tests with that text in their name. GitHub runs all of them, in Chrome and in Firefox, on each push and pull request.

## Documentation conventions

There is no build: each page is written by hand in each language, and the tests check that both have the same structure and that the links lead somewhere. `shared/docs.js` generates the rest from the HTML:

- **Sections:** an `<h2 id>` or `<h3 id>` goes into “On this page” and into the search.
- **Options, methods, and messages:** an `<li id>` of a `<ul class="docs-api">`, with its name in `<p class="docs-term"><code>`, is a result of the search with its own address.
- **Code:** `<pre><code class="language-javascript">` gets its copy button. In the guide, `//>` says what a line returns, and the tests run it. Within the text, a `<code>` of up to 30 characters is not cut at the end of a line.
- **Alternatives:** a `<ul class="docs-options">` becomes tabs.
- **Style sheets:** a new one goes into `shared/docs.css` and into the preloads of each page.
- **Theme:** the `<head>` loads `shared/docs.theme.js` without `defer` and before the styles, so that the first paint already has the chosen theme.
- **New pages:** they go into the side navigation and the footer of the others, into `sitemap.xml`, and into the list of `shared/docs.search.js`.

The colors, sizes, and times are in `shared/docs.tokens.css`. The mustard fill marks only the main action or what is selected. Headings, labels, and API names keep the technical term; the paragraph says it in plain words where a term does not explain itself.

## Deployment

Each push to `main` publishes the site on Cloudflare Workers, and its copy on GitHub Pages, without waiting for the tests on GitHub: run `npm test` first. After `npm ci`, `npm run dev` serves the site locally, and `npm run deploy` publishes it by hand if the tests pass.

GitHub Pages does not use `.assetsignore` or `_headers`. There, `.nojekyll` publishes the files whose name starts with `_` or with a dot, which the demos of SQLite Frontend and Components need.

### Publishing a version

1. Change the version in `package.json` and in the places that `npm run test:node` lists. If the code of an extension has changed, increase its RC number on the home page and on its own page.
2. Publish the same core on npm from [its repository](https://github.com/okzgn/estructura): copy `estructura.umd.js` to its `dist/` folder, and make the same changes in the ESM build and in its READMEs. There, `npm run check` verifies that both builds are equivalent.
3. Create the tag on the commit of the version and push it together with the branch, because the pages already point to it: `git tag v1.24.3` and `git push origin main v1.24.3`, for example.

## Licenses

- **Core, site, examples, and tests:** MIT ([`LICENSE`](LICENSE)).
- **Extensions:** GNU AGPL v3.0 ([`extensions/LICENSE`](extensions/LICENSE)), with commercial licenses available at [okzgn.com/#contact](https://okzgn.com/#contact) or [okzgn.github.io/#contact](https://okzgn.github.io/#contact).
- **Third-party components:**
  - The Karla typeface (`fr.ttf` and `fb.ttf`), by Jonathan Pinhorn: [SIL Open Font License 1.1](https://openfontlicense.org/).
  - SQLite for WebAssembly (`extensions/sqlite.frontend/_dependencies/_sqlite/`): SQLite is in the [public domain](https://sqlite.org/copyright.html), and the code that Emscripten generates has the MIT and University of Illinois/NCSA licenses (see the notice in `index.mjs`).
  - [highlight.js](https://github.com/highlightjs/highlight.js) (BSD 3-Clause), which the documentation pages load from jsDelivr.

© OKZGN
