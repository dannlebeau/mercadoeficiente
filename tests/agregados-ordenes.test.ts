import assert from "node:assert/strict";
import { test } from "node:test";
import { agregarMesOrdenes, fechaCsv, resolverColumnas } from "../lib/agregadosOrdenes.ts";
import { indiceColumnas } from "../lib/datosAbiertos.ts";

const ENC = ["Codigo", "CodigoOrganismo", "codigoProductoONU", "RutSucursal", "precioNeto", "totalLineaNeto", "EsCompraAgil", "FechaEnvio", "FechaAceptacion"];

async function tablaDe(filas: string[][]) {
  async function* gen() {
    yield* filas;
  }
  return { columnas: ENC, indice: indiceColumnas(ENC), filas: gen() };
}

// código, organismo, producto, rut, precio, total, compra ágil, envío, aceptación
const L = (oc: string, org: string, rut: string, precio: string, total: string, ca = "Si", env = "2026-12-01T10:00:00", ace = "2026-12-03T10:00:00") => [oc, org, "14111507", rut, precio, total, ca, env, ace];

test("órdenes: falla con mensaje claro si falta una columna obligatoria", () => {
  assert.throws(() => resolverColumnas(indiceColumnas(["Foo"])), /Faltan columnas en el CSV de órdenes/);
});

test("órdenes: solo entra EsCompraAgil = Si; medianas, cuartiles y totales cuadran a mano", async () => {
  const r = await agregarMesOrdenes(
    await tablaDe([
      L("1-1-PC26", "ORG1", "1-9", "100", "100"),
      L("1-1-PC26", "ORG1", "1-9", "200", "400"), // otra línea de la misma orden: 1 orden, 2 líneas
      L("2-2-PC26", "ORG1", "2-7", "300", "300"),
      L("3-3-PC26", "ORG1", "3-5", "400", "400"),
      L("4-4-OC26", "ORG1", "3-5", "9999", "9999", "No"), // no es Compra Ágil
      L("5-5-OC26", "ORG1", "3-5", "9999", "9999", "NA"), // tampoco
      L("6-6-PC26", "ORG2", "1-9", "1,07e+02", "107"), // aproximado
      L("7-7-PC26", "ORG2", "1-9", "", "0"), // sin precio: cuenta la orden pero no el precio
    ]),
  );
  assert.equal(r.filas, 8);
  assert.equal(r.lineasCompraAgil, 6);
  assert.equal(r.ordenes, 5);
  const a = r.productos.find((p) => p.organismo === "ORG1")!;
  assert.equal(a.lineas, 4);
  assert.equal(a.ordenes, 3);
  assert.equal(a.proveedores, 3);
  assert.equal(a.precioMediana, 250); // 100, 200, 300, 400
  assert.equal(a.precioP25, 175);
  assert.equal(a.precioP75, 325);
  assert.equal(a.totalNeto, 1200);
  const b = r.productos.find((p) => p.organismo === "ORG2")!;
  assert.equal(b.lineas, 1);
  assert.equal(b.precioMediana, 107);
  assert.equal(b.preciosAproximados, 1);
});

test("órdenes: los días entre envío y aceptación cuentan una vez por orden", async () => {
  const r = await agregarMesOrdenes(
    await tablaDe([
      L("1-1-PC26", "ORG1", "1-9", "100", "100", "Si", "2026-12-01T10:00:00", "2026-12-03T10:00:00"), // 2 días
      L("1-1-PC26", "ORG1", "1-9", "100", "100", "Si", "2026-12-01T10:00:00", "2026-12-03T10:00:00"), // misma orden
      L("2-2-PC26", "ORG1", "1-9", "100", "100", "Si", "2026-12-01T00:00:00", "2026-12-05T00:00:00"), // 4 días
      L("3-3-PC26", "ORG1", "1-9", "100", "100", "Si", "2026-12-05T00:00:00", "2026-12-01T00:00:00"), // al revés: se descarta
      L("4-4-PC26", "ORG1", "1-9", "100", "100", "Si", "", ""), // sin fechas
    ]),
  );
  assert.equal(r.dias.length, 1);
  assert.deepEqual(r.dias[0], { organismo: "ORG1", ordenes: 2, diasMediana: 3, diasP75: 3.5 });
});

test("fechaCsv: acepta ISO y dd/mm/aaaa, y descarta lo que no entiende", () => {
  assert.equal(fechaCsv("2026-12-01T10:00:00")?.getTime(), fechaCsv("01/12/2026 10:00:00")?.getTime());
  assert.equal(fechaCsv("01-12-2026")?.getTime(), fechaCsv("2026-12-01")?.getTime());
  assert.equal(fechaCsv("mañana"), null);
  assert.equal(fechaCsv(null), null);
});

test("órdenes: el resultado no crece con el número de filas, solo con los grupos", async () => {
  const filas: string[][] = [];
  for (let i = 0; i < 5000; i++) filas.push(L(`${i % 10}-1-PC26`, "ORG1", "1-9", String(100 + (i % 10)), "100"));
  const r = await agregarMesOrdenes(await tablaDe(filas));
  assert.equal(r.filas, 5000);
  assert.equal(r.productos.length, 1);
  assert.equal(r.dias.length, 1);
});
