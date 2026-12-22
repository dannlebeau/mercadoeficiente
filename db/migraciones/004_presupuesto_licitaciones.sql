-- Renombra `presupuesto` a `presupuesto_licitaciones` en agregados_licitaciones.
--
-- `MontoEstimado` es el presupuesto de la licitacion COMPLETA, pero se suma
-- entero a cada grupo producto x organismo, mientras que `adjudicado` cuenta solo
-- las lineas de ese producto. Dividir uno por otro no es "el porcentaje del
-- presupuesto que el organismo adjudica en este producto": es una COTA INFERIOR
-- (lo adjudicado en el producto sobre el presupuesto de todas las licitaciones
-- donde aparece). El nombre nuevo dice lo que el dato es y no promete mas.
alter table agregados_licitaciones rename column presupuesto to presupuesto_licitaciones;
