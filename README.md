# Horario

Aplicación web instalable que reúne un reloj en tiempo real y un calendario de feriados argentinos. Está pensada para Mendoza y muestra los horarios de amanecer y atardecer de esa ubicación.

## Funciones

- Muestra hora, fecha y zona horaria detectadas por el dispositivo.
- Consulta servidores de hora en internet y muestra la diferencia con el reloj local.
- Muestra el amanecer y el atardecer de Mendoza.
- Permite navegar por meses y consultar los feriados argentinos, con una leyenda por tipo.
- Indica cuántos días faltan para el próximo feriado.
- Incluye una sección Herramientas debajo del calendario: temporizador por minutos o alarma a una hora local, con aviso sonoro y visual; pronóstico actual y de cinco días. Ambas herramientas se muestran plegadas en una fila compacta al abrir la aplicación y se expanden o cierran por separado. El temporizador sigue funcionando cuando se pliega su panel.
- Incluye tema claro y oscuro; recuerda la preferencia en el navegador.
- Puede instalarse como aplicación (PWA) en navegadores compatibles y conserva sus archivos principales para abrirse sin conexión.

## Uso

No requiere compilación ni dependencias de instalación. Para usarla, abrí `index.html` en un navegador o serví el repositorio con un servidor web que mantenga la ruta `/horario/`.

Para que la instalación PWA y el funcionamiento sin conexión estén disponibles, serví la aplicación por HTTPS o desde `localhost`. En el despliegue incluido en este repositorio, Nginx publica la aplicación en `/horario/`.

## Datos y conexión

La hora y la fecha principales se calculan con el reloj del dispositivo. La aplicación consulta servicios externos para comparar la hora y obtener los feriados de Nager.Date para Argentina. Los feriados se guardan temporalmente en el almacenamiento local del navegador. El amanecer y atardecer se calculan localmente, sin conexión ni clave de API, con las [ecuaciones aproximadas de NOAA](https://gml.noaa.gov/grad/solcalc/solareqns.PDF) y la zona horaria de Mendoza. Los horarios astronómicos pueden diferir de lo que se observa por las montañas y las condiciones atmosféricas.

La ubicación astronómica está configurada para Mendoza, Argentina (latitud `-32.889`, longitud `-68.845`).

El temporizador usa un plazo absoluto guardado localmente y vuelve a calcular el tiempo restante al reabrir la página. El sonido requiere una interacción del usuario y que el navegador permita audio. Al regresar al primer plano, Horario intenta reanudar el audio automáticamente y conserva el aviso vencido; si WebKit lo bloquea, la siguiente interacción puede recuperar un contexto nuevo. No se garantiza la alarma con la app cerrada, en segundo plano o con el dispositivo suspendido; en iPhone usá Reloj para alarmas que deban sonar en esas condiciones. El pronóstico usa [Open-Meteo](https://open-meteo.com/) (datos CC BY 4.0, uso no comercial), sin clave API. Por defecto consulta Mendoza y, si elegís «Usar mi ubicación», solicita permiso al navegador y envía solamente coordenadas redondeadas a dos decimales al proveedor. No guarda esas coordenadas de forma persistente. Consulta el pronóstico cada diez minutos mientras el panel esté abierto y la página visible; al regresar tras una suspensión, consulta de inmediato si han pasado diez minutos. La frecuencia de actualización de los datos depende de Open-Meteo. El panel incluye accesos a Mendoza por Mí, el SMN y Contingencias Climáticas para consultar alertas oficiales. No integra ni sustituye las notificaciones de esos servicios.

La versión se muestra junto al reloj. La aplicación instalada consulta la versión publicada al abrirse, volver al primer plano y periódicamente, con un botón para comprobar actualizaciones manualmente. Si una alarma está activa, aplaza la recarga hasta que se cancele o se detenga. Las versiones anteriores pueden requerir cerrar y volver a abrir la app una vez para recibir este mecanismo. La caché de la PWA se renueva por versión y conserva el funcionamiento sin conexión.

## Tecnologías

- HTML, CSS y JavaScript del navegador, sin proceso de compilación.
- Bootstrap 5 para estilos y diseño adaptable.
- Service worker y `manifest.webmanifest` para las funciones PWA.

## Pruebas

Se usa el test runner integrado de Node.js, sin dependencias adicionales. Desde la raíz de este repositorio, ejecutá:

```sh
node --test tests/*.test.js
```

GitHub Actions ejecuta estas pruebas automáticamente en cada `push` o `pull request` de este repositorio, y también permite iniciarlas manualmente. Las pruebas cubren la clasificación de feriados, la conversión de horarios al formato de 24 horas y el cálculo de amanecer/atardecer.

## Licencia

Este proyecto está bajo la licencia MIT. Consultá el archivo [LICENSE](./LICENSE).
