# Margen Valencia

Comparador para validar ofertas de compra y reventa directa en Amazon.es. La web está preparada para GitHub Pages y funciona en el navegador sin instalación ni cuentas de la aplicación.

1. Añade la oferta de un producto no perecedero o importa el CSV descargable.
2. Introduce el GTIN de ambas fichas, el ASIN, los dos precios observados y los costes por unidad de venta.
3. Comprueba el formato, la autorización de venta, la tienda y el stock antes de comprar.

El beneficio estimado resta al precio de venta la compra, las tarifas de Amazon y los costes adicionales. El ROI divide el beneficio entre la compra más los costes adicionales. La aplicación marca una candidata cuando los GTIN válidos coinciden, se han confirmado variante y permiso, las dos fechas son del día en Valencia y el beneficio positivo supera o iguala los filtros configurados.

## Datos

La aplicación guarda las comparaciones de cada usuaria en su navegador. Exporta el CSV para hacer una copia o llevar las comparaciones a otro dispositivo. La demo genera datos ficticios y se mantiene aparte de las comparaciones guardadas.

El CSV acepta coma o punto y coma como separador, fechas ISO (AAAA-MM-DD), importes con coma o punto decimal y valores sí/no para formato y permiso. Conserva los EAN como texto para evitar que una hoja de cálculo suprima ceros de la izquierda. Los valores incluyen precios por pack, si ese es el formato de venta. Para comprobar restricciones y estimar tarifas consulta [Amazon Seller Central](https://sellercentral.amazon.es/hz/fba/profitabilitycalculator/index?lang=es_ES).

La carga automática necesita fuentes autorizadas. Para Amazon, Selling Partner API ofrece catálogo, ofertas, tarifas y restricciones con autorización de vendedor. Para tiendas, comprueba que el proveedor cubra no perecederos, devuelva GTIN y permita filtrar o verificar precios por centro o zona de Valencia. Las credenciales y los datos sujetos a licencia deben gestionarse en un servidor con acceso controlado.
