#!/usr/bin/env Rscript
# ---------------------------------------------------------------------------
# Mapa de movilidad de Montevideo: descarga y prepara las capas del mapa.
#
# Fuente: datos abiertos de la Intendencia de Montevideo (IM), grupo
# "Transporte" de catalogodatos.gub.uy.
#
# Salida en docs/data/:
#   recorridos.geojson   líneas de ómnibus con salidas y boletos por día
#   paradas.geojson      paradas con salidas por día y boletos por hora
#   buses_1/2/3.json     horarios de cada viaje (hábil, sábado, domingo) para
#                        animar los ómnibus según el horario programado
#   transito.geojson     sensores de tránsito con velocidad y vehículos por hora
#   bicicircuitos.geojson, bicicletarios.geojson, bici.json (conteo ciclovía)
#   siniestros.geojson   personas lesionadas en siniestros de tránsito
#   recargas.geojson     locales de recarga de la tarjeta STM
#   cargas.geojson       zonas con régimen de circulación de carga
#   meta.json            fecha de actualización, fuentes y estado de cada capa
#
# Los archivos grandes (viajes del STM: unos 3 GB por mes; tránsito: 8 M de
# lecturas por mes) solo se procesan cuando la IM publica un mes nuevo.
#
# Uso:  Rscript R/movilidad.R            (desde la raíz del repositorio)
#       MOV_LOCAL=carpeta Rscript R/movilidad.R   (prueba con archivos locales)
# Requiere: sf, jsonlite, data.table.
# ---------------------------------------------------------------------------

suppressPackageStartupMessages({
  library(sf)
  library(jsonlite)
  library(data.table)
})

options(timeout = 1800, warn = 1)
invisible(Sys.setlocale("LC_ALL", "C.UTF-8"))
Sys.setenv(TZ = "America/Montevideo")
sf_use_s2(FALSE)

OUT     <- file.path("docs", "data")
CATALOG <- "https://catalogodatos.gub.uy/api/3/action/package_show?id="
GIS     <- "https://intgis.montevideo.gub.uy"
LOCAL   <- Sys.getenv("MOV_LOCAL")
UTM     <- 32721          # coordenadas de la IM: UTM 21 Sur
dir.create(OUT, showWarnings = FALSE, recursive = TRUE)

ahora  <- Sys.time()
estado <- list()
meta_ant <- tryCatch(fromJSON(file.path(OUT, "meta.json"), simplifyVector = FALSE),
                     error = function(e) list())
fuentes <- fread(file.path("config", "movilidad_fuentes.csv"), encoding = "UTF-8")

# ---- utilidades -------------------------------------------------------------

# Se usa curl con reintentos: los archivos del STM pesan cientos de MB y
# download.file corta las descargas largas.
descargar <- function(url, ext = "") {
  tf <- tempfile(fileext = ext)
  st <- system2("curl", c("-sSL", "--fail", "--retry", "4", "--retry-delay", "20", "--max-time", "2400",
                          "-A", shQuote("mapa-ambiental-mvd (datos abiertos)"), "-o", shQuote(tf), shQuote(url)))
  if (st != 0 || !file.exists(tf) || file.size(tf) == 0) stop("no se pudo bajar ", url, " (curl ", st, ")")
  tf
}

# Las capas SIG de la IM se bajan en dos pasos: la primera página arma el zip
# y responde con la dirección temporal donde quedó.
bajar_sig <- function(nom) {
  if (nzchar(LOCAL)) return(file.path(LOCAL, paste0(nom, ".geojson")))
  tipo <- if (grepl("/", nom)) "nom_shp" else "nom_tab"
  pag <- descargar(sprintf("%s/sit/php/common/datos/generar_zip2.php?%s=%s&tipo=%s",
                           GIS, tipo, nom, if (tipo == "nom_shp") "shp" else "gis"))
  html <- paste(readLines(pag, warn = FALSE, encoding = "latin1"), collapse = " ")
  ruta <- regmatches(html, regexpr("/sit/tmp/[^']+\\.zip", html))
  if (!length(ruta)) stop("la IM no devolvió el zip de ", nom)
  zip <- descargar(paste0(GIS, ruta), ".zip")
  dir <- tempfile(); unzip(zip, exdir = dir)
  shp <- list.files(dir, "\\.shp$", recursive = TRUE, full.names = TRUE, ignore.case = TRUE)
  if (!length(shp)) stop("el zip de ", nom, " no trae shapefile")
  shp[1]
}

