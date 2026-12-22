import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ListaLicitaciones } from "@/components/ListaLicitaciones";
import { buscar, PATRON_RUBRO } from "@/lib/busqueda";
import { db, hayBase } from "@/lib/db";
import { obtenerRubro, type FichaRubro } from "@/lib/directorio";

export const revalidate = 3600;

type Props = { params: Promise<{ codigo: string }> };

async function codigoDe(props: Props): Promise<string> {
  return decodeURIComponent((await props.params).codigo).trim();
}

async function ficha(codigo: string): Promise<FichaRubro | null> {
  if (!PATRON_RUBRO.test(codigo) || !hayBase()) return null;
  try {
    return await obtenerRubro(db(), codigo);
  } catch (error) {
    console.error("Error leyendo el rubro:", error instanceof Error ? error.message : error);
    return null;
  }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const codigo = await codigoDe(props);
  const r = await ficha(codigo);
  if (!r) return { title: "Rubro", robots: { index: false } };
  return {
    title: `Licitaciones de ${r.nombre}`,
    description: `${r.abiertas} licitaciones abiertas a ofertas y ${r.total} publicadas en el rubro ${r.nombre} (segmento UNSPSC ${r.codigo}) de Mercado Público.`,
    alternates: { canonical: `/rubro/${encodeURIComponent(r.codigo)}` },
  };
}

export default async function PaginaRubro(props: Props) {
  const codigo = await codigoDe(props);
  const r = await ficha(codigo);
  if (!r) notFound();

  const sql = db();
  const [abiertas, recientes] = await Promise.all([
    buscar(sql, { rubro: r.codigo, estado: "abiertas", orden: "cierre" }),
    buscar(sql, { rubro: r.codigo, estado: "todas", orden: "recientes" }),
  ]);

  return (
    <article>
      <nav className="migas" aria-label="Ruta">
        <Link href="/">Buscador</Link> › <Link href="/rubro">Rubros</Link> › {r.nombre}
      </nav>
      <h1>Licitaciones de {r.nombre}</h1>
      <p className="meta" style={{ marginBottom: 20 }}>
        <span className="etiqueta">{r.abiertas.toLocaleString("es-CL")} abiertas</span>
        <span>{r.total.toLocaleString("es-CL")} publicadas</span>
        <span>Segmento UNSPSC {r.codigo}</span>
      </p>

      {r.categorias.length > 0 && (
        <section className="tarjeta">
          <h2>Qué incluye</h2>
          <ul style={{ marginBottom: 0 }}>
            {r.categorias.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="titulo-abiertas">
        <h2 id="titulo-abiertas">Abiertas a ofertas</h2>
        {abiertas.filas.length === 0 ? (
          <p>No hay licitaciones abiertas en este rubro en este momento.</p>
        ) : (
          <>
            <ListaLicitaciones filas={abiertas.filas} />
            {abiertas.total > abiertas.filas.length && (
              <p style={{ marginTop: 16 }}>
                <Link className="boton boton-secundario" href={`/?rubro=${encodeURIComponent(r.codigo)}`}>
                  Ver las {abiertas.total.toLocaleString("es-CL")} abiertas en el buscador
                </Link>
              </p>
            )}
          </>
        )}
      </section>

      {recientes.filas.length > 0 && (
        <section aria-labelledby="titulo-recientes" style={{ marginTop: 32 }}>
          <h2 id="titulo-recientes">Últimas publicadas</h2>
          <ListaLicitaciones filas={recientes.filas} />
          <p style={{ marginTop: 16 }}>
            <Link className="boton boton-secundario" href={`/?rubro=${encodeURIComponent(r.codigo)}&estado=todas&orden=recientes`}>
              Ver el historial en el buscador
            </Link>
          </p>
        </section>
      )}

      <p style={{ fontSize: "0.8rem", color: "var(--texto-suave)", marginTop: 32 }}>
        Fuente: Dirección ChileCompra (API pública de Mercado Público).
      </p>
    </article>
  );
}
