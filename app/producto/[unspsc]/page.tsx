import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db, hayBase } from "@/lib/db";
import { formatearMonto } from "@/lib/montos";
import { MINIMO_OBSERVACIONES, obtenerProducto, type FichaProducto } from "@/lib/producto";

export const revalidate = 3600;

type Props = { params: Promise<{ unspsc: string }> };

async function ficha(props: Props): Promise<FichaProducto | null> {
  const codigo = decodeURIComponent((await props.params).unspsc).trim();
  if (!hayBase()) return null;
  try {
    return await obtenerProducto(db(), codigo);
  } catch (error) {
    console.error("Error leyendo el producto:", error instanceof Error ? error.message : error);
    return null;
  }
}

const titulo = (p: FichaProducto) => p.nombre ?? `Producto UNSPSC ${p.codigo}`;

export async function generateMetadata(props: Props): Promise<Metadata> {
  const p = await ficha(props);
  if (!p) return { title: "Producto", robots: { index: false } };
  return {
    title: `Cuánto se paga por ${titulo(p)}`,
    description: `Precio unitario ofertado por ${titulo(p)} en licitaciones de Mercado Público, por organismo y mes, con el número de ofertas de cada dato.`,
    alternates: { canonical: `/producto/${encodeURIComponent(p.codigo)}` },
  };
}

export default async function PaginaProducto(props: Props) {
  const p = await ficha(props);
  if (!p) notFound();

  return (
    <article>
      <nav className="migas" aria-label="Ruta">
        <Link href="/">Buscador</Link> › Producto {p.codigo}
      </nav>
      <h1>Cuánto se paga por {titulo(p)}</h1>
      <p className="meta meta-ficha">
        <span>Código UNSPSC {p.codigo}</span>
        <Link href={`/rubro/${p.codigo.slice(0, 2)}`}>Rubro {p.codigo.slice(0, 2)}</Link>
      </p>

      <section className="tarjeta">
        <h2>Precio unitario ofertado en licitaciones</h2>
        <p className="nota">
          Precio por unidad de todas las ofertas, ganadoras y perdedoras, agrupadas por organismo y mes. La mediana
          y los cuartiles son de cada grupo: no se suman entre grupos. Solo se muestran grupos con al menos{" "}
          {MINIMO_OBSERVACIONES} ofertas.
        </p>
        <div className="tabla-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Mes</th>
                <th scope="col">Organismo</th>
                <th scope="col">Mediana</th>
                <th scope="col">Rango (cuartiles 1 a 3)</th>
                <th scope="col">Ofertas (n)</th>
                <th scope="col">Proveedores</th>
              </tr>
            </thead>
            <tbody>
              {p.filas.map((f) => (
                <tr key={`${f.organismo}-${f.anio}-${f.mes}`}>
                  <td>{String(f.mes).padStart(2, "0")}/{f.anio}</td>
                  <td>
                    {f.organismoNombre ? (
                      <Link href={`/organismo/${encodeURIComponent(f.organismo)}`}>{f.organismoNombre}</Link>
                    ) : (
                      `Organismo ${f.organismo}`
                    )}
                  </td>
                  <td>
                    {formatearMonto(f.precioMediana)}
                    {f.preciosAproximados > 0 && <div className="nota">{f.preciosAproximados} precios aproximados</div>}
                  </td>
                  <td>{formatearMonto(f.precioP25)} a {formatearMonto(f.precioP75)}</td>
                  <td>{f.ofertas.toLocaleString("es-CL")}</td>
                  <td>{f.proveedores.toLocaleString("es-CL")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {p.ocultos > 0 && (
          <p className="nota">
            Se ocultaron {p.ocultos} grupos con menos de {MINIMO_OBSERVACIONES} ofertas.
          </p>
        )}
      </section>

      <p className="nota seccion-aparte">
        Fuente: Datos Abiertos de la Dirección ChileCompra. Los montos de la fuente a veces vienen redondeados a dos o
        tres cifras. Las compras de Compra Ágil se suman en otra entrega.
      </p>
    </article>
  );
}