# Texto con tildes mal leídas (UTF-8 interpretado como Latin-1)
arreglar <- function(x) {
  if (!is.character(x)) return(x)
  x <- gsub("\uFFFD", "", x)   # algunos archivos de la IM traen caracteres perdidos
  mal <- !is.na(x) & grepl("\u00c3|\u00c2", x)
  if (any(mal)) {
    y <- iconv(x[mal], "UTF-8", "latin1")
    y <- vapply(y, function(s) { Encoding(s) <- "UTF-8"; s }, "")
    ok <- !is.na(y) & validUTF8(y)
    x[mal][ok] <- y[ok]
  }
  trimws(x)
}

leer_sig <- function(nom) {
  ruta <- bajar_sig(nom)
  x <- if (grepl("\\.shp$", ruta)) st_read(ruta, quiet = TRUE, options = "ENCODING=UTF-8")
       else st_read(ruta, quiet = TRUE)
  if (is.na(st_crs(x))) st_crs(x) <- UTM
  x <- st_transform(x, 4326)
  for (n in names(x)) if (is.character(x[[n]])) x[[n]] <- arreglar(x[[n]])
  names(x)[names(x) != attr(x, "sf_column")] <- tolower(names(x)[names(x) != attr(x, "sf_column")])
  x
}

guardar_gj <- function(capa, nombre, nota = NULL, fecha = NULL, extra = list()) {
  ruta <- file.path(OUT, paste0(nombre, ".geojson"))
  if (file.exists(ruta)) file.remove(ruta)
  st_write(capa, ruta, driver = "GeoJSON", quiet = TRUE,
           layer_options = c("COORDINATE_PRECISION=5", "RFC7946=YES"))
  estado[[nombre]] <<- c(list(ok = TRUE, n = nrow(capa), fecha_datos = fecha, nota = nota), extra)
  message(sprintf("  ok  %-14s %6d elementos  %6.0f kB", nombre, nrow(capa), file.size(ruta) / 1024))
}

guardar_json <- function(x, nombre, nota = NULL, fecha = NULL, extra = list(), n = NULL) {
  ruta <- file.path(OUT, paste0(nombre, ".json"))
  write_json(x, ruta, auto_unbox = TRUE, digits = NA, null = "null", na = "null")
  estado[[nombre]] <<- c(list(ok = TRUE, n = n, fecha_datos = fecha, nota = nota), extra)
  message(sprintf("  ok  %-14s %6.0f kB", nombre, file.size(ruta) / 1024))
}

# Puntos con propiedades que son arreglos (valores por hora): GDAL no los
# escribe, así que el GeoJSON se arma a mano.
guardar_puntos <- function(df, nombre, nota = NULL, fecha = NULL, extra = list()) {
  df <- as.data.frame(df)
  props <- setdiff(names(df), c("lon", "lat"))
  feats <- lapply(seq_len(nrow(df)), function(k) list(
    type = "Feature",
    properties = lapply(setNames(props, props), function(n) { v <- df[[n]][[k]]; if (length(v) == 1 && is.na(v)) NULL else v }),
    geometry = list(type = "Point", coordinates = round(c(df$lon[k], df$lat[k]), 5))))
  ruta <- file.path(OUT, paste0(nombre, ".geojson"))
  write_json(list(type = "FeatureCollection", features = feats), ruta, auto_unbox = TRUE,
             digits = NA, null = "null", na = "null")
  estado[[nombre]] <<- c(list(ok = TRUE, n = nrow(df), fecha_datos = fecha, nota = nota), extra)
  message(sprintf("  ok  %-14s %6d elementos  %6.0f kB", nombre, nrow(df), file.size(ruta) / 1024))
}

capa <- function(nombre, expr) {
  message("Capa: ", nombre)
  tryCatch(expr, error = function(e) {
    message("  ERROR en ", nombre, ": ", conditionMessage(e))
    ant <- meta_ant$capas[[nombre]]
    # si falla, se conserva lo de la corrida anterior y se avisa
    estado[[nombre]] <<- modifyList(if (is.list(ant)) ant else list(), list(ok = FALSE, error = conditionMessage(e)))
  })
}

