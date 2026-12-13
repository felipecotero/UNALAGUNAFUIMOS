# La Laguna que Fuimos · V3

[Entrar al viaje](https://felipecotero.github.io/UNALAGUNAFUIMOS/) · [Abrir el atlas 2D](https://felipecotero.github.io/UNALAGUNAFUIMOS/v3/?vista=2d)

¿Cómo sonaba la Sabana antes de que existiera Bogotá? Este viaje de *La ciudad suena a agua*, parte de la Beca Arquitectura Sonora, reúne el relieve de la cuenca alta del río Bogotá, la memoria oral, dos planos históricos, el crecimiento urbano y tres relatos sonoros.

## Recorrer el tiempo

Elige una parada o pulsa ▶ para recorrer las siete en orden. Puedes pausar, explorar un lugar, variar el agua y seguir desde allí. La mira recupera el encuadre de la época. En **Comparar**, arrastra la división para ver el mismo lugar en dos mapas que comparten escala y posición. El menú superior derecho permite elegir el segundo mapa. En **Guía y fuentes**, pulsa **Copiar enlace a esta parada** para compartir la época, la cota del agua y la comparación.

- [Ver Santafé en 1791 frente a Bogotá en 1938](https://felipecotero.github.io/UNALAGUNAFUIMOS/v3/?epoca=1791&comparar=1938&vista=2d)
- [Comparar la huella urbana de 1985 y 2015](https://felipecotero.github.io/UNALAGUNAFUIMOS/v3/?epoca=1985&comparar=2015&vista=2d)
- [Volver a llenar la laguna sobre Bogotá](https://felipecotero.github.io/UNALAGUNAFUIMOS/v3/?epoca=hoy&agua=2600)

| Parada | Qué puedes explorar |
| --- | --- |
| [Laguna](https://felipecotero.github.io/UNALAGUNAFUIMOS/v3/?epoca=laguna) | Recreación del antiguo lago sobre el relieve de hoy. |
| [Sabana muisca](https://felipecotero.github.io/UNALAGUNAFUIMOS/v3/?epoca=muisca) | Poblaciones aproximadas, ríos y un esquema de los camellones. La apertura del Tequendama interpreta el relato de Bochica. |
| [1791](https://felipecotero.github.io/UNALAGUNAFUIMOS/v3/?epoca=1791) | Plano de Santafé de Domingo Esquiaqui, en su versión de 1816. |
| [1938](https://felipecotero.github.io/UNALAGUNAFUIMOS/v3/?epoca=1938) | Plano aerotopográfico del Instituto Geográfico Militar. |
| [1985](https://felipecotero.github.io/UNALAGUNAFUIMOS/v3/?epoca=1985) | Primera huella urbana de la serie WSF Evolution. |
| [2015](https://felipecotero.github.io/UNALAGUNAFUIMOS/v3/?epoca=2015) | Último corte anual de la serie. Usa **Mapa** para explorar los años intermedios. |
| [Hoy](https://felipecotero.github.io/UNALAGUNAFUIMOS/v3/?epoca=hoy) | En 3D, imagen reciente de fechas variables según la zona. En el atlas, relieve actual y huella de 2015. Prueba a llenar la laguna sobre la ciudad. |

Las paradas no tienen distancias temporales uniformes. El nivel del agua es un control independiente. Vincularlo al paso del tiempo es una licencia narrativa. El antiguo lago, los cultivos muiscas y la expansión urbana corresponden a períodos distintos.

## Explorar y escuchar

- **Agua** permite cambiar la altura de la superficie entre 2540 y 2800 m sobre el nivel del mar. También funciona Alt + rueda sobre el mapa. En 3D, **Navegar en balsa** te lleva frente al cerro de Majuy. Si falta agua para navegar, esta opción vuelve a llenarla hasta 2600 m.
- **Lugares** contiene catorce miradores y parajes. En vuelo, arrastra para desplazarte y usa la rueda o dos dedos para acercarte. Con doble clic sobre el territorio puedes ir a pie o en balsa. Para caminar usa las flechas, W A S D, Shift para acelerar o los controles táctiles.
- **Mapa** ofrece capas de referencia, curvas de nivel, nieve, luz y atmósfera. El modo automático reduce el coste gráfico en pantallas pequeñas o si detecta una frecuencia de cuadros baja. Puedes elegir una calidad fija.
- **Sonido** combina viento, agua, gotas, cascada y ciudad en tiempo real. Los relatos conservan su punto durante la visita. La mezcla baja el ambiente mientras hay voz.
- **Guía y fuentes** contiene la opción de reducir movimiento. También se respeta la preferencia del sistema al iniciar. En la línea de tiempo, usa las flechas, Inicio o Fin. Escape cierra controles y permite detener la reproducción.

## Ejecución

No hay una fase de compilación. Desde la raíz del repositorio, ejecuta el servidor y abre [la experiencia local](http://localhost:8000/v3/).

```sh
python3 -m http.server 8000
```

El vuelo utiliza CesiumJS 1.117, WebGL, Cesium World Terrain o ArcGIS y las imágenes de Esri. Si no hay un proveedor de terreno, el visor construye una malla con el modelo de elevación local. Si no carga el motor 3D, el atlas permite seguir explorando. En un navegador moderno, también puedes abrir `v3/index.html` directamente desde la copia completa del proyecto para usar el atlas y los audios locales.

## Datos y límites de interpretación

- `data/sabana_dem.bin` contiene 400 × 420 cotas en metros, con la fila norte primero, a intervalos de 0,0025° (unos 280 m). La máscara usa conectividad por cuatro vecinos desde cinco semillas, un perímetro aproximado y una cota de exclusión en el cañón del Tequendama. Las mediciones son orientativas. El ejercicio no sirve para evaluar riesgo de inundación.
- `data/planos/` conserva los [planos de 1791/1816](https://commons.wikimedia.org/wiki/File:Plano_de_Bogot%C3%A1_1816.jpg) y [1938](https://www.bibliotecadigitaldebogota.gov.co/resources/2085589/), de dominio público y georreferenciados por puntos de control. Las alineaciones son aproximadas.
- `data/wsf_year.png` es un recorte de [WSF Evolution, DLR](https://geoservice.dlr.de/eoc/ogc/stac/v1/collections/WSF_Evolution?f=html) bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Se representa en ocre. Cero indica que no se detectó urbanización y los códigos 1–31 corresponden a 1985–2015. No se fechan construcciones individuales. Las imágenes de [Catastro Bogotá](https://serviciosgis.catastrobogota.gov.co/arcgis/rest/services/imagenes) se piden en 3D por separado, según disponibilidad.
- Los reflejos se estiman siguiendo rayos contra la malla de elevaciones. Las nubes y la neblina se integran por pasos hasta la superficie visible. La simulación representa el cielo y las laderas y no modela edificios individuales.
- Las fuentes sobre [el lago de la Sabana](https://revistas.unal.edu.co/index.php/cal/article/view/35043), [el paisaje agrícola muisca](https://revistas.unal.edu.co/index.php/achsc/article/view/95666) y [la leyenda de Bochica](https://www.culturarecreacionydeporte.gov.co/es/bogotanitos/cuenta-la-leyenda/leyenda-de-bochica) también se pueden consultar desde la guía.
- La portada procede de la postal *Del lago que éramos*, del archivo del proyecto. Los tres relatos están en `audio/`.

## Mantenimiento

La entrada principal conduce a `v3/` y conserva los enlaces a las distintas épocas. La [versión anterior](https://github.com/felipecotero/UNALAGUNAFUIMOS/tree/926c64b) sigue en el historial. Para revisar la interfaz en varios tamaños de pantalla abre [la prueba de pantallas](https://felipecotero.github.io/UNALAGUNAFUIMOS/tests/pantallas.html). Los módulos de `js/` separan la interfaz y el tiempo, el motor de agua, el atlas, el sonido y el renderizado 3D. Los demás HTML históricos de la raíz se conservan como prototipos. El sitio de GitHub Pages omite seis archivos de edición e instalación de `SUBPRODUCTOS` incluidos en `_config.yml`. Los originales siguen disponibles en el repositorio.

La versión 3.0.1 lee primero las dos grillas comprimidas de `data/local.js`. Si esa copia falla, solicita los originales y reintenta una vez sin reutilizar la respuesta guardada. Para regenerar el paquete comprimido después de modificar el modelo de elevación o la imagen WSF y luego verificar la cuenca, las fechas y los recursos, usa Python 3 y Node.js 20 o superior.

```sh
python3 scripts/datos-locales.py
node --test tests/*.test.cjs
```
