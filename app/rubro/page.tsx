import type { Metadata } from "next";
import Link from "next/link";
import { db, hayBase } from "@/lib/db";
import { listarRubros, type ItemDirectorio } from "@/lib/directorio";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Rubros de licitaciones públicas",
  description:
    "Licitaciones de Mercado Público agrupadas por rubro (segmento del clasificador UNSPSC): construcción, aseo, informática, salud y más.",
  alternates: { canonical: "/rubro" },
};

export default async function Rubros() {
  let rubros: ItemDirectorio[] = [];
  let errorBase = false;
  if (hayBase()) {
    try {
      rubros = await listarRubros(db());
    } catch (error) {
      console.error("Error listando rubros:", error instanceof Error ? error.message : error);
      errorBase = true;
    }
  }

  return (
    <>
      <nav className="migas" aria-label="Ruta">
        <Link href="/">Buscador</Link> › Rubros
      </nav>
      <h1>Rubros</h1>
      <p className="intro">
        Mercado Público clasifica cada producto o servicio con el código UNSPSC. Aquí cada rubro es un segmento de ese clasificador
        (los dos primeros dígitos), con las licitaciones que incluyen productos de ese segmento.
      </p>

      {!hayBase() || errorBase || rubros.length === 0 ? (
        <div className="aviso" role="status">
          {errorBase
            ? "El directorio no está disponible en este momento. Puedes seguir buscando por código de licitación."
            : "El directorio se está cargando con datos. Mientras tanto, busca por palabra o por código en el buscador."}
        </div>
      ) : (
        <ul className="lista-directorio">
          {rubros.map((r) => (
            <li key={r.codigo}>
              <Link href={`/rubro/${encodeURIComponent(r.codigo)}`}>{r.nombre}</Link>
              <span className="conteo">
                {r.abiertas.toLocaleString("es-CL")} abierta{r.abiertas === 1 ? "" : "s"} · {r.total.toLocaleString("es-CL")} en total
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
