# Margen Valencia

Comparador para validar ofertas de compra y reventa directa en Amazon.es. La web está preparada para GitHub Pages y funciona en el navegador sin instalación ni cuentas de la aplicación.

## Búsqueda automática de juguetes

GitHub Actions ejecuta el escaneo los lunes, miércoles y viernes. Busca términos de juguetes en el catálogo en línea de Carrefour para el CP 46001, confirma precio y vendedor en la ficha y busca el mismo GTIN en Amazon.es. Para LEGO también admite una coincidencia inequívoca de marca y número de modelo, indicada en pantalla. El cálculo usa el menor precio total de una oferta nueva visible en Amazon y permite ajustar comisión, costes, beneficio, margen y ROI.

La clave de ReefAPI y el código de acceso se configuran como secretos de Actions. El escáner publica solo el resultado cifrado en la rama `resultados`. El enlace privado abre estos resultados en el navegador. La comisión inicial del 15 % y los gastos de 5 € son supuestos editables, y el permiso de venta depende de cada cuenta de Seller Central. La consulta del CP 46001 corresponde a la zona de entrega en línea. El escaneo cubre una muestra rotativa de búsquedas para limitar el consumo de créditos.

## Comparaciones manuales

1. Añade la oferta de un producto no perecedero o importa el CSV descargable.
2. Introduce el GTIN de ambas fichas, el ASIN, los dos precios observados y los costes por unidad de venta.
3. Comprueba el formato, la autorización de venta, la tienda y el stock antes de comprar.

El beneficio estimado resta al precio de venta la compra, las tarifas de Amazon y los costes adicionales. El ROI divide el beneficio entre la compra más los costes adicionales. La aplicación marca una candidata cuando los GTIN válidos coinciden, se han confirmado variante y permiso, las dos fechas son del día en Valencia y el beneficio positivo supera o iguala los filtros configurados.

## Datos

La aplicación guarda las comparaciones de cada usuaria en su navegador. Exporta el CSV para hacer una copia o llevar las comparaciones a otro dispositivo. La demo genera datos ficticios y se mantiene aparte de las comparaciones guardadas.

El CSV acepta coma o punto y coma como separador, fechas ISO (AAAA-MM-DD), importes con coma o punto decimal y valores sí/no para formato y permiso. Conserva los EAN como texto para evitar que una hoja de cálculo suprima ceros de la izquierda. Los valores incluyen precios por pack, si ese es el formato de venta. Para comprobar restricciones y estimar tarifas consulta [Amazon Seller Central](https://sellercentral.amazon.es/hz/fba/profitabilitycalculator/index?lang=es_ES).

La búsqueda automática usa [ReefAPI](https://reefapi.com/docs). Las restricciones y tarifas de una cuenta específica se consultan en Seller Central.
