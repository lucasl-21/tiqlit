# tiqlit

Haz una foto a la cuenta del restaurante, pasa el enlace y que cada uno marque lo que ha pedido. tiqlit calcula quién debe cuánto por Bizum.

## Qué hace

- **Lee el ticket en el navegador** con [Tesseract.js](https://github.com/naptha/tesseract.js). La foto no se sube a ningún sitio.
- **Permite repasar** platos, cantidades e importes, y avisa si la suma no cuadra con el total del ticket.
- **Se comparte con un enlace**, sin cuentas ni registro. Los cambios de cada persona aparecen en directo.
- **Reparte platos al centro**, unidades sueltas (2 de 4 cañas) y partes desiguales.
- **Cuadra al céntimo**: lo de todos más lo que falta por marcar suma siempre el total.

## Ponerlo en marcha

Necesitas Node 24 o posterior.

```bash
npm install
npm run dev      # http://localhost:5173
```

Para producción:

```bash
npm run build
npm start        # http://localhost:3000
```

| Variable | Por defecto | Para qué |
| --- | --- | --- |
| `PORT` | `3000` | Puerto del servidor |
| `DATA_DIR` | `data` | Carpeta de la base de datos SQLite |

Pruebas: `npm test` y `npm run typecheck`.

## Cómo está hecho

| Carpeta | Contenido |
| --- | --- |
| `shared/` | Dinero, reparto e interpretación del ticket. Funciones puras, sin dependencias |
| `server/` | API con Hono, SQLite y avisos en directo (SSE) |
| `src/` | Interfaz en React y preparación de la foto para el OCR |

**Dinero.** Los importes son céntimos enteros. El reparto usa fracciones exactas (`BigInt`) y redondea una sola vez, al final; los céntimos sueltos van a los restos más altos. Así, tres platos de 10 € entre tres personas son 10 € por cabeza, no 10,01 €.

**OCR.** Antes de leer, la foto se pasa a gris y se iguala la iluminación para compensar sombras.

## Límites conocidos

- La lectura falla más con tickets arrugados, muy borrosos o con mucho ruido. Por eso siempre hay un paso de repaso.
- Los platos no se pueden editar una vez creada la cuenta.
- Quien tenga el enlace puede ver y cambiar la cuenta. Las cuentas se borran a los 30 días.
- Bizum no se abre desde la web: tiqlit prepara el resumen para enviarlo.
