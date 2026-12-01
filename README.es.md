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
| `extensions/<nombre>/` | Cada extensión: `estructura.<nombre>.js` y su documentación `index.html` |
| `examples/` | Implementaciones de ejemplo; `examples/shared/` contiene el código común |
| `shared/` | Estilos y scripts de las páginas de documentación |
| `tools/i18n/` | Glosario, guía de estilo, registro de revisión y scripts de verificación de la traducción (no se publica) |
| `wrangler.jsonc`, `.assetsignore` | Despliegue en Cloudflare Workers (assets estáticos) |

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

Con CommonJS, `globalThis._e = require('estructura-js');` va antes del primer `require()` de una extensión, que devuelve el mismo objeto que su global. Con AMD, el núcleo tampoco crea el global: asígnelo de la misma forma antes de cargar una extensión.

### Nombres de instancia reservados

Cada extensión guarda sus funciones y opciones en una instancia con nombre del núcleo: `http`, `dom`, `events`, `handlers`, `components`, `reactive`, `routing` y `sqlite_frontend`. `_e.instance(nombre)` devuelve esa misma instancia a cualquier script, así que no use estos nombres para sus propias instancias.

Todas necesitan `args: 'array'`, `handlers: 'hidden'` y `collision: 'general'`. Al cargarse, la extensión vuelve a fijar esos valores, con un aviso si la instancia ya existía con otros. A partir de entonces, `.config()` sobre su instancia (`_dom.config(...)` o `_e.instance('dom').config(...)`) los ignora con un aviso y aplica las demás opciones (`errors`) como siempre; sin argumentos, sigue devolviendo una copia de las opciones. En HTTP, `errors` también queda en `'console'`: Components llama a `_http()` y espera que una petición que no puede iniciarse (por ejemplo, con una URL no válida) se notifique en la consola. Con `'throw'`, esa excepción interrumpiría `_components.scan()` y los componentes posteriores no se cargarían.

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
- **Components** descarga y ejecuta CSS, HTML y JS. Si el DOM puede contener HTML de usuarios, los atributos `data-e-components-origin` permitirían cargar código de terceros: configure la lista blanca `allowedOrigins` en producción (comprueba también la URL final tras las redirecciones). Detalles en `extensions/components/`.

## Despliegue

El sitio se publica como assets estáticos en Cloudflare Workers:

```bash
npx wrangler deploy
```

Para servirlo en local:

```bash
npx wrangler dev
```

`.assetsignore` excluye del despliegue los archivos que no deben publicarse (git, configuración, los README y `tools/`).

## Licencias

- **Núcleo** (`estructura.umd.js`): MIT. Ver [`LICENSE`](LICENSE).
- **Extensiones** (`extensions/`): GNU AGPL v3.0. Ver [`extensions/LICENSE`](extensions/LICENSE). Hay licencias comerciales disponibles en [okzgn.com/#contact](https://okzgn.com/#contact) o [okzgn.github.io/#contact](https://okzgn.github.io/#contact).

© OKZGN
