# Chofer: inspecciones de viaje, aprobación y evidencia
## Flujo
1. En los viajes nuevos, Pre trip y Post trip piden los mismos puntos físicos y mecánicos visuales/funcionales, además del formato que configure la empresa. Se conserva la versión del checklist en el viaje. Los casos históricos no se reescriben.
2. Un golpe que ya está registrado se consulta en «Estado de la unidad». Para agregar una foto, abre el golpe y elige «Tomar o elegir foto». Para un golpe nuevo, marca un punto como «Con falla» y selecciona el tipo «Golpe». Describe el hallazgo, guarda la revisión y en el detalle abre «Estado de la unidad» para adjuntar la evidencia. Reportar no significa haber causado el golpe.
3. Al registrar Post trip, la revisión queda pendiente. Taller o Administración abre el detalle, revisa y confirma «Aprobar Post trip». Se registra quién aprobó, cuándo y su nota opcional. Aprobar el checklist no autoriza a circular ni repara incidencias. Liquidación conserva su validación administrativa separada.
4. Taller y Administración consultan el historial fotográfico en «Historial de la unidad» y pueden filtrar por el chofer del viaje. El historial identifica quién adjuntó la foto y el viaje/etapa cuando se conoce. Para golpes históricos, el personal puede agregar la primera foto desde el detalle del golpe en el expediente.
## Almacenamiento
Las fotos están en PostgreSQL, no en el snapshot general ni en una carpeta pública. El chofer accede por un viaje propio de esa unidad y no ve nombres de otros reportantes. Después de la aprobación ya no puede agregar fotos desde ese viaje. Taller y Administración pueden completar el expediente. El límite es ocho fotos JPEG de hasta 1 MB por golpe, comprimidas desde el navegador. La galería se pagina.
## Antes de publicar
Aplicar la migración aditiva en una base de prueba, comprobar respaldo y restauración, abrir el viaje desde celular, adjuntar una foto, recargar y confirmar autorización de lectura y aprobación con las cuentas de prueba. Ensayar con datos ficticios. Los nombres y puntos base no sustituyen el formato ni los procedimientos de seguridad de Taller.

## Validación aislada del 02/12/2026
- PostgreSQL 17.12: se aplicaron las seis migraciones en una base vacía. En una base separada con una unidad, una orden y un viaje ficticios históricos, la migración final agregó la tabla sin cambiar el estado operativo ni su revisión.
- HTTP con PostgreSQL: 29 pruebas aprobadas. La nueva regresión verifica la captura Pre/Post, la persistencia y lectura exacta de la foto, la negativa a otro chofer y a otra unidad, el filtro de Administración por chofer, y la aprobación por Taller con autor y nota auditados. El chofer puede seguir consultando la evidencia tras aprobarse el Post, pero no cargar más desde ese viaje.
- No se utilizó Render ni información operativa. Falta verificar desde un celular físico la selección/cámara, compresión y navegación.
