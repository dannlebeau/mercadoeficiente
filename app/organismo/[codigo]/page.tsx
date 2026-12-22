import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ListaLicitaciones } from "@/components/ListaLicitaciones";
import { buscar, PATRON_ORGANISMO } from "@/lib/busqueda";
import { db, hayBase } from "@/lib/db";
import { obtenerOrganismo, type FichaOrganismo } from "@/lib/directorio";
import { formatearFechaChile } from "@/lib/fechas";
import { formatearMonto } from "@/lib/montos";

export const revalidate = 3600;

type Props = { params: Promise<{ codigo: string }> };

async function codigoDe(props: Props): Promise<string> {
  return decodeURIComponent((await props.params).codigo).trim();
}

async function ficha(codigo: string): Promise<FichaOrganismo | null> {
  if (!PATRON_ORGANISMO.test(codigo) || !hayBase()) return null;
  try {
    return await obtenerOrganismo(db(), codigo);
  } catch (error) {
    console.error("Error leyendo el organismo:", error instanceof Error ? error.message : error);
    return null;
  }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const codigo = await codigoDe(props);
  const o = await ficha(codigo);
  if (!o) return { title: "Organismo comprador", robots: { index: false } };
  return {
    title: `Licitaciones de ${o.nombre}`,
    description: `${o.abiertas} licitaciones abiertas a ofertas y ${o.total} publicadas por ${o.nombre}${o.region ? ` (${o.region})` : ""} en Mercado Público.`,
    alternates: { canonical: `/organismo/${encodeURIComponent(o.codigo)}` },
  };
}

export default async function PaginaOrganismo(props: Props) {
  const codigo = await codigoDe(props);
  const o = await ficha(codigo);
  if (!o) notFound();

  const sql = db();
  const [abiertas, recientes] = await Promise.all([
    buscar(sql, { organismo: o.codigo, estado: "abiertas", orden: "cierre" }),
    buscar(sql, { organismo: o.codigo, estado: "todas", orden: "recientes" }),
  ]);
  const monto = o.monto_total === null ? null : Number(o.monto_total);

  return (
    <article>
      <nav className="migas" aria-label="Ruta">
        <Link href="/">Buscador</Link> › <Link href="/organismo">Organismos</Link> › {o.nombre}
      </nav>
      <h1>Licitaciones de {o.nombre}</h1>
      <p className="meta" style={{ marginBottom: 20 }}>
        <span className="etiqueta">{o.abiertas.toLocaleString("es-CL")} abiertas</span>
        <span>{o.total.toLocaleString("es-CL")} publicadas</span>
        {o.region && <span>{o.region}</span>}
        {o.comuna && <span>{o.comuna}</span>}
      </p>

      <section className="tarjeta">
        <h2>Resumen</h2>
        <dl className="datos">
          <dt>Abiertas a ofertas</dt>
          <dd>{o.abiertas.toLocaleString("es-CL")}</dd>
          <dt>Publicadas en total</dt>
          <dd>{o.total.toLocaleString("es-CL")}</dd>
          <dt>Monto estimado acumulado</dt>
          <dd>{formatearMonto(monto)}</dd>
          <dt>Última publicación</dt>
          <dd>{formatearFechaChile(o.ultima_publicacion)}</dd>
        </dl>
        <p style={{ fontSize: "0.85rem", color: "var(--texto-suave)", marginBottom: 0 }}>
          El total acumulado suma los montos estimados que informó el organismo, no lo efectivamente adjudicado. Cuenta solo lo que
          esta plataforma tiene guardado.
        </p>
      </section>

      <section aria-labelledby="titulo-abiertas">
        <h2 id="titulo-abiertas">Abiertas a ofertas</h2>
        {abiertas.filas.length === 0 ? (
          <p>Este organismo no tiene licitaciones abiertas en este momento.</p>
        ) : (
          <>
            <ListaLicitaciones filas={abiertas.filas} mostrarOrganismo={false} />
            {abiertas.total > abiertas.filas.length && (
              <p style={{ marginTop: 16 }}>
                <Link className="boton boton-secundario" href={`/?organismo=${encodeURIComponent(o.codigo)}`}>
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
          <ListaLicitaciones filas={recientes.filas} mostrarOrganismo={false} />
          <p style={{ marginTop: 16 }}>
            <Link className="boton boton-secundario" href={`/?organismo=${encodeURIComponent(o.codigo)}&estado=todas&orden=recientes`}>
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
