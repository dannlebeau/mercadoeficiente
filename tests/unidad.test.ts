import assert from "node:assert/strict";
import { test } from "node:test";
import { agregarMes, cuantil, porcentajeSobrePresupuestoDeLicitaciones, resolverColumnas } from "../lib/agregadosLicitaciones.ts";
import { debeProcesar, normalizarEtag } from "../lib/archivos.ts";
import { filtrosDesdeUrl } from "../lib/busqueda.ts";
import { indiceColumnas } from "../lib/datosAbiertos.ts";
import { diaChile, fechaMercadoPublico, fechaParaApi } from "../lib/fechas.ts";
import { generarIcs, textoIcs } from "../lib/ics.ts";
import { permiteMenuContextual, SELECTOR_PERMITIDO } from "../lib/menuContextual.ts";
import { filaDetalle } from "../lib/mercadoPublico.ts";
import { desglosarIva } from "../lib/montos.ts";
import { detalles } from "./datos-prueba.ts";

test("fechas sin zona se leen en hora de Chile (verano UTC-3, invierno UTC-4)", () => {
  assert.equal(fechaMercadoPublico("2026-11-20T15:00:00")?.toISOString(), "2026-11-20T18:00:00.000Z");
  assert.equal(fechaMercadoPublico("2026-07-10T15:00:00")?.toISOString(), "2026-07-10T19:00:00.000Z");
  assert.equal(fechaMercadoPublico("2026-11-20T15:00:00.123")?.toISOString(), "2026-11-20T18:00:00.000Z");
  assert.equal(fechaMercadoPublico("2026-11-20T15:00:00Z")?.toISOString(), "2026-11-20T15:00:00.000Z");
});

test("fechas vacías o de relleno son null", () => {
  assert.equal(fechaMercadoPublico("0001-01-01T00:00:00"), null);
  assert.equal(fechaMercadoPublico(""), null);
  assert.equal(fechaMercadoPublico(null), null);
  assert.equal(fechaMercadoPublico("no es fecha"), null);
});

test("día y fecha para la API usan hora de Chile", () => {
  // 02:00 UTC del 21 = 23:00 del 20 en Chile (verano).
  const d = new Date("2026-11-21T02:00:00Z");
  assert.equal(diaChile(d), "2026-11-20");
  assert.equal(fechaParaApi(d), "20112026");
});

test("IVA: neto = total / 1,19", () => {
  assert.deepEqual(desglosarIva(119000), { total: 119000, iva: 19000, neto: 100000 });
  assert.deepEqual(desglosarIva(undefined), { total: 0, iva: 0, neto: 0 });
});

test(".ics escapa texto y agrega una alarma por recordatorio", () => {
  assert.equal(textoIcs("a;b,c\\d\ne"), "a\\;b\\,c\\\\d\\ne");
  const ics = generarIcs({
    codigo: "1-2-LE26",
    nombre: "Aseo, limpieza",
    organismo: "Muni; X",
    cierre: new Date("2026-11-20T18:00:00Z"),
    horasAntes: [1, 24],
    ahora: new Date("2026-11-17T00:00:00Z"),
  });
  assert.match(ics, /DTSTART:20261120T180000Z/);
  assert.match(ics, /TRIGGER:-PT1H/);
  assert.match(ics, /TRIGGER:-PT24H/);
  assert.doesNotMatch(ics, /PT48H/);
  assert.ok(ics.includes("SUMMARY:Cierre licitación 1-2-LE26: Aseo\\, limpieza"));
  assert.ok(ics.includes("Organismo: Muni\\; X\\n"));
  assert.ok(ics.split("\r\n").length > 10, "líneas separadas por CRLF");
});

test("filaDetalle mapea comprador, fechas e ítems adjudicados", () => {
  const fila = filaDetalle(detalles()["3333-5-L126"]);
  assert.ok(fila);
  assert.equal(fila.licitacion.estado, "Cerrada");
  assert.equal(fila.licitacion.region, "Región del Biobío");
  assert.equal(fila.licitacion.monto_estimado, 900000);
  assert.ok(fila.licitacion.fecha_cierre instanceof Date);
  assert.equal(fila.items[0].codigo_producto, "47131700");
  assert.equal(fila.items[0].proveedor_nombre, "Limpiezas del Sur SpA");
  assert.equal(filaDetalle({ Nombre: "sin código" }), null);
});

