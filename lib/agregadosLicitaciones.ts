// Agregados de licitaciones desde el CSV mensual de Datos Abiertos (Fase 6,
// paso 3). Recorre las filas UNA vez, guarda solo agregados en memoria y los
// escribe en Postgres: las filas crudas se descartan al leerlas.
//
// Una fila del CSV es una línea de producto de una oferta de una licitación.
// Reusa el lector de `datosAbiertos.ts` y el registro de `archivos.ts`.
import { registrarArchivo } from "./archivos.ts";
import { campo, esAproximado, numeroCampo, siNo, type Tabla } from "./datosAbiertos.ts";
import type { Sql } from "./db.ts";

/**
 * Nombres de columna posibles para cada dato, en orden de preferencia. Los
 * primeros cuatro y `oferta`/`monto` salen del contrato del PLAN (Fase 6); el
 * código de licitación, el organismo y el presupuesto NO están verificados
 * contra un encabezado real, por eso aceptan alternativas. Si ninguna existe,
 * `resolverColumnas` falla con un mensaje claro en vez de agregar basura.
 *
 * SIGUEN SIN VERIFICAR (2026-12-22): `CodigoOrganismo`, `Oferta seleccionada`,
 * `MontoLineaAdjudica` y `MontoEstimado`. El intento de leer solo el encabezado de
 * lic-da/2026-1.zip fue rechazado por la red del sandbox (host no permitido), asi
 * que no se toco ningun nombre. Verificar con el lector en streaming, leyendo solo
 * el encabezado, antes de la carga historica.
 */
export const COLUMNAS = {
  licitacion: ["CodigoExterno", "Codigo", "CodigoLicitacion"],
  organismo: ["CodigoOrganismo", "CodigoUnidad", "RutUnidad"],
  producto: ["CodigoProductoONU"],
  proveedor: ["RutProveedor"],
  precio: ["MontoUnitarioOferta"],
  seleccionada: ["Oferta seleccionada"],
  adjudicado: ["MontoLineaAdjudica"],
  presupuesto: ["MontoEstimado"],
} as const;

type Logica = keyof typeof COLUMNAS;
const OBLIGATORIAS: Logica[] = ["licitacion", "organismo", "producto", "proveedor", "precio", "seleccionada"];

export type Resueltas = Record<Logica, string | null>;

export function resolverColumnas(indice: Record<string, number>): Resueltas {
  const r = {} as Resueltas;
  for (const k of Object.keys(COLUMNAS) as Logica[]) {
    r[k] = COLUMNAS[k].find((c) => c in indice) ?? null;
  }
  const faltan = OBLIGATORIAS.filter((k) => r[k] === null).map((k) => `${k} (${COLUMNAS[k].join(" | ")})`);
  if (faltan.length) throw new Error(`Faltan columnas en el CSV de licitaciones: ${faltan.join(", ")}`);
  return r;
}

/** Cuantil con interpolación lineal (el método por defecto de Excel y numpy). `v` debe venir ordenado. */
export function cuantil(v: number[], q: number): number {
  if (v.length === 0) throw new Error("Cuantil de una lista vacía");
  const pos = (v.length - 1) * q;
  const base = Math.floor(pos);
  const resto = pos - base;
  return v[base + 1] === undefined ? v[base] : v[base] + resto * (v[base + 1] - v[base]);
}

export type AgregadoProducto = {
  producto: string;
  organismo: string;
  ofertas: number;
  proveedores: number;
  licitaciones: number;
  precioMediana: number;
  precioP25: number;
  precioP75: number;
  preciosAproximados: number;
  /** Suma del presupuesto de las licitaciones distintas del grupo (de la licitacion completa, no del producto). */
  presupuestoLicitaciones: number | null;
  adjudicado: number;
};

export type WinRate = { rut: string; ofertadas: number; ganadas: number };

export type ResultadoMes = {
  filas: number;
  licitaciones: number;
  productos: AgregadoProducto[];
  proveedores: WinRate[];
};

type Grupo = {
  precios: number[];
  aproximados: number;
  ruts: Set<string>;
  licitaciones: Set<string>;
  presupuestos: Map<string, number>;
  adjudicado: number;
};

