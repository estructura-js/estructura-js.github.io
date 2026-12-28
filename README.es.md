# Estructura: sitio y CDN

[English](README.md) · **Español**

Repositorio del sitio [estructura.okzgn.com](https://estructura.okzgn.com/): documentación, ejemplos y distribución por CDN de **Estructura** y de sus extensiones.

Estructura es un framework de JavaScript ligero y sin dependencias que asigna funciones a tipos de datos (nativos, personalizados o extendidos) y las resuelve por despacho múltiple según los tipos de uno o varios argumentos. La documentación canónica del núcleo y el paquete npm están en [github.com/okzgn/estructura](https://github.com/okzgn/estructura) y [npmjs.com/estructura-js](https://npmjs.com/estructura-js).

## Estructura del repositorio

| Ruta | Contenido |
|---|---|
| `index.html` | Portada del sitio (en inglés) |
| `es/` | Versión en español del sitio, con la misma estructura de carpetas; comparte los estilos, scripts y extensiones de la raíz |
| `estructura.umd.js` | Núcleo (UMD, ES3+) servido por el CDN |
| `guide/` | Guía del núcleo: secuencias de tipos, subtipos, manejadores, referencia de la API, mensajes de la consola y TypeScript |
| `extensions/<nombre>/` | Cada extensión: `estructura.<nombre>.js` y su documentación `index.html` |
| `examples/` | Implementaciones de ejemplo; `examples/shared/` contiene el código común |
| `shared/` | Estilos y scripts de las páginas de documentación (`docs.js` en todas, `docs.home.js` en la portada y `docs.search.js` al abrir el buscador); `shared/demos/` contiene sus demostraciones |
| `404.html`, `robots.txt`, `sitemap.xml` | Página de error y archivos para los buscadores |
| `tests/` | Pruebas del núcleo, de las extensiones, de los ejemplos y del sitio (no se publica) |
| `package.json`, `package-lock.json`, `.github/workflows/tests.yml` | Órdenes, versión fijada de la herramienta de despliegue y ejecución automática de las pruebas |
| `wrangler.jsonc`, `.assetsignore`, `_headers` | Despliegue en Cloudflare Workers (assets estáticos): configuración, archivos que no se publican y cabeceras HTTP |

## Extensiones y orden de carga

Primero se carga el núcleo (`estructura.umd.js`, que expone `_e`) y después las extensiones. Cada una usa su propia instancia aislada (`_e.instance(...)`) a partir de la variable global `_e`, así que el núcleo debe cargarse como script UMD: si se importa como módulo ES (`https://unpkg.com/estructura-js/dist/estructura.esm.mjs`), no crea ese global y las extensiones no funcionan, salvo que se asigne antes de cargarlas (`globalThis._e = _e`; ver más abajo).

| Extensión | Global | Requiere |
|---|---|---|
| HTTP | `_http` | — |
| DOM | `_dom` | — |
| Events | `_events` | — |
| Reactive | `_reactive` | — |
| Routing | `_routing` | — |
| SQLite Frontend | `_sqlite_frontend` | Autoalojado (ver nota) |
| Components | `_components` | `_http` |
| Handlers | `_handlers` | `_events` |

```html
<script src="https://estructura.okzgn.com/estructura.umd.js"></script>
<script src="https://estructura.okzgn.com/extensions/events/estructura.events.js"></script>
<script src="https://estructura.okzgn.com/extensions/handlers/estructura.handlers.js"></script>
```

Cargar otra vez una extensión (un `<script>` repetido) no tiene efecto: se conserva la primera carga, y la segunda se ignora con un aviso en la consola. El núcleo, en cambio, debe cargarse una sola vez por página: otra carga crea un `_e` nuevo, y las extensiones que se carguen después empiezan de cero, sin lo que estaba registrado en las anteriores.

### Fijación de versión

Las direcciones anteriores sirven siempre la última versión: cada despliegue cambia el código de los sitios que las usan. Para elegir cuándo actualizar, use la dirección de la etiqueta de una versión, que devuelve siempre el mismo contenido, y la misma para el núcleo y las extensiones:

```html
<script src="https://cdn.jsdelivr.net/gh/estructura-js/estructura-js.github.io@v1.24.2/estructura.umd.min.js"></script>
<script src="https://cdn.jsdelivr.net/gh/estructura-js/estructura-js.github.io@v1.24.2/extensions/events/estructura.events.min.js"></script>
```

`v1.24.2` es la etiqueta de esa versión en este repositorio. Su núcleo es el del paquete npm `estructura-js@1.24.2`, que sirven Unpkg y las direcciones `/npm/` de jsDelivr. Con `.min.js`, jsDelivr sirve el archivo minificado; con `.js`, tal como está en el repositorio, con su versión en las primeras líneas. Cada extensión se prueba con el núcleo de la misma versión.

**Nota sobre SQLite Frontend:** su Web Worker se crea con una ruta relativa a la página (`./estructura.sqlite.frontend.wasm.worker.js`) y los Workers no pueden cargarse desde otro origen. Por eso no basta con el CDN: copie `estructura.sqlite.frontend.js`, `estructura.sqlite.frontend.wasm.worker.js` y `_dependencies/_sqlite/` en el mismo directorio que la página que lo usa.

### Herramientas de compilación, `require()` y módulos ES

Cada extensión lee el núcleo del objeto global (`globalThis._e`) al evaluarse y siempre crea su global de la tabla anterior; con `require()` o AMD, además, lo exporta. Handlers y Components leen del mismo modo `_events` y `_http` del objeto global, así que el orden de carga sigue siendo obligatorio. Sin el núcleo, una extensión lanza un error que indica cómo cargarlo.

Con una herramienta de compilación (Vite, Rollup, webpack…) o con módulos ES en el navegador, asigne el núcleo antes de que se evalúe cualquier extensión. Los `import` estáticos de un módulo se evalúan antes que su código, así que la asignación va en un módulo propio, importado en primer lugar:

```js
// estructura-setup.js
import _e from 'estructura-js'; // o la URL de la distribución ESM
globalThis._e = _e;
```

```js
// main.js: los import se evalúan en este orden
import './estructura-setup.js';
import './estructura.events.js';
import './estructura.handlers.js';
```

Si una página puede recibir más de un paquete con su propia copia del núcleo, conserve la primera con `globalThis._e = globalThis._e || _e;`: las extensiones del segundo paquete se ignoran, con un aviso, y se usan las que ya estaban.

Con CommonJS, `globalThis._e = require('estructura-js');` va antes del primer `require()` de una extensión, que devuelve el mismo objeto que su global. Con AMD, el núcleo tampoco crea el global: asígnelo de la misma forma antes de cargar una extensión.

### Nombres de instancia reservados

Cada extensión guarda sus funciones y opciones en una instancia con nombre del núcleo: `http`, `dom`, `events`, `handlers`, `components`, `reactive`, `routing` y `sqlite_frontend`. `_e.instance(nombre)` devuelve esa misma instancia a cualquier script, así que no use estos nombres para sus propias instancias.

Todas necesitan `args: 'array'`, `handlers: 'hidden'` y `collision: 'general'`. Al cargarse, la extensión vuelve a fijar esos valores, con un aviso si la instancia ya existía con otros. A partir de entonces, `.config()` sobre su instancia (`_dom.config(...)` o `_e.instance('dom').config(...)`) los ignora con un aviso y aplica las demás opciones (`errors`) como siempre; sin argumentos, sigue devolviendo una copia de las opciones. En HTTP, `errors` también queda en `'console'`: Components llama a `_http()` y espera que unas opciones no válidas se notifiquen en la consola. Con `'throw'`, esa excepción interrumpiría `_components.scan()` y los componentes posteriores no se cargarían. Una petición que el navegador no puede iniciar (por ejemplo, con una URL no válida) no depende de esta opción: llega a `onError` y a la promesa, como cualquier otro fallo.

## Rendimiento

Cada llamada al despachador cuesta del orden de microsegundos. El costo crece con:

- el número de argumentos de `_e(...)`;
- la cantidad de tipos detectados por argumento (tipo base + subtipos + alias);
- las funciones de subtipo (`_e.subtype({ String: { Email: function (input) { ... } } })`), que se ejecutan en **cada** llamada con un argumento de su tipo padre.

Recomendaciones:

- Reutilice el resultado de `_e(valor)` si va a llamar a varios de sus métodos.
- Mantenga ligeras las funciones de subtipo; los alias en cadena de texto (`Array: 'Collection'`) no ejecutan código.
- Evite cadenas de subtipos innecesariamente profundas.

## Seguridad

- **DOM y Reactive** incluyen un sanitizador reemplazable (`_dom.sanitize` y `_reactive.sanitize`; en Reactive también la opción `sanitizer` por instancia). Por defecto neutraliza esquemas peligrosos (`javascript:`, `vbscript:`, `data:` no multimedia, y cualquier `data:` en `<iframe>`, `<frame>`, `<embed>` y `<object>`) en atributos y propiedades de URL, y en Reactive bloquea la interpolación en atributos `on*`. No modifica texto, `value`/`checked` ni los destinos HTML (`innerHTML`, `outerHTML`, `srcdoc`): para estos últimos, conecte una librería como DOMPurify reemplazando la función `sanitize`. Detalles en `extensions/dom/` y `extensions/reactive/`.
- **Components** descarga y ejecuta CSS, HTML y JS. Si el DOM puede contener HTML de usuarios, los atributos `data-e-components-origin` permitirían cargar código de terceros: configure la lista blanca `allowedOrigins` en producción (comprueba también la URL final tras las redirecciones). Con una política de seguridad de contenido (CSP), necesita `script-src blob:` y `style-src 'unsafe-inline'`. Detalles en `extensions/components/`.
- **Páginas de este sitio:** cada una declara su CSP en un `<meta>`, limitada a sus propios archivos, al script de highlight.js, a lo que necesita su demostración (Components) y a la analítica que Cloudflare añade a la página (`static.cloudflareinsights.com`, que informa a `/cdn-cgi/rum` del propio sitio). No admite scripts en línea: las demostraciones están en `shared/demos/`, y el script en línea que Cloudflare añade con «JavaScript Detections» (`/cdn-cgi/challenge-platform/`) queda bloqueado y deja un error en la consola salvo que esa opción se desactive en el panel de Cloudflare. `_headers` añade lo que un `<meta>` no puede declarar: otros sitios no pueden mostrar las páginas en un marco (`frame-ancestors 'self'`), y los navegadores solo usan HTTPS con este dominio durante un año desde cada visita (HSTS).

## Pruebas

Necesitan Node.js 22.19 o posterior y, las que se ejecutan en un navegador, Chrome o Edge (`CHROME_PATH` indica otra ubicación, o la de Firefox para ejecutarlas en él). No usan ningún paquete, así que no hay que instalar nada:

```bash
npm test
```

`npm run test:node` y `npm run test:browser` ejecutan una de las dos partes, y `node tests/browser/run.js sqlite`, solo las pruebas de navegador cuyo nombre contiene ese texto. GitHub las ejecuta todas, en Chrome y en Firefox, en cada push y en cada pull request.

## Convenciones de la documentación

No hay compilación: cada página se escribe a mano, una vez en cada idioma, y las pruebas comprueban que las dos tienen la misma estructura y que los enlaces llevan a algún sitio. `shared/docs.js` hace el resto a partir del HTML, así que no hay que repetir ni registrar nada:

- **Secciones:** un `<h2 id>` o `<h3 id>` entra en «En esta página», recibe su enlace y se puede encontrar con el buscador.
- **Opciones, métodos y mensajes:** cada uno es un `<li id>` de una `<ul class="docs-api">`, con su nombre en `<p class="docs-term"><code>`. Es un resultado del buscador con dirección propia.
- **Código:** `<pre><code class="language-javascript">` (o `html`, `typescript`, `bash`) y su botón de copiar. En la guía, `//>` dice lo que devuelve una línea, y `npm test` la ejecuta para comprobarlo.
- **Alternativas:** una `<ul class="docs-options">` se convierte en pestañas.
- **Hojas de estilo:** `shared/docs.css` importa las demás, y cada página las precarga para que el navegador las pida todas a la vez: una nueva va en los dos sitios.
- **Páginas nuevas:** añada cada una a la navegación lateral y al pie de las demás, a `sitemap.xml` y a la lista de páginas de `shared/docs.search.js`.

Los colores, los tamaños y los tiempos están en `shared/docs.tokens.css`, que también usan los ejemplos. El relleno mostaza marca solo la acción principal o lo que está seleccionado.

## Despliegue

El sitio se publica como assets estáticos en Cloudflare Workers. Cada push a `main` lo despliega, igual que la copia de GitHub Pages, sin esperar a que terminen las pruebas de GitHub: ejecute antes `npm test`. También se puede desplegar a mano: `npm ci` instala la versión de la herramienta de despliegue que fija `package-lock.json`, y `npm run deploy` ejecuta antes las pruebas y solo publica si pasan:

```bash
npm ci
npm run deploy
```

Para servirlo en local:

```bash
npm run dev
```

`.assetsignore` excluye del despliegue los archivos que no deben publicarse (git, configuración, los README, `tests/` y las partes del paquete de SQLite que el navegador no carga). `_headers` añade las cabeceras HTTP: el acceso desde otros orígenes y las de seguridad en todos los archivos, y el aislamiento (COOP y COEP) que SQLite Frontend necesita en sus páginas. GitHub Pages no usa ninguno de los dos: allí, `.nojekyll` hace que se publiquen también los archivos cuyo nombre empieza por `_` o por un punto, que necesitan las demostraciones de SQLite Frontend y de Components.

### Publicar una versión

1. Cambie la versión en `package.json` y en los lugares que enumera `npm run test:node`: `package-lock.json`, el núcleo, la cabecera de cada extensión, las páginas, las novedades de la portada y las direcciones de «Fijación de versión», aquí y en la portada. Si ha cambiado el código de las extensiones, suba también su número RC, en la portada y en la página de cada una.
2. Publique el mismo núcleo en npm desde [su repositorio](https://github.com/okzgn/estructura): copie `estructura.umd.js` a su carpeta `dist/` y haga los mismos cambios en la versión ESM y en sus README. Allí, `npm run check` comprueba que las dos versiones tienen el mismo código y el mismo número.
3. Cree la etiqueta en el commit de la versión y súbala junto con la rama, porque las páginas ya apuntan a ella: `git tag v1.24.2` y `git push origin main v1.24.2`, por ejemplo.

## Licencias

- **Núcleo** (`estructura.umd.js`): MIT. Ver [`LICENSE`](LICENSE).
- **Sitio, ejemplos y pruebas** (la raíz, `es/`, `examples/`, `shared/` y `tests/`, salvo lo que está en `extensions/`): MIT, la licencia del repositorio. Ver [`LICENSE`](LICENSE).
- **Extensiones** (`extensions/`): GNU AGPL v3.0. Ver [`extensions/LICENSE`](extensions/LICENSE). Hay licencias comerciales disponibles en [okzgn.com/#contact](https://okzgn.com/#contact) o [okzgn.github.io/#contact](https://okzgn.github.io/#contact).
- **Componentes de terceros**, cada uno con su licencia:
  - La tipografía Karla (`fr.ttf` y `fb.ttf`), de Jonathan Pinhorn: [SIL Open Font License 1.1](https://openfontlicense.org/).
  - SQLite para WebAssembly (`extensions/sqlite.frontend/_dependencies/_sqlite/`): SQLite es de [dominio público](https://sqlite.org/copyright.html), y el código que genera Emscripten tiene las licencias MIT y University of Illinois/NCSA (ver el aviso de `index.mjs`).
  - [highlight.js](https://github.com/highlightjs/highlight.js) (BSD 3-Clause), que las páginas de documentación cargan desde jsDelivr.

© OKZGN
