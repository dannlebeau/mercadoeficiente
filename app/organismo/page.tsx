import type { Metadata } from "next";
import Link from "next/link";
import { db, hayBase } from "@/lib/db";
import { listarOrganismos, type ItemDirectorio } from "@/lib/directorio";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Organismos compradores del Estado",
  description:
    "Municipalidades, ministerios, hospitales y servicios públicos que licitan en Mercado Público, con cuántas licitaciones tienen abiertas.",
  alternates: { canonical: "/organismo" },
};

export default async function Organismos() {
  let organismos: ItemDirectorio[] = [];
  let errorBase = false;
  if (hayBase()) {
    try {
      organismos = await listarOrganismos(db());
    } catch (error) {
      console.error("Error listando organismos:", error instanceof Error ? error.message : error);
      errorBase = true;
    }
  }

  return (
    <>
      <nav className="migas" aria-label="Ruta">
        <Link href="/">Buscador</Link> › Organismos
      </nav>
      <h1>Organismos compradores</h1>
      <p className="intro">
        Cada organismo del Estado que publica en Mercado Público tiene su página con las licitaciones que están abiertas a ofertas.
        Entra al que te interesa o usa el buscador para cruzarlo con palabra clave, región o rubro.
      </p>

      {!hayBase() || errorBase || organismos.length === 0 ? (
        <div className="aviso" role="status">
          {errorBase
            ? "El directorio no está disponible en este momento. Puedes seguir buscando por código de licitación."
            : "El directorio se está cargando con datos. Mientras tanto, busca por palabra o por código en el buscador."}
        </div>
      ) : (
        <ul className="lista-directorio">
          {organismos.map((o) => (
            <li key={o.codigo}>
              <Link href={`/organismo/${encodeURIComponent(o.codigo)}`}>{o.nombre}</Link>
              <span className="conteo">
                {o.abiertas.toLocaleString("es-CL")} abierta{o.abiertas === 1 ? "" : "s"} · {o.total.toLocaleString("es-CL")} en total
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