/**
 * Lo adjudicado en las lineas del producto, como porcentaje del presupuesto de
 * TODAS las licitaciones donde aparece el producto, o `null` si no hay presupuesto.
 *
 * Es una COTA INFERIOR, no el porcentaje del presupuesto del producto: `MontoEstimado`
 * es el presupuesto de la licitacion completa y el CSV no dice cuanto toca a cada
 * linea, asi que no se puede prorratear sin inventar. Prometer mas que esto sesgaba
 * el dato hacia abajo en las licitaciones de varios productos. Mostrarlo como "hasta
 * ahora se adjudico al menos X % del presupuesto de las licitaciones que lo incluyen".
 */
export function porcentajeSobrePresupuestoDeLicitaciones(
  a: Pick<AgregadoProducto, "presupuestoLicitaciones" | "adjudicado">,
): number | null {
  return a.presupuestoLicitaciones && a.presupuestoLicitaciones > 0 ? (a.adjudicado / a.presupuestoLicitaciones) * 100 : null;
}

/**
 * Recorre la tabla y devuelve los agregados del mes. En memoria solo quedan los
 * precios del mes (números) y conjuntos de códigos; ninguna fila completa.
 */
export async function agregarMes(tabla: Tabla): Promise<ResultadoMes> {
  const col = resolverColumnas(tabla.indice);
  const ix = tabla.indice;
  const grupos = new Map<string, Grupo>();
  // (licitación, rut) -> ganó alguna línea
  const participaciones = new Map<string, boolean>();
  const licitaciones = new Set<string>();
  let filas = 0;

  for await (const fila of tabla.filas) {
    filas++;
    const lic = campo(fila, ix, col.licitacion!);
    const org = campo(fila, ix, col.organismo!);
    const prod = campo(fila, ix, col.producto!);
    const rut = campo(fila, ix, col.proveedor!);
    const precio = numeroCampo(fila, ix, col.precio!);
    if (!lic) continue;
    licitaciones.add(lic);
    // Sin proveedor o sin precio no hay oferta: es una línea de la licitación sin postulantes.
    if (!rut || precio === null || precio <= 0) continue;

    const gano = siNo(fila, ix, col.seleccionada!) === true;
    const clave = `${lic}\u0000${rut}`;
    participaciones.set(clave, (participaciones.get(clave) ?? false) || gano);

    if (!org || !prod) continue;
    const kg = `${prod}\u0000${org}`;
    let g = grupos.get(kg);
    if (!g) {
      g = { precios: [], aproximados: 0, ruts: new Set(), licitaciones: new Set(), presupuestos: new Map(), adjudicado: 0 };
      grupos.set(kg, g);
    }
    g.precios.push(precio);
    if (esAproximado(fila, ix, col.precio!)) g.aproximados++;
    g.ruts.add(rut);
    g.licitaciones.add(lic);
    if (col.presupuesto) {
      const p = numeroCampo(fila, ix, col.presupuesto);
      if (p !== null && p > 0) g.presupuestos.set(lic, p);
    }
    if (gano && col.adjudicado) g.adjudicado += numeroCampo(fila, ix, col.adjudicado) ?? 0;
  }

  const productos: AgregadoProducto[] = [];
  for (const [kg, g] of grupos) {
    const [producto, organismo] = kg.split("\u0000");
    const v = g.precios.sort((a, b) => a - b);
    let presupuestoLicitaciones: number | null = null;
    for (const p of g.presupuestos.values()) presupuestoLicitaciones = (presupuestoLicitaciones ?? 0) + p;
    productos.push({
      producto,
      organismo,
      ofertas: v.length,
      proveedores: g.ruts.size,
      licitaciones: g.licitaciones.size,
      precioMediana: cuantil(v, 0.5),
      precioP25: cuantil(v, 0.25),
      precioP75: cuantil(v, 0.75),
      preciosAproximados: g.aproximados,
      presupuestoLicitaciones,
      adjudicado: g.adjudicado,
    });
  }

  const porRut = new Map<string, WinRate>();
  for (const [clave, gano] of participaciones) {
    const rut = clave.split("\u0000")[1];
    const w = porRut.get(rut) ?? { rut, ofertadas: 0, ganadas: 0 };
    w.ofertadas++;
    if (gano) w.ganadas++;
    porRut.set(rut, w);
  }

  return { filas, licitaciones: licitaciones.size, productos, proveedores: [...porRut.values()] };
}

