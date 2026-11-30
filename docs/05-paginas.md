# 05 · Páginas

Orden de la barra lateral. Para cada página: qué hace, de dónde saca los datos, y límites o ideas conocidas.
**URLs** (router de Angular, `app.routes.ts`): `/resumen`, `/gastos`, `/activos`, `/calendario`, `/mensual`, `/distribucion`,
`/composicion`, `/comparar`, `/movimientos`, `/ventas`, `/inmobiliario`, `/cierres`, `/objetivos`, `/perfil-riesgo`, `/noticias`,
`/sentimiento`, `/valoraciones`, `/formula-magica`, `/apuestas`. `/` abre la última página usada; una URL desconocida
u oculta para el usuario lleva a `/resumen`. Cada página se descarga al abrirla.
Al cambiar una página, **actualiza su sección** (y la fecha).

---

## Barra lateral · `app.html` · act. 2026-11-24
- Páginas (`app.routes.ts`), **"Ocultar importes"** (ojo de privacidad, tecla H; ver [06](06-diseno.md)), "+ Nuevo
  movimiento" (tecla N), patrimonio y usuario con "Salir".

## Web de presentación · `front/site` · nueva 2026-11-28
- Página estática (HTML, CSS y un JS pequeño, sin Angular) en https://quiquealonso.github.io/finanzas/, como las de
  PanGestion, Stockly y Gestor de campos: problema, funciones, pantallas (capturas de la demo), fiscalidad, seguridad,
  cómo empezar, tecnología, preguntas y enlaces a la demo (`/demo/`) y a la app (`/app/`).
- CSP propia en `<meta>` (sin scripts inline, solo fuentes de Google). Animación de entrada desactivada con
  «reducir movimiento». Las capturas se amplían al pulsarlas.
- Capturas: `node front/scripts/capturas.mjs` con el front arrancado y Playwright (variable `PLAYWRIGHT` con la ruta
  de su `node_modules/playwright`). Solo con la demo (cartera inventada).

## Demo guiada · `front/src/app/demo/` · nueva 2026-11-25
- **Para quién**: alguien que entra por primera vez (p. ej. el profesor). Botón «✦ Probar la demo guiada» en la entrada,
  y la web pública de GitHub Pages (siempre en demo, no hay back ahí).
- **Datos**: cartera ficticia del usuario `demo` (fondos indexados, ETFs, acciones, cripto, oro, inmobiliario; 5 bancos;
  desde enero de 2024 con precios reales). Se guardan sus respuestas de la API en `front/public/demo/*.json` y
  `demo.interceptor.ts` contesta con ellas: **no se llama a ningún servidor**. Los cambios se aceptan y se olvidan
  (aviso «los cambios no se guardan»); el perfil de riesgo y los fondos guardados se recuerdan en el navegador.
- **Simulado**: el buscador de fondos (búsqueda real hecha antes, una por perfil, con zona Global; se reproduce paso a
  paso) y la importación del correo (4 correos de ejemplo: nueva, dudosa, dos que ya tienes).
- **Tour** (`tour-steps.ts`, 39 pasos): bienvenida «¿Eres nuevo invirtiendo?» → test de perfil (el tour espera a que
  acabes) → resultado, peso en bolsa, «Analizar mejores opciones», Mis fondos → recorrido por todas las páginas →
  ojo de privacidad, nuevo movimiento → fin (seguir explorando, repetir, salir). Foco morado sobre el elemento
  (`data-tour="…"` en las plantillas), burbuja con capítulo y progreso; la página sigue funcionando debajo; si se abre
  un diálogo, el tour se queda en pausa. Bloques grandes (tablas, calendario): si ya empiezan en la mitad de arriba
  no se desplaza nada; si no, su cabecera va arriba de la pantalla. El foco marca solo la parte visible. Se puede repetir con «Tutorial» en la barra lateral.
- En demo se oculta Apuestas. Límites: detalle de calendario desde 2025, fichas solo de las ~60 empresas más grandes,
  Noticias vacía.
- **Regenerar** (con el back en marcha): `node back/scripts/demo-seed.js --reset` y `node back/scripts/demo-fixtures.js`.

## Entrada (login) · `features/login` · act. 2026-11-27
- Usuario + contraseña → «Entrar». Ya no se listan los usuarios (no se revela quién existe). Guarda el token de sesión
  (12 h) en el navegador (`finanzas.token`). Los usuarios del dueño entran con su id (`user1`, `user2`).
- «¿No tienes cuenta? Crear una»: solo si el back acepta registros (`GET /api/auth/register` → `open`). Pide el código
  de registro, nombre, usuario y contraseña (12+, repetida). La cuenta nueva empieza vacía. Ver [09](09-despliegue.md).