test("filtrosDesdeUrl descarta valores inválidos", () => {
  const f = filtrosDesdeUrl({
    q: "  aseo ",
    rubro: "7x",
    organismo: "7001; drop table licitaciones",
    cierreHasta: "mañana",
    pagina: "-3",
    estado: "cualquiera",
    montoMin: "1.000.000",
    orden: "drop",
  });
  assert.equal(f.q, "aseo");
  assert.equal(f.rubro, undefined);
  assert.equal(f.organismo, undefined);
  assert.equal(f.cierreHasta, undefined);
  assert.equal(f.pagina, 1);
  assert.equal(f.estado, "abiertas");
  assert.equal(f.montoMin, 1000000);
  assert.equal(f.orden, undefined);
  assert.equal(filtrosDesdeUrl({ rubro: "76", estado: "todas" }).rubro, "76");
  const validos = filtrosDesdeUrl({ organismo: "7001", cierreHasta: "2026-12-31" });
  assert.equal(validos.organismo, "7001");
  assert.equal(validos.cierreHasta, "2026-12-31");
});

test("normalizarEtag deja comparables los ETag débiles y los entrecomillados", () => {
  assert.equal(normalizarEtag('"0x8DE41A1B2C3"'), "0x8DE41A1B2C3");
  assert.equal(normalizarEtag('W/"0x8DE41A1B2C3"'), "0x8DE41A1B2C3");
  assert.equal(normalizarEtag('w/"abc"'), "abc");
  assert.equal(normalizarEtag("  abc  "), "abc");
  assert.equal(normalizarEtag(""), null);
  assert.equal(normalizarEtag('""'), null);
  assert.equal(normalizarEtag(null), null);
  assert.equal(normalizarEtag(undefined), null);
});

test("debeProcesar: ante la duda procesa, y solo se salta el mes con el mismo ETag", () => {
  const previo = (etag: string | null) => ({
    fuente: "ordenes" as const,
    anio: 2026,
    mes: 12,
    etag,
    filas: 304009,
    registros: 104386,
    procesadoEn: new Date("2026-12-21T12:00:00Z"),
  });

  // Nunca procesado.
  assert.equal(debeProcesar(null, '"abc"'), true);
  // Mismo archivo, aunque el proxy lo entregue como ETag débil o sin comillas.
  assert.equal(debeProcesar(previo('"abc"'), '"abc"'), false);
  assert.equal(debeProcesar(previo('"abc"'), 'W/"abc"'), false);
  assert.equal(debeProcesar(previo("abc"), '"abc"'), false);
  // El archivo cambió: el mes en curso se regenera a diario en el origen.
  assert.equal(debeProcesar(previo('"abc"'), '"def"'), true);
  // Sin con qué comparar, se procesa: saltarse un mes por error deja un hueco
  // silencioso en los agregados; procesarlo de más solo cuesta CPU.
  assert.equal(debeProcesar(previo(null), '"abc"'), true);
  assert.equal(debeProcesar(previo('"abc"'), null), true);
  assert.equal(debeProcesar(previo('"abc"'), ""), true);
  assert.equal(debeProcesar(previo(null), null), true);
});

// ─── Agregados de licitaciones (Fase 6, paso 3) ────────────────────────────


const ENCABEZADO = ["CodigoExterno", "CodigoOrganismo", "CodigoProductoONU", "RutProveedor", "MontoUnitarioOferta", "Oferta seleccionada", "MontoLineaAdjudica", "MontoEstimado"];

async function tablaDe(filas: string[][]) {
  async function* gen() {
    yield* filas;
  }
  return { columnas: ENCABEZADO, indice: indiceColumnas(ENCABEZADO), filas: gen() };
}