# Si la capa ya se procesó con este mismo archivo de origen, no se repite.
sin_cambios <- function(nombre, url, archivos) {
  ant <- meta_ant$capas[[nombre]]
  if (is.list(ant) && identical(ant$fuente, url) && isTRUE(ant$ok) &&
      all(file.exists(file.path(OUT, archivos)))) {
    estado[[nombre]] <<- ant
    message("  sin cambios en la fuente: se conserva ", paste(archivos, collapse = ", "))
    return(TRUE)
  }
  FALSE
}

MESES <- c(enero = 1, febrero = 2, marzo = 3, abril = 4, mayo = 5, junio = 6, julio = 7, agosto = 8,
           septiembre = 9, setiembre = 9, octubre = 10, noviembre = 11, diciembre = 12)

# Recurso más reciente de un dataset mensual o anual del catálogo. Si el
# catálogo no responde (pasa seguido), se usa la dirección de config/.
ultimo_recurso <- function(cual) {
  f <- fuentes[fuentes[["clave"]] == cual, ]
  if (nzchar(LOCAL)) return(f$url)
  url <- tryCatch({
    r <- fromJSON(paste0(CATALOG, f$dataset))$result$resources
    r <- r[!grepl("metadat|descrip", r$name, ignore.case = TRUE), ]
    nm <- tolower(r$name)
    anio <- as.integer(sub(".*((19|20)\\d\\d).*", "\\1", nm)); anio[!grepl("(19|20)\\d\\d", nm)] <- 0L
    mes <- vapply(nm, function(s) { m <- MESES[vapply(names(MESES), grepl, TRUE, x = s)]; if (length(m)) max(m) else 0 }, 0)
    r$url[order(anio, mes, seq_along(anio), decreasing = TRUE)[1]]
  }, error = function(e) { message("  catálogo sin respuesta, uso config/: ", conditionMessage(e)); f$url })
  if (!length(url) || is.na(url)) url <- f$url
  url
}

# Baja un CSV (o un zip con un CSV) y devuelve la ruta del CSV
bajar_csv <- function(url, clave) {
  if (nzchar(LOCAL)) return(file.path(LOCAL, paste0(clave, ".csv")))
  f <- descargar(url)
  if (identical(readBin(f, "raw", 2), charToRaw("PK"))) {
    dir <- tempfile(); unzip(f, exdir = dir); unlink(f)
    f <- list.files(dir, "\\.(csv|txt)$", recursive = TRUE, full.names = TRUE, ignore.case = TRUE)[1]
  }
  f
}

etiqueta_mes <- function(fechas) {
  r <- range(as.IDate(fechas), na.rm = TRUE)
  m <- names(MESES)[match(as.integer(format(r[2], "%m")), MESES)]
  paste(m, format(r[2], "%Y"))
}
habil <- function(d) !(wday(d) %in% c(1, 7))      # lunes a viernes (no descuenta feriados)

# ---- 1. Paradas, recorridos y horarios del STM -------------------------------
paradas_sf <- NULL; var_linea <- NULL; trips <- NULL; salidas_parada <- NULL

capa("paradas_base", {
  p <- leer_sig("v_uptu_paradas")
  setDT(p)
  p[, cod := as.integer(cod_ubic_p)]
  vl <- unique(p[, .(cod_variante = as.integer(cod_varian), linea = desc_linea)])
  # las variantes no maximales (recorridos parciales) se asocian a su línea por la variante maximal
  nm <- tryCatch(as.data.table(st_drop_geometry(leer_sig("uptu_variante_no_maximal"))),
                 error = function(e) { message("  sin variantes no maximales: ", conditionMessage(e)); NULL })
  if (!is.null(nm)) {
    nm <- nm[, .(cod_variante = as.integer(cod_varian), maximal = as.integer(cod_var_01))]
    vl <- rbind(vl, vl[nm, on = .(cod_variante = maximal), nomatch = 0][, .(cod_variante = i.cod_variante, linea)])
  }
  ci <- tryCatch(as.data.table(st_drop_geometry(leer_sig("v_uptu_variantes_circulares"))), error = function(e) NULL)
  if (!is.null(ci)) vl <- rbind(vl, ci[, .(cod_variante = as.integer(c(cod_varian, cod_var_01)), linea = c(desc_linea, desc_linea))])
  var_linea <<- vl[!is.na(cod_variante) & !duplicated(cod_variante)]
  xy <- st_coordinates(st_as_sf(p))
  p[, `:=`(lon = round(xy[, 1], 5), lat = round(xy[, 2], 5))]
  paradas_sf <<- p[, .(calle = calle[1], esquina = esquina[1], lon = lon[1], lat = lat[1],
                       lineas = paste(sort(unique(desc_linea)), collapse = " ")), by = cod]
  message("  ", nrow(paradas_sf), " paradas, ", nrow(var_linea), " variantes")
  estado$paradas_base <- NULL
})

