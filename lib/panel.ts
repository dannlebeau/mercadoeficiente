// Datos del panel que la extensión pinta dentro de Mercado Público (Fase 6,
// paso 6). Salen de la misma ficha que /licitacion/[codigo], así que los
// números coinciden con los de la página. Es solo lectura y todo es público.
import { fechaMercadoPublico } from "./fechas.ts";
import type { Ficha } from "./ficha.ts";
import { estadoTexto } from "./mercadoPublico.ts";
import { desglosarIva } from "./montos.ts";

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

export function armarPanel(codigo: string, ficha: Ficha, origen: string): Panel {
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
    fuente: ficha.fuente,
    actualizado: ficha.actualizado?.toISOString() ?? null,
    url: `${origen}/licitacion/${encodeURIComponent(codigo)}`,
  };
}
