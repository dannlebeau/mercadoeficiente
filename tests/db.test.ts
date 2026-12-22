// Pruebas contra Postgres real. En CI la base la da el servicio `postgres` del
// workflow; si falta DATABASE_URL en CI, la prueba FALLA (no se salta).
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { armarPanel, preciosDePanel } from "../lib/panel.ts";
import { codigosProductos, obtenerProducto } from "../lib/producto.ts";
import { agregadosDeProducto, procesarMes, winRateDeProveedor } from "../lib/agregadosLicitaciones.ts";
import { indiceColumnas } from "../lib/datosAbiertos.ts";
import { mesesProcesados, obtenerArchivo, registrarArchivo, revisarMes } from "../lib/archivos.ts";
import { buscar, obtenerLicitacion, opcionesFiltros } from "../lib/busqueda.ts";
import { cerrarDb, db, type Sql } from "../lib/db.ts";
import { codigosDirectorio, listarOrganismos, listarRubros, obtenerOrganismo, obtenerRubro } from "../lib/directorio.ts";
import { diaChile } from "../lib/fechas.ts";
import { consultasUsadasHoy, ejecutarIngesta } from "../lib/ingesta.ts";
import type { LicitacionApi } from "../lib/mercadoPublico.ts";
import { migrar } from "../scripts/migrar.ts";
import { apiFalsa, detalles, itemListado } from "./datos-prueba.ts";

const hayBase = Boolean(process.env.DATABASE_URL);
if (!hayBase && process.env.CI) throw new Error("Falta DATABASE_URL en CI: el servicio postgres no está configurado.");