capa("buses", {
  url <- fuentes[clave == "horarios"]$url
  f <- if (nzchar(LOCAL)) file.path(LOCAL, "horarios.csv") else bajar_csv(url, "horarios")
  h <- fread(f, sep = ";", colClasses = list(character = "dia_anterior"))
  setnames(h, tolower(names(h)))
  h[, min := (hora %/% 100) * 60 + hora %% 100]
  setorder(h, tipo_dia, cod_variante, frecuencia, ordinal)
  # viajes que cruzan la medianoche: los minutos siguen sumando
  h[, min := min + 1440 * cumsum(c(0L, diff(min) < -600)), by = .(tipo_dia, cod_variante, frecuencia)]
  h[dia_anterior == "S", min := min - 1440L]
  trips <<- h[, .(ini = min[1], dur = max(1, min[.N] - min[1]), n = .N),
              by = .(tipo_dia, cod_variante, frecuencia)]
  salidas_parada <<- h[tipo_dia == 1, .(salidas = .N), by = .(cod = cod_ubic_parada)]
  # secuencia de paradas de cada variante: la del viaje con más paradas
  seqs <- h[, .N, by = .(cod_variante, frecuencia)][order(-N)][!duplicated(cod_variante)]
  seqs <- h[seqs, on = .(cod_variante, frecuencia), .(cod_variante, cod_ubic_parada, ordinal)]
  setorder(seqs, cod_variante, ordinal)
  if (is.null(paradas_sf)) stop("faltan las paradas")
  idx <- paradas_sf[, .(cod, lon, lat)][, i := .I - 1L]
  seqs <- idx[seqs, on = .(cod = cod_ubic_parada), nomatch = 0]
  variantes <- seqs[, .(s = list(i)), by = cod_variante][lengths(s) >= 2]
  vl <- var_linea[!duplicated(cod_variante)]
  variantes <- vl[variantes, on = "cod_variante"]
  for (td in 1:3) {
    tr <- trips[tipo_dia == td & cod_variante %in% variantes$cod_variante]
    setorder(tr, ini)
    out <- list(
      tipo_dia = td,
      paradas = lapply(seq_len(nrow(idx)), function(k) c(idx$lon[k], idx$lat[k])),
      variantes = setNames(lapply(seq_len(nrow(variantes)), function(k)
        list(l = variantes$linea[k], s = variantes$s[[k]])), variantes$cod_variante),
      viajes = lapply(seq_len(nrow(tr)), function(k) c(tr$cod_variante[k], tr$ini[k], tr$dur[k])))
    guardar_json(out, paste0("buses_", td), n = nrow(tr),
                 nota = c("Viajes de un día hábil", "Viajes de un sábado", "Viajes de un domingo")[td])
  }
  estado$buses <- list(ok = TRUE, nota = "Horarios teóricos por parada (se publican a diario)",
                        fecha_datos = format(ahora, "%Y-%m-%d"))
})

