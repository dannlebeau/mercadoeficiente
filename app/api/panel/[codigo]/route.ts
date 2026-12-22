import { NextResponse } from "next/server";
import { obtenerFicha, PATRON_CODIGO } from "@/lib/ficha";
import { db, hayBase } from "@/lib/db";
import { armarPanel, preciosDePanel, type PrecioProducto } from "@/lib/panel";
import { URL_SITIO } from "@/lib/sitio";

export const revalidate = 900;

// Sin CORS a propósito: la extensión llama desde su service worker con
// host_permissions sobre este dominio, no desde la página de Mercado Público.
export async function GET(_req: Request, ctx: { params: Promise<{ codigo: string }> }) {
  const codigo = decodeURIComponent((await ctx.params).codigo).trim().toUpperCase();
  if (!PATRON_CODIGO.test(codigo)) return NextResponse.json({ error: "Código inválido" }, { status: 400 });
  try {
    const ficha = await obtenerFicha(codigo);
    if (!ficha) return NextResponse.json({ error: "No encontrada" }, { status: 404 });
    let precios: PrecioProducto[] = [];
    if (hayBase()) {
      try {
        precios = await preciosDePanel(db(), ficha, URL_SITIO);
      } catch (error) {
        // Los precios son un extra: si fallan, el panel sale igual con la ficha.
        console.error("Error leyendo los precios del panel:", error instanceof Error ? error.message : error);
      }
    }
    return NextResponse.json(armarPanel(codigo, ficha, URL_SITIO, precios), {
      headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=3600" },
    });
  } catch {
    return NextResponse.json({ error: "No se pudo consultar Mercado Público" }, { status: 502 });
  }
}
