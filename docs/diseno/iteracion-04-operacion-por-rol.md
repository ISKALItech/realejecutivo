# Operación por rol y Resumen de Administración

## Qué cambia en el MVP

- Navegación agrupada, títulos con iconos, lenguaje de operación y estilos compartidos. El perfil determina lo que se muestra. Chofer, Taller y Almacén tienen accesos rápidos táctiles en móvil. Las opciones de datos ya no tapan acciones en la parte inferior.
- **Chofer:** «Mis viajes» abre al entrar. Cada tarjeta indica Salida, Ruta, Regreso y Liquidación. Los botones distinguen revisión de salida, registrar carga y revisión de regreso. El formulario indica cuántos puntos ya se respondieron, sin marcar respuestas automáticamente. El viaje muestra el acceso a fotos; la liquidación se puede encontrar por estado.
- **Taller:** «Revisiones» abre en Regresos de viaje. La pestaña Revisiones periódicas separa preventivos/CAF de los Post trip. Al abrir un caso se puede ir directo a la inspección de regreso. Aprobarla no autoriza circulación. Órdenes, reportes y expediente conservan sus permisos y reglas.
- **Almacén:** aterriza en Artículos, con Prioridades para comparar saldo y demanda. En móvil puede pasar a Órdenes desde la barra inferior. No se crea una reserva o compra automática.
- **Administración:** Resumen inicial exclusivo del rol, accesos a la bandeja de pendientes y paneles independientes para Liquidaciones, Combustible y Margen por destino. Las cargas pendientes se pueden buscar por unidad/estación/folio sin un límite fijo de ocho. Los casos de viaje y liquidaciones se pueden buscar por unidad, chofer, destino o folio.

## Qué mide Administración

| Indicador | Regla / fecha |
|---|---|
| Pendientes operativos | Todos los registros actuales que cumplen la condición; no se filtran por el periodo de desempeño. |
| Viajes en curso | Revisión de salida registrada y sin revisión de regreso. No es un GPS en vivo. |
| Circulación | Última decisión registrada por unidad. Sin evaluar se mantiene separado de No autorizada y de Autorizada. |
| Liquidaciones, importe y comisiones | Fecha de envío de liquidaciones. No confirma cobros o pagos. |
| Compras de combustible | Fecha de carga. Incluye cargas activas con y sin conciliación; excluye anuladas. |
| Rendimiento | Distancia total dividida entre litros totales de ciclos conciliados, por combustible; fecha de último llenado de cada ciclo. Nunca se promedian porcentajes o km/L por unidad. |
| Margen directo | Solo viajes liquidados con ciclos conciliados que cubren exactamente el recorrido. La cobertura se muestra con numerador y denominador. Sin medición no equivale a $0 ni utilidad neta. |
| Material interno | Salidas menos devoluciones confirmadas por fecha del movimiento, con sus costos registrados. |
| Servicios externos | Materiales + mano de obra externa por fecha del servicio. Se cuenta el registro una vez, aun vinculado a una orden interna. |
| Almacén | Saldo actual frente a demanda pendiente y mínimos configurados. No reserva ni compra. |

Periodos: últimos 30 o 90 días calendario, incluido hoy, o todo el historial. Zona de Tijuana. Un día sin movimiento no se rellena con ventas supuestas. «Actualizar resumen» consulta el servidor y conserva el periodo elegido. Si falla, avisa que sigue mostrando la última consulta. Las tarjetas no cambian órdenes, viajes, pagos ni permisos.

## Verificación y límites

No se modificaron autenticación, API, esquema, migraciones, reglas de comisión ni registros del piloto. Los cálculos reutilizan las funciones de dominio y la proyección existente de Administración. El tablero excluye cotizaciones, cobros confirmados, telemetría, costos fijos y costo por kilómetro vacío: no se derivan de la operación actual. Para incorporarlos se necesita capturar sus datos y definir cada indicador.

- Compilación de frontend correcta; 102 pruebas frontend y 30 pruebas HTTP con PostgreSQL temporal, ambas aprobadas.
- Navegador Chromium con cuenta y base ficticias: escritorio 1440 px, móvil emulado 390 px, controles de desbordamiento en 320 px en las vistas revisadas. Se verificó que el primer botón de revisión de Chofer queda visible a 390 × 844. Inicio, Pre, tres cargas, recarga, Post, liquidación ($1,960), aprobación por Taller sin autorizar circulación, acceso de Almacén a Órdenes, búsqueda y conciliación, periodo conservado tras actualizar, 4 km/L y $8,790 MXN de margen directo.
- No se probó un iPhone físico ni se desplegó esta entrega al piloto.