- «✦ Probar la demo guiada»: entra en la demo con el tutorial desde el principio.
- **Primer acceso de una cuenta registrada** (2026-11-27): mientras no termine ni salte el tutorial, cada vez que entra se
  abre la demo con el tutorial (su cuenta está vacía y el tutorial necesita una cartera). Si lo deja a medias, sigue por
  el mismo paso. Al terminarlo o saltarlo, `POST /api/v2/me/tour-done` guarda `users."tourDoneAt"` y ya no sale más
  (tampoco desde otro navegador). «Ir a mi cuenta» (barra lateral y último paso) le devuelve a su cuenta con la sesión.
- Contraseñas de los usuarios del dueño: `npm run set-password -- <usuario>`. Detalles en [02](02-arquitectura.md#login).

## Resumen · `features/overview` · act. 2026-11-23
- **Arriba**: filtro Banco/Tipo (desplegables con selección múltiple, compartido con Activos) + a la derecha
  TTWROR anual, TIR anual y Pendiente de reinvertir (con botones Reinvertir/Retirar). TTWROR y TIR son de toda la
  historia (o de lo filtrado), no del periodo de la gráfica.
- **Tarjeta principal**: patrimonio, debajo la ganancia del periodo elegido; en medio la ganancia total; a la derecha
  periodos 1D (por defecto), 1S, 1M, 3M, YTD, 1A, Todo y Personalizado (fechas). Gráfica valor vs. dinero invertido
  (línea discontinua = coste − realizado). Pie: hora de precios y "Actualizar ahora".
- **Rentabilidad por año**: valor al empezar, ganancia, TTWROR, rentab. de tu dinero, dinero metido, valor al acabar.
- **Rentabilidad por mes**: tabla o tarjetas; además: días ▲/▼, mejor y peor día, valor al acabar.
- **Reparto por tipo** y **Por banco**: gráfico circular + leyenda (euros, %, y ganancia por banco).
- Datos: `GET /api/v2/overview`, `/api/v2/series?banks=&types=` (filtrado), `/api/v2/intraday` (1D).
- Límite: "Pendiente de reinvertir" no se filtra.

## Gastos · `features/spending` · nueva 2026-11-25
- **Categorías y reglas** (2026-11-30, `spend-categories-dialog.component.ts`): botón en «Por categoría» y en
  Movimientos. Pestaña **Reglas**: «si el concepto contiene X → categoría» (`spend_rules`), añadir y quitar; al cambiar
  una se reclasifica todo lo automático (nunca lo puesto a mano). Pestaña **Categorías**: las de la app y **las tuyas**
  (`spend_categories`, código `u_…`: nombre, color y si es gasto, ingreso o no cuenta). Borrar una quita sus reglas y
  sus movimientos vuelven a clasificarse solos.
- **Por categoría** (2026-11-30): tabla categoría × meses del año (o × años), con total y media al mes; gastos o
  ingresos; color más intenso cuanto más gasto. Pulsar una cifra filtra la tabla de movimientos por esa categoría y
  mes (o año); pulsar el nombre, la categoría en todo el año. Mismas cifras que los KPIs (sin traspasos ni inversión).
- **Años** (2026-11-30): se leen los movimientos de todos los años (`/api/v2/banking/transactions?from=all`); con más
  de uno, arriba se elige el año.
- **Bizum** (2026-11-30): «↑ Bizum a Nombre» / «↓ Bizum de Nombre» y el concepto debajo entre comillas. BBVA manda el
  Bizum como «BIZUM // BIZUM // ENVIADO: concepto» y por Open Banking **tapa el nombre de la otra persona con
  «*****»** (casi todos): entonces sale «Bizum enviado / recibido» solo con el concepto.
- **Conectar en ventana emergente** (2026-11-30, `shared/consent-popup.ts`, `back/src/consent-result.ts`): el permiso de
  Google o del banco se abre en una ventana pequeña que se cierra sola al volver; el resultado («Gmail conectado»,
  «X conectado: N cuentas…» o el error) sale en un diálogo de la app y la lista se recarga. Si el navegador bloquea la
  ventana, la pestaña entera va al permiso, como antes.
- **Categoría «Apuestas»** (2026-11-30): pagos y cobros de casas de apuestas (también por PayPal). Lo ingresado cuenta
  como gasto y lo retirado como ingreso: el ahorro del mes refleja lo que costó apostar. Cada uno lleva «↳ En Apuestas ·
  Winamax»: el mismo movimiento enlazado en Apuestas.
- **Para qué**: como Fintonic. Cuentas del día a día (BBVA, Trade Republic) leídas con **Open Banking** (PSD2, solo
  lectura) a través de Enable Banking: efectivo disponible, ingresos, gastos, ahorro y en qué se va el dinero.
- **Conectar**: «+ Conectar banco» → web/app del banco (allí se da el permiso, ~180 días; la app no ve la contraseña ni
  puede pagar) → página puente `banco-vuelta.html` en GitHub Pages (Enable Banking solo admite https) → `http://localhost:3000/api/banking/callback` → lee **los movimientos de este año** en ese momento (muchos bancos
  solo dan más de 90 días en la primera hora). Si falta configurar, la página explica los pasos (aplicación en Enable
  Banking, clave en `~/.finanzas/enablebanking.pem`, `EB_APP_ID`).
- **Tarjetas de bancos**: cuentas con saldo y botón **«No usar» / «Usar»** (2026-11-26: una cuenta oculta no se lee ni
  cuenta en saldo, ingresos ni gastos; lo leído se guarda), días de permiso (aviso con < 15), última lectura, «Desconectar» (cierra la
  sesión; los movimientos se quedan) y «Renovar permiso». «Actualizar» lee lo nuevo (desde una semana antes del último).
- **Mes o año**: KPIs (efectivo hoy, ingresos, gastos, ahorro y %), barras ingresos/gastos por mes, gráfico de
  categorías con % frente a la media mensual del año, **recibos y suscripciones** (pagos ≥ 3 meses, ~1 al mes, importe
  parecido) y tabla de movimientos (buscar, filtrar por categoría, ver traspasos).
- **Categorías** (`banking.ts → CATEGORIES`): reglas del usuario → traspaso a una cuenta propia (IBAN) → reglas por
  comercio → «Otros». Cambiar una en la tabla pregunta si recordarla para todos los que contengan ese texto
  (`spend_rules`, reclasifica todo lo no puesto a mano). Traspasos e inversión (MyInvestor, Trade Republic, Binance…)
  **no cuentan** como gasto ni ingreso.
- Demo: 325 movimientos inventados (`node back/scripts/demo-banking.js`); conectar un banco real no está disponible.
- Trade Republic (2026-11-26): sale como ES y como DE en Enable Banking; las dos dan la **misma** cuenta (IBAN ES) y
  solo movimientos **desde el 1 de septiembre de 2026**, aunque se pida más (`strategy=longest`). Lo anterior no llega
  por Open Banking. Un permiso nuevo solo sustituye al del mismo banco **y país**.
- **Importar extracto** (2026-11-26, `back/src/bank-statements.ts`): PDF «Certificado de saldo y movimientos» de Trade
  Republic. Se lee en memoria con `pdftotext` (no se guarda). El signo sale del saldo tras cada movimiento y se comprueba
  con el saldo final. Antes del primer movimiento de Open Banking: se **añade**; desde ese día: **rellena el texto** de
  los movimientos de Open Banking con mismo día e importe (Trade Republic los manda por Open Banking **sin concepto ni
  contraparte**). Repetir el mismo PDF no duplica. Lo nuevo que llegue por Open Banking vuelve a venir sin texto: hace
  falta un extracto nuevo para clasificarlo.
- Transferencias a o desde el titular (nombre de la cuenta de Trade Republic) y a Lemon Way (crowdfunding) cuentan como
  traspaso/inversión. Cada lectura e importación reclasifica todo lo automático (nunca lo puesto a mano).
- BBVA (2026-11-26): permiso de 180 días y movimientos desde el 2 de enero con texto completo. La primera lectura pide
  el historial largo (`strategy=longest`), que trae repetidos: se guardan una vez por `entry_reference`. Se guarda una
  consulta por página (antes una por movimiento: minutos). `POST /api/v2/banking/sync` con `{ full: true }` vuelve a
  leer el año entero (solo sirve en la primera hora tras el permiso).
- Pendiente: clasificar con IA lo que quede en «Otros» (con datos tapados), lectura automática diaria.

## Privacidad y términos · `front/public/privacidad.html`, `terminos.html` · nueva 2026-11-26
- Páginas estáticas (fuera de Angular), en la raíz de la web: `https://quiquealonso.github.io/finanzas/privacidad.html`
  y `…/terminos.html`. Las pide Enable Banking al registrar la aplicación. Contacto por issues de GitHub (sin correo).

## Activos · `features/holdings`
- **Compraventas en las wallets** (2026-11-30, `wallets.ts → findSwaps`): un token que baja y otro que sube por el mismo
  dinero (±6 %: comisión, deslizamiento y precio) en la misma sincronización se proponen juntos como «Compraventa»
  (USDC → RBT). «Apuntar compraventa» = traspaso entre los dos activos (el nuevo hereda el coste; Fiscalidad lo ve como
  permuta). Lo que entra sin precio toma el valor de lo que salió. Sus tokens no se ajustan solos aunque la diferencia
  sea pequeña.
- KPIs arriba (valor, invertido, resultado, hoy). Filtro Banco/Tipo + buscador, agrupar por banco, sin saldo.
- "Ordenar por" (valor, resultado, %, hoy, A-Z) y ver como Tarjetas (6 por fila) o Tabla.
- Pulsar un activo: ficha con comprar, vender, ajustar, editar (ticker, región…). Botones + Banco, + Activo,
  "Sincronizar cripto" (wallets + Hyperliquid). Avisos de diferencias de wallets.

## Calendario · `features/calendar` · act. 2026-11-23
- Un calendario por mes (4 por fila), cada día en verde/rojo con € y %; columna de total semanal; selector de año.
- Mes y semana: % con el signo de los euros (Modified Dietz, ver [04](04-calculos.md#calendario)).
- Pulsar un día abre un **diálogo** con los activos que más se movieron: € , % propio y "% a la cartera".
- Datos: `GET /api/v2/calendar`, `/api/v2/calendar/:date`.

## Mensual · `features/monthly` · act. 2026-11-23
- Tabla tipo Excel. Por defecto **por banco** (también por activo y por tipo), año o todo, modo variación/valor/rentabilidad.
- Columnas: primero el resumen (valor inicial, actual, dinero metido, ganancia, TTWROR, rentab. desde compra), luego los meses.
- Filas en cebra; hover suave. Exportar a Excel (CSV).

## Distribución · `features/charts` · act. 2026-11-24
- Cuatro gráficos circulares (tipo, geográfica, banco, moneda), mitad gráfico, mitad leyenda (nombre · € · %).
- "Qué hay en cada zona": activos de cada región.
- Región: acciones por la bolsa del ticker; fondos con reparto aproximado (editable en la ficha del activo).

## Composición · `features/composition`
- Reparto objetivo (plan por tipo y producto) frente al real. ETFs de metales cuentan en "Metales preciosos".
- Datos: `allocation_targets`.

## Comparar · `features/compare` · nueva 2026-11-25
- **Para qué**: ver si lo haces mejor que un índice, con toda la cartera o **por banco** o **por tipo de activo** (como
  el plan de pago de getquin). Arriba: qué comparas (Toda la cartera / Por banco / Por tipo, con desplegable para
  elegir cuáles), contra qué índices (desplegable múltiple), índice de referencia y periodo (1M, 3M, YTD, 1A, 3A, 5A,
  Todo). Se recuerda en el navegador (`finanzas.compare`).
- **Solo lo invertido** (2026-11-25): sin la liquidez de cada banco ni «Pendiente de reinvertir». La línea
  principal se llama «Todo lo invertido».
- **Titular**: lo invertido vs. la referencia en el periodo, cuántos puntos le sacas (o te saca) y cuántos índices bates.
- **Gráfica**: rentabilidad acumulada desde 0 % (lo tuyo continuo, índices discontinuo, "Toda la cartera" más gruesa);
  pulsar en la leyenda oculta una línea; tooltip con todas, de mejor a peor.
- **Tabla**: rentabilidad (TTWROR), anual (con ≥ 1 año), volatilidad, peor caída, **ganancia en €** y **rentab. de tu
  dinero** (Modified Dietz, como el Resumen; solo lo tuyo) y "vs." la referencia en p.p. Un banco o tipo que empezó
  dentro del periodo dice "desde el …" y se compara con el índice desde ese mismo día. (2026-11-25: se añadieron € y
  rentab. de tu dinero porque un banco con poco dinero en una acción que se hundió salía con −90 % de TTWROR.)
- Las gráficas de Comparar y del Simulador se dibujan al ancho real (ResizeObserver): antes el SVG se estiraba y las
  letras y fechas salían deformadas. Eje Y en pasos redondos (5 %, 10 %, 25 %…).
- **¿Y si lo hubieras metido en un índice?**: con el mismo dinero, los mismos días (de todo lo invertido o de un banco/tipo).
  Arriba: puesto, valor de hoy y ganancia; una tarjeta por índice (lo que tendrías y la diferencia).
- Índices: ETFs de acumulación en euros (S&P 500, MSCI World, MSCI ACWI, Nasdaq 100, MSCI Emergentes, Euro Stoxx 50),
  IBEX 35 (sin dividendos), bonos globales, oro, bitcoin y una cartera 60/40. Cálculos en [04](04-calculos.md#comparar).
- Datos: `/api/v2/series` (lo mismo que el filtro del Resumen) y `GET /api/v2/benchmarks?from=` (`back/src/benchmarks.ts`,
  cierres de Yahoo guardados 6 h en memoria). En la demo, `v2_benchmarks.json`.

## Movimientos · `features/movements` · act. 2026-11-26
- **Conectar en ventana emergente** (2026-11-30, ver Gastos; `shared/consent-popup.ts`, `back/src/consent-result.ts`): el permiso de
  Google o del banco se abre en una ventana pequeña que se cierra sola al volver; el resultado («Gmail conectado»,
  «X conectado: N cuentas…» o el error) sale en un diálogo de la app y la lista se recarga. Si el navegador bloquea la
  ventana, la pestaña entera va al permiso, como antes.
- **Inversiones en tus cuentas** (2026-11-26, `bank-investments.component.ts`, `back/src/bank-investments.ts`): las
  inversiones que se ven en los movimientos de los bancos conectados en Gastos: compras y ventas con ISIN y títulos
  (Trade Republic), «compra de valores» del banco y dinero enviado a plataformas (MyInvestor, Lemon Way, Binance,
  Mintos…; no las transferencias a otro banco conectado). Para cada una busca si **ya está en la cartera**: misma
  operación del activo (por títulos) o mismo dinero (±1,5 % o 1,5 €, de 10 días antes a 5 después; una operación solo
  vale para un movimiento) → «Sí, es esa» la enlaza. Si varias compras pequeñas pueden estar dentro de una operación
  mayor apuntada a mano, pregunta («¿Incluida?»). Completas → «Apuntar» (compra en el activo del banco, nuevo si hace
  falta, con nombre de Yahoo por el ISIN). Sin datos → banco, activo y títulos a mano. «Ignorar» para lo que no es.
  Plegado por defecto con el resumen; «Ya las tengo» y «Apuntar las listas» en bloque.
  **Se cierran solas** las que confirman dos fuentes: mismos títulos que una operación de la cartera, o mismo dinero
  que una operación que vino del correo del bróker. En Gastos, el movimiento enlazado muestra «↳ Invertido en …».
- Lista por meses (tarjetas o tabla) de compras, ventas, aportaciones, retiradas, ajustes.
- **Dinero nuevo y permutas** (2026-11-30): arriba y en cada mes, junto a «Invertido», el **dinero nuevo** (lo mismo
  que «Dinero metido» del Resumen: cambio de valor que no es ganancia, sin saldos iniciales) y las **permutas**
  (Invertido − dinero nuevo: compras pagadas con ventas, «Pendiente de reinvertir» o el saldo de una plataforma).
  Con un filtro o búsqueda no se muestra (no sería del mes entero).
- **Aportaciones periódicas**: plegadas por defecto; la cabecera dice cuántas hay activas, cuánto al mes y si hay
  meses pendientes de registrar. "+ Nueva aportación" las despliega.
- Confirmaciones (confirmar todas, descartar improbables, no se ejecutó, borrar…) en diálogo propio.
- **Neverless** (2026-11-30, `neverless.component.ts`, `back/src/neverless.ts`; sin API pública): tarjeta con el saldo
  en euros («Saldo Neverless») y novedades de sus correos (las dos cuentas de Gmail) y del banco, con «Apuntar»:
  - Depósito («Se ha añadido dinero» y la transferencia del banco del mismo dinero, ±5 días, una vez) → ingreso en el saldo.
  - Envío de cripto («Tu transferencia se ha completado», p. ej. ETH a Metamask) → traspaso del activo de Neverless al
    mismo token de tus wallets (no cuenta dos veces). Si la wallet ya lo tenía en la app, se deja como estaba.
  - Las compras dentro de Neverless no llegan por correo: a mano, con «Pagado con el saldo de Neverless».
- **Pagar con el saldo de la plataforma** (2026-11-30): en una compra o venta, si el banco del activo tiene saldo
  (Neverless, WeCity…), «Pagado con el saldo de X» lo resta (o, en una venta, lo deja ahí) en vez de usar «Pendiente de
  reinvertir» (`cashFrom: "bank"`).
- **Importar del correo** (Gmail, solo lectura), diálogo en 3 pasos (`mail-import-dialog.component.*`):
  - **Varias cuentas de Gmail** (2026-11-30): «+ Añadir otra cuenta de Gmail» abre Google para elegir otra dirección;
    cada búsqueda (importación, WeCity, plantillas) mira en todas. «Quitar» desconecta una. La app de Google está en
    modo prueba: la dirección nueva tiene que estar en «Usuarios de prueba» de la pantalla de consentimiento.
  1. Aviso de **en qué usuario** se importa (Usuario 1 en amarillo: datos reales). "¿De dónde quieres importar
     movimientos?": casillas con los bancos del usuario (los que tienen plantilla llevan la etiqueta), y "Desde"
     (por defecto, la fecha del último correo importado; recuerda también los bancos elegidos).
  2. Búsqueda con progreso real ("Cargando plantillas para X…", correo a correo). **No escribe nada.**
  3. Revisión: cada operación como **Nueva** (marcada), **¿Ya la tienes?** (mismos títulos, fecha distinta hasta 60 días;
     sin marcar), **Ya la tienes** (mismo activo, lado y títulos, de 10 días antes a 3 después del correo) o
     **Ya importada**. Al importar: crea las marcadas y enlaza al correo las que ya tenías (no se duplican).
- **Plantillas de usuario** (2026-11-25, `template-wizard.component.ts`, back `mail-templates.ts`, tabla `mail_templates`):
  un banco sin plantilla muestra «✦ Crear plantilla». Busca en Gmail correos de ese banco que parezcan operaciones
  (solo cabecera y resumen; se puede afinar por remitente), el usuario elige 1–3 y **da su permiso** para enviarlos a
  Gemini con los datos personales tapados (nombre tras un saludo, números de cuenta, IBAN, DNI, teléfonos, correos).
  La IA propone una búsqueda de Gmail y una expresión regular por campo; la app la prueba con los correos **reales** y
  le pide corregir hasta 3 veces. Se ve qué ha leído de cada correo y solo se guarda si los lee todos. Queda para todos
  los usuarios con ese banco ("plantilla de usuario"), con quién la creó y cuántas veces se usa; solo su autor la borra.
  En la demo se explica pero no se crea (no hay correos). La cuenta "Reinversión" no sale (no es un banco).
- Plantillas: MyInvestor (confirmaciones con todo) y BBVA (órdenes en PDF → "Órdenes por confirmar", 6 por fila, con
  estimación de si se ejecutó, "Confirmar todas", "Descartar improbables"). Otros bancos: "plantilla cargada", sin correos.
- Marca de "ya importado" **por usuario** (`external_operations`, clave `userX|…`) y última importación en `mail_import_state`.
- Datos: `/api/v2/mail-import/setup|scan|:id|:id/apply`, `/api/v2/gmail/*`, `/api/v2/pending-orders`.

## Fiscalidad · `features/tax` · nueva 2026-11-28
- **Qué es**: la parte del ahorro de la declaración de la renta (IRPF) de un año: ventas, intereses y dividendos, la
  base del ahorro, el impuesto por tramos y lo que quedaría por pagar tras las retenciones. Es una **estimación**: la
  página lo dice arriba (no es asesoramiento fiscal).
- **Datos**: `GET /api/v2/tax?year=` (`back/src/tax.ts`, reglas en `tax-engine.ts`). Ventas, traspasos y crowdfunding de
  las operaciones de la cartera; intereses de las cuentas (Gastos, categoría «Otros ingresos» con texto de interés o
  dividendo). A mano (`PUT /api/v2/tax/inputs/:year`, tabla `tax_inputs`): dividendos, otros intereses, retenciones y
  pérdidas pendientes de declaraciones anteriores a la app.
- **Bloques**: KPIs (impuesto, saldo de ventas, intereses y dividendos, retenciones, a pagar o a devolver), «Cómo se
  calcula» paso a paso con la compensación, tramos usados, pérdidas que quedan para los próximos 4 años, ventas que
  declarar (valor de transmisión y de adquisición, resultado, tenencia, permuta de cripto y regla de los dos meses),
  traspasos entre fondos (no tributan), intereses y dividendos, y posiciones en pérdidas hoy (con aviso si hubo compra
  en los dos últimos meses).
- **Límites**: los dividendos no están en la app; el importe de los intereses es el que llegó a la cuenta (si el banco
  retuvo, el bruto del certificado es mayor); las ganancias de Apuestas van a la base general y no se calculan aquí; sin
  Modelo 720/721.

## Ventas · `features/realized`
- Ganancias y pérdidas al vender, criterio FIFO. Tarjetas o tabla; vista por venta y por activo.

## Inmobiliario · `features/real-estate` · act. 2026-11-30
- Tickets de crowdfunding (WeCity…): interés diario simple hasta el vencimiento.
- **Saldo en WeCity** (arriba, solo si usas WeCity): el wallet es un activo líquido del banco WeCity («Saldo WeCity»).
  Sube con las recargas y las amortizaciones y baja con los tickets pagados con él. «Ajustar al real» pone el saldo de la
  web de WeCity (apunta la diferencia como ingreso o retirada de hoy) y desde ese día solo propone novedades nuevas.
- **Novedades de WeCity** (`back/src/wecity.ts`): WeCity no manda correo al invertir. Se leen sus correos (solo en el
  ordenador del dueño; en el servidor Gmail está apagado) y los pagos del banco:
  - **Recargas**: «Ingreso Recibido» (importe y método) y pagos a WeCity o Lemon Way en Gastos (el mismo dinero en los
    dos, ±5 días, cuenta una vez). «Apuntar» = ingreso en el wallet.
  - **Amortizaciones**: «<Proyecto> - Amortización Parcial/Total». Tu parte: capital = tu ticket × % del nominal; intereses
    en la misma proporción que el capital del préstamo. «Apuntar cobro» = venta parcial (o total) del ticket, cobrada en
    el wallet; los intereses cuentan como ganancia. Se puede corregir antes (retenciones).
  - Solo desde el día siguiente al último movimiento de WeCity apuntado a mano (o desde el último ajuste).
- **Nuevo ticket**: chips con los proyectos abiertos estos días (correos 🚀/👉: ciudad, rentabilidad y plazo) que
  rellenan el formulario, y «Pagado con el saldo de WeCity» marcado si hay wallet. El correo «informes de seguimiento»
  no se usa: es el mismo para todos los inversores, no lista tus proyectos.
- El correo se lee solo al abrir la página si la última lectura tiene más de 12 h; también con «Buscar en el correo».

## Cierres · `features/closings`
- Hoja por año: valor de cada activo a fin de mes + liquidez a mano. "Hacer cierre" guarda el mes.
- **Hoja aparte**: nunca alimenta el resto de la app. Solo activos que se tienen hoy.

## Objetivos · `features/goals` · act. 2026-11-24
- Metas con fecha. Probabilidad por Monte Carlo (2000 caminos) con rentabilidad y volatilidad de la cartera
  (histórico con tope del 15 % mezclado con referencias por tipo). Motor: `goals.engine.ts`.
- Barra "Aportación mensual" para probar escenarios: escala fija de **0 a 5.000 €/mes** (antes el máximo crecía con
  el valor y se podía mover sin fin). Debajo, marca "Tus planes · X €" con la suma de las aportaciones periódicas
  activas; pulsarla vuelve a esa cantidad. "Guardar" fija la prueba en el objetivo, "Deshacer" la quita.

## Simulador · `features/simulator` · nueva 2026-11-25
- **Simula tu inversión** (manual): aportación inicial, mensual, años y rentabilidad anual esperada (casilla + barra:
  0–500.000 €, 0–5.000 €/mes, 1–50 años, −5 a 15 %). Interés compuesto mes a mes (la aportación entra al principio del
  mes y todo crece a (1+r)^(1/12)). Una línea frente a lo aportado; caja con el total, lo aportado, la ganancia y "cada
  euro se convierte en…". Se recuerda en el navegador (`finanzas.simulator`).
- **✦ Cálculo inteligente con tu cartera**: botón que muestra un análisis paso a paso (activos y bancos, reparto,
  rentabilidad de la historia, volatilidad y peor caída, rentabilidad esperada, aportaciones periódicas, 2.000 futuros)
  con las **cifras reales** de la cartera, y luego tres escenarios (pesimista = 10 %, intermedio = 50 %, optimista = 90 %
  de los futuros) con su rentabilidad anual equivalente, frente a lo aportado. Horizonte 5–30 años. Mismos supuestos
  que Objetivos (`goals.engine.ts` → `portfolioStats`, `simulate`, `requiredReturn`). Aportación mensual = planes
  periódicos activos, o lo metido de media el último año si no hay. "Llevar estas cifras" copia valor, aportación y
  rentabilidad esperada a la simulación manual. No llama a ninguna IA: el análisis es local.
- Gráfica propia (`sim-chart.component.ts`) con tooltip por año; respeta el ojo de privacidad.
- 2026-11-25: las casillas de número se veían mal (la regla global `input:not(...)` de `styles.css` les ponía borde,
  relleno y anillo dentro de la caja). Ahora la caja dibuja el borde y el anillo; la casilla va sin borde ni flechas.

## Perfil de riesgo · `features/risk-profile` · nueva 2026-11-24
- Cuestionario de 13 preguntas (`risk-questions.ts`), una a una con animación, barra de progreso, teclas 1–5 y
  "Anterior". Tres dimensiones: **capacidad** (edad, horizonte, colchón, ingresos, peso del dinero), **tolerancia**
  (objetivo, reacción a una caída, cartera preferida, "riesgo", premio, sueño) y **conocimiento** (experiencia y una
  pregunta de prueba con acierto/fallo).
- Resultado: puntuación = 75 % tolerancia + 25 % conocimiento → 5 perfiles (Conservador, Moderado, Equilibrado,
  Dinámico, Agresivo), **nunca más de uno por encima de lo que permite la capacidad** (como los test MiFID).
  Muestra el % orientativo en bolsa del perfil y lo compara con la cartera real (acciones, ETF, fondos y cripto).
- Se guarda cada resultado por usuario (`risk_profiles`) con histórico. Orientativo, no es recomendación.
- Pendiente: presentarlo como para un cliente final (ver backlog).
- **«✦ Analizar mejores opciones»** (2026-11-24, `fund-finder-dialog.component.*`, back `fund-finder.ts`): elegir zonas
  (España, Europa, EE. UU., Japón, China, Asia-Pacífico, Emergentes, Latinoamérica, Global) → búsqueda con progreso
  visible de IA → 5 fondos con motivo. Universo `fund_universe` (mensual): CNMV (fondos españoles: rentabilidad y
  volatilidad de 4 trimestres, TER, patrimonio; zonas por el país del ISIN de cada valor en cartera) + 26 fondos/ETFs
  internacionales con precios de Yahoo. Filtro: riesgo 1–7 por volatilidad según perfil, ≥ 60 % en las zonas,
  ≥ 20 M€ y ≥ 200 partícipes. Preselección 25 por rentabilidad/riesgo y costes → Gemini elige 5 (si está saturado, los 5 mejores).
  La CNMV responde 500 a Node sin `Accept-Language` real. Sus ficheros vienen unos en UTF-8 y otros en latin1: se
  lee en UTF-8 y, si no cuadra, en latin1.
- **Guardar fondos** (2026-11-24): en los resultados, "☆ Guardar" en cada fondo y "★ Guardar los 5". Se guardan por
  usuario y perfil (`saved_funds`, foto de los datos del día). Debajo del resultado, tarjeta **★ Mis fondos**: pestañas
  por perfil (primero el tuyo, con contador), tabla con fondo (ES/INT, gestora, ISIN, motivo de la IA), zonas,
  rentabilidad 12 meses y 3 años, volatilidad, riesgo 1–7 en barras de color, gastos, patrimonio, fecha y zonas de la
  búsqueda, ficha y quitar (con confirmación). Sin fondos: aviso con el botón de analizar.
  Datos: `/api/v2/saved-funds` (GET, POST, DELETE /:id).

## Noticias · `features/news`
- Tablón semanal (jueves) de noticias de las posiciones y resumen. Lo escriben tareas programadas de Claude con los
  scripts `back/scripts/news-*.js`.

## Sentimiento · `features/sentiment` · act. 2026-11-24
- Índice elegible (S&P 500, Nasdaq 100, IBEX 35). Termómetro de miedo/codicia con histórico y explicación.
- Tono más alcista / más bajista; mapa de calor (o tabla) de todas las empresas: tono 7 días, menciones, subida 1 mes,
  "redes + precio". Pulsar una empresa: gráfico de precio y todo lo que se dijo, con acierto a 7 días.
- Pestañas: lo último de los influyentes / ranking de aciertos por fuente.
- Botón "Actualizar" con registro del trabajo. Aviso fijo: **no es recomendación de inversión**.
- Clasificador: Gemini (plan gratis, rota modelos si están saturados) o lista de palabras de respaldo.
- Datos: `/api/v2/sentiment/overview|stocks|stock/:symbol|feed|sources|refresh|job`.
- Límites: IBEX sin noticias de redes en inglés; Google a veces saturado (503) → lista de palabras y reintento.

## Valoraciones y tesis · `features/valuations` · act. 2026-11-23
- Foto semanal de 16 métricas de ~1.900 empresas de EE. UU. (> 1.000 M$). Selector de índice y de fecha de foto.
- Chips para elegir métricas → columnas + **puntuación** (percentil medio). Celdas coloreadas por percentil; fila de medianas.
- Pulsar una empresa: todas las métricas con percentil, evolución en cada foto y **mi tesis** (postura, texto,
  precio objetivo; guarda el precio al escribirla). "Mis tesis" arriba con cambio desde entonces.
- Sin IBEX (no hay fundamentales gratis de empresas españolas). Bancos sin EV/EBITDA.
- Datos: `/api/v2/valuations`, `/valuations/company/:symbol`, `/valuations/refresh|job`, `/api/v2/theses`.

## Fórmula mágica · `features/magic-formula` · oculta a Usuario 2
- Ranking de Greenblatt (ROC + rentabilidad por beneficios), semanal (jueves). Script `back/scripts/magic-formula.js`.

## Apuestas · `features/betting` · solo para el dueño · act. 2026-11-30
- Casas de apuestas por año: depósitos, retiradas, neto.
- **Automático desde el banco** (`back/src/betting-auto.ts`): cada movimiento de Gastos a o desde una casa (Winamax,
  Bet365, Betfair, Sportium… también por PayPal, «PAYPAL *WINAMAX») entra solo como depósito o retirada de esa casa,
  una vez (`betting_transactions."sourceId"`). Solo desde el día siguiente al último movimiento escrito a mano en esa
  casa. Se hace tras cada lectura del banco y al abrir la página. Borrar uno que vino del banco lo descarta para siempre
  (`betting_ignored`).
- **Winamax también desde el correo** (las dos cuentas de Gmail): «Confirmación de depósito», «Depósito confirmado»
  (con método: Google Pay…), «Retirada instantánea validada» y «Retirada en proceso de validación». El mismo dinero en
  el banco y en el correo (misma casa, tipo e importe, ±3 días) entra una vez (`betting_ignored."pairedWith"`). Una
  retirada en proceso que luego se cancele habría que borrarla a mano.