# ---- 2. Viajes del STM: boletos por parada y por línea -------------------------
boletos_parada <- NULL; boletos_linea <- NULL
capa("viajes", {
  url <- ultimo_recurso("viajes")
  ant <- meta_ant$capas$viajes
  if (!nzchar(LOCAL) && is.list(ant) && identical(ant$fuente, url) && file.exists(file.path(OUT, "viajes_cache.json"))) {
    message("  sin cambios en la fuente: uso el resumen guardado")
    cache <- fromJSON(file.path(OUT, "viajes_cache.json"))
    boletos_parada <<- as.data.table(cache$paradas); boletos_linea <<- as.data.table(cache$lineas)
    estado$viajes <- ant
  } else {
    f <- bajar_csv(url, "viajes")
    v <- fread(f, select = c("fecha_evento", "cantidad_pasajeros", "codigo_parada_origen", "dsc_linea"),
               colClasses = list(character = c("fecha_evento", "dsc_linea")), showProgress = FALSE)
    if (!nzchar(LOCAL)) unlink(f)
    v[, dia := as.IDate(substr(fecha_evento, 1, 10))]
    v[, h := as.integer(substr(fecha_evento, 12, 13))]
    v <- v[habil(dia)]
    n_dias <- uniqueN(v$dia)
    mes <- etiqueta_mes(v$dia)
    message("  ", format(nrow(v), big.mark = "."), " tramos en ", n_dias, " días hábiles (", mes, ")")
    bp <- v[, .(b = sum(cantidad_pasajeros)), by = .(cod = codigo_parada_origen, h)]
    bp <- bp[, .(total = round(sum(b) / n_dias), horas = list({ x <- integer(24); x[h + 1] <- as.integer(round(b / n_dias)); x })), by = cod]
    boletos_parada <<- bp
    boletos_linea <<- v[, .(boletos = round(sum(cantidad_pasajeros) / n_dias)), by = .(linea = trimws(dsc_linea))]
    total_h <- v[, .(b = round(sum(cantidad_pasajeros) / n_dias)), by = h][order(h)]
    write_json(list(paradas = boletos_parada, lineas = boletos_linea), file.path(OUT, "viajes_cache.json"),
               auto_unbox = TRUE)
    estado$viajes <- list(ok = TRUE, fuente = url, mes = mes, dias_habiles = n_dias,
                           boletos_dia = round(sum(v$cantidad_pasajeros) / n_dias),
                           por_hora = { x <- integer(24); x[total_h$h + 1] <- as.integer(total_h$b); x },
                           fecha_datos = as.character(max(v$dia)),
                           nota = "Promedio de boletos por día hábil (tramos de viaje, ascensos por parada)")
    rm(v); invisible(gc())
  }
})

capa("paradas", {
  if (is.null(paradas_sf)) stop("faltan las paradas")
  p <- copy(paradas_sf)
  # ómnibus que pasan por la parada en un día hábil
  if (!is.null(salidas_parada)) p <- salidas_parada[p, on = "cod"] else p[, salidas := NA_integer_]
  if (!is.null(boletos_parada)) {
    p <- boletos_parada[p, on = "cod"]
    p[is.na(total), total := 0]
  } else p[, `:=`(total = NA_real_, horas = list(NULL))]
  p <- p[!is.na(lon)]
  guardar_puntos(p[, .(cod, calle, esquina, lineas, salidas, boletos = total, horas, lon, lat)], "paradas", "Paradas con boletos por día hábil y por hora",
             estado$viajes$fecha_datos)
})

capa("recorridos", {
  r <- leer_sig("v_uptu_lsv")
  r <- r[, c("desc_linea", "desc_subli", "cod_varian", "desc_varia")]
  names(r)[1:4] <- c("linea", "sublinea", "cod_variante", "sentido")
  r <- st_simplify(st_transform(r, UTM), dTolerance = 6)
  r <- st_transform(r, 4326)
  if (!is.null(trips) && !is.null(var_linea)) {
    sal <- var_linea[trips[tipo_dia == 1], on = "cod_variante", nomatch = 0][, .(salidas = .N), by = linea]
    r <- merge(r, sal, by = "linea", all.x = TRUE)
  }
  if (!is.null(boletos_linea)) r <- merge(r, as.data.frame(boletos_linea), by = "linea", all.x = TRUE)
  guardar_gj(r, "recorridos", "Recorridos de las líneas con salidas y boletos por día hábil")
})

