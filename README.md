# Montevideo en movimiento · mapa de transporte

![Hora pico en Montevideo: ómnibus según el horario, boletos por parada y velocidad en avenidas](media/movilidad.jpg)

**[Ver el mapa →](https://emilianogonlas.github.io/mapa-movilidad-mvd/)**

Un mapa en 3D con los datos abiertos de transporte de la Intendencia de Montevideo. Un reloj abajo recorre el día (o lo reproduce en dos minutos) y todas las capas cambian con la hora. Es el compañero del [mapa ambiental](https://emilianogonlas.github.io/mapa-ambiental-mvd/).

## Qué muestra

| Capa | Qué se ve |
|---|---|
| Ómnibus | Cada ómnibus del STM ubicado según el horario teórico por parada (no es GPS) |
| Boletos por parada | Columnas 3D con los boletos que se cortan en cada parada a esa hora, promedio de los días hábiles del último mes |
| Recorridos | Las líneas, con grosor según las salidas por día y color según los boletos |
| Tránsito en avenidas | Velocidad y vehículos por hora en los sensores de las principales avenidas |
| Bicicleta | Bicisendas, ciclovías, calles 30, bicicletarios y el conteo diario de la ciclovía |
| Siniestros, recarga STM y carga | Personas lesionadas en siniestros (2022), locales de recarga y zonas de circulación de carga |

## Cómo está hecho

- **Datos:** [Catálogo Nacional de Datos Abiertos](https://catalogodatos.gub.uy/dataset/?organization=intendencia-montevideo&groups=transporte), Intendencia de Montevideo, grupo Transporte.
- **Procesamiento:** `R/movilidad.R` descarga los datos y arma las capas en `docs/data/`. Los archivos grandes (unos 3 GB de viajes del STM por mes) solo se procesan cuando la Intendencia publica un mes nuevo. `config/movilidad_fuentes.csv` guarda direcciones de respaldo por si la API del catálogo no responde.
- **Actualización:** GitHub Actions corre el script todos los días a las 6:30 de Montevideo.
- **Mapa:** MapLibre GL JS con mapa de fondo de OpenFreeMap, publicado en GitHub Pages.

## A tener en cuenta

- Los ómnibus se mueven según el horario teórico publicado, no por GPS.
- Boletos y tránsito son promedios de los días hábiles del último mes publicado.
- La Intendencia solo publica siniestros de 2022.

---

Proyecto de Emiliano González.