test("cuantil: interpolación lineal, a mano", () => {
  assert.equal(cuantil([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(cuantil([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(cuantil([1, 2, 3, 4], 0.25), 1.75);
  assert.equal(cuantil([1, 2, 3, 4], 0.75), 3.25);
  assert.equal(cuantil([7], 0.25), 7);
});

test("resolverColumnas: falla con mensaje claro si falta una obligatoria", () => {
  assert.throws(() => resolverColumnas(indiceColumnas(["Foo"])), /Faltan columnas/);
});

test("agregarMes: medianas, cuartiles, proveedores, % adjudicado y win rate cuadran a mano", async () => {
  const L = (lic: string, rut: string, precio: string, sel: string, adj = "", pres = "1000") => [lic, "ORG1", "44121500", rut, precio, sel, adj, pres];
  const r = await agregarMes(
    await tablaDe([
      L("1-1-LE26", "1-9", "100", "No"),
      L("1-1-LE26", "2-7", "200", "Si", "200"),
      L("1-1-LE26", "3-5", "300", "No"),
      L("1-1-LE26", "3-5", "300", "No"), // misma oferta en otra fila: no cuenta doble en proveedores
      L("2-2-LE26", "1-9", "400", "Si", "400", "3000"),
      L("3-3-LE26", "", "", "No"), // sin oferta: no entra
      ["4-4-LE26", "ORG2", "44121500", "1-9", "1,07e+02", "No", "", "500"], // aproximado
    ]),
  );
  assert.equal(r.filas, 7);
  assert.equal(r.licitaciones, 4);
  const a = r.productos.find((p) => p.organismo === "ORG1")!;
  assert.equal(a.ofertas, 5); // 100, 200, 300, 300, 400
  assert.equal(a.proveedores, 3);
  assert.equal(a.licitaciones, 2);
  assert.equal(a.precioMediana, 300);
  assert.equal(a.precioP25, 200);
  assert.equal(a.precioP75, 300);
  assert.equal(a.presupuestoLicitaciones, 4000); // 1000 + 3000, sin repetir la licitación 1
  assert.equal(a.adjudicado, 600);
  assert.equal(porcentajeSobrePresupuestoDeLicitaciones(a), 15);
  const b = r.productos.find((p) => p.organismo === "ORG2")!;
  assert.equal(b.precioMediana, 107);
  assert.equal(b.preciosAproximados, 1);
  // Win rate: 1-9 ofertó en 3 licitaciones y ganó 1; 2-7 ganó la única; 3-5 ofertó y no ganó.
  const w = Object.fromEntries(r.proveedores.map((x) => [x.rut, x]));
  assert.deepEqual(w["1-9"], { rut: "1-9", ofertadas: 3, ganadas: 1 });
  assert.deepEqual(w["2-7"], { rut: "2-7", ofertadas: 1, ganadas: 1 });
  assert.deepEqual(w["3-5"], { rut: "3-5", ofertadas: 1, ganadas: 0 });
});

test("agregarMes: el resultado no crece con el número de filas, solo con los grupos", async () => {
  const filas: string[][] = [];
  for (let i = 0; i < 5000; i++) filas.push(["1-1-LE26", "ORG1", "44121500", "1-9", String(100 + (i % 10)), "No", "", "1000"]);
  const r = await agregarMes(await tablaDe(filas));
  assert.equal(r.filas, 5000);
  assert.equal(r.productos.length, 1);
  assert.equal(r.proveedores.length, 1);
});

test("armarPanel resume la ficha con los mismos montos que la página", async () => {
  const { armarPanel } = await import("../lib/panel.ts");
  const [codigo, detalle] = Object.entries(detalles())[0];
  const p = armarPanel(codigo, { detalle, fuente: "base", actualizado: new Date("2026-12-01T12:00:00Z") }, "https://x.cl");
  assert.equal(p.codigo, codigo);
  assert.equal(p.url, `https://x.cl/licitacion/${encodeURIComponent(codigo)}`);
  assert.equal(p.montoTotal, detalle.MontoEstimado ? desglosarIva(detalle.MontoEstimado).total : null);
  assert.equal(p.actualizado, "2026-12-01T12:00:00.000Z");
  assert.ok(p.items.length <= 20);
});
