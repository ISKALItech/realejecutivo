# Piloto en Render

El Blueprint raíz configura un servicio Node con la interfaz y la API bajo el mismo origen HTTPS. Usa PostgreSQL 17 administrado en la misma región, con conexiones externas deshabilitadas. Los planes declarados generan cobros. Revisa el costo que muestra Render antes de crear recursos.

## Activar el piloto

1. En el panel de Render, crea un Blueprint desde `ISKALItech/realejecutivo` y selecciona la rama `feat/render-piloto` y el archivo `render.yaml` de la raíz.
2. Confirma la región, los planes y el costo. Verifica el primer despliegue y que `/health` responda.
3. Render entrega `DATABASE_URL` por red interna y `RENDER_EXTERNAL_URL` como origen HTTPS. Si se añade un dominio propio, fija `FRONTEND_ORIGINS` al origen HTTPS exacto de ese dominio. Si deben funcionar ambos, sepáralos por coma.
4. Crea cuentas individuales desde el Shell del servicio. Usa usuarios ficticios durante el piloto. El seed de demostración de desarrollo está deshabilitado en producción.

Desde la raíz del repositorio en el Shell de Render, con Bash:

```bash
read -rsp 'Contraseña temporal individual: ' realejecutivo_user_password
printf '\n'
printf '%s' "$realejecutivo_user_password" |
  npm --prefix backend run db:user:create -- administrador ADMIN 'Administración del piloto'
unset realejecutivo_user_password
```

Para el resto de perfiles, los roles son `LEAD_MECHANIC`, `WAREHOUSE_CLERK` y `DRIVER`. El comando crea cuentas nuevas. Una segunda ejecución para el mismo usuario deja la cuenta existente intacta.

## Validación antes de incorporar datos reales

- Abrir la URL HTTPS de Render en escritorio y móvil. Validar las sesiones y permisos de los cuatro perfiles.
- Completar una inspección, una solicitud, una orden, un surtido con devolución y una decisión de circulación.
- Registrar un conteo físico, recargar y cuadrar el saldo contra el historial.
- Verificar la cobertura y la retención de respaldos del plan elegido. Restaurar a una instancia de prueba y comprobar inventario, órdenes abiertas y decisiones de circulación.
- Acordar quién administra accesos y atiende incidencias. El comando de alta cubre el primer piloto. La administración de bajas y recuperación de acceso requiere un procedimiento adicional.

El Blueprint mantiene desactivados los despliegues automáticos. Antes de publicar cambios posteriores, revisa las migraciones y despliega manualmente la revisión aprobada.
