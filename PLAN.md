# PLAN — Mercado Eficiente como plataforma gratuita de licitaciones

Objetivo: que Mercado Eficiente sea **la** plataforma de acceso gratuito a licitaciones y compras públicas de Chile, cubriendo lo que hoy la competencia cobra. Sustento: anuncios (AdSense) sobre tráfico orgánico, sin muros de pago.

Estado (2026-12-21):
- **Fase 0** hecha (5.0.2) y en `main` desde 5.0.3 (PR #3, mezclado el 2026-12-22). Pendiente manual: rotar el ticket y borrar EmailJS (paso 6).
- **Fase 6 empezada:** el lector de Datos Abiertos (`lib/datosAbiertos.ts`) está hecho y verificado contra los archivos reales en 5.3.0, y el registro de meses procesados (`lib/archivos.ts` + `archivos_procesados`) en 5.5.0. El paso 3, los agregados de licitaciones, está en 5.6.0; el paso 4, las órdenes de compra de Compra Ágil, en 5.8.0; sigue el paso 5.
- **Fase 1** en `main` desde 5.1.0 (PR #4) y 5.2.0 (PR #6, mezclado el 2026-12-22): pasos 1-5 y 7 hechos y probados en CI, con el directorio `/organismo` y `/rubro` y los filtros por organismo y fecha de cierre. Falta conectar Supabase (ver "Puesta en marcha" en la Fase 1) y Compra Ágil (paso 6).
- **El ticket filtrado está revocado (verificado el 2026-12-21).** El ticket que está en el `.env` local es el mismo que quedó en el historial público y ya no sirve: `licitaciones.json` responde `{"Codigo":203,"Mensaje":"Ticket no válido."}` y `api2.mercadopublico.cl` responde 401. Por eso `gitleaks` pasa a tener una excepción acotada a esos dos commits (`.gitleaks.toml`), en vez de reescribir el historial.
- **Bloqueo principal: ya no es el ticket, es Supabase.** El ticket sigue haciendo falta para la ingesta en vivo de lo que está abierto (es la única fuente que entrega una licitación el mismo día que se publica), y hay que pedirlo en https://www.chilecompra.cl/api/ ("Pide tu ticket", con Clave Única) y guardarlo en los secretos de Vercel y de GitHub. Pero **el histórico completo, con ofertas y precios, está en Datos Abiertos y no necesita ticket** (ver Fase 6), así que lo que de verdad frena todo es que no hay base de datos conectada.
- Los PR los mezcla el dueño del repo; el agente nunca los mezcla.

Cada fase se hace en su propia rama + PR.

---

## 1. Competencia (análisis del 2026-11-17, solo páginas públicas; oferente.cl revisado el 2026-12-21)

| Sitio | Gratis | Pago | Fuerte en | Débil en |
|---|---|---|---|---|
| ganalafacil.cl | Sí: 1 usuario, correo diario, WhatsApp mar/jue | 0,3 UF/mes + IVA | Alertas WhatsApp, precio | Sin IA ni análisis |
| licitacionesdechile.cl | Sí: búsqueda normal, sin alertas | $29.990/mes ($24.990 anual) | IA semántica, chat con documentos, app iOS, revisa cada 10 min | Sin Android ni WhatsApp |
| todolicitaciones.cl | Sí: buscador, sin alertas | $20.000/mes | Adjudicados, historial de precios, Plan Anual de Compras | Solo correo, sin términos publicados |
| ialicitaciones.com | No (prueba 7-14 días) | 29/99/299 €/mes | IA: memorias técnicas, % de baja estimado | Plataforma española, cobra en EUR |
| licitamos.cl | No | UF 1,5 / 2,5 / 5,5 + IVA | Gestión de equipo: etapas, bóveda, calendario .ics, win rate | Sin IA, sin plan gratis |
| senegocia.com | — | A cotizar | Licitaciones **privadas** del lado comprador | No compite: no busca licitaciones públicas |
| oferente.cl | Sí, todo (pide cuenta: correo + RUT) | Hoy nada; avisa si cambia | Panel dentro de Mercado Público: a qué precio se gana cada Compra Ágil | **No cubre licitaciones**, solo Compra Ágil; pide cuenta; 11 usuarios (ficha del 2026-12-15) |

**Conclusiones**
- Todos usan la misma fuente: datos públicos de Mercado Público. La ventaja de ellos es el procesamiento, no el dato.
- Lo que cobran: **alertas**, **análisis de adjudicaciones y precios**, **IA**, **gestión/seguimiento**.
- Nadie junta alertas multicanal + análisis de precios + IA. Y nadie es gratis completo.
- Oportunidad SEO: una página indexable por licitación, organismo y rubro atrae tráfico orgánico, que es lo que paga los anuncios.
- Fuera de alcance: licitaciones privadas (Senegocia) y redacción de propuestas con IA a escala (costo alto por usuario).

Limitación: el análisis salió de resúmenes de WebFetch; precios y funciones pueden haber cambiado. Verificar antes de citarlos públicamente.

## 2. Estado actual del repo (diagnóstico)

Sitio estático (HTML + Bootstrap 4 + jQuery) y un proxy en Vercel (`api/licitaciones.js`) que solo busca **por código exacto**.

Problemas encontrados:
1. **Seguridad — EmailJS como relay abierto:** la public key, el servicio y la plantilla están en `assets/js/main.js` y `to_email` lo elige el navegador. Cualquiera puede mandar correos a cualquier dirección usando tu cuenta (spam, bloqueo de la cuenta).
2. **Seguridad — XSS:** `mostrarOfertas` inserta `oferta.Nombre` con `insertAdjacentHTML` sin escapar.
3. **Bug — IVA mal calculado:** usa `neto = total - total*0,19`; lo correcto es `neto = total / 1,19`, `iva = total - neto`.
4. **Alertas falsas:** las de cierre usan `setTimeout`; solo funcionan con la pestaña abierta.
5. Sin búsqueda por palabra, región, rubro ni estado: hay que saber el código.
6. Sin selector de tema Sistema/Claro/Oscuro (convención común).
7. Bloqueo de clic derecho **total**: no protege nada y molesta (rompe "abrir en otra pestaña", copiar el enlace y pegar en los campos). Repuesto en 5.4.0, pero acotado: ver la Fase 0, paso 5.
8. Falta la base del repo: `CHANGELOG.md`, `AGENTS.md`/`CLAUDE.md`, `.github/` (changelog, tag, zizmor, gitleaks, Dependabot).

## 3. Arquitectura propuesta

| Pieza | Elección | Por qué |
|---|---|---|
| Front | **Next.js (React) + TypeScript** en Vercel | Lo pediste en React; Next.js renderiza en servidor, así Google indexa cada licitación (SEO = tráfico = anuncios). Ya estás en Vercel. |
| Datos | **Supabase (Postgres)** | Ya lo usas en Mappin. Búsqueda full-text en español (`tsvector`) + `pg_trgm`; luego `pgvector` para IA. |
| Ingesta | **GitHub Actions cron** (cada 30-60 min) con un script Node | Gratis, en Linux, con logs. El Cron de Vercel Hobby es solo diario. |
| Correo | Resend (u otro con capa gratis), enviado **desde el servidor** | Elimina el relay de EmailJS. |
| Canales extra | Bot de Telegram + Web Push (PWA) | Gratis. WhatsApp cobra por mensaje: solo si hay financiamiento. |

**Restricción clave — cuota de la API.** El ticket de Mercado Público tiene límite diario de consultas (documentado en ~10.000/día; **verificar**). `licitaciones.json?fecha=` trae la lista con pocos campos y el detalle exige 1 consulta por código. Con ~3.000 publicaciones/día y ~8.000 abiertas no alcanza para refrescar todo cada hora. Estrategia:
- Lista diaria por fecha y estado → detalle solo de lo nuevo.
- Re-consultar abiertas por prioridad (cierre próximo, con usuarios siguiéndolas).
- Historia y adjudicaciones desde **Datos Abiertos de ChileCompra** (descargas masivas), no desde la API.

## 4. Hoja de ruta

Cada paso dice **cómo se demuestra** que funciona.

### Fase 0 — Ordenar la casa y cerrar riesgos (sitio actual, sin migrar)
1. Agregar base del repo desde `dotfiles/templates/` (`CHANGELOG.md`, `AGENTS.md`, `CLAUDE.md`, `.github/`). → El PR muestra los checks changelog, zizmor y gitleaks en verde.
2. Quitar EmailJS del navegador. **Cambio de enfoque:** en vez de un endpoint de correo (un relay con límite por IP en serverless sigue siendo abusable), las alertas de cierre se descargan como `.ics` con recordatorios y el resultado de adjudicación se muestra en pantalla. El correo real llega en la Fase 2 con cuentas. → `grep emailjs` vacío en `index.html` y `assets/`. ✅
3. Escapar datos de la API (`textContent` en vez de HTML). → Prueba en Node con `Nombre = <img onerror>`: queda como texto en la celda. ✅
4. Corregir IVA. → Total $119.000 da neto $100.000 e IVA $19.000 (prueba en Node). ✅
5. Quitar bloqueo de clic derecho. ✅ **Repuesto en 5.4.0 por pedido del dueño del repo y por la convención común de `AGENTS.md` ("toda web bloquea el menú contextual"), pero acotado:** sigue disponible sobre enlaces con destino y campos de texto, de modo que no rompe "abrir en otra pestaña", copiar el enlace, pegar ni el corrector. La decisión que sigue en pie es la otra mitad de la frase: **no protege nada**, así que en el cliente no va ningún secreto. → `tests/unidad.test.ts`: el menú se respeta sobre `a[href]`, `input`, `textarea`, `select` y `contenteditable`, y se bloquea en el resto, incluido el caso en que el objetivo del evento no sabe responder `closest`. ✅
6. **Manual (dueño del repo):** rotar el ticket de ChileCompra, que está en el historial público de git (commit `4810d29`), y regenerar las claves de EmailJS (o borrar el servicio). → El ticket nuevo solo está en Vercel; el viejo devuelve error en la API. ✅ El viejo ya está revocado (verificado el 2026-12-21: `Codigo 203, Ticket no válido`). ❌ Falta pedir el ticket nuevo y cargarlo en Vercel, en los secretos de GitHub y en el `.env` local. EmailJS: sin verificar.
7. Pendiente de verificar en navegador real: buscar una licitación en producción (preview de Vercel), descargar el `.ics` e importarlo en Google Calendar.

### Fase 1 — Nueva plataforma: buscador abierto
1. Proyecto Next.js 16 + TS (npm, no pnpm: ya estaba instalado), con selector de tema Sistema/Claro/Oscuro. → `npm run build` y `typecheck` en CI. ✅ (Falta probar en navegador que el tema persista al recargar.)
2. Esquema: `licitaciones` (con `tsvector` en español sin tildes), `items` (rubro = segmento UNSPSC), `consultas_api`. `organismos`, `proveedores` y `adjudicaciones` separadas quedan para la Fase 3. → Migración aplicada en una base vacía en CI. ✅
3. Ingesta (`lib/ingesta.ts`, cron cada hora) idempotente, con presupuesto por corrida (300), tope diario propio (8.000 de 10.000) y corte ante 429/5xx. → `tests/db.test.ts`: dos corridas no duplican, la tercera gasta 1 consulta, respeta presupuesto y tope. ✅
4. Buscador sin registro: palabra (sin tildes), región, rubro, organismo, monto, fecha de cierre, estado y orden; un código exacto lleva a su ficha. → Test: "aseo" + Región del Biobío devuelve solo la abierta; el filtro por organismo devuelve solo la del organismo 7001; "cierra hasta" deja la que cierra en 7 días y no la de 14. ✅
5. Ficha SEO `/licitacion/[codigo]` (base o, si no está, API en vivo con caché de 15 min), `sitemap.xml` con hasta 45.000 fichas, `robots.txt`. → Prueba local con API falsa: 200, título y canonical, `<script>` del nombre escapado, 3 visitas = 1 consulta, código inexistente o inválido = 404. ✅ `/organismo`, `/organismo/[codigo]`, `/rubro` y `/rubro/[codigo]`, con sus conteos y enlaces desde la ficha, en el sitemap. → Pruebas de base en CI (fichas y listados) y, sin base, las rutas responden 200 los índices y 404 las fichas. ✅ Lighthouse y Search Console: pendientes (necesitan el preview con datos).
6. Interfaz nueva (5.4.0). Regla de diseño: **el verde es el acento, no el fondo**; las superficies son neutras y el color aparece donde significa algo (la acción principal, el foco y el estado de una licitación). Cabecera fija y translúcida, encabezado destacado en la portada, buscador con el campo principal más grande, tarjetas con elevación, estado de la licitación coloreado por etapa y tablas con encabezado fijo. Los estilos en línea repartidos por las páginas pasaron a clases utilitarias, porque el mismo "texto chico y suave" aparecía con tres tamaños distintos. → Verificado: `npm run build` y `npm run typecheck` limpios, 28 pruebas en verde, CSS con llaves balanceadas y sin variables usadas sin definir, ninguna clase de los `.tsx` sin estilo, las rutas `/`, `/acerca-de`, `/privacidad`, `/organismo` y `/rubro` responden 200 contra `npm start` y el `contextmenu` viaja en el bundle del cliente. ❌ **No verificado en un navegador real** (esta sesión no tiene uno): falta mirar el tema claro, el oscuro y el móvil, y confirmar que el tema persiste al recargar.
7. Compra Ágil: **contrato confirmado el 2026-12-21** en la "Guía de Uso API Compra Ágil v2", versión 3.0 de mayo 2026 (PDF enlazado desde https://www.chilecompra.gob.cl/api/). Es una API distinta de la de licitaciones, no una sección de la misma:

   | Qué | Cómo |
   |---|---|
   | URL base | `https://api2.mercadopublico.cl` |
   | Endpoints | `GET /v2/compra-agil` (listado paginado) y `GET /v2/compra-agil/{codigo}` (detalle) |
   | Autenticación | Header `ticket: <ticket>`. **No va en la query string.** Sin él, 401 |
   | Cuota | Diaria por ticket, según el tipo de ticket (la guía no da el número); al agotarla, 429 con `Retry-After`. El contador se reinicia por día calendario |
   | Sincronización | `ttl_cambio_ms` (cambios en los últimos X ms) **o** `cambio_desde`/`cambio_hasta` (ISO-8601, excluyentes entre sí) |
   | Otros filtros | `publicado_desde`/`publicado_hasta`, `estado` (`publicada`, `cerrada`, `desierta`, `cancelada`, `proveedor_seleccionado`, `oc_emitida`; admite coma), `region` (1 a 16, admite coma), `id` **o** `q` (excluyentes) |
   | Paginación | `tamano_pagina` (por defecto 15, máximo 50) y `numero_pagina` (desde 1); la respuesta trae `payload.paginacion.total_paginas` y `total_resultados` |
   | Orden | `ordenar_por=FechaUltimaModificacion` (por defecto) o `FechaPublicacion` |
   | Respuesta | `{"success":"OK","trace":null,"payload":{...},"errors":null}`; el listado va en `payload.items[]` |
   | Campos del listado | `codigo` (ej. `1057539-228-COT26`), `nombre`, `estado.codigo`/`glosa`, `convocatoria.estado_convocatoria` (1 = primer llamado, 2 = segundo), `fechas.fecha_publicacion`/`fecha_cierre`/`fecha_ultimo_cambio`, `montos.monto_disponible_clp`, `institucion.organismo_comprador`/`rut`/`region`/`nombre_region`, `resumen.total_ofertas_recibidas` |
   | Campos del detalle | Lo anterior más `descripcion`, `entrega`, `presupuesto`, `productos_solicitados[]`, `proveedores_cotizando[]` (con `valor_neto`, `monto_total`, `productos_cotizados[]`) y `orden_compra.id_orden_compra` |

   Limitaciones que advierte la propia guía: **no existe filtro por organismo** (hay que filtrar por `region` y después por `institucion.rut` en nuestra base); el estado `oc_emitida` no aparece en la práctica (la OC se detecta con `orden_compra.id_orden_compra`); y varios campos de `proveedores_cotizando[]` están documentados pero no confirmados en la respuesta real.

   → **Probado el 2026-12-21 con el ticket del `.env`: responde 401 ("El ticket no existe, es inválido o no tiene permisos"), porque ese ticket está revocado.** Antes de implementar hay que tener el ticket nuevo y confirmar si sirve para api2 o si Compra Ágil exige uno aparte.

   Implementación propuesta (cuando haya ticket): tabla propia `compras_agiles` (el modelo no calza con `licitaciones`: hay cotizaciones y llamados, no ofertas), ingesta incremental con `cambio_desde`/`cambio_hasta` desde la última corrida (barata: 1 consulta por página de 50), su propio contador en `consultas_api` porque la cuota es de otra API, y sección `/compra-agil` con buscador y ficha, enlazada desde el buscador de licitaciones.
8. `privacidad`, `acerca-de`, `ads.txt` y AdSense migrados; `/index.html`, `/acerca-de.html` y `/privacidad.html` redirigen con 308. → Comprobado con `next start`. ✅

**Puesta en marcha (manual, dueño del repo):**
1. Crear el proyecto en supabase.com (región São Paulo, plan gratis).
2. Vercel → Settings → Environment Variables: `DATABASE_URL` = pooler en modo transacción (puerto 6543), para Preview y Production.
3. GitHub → Settings → Secrets → Actions: `DATABASE_URL` (conexión directa o pooler en modo sesión, puerto 5432) y `MP_API_TICKET`.
4. Actions → Ingesta → Run workflow (crea las tablas y trae la primera tanda). Con 300 consultas por hora, el detalle de todas las activas tarda ~1 día.

**Datos de la API confirmados** (https://www.chilecompra.cl/api/): 10.000 consultas diarias por ticket, monitoreo por IP, descargas masivas recomendadas de 22:00 a 07:00, y quien republique debe citar como fuente a la Dirección ChileCompra (ya está en el pie y en cada ficha). Sin confirmar: los campos exactos del listado `estado=activas` (la ingesta solo depende de `CodigoExterno`).

### Fase 2 — Alertas reales y seguimiento (lo que más cobran)
1. Cuenta con login por enlace al correo (Supabase Auth), sin contraseña. → Registro, logout y re-login funcionan; doble clic en "enviar enlace" no crea dos cuentas.
2. Búsquedas guardadas → resumen diario por correo, sin límite de alertas. → Test con una búsqueda guardada y licitación de prueba: llega 1 correo, no 2.
3. Avisos de cierre (72/48/24/1 h) y de cambio de estado (adjudicada, desierta, segundo llamado, extensión de plazo). → Test con fechas simuladas.
4. Favoritos, notas y exportación del calendario `.ics`. → El `.ics` abre en Google Calendar.
5. Telegram y Web Push. → Mensaje de prueba recibido en ambos.

### Fase 3 — Inteligencia de mercado gratis
1. Carga histórica desde Datos Abiertos (licitaciones + órdenes de compra). **El contrato de esos archivos quedó verificado el 2026-12-21 y está en la Fase 6**, que es donde se implementa el lector; aquí queda lo que se construye encima. → Conteos por mes cuadran con los publicados por ChileCompra (±1%).
2. Ficha de organismo: cuánto compra, qué, a quién. Ficha de proveedor: qué gana, dónde, win rate. → Comparar 3 casos a mano contra mercadopublico.cl.
3. Historial de precios por producto (UNSPSC) desde órdenes de compra. → Gráfico de un producto común (resma de papel) con valores verificables.
4. Plan Anual de Compras por organismo, si la fuente lo permite. → Fuente confirmada en este PLAN.

### Fase 4 — IA con costo controlado
1. Búsqueda semántica con `pgvector` (embeddings calculados una vez por licitación en la ingesta). → "hago mantención de áreas verdes" encuentra licitaciones de "jardinería" y "paisajismo".
2. Resumen de bases bajo demanda, cacheado por licitación (se paga una vez, lo ven todos). → Costo por resumen registrado; límite diario global.

### Fase 5 — Sostenibilidad
- AdSense en páginas de alto tráfico, sin tapar el contenido; botón de aporte voluntario.
- Página "Transparencia" con costos reales mensuales.
- API pública propia (con límite) para que otros construyan encima: refuerza la misión.

### Fase 6 — Panel dentro de Mercado Público: licitaciones y Compra Ágil

La idea: que al abrir **cualquier** licitación o Compra Ágil en mercadopublico.cl aparezca ahí mismo lo que Mercado Eficiente sabe de ella, sin cuenta y sin salir de la página. `oferente.cl` hace esto **solo para Compra Ágil**; cubrir también las licitaciones es la diferencia, y es la parte barata, porque esos datos ya están en nuestra base.

**Cómo está hecha la extensión de oferente** (leída de la copia instalada, versión 1.1.2 del 2026-12-15; se mira la arquitectura y los permisos, no se copia su código):

| Qué | Cómo |
|---|---|
| Tamaño | 98 KB en disco, 4 archivos de código, sin framework: `background.js` (125 líneas), `content.js` (551), `ofertas.js` (166), `popup.js` (80) |
| Permisos | `alarms`, `notifications`, `storage`. **Sin `tabs`, sin `cookies`, sin `scripting`** |
| `host_permissions` | Solo `https://oferente.cl/*`. **Ninguno sobre mercadopublico.cl**: le basta el `content_script` |
| Inyección | `content.js` en `https://*.mercadopublico.cl/*` (`all_frames`) y `ofertas.js` solo en `https://compra-agil.mercadopublico.cl/*` |
| Autenticación | No hay token en la extensión: todo va a `https://oferente.cl/extension/*` con `credentials: "include"`, o sea la cookie de sesión del propio sitio. `externally_connectable` desde `https://oferente.cl/*` para enlazar la cuenta |
| Endpoints | `/extension/estado`, `/extension/compras/{codigo}`, `/extension/ofertas`, `/extension/ofertas/{codigo}` |
| Detección | `/\b\d{2,9}-\d{1,6}-COT\d{2}\b/` sobre la URL y, si ahí no está, sobre el texto de la página; `setInterval` de 1,5 s para seguir la navegación del portal |
| Alertas | `chrome.alarms` cada 1 minuto con sesión de Mercado Público viva y cada 10 sin ella, y `chrome.notifications` cuando aparece algo nuevo |

Tres cosas que solo se ven en el código:

- **Solo entiende Compra Ágil.** El patrón exige `-COT##`, así que en una licitación (`-LE##`, `-LP##`, `-LR##`…) el panel no aparece. Nuestro `PATRON_CODIGO` ya cubre las dos familias.
- **Sí lee la cookie de sesión del portal**, `access_token_ccr`, aunque la ficha de la tienda diga que no. Lo que hace con ella es acotado y su propio comentario lo dice: decodifica el JWT, se queda con `exp` y manda solo esa hora de vencimiento; el token no sale de la página. Es más honesto de lo que parecía desde afuera, pero la ficha está mal redactada.
- **El llenado del formulario existe y es automático.** `ofertas.js` está marcado en el código como experimento, actúa en `/resumen-cotizacion/{codigo}` y nunca aprieta enviar ni marca la declaración jurada; pero `background.js` **abre pestañas en segundo plano** con el formulario cuando hay una oferta lista. Esa es la parte que no replicamos.

**La autenticación por cookie del propio sitio es lo mejor de su diseño y conviene copiarla** (el patrón, no el código): la extensión no guarda secretos, no pide `host_permissions` sobre el portal y el sitio decide qué responde. En nuestro caso, además, el panel de licitaciones no necesita sesión de ninguna clase, porque todo es público.

**De dónde sale cada dato**, cruzado con el contrato de la API Compra Ágil v2 (paso 6 de la Fase 1):

| Lo que muestra | Fuente | ¿Lo tenemos? |
|---|---|---|
| Licitación: organismo, montos, fechas, ítems, estado | Nuestra tabla `licitaciones` + `items` | **Sí, hoy.** Es la ficha que ya existe |
| Licitación: cuánto compra este organismo, a quién, con qué frecuencia | Agregados de `/organismo/[codigo]`, ya escritos | **Sí, hoy** |
| Licitación: a qué precio se gana (rango) | `MontoUnitarioOferta` de **todas** las ofertas, ganadoras y perdedoras | **Sí**, desde Datos Abiertos y sin ticket |
| Compra Ágil: a qué precio se gana (rango) | El precio pagado sale de las OC; las cotizaciones perdedoras, de `proveedores_cotizando[]` | Parcial sin ticket, completo con él |
| Compra Ágil: cuánto se pagó por cada producto | `codigoProductoONU` + `precioNeto` de las OC con `EsCompraAgil = Si` | **Sí**, desde Datos Abiertos y sin ticket |
| Quién ganó compras parecidas y a cuánto | Lo mismo, agrupado por producto y organismo | Sí |
| Cómo compra ese organismo (% del presupuesto que adjudica, si gana la más barata, días hasta la OC) | Agregados por `institucion.rut` sobre las cerradas | Sí |
| Probabilidad de ganar | Histórico cruzado con el RUT del proveedor | Sí, pero exige que el usuario diga su RUT |
| Ojo con / checklist (visita a terreno, muestras, experiencia) | `FechaVisitaTerreno`, `CriteriosEvaluacion` y reglas de texto sobre la descripción | **Sí**, desde Datos Abiertos |
| Ojo con / checklist (visita a terreno, muestras, experiencia) | Reglas de texto sobre `descripcion` y `presupuesto` | Sí, hay que escribir las reglas |
| Si puedes cotizar (habilidad, inscripción) | Registro de Proveedores | **No.** Otra fuente |
| Cómo paga el organismo (días de pago) | `FormaPago` y los días entre `FechaEnvio` y `FechaAceptacion` de sus OC | **Sí**, aproximado, desde Datos Abiertos |

**El histórico no sale de la API: sale de Datos Abiertos, y es mejor de lo que esperábamos.** Verificado el 2026-12-21 contra https://datos-abiertos.chilecompra.cl/ y sus archivos en `transparenciachc.blob.core.windows.net`. Esto reemplaza al análisis de cuota que antes mandaba en esta fase: para el histórico **no se necesita ticket**.

| Qué | Cómo |
|---|---|
| Licitaciones | `https://transparenciachc.blob.core.windows.net/lic-da/{año}-{mes}.zip` |
| Órdenes de compra | `https://transparenciachc.blob.core.windows.net/oc-da/{año}-{mes}.zip` |
| Periodo | Un archivo por mes, de 1 a 12; el 13 da 404 |
| Contenido | Un solo CSV por ZIP, separado por `;`, con campos entre comillas y **codificado en Latin-1**, no UTF-8 |
| Tamaño | Licitaciones: ~14 MB comprimido, **233 MB de CSV** por mes. Órdenes de compra: ~66-110 MB comprimido, **515 MB de CSV** para los 21 días de diciembre de 2026 (unos 735 MB al mes) |
| Actualización | El mes en curso se regenera a diario (el CSV de `oc-da/2026-12.zip` estaba fechado a las 07:16 del mismo día). Los meses viejos también cambian de fecha, así que hay que mirar `ETag` y `Last-Modified` para no reprocesar |
| Rangos HTTP | **No sirven**: el servidor ignora `Range` y responde 200 con el archivo completo. No se puede leer solo la cola del ZIP |
| Números | Separador decimal **siempre coma**, nunca separador de miles (comprobado sobre 150.000 filas de los dos CSV). Pero parte de los montos viene en **notación científica con coma** (`1,07e+08`), que es la fuente redondeando a dos o tres cifras significativas: el monto exacto se perdió en el origen |
| Velocidad medida | Un mes de licitaciones (118.536 filas) en **3,4 s con 19 MB** de memoria; un mes de órdenes de compra (304.009 filas) en **8,2 s con 34 MB**. El histórico completo son minutos de CPU, no meses |
| Rendimiento del filtro | En los 21 días de diciembre de 2026: 104.386 órdenes de compra, de las cuales **44.868 son Compra Ágil** (135.795 líneas), **todas** con código de producto UNSPSC y precio neto, sobre 7.916 productos distintos |

**Lo que trae el CSV de licitaciones** (110 columnas): además de todo lo de la ficha, una fila **por línea de producto y por oferta**, con `NumeroOferentes`, `RutProveedor`, `NombreProveedor`, `MontoUnitarioOferta`, `Valor Total Ofertado`, `CantidadAdjudicada`, `MontoLineaAdjudica` y `Oferta seleccionada`. Es decir: **las ofertas perdedoras con su precio unitario**, que es justo lo que arma el "a qué precio se gana". También `CriteriosEvaluacion`, `FechaVisitaTerreno`, `CantidadReclamos` y `CodigoProductoONU`, que cubren el "ojo con" y el checklist.

**Lo que trae el CSV de órdenes de compra** (79 columnas): una fila por línea de la OC, con la bandera **`EsCompraAgil`** (`Si`/`No`/`NA`), `codigoProductoONU`, `cantidad`, `precioNeto`, `totalLineaNeto`, `NombreProveedor`, `FormaPago`, `TipoDespacho`, `PromedioCalificacion` y `CodigoLicitacion`, que amarra la OC con su licitación. Las OC de Compra Ágil llevan código `…-PC26`, distinto del `…-COT26` del proceso.

Consecuencia: **el 90 % del panel sale de estos archivos y sin ticket.** Para licitaciones queda completo, ofertas perdedoras incluidas. Para Compra Ágil queda el ganador y el precio pagado por producto; lo único que sigue exigiendo la API v2 son las **cotizaciones perdedoras** de Compra Ágil, que afinan el rango pero no son imprescindibles para abrir.

**El cuello de botella ya no es la cuota: es el almacenamiento.** Son del orden de 1 GB de CSV al mes entre los dos archivos, unos 12 GB al año, contra los 500 MB del plan gratis de Supabase. La regla de diseño que sale de ahí: **las filas crudas no se guardan.** La ingesta transforma y descarta.

1. Corre en GitHub Actions, no en el PC de nadie. Y no hace falta ni disco: el lector descomprime desde la respuesta HTTP en streaming, con 19 a 34 MB de memoria. **Nada se escribe en el equipo del dueño ni en el runner.**
2. En Postgres solo quedan dos cosas: las licitaciones y compras **vigentes** (lo que el buscador ya guarda hoy) y **agregados** por `codigoProductoONU` × organismo × mes (cuántas observaciones, precio unitario mediano y sus cuartiles, cuántos proveedores, qué porcentaje del presupuesto se adjudicó). Un agregado pesa bytes; la fila cruda pesa kilobytes.
3. Cada archivo procesado se anota con su `ETag`, para saltarse los meses que no cambiaron.
4. El CSV se lee con un parser que respeta las comillas: hay `;` dentro de las descripciones, y partir por `;` desalinea las columnas. Comprobado: al partir a la bruta, aparecen códigos de licitación en la columna de `EsCompraAgil`.
5. Los montos que vienen en notación científica se cuentan aparte: la fuente los redondeó a dos o tres cifras significativas, así que entran al agregado pero el agregado declara cuántos de sus datos son aproximados. Son el 2,0 % de los precios unitarios de las ofertas y cerca de un tercio de los montos estimados.

**Pasos.** Los seis primeros **no necesitan ticket**: solo Supabase conectado. El ticket aparece recién en el paso 7 y para una sola cosa.

1. `lib/datosAbiertos.ts`: lector en streaming (descomprime el ZIP al vuelo con `zlib`, parser de CSV incremental que respeta comillas y saltos de línea dentro de un campo, convierte de Latin-1 a UTF-8) que entrega filas sin cargar nada en memoria ni escribir en disco. Entrega `string[]` y no objetos, porque son millones de filas y 110 claves por fila no se justifican. → **Hecho y verificado (5.3.0).** 19 pruebas: `;` dentro de comillas, tildes en Latin-1, comillas dobles, salto de línea dentro de un campo, CRLF, última fila sin salto, ZIP sin comprimir, ZIP con tamaños en cero y directorio central al final, archivo que no es ZIP, formatos numéricos y `ETag`. La prueba que más vale: **leer los mismos bytes en trozos de 1, 2, 3, 7, 13 y 64 bytes da exactamente el mismo resultado**, que es lo que demuestra que el parser es de verdad incremental. Contra los archivos reales: enero de licitaciones son 118.536 filas y 7.198 licitaciones en **3,4 s con 19 MB** de memoria; diciembre de órdenes de compra son 304.009 filas y 104.386 órdenes en **8,2 s con 34 MB**; **cero filas desalineadas** en los dos.
2. Tabla `archivos_procesados` y la regla de saltarse el mes cuyo `ETag` no cambió. ✅ (5.5.0) La clave es (`fuente`, `anio`, `mes`) y no un `periodo` de texto, porque la carga histórica del paso 5 recorre los meses hacia atrás y `"2026-1"` no se ordena bien como texto. Guarda `etag`, `filas` (líneas del CSV) y `registros` (licitaciones u órdenes distintas). La fila se escribe **al terminar** el mes: si la corrida se cae a la mitad no queda registro y el mes se reprocesa entero, que es lo correcto porque los agregados se recalculan. `debeProcesar()` es conservadora a propósito: sin registro previo, o sin `ETag` con qué comparar, procesa; saltarse un mes por error deja un hueco silencioso en los agregados, mientras que procesarlo de más solo cuesta CPU. Los `ETag` se normalizan antes de comparar, porque el mismo archivo llega como `"abc"` o como `W/"abc"` según el proxy que responda, y eso no es un cambio. → `tests/db.test.ts`: registrar el mismo mes dos veces actualiza la fila y no agrega otra; el mismo `ETag` (también en su forma débil) hace que no se procese; uno distinto sí; sin `ETag` se procesa; las fuentes no se pisan; los meses salen del más nuevo al más viejo; y la base rechaza una fuente inventada y el mes 13. `tests/unidad.test.ts`: `normalizarEtag` y `debeProcesar` sin base. ✅
3. Agregados de licitaciones: por `CodigoProductoONU` × organismo × mes, el precio unitario mediano con sus cuartiles, cuántas ofertas y cuántos proveedores, y qué porcentaje del presupuesto se adjudicó; además el `win rate` por `RutProveedor`. Se guardan los agregados, **no las filas**. → Test con datos de prueba: las medianas cuadran a mano y la base no crece con el número de filas leídas. ✅ (5.6.0) `lib/agregadosLicitaciones.ts` + migración 003, probado a mano y contra Postgres real. **Sin verificar:** los nombres de columna de código de licitación, organismo (`CodigoOrganismo`) y presupuesto (`MontoEstimado`) no están en este PLAN ni se probaron contra un encabezado real (no se descargó el archivo); `COLUMNAS` acepta alternativas y falla con mensaje claro si no encuentra una. Revisar contra el CSV real antes de la carga histórica. El mes del agregado es el del archivo, y el % adjudicado es lo adjudicado en el grupo sobre el presupuesto de sus licitaciones (aproximación: el presupuesto es de toda la licitación, no del producto).
4. Lo mismo para órdenes de compra, filtrando `EsCompraAgil = Si`, con el precio pagado por producto y los días entre `FechaEnvio` y `FechaAceptacion` como indicador de cómo paga el organismo. → Test equivalente; un mes real procesado en el runner termina dentro del límite de tiempo de Actions.
5. Workflow de carga histórica, que recorre los meses hacia atrás desde el actual y se detiene cuando se acaba el tiempo, para retomar en la corrida siguiente. → Dos corridas parciales dejan el mismo resultado que una completa.
6. `GET /api/panel/[codigo]` y la extensión Manifest V3: `content_script` en `https://*.mercadopublico.cl/*`, `host_permissions` solo sobre `mercadoeficiente.cl`, sin `cookies` ni `scripting`, panel en un `shadow DOM`, código detectado con `PATRON_CODIGO`, que ya cubre licitaciones y Compra Ágil. → Cargada descomprimida en Brave y en Chrome sobre una licitación real, muestra los mismos números que `/licitacion/[codigo]`; un código inválido no pinta nada. **Hecho en 5.10.0 y 5.12.0:** endpoint y extensión leen la ficha y, desde 5.12.0, el precio ofertado en licitaciones de cada producto (un grupo por producto, con su n, mínimo 5 ofertas). Faltan los precios pagados en Compra Ágil (`agregados_ordenes`) y el rango de licitaciones del mismo organismo en el panel. Sin verificar: la carga en Chrome/Brave sobre una licitación real; solo se probó el endpoint (400 y 404), `preciosDePanel` contra Postgres y la sintaxis de la extensión.
7. Solo ahora el ticket: las **cotizaciones perdedoras** de Compra Ágil, que únicamente están en `proveedores_cotizando[]` del detalle de la API v2. Ingesta incremental con `cambio_desde`/`cambio_hasta` y contador propio en `consultas_api`. → Test con API falsa: respeta el presupuesto, corta ante 429 y retoma donde quedó.
8. **Hecho en parte (5.11.0): `/producto/[unspsc]` con licitaciones** (mínimo 5 ofertas, cada grupo con su n, sin sumar medianas, en el `sitemap.xml`). Falta `/compra-agil` y `/compra-agil/[codigo]` (necesitan el paso 7, con ticket) y sumar las órdenes de Compra Ágil al producto (PR del paso 4). Páginas públicas `/compra-agil`, `/compra-agil/[codigo]` y `/producto/[unspsc]` ("cuánto se paga por X", con licitaciones y Compra Ágil juntas), sin cuenta. → Prueba local como el resto de las fichas; en el `sitemap.xml`. Cada número se muestra con su `n` y nunca con menos de 5 observaciones. Esto es lo que oferente deja detrás de un login.

**Lo que no se hace, y es deliberado:** llenar el formulario de oferta del portal ni abrir pestañas con él. Aunque oferente nunca envía la cotización ni marca la declaración jurada, esa parte toca la sesión de un proveedor en un portal de compras públicas, es la que puede costar la cuenta de desarrollador, y no aporta ningún dato. Nuestro panel informa y no escribe nada en Mercado Público.

## 5. Riesgos

- **Cuota de la API** y cambios de formato de ChileCompra → caché, Datos Abiertos, monitoreo de la ingesta.
- **Costos** si el tráfico crece (Supabase, correo, IA) → topes duros y página de transparencia.
- **Volumen de Datos Abiertos**: ~1 GB de CSV al mes entre licitaciones y órdenes de compra, unos 12 GB al año, contra 500 MB del plan gratis de Supabase → la ingesta guarda agregados y descarta las filas crudas; el procesamiento vive en el runner de Actions, no en la base.
- **Términos de uso**: solo datos públicos de ChileCompra. No copiar contenido ni datos procesados de la competencia.
- **Datos personales** (correos de usuarios) → política de privacidad actualizada (Ley 19.628 y Ley 21.719).
- **Tiempo de un solo desarrollador** → fases cortas, cada una deja algo usable.

## 6. Próximo paso

Con las fases 0 y 1 en `main`, lo que falta para que el sitio tenga datos es **conectar Supabase**. El ticket nuevo también hace falta, pero solo para lo que está abierto hoy: el histórico con ofertas y precios sale de Datos Abiertos sin ticket.

El orden propuesto es **Fase 6 antes que la Fase 2**: el panel dentro de Mercado Público es lo que hoy nadie da gratis para licitaciones, se apoya en la ingesta y las fichas que ya existen, y sus páginas públicas traen tráfico orgánico, mientras que las alertas de la Fase 2 exigen cuentas y correo.

Dentro de la Fase 6, **los pasos 1 a 6 no necesitan ticket**: el lector de Datos Abiertos, los agregados de licitaciones y de Compra Ágil, el endpoint del panel y la extensión. El ticket aparece recién en el paso 7, y solo para las cotizaciones perdedoras de Compra Ágil, que afinan el rango de precio pero no hacen falta para abrir.