# ---- 3. Tránsito en avenidas: velocidad y vehículos por hora --------------------
capa("transito", {
  url_v <- ultimo_recurso("velocidad"); url_c <- ultimo_recurso("conteo")
  if (!nzchar(LOCAL) && sin_cambios("transito", paste(url_v, url_c), "transito.geojson")) return(invisible())
  vel <- fread(bajar_csv(url_v, "velocidad"), showProgress = FALSE)
  con <- fread(bajar_csv(url_c, "conteo"), showProgress = FALSE)
  vel[, dia := as.IDate(fecha)]; con[, dia := as.IDate(fecha)]
  vel <- vel[habil(dia) & velocidad > 0 & velocidad < 130]
  con <- con[habil(dia) & !is.na(volumen_hora)]
  mes <- etiqueta_mes(vel$dia)
  sitio_de <- function(d) d[, `:=`(h = as.integer(substr(hora, 1, 2)),
                                   sitio = paste(round(latitud, 4), round(longitud, 4), dsc_avenida, dsc_int_siguiente))]
  sitio_de(vel); sitio_de(con)
  # velocidad: promedio por carril y hora, después entre carriles
  vh <- vel[, .(v = mean(velocidad)), by = .(sitio, id_carril, h)][, .(v = mean(v)), by = .(sitio, h)]
  # vehículos por hora: volumen de la última hora en cada carril, sumado entre carriles
  ch <- con[, .(q = mean(volumen_hora)), by = .(sitio, id_carril, h)][, .(q = sum(q)), by = .(sitio, h)]
  sitios <- rbind(vel[, .(sitio, dsc_avenida, dsc_int_anterior, dsc_int_siguiente, latitud, longitud)],
                  con[, .(sitio, dsc_avenida, dsc_int_anterior, dsc_int_siguiente, latitud, longitud)])
  sitios <- sitios[!duplicated(sitio)]
  arr <- function(dt, col) dt[, .(x = list({ a <- rep(NA_real_, 24); a[h + 1] <- round(get(col)); a })), by = sitio]
  s <- merge(sitios, setnames(arr(vh, "v"), "x", "vel"), by = "sitio", all.x = TRUE)
  s <- merge(s, setnames(arr(ch, "q"), "x", "veh"), by = "sitio", all.x = TRUE)
  s[, `:=`(avenida = arreglar(dsc_avenida), desde = arreglar(dsc_int_anterior), hacia = arreglar(dsc_int_siguiente))]
  s[, vel_dia := vapply(vel, function(a) if (is.null(a) || all(is.na(a))) NA_real_ else round(mean(a[7:22], na.rm = TRUE)), 0)]
  s[, veh_dia := vapply(veh, function(a) if (is.null(a) || all(is.na(a))) NA_real_ else round(sum(a, na.rm = TRUE)), 0)]
  s <- s[!is.na(latitud) & !is.na(longitud) & (!is.na(vel_dia) | !is.na(veh_dia))]
  # velocidad media de la red por hora (promedio entre sensores)
  red <- vh[, .(v = round(mean(v), 1)), by = h][order(h)]
  guardar_puntos(s[, .(avenida, desde, hacia, vel_dia, veh_dia, vel, veh, lon = longitud, lat = latitud)], "transito", "Promedio de días hábiles por hora: velocidad (km/h) y vehículos por hora",
             as.character(max(vel$dia)),
             list(fuente = paste(url_v, url_c), mes = mes,
                  vel_red = { a <- rep(NA_real_, 24); a[red$h + 1] <- red$v; a }))
  rm(vel, con); invisible(gc())
})

# ---- 4. Bicicleta --------------------------------------------------------------
capa("bicicircuitos", {
  b <- leer_sig("v_bi_bicicircuitos")
  tipos <- c("Bicisenda", "Ciclovía", "Calle 30")
  b$tipo <- tipos[as.integer(b$tipo)]
  b$activo <- as.integer(b$activo) == 1
  guardar_gj(b[, c("tipo", "activo")], "bicicircuitos", "Bicisendas, ciclovías y calles 30")
})

capa("bicicletarios", {
  b <- leer_sig("v_bi_bicicletarios")
  b <- b[, c("nombre_ubi", "cantidad", "ubic_bicic", "activo")]
  names(b)[1:4] <- c("nombre", "modulos", "ubicacion", "estado")
  guardar_gj(b, "bicicletarios", "Estacionamientos para bicicletas")
})

