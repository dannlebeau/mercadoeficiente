// Agregados de órdenes de compra de Compra Ágil desde el CSV mensual de Datos
// Abiertos (Fase 6, paso 4). Igual que `agregadosLicitaciones.ts`: recorre las
// filas UNA vez, filtra `EsCompraAgil = Si`, guarda solo agregados y descarta
// las filas crudas. Una fila del CSV es una línea de una orden de compra.
import { registrarArchivo } from "./archivos.ts";
import { campo, esAproximado, numeroCampo, siNo, type Tabla } from "./datosAbiertos.ts";
import type { Sql } from "./db.ts";
import { cuantil } from "./agregadosLicitaciones.ts";
import { fechaMercadoPublico } from "./fechas.ts";

/**
 * Nombres de columna posibles para cada dato, en orden de preferencia.
 * Verificados contra el contrato del PLAN (Fase 6): `EsCompraAgil`,
 * `codigoProductoONU`, `precioNeto`, `totalLineaNeto`. NO están verificados
 * contra un encabezado real el código de la orden, el organismo, el RUT del
 * proveedor ni las dos fechas (el PLAN las nombra, pero no su formato), por eso
 * aceptan alternativas. Si falta una obligatoria, `resolverColumnas` falla con
 * un mensaje claro en vez de agregar basura.
 */
export const COLUMNAS = {
  orden: ["Codigo", "CodigoOC", "codigoOC"],
  organismo: ["CodigoOrganismo", "codigoOrganismo", "CodigoUnidad", "RutUnidad"],
  producto: ["codigoProductoONU", "CodigoProductoONU"],
  proveedor: ["RutSucursal", "RutProveedor", "rutProveedor"],
  precio: ["precioNeto", "PrecioNeto"],
  total: ["totalLineaNeto", "TotalLineaNeto"],
  compraAgil: ["EsCompraAgil"],
  envio: ["FechaEnvio"],
  aceptacion: ["FechaAceptacion"],
} as const;

type Logica = keyof typeof COLUMNAS;
const OBLIGATORIAS: Logica[] = ["orden", "organismo", "producto", "precio", "compraAgil"];

export type Resueltas = Record<Logica, string | null>;

export function resolverColumnas(indice: Record<string, number>): Resueltas {
  const r = {} as Resueltas;
  for (const k of Object.keys(COLUMNAS) as Logica[]) {
    r[k] = COLUMNAS[k].find((c) => c in indice) ?? null;
  }
  const faltan = OBLIGATORIAS.filter((k) => r[k] === null).map((k) => `${k} (${COLUMNAS[k].join(" | ")})`);
  if (faltan.length) throw new Error(`Faltan columnas en el CSV de órdenes de compra: ${faltan.join(", ")}`);
  return r;
}

/**
 * Fecha del CSV a `Date`. Acepta ISO (con o sin hora) y `dd/mm/aaaa` o
 * `dd-mm-aaaa` con hora opcional. El formato real no está verificado: lo que no
 * se reconoce da `null` y la orden queda fuera del indicador de días.
 */
export function fechaCsv(texto: string | null): Date | null {
  if (!texto) return null;
  const m = texto.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    const [, d, mes, a, h = "0", min = "0", s = "0"] = m;
    const iso = `${a}-${mes.padStart(2, "0")}-${d.padStart(2, "0")}T${h.padStart(2, "0")}:${min.padStart(2, "0")}:${s.padStart(2, "0")}`;
    return fechaMercadoPublico(iso);
  }
  return fechaMercadoPublico(texto);
}

export type AgregadoOrden = {
  producto: string;
  organismo: string;
  lineas: number;
  ordenes: number;
  proveedores: number;
  precioMediana: number;
  precioP25: number;
  precioP75: number;
  preciosAproximados: number;
  totalNeto: number;
};

export type DiasOrganismo = { organismo: string; ordenes: number; diasMediana: number; diasP75: number };