const LOTE = 1000;

/** Reemplaza los agregados del mes por los nuevos, en una transacción. */
export async function guardarMes(sql: Sql, anio: number, mes: number, r: ResultadoMes): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`delete from agregados_licitaciones where anio = ${anio} and mes = ${mes}`;
    await tx`delete from win_rate_proveedores where anio = ${anio} and mes = ${mes}`;
    for (let i = 0; i < r.productos.length; i += LOTE) {
      const filas = r.productos.slice(i, i + LOTE).map((a) => ({
        producto: a.producto,
        organismo: a.organismo,
        anio,
        mes,
        ofertas: a.ofertas,
        proveedores: a.proveedores,
        licitaciones: a.licitaciones,
        precio_mediana: a.precioMediana,
        precio_p25: a.precioP25,
        precio_p75: a.precioP75,
        precios_aproximados: a.preciosAproximados,
        presupuesto_licitaciones: a.presupuestoLicitaciones,
        adjudicado: a.adjudicado,
      }));
      await tx`insert into agregados_licitaciones ${tx(filas)}`;
    }
    for (let i = 0; i < r.proveedores.length; i += LOTE) {
      const filas = r.proveedores.slice(i, i + LOTE).map((w) => ({ rut: w.rut, anio, mes, ofertadas: w.ofertadas, ganadas: w.ganadas }));
      await tx`insert into win_rate_proveedores ${tx(filas)}`;
    }
  });
}

/**
 * Agrega y guarda un mes, y recién entonces lo anota en `archivos_procesados`
 * (si la corrida se cae antes, el mes se reprocesa entero).
 */
export async function procesarMes(sql: Sql, tabla: Tabla, anio: number, mes: number, etag?: string | null): Promise<ResultadoMes> {
  const r = await agregarMes(tabla);
  await guardarMes(sql, anio, mes, r);
  await registrarArchivo(sql, { fuente: "licitaciones", anio, mes, etag, filas: r.filas, registros: r.licitaciones });
  return r;
}

export type FilaAgregado = AgregadoProducto & { anio: number; mes: number; porcentajeSobrePresupuestoDeLicitaciones: number | null };

/** Agregados de un producto, del mes más nuevo al más viejo; opcionalmente de un solo organismo. */
export async function agregadosDeProducto(sql: Sql, producto: string, organismo?: string): Promise<FilaAgregado[]> {
  const filas = await sql<Record<string, string | number | null>[]>`
    select * from agregados_licitaciones
    where producto = ${producto} ${organismo ? sql`and organismo = ${organismo}` : sql``}
    order by anio desc, mes desc, organismo
  `;
  return filas.map((f) => {
    const a = {
      producto: String(f.producto),
      organismo: String(f.organismo),
      anio: Number(f.anio),
      mes: Number(f.mes),
      ofertas: Number(f.ofertas),
      proveedores: Number(f.proveedores),
      licitaciones: Number(f.licitaciones),
      precioMediana: Number(f.precio_mediana),
      precioP25: Number(f.precio_p25),
      precioP75: Number(f.precio_p75),
      preciosAproximados: Number(f.precios_aproximados),
      presupuestoLicitaciones: f.presupuesto_licitaciones === null ? null : Number(f.presupuesto_licitaciones),
      adjudicado: Number(f.adjudicado),
    };
    return { ...a, porcentajeSobrePresupuestoDeLicitaciones: porcentajeSobrePresupuestoDeLicitaciones(a) };
  });
}

/** Win rate de un proveedor sumando todos los meses guardados. */
export async function winRateDeProveedor(sql: Sql, rut: string): Promise<{ ofertadas: number; ganadas: number; tasa: number | null }> {
  const [f] = await sql<{ ofertadas: string | null; ganadas: string | null }[]>`
    select sum(ofertadas) as ofertadas, sum(ganadas) as ganadas from win_rate_proveedores where rut = ${rut}
  `;
  const ofertadas = Number(f?.ofertadas ?? 0);
  const ganadas = Number(f?.ganadas ?? 0);
  return { ofertadas, ganadas, tasa: ofertadas > 0 ? ganadas / ofertadas : null };
}
