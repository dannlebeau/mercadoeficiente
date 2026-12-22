"use client";

import { useEffect } from "react";
import { permiteMenuContextual } from "@/lib/menuContextual";

/**
 * Bloquea el click derecho en la página, salvo sobre enlaces y campos de texto
 * (ver lib/menuContextual.ts, que explica por qué y qué NO protege esto).
 *
 * No pinta nada: solo escucha el evento mientras la página está montada.
 */
export function BloqueoMenu() {
  useEffect(() => {
    function alAbrirMenu(evento: MouseEvent) {
      if (permiteMenuContextual(evento.target as Element | null)) return;
      evento.preventDefault();
    }
    document.addEventListener("contextmenu", alAbrirMenu);
    return () => document.removeEventListener("contextmenu", alAbrirMenu);
  }, []);

  return null;
}