describe("base de datos", { skip: hayBase ? false : "sin DATABASE_URL (en local)" }, () => {
  let sql: Sql;
  const ticket = "ticket-de-prueba";

  before(async () => {
    sql = db();
    await sql.unsafe("drop schema public cascade; create schema public;");
    const aplicadas = await migrar(sql);
    assert.deepEqual(aplicadas, ["001_inicial.sql", "002_archivos_procesados.sql", "003_agregados_licitaciones.sql", "004_presupuesto_licitaciones.sql", "005_agregados_ordenes.sql"]);
    assert.deepEqual(await migrar(sql), [], "migrar dos veces no reaplica");
  });

  after(async () => {
    await cerrarDb();
  });

  let datos = detalles();
  let listado: LicitacionApi[] = Object.values(datos).map(itemListado);
  let fallo: number | null = null;
  const api = apiFalsa({ listado: () => listado, detalles: () => datos, fallarCon: () => fallo });
  const opciones = () => ({ sql, ticket, fetch: api.fetch, pausaMs: 0 });

  test("presupuesto: con 2 consultas solo pide 1 detalle (el de cierre más próximo)", async () => {
    const r = await ejecutarIngesta({ ...opciones(), presupuesto: 2 });
    assert.equal(r.consultas, 2);
    assert.equal(r.nuevas, 3);
    assert.equal(r.detalladas, 1);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from licitaciones where detalle is not null`;
    assert.equal(n, 1);
    // El listado trae la cerrada con cierre hace 2 días: es la de cierre más próximo.
    assert.ok(await obtenerLicitacion(sql, "3333-5-L126").then((l) => l?.detalle));
  });

  test("segunda corrida completa los detalles sin duplicar filas", async () => {
    const r = await ejecutarIngesta(opciones());
    assert.equal(r.nuevas, 0);
    assert.equal(r.detalladas, 2);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from licitaciones`;
    assert.equal(n, 3);
    const [{ items }] = await sql<{ items: number }[]>`select count(*)::int as items from items`;
    assert.equal(items, 3);
  });

  test("tercera corrida no vuelve a pedir detalles recientes (1 sola consulta)", async () => {
    const antes = api.llamadas.length;
    const r = await ejecutarIngesta(opciones());
    assert.equal(r.consultas, 1);
    assert.equal(api.llamadas.length - antes, 1);
  });

  test("un cambio de estado en el listado fuerza a refrescar el detalle", async () => {
    datos = detalles();
    datos["2222-10-LP26"] = { ...datos["2222-10-LP26"], CodigoEstado: 19 };
    listado = listado.map((l) => (l.CodigoExterno === "2222-10-LP26" ? { ...l, CodigoEstado: 19 } : l));
    const r = await ejecutarIngesta(opciones());
    assert.equal(r.detalladas, 1);
    assert.equal((await obtenerLicitacion(sql, "2222-10-LP26"))?.estado, "Suspendida");
    // Se restaura para las pruebas de búsqueda.
    datos = detalles();
    listado = Object.values(datos).map(itemListado);
    await ejecutarIngesta(opciones());
  });

  test("registra las consultas del día y respeta el límite diario", async () => {
    const usadas = await consultasUsadasHoy(sql, new Date());
    assert.equal(usadas, api.llamadas.length);
    const r = await ejecutarIngesta({ ...opciones(), limiteDiario: usadas });
    assert.equal(r.consultas, 0);
    assert.equal(r.cortadaPor, "límite diario alcanzado");
  });

  test("un 429 de la API corta la corrida y no sigue gastando cuota", async () => {
    await sql`update licitaciones set detalle_en = null`;
    let n = 0;
    fallo = null;
    const api429 = apiFalsa({
      listado: () => listado,
      detalles: () => datos,
      fallarCon: () => (++n > 1 ? 429 : null),
    });
    const r = await ejecutarIngesta({ sql, ticket, fetch: api429.fetch, pausaMs: 0 });
    assert.equal(r.consultas, 2);
    assert.match(r.cortadaPor ?? "", /429/);
    await ejecutarIngesta(opciones());
  });

  test("buscar 'aseo' en Región del Biobío devuelve solo la abierta", async () => {
    const { filas, total } = await buscar(sql, { q: "aseo", region: "Región del Biobío" });
    assert.equal(total, 1);
    assert.equal(filas[0].codigo, "1234-56-LE26");
  });

  test("con estado 'todas' también aparece la cerrada", async () => {
    const { filas } = await buscar(sql, { q: "aseo", region: "Región del Biobío", estado: "todas" });
    assert.deepEqual(filas.map((f) => f.codigo).sort(), ["1234-56-LE26", "3333-5-L126"]);
  });

  test("búsqueda sin tildes: 'construccion' encuentra 'Construcción'", async () => {
    const { filas } = await buscar(sql, { q: "construccion" });
    assert.deepEqual(filas.map((f) => f.codigo), ["2222-10-LP26"]);
  });

  test("filtro por rubro (segmento UNSPSC) y por monto", async () => {
    assert.deepEqual((await buscar(sql, { rubro: "76" })).filas.map((f) => f.codigo), ["1234-56-LE26"]);
    assert.deepEqual((await buscar(sql, { montoMin: 50000000 })).filas.map((f) => f.codigo), ["2222-10-LP26"]);
  });

  test("texto con sintaxis rara no rompe la consulta", async () => {
    const { total } = await buscar(sql, { q: "'); drop table licitaciones; --" });
    assert.equal(total, 0);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from licitaciones`;
    assert.equal(n, 3);
  });

  test("opciones de filtros: regiones, rubros y organismos con nombre", async () => {
    const { regiones, rubros, organismos } = await opcionesFiltros(sql);
    assert.ok(regiones.some((r) => r.valor === "Región del Biobío" && r.cantidad === 2));
    assert.ok(rubros.some((r) => r.valor === "76" && r.etiqueta.startsWith("Servicios de limpieza")));
    assert.ok(organismos.some((o) => o.valor === "7001" && o.etiqueta === "Municipalidad de Concepción"));
  });

  test("filtro por organismo", async () => {
    assert.deepEqual((await buscar(sql, { organismo: "7001" })).filas.map((f) => f.codigo), ["1234-56-LE26"]);
    assert.equal((await buscar(sql, { organismo: "no-existe" })).total, 0);
  });

  test("filtro por fecha de cierre: deja la que cierra en 7 días y no la de 14", async () => {
    const enOchoDias = diaChile(new Date(Date.now() + 8 * 86400000));
    const { filas } = await buscar(sql, { cierreHasta: enOchoDias });
    assert.deepEqual(filas.map((f) => f.codigo), ["1234-56-LE26"]);
    // El día de cierre se cuenta completo: con el mismo día del cierre, entra.
    const diaDelCierre = diaChile(new Date(Date.now() + 7 * 86400000));
    assert.deepEqual((await buscar(sql, { cierreHasta: diaDelCierre })).filas.map((f) => f.codigo), ["1234-56-LE26"]);
    // El día anterior al cierre, no.
    const vispera = diaChile(new Date(Date.now() + 6 * 86400000));
    assert.equal((await buscar(sql, { cierreHasta: vispera })).total, 0);
  });

  test("ficha de organismo: cuenta abiertas, total y monto", async () => {
    const o = await obtenerOrganismo(sql, "7001");
    assert.equal(o?.nombre, "Municipalidad de Concepción");
    assert.equal(o?.region, "Región del Biobío");
    assert.equal(o?.total, 1);
    assert.equal(o?.abiertas, 1);
    assert.equal(Number(o?.monto_total), 11900000);
    // El hospital solo tiene una cerrada: aparece en el total, no en abiertas.
    const hospital = await obtenerOrganismo(sql, "7003");
    assert.equal(hospital?.total, 1);
    assert.equal(hospital?.abiertas, 0);
    assert.equal(await obtenerOrganismo(sql, "9999"), null);
  });

  test("ficha de rubro: nombre del segmento UNSPSC y sus categorías", async () => {
    const r = await obtenerRubro(sql, "76");
    assert.ok(r?.nombre.startsWith("Servicios de limpieza"));
    assert.equal(r?.total, 1);
    assert.equal(r?.abiertas, 1);
    assert.ok(r?.categorias.includes("Servicios de aseo y limpieza"));
    assert.equal(await obtenerRubro(sql, "99"), null);
  });

  test("directorio: lista organismos y rubros, y entrega sus códigos al sitemap", async () => {
    const organismos = await listarOrganismos(sql);
    assert.deepEqual(organismos.map((o) => o.codigo).sort(), ["7001", "7002", "7003"]);
    const rubros = await listarRubros(sql);
    assert.deepEqual(rubros.map((r) => r.codigo).sort(), ["47", "72", "76"]);
    const codigos = await codigosDirectorio(sql);
    assert.equal(codigos.organismos.length, 3);
    assert.equal(codigos.rubros.length, 3);
  });

  test("archivos procesados: se registra el mes, y el mismo ETag hace que se salte", async () => {
    assert.equal(await obtenerArchivo(sql, "ordenes", 2026, 12), null, "aún no se procesó");

    // Un mes nuevo siempre se procesa.
    const primera = await revisarMes(sql, "ordenes", 2026, 12, '"0xAAA"');
    assert.equal(primera.procesar, true);
    assert.equal(primera.anterior, null);

    const guardado = await registrarArchivo(sql, {
      fuente: "ordenes", anio: 2026, mes: 12, etag: '"0xAAA"', filas: 304009, registros: 104386,
    });
    assert.equal(guardado.filas, 304009, "bigint vuelve como número, no como texto");
    assert.equal(guardado.registros, 104386);
    assert.equal(guardado.etag, "0xAAA", "el ETag se guarda normalizado");
    assert.ok(guardado.procesadoEn instanceof Date);

    // Mismo ETag: se salta, incluso si el origen lo entrega como ETag débil.
    assert.equal((await revisarMes(sql, "ordenes", 2026, 12, '"0xAAA"')).procesar, false);
    assert.equal((await revisarMes(sql, "ordenes", 2026, 12, 'W/"0xAAA"')).procesar, false);

    // El mes en curso se regenera a diario en el origen: ETag distinto, se procesa.
    const cambiado = await revisarMes(sql, "ordenes", 2026, 12, '"0xBBB"');
    assert.equal(cambiado.procesar, true);
    assert.equal(cambiado.anterior?.filas, 304009, "entrega el registro anterior para poder informar");

    // Sin ETag no hay con qué comparar: se procesa.
    assert.equal((await revisarMes(sql, "ordenes", 2026, 12, null)).procesar, true);

    // La misma fuente y mes no se duplica: se actualiza.
    const reprocesado = await registrarArchivo(sql, {
      fuente: "ordenes", anio: 2026, mes: 12, etag: '"0xBBB"', filas: 304500, registros: 104400,
    });
    assert.equal(reprocesado.filas, 304500);
    assert.ok(reprocesado.procesadoEn >= guardado.procesadoEn);
    assert.equal((await mesesProcesados(sql, "ordenes")).length, 1, "se actualizó la fila, no se agregó otra");
  });

  test("archivos procesados: las fuentes y los meses no se pisan, y salen del más nuevo al más viejo", async () => {
    for (const [anio, mes] of [[2026, 1], [2025, 11], [2026, 3]] as const) {
      await registrarArchivo(sql, { fuente: "licitaciones", anio, mes, etag: `"e-${anio}-${mes}"`, filas: 100 });
    }
    const licitaciones = await mesesProcesados(sql, "licitaciones");
    assert.deepEqual(licitaciones.map((a) => `${a.anio}-${a.mes}`), ["2026-3", "2026-1", "2025-11"]);
    // Lo de órdenes sigue aparte, aunque comparta el mes.
    assert.equal((await mesesProcesados(sql, "ordenes")).length, 1);
    assert.equal(await obtenerArchivo(sql, "licitaciones", 2026, 12), null);
  });

  test("archivos procesados: la base rechaza una fuente o un mes inventados", async () => {
    await assert.rejects(
      () => sql`insert into archivos_procesados (fuente, anio, mes, filas) values ('inventada', 2026, 1, 0)`,
      /check/i,
      "solo valen licitaciones y ordenes",
    );
    await assert.rejects(
      () => sql`insert into archivos_procesados (fuente, anio, mes, filas) values ('ordenes', 2026, 13, 0)`,
      /check/i,
      "el mes 13 no existe (comprobado también contra el origen: da 404)",
    );
  });

  test("agregados de licitaciones: se guardan agregados, reprocesar no duplica y la base no crece con las filas", async () => {
    const enc = ["CodigoExterno", "CodigoOrganismo", "CodigoProductoONU", "RutProveedor", "MontoUnitarioOferta", "Oferta seleccionada", "MontoLineaAdjudica", "MontoEstimado"];
    const tabla = (n: number) => {
      async function* filas() {
        for (let i = 0; i < n; i++) yield ["1-1-LE26", "ORG1", "44121500", i % 2 ? "1-9" : "2-7", String(100 + (i % 3) * 100), i === 0 ? "Si" : "No", i === 0 ? "100" : "", "1000"];
      }
      return { columnas: enc, indice: indiceColumnas(enc), filas: filas() };
    };
    await procesarMes(sql, tabla(6), 2026, 1, '"e1"');
    await procesarMes(sql, tabla(6), 2026, 1, '"e1"'); // mismo mes otra vez
    const a = await agregadosDeProducto(sql, "44121500", "ORG1");
    assert.equal(a.length, 1);
    assert.equal(a[0].ofertas, 6);
    assert.equal(a[0].precioMediana, 200);
    assert.equal(a[0].proveedores, 2);
    assert.equal(a[0].porcentajeSobrePresupuestoDeLicitaciones, 10);
    assert.deepEqual(await winRateDeProveedor(sql, "2-7"), { ofertadas: 1, ganadas: 1, tasa: 1 });
    assert.equal((await obtenerArchivo(sql, "licitaciones", 2026, 1))?.filas, 6);
    // Con 600 veces más filas la base guarda lo mismo: una fila por grupo.
    await procesarMes(sql, tabla(3600), 2026, 2);
    const [{ n }] = await sql<{ n: string }[]>`select count(*) as n from agregados_licitaciones where anio = 2026 and mes = 2`;
    assert.equal(Number(n), 1);
  });

  test("página de producto: no publica grupos con menos de 5 ofertas y el sitemap solo lista productos publicables", async () => {
    const enc = ["CodigoExterno", "CodigoOrganismo", "CodigoProductoONU", "RutProveedor", "MontoUnitarioOferta", "Oferta seleccionada", "MontoLineaAdjudica", "MontoEstimado"];
    const tabla = (producto: string, n: number) => {
      async function* filas() {
        for (let i = 0; i < n; i++) yield ["2-2-LE26", "ORG9", producto, `1-${i}`, String(100 + i), "No", "", "1000"];
      }
      return { columnas: enc, indice: indiceColumnas(enc), filas: filas() };
    };
    await procesarMes(sql, tabla("55555501", 7), 2026, 3);
    await procesarMes(sql, tabla("55555502", 3), 2026, 4); // otro mes: cada mes se reemplaza entero
    const p = await obtenerProducto(sql, "55555501");
    assert.equal(p?.filas.length, 1);
    assert.equal(p?.filas[0].ofertas, 7);
    assert.equal(p?.filas[0].precioMediana, 103);
    assert.equal(await obtenerProducto(sql, "55555502"), null, "3 ofertas no se publican");
    assert.equal(await obtenerProducto(sql, "no-es-codigo"), null);
    const codigos = await codigosProductos(sql);
    assert.ok(codigos.includes("55555501") && !codigos.includes("55555502"));
  });

  test("panel: trae un precio por producto, prefiere el mismo organismo y no publica con menos de 5 ofertas", async () => {
    const enc = ["CodigoExterno", "CodigoOrganismo", "CodigoProductoONU", "RutProveedor", "MontoUnitarioOferta", "Oferta seleccionada", "MontoLineaAdjudica", "MontoEstimado"];
    const tabla = (filasDe: [string, string, number][]) => {
      async function* filas() {
        for (const [organismo, producto, n] of filasDe)
          for (let i = 0; i < n; i++) yield ["2-2-LE26", organismo, producto, `1-${i}`, String(100 + i), "No", "", "1000"];
      }
      return { columnas: enc, indice: indiceColumnas(enc), filas: filas() };
    };
    await procesarMes(sql, tabla([["ORGA", "66666601", 6], ["ORGB", "66666601", 8], ["ORGB", "66666602", 9], ["ORGA", "66666603", 2]]), 2026, 5);
    const detalle = {
      Comprador: { CodigoOrganismo: "ORGA" },
      Items: { Listado: [{ CodigoProducto: 66666601 }, { CodigoProducto: "66666602" }, { CodigoProducto: 66666603 }, { CodigoProducto: "x" }] },
    } as LicitacionApi;
    const ficha = { detalle, fuente: "base" as const, actualizado: null };
    const precios = await preciosDePanel(sql, ficha, "https://www.mercadoeficiente.cl");
    assert.deepEqual(precios.map((p) => [p.producto, p.mismoOrganismo, p.ofertas, p.mes]), [
      ["66666601", true, 6, "2026-05"], // del mismo organismo aunque otro tenga más ofertas
      ["66666602", false, 9, "2026-05"], // solo hay de otro organismo
    ]); // 66666603 tiene 2 ofertas: no se publica; "x" no es un código
    assert.equal(precios[0].url, "https://www.mercadoeficiente.cl/producto/66666601");
    assert.equal(armarPanel("2-2-LE26", ficha, "https://www.mercadoeficiente.cl", precios).precios.length, 2);
    assert.deepEqual(armarPanel("2-2-LE26", ficha, "https://www.mercadoeficiente.cl").precios, []);
  });
});
