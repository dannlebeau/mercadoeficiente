// Datos del panel que la extensión pinta dentro de Mercado Público (Fase 6,
// paso 6). Salen de la misma ficha que /licitacion/[codigo], así que los
// números coinciden con los de la página. Es solo lectura y todo es público.
import { agregadosDeProducto } from "./agregadosLicitaciones.ts";
import type { Sql } from "./db.ts";
import { fechaMercadoPublico } from "./fechas.ts";
import type { Ficha } from "./ficha.ts";
import { estadoTexto } from "./mercadoPublico.ts";
import { desglosarIva } from "./montos.ts";
import { MINIMO_OBSERVACIONES, PATRON_PRODUCTO, separarPorMinimo } from "./producto.ts";

/** Precio ofertado de un producto en licitaciones: un solo grupo (mes x organismo), con su n. */
export type PrecioProducto = {
  producto: string;
  /** Mes del grupo, `AAAA-MM`. */
  mes: string;
  /** `true` si el grupo es del mismo organismo que la licitación; `false` si es de otro. */
  mismoOrganismo: boolean;
  mediana: number;
  p25: number;
  p75: number;
  ofertas: number;
  proveedores: number;
  /** Enlace a /producto/[unspsc] con todos los grupos. */
  url: string;
};

export type Panel = {
  codigo: string;
  nombre: string | null;
  estado: string | null;
  organismo: string | null;
  moneda: string;
  montoTotal: number | null;
  montoNeto: number | null;
  /** ISO en UTC, o null si la fecha viene vacía o de relleno. */
  cierre: string | null;
  items: { producto: string | null; cantidad: number | null; unidad: string | null; adjudicadoA: string | null }[];
  /** Precios de los productos de la licitación; vacío si no hay base o ningún grupo llega al mínimo de ofertas. */
  precios: PrecioProducto[];
  fuente: "base" | "api";
  actualizado: string | null;
  /** Enlace a la ficha completa en el sitio. */
  url: string;
};

const MAX_ITEMS = 20;

function texto(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function numero(v: unknown): number | null {
  const n = Number(v);
  return v !== null && v !== undefined && v !== "" && Number.isFinite(n) ? n : null;
}

const MAX_PRECIOS = 5;

/**
 * Precio ofertado por producto, desde `agregados_licitaciones`. Por cada
 * producto toma UN grupo, sin sumar ni promediar medianas (no se puede): el
 * más reciente del mismo organismo con al menos MINIMO_OBSERVACIONES ofertas
 * y, si no hay, el más reciente de cualquier organismo (`mismoOrganismo` lo
 * dice). Un producto sin ningún grupo publicable no aparece.
 */
export async function preciosDePanel(sql: Sql, ficha: Ficha, origen: string): Promise<PrecioProducto[]> {
  const organismo = ficha.detalle.Comprador?.CodigoOrganismo;
  const codigos = [
    ...new Set((ficha.detalle.Items?.Listado ?? []).map((i) => String(i.CodigoProducto ?? "").trim()).filter((c) => PATRON_PRODUCTO.test(c))),
  ].slice(0, MAX_PRECIOS);
  const salida: PrecioProducto[] = [];
  for (const producto of codigos) {
    const { visibles } = separarPorMinimo(await agregadosDeProducto(sql, producto)); // del mes más nuevo al más viejo
    const propio = organismo ? visibles.find((f) => f.organismo === String(organismo)) : undefined;
    const g = propio ?? visibles[0];
    if (!g) continue;
    salida.push({
      producto,
      mes: `${g.anio}-${String(g.mes).padStart(2, "0")}`,
      mismoOrganismo: Boolean(propio),
      mediana: g.precioMediana,
      p25: g.precioP25,
      p75: g.precioP75,
      ofertas: g.ofertas,
      proveedores: g.proveedores,
      url: `${origen}/producto/${producto}`,
    });
  }
  return salida;
}

export function armarPanel(codigo: string, ficha: Ficha, origen: string, precios: PrecioProducto[] = []): Panel {
  const d = ficha.detalle;
  const moneda = d.Moneda ?? "CLP";
  const { total, neto } = desglosarIva(d.MontoEstimado);
  const items = (d.Items?.Listado ?? []).slice(0, MAX_ITEMS).map((i) => ({
    producto: texto(i.NombreProducto),
    cantidad: numero(i.Cantidad),
    unidad: texto(i.UnidadMedida),
    adjudicadoA: texto(i.Adjudicacion?.NombreProveedor),
  }));
  return {
    codigo,
    nombre: texto(d.Nombre),
    estado: estadoTexto(d.CodigoEstado, d.Estado),
    organismo: texto(d.Comprador?.NombreOrganismo),
    moneda,
    montoTotal: total || null,
    montoNeto: total && moneda === "CLP" ? neto : null,
    cierre: fechaMercadoPublico(d.Fechas?.FechaCierre)?.toISOString() ?? null,
    items,
    precios,
    fuente: ficha.fuente,
    actualizado: ficha.actualizado?.toISOString() ?? null,
    url: `${origen}/licitacion/${encodeURIComponent(codigo)}`,
  };
}
