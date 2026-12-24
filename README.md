# Margen Valencia

Comparador automático de juguetes de Carrefour, Alcampo, El Corte Inglés y Toy Planet frente a Amazon.es.

## Uso

Abre el enlace privado en GitHub Pages. **Buscar ahora** lanza un escaneo a través del servicio de Render. GitHub Actions también publica resultados cifrados los lunes, miércoles y viernes. Se puede ejecutar el flujo desde GitHub con permisos de escritura si Render está fuera de servicio.

Elige **Más rentable**, **Medio** o **Menos rentable**. Los filtros rellenan automáticamente los umbrales de beneficio, margen y ROI. Los costes y las comisiones se ajustan en el desplegable. **Ver todas las comparaciones** muestra también las pérdidas. Si la tienda no devuelve el envío, se usa la reserva editable y se identifica en pantalla.

## Cobertura

Carrefour y Alcampo se consultan con la zona de entrega 46001 de Valencia. El Corte Inglés y Toy Planet devuelven catálogo online español. La disponibilidad física de cada centro se verifica en la tienda. El escáner combina páginas de rebajas y páginas rotativas, da prioridad a los descuentos y reparte la revisión de fichas entre tiendas. El límite de consultas protege el saldo de ReefAPI, por lo que un escaneo cubre una muestra de los catálogos.

El cruce utiliza GTIN verificado o, en LEGO, coincidencia única de marca y número de modelo. Amazon.es se compara con el menor total visible en una oferta nueva. El sistema excluye precios de compra de vendedores externos en los grandes almacenes y promociones condicionadas a cantidades, vales o membresía. Consulta la rentabilidad y las restricciones para tu cuenta en Seller Central.

## Publicación

GitHub Pages sirve la interfaz desde la rama principal. GitHub Actions usa los secretos `REEF_API_KEY` y `MARGEN_FEED_ACCESS` para escribir el resultado cifrado en la rama `resultados`. Render ejecuta `node server.mjs`, con `REEF_API_KEY` y el resumen SHA-256 de la clave de acceso en `ACCESS_SHA256`. El servidor acepta una búsqueda activa a la vez y reutiliza su resultado reciente mientras la instancia sigue operativa.
