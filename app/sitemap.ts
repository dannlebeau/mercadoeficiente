import type { MetadataRoute } from "next";
import { codigosParaSitemap } from "@/lib/busqueda";
import { db, hayBase } from "@/lib/db";
import { codigosDirectorio } from "@/lib/directorio";
import { codigosProductos } from "@/lib/producto";
import { URL_SITIO } from "@/lib/sitio";

export const revalidate = 3600;

// Un sitemap admite hasta 50.000 URLs; se dejan las 45.000 más recientes.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fijas: MetadataRoute.Sitemap = [
    { url: `${URL_SITIO}/`, changeFrequency: "hourly", priority: 1 },
    { url: `${URL_SITIO}/organismo`, changeFrequency: "daily", priority: 0.6 },
    { url: `${URL_SITIO}/rubro`, changeFrequency: "daily", priority: 0.6 },
    { url: `${URL_SITIO}/acerca-de`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${URL_SITIO}/privacidad`, changeFrequency: "yearly", priority: 0.2 },
  ];
  if (!hayBase()) return fijas;
  try {
    const [filas, directorio, productos] = await Promise.all([
      codigosParaSitemap(db()),
      codigosDirectorio(db()),
      codigosProductos(db()).catch(() => [] as string[]), // sin la migración 003 la tabla no existe
    ]);
    return [
      ...fijas,
      ...directorio.organismos.map((codigo) => ({
        url: `${URL_SITIO}/organismo/${encodeURIComponent(codigo)}`,
        changeFrequency: "daily" as const,
        priority: 0.5,
      })),
      ...directorio.rubros.map((codigo) => ({
        url: `${URL_SITIO}/rubro/${encodeURIComponent(codigo)}`,
        changeFrequency: "daily" as const,
        priority: 0.5,
      })),
      ...productos.map((codigo) => ({
        url: `${URL_SITIO}/producto/${encodeURIComponent(codigo)}`,
        changeFrequency: "weekly" as const,
        priority: 0.4,
      })),
      ...filas.map((f) => ({
        url: `${URL_SITIO}/licitacion/${encodeURIComponent(f.codigo)}`,
        lastModified: f.actualizado_en,
        changeFrequency: "daily" as const,
        priority: 0.7,
      })),
    ];
  } catch (error) {
    console.error("Sitemap sin licitaciones:", error instanceof Error ? error.message : error);
    return fijas;
  }
}