export type ResultadoMesOrdenes = {
  filas: number;
  /** Líneas con `EsCompraAgil = Si` (las que entran a los agregados). */
  lineasCompraAgil: number;
  /** Órdenes distintas de Compra Ágil. */
  ordenes: number;
  productos: AgregadoOrden[];
  dias: DiasOrganismo[];
};

type Grupo = { precios: number[]; aproximados: number; ruts: Set<string>; ordenes: Set<string>; total: number };

const DIA_MS = 86_400_000;

/**
 * Recorre la tabla y devuelve los agregados del mes. En memoria solo quedan los
 * precios del mes (números), conjuntos de códigos y los días de cada orden;
 * ninguna fila completa.
 */
export async function agregarMesOrdenes(tabla: Tabla): Promise<ResultadoMesOrdenes> {
  const col = resolverColumnas(tabla.indice);
  const ix = tabla.indice;
  const grupos = new Map<string, Grupo>();
  const ordenes = new Set<string>();
  // Una orden se cuenta una vez en los días aunque tenga varias líneas.
  const diasPorOrganismo = new Map<string, number[]>();
  let filas = 0;
  let lineasCompraAgil = 0;

  for await (const fila of tabla.filas) {
    filas++;
    // Solo `Si` entra: `No` y `NA` (y lo que no se entienda) quedan fuera.
    if (siNo(fila, ix, col.compraAgil!) !== true) continue;
    const orden = campo(fila, ix, col.orden!);
    const org = campo(fila, ix, col.organismo!);
    if (!orden) continue;
    lineasCompraAgil++;
    const primeraVez = !ordenes.has(orden);
    ordenes.add(orden);

    if (primeraVez && org && col.envio && col.aceptacion) {
      const envio = fechaCsv(campo(fila, ix, col.envio));
      const acepta = fechaCsv(campo(fila, ix, col.aceptacion));
      if (envio && acepta && acepta >= envio) {
        const lista = diasPorOrganismo.get(org) ?? [];
        lista.push((acepta.getTime() - envio.getTime()) / DIA_MS);
        diasPorOrganismo.set(org, lista);
      }
    }

    const prod = campo(fila, ix, col.producto!);
    const precio = numeroCampo(fila, ix, col.precio!);
    if (!org || !prod || precio === null || precio <= 0) continue;
    const kg = `${prod}\u0000${org}`;
    let g = grupos.get(kg);
    if (!g) {
      g = { precios: [], aproximados: 0, ruts: new Set(), ordenes: new Set(), total: 0 };
      grupos.set(kg, g);
    }
    g.precios.push(precio);
    if (esAproximado(fila, ix, col.precio!)) g.aproximados++;
    g.ordenes.add(orden);
    const rut = col.proveedor ? campo(fila, ix, col.proveedor) : null;
    if (rut) g.ruts.add(rut);
    if (col.total) g.total += numeroCampo(fila, ix, col.total) ?? 0;
  }

  const productos: AgregadoOrden[] = [];
  for (const [kg, g] of grupos) {
    const [producto, organismo] = kg.split("\u0000");
    const v = g.precios.sort((a, b) => a - b);
    productos.push({
      producto,
      organismo,
      lineas: v.length,
      ordenes: g.ordenes.size,
      proveedores: g.ruts.size,
      precioMediana: cuantil(v, 0.5),
      precioP25: cuantil(v, 0.25),
      precioP75: cuantil(v, 0.75),
      preciosAproximados: g.aproximados,
      totalNeto: g.total,
    });
  }

  const dias: DiasOrganismo[] = [];
  for (const [organismo, lista] of diasPorOrganismo) {
    const v = lista.sort((a, b) => a - b);
    dias.push({ organismo, ordenes: v.length, diasMediana: cuantil(v, 0.5), diasP75: cuantil(v, 0.75) });
  }

  return { filas, lineasCompraAgil, ordenes: ordenes.size, productos, dias };
}

