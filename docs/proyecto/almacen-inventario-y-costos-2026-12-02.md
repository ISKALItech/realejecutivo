# Real Ejecutivo | Almacén, inventario y costos

**Estado:** Esta entrega se integra directamente sobre el piloto. No incluye controles empresariales de accesos/MFA, datos de demostración ni nuevas migraciones. Los registros previos se conservan.

## Qué conviene tomar de la competencia

| Referencia | Qué resuelve | Aplicación a Real Ejecutivo |
|---|---|---|
| [Fleetio: inventario](https://help.fleetio.com/parts-inventory/inventory-overview) y [costo promedio](https://help.fleetio.com/parts-inventory/advanced-inventory-valuation-average-cost-method) | Punto de reposición, existencias por ubicación y refacciones ligadas a órdenes; posibilidad de costear por ubicación. | Usar SKU, ubicación y mín/máx. Registrar salidas desde la orden para costear la unidad. |
| [Fracttal: Almacenes](https://help.fracttal.com/hc/es-es/articles/25149743918349-Almacenes) e [historial de movimientos](https://help.fracttal.com/hc/es-es/articles/25163077212685-Historiales-de-movimiento) | Separa entradas, salidas ligadas a órdenes, ajustes, traslados y compras; conserva trazabilidad. | Catálogo y un historial por artículo. Requerir folio en compras, motivo en ajustes y vincular la salida a una orden. No activar traslados ni gestionar múltiples bodegas sin necesidad. |
| [Odoo: conteo cíclico](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/warehouses_storage/inventory_management/cycle_counts.html), [reposición](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/warehouses_storage/replenishment/reordering_rules.html) y [valoración](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/inventory_valuation/cheat_sheet.html) | Conteos por ubicación, reglas mínimo/máximo y distinción entre métodos de valoración. | Contar familias críticas primero. Calcular sugerencias sin disparar compras. Acordar el método de costeo antes de usar las cifras como contabilidad. |

La recomendación no es copiar un ERP. Un solo almacén, una sola unidad base por artículo (pieza o litro) y ningún retiro sin una orden son suficientes para empezar. Con señal de demanda real se pueden añadir compras autorizadas, tránsito, escaneo y más almacenes.

## Qué hace cada persona

**Almacén.** Abre Artículos de almacén. Puede recibir, surtir o contar desde una pantalla; el buscador acepta nombre, código o ubicación. “Por surtir” conecta con la orden real y separa artículos de stock de piezas por pedido. “Por reponer” muestra existencia actual, demanda pendiente, saldo proyectado, faltante y sugerencia. También puede ir directo a la ficha, filtrar sin existencia/sin ubicación/sin costo y consultar el historial.

- **Recepción de compra:** registra proveedor, folio, fecha, artículo, cantidad y costo unitario en MXN; muestra cantidad × costo antes de guardar. El servidor no permite duplicar la combinación SKU/proveedor/folio de recepciones clasificadas, aunque cambie el uso de mayúsculas o espacios. Si una recepción tiene varias cajas del mismo SKU, consolídalas en la línea; si son entregas parciales separadas, usa un folio de recepción distinto. Comparte un criterio único de captura con Administración (no mezcles precios con y sin impuestos en la misma comparación).
- **Inventario inicial:** lo que realmente había al dar de alta el artículo. No se vuelve a contar como compra. Las demás entradas documentan su motivo; las entradas anteriores sin clasificación siguen visibles como históricas.
- **Surtir:** abre la orden, registra total entregado/devuelto y confirma vista previa del impacto en el saldo. El servidor aplica la diferencia y conserva actor, costo registrado y orden. Una devolución no elimina la salida anterior; recuperar una devolución exige motivo conforme a las reglas existentes. No se permite entregar más stock del disponible.
- **Conteo:** captura lo que se encontró físicamente y el motivo. Si cambió la existencia durante la operación, reabre el conteo y reconcilia. No se inventa un importe para la diferencia.

**Administración.** Abre Reporte de almacén. En Resumen revisa compras clasificadas, inventario inicial, entradas históricas, entrega/devolución/corrección, costo neto por unidad/artículo/orden, compras por proveedor, variaciones de precio y calidad del inventario. En Movimientos filtra por tipo, artículo, unidad o folio y exporta el resultado en CSV. El reporte no crea ni paga pedidos; usa los mismos datos operativos que Almacén. La vista consolidada aparece solo en Administración; Almacén conserva el acceso operativo a los costos que requiere para recibir y surtir.

## Cómo leer las cifras

| Indicador | Qué mide y qué no |
|---|---|
| Compras recibidas | Suma de cantidad × costo de entradas clasificadas como compras. No equivale a dinero pagado. Se separan inventario inicial, otras entradas y registros sin clasificación. Fecha de recepción. |
| Costo neto confirmado | Entregas − devoluciones + correcciones, al costo histórico guardado por la orden. Solo almacén, sin compras por pedido, combustible, servicios externos ni mano de obra. No se revaloriza el historial al entrar una factura nueva. |
| Valor estimado en estantes | Existencia actual positiva × costo de última entrada registrada, solo con un costo positivo. Se muestra cuántos artículos tuvieron costo de referencia y se señalan los saldos negativos. Es una referencia operativa, no un costo promedio ni una valoración contable. |
| Faltante y reposición | Proyectado = existencia − demanda pendiente de órdenes abiertas. Faltante = lo que no alcanza para ese compromiso. Cuando hay faltante o el proyectado llega al mínimo, sugiere lo necesario para atender el faltante y llegar al máximo (o mínimo si no hay máximo). No reserva, no cuenta material en tránsito ni hace pedidos. |
| Existencias sin uso reciente | SKU con saldo positivo y sin entregas registradas durante 90 días. Antes de eliminarlo, revisar criticidad y calidad del historial. |
| Cambios de precio | Compara las dos compras clasificadas recientes de un SKU. Verificar que condición comercial y presentación sean comparables. |
| Conteos con diferencia | Conteos con discrepancia sobre conteos realizados. Para corregir disciplina de captura, no para atribuir robos o causa. |

Saldo vigente no cambia cuando se filtra el periodo. Movimientos: 30 días, 90 días o historial. Fecha Tijuana para entregas/devoluciones/conteos. El CSV contiene todos los movimientos filtrados; no sumar indiscriminadamente compras con salidas, que responden a preguntas distintas.

## Orden sugerido de arranque

1. Hacer un corte físico inicial, sin duplicar SKU ni inventar costos. Ubicación breve como A-03-02. Priorizar frenos, llantas, filtros y lubricantes; marcar las refacciones críticas aunque se usen poco.
2. Capturar todas las entradas y salidas desde un mismo día durante dos semanas; corregir diferencias con motivo y revisar las órdenes sin surtir. No crear pedidos automáticos con datos recién cargados.
3. Revisar semanalmente órdenes comprometidas, artículos sin ubicación, más consumidos, diferencia de conteo, precio y tiempo real de entrega del proveedor. Cuando exista una muestra útil, estimar punto de reposición con demanda durante el tiempo de entrega más colchón acordado. No usar los máximos como presupuestos de compra.
4. Proponer **promedio ponderado móvil** para piezas homogéneas después de validar existencia y costo de apertura con Administración. Considerar lotes/PEPS cuando sea importante la trazabilidad o el vencimiento. No activar un método diferente retroactivamente. Órdenes de compra, recepciones parciales consolidadas por pedido, reservas y múltiples ubicaciones con saldos independientes quedan como fases posteriores.

Los datos de demostración se usan exclusivamente en una base local de prueba.

## Verificación del candidato original

- Builds de interfaz y servidor correctos. 107 pruebas de interfaz/dominio, 53 unitarias de servidor y 34 HTTP con PostgreSQL 17.12 aislado aprobadas.
- Navegador: Almacén móvil emulado recibe seis piezas por $1,920 MXN; surte nueve por $2,880 y devuelve dos por $640. El costo neto por orden quedó en $2,240. El valor estimado del saldo de los tres artículos de prueba quedó en $9,690. Se verificaron conteo, persistencia al recargar, CSV filtrado, acceso al reporte por Administración y tamaño de pantalla móvil y escritorio. No se probó con un iPhone físico.

## Verificación de la entrega sobre el piloto
- 107 pruebas de interfaz, 49 unitarias de servidor y 31 HTTP en PostgreSQL 17.12 aislado; ambos builds correctos.
- Chromium móvil emulado (390 px) y escritorio (1440 px): faltaban cuatro juegos de balatas, recepción por $3,920 y surtido de seis juegos por $5,880; recarga, reporte administrativo y exportación CSV comprobados. La base de prueba se aisló del piloto.
