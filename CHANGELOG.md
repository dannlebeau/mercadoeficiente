# Changelog

Todos los cambios relevantes de este proyecto se documentan en este archivo.

El formato sigue [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) y el proyecto usa [SemVer](https://semver.org/lang/es/).

## [5.12.0] - 2026-12-22

### Added

- `GET /api/panel/[codigo]` y la extensión muestran el precio ofertado en licitaciones de cada producto de la licitación (`precios`, hasta 5 productos). Por producto sale un solo grupo (mes x organismo), con mediana, cuartiles, ofertas (n) y proveedores: el más reciente del mismo organismo con al menos 5 ofertas y, si no hay, el más reciente de otro organismo (`mismoOrganismo` lo marca y la extensión lo dice). No se suman medianas. Si no hay base o falla la lectura, el panel sale igual sin precios.
- `preciosDePanel` en `lib/panel.ts` y prueba con Postgres real (prefiere el mismo organismo, oculta grupos con menos de 5 ofertas, ignora códigos que no son UNSPSC).

### Changed

- `PLAN.md`: paso 6 de la Fase 6 con precios de licitaciones; quedan sin verificar la carga en Chrome/Brave y los precios de Compra Ágil.

## [5.11.0] - 2026-12-22

### Added

- `/producto/[unspsc]` ("cuánto se paga por X"): precio unitario ofertado en licitaciones, por organismo y mes, desde `agregados_licitaciones`. Cada fila muestra mediana, cuartiles, ofertas (n) y proveedores; nunca se publica un grupo con menos de 5 ofertas y no se suman medianas entre grupos. Entra al `sitemap.xml` y responde 404 si el producto no tiene datos publicables.
- `lib/producto.ts` y pruebas (con Postgres real: 7 ofertas se publican, 3 no, y el sitemap solo lista el primero).

### Changed

- `PLAN.md`: paso 8 de la Fase 6 hecho en parte: falta `/compra-agil` y `/compra-agil/[codigo]` (necesitan el paso 7, con ticket) y sumar las órdenes de compra de Compra Ágil cuando se mezcle el paso 4.

## [5.6.0] - 2026-12-22

### Added

- `db/migraciones/003_agregados_licitaciones.sql`: tablas `agregados_licitaciones` (por `CodigoProductoONU` x organismo x mes: ofertas, proveedores, licitaciones, mediana y cuartiles del precio unitario, cuántos precios son aproximados, presupuesto y adjudicado) y `win_rate_proveedores` (por `RutProveedor` y mes). Solo agregados, nunca filas crudas.
- `lib/agregadosLicitaciones.ts`: `agregarMes` recorre la tabla del lector una sola vez, `guardarMes` reemplaza el mes en una transacción (reprocesar no duplica), `procesarMes` guarda y recién entonces anota el mes en `archivos_procesados`, y `agregadosDeProducto` / `winRateDeProveedor` leen. Los precios en notación científica entran pero se cuentan aparte.
- Pruebas: cuartiles y agregados cuadrados a mano, y en base real que reprocesar un mes no duplica y que la base no crece con las filas leídas.

### Changed

- `PLAN.md`: paso 3 de la Fase 6 hecho, con lo que quedó sin verificar.

## [5.5.0] - 2026-12-21

### Added

- `db/migraciones/002_archivos_procesados.sql`: tabla `archivos_procesados`, que anota qué archivo mensual de Datos Abiertos ya se recorrió. La clave es (`fuente`, `anio`, `mes`) y no un `periodo` de texto, porque la carga histórica recorre los meses hacia atrás y `"2026-1"` no se ordena bien como texto. Guarda el `ETag`, las filas del CSV y los registros distintos.
- `lib/archivos.ts`: `obtenerArchivo`, `registrarArchivo`, `mesesProcesados`, `revisarMes`, `debeProcesar` y `normalizarEtag`. La regla es saltarse el mes cuyo `ETag` no cambió, con dos decisiones deliberadas: los `ETag` se normalizan antes de comparar (el mismo archivo llega como `"abc"` o `W/"abc"` según el proxy, y eso no es un cambio), y ante la duda se procesa (sin registro previo o sin `ETag` con qué comparar), porque saltarse un mes por error deja un hueco silencioso en los agregados mientras que procesarlo de más solo cuesta CPU.
- La fila se escribe al terminar el mes: si la corrida se cae a la mitad no queda registro y el mes se reprocesa entero.
- Pruebas: 3 contra Postgres real (el mismo mes se actualiza y no se duplica, el mismo `ETag` salta el mes, las fuentes no se pisan, los meses salen del más nuevo al más viejo y la base rechaza una fuente inventada y el mes 13) y 2 sin base para `normalizarEtag` y `debeProcesar`.

## [5.3.0] - 2026-12-21

### Added

- `lib/datosAbiertos.ts`: lector en streaming de los archivos masivos de Datos Abiertos de ChileCompra. Descomprime el ZIP al vuelo con `zlib`, convierte de Latin-1 a UTF-8 y trae un parser de CSV incremental que respeta las comillas, los `;` dentro de un campo y los saltos de línea dentro de un campo. No escribe nada en disco y no carga el archivo en memoria: un mes de licitaciones son 19 MB de memoria y un mes de órdenes de compra, 34 MB. Sin dependencias nuevas.
- `lib/datosAbiertos.ts`: `urlMensual`, `descargarMes` (que entrega el `ETag` para saltarse los meses que no cambiaron), `abrirTabla`, `indiceColumnas`, `campo`, `numeroCampo`, `siNo` y `esAproximado`.
- `tests/datos-abiertos.test.ts`: 19 pruebas. Entre ellas, que leer los mismos bytes en trozos de 1, 2, 3, 7, 13 y 64 bytes da el mismo resultado, que es lo que demuestra que el parser es incremental de verdad.
- `PLAN.md`: lo medido contra los archivos reales. Enero de licitaciones son 118.536 filas en 3,4 s; diciembre de órdenes de compra, 304.009 filas en 8,2 s, con cero filas desalineadas en ambos. De las 104.386 órdenes de diciembre, **44.868 son Compra Ágil**, todas con código de producto y precio neto.

### Fixed

- `PLAN.md`: el histórico deja de parecer caro. Con estas velocidades son minutos de CPU, no meses.

### Changed

- `PLAN.md`: el paso 1 de la Fase 6 queda marcado como hecho, con su evidencia; el contrato de los archivos suma los formatos numéricos, la velocidad medida y cuánto rinde el filtro de Compra Ágil.
- `PLAN.md`: nueva regla de diseño. Los montos en notación científica (`1,07e+08`) son la fuente redondeando a dos o tres cifras significativas, así que los agregados tienen que declarar cuántos de sus datos son aproximados: el 2,0 % de los precios unitarios y cerca de un tercio de los montos estimados.

## [5.2.3] - 2026-12-21

### Added

- `PLAN.md`: contrato verificado de los archivos masivos de Datos Abiertos de ChileCompra (`lic-da` y `oc-da` en `transparenciachc.blob.core.windows.net`): URL por mes, un CSV por ZIP separado por `;` y codificado en Latin-1, tamaños reales (233 MB de licitaciones y ~735 MB de órdenes de compra al mes, descomprimidos), regeneración diaria del mes en curso y que el servidor ignora las peticiones `Range`.
- `PLAN.md`: las columnas que importan de los dos CSV. El de licitaciones trae una fila por línea y por oferta, con `MontoUnitarioOferta`, `RutProveedor` y `Oferta seleccionada`, o sea **las ofertas perdedoras con su precio**. El de órdenes de compra trae la bandera `EsCompraAgil` con `codigoProductoONU` y `precioNeto`.
- `PLAN.md`: regla de diseño para el volumen (unos 12 GB de CSV al año contra 500 MB del plan gratis de Supabase): la ingesta corre en el runner de Actions, guarda agregados y descarta las filas crudas; cada archivo se anota con su `ETag` para no reprocesarlo.

### Changed

- `PLAN.md`: la Fase 6 se reordena. El histórico deja de depender de la API y por lo tanto del ticket: **los pasos 1 a 6 no lo necesitan** y el ticket aparece recién en el paso 7, solo para las cotizaciones perdedoras de Compra Ágil.
- `PLAN.md`: el bloqueo principal deja de ser el ticket y pasa a ser conectar Supabase. El ticket sigue haciendo falta para lo que está abierto hoy, no para el histórico.
- `PLAN.md`: en la tabla de fuentes del panel, "a qué precio se gana" y "cuánto se pagó por cada producto" pasan a resolverse sin ticket, y "cómo paga el organismo" pasa de no tener fuente a tener una aproximación con `FormaPago` y los días entre envío y aceptación de la orden de compra.
- `PLAN.md`: el paso 1 de la Fase 3 remite al contrato ya verificado en la Fase 6.
- `PLAN.md`: nuevo riesgo registrado, el volumen de los archivos masivos.

## [5.2.2] - 2026-12-21

### Changed

- `PLAN.md`: la Fase 6 pasa a ser el panel dentro de Mercado Público para **licitaciones y Compra Ágil**, no solo Compra Ágil. El panel de licitaciones queda primero porque esos datos ya están en la base y sus tres pasos no necesitan ticket nuevo.
- `PLAN.md`: "Próximo paso" distingue lo que se puede hacer solo con Supabase conectado de lo que espera el ticket.
- `PLAN.md`: en la tabla de competencia, la debilidad de oferente.cl queda verificada en su código: su patrón de detección exige `-COT` y por eso no muestra nada en una licitación.

### Added

- `PLAN.md`: arquitectura de la extensión de oferente.cl leída de la copia instalada (versión 1.1.2): permisos reales (`alarms`, `notifications`, `storage`, sin `tabs` ni `cookies`), `host_permissions` solo sobre su propio dominio, autenticación por cookie de sesión del sitio en vez de token en la extensión, endpoints, patrón de detección y ritmo de las alarmas. Se documenta la arquitectura y los permisos; no se copia su código.
- `PLAN.md`: tres hallazgos que solo se ven en el código: que no cubre licitaciones, que sí lee la cookie `access_token_ccr` del portal aunque la ficha de la tienda lo niegue (decodifica el JWT y solo usa la hora de vencimiento, que es lo que declara su política de privacidad), y que el llenado del formulario es automático y abre pestañas en segundo plano.

## [5.2.1] - 2026-12-21

### Added

- `PLAN.md`: Fase 6, el panel de Compra Ágil dentro de Mercado Público. Incluye el análisis de oferente.cl (extensión publicada el 2026-12-15), de dónde sale cada dato de su panel según el contrato de la API v2, el cálculo de cuota que muestra que el histórico no se puede bajar entero, los dos atajos (órdenes de compra de Datos Abiertos y relleno dirigido con `q`), los ocho pasos con su verificación y lo que se deja fuera a propósito: llenar formularios en el portal.
- `PLAN.md`: oferente.cl entra a la tabla de competencia.

### Changed

- `PLAN.md`: estado al día (5.2.0 mezclado en el PR #6) y "Próximo paso" reescrito, con la Fase 6 antes que la Fase 2.

## [5.2.0] - 2026-12-21

### Added

- Directorio de organismos compradores: `/organismo` lista los que publican en Mercado Público y `/organismo/[codigo]` muestra su resumen (abiertas, total, monto estimado acumulado, última publicación) con sus licitaciones abiertas y las últimas publicadas.
- Directorio de rubros: `/rubro` lista los segmentos UNSPSC con licitaciones y `/rubro/[codigo]` muestra qué incluye el rubro y sus licitaciones.
- Buscador: filtro por organismo comprador y por fecha de cierre ("cierra hasta", contando el día completo en hora de Chile).
- Enlaces entre páginas: la ficha de una licitación lleva al organismo y al rubro de cada producto; la cabecera lleva a los dos directorios.
- Las páginas de organismo y de rubro entran al `sitemap.xml`.

### Changed

- La lista de resultados pasa a `components/ListaLicitaciones.tsx`, compartida por el buscador y las páginas de directorio.

### Security

- `.gitleaks.toml`: excepción acotada a los dos commits del sitio estático donde quedó el ticket de Mercado Público (`4810d29` y `7e0a983`). El ticket está revocado (la API responde "Ticket no válido"), el historial no se reescribe y gitleaks sigue revisando todo lo demás.

## [5.1.0] - 2026-11-17

### Added

- Nueva plataforma en Next.js 16 + React 19 + TypeScript que reemplaza el sitio estático.
- Buscador gratis y sin registro: palabra clave (español, sin distinguir tildes), región, rubro (segmento UNSPSC), monto mínimo, estado y orden. Un código exacto lleva directo a su ficha.
- Ficha indexable por licitación (`/licitacion/[codigo]`): organismo, fechas clave en hora de Chile, monto con neto e IVA referenciales, productos, adjudicación, cronómetro y alerta de cierre `.ics`.
- Base Postgres (`db/migraciones/001_inicial.sql`) e ingesta horaria (`lib/ingesta.ts`, `.github/workflows/ingesta.yml`) con presupuesto por corrida, tope diario y registro de consultas para no pasar las 10.000 del ticket.
- `sitemap.xml` con las fichas y `robots.txt` generados por la app.
- Selector de tema Sistema / Claro / Oscuro.
- CI (`.github/workflows/ci.yml`): tipos, pruebas con Postgres real y build.

### Changed

- `acerca-de` y `privacidad` pasan a rutas de Next.js; las URLs `.html` antiguas redirigen. La política de privacidad ya no menciona EmailJS.
- Las fechas de la API se interpretan en hora de Chile también en el servidor (antes dependían de la zona del navegador).

### Removed

- Sitio estático (`index.html`, `assets/`, jQuery, Bootstrap, exportación XLSX), `api/licitaciones.js` y `dev-server.js`. Quedan en el historial de git.

## [5.0.3] - 2026-11-17

### Fixed

- La Fase 0 (5.0.2) se había mezclado en la rama del plan y no en `main`: se integra ahora con el commit de AdSense (`6208e01`).
- El listado inicial de licitaciones activas también inserta los datos como texto (XSS) y calcula bien el IVA.
- `api/licitaciones.js` guarda en la CDN de Vercel las respuestas correctas (5 min el detalle, 15 min los listados), para que las visitas a la home no agoten la cuota diaria de 10.000 consultas del ticket.

## [5.0.2] - 2026-11-17

### Added

- Alertas de cierre como evento de calendario (`.ics`) con recordatorios de 1, 24, 48 y 72 horas, que funcionan aunque se cierre la pestaña.
- `AGENTS.md`, `CLAUDE.md` y `.github/` (Dependabot y workflows de changelog, etiqueta, zizmor y gitleaks).

### Changed

- "Avisar Resultado" pasa a "Resultado de Adjudicación": muestra en pantalla todos los ítems adjudicados en vez de enviarlos por correo.
- `.gitignore` según la plantilla común, más `.vercel/`.

### Fixed

- Cálculo de IVA: el neto ahora es `total / 1,19` (antes `total - total × 0,19`).
- El enlace "Ver en Mercado Público" usa HTTPS y codifica el código ingresado.

### Removed

- Bloqueo del clic derecho.
- EmailJS y los campos de correo y WhatsApp de las alertas.

### Security

- Se elimina EmailJS del navegador: su clave pública permitía usar la cuenta para enviar correos a cualquier dirección.
- Los datos de la API se insertan como texto y no como HTML, para evitar XSS.

## [5.0.1] - 2026-11-17

### Added

- `PLAN.md`: análisis de la competencia (6 plataformas de licitaciones), diagnóstico del sitio actual y hoja de ruta por fases para convertir Mercado Eficiente en una plataforma gratuita.
- `CHANGELOG.md`.

[5.12.0]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.11.0...v5.12.0
[5.11.0]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.10.0...v5.11.0
[5.6.0]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.5.0...v5.6.0
[5.5.0]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.4.0...v5.5.0
[5.3.0]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.2.3...v5.3.0
[5.9.0]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.8.0...v5.9.0
[5.2.3]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.2.2...v5.2.3
[5.2.2]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.2.1...v5.2.2
[5.2.1]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.2.0...v5.2.1
[5.2.0]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.1.0...v5.2.0
[5.1.0]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.0.3...v5.1.0
[5.0.3]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.0.2...v5.0.3
[5.0.2]: https://github.com/dannlebeau/mercadoeficiente/compare/v5.0.1...v5.0.2
[5.0.1]: https://github.com/dannlebeau/mercadoeficiente/releases/tag/v5.0.1