capa("bici", {
  url <- ultimo_recurso("ciclovia")
  d <- fread(bajar_csv(url, "ciclovia"))
  d[, dia := as.IDate(fecha)]
  d[, total := hacia_ciudad_vieja + hacia_tres_cruces]
  dias <- d[, .(cv = sum(hacia_ciudad_vieja), tc = sum(hacia_tres_cruces), n = .N), by = dia][n >= 20][order(dia)]
  ult <- tail(dias, 60)
  perfil <- d[habil(dia) & dia > max(dia) - 60, .(t = round(mean(total))), by = .(h = hora)][order(h)]
  guardar_json(list(fuente = url,
                    dias = lapply(seq_len(nrow(ult)), function(k) list(as.character(ult$dia[k]), ult$cv[k], ult$tc[k])),
                    perfil_habil = perfil$t,
                    promedio_habil = round(mean(dias[habil(dia) & dia > max(dia) - 60, cv + tc]))),
               "bici", "Conteo de bicicletas en la ciclovía (hacia Ciudad Vieja y hacia Tres Cruces)",
               as.character(max(dias$dia)))
})

# ---- 5. Siniestros de tránsito --------------------------------------------------
capa("siniestros", {
  url <- ultimo_recurso("siniestros")
  d <- fread(bajar_csv(url, "siniestros"), encoding = "UTF-8", strip.white = TRUE)
  names(d) <- tolower(arreglar(trimws(names(d))))
  names(d) <- iconv(names(d), "UTF-8", "ASCII//TRANSLIT")
  for (n in names(d)) if (is.character(d[[n]])) d[[n]] <- arreglar(d[[n]])
  d <- d[!is.na(as.numeric(x)) & as.numeric(x) > 0]
  anio <- substr(d$fecha[1], 7, 10)
  s <- st_as_sf(as.data.frame(d[, .(fecha, hora, rol, resultado = `tipo de resultado`,
                                    tipo = `tipo de siniestro`, vehiculo = `tipo de vehiculo`,
                                    x = as.numeric(x), y = as.numeric(y))]),
                coords = c("x", "y"), crs = UTM)
  s <- st_transform(s, 4326)
  s$grave <- as.integer(grepl("GRAVE|FALLECIDO", s$resultado))
  guardar_gj(s, "siniestros", paste("Personas lesionadas en siniestros de tránsito,", anio),
             anio, list(anio = anio, fuente = url))
})

# ---- 6. Locales de recarga y zonas de carga ------------------------------------
capa("recargas", {
  f <- bajar_csv(fuentes[clave == "recargas"]$url, "recargas")
  d <- fread(f, sep = ";", encoding = "UTF-8")
  setnames(d, tolower(names(d)))
  for (n in names(d)) if (is.character(d[[n]])) d[[n]] <- arreglar(d[[n]])
  d <- d[!is.na(as.numeric(x))]
  d <- d[, .(direccion = direccion[1], horarios = horarios[1],
             servicios = paste(unique(tipo_servicio), collapse = " · ")), by = .(nombre, x, y)]
  s <- st_transform(st_as_sf(as.data.frame(d), coords = c("x", "y"), crs = UTM), 4326)
  guardar_gj(s, "recargas", "Locales de recarga de la tarjeta STM")
})

capa("cargas", {
  z <- leer_sig("/inetpub/wwwroot/sit/mapserv/data/tran_cargas")
  z <- st_simplify(st_transform(z, UTM), dTolerance = 5)
  z <- st_transform(z, 4326)
  z$zona <- z$zona_res
  guardar_gj(z[, "zona"], "cargas", "Zonas del régimen de circulación de vehículos de carga")
})

# ---- meta.json --------------------------------------------------------------
estado <- estado[!vapply(estado, is.null, TRUE)]
meta <- list(actualizado = format(ahora, "%Y-%m-%d %H:%M"), zona_horaria = "America/Montevideo",
             capas = estado)
write_json(meta, file.path(OUT, "meta.json"), auto_unbox = TRUE, pretty = TRUE, null = "null", na = "null", digits = NA)
n_ok <- sum(vapply(estado, function(x) isTRUE(x$ok), logical(1)))
message(sprintf("Listo: %d de %d capas actualizadas.", n_ok, length(estado)))
if (n_ok == 0) quit(status = 1)