const LOTE = 1000;

/** Reemplaza los agregados del mes por los nuevos, en una transacción. */
export async function guardarMesOrdenes(sql: Sql, anio: number, mes: number, r: ResultadoMesOrdenes): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`delete from agregados_ordenes where anio = ${anio} and mes = ${mes}`;
    await tx`delete from dias_ordenes where anio = ${anio} and mes = ${mes}`;
    for (let i = 0; i < r.productos.length; i += LOTE) {
      const filas = r.productos.slice(i, i + LOTE).map((a) => ({
        producto: a.producto,
        organismo: a.organismo,
        anio,
        mes,
        lineas: a.lineas,
        ordenes: a.ordenes,
        proveedores: a.proveedores,
        precio_mediana: a.precioMediana,
        precio_p25: a.precioP25,
        precio_p75: a.precioP75,
        precios_aproximados: a.preciosAproximados,
        total_neto: a.totalNeto,
      }));
      await tx`insert into agregados_ordenes ${tx(filas)}`;
    }
    for (let i = 0; i < r.dias.length; i += LOTE) {
      const filas = r.dias.slice(i, i + LOTE).map((d) => ({
        organismo: d.organismo,
        anio,
        mes,
        ordenes: d.ordenes,
        dias_mediana: d.diasMediana,
        dias_p75: d.diasP75,
      }));
      await tx`insert into dias_ordenes ${tx(filas)}`;
    }
  });
}

/**
 * Agrega y guarda un mes, y recién entonces lo anota en `archivos_procesados`
 * (si la corrida se cae antes, el mes se reprocesa entero).
 */
export async function procesarMesOrdenes(sql: Sql, tabla: Tabla, anio: number, mes: number, etag?: string | null): Promise<ResultadoMesOrdenes> {
  const r = await agregarMesOrdenes(tabla);
  await guardarMesOrdenes(sql, anio, mes, r);
  await registrarArchivo(sql, { fuente: "ordenes", anio, mes, etag, filas: r.filas, registros: r.ordenes });
  return r;
}

export type FilaAgregadoOrden = AgregadoOrden & { anio: number; mes: number };

/** Precio pagado por un producto en Compra Ágil, del mes más nuevo al más viejo; opcionalmente de un solo organismo. */
export async function agregadosOrdenesDeProducto(sql: Sql, producto: string, organismo?: string): Promise<FilaAgregadoOrden[]> {
  const filas = await sql<Record<string, string | number>[]>`
    select * from agregados_ordenes
    where producto = ${producto} ${organismo ? sql`and organismo = ${organismo}` : sql``}
    order by anio desc, mes desc, organismo
  `;
  return filas.map((f) => ({
    producto: String(f.producto),
    organismo: String(f.organismo),
    anio: Number(f.anio),
    mes: Number(f.mes),
    lineas: Number(f.lineas),
    ordenes: Number(f.ordenes),
    proveedores: Number(f.proveedores),
    precioMediana: Number(f.precio_mediana),
    precioP25: Number(f.precio_p25),
    precioP75: Number(f.precio_p75),
    preciosAproximados: Number(f.precios_aproximados),
    totalNeto: Number(f.total_neto),
  }));
}

/** Días de aceptación de las órdenes de un organismo, del mes más nuevo al más viejo. */
export async function diasDeOrganismo(sql: Sql, organismo: string): Promise<(DiasOrganismo & { anio: number; mes: number })[]> {
  const filas = await sql<Record<string, string | number>[]>`
    select * from dias_ordenes where organismo = ${organismo} order by anio desc, mes desc
  `;
  return filas.map((f) => ({
    organismo: String(f.organismo),
    anio: Number(f.anio),
    mes: Number(f.mes),
    ordenes: Number(f.ordenes),
    diasMediana: Number(f.dias_mediana),
    diasP75: Number(f.dias_p75),
  }));
}
