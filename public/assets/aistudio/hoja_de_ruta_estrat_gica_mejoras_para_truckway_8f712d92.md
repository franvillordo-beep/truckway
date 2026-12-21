# Mejoras Estratégicas para TruckWay

Para que **TruckWay** pase de ser un buen prototipo a un producto de referencia para camioneros autónomos y pequeñas/medianas flotas en España y Europa, conviene atacar el proyecto en **6 frentes clave**:

## 1. De "Prototipo Local" a Red Viva en la Nube (Supabase)
* **El salto:** Conectar `supabase_schema.sql` de forma activa para que alertas de tráfico/radares, ocupación de parkings, colas en muelles y cargas de retorno se sincronicen entre todos los conductores en tiempo real.
* **Regla de frescura:** Aplicar caducidad automática en consultas (`expira_en > now()`) y pedir confirmación rápida de 1 toque (*"¿Sigue ahí?"* / *"¿Sigue libre?"*) para que el dato nunca engañe.

## 2. Datos Reales sin Inventos (Gasoil, Parkings y Cargas)
* **Gasoil real:** Integrar los precios oficiales de estaciones de servicio (por ejemplo, la API pública del Ministerio de Energía en España) y cruzarlos con la tarjeta de flota del usuario (*Solred, DKV, AS24, BP, Repsol*).
* **Parkings y servicios verificados:** Mantener siempre la ficha de Google Maps (valoración, reseñas, horario 24h, enlace directo) combinada con las 4 notas de camionero (*seguridad, duchas, comida, maniobra*).
* **Retorno en vacío inteligente:** Activar automáticamente la búsqueda de cargas cercanas cuando el conductor marque que vuelve sin carga, combinando bolsa comunitaria/propia con accesos rápidos a portales de carga web y cálculo de desvío + horas de tacógrafo.

## 3. Navegación Europea Segura (Copiloto + API Truck)
* **En el estado actual:** Mantener la regla de no simular giros ciegos de camión y usar las fichas por país (`ES, FR, DE, AT, CH, IT, UK, PT, PL, NO`) más el lanzador a GPS externo y el aviso de verificar gálibos, peso y ADR en el GPS oficial.
* **En la versión comercial:** Integrar una API especializada en vehículos pesados (como **HERE Truck Routing v8** o **TomTom Truck**) para calcular rutas reales según altura (`4,0 m`), peso (`40 t`), longitud (`16,5 m`), mercancías peligrosas (`ADR`), túneles y peajes.

## 4. Experiencia en Cabina (Manos Libres y Alto Contraste)
* **Menos toques, más voz:** Priorizar el dictado/lectura por voz para no distraer al volante, mantener `Wake Lock` activo y ofrecer **Modo Día / Noche** con botones amplios (`40–48 px+`).
* **Emergencias en 1 toque:** Mantener accesible el botón **`SOS`** con copia instantánea de coordenadas GPS y enlace de mapa para asistencia en carretera o emergencias.

## 5. Control de Rentabilidad y Jornada Real
* **No solo euros, también horas:** Mostrar siempre beneficio neto, `€/km` real, **horas totales estimadas trabajadas** (conducción según velocidad media de camión + pausas de tacógrafo de 45 min si supera 4 h 30 min + tiempos de carga/descarga) y **`€/hora` netos**.
* **Perfil realista por camión:** Permitir ajustar consumo real (`L/100 km`), coste fijo (`€/km`), tipo de remolque (*Lona, Frigo, Cisterna*) y gastos extra (peajes, esperas, pernocta) para que el cálculo refleje la realidad de cada empresa.

## 6. Modelo de Negocio Claro (Freemium + Flotas)
* **Gratis (Captación y comunidad):** Mapa con capas, alertas de carretera, consulta de parkings/gasolineras/restaurantes y reportes comunitarios.
* **Pro / Flota (Ingresos recurrentes):** Calculadora avanzada con horas y `€/h`, exportación de presupuesto en PDF, alertas de retorno en vacío, control de vencimientos (ITV, tacógrafo, seguros, tarjetas) y gestión multi-vehículo.