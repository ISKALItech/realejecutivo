# Real Ejecutivo: combustible, costos y prioridades
Base: `feat/render-piloto` en `4cc92910af6c6b40de45a316053e503743d22c7f`.

## Implementación
- **Chofer → Mis viajes → Registrar carga** después del Pre trip y antes del Post trip. Captura fecha/hora de la carga, odómetro, combustible, estación, folio, litros, importe, forma de pago y tanque lleno/parcial. El precio por litro se deriva. El servidor verifica titular, fecha no futura, no anterior a la salida en zona Tijuana (admite viajes prolongados), odómetro, duplicados y límites. Una captura incorrecta puede ser anulada por Administración con motivo, antes de enviar la liquidación. Un odómetro final menor a una carga activa no permite guardar Post trip.
- **Liquidación:** las cargas activas se incorporan una vez en servidor, incluso si uno abre un cliente antiguo. El formulario mantiene captura adicional para gastos/cargas omitidas y bloquea la doble captura por estación, odómetro, litros e importe. Se conserva la validación de acuerdos de comisión y anticipo. Viajes anteriores no se modifican. En la captura en ruta el efectivo puede marcarse contra el anticipo del titular o fuera de viáticos. La forma de asignar un anticipo compartido no se automatiza.
- **Administración → Revisiones:** control de cargas pendientes, sin folio y observadas. Administración coteja el ticket y puede completar un folio faltante; registra nota, actor y fecha. Taller, Almacén y otros choferes no reciben los importes de estas cargas. Los comandos conservan la auditoría y revisión transaccionales del JSONB. No cambia el esquema, no hay archivo de tickets ni pagos, y no se alteran importes de una liquidación ya enviada.
- **Rendimiento**: por unidad y tipo de combustible de lleno a lleno; todas las cargas parciales del intervalo cuentan, el llenado que abre el intervalo no. Una carga sin conciliar, cambio de tipo, retroceso de odómetro o carga histórica/manual sin folio vinculado interrumpe la medición. Mostrar importe comprado separado de importe de reposición atribuible. No inferir que no hay tickets omitidos ni atribuir un ciclo que abarca varios viajes a uno solo.
- **Margen directo:** si ciclos consecutivos y conciliados cubren los odómetros inicial y final con los llenados de ese viaje, importe capturado menos combustible atribuible, gastos y comisión bruta por operador. Si no hay cobertura, queda pendiente y no equivale a cero. Por destino se muestran únicamente los márgenes medidos y su cobertura, en ventanas de fecha de liquidación. No es utilidad neta y no congela un cierre contable.
- **Taller:** prioridades de circulación, órdenes abiertas y preventivos cercanos/vencidos (1,000 km para CAF, 7 días para revisiones de calendario), con acceso al historial de la unidad. No altera autorizaciones ni crea órdenes.
- **Almacén:** saldo registrado, demanda pendiente por orden, artículos con faltantes o bajo mínimo. No reserva ni compra piezas; no confundir saldo del sistema con un conteo físico nuevo.

## Ensayo con unidad ficticia
1. Chofer hace Pre trip a 1,000 km. Captura tres compras ficticias conciliables: lleno a 1,000 km, parcial de 30 L a 1,300 y lleno de 120 L a 1,600 (todas a $25/L). Guarda Post trip a 1,600 km y, al liquidar, verifica que no se vuelvan a capturar.
2. Administración coteja los folios. Esperado: 600 km / 150 L = 4 km/L y costo de reposición de $3,750 MXN. Si deja una parcial pendiente, no debe verse el ciclo como válido. Un ciclo con varios viajes puede producir rendimiento de flota sin habilitar un margen individual.
3. Para un viaje de $16,000, comisión de 16%, $1,500 de anticipo y $900 de gastos de viáticos, el pago estimado del titular es $1,960 y el margen directo es $8,790 si el combustible se compró a crédito y el ciclo cubre todo el viaje. El Post trip, la conciliación y la circulación son hechos separados.

## Próxima iteración
Importación/conciliación de tarjetas y telemetría; costo estimado y real de cotización, kilómetros vacíos, clientes y venta; costos fijos, llantas, depreciación; medir horas de espera por piezas y tiempos de proveedores antes de automatizar recomendaciones de compras. No aplicar un ahorro hipotético a los datos de Real Ejecutivo sin línea base.

## Validación
- Frontend: 98 pruebas aprobadas; compilación correcta.
- Backend: 49 pruebas unitarias aprobadas; compilación correcta.
- HTTP con PostgreSQL 17.12 temporal: 30 pruebas aprobadas, incluidas captura, persistencia, idempotencia, aislamiento por rol, conciliación con folio y liquidación sin doble conteo.
- El piloto publicado no se modificó y no se utilizaron datos operativos.
- Chromium con pantalla móvil emulada (390 × 844), en base aislada: inicio de sesión, captura de tres cargas, persistencia tras recarga y conciliación desde Administración. Se verificaron $8,790 MXN de margen directo y $1,960 MXN de neto a pagar. No se probó un iPhone físico.
