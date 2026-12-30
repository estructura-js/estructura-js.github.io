# Estructura: sitio y CDN

[English](README.md) · **Español**

Repositorio de [estructura.okzgn.com](https://estructura.okzgn.com/): la documentación, los ejemplos y el CDN de **Estructura** y de sus extensiones. El paquete npm y la referencia del núcleo están en [github.com/okzgn/estructura](https://github.com/okzgn/estructura).

## Estructura del repositorio

| Ruta | Contenido |
|---|---|
| `index.html`, `guide/` | Portada, y guía del núcleo |
| `es/` | Las mismas páginas en español; lo demás es común |
| `estructura.umd.js` | El núcleo (UMD, ES3+) |
| `extensions/<nombre>/` | Cada extensión, `estructura.<nombre>.js`, y su documentación |
| `examples/` | Aplicaciones de ejemplo, con su código común en `examples/shared/` |
| `shared/` | Estilos y scripts de las páginas de documentación, y de sus demostraciones en `shared/demos/` |
| `404.html`, `robots.txt`, `sitemap.xml` | Página de error, y archivos para los buscadores |
| `tests/`, `.github/workflows/tests.yml` | Pruebas, y su ejecución automática |
| `package.json`, `package-lock.json` | Órdenes, y versión fijada de la herramienta de despliegue |
| `wrangler.jsonc`, `.assetsignore`, `_headers` | Despliegue en Cloudflare Workers: configuración, archivos que no se publican y cabeceras HTTP |

## Extensiones y orden de carga

| Extensión | Global | Requiere |
|---|---|---|
| HTTP | `_http` | — |
| DOM | `_dom` | — |
| Events | `_events` | — |
| Reactive | `_reactive` | — |
| Routing | `_routing` | — |
| SQLite Frontend | `_sqlite_frontend` | Autoalojamiento |
| Components | `_components` | `_http` |
| Handlers | `_handlers` | `_events` |

```html
<script src="https://estructura.okzgn.com/estructura.umd.js"></script>
<script src="https://estructura.okzgn.com/extensions/events/estructura.events.js"></script>
<script src="https://estructura.okzgn.com/extensions/handlers/estructura.handlers.js"></script>
```

- **El núcleo se carga primero, y una sola vez por página:** otra carga crea un `_e` nuevo, y las extensiones que se carguen después empiezan de cero. Una extensión que se vuelve a cargar se ignora con un aviso.
- **SQLite Frontend debe autoalojarse,** porque un Worker no puede cargarse desde otro origen: copie `estructura.sqlite.frontend.js`, `estructura.sqlite.frontend.wasm.worker.js` y `_dependencies/_sqlite/` en la carpeta de la página que lo usa.
- **Nombres de instancia reservados:** `http`, `dom`, `events`, `handlers`, `components`, `reactive`, `routing` y `sqlite_frontend` son las instancias del núcleo que usan las extensiones. No use esos nombres para las suyas. De sus opciones solo se puede cambiar `errors`, y en HTTP, tampoco esa.

### Fijación de versión

Las direcciones anteriores sirven siempre la última versión. Las de una etiqueta devuelven siempre el mismo contenido. Use la misma etiqueta para el núcleo y las extensiones, que se prueban juntos:

```html
<script src="https://cdn.jsdelivr.net/gh/estructura-js/estructura-js.github.io@v1.24.3/estructura.umd.min.js"></script>
<script src="https://cdn.jsdelivr.net/gh/estructura-js/estructura-js.github.io@v1.24.3/extensions/events/estructura.events.min.js"></script>
```

`v1.24.3` es la etiqueta de esa versión en este repositorio. Su núcleo es el del paquete npm `estructura-js@1.24.3`, que también sirve Unpkg. Sin `.min`, jsDelivr sirve el archivo tal como está en el repositorio.

### Herramientas de compilación, `require()` y módulos ES

Las extensiones leen el núcleo de `globalThis._e` al evaluarse, y lanzan un error si no está. Con una herramienta de compilación o con módulos ES, asígnelo en un módulo propio, importado en primer lugar, porque los `import` de un módulo se evalúan antes que su código:

```js
// estructura-setup.js
import _e from 'estructura-js'; // o la URL de la distribución ESM
globalThis._e = globalThis._e || _e; // si hay varios paquetes, comparten el primer núcleo
```

```js
// main.js
import './estructura-setup.js';
import './estructura.events.js';
import './estructura.handlers.js';
```

Con CommonJS o AMD, asigne `globalThis._e` de la misma forma antes de cargar una extensión, que devuelve el mismo objeto que su global.

## Seguridad

- **DOM y Reactive** sanean las URL de los atributos y las propiedades, y Reactive bloquea además la interpolación en atributos `on*`. No filtran el HTML (`innerHTML`, `outerHTML`, `srcdoc`): para eso, reemplace su función `sanitize` por una que use una librería como DOMPurify.
- **Components** descarga y ejecuta código: si el DOM puede contener HTML de usuarios, configure `allowedOrigins` en producción. Con una política de seguridad de contenido (CSP), necesita `script-src blob:` y `style-src 'unsafe-inline'`.
- **Las páginas de este sitio** declaran su CSP en un `<meta>`, sin scripts en línea. El que Cloudflare añade con «JavaScript Detections» queda bloqueado y deja un error en la consola, salvo que esa opción se desactive en su panel.

## Pruebas

Necesitan Node.js 22.19 o posterior, y Chrome o Edge (o el navegador de `CHROME_PATH`, que puede ser Firefox). No hay que instalar nada:

```bash
npm test
```

`npm run test:node` y `npm run test:browser` ejecutan una de las dos partes, y `node tests/browser/run.js sqlite`, solo las pruebas de navegador con ese texto en su nombre. GitHub las ejecuta todas, en Chrome y en Firefox, en cada push y en cada pull request.

## Convenciones de la documentación

No hay compilación: cada página se escribe a mano en cada idioma, y las pruebas comprueban que las dos tienen la misma estructura y que los enlaces llevan a algún sitio. `shared/docs.js` genera el resto a partir del HTML:

- **Secciones:** un `<h2 id>` o `<h3 id>` entra en «En esta página» y en el buscador.
- **Opciones, métodos y mensajes:** un `<li id>` de una `<ul class="docs-api">`, con su nombre en `<p class="docs-term"><code>`, es un resultado del buscador con dirección propia.
- **Código:** `<pre><code class="language-javascript">` recibe su botón de copiar. En la guía, `//>` dice lo que devuelve una línea, y las pruebas la ejecutan. Dentro del texto, un `<code>` de hasta 30 caracteres no se corta al final de la línea.
- **Alternativas:** una `<ul class="docs-options">` se convierte en pestañas.
- **Hojas de estilo:** una nueva va en `shared/docs.css` y en las precargas de cada página.
- **Tema:** el `<head>` carga `shared/docs.theme.js` sin `defer` y antes de los estilos, para que el primer pintado ya tenga el tema elegido.
- **Páginas nuevas:** van en la navegación lateral y en el pie de las demás, en `sitemap.xml` y en la lista de `shared/docs.search.js`.

Los colores, los tamaños y los tiempos están en `shared/docs.tokens.css`. El relleno mostaza marca solo la acción principal o lo que está seleccionado. Los titulares, los rótulos y los nombres de la API conservan el término técnico; el párrafo lo dice con palabras llanas donde un término no se explica solo.

## Despliegue

Cada push a `main` publica el sitio en Cloudflare Workers, y su copia en GitHub Pages, sin esperar a las pruebas de GitHub: ejecute antes `npm test`. Después de `npm ci`, `npm run dev` sirve el sitio en local, y `npm run deploy` lo publica a mano si las pruebas pasan.

GitHub Pages no usa `.assetsignore` ni `_headers`. Allí, `.nojekyll` publica los archivos cuyo nombre empieza por `_` o por un punto, que necesitan las demostraciones de SQLite Frontend y de Components.

### Publicar una versión

1. Cambie la versión en `package.json` y en los lugares que enumera `npm run test:node`. Si ha cambiado el código de una extensión, suba su número RC en la portada y en su página.
2. Publique el mismo núcleo en npm desde [su repositorio](https://github.com/okzgn/estructura): copie `estructura.umd.js` a su carpeta `dist/`, y haga los mismos cambios en la distribución ESM y en sus README. Allí, `npm run check` comprueba que las dos distribuciones son equivalentes.
3. Cree la etiqueta en el commit de la versión y súbala junto con la rama, porque las páginas ya apuntan a ella: `git tag v1.24.3` y `git push origin main v1.24.3`, por ejemplo.

## Licencias

- **Núcleo, sitio, ejemplos y pruebas:** MIT ([`LICENSE`](LICENSE)).
- **Extensiones:** GNU AGPL v3.0 ([`extensions/LICENSE`](extensions/LICENSE)), con licencias comerciales disponibles en [okzgn.com/#contact](https://okzgn.com/#contact) o [okzgn.github.io/#contact](https://okzgn.github.io/#contact).
- **Componentes de terceros:**
  - La tipografía Karla (`fr.ttf` y `fb.ttf`), de Jonathan Pinhorn: [SIL Open Font License 1.1](https://openfontlicense.org/).
  - SQLite para WebAssembly (`extensions/sqlite.frontend/_dependencies/_sqlite/`): SQLite es de [dominio público](https://sqlite.org/copyright.html), y el código que genera Emscripten tiene las licencias MIT y University of Illinois/NCSA (ver el aviso de `index.mjs`).
  - [highlight.js](https://github.com/highlightjs/highlight.js) (BSD 3-Clause), que las páginas de documentación cargan desde jsDelivr.

© OKZGN
