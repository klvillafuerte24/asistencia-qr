# Pruebas automáticas

Requieren Node 18 o superior. No se conectan a tu proyecto de Supabase: usan un servidor simulado.

    npm i jsdom@24 @supabase/supabase-js@2

Coloca `app.js` e `index.html` en una carpeta e indica su ruta con WORK:

    WORK=/ruta/a/la/app node tests.js        # 24 pruebas con Supabase simulado
    WORK=/ruta/a/la/app node real-tests.js   # 20 recorridos con la librería real de Supabase
    WORK=/ruta/a/la/app node gps-check.js    # el modal del mapa sigue abriéndose
    WORK=/ruta/a/la/app node csv-test.js     # la exportación CSV no produce fórmulas

Con `MODE=observe` los recorridos reales describen lo que ocurre sin exigir resultados
(útil para comparar con una versión anterior).

Limitación conocida: jsdom no implementa `innerText`, así que las pruebas leen el estado interno
del GPS en lugar del texto que ve el alumno. No sustituyen una prueba en un celular real.
