# Libro de Ventas (app local de escritorio)

App local que lee las ventas de Microsoft Dynamics RMS, arma el **Libro de Ventas** y
genera el **Reporte de Impuestos** de las facturas que selecciones.

Todo corre en esta PC: no sube nada a internet y **solo lee** la base de datos (ningun
INSERT/UPDATE/DELETE).

## Como se usa

1. Doble clic en `run.cmd` (abre el navegador en http://localhost:4100).
2. Elige el periodo (o un atajo: Hoy / Esta semana / Este mes / Mes anterior) y pulsa **Cargar ventas**.
3. Marca las facturas que quieras. Si no marcas ninguna, se usan todas las visibles.
4. Exporta:
   - **Excel (.xlsx)**: 3 hojas - Libro de Ventas, Reporte de Impuestos y Detalle por tasa.
   - **CSV**: para el sistema contable.
   - **Imprimir / PDF**: vista formateada, con totales y lineas de firma ("Guardar como PDF" en el dialogo de impresion).

Cada archivo exportado tambien queda guardado en la carpeta `reportes\`.

## Configuracion

Boton **Configuracion** (o editando `config.json`):

- Datos fiscales de la empresa: nombre, RTN, direccion, telefono, CAI y rango autorizado.
- **Tasas de impuesto**: una por linea con formato `codigo | nombre | porcentaje`, por ejemplo
  `ISV15 | ISV 15% | 15`. El reporte agrupa por la tasa que cada articulo tiene asignada en RMS.
- **Los precios de RMS incluyen impuesto**: en esta instalacion es `Si`, por eso
  `base = importe - impuesto` (ej. L. 140 -> base 121.74 + ISV 18.26).
- Conexion SQL (`config.json` -> `sql`): servidor `192.168.100.3`, base `GABY`,
  autenticacion integrada de Windows.

## De donde sale cada cifra

| Columna | Origen en RMS |
|---|---|
| No. Factura | `Transaction.ReferenceNumber`, y si viene vacio el `TransactionNumber` |
| Base gravada | suma de `TransactionEntry.Price * Quantity` con `Taxable = 1`, menos el impuesto |
| Impuesto | `Transaction.SalesTax` |
| Exento | lineas con `Taxable = 0` |
| Exonerado | ventas a clientes con `Customer.TaxExempt = 1` |
| Descuento | `(FullPrice - Price) * Quantity` |
| Estado | `Status` / `RecallType` / total negativo -> valida, anulada, suspendida o devolucion |

Por defecto la tabla muestra **solo las validas**; el selector de Estado permite ver anuladas
y devoluciones.

## Archivos

```
libro-ventas/
  run.cmd              arranca la app
  config.json          empresa, tasas y conexion SQL
  src/rms-ventas.ps1   extractor de RMS (solo lectura, ASCII puro para PowerShell 5.1)
  src/calculo.js       normaliza y calcula bases, impuestos y totales
  src/exportar.js      genera .xlsx y .csv
  src/server.js        servidor local (puerto 4100)
  web/                 interfaz
  cache/               ultimas extracciones (temporal)
  reportes/            copias de lo exportado
```
