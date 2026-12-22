// Datos de la página pública /producto/[unspsc] (Fase 6, paso 8): cuánto se
// paga por un producto en las licitaciones, desde los agregados de Datos Abiertos.
//
// Regla del PLAN: cada número se muestra con su n y nunca con menos de 5
// observaciones. Las medianas y cuartiles no se pueden combinar entre grupos
// sin las filas (la mediana de medianas no es la mediana), así que la página
// muestra cada grupo (mes x organismo) con su propio n y no inventa un total.
import { agregadosDeProducto, type FilaAgregado } from "./agregadosLicitaciones.ts";
import type { Sql } from "./db.ts";

export const MINIMO_OBSERVACIONES = 5;
export const PATRON_PRODUCTO = /^\d{8}$/;

export type FilaProducto = FilaAgregado & { organismoNombre: string | null };

export type FichaProducto = {
  codigo: string;
  nombre: string | null;
  /** Grupos con al menos `MINIMO_OBSERVACIONES` ofertas, del mes más nuevo al más viejo. */
  filas: FilaProducto[];
  /** Grupos que se ocultaron por tener menos observaciones que el mínimo. */
  ocultos: number;
};

/** Separa los grupos que se pueden mostrar de los que tienen muy pocas observaciones. */
export function separarPorMinimo<T extends { ofertas: number }>(filas: T[]): { visibles: T[]; ocultos: number } {
  const visibles = filas.filter((f) => f.ofertas >= MINIMO_OBSERVACIONES);
  return { visibles, ocultos: filas.length - visibles.length };
}

/** `null` si el producto no tiene ningún grupo publicable (la página responde 404). */
export async function obtenerProducto(sql: Sql, codigo: string, limite = 100): Promise<FichaProducto | null> {
  if (!PATRON_PRODUCTO.test(codigo)) return null;
  const { visibles, ocultos } = separarPorMinimo(await agregadosDeProducto(sql, codigo));
  if (visibles.length === 0) return null;
  const filas = visibles.slice(0, limite);
  const codigos = [...new Set(filas.map((f) => f.organismo))];
  const nombres = await sql<{ codigo: string; nombre: string }[]>`
    select organismo_codigo as codigo, mode() within group (order by organismo_nombre) as nombre
    from licitaciones where organismo_codigo in ${sql(codigos)} and organismo_nombre is not null
    group by organismo_codigo`;
  const porCodigo = new Map(nombres.map((n) => [n.codigo, n.nombre]));
  const [p] = await sql<{ nombre: string | null }[]>`
    select mode() within group (order by nombre_producto) as nombre
    from items where codigo_producto = ${codigo} and nombre_producto is not null`;
  return {
    codigo,
    nombre: p?.nombre ?? null,
    filas: filas.map((f) => ({ ...f, organismoNombre: porCodigo.get(f.organismo) ?? null })),
    ocultos,
  };
}

/** Productos con al menos un grupo publicable, para el sitemap. */
export async function codigosProductos(sql: Sql, limite = 5000): Promise<string[]> {
  const filas = await sql<{ producto: string }[]>`
    select producto from agregados_licitaciones
    group by producto having max(ofertas) >= ${MINIMO_OBSERVACIONES}
    order by sum(ofertas) desc limit ${limite}`;
  return filas.map((f) => f.producto);
}
