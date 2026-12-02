const express = require("express");
const { MongoClient, Long, Int32, ObjectId } = require("mongodb");

const { MONGODB_URI, API_KEY, PORT = 10000 } = process.env;
if (!MONGODB_URI || !API_KEY) {
  throw new Error("Configura MONGODB_URI y API_KEY en Render.");
}

const app = express();
const mongo = new MongoClient(MONGODB_URI);
const db = mongo.db("wheels_alpes");
const resenas = db.collection("resenas");

app.get("/health", async (_req, res) => {
  await db.command({ ping: 1 });
  res.json({ ok: true });
});

app.use((req, res, next) => {
  if (req.get("x-api-key") !== API_KEY) return res.sendStatus(401);
  next();
});
app.use(express.json({ limit: "8kb" }));

function idValido(id) {
  return Number.isSafeInteger(id) && id > 0;
}

// RF6 — Guardar una calificación
app.post("/calificaciones", async (req, res) => {
  const { id_viaje, id_conductor, id_pasajero, calificacion, comentario } = req.body ?? {};
  const texto = typeof comentario === "string" ? comentario.trim() : "";
  if (![id_viaje, id_conductor, id_pasajero].every(idValido) ||
      !Number.isInteger(calificacion) || calificacion < 1 || calificacion > 5) {
    return res.status(400).json({ error: "IDs o estrellas inválidos." });
  }

  await db.collection("calificaciones_pasajero").insertOne({
    id_viaje: Long.fromNumber(id_viaje),
    id_conductor: Long.fromNumber(id_conductor),
    id_pasajero: Long.fromNumber(id_pasajero),
    calificacion: new Int32(calificacion),
    fecha_creacion: new Date(),
    ...(texto ? { comentario: texto } : {})
  });
  res.status(201).json({ ok: true });
});

// RF7 y RF8 — Responder, destacar o eliminar
app.post("/resenas/accion", async (req, res) => {
  const { id_resena, id_conductor, accion, respuesta } = req.body ?? {};
  if (typeof id_resena !== "string" || !/^[a-f0-9]{24}$/i.test(id_resena) ||
      !idValido(id_conductor)) {
    return res.status(400).json({ error: "IDs inválidos." });
  }

  const filtro = {
    _id: new ObjectId(id_resena),
    id_conductor: Long.fromNumber(id_conductor),
    estado: { $in: ["publicada", "destacada"] }
  };

  let cambio;
  if (accion === "RESPONDER") {
    const texto = typeof respuesta === "string" ? respuesta.trim() : "";
    if (!texto || [...texto].length > 1000) {
      return res.status(400).json({ error: "Escribe de 1 a 1000 caracteres." });
    }
    cambio = [{ $set: { respuesta: {
      texto: { $literal: texto },
      fecha: { $ifNull: ["$respuesta.fecha", "$$NOW"] },
      fecha_edicion: {
        $cond: [{ $ifNull: ["$respuesta.fecha", false] }, "$$NOW", null]
      }
    } } }];
  } else if (accion === "DESTACAR") {
    cambio = { $set: { estado: "destacada" } };
  } else if (accion === "ELIMINAR") {
    cambio = { $set: {
      estado: "eliminada",
      eliminacion: { por: "conductor", fecha: new Date() }
    } };
  } else {
    return res.status(400).json({ error: "Acción inválida." });
  }

  const resultado = await resenas.updateOne(filtro, cambio);
  if (!resultado.matchedCount) return res.sendStatus(404);
  res.json({ ok: true });
});

// RF9 — Historial por fecha o estrellas
app.get("/resenas", async (req, res) => {
  const conductor = Number(req.query.id_conductor);
  const orden = req.query.orden ?? "fecha";
  if (!idValido(conductor) || !["fecha", "estrellas"].includes(orden)) {
    return res.status(400).json({ error: "Conductor u orden inválido." });
  }

  const ordenar = orden === "estrellas"
    ? { calificacion: -1, fecha_creacion: -1, _id: -1 }
    : { fecha_creacion: -1, _id: -1 };

  const filas = await resenas.find(
    { id_conductor: Long.fromNumber(conductor) },
    { projection: { fecha_creacion: 1, calificacion: 1, estado: 1, "respuesta.texto": 1 } }
  ).sort(ordenar).toArray();

  res.json({
    items: filas.map(fila => ({ ...fila, respondida: Boolean(fila.respuesta?.texto) }))
  });
});
app.get("/calificaciones/pasajero", async (req, res) => {
  const pasajero = Number(req.query.id_pasajero);

  if (!idValido(pasajero)) {
    return res.status(400).json({ error: "ID de pasajero inválido." });
  }

  const items = await db.collection("calificaciones_pasajero")
    .find(
      { id_pasajero: Long.fromNumber(pasajero) },
      { projection: { _id: 0, calificacion: 1, fecha_creacion: 1 } }
    )
    .sort({ fecha_creacion: -1 })
    .toArray();

  res.json({ items });
});

app.get("/resenas/publicas", async (req, res) => {
  const conductor = Number(req.query.id_conductor);

  if (!idValido(conductor)) {
    return res.status(400).json({ error: "ID de conductor inválido." });
  }

  const items = await resenas.find(
    {
      id_conductor: Long.fromNumber(conductor),
      estado: { $in: ["publicada", "destacada"] }
    },
    {
      projection: {
        _id: 0,
        comentario: 1,
        calificacion: 1,
        fecha_creacion: 1,
        "respuesta.texto": 1
      }
    }
  ).sort({ fecha_creacion: -1, _id: -1 }).toArray();

  res.json({ items });
});

app.get("/tablero/pasajero", async (req, res) => {
  const pasajero = Number(req.query.id_pasajero);
  const { desde, hasta } = req.query;

  function fechaValida(valor) {
    if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
      return false;
    }
    const fecha = new Date(`${valor}T00:00:00Z`);
    return !Number.isNaN(fecha.getTime()) &&
      fecha.toISOString().slice(0, 10) === valor;
  }

  if (!idValido(pasajero) ||
      (desde !== undefined && !fechaValida(desde)) ||
      (hasta !== undefined && !fechaValida(hasta)) ||
      (desde && hasta && desde > hasta)) {
    return res.status(400).json({ error: "Pasajero o rango de fechas inválido." });
  }

  const filtro = { id_pasajero: Long.fromNumber(pasajero) };
  if (desde || hasta) {
    filtro.fecha_creacion = {};
    if (desde) filtro.fecha_creacion.$gte = new Date(`${desde}T00:00:00Z`);
    if (hasta) {
      const fin = new Date(`${hasta}T00:00:00Z`);
      fin.setUTCDate(fin.getUTCDate() + 1);
      filtro.fecha_creacion.$lt = fin;
    }
  }

  const [[escritas], [recibidas]] = await Promise.all([
    resenas.aggregate([
      { $match: filtro },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          promedio: { $avg: "$calificacion" },
          con_respuesta: {
            $sum: { $cond: [{ $ifNull: ["$respuesta.texto", false] }, 1, 0] }
          }
        }
      }
    ]).toArray(),
    db.collection("calificaciones_pasajero").aggregate([
      { $match: filtro },
      { $group: { _id: null, promedio: { $avg: "$calificacion" } } }
    ]).toArray()
  ]);

  res.json({
    resenas_escritas: escritas?.total ?? 0,
    promedio_otorgado: escritas?.promedio ?? null,
    resenas_con_respuesta: escritas?.con_respuesta ?? 0,
    promedio_recibido: recibidas?.promedio ?? null
  });
});

app.get("/resenas/pasajero", async (req, res) => {
  const pasajero = Number(req.query.id_pasajero);

  if (!idValido(pasajero)) {
    return res.status(400).json({ error: "ID de pasajero inválido." });
  }

  const filas = await resenas.find(
    { id_pasajero: Long.fromNumber(pasajero) },
    {
      projection: {
        id_viaje: 1,
        nombre_conductor: 1,
        fecha_creacion: 1,
        calificacion: 1,
        comentario: 1,
        estado: 1,
        "respuesta.texto": 1
      }
    }
  ).sort({ fecha_creacion: -1, _id: -1 }).toArray();

  const items = filas.map(fila => ({
    id: fila._id.toHexString(),
    fecha_creacion: fila.fecha_creacion,
    id_viaje: Number(fila.id_viaje),
    nombre_conductor: fila.nombre_conductor,
    calificacion: fila.calificacion,
    comentario: fila.comentario,
    estado: fila.estado,
    tiene_respuesta: fila.respuesta?.texto ? "S" : "N"
  }));

  res.json({ items });
});

function comentarioValido(texto) {
  return typeof texto === "string" &&
    texto.trim().length > 0 &&
    [...texto.trim()].length <= 1000;
}

function estrellasValidas(nota) {
  return Number.isInteger(nota) && nota >= 1 && nota <= 5;
}

function filtroResenaPasajero(idResena, idPasajero) {
  if (typeof idResena !== "string" || !/^[a-f0-9]{24}$/i.test(idResena) ||
      !idValido(idPasajero)) {
    return null;
  }

  return {
    _id: new ObjectId(idResena),
    id_pasajero: Long.fromNumber(idPasajero),
    estado: { $in: ["publicada", "destacada"] }
  };
}

// RF1 — Crear reseña
app.post("/resenas", async (req, res) => {
  const {
    id_viaje, id_pasajero, nombre_pasajero, id_conductor,
    nombre_conductor, zona_origen, calificacion, comentario
  } = req.body ?? {};

  if (![id_viaje, id_pasajero, id_conductor].every(idValido) ||
      typeof nombre_pasajero !== "string" || !nombre_pasajero.trim() ||
      typeof nombre_conductor !== "string" || !nombre_conductor.trim() ||
      !estrellasValidas(calificacion) || !comentarioValido(comentario)) {
    return res.status(400).json({ error: "Datos de reseña inválidos." });
  }

  const clave = {
    id_viaje: Long.fromNumber(id_viaje),
    id_pasajero: Long.fromNumber(id_pasajero)
  };

  const resultado = await resenas.updateOne(
    clave,
    {
      $setOnInsert: {
        ...clave,
        nombre_pasajero,
        id_conductor: Long.fromNumber(id_conductor),
        nombre_conductor,
        ...(typeof zona_origen === "string" ? { zona_origen } : {}),
        calificacion: new Int32(calificacion),
        comentario: comentario.trim(),
        estado: "publicada",
        fecha_creacion: new Date(),
        votos_utiles: new Int32(0)
      }
    },
    { upsert: true }
  );

  if (!resultado.upsertedCount) {
    return res.status(409).json({ error: "Ya escribiste una reseña para este viaje." });
  }

  res.status(201).json({ ok: true, id: resultado.upsertedId.toHexString() });
});

// RF2 — Editar mi reseña
app.post("/resenas/editar", async (req, res) => {
  const { id_resena, id_pasajero, calificacion, comentario } = req.body ?? {};
  const filtro = filtroResenaPasajero(id_resena, id_pasajero);

  if (!filtro || !estrellasValidas(calificacion) || !comentarioValido(comentario)) {
    return res.status(400).json({ error: "Datos de edición inválidos." });
  }

  const resultado = await resenas.updateOne(filtro, {
    $set: {
      calificacion: new Int32(calificacion),
      comentario: comentario.trim(),
      fecha_edicion: new Date()
    }
  });

  if (!resultado.matchedCount) {
    return res.status(404).json({ error: "No tienes una reseña activa con ese ID." });
  }

  res.json({ ok: true });
});

// RF3 — Eliminar mi reseña
app.post("/resenas/eliminar", async (req, res) => {
  const { id_resena, id_pasajero } = req.body ?? {};
  const filtro = filtroResenaPasajero(id_resena, id_pasajero);

  if (!filtro) {
    return res.status(400).json({ error: "Datos de eliminación inválidos." });
  }

  const resultado = await resenas.updateOne(filtro, {
    $set: {
      estado: "eliminada",
      eliminacion: { por: "pasajero", fecha: new Date() }
    }
  });

  if (!resultado.matchedCount) {
    return res.status(404).json({ error: "No tienes una reseña activa con ese ID." });
  }

  res.json({ ok: true });
});

app.get("/resenas/conductor", async (req, res) => {
  const conductor = Number(req.query.id_conductor);
  const pagina = Number(req.query.pagina ?? 1);
  const orden = req.query.orden ?? "fecha";
  const porPagina = 10;

  if (!idValido(conductor) || !idValido(pagina) ||
      !["fecha", "utilidad"].includes(orden)) {
    return res.status(400).json({ error: "Conductor, página u orden inválido." });
  }

  const filtro = {
    id_conductor: Long.fromNumber(conductor),
    estado: { $in: ["publicada", "destacada"] }
  };

  const ordenar = orden === "utilidad"
    ? { votos_utiles: -1, fecha_creacion: -1, _id: -1 }
    : { fecha_creacion: -1, _id: -1 };

  const total = await resenas.countDocuments(filtro);
  const paginas = Math.max(1, Math.ceil(total / porPagina));

  if (pagina > paginas) {
    return res.json({ total, paginas, items: [] });
  }

  const filas = await resenas.find(filtro, {
    projection: {
      fecha_creacion: 1,
      calificacion: 1,
      comentario: 1,
      nombre_pasajero: 1,
      votos_utiles: 1,
      "respuesta.texto": 1
    }
  })
    .sort(ordenar)
    .skip((pagina - 1) * porPagina)
    .limit(porPagina)
    .toArray();

  res.json({
    total,
    paginas,
    items: filas.map(fila => ({
      fecha_creacion: fila.fecha_creacion,
      calificacion: fila.calificacion,
      comentario: fila.comentario,
      nombre_pasajero: fila.nombre_pasajero,
      votos_utiles: fila.votos_utiles ?? 0,
      respuesta_texto: fila.respuesta?.texto ?? null
    }))
  });
});

app.get("/consultas/top-conductores", async (req, res) => {
  const { desde, hasta, zona } = req.query;

  function leerFecha(valor) {
    if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
      return null;
    }
    const fecha = new Date(`${valor}T00:00:00Z`);
    if (Number.isNaN(fecha.getTime()) ||
        fecha.toISOString().slice(0, 10) !== valor) {
      return null;
    }
    return fecha;
  }

  const inicio = leerFecha(desde);
  const fin = leerFecha(hasta);

  if (!inicio || !fin || inicio > fin ||
      (zona !== undefined && typeof zona !== "string")) {
    return res.status(400).json({ error: "Revisa las fechas y la zona." });
  }

  // Incluye todo el día de la fecha Hasta.
  fin.setUTCDate(fin.getUTCDate() + 1);

  const filtro = {
    estado: { $in: ["publicada", "destacada"] },
    fecha_creacion: { $gte: inicio, $lt: fin }
  };

    if (req.query.por_viaje === "1") {
    const items = await resenas.aggregate([
      { $match: filtro },
      {
        $group: {
          _id: { viaje: "$id_viaje", conductor: "$id_conductor" },
          puntos: { $sum: "$calificacion" },
          total: { $sum: 1 }
        }
      },
      {
        $project: {
          _id: 0,
          id_viaje: { $toString: "$_id.viaje" },
          id_conductor: { $toString: "$_id.conductor" },
          puntos: 1,
          total: 1
        }
      }
    ]).toArray();

    return res.json({ items });
  }

  if (zona?.trim()) filtro.zona_origen = zona.trim();

  const items = await resenas.aggregate([
    { $match: filtro },
    { $sort: { fecha_creacion: -1, _id: -1 } },
    {
      $group: {
        _id: "$id_conductor",
        nombre_conductor: { $first: "$nombre_conductor" },
        zona_origen: { $first: "$zona_origen" },
        calificacion_promedio: { $avg: "$calificacion" },
        total_resenas: { $sum: 1 }
      }
    },
    { $sort: { calificacion_promedio: -1, total_resenas: -1, _id: 1 } },
    { $limit: 10 },
    {
      $project: {
        _id: 0,
        id_conductor: "$_id",
        nombre_conductor: 1,
        zona_origen: 1,
        calificacion_promedio: { $round: ["$calificacion_promedio", 2] },
        total_resenas: 1
      }
    }
  ]).toArray();

  res.json({ items });
});

app.get("/consultas/evolucion-conductor", async (req, res) => {
  const conductor = Number(req.query.id_conductor);
  const anio = Number(req.query.anio);
  const zona = req.query.zona ?? "";

  if (!idValido(conductor) || !Number.isInteger(anio) ||
      anio < 1900 || anio > 9998 || typeof zona !== "string") {
    return res.status(400).json({ error: "Revisa el conductor y el año." });
  }

  const filtro = {
    id_conductor: Long.fromNumber(conductor),
    estado: { $in: ["publicada", "destacada"] },
    fecha_creacion: {
      $gte: new Date(Date.UTC(anio, 0, 1)),
      $lt: new Date(Date.UTC(anio + 1, 0, 1))
    }
  };

  if (zona.trim()) filtro.zona_origen = zona.trim();

  const meses = await resenas.aggregate([
    { $match: filtro },
    {
      $group: {
        _id: { $month: "$fecha_creacion" },
        promedio: { $avg: "$calificacion" },
        total_resenas: { $sum: 1 }
      }
    },
    {
      $project: {
        _id: 0,
        mes: "$_id",
        promedio: { $round: ["$promedio", 2] },
        total_resenas: 1
      }
    },
    { $sort: { mes: 1 } }
  ], { collation: { locale: "es", strength: 2 } }).toArray();

  const porMes = new Map(meses.map(fila => [fila.mes, fila]));
  const items = Array.from({ length: 12 }, (_, indice) => {
    const mes = indice + 1;
    return porMes.get(mes) ?? { mes, promedio: null, total_resenas: 0 };
  });

  res.json({ items });
});

app.get("/consultas/comparativo-universidad", async (req, res) => {
  const universidad = req.query.universidad ?? "";

  if (typeof universidad !== "string") {
    return res.status(400).json({ error: "Revisa la universidad." });
  }

  const filtro = universidad.trim();
  const items = await resenas.aggregate([
    {
      $match: {
        estado: { $in: ["publicada", "destacada"] },
        calificacion: { $type: "number" },
        zona_origen: { $type: "string", $ne: "" }
      }
    },
    {
      $setWindowFields: {
        partitionBy: "$zona_origen",
        output: {
          promedio_zonal: { $avg: "$calificacion" }
        }
      }
    },
    ...(filtro ? [{ $match: { universidad_conductor: filtro } }] : []),
    {
      $group: {
        _id: {
          conductor: "$id_conductor",
          universidad: "$universidad_conductor",
          zona: "$zona_origen"
        },
        nombre_conductor: { $first: "$nombre_conductor" },
        calificacion_promedio: { $avg: "$calificacion" },
        promedio_zonal: { $first: "$promedio_zonal" },
        total_resenas: { $sum: 1 },
        total_respuestas: {
          $sum: {
            $cond: [
              {
                $ne: [
                  { $trim: { input: { $ifNull: ["$respuesta.texto", ""] } } },
                  ""
                ]
              },
              1,
              0
            ]
          }
        }
      }
    },
    {
      $project: {
        _id: 0,
        id_conductor: { $toString: "$_id.conductor" },
        nombre_conductor: 1,
        universidad_conductor: "$_id.universidad",
        zona_origen: "$_id.zona",
        calificacion_promedio: { $round: ["$calificacion_promedio", 2] },
        promedio_zonal: { $round: ["$promedio_zonal", 2] },
        por_debajo_promedio_zonal: {
          $cond: [{ $lt: ["$calificacion_promedio", "$promedio_zonal"] }, "Sí", "No"]
        },
        total_resenas: 1,
        porcentaje_respuesta: {
          $round: [
            { $multiply: [100, { $divide: ["$total_respuestas", "$total_resenas"] }] },
            2
          ]
        }
      }
    },
    { $sort: { calificacion_promedio: -1, nombre_conductor: 1, zona_origen: 1 } }
  ], { collation: { locale: "es", strength: 2 } }).toArray();

  res.json({ items });
});

app.get("/consultas/tablero-conductor", async (req, res) => {
  const conductor = Number(req.query.id_conductor);
  const inicio = req.query.fecha_inicio ?? "";
  const fin = req.query.fecha_fin ?? "";

  const fechaValida = valor => {
    if (typeof valor !== "string") return false;
    if (valor === "") return true;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;

    const fecha = new Date(`${valor}T00:00:00Z`);
    return Number.isFinite(fecha.getTime()) &&
      fecha.toISOString().slice(0, 10) === valor;
  };

  if (!idValido(conductor) || !fechaValida(inicio) || !fechaValida(fin) ||
      (inicio && fin && inicio > fin)) {
    return res.status(400).json({ error: "Revisa el conductor y el rango de fechas." });
  }

  const filtro = { id_conductor: Long.fromNumber(conductor) };
  if (inicio || fin) {
    filtro.fecha_creacion = {};
    if (inicio) filtro.fecha_creacion.$gte = new Date(`${inicio}T00:00:00Z`);
    if (fin) {
      const diaSiguiente = new Date(`${fin}T00:00:00Z`);
      diaSiguiente.setUTCDate(diaSiguiente.getUTCDate() + 1);
      filtro.fecha_creacion.$lt = diaSiguiente;
    }
  }

  const activas = { estado: { $in: ["publicada", "destacada"] } };
  const [resultado] = await resenas.aggregate([
    { $match: filtro },
    {
      $facet: {
        indicadores: [
          { $match: activas },
          {
            $group: {
              _id: null,
              promedio: { $avg: "$calificacion" },
              total_resenas: { $sum: 1 },
              respondidas: {
                $sum: {
                  $cond: [
                    { $ne: [{ $trim: { input: { $ifNull: ["$respuesta.texto", ""] } } }, ""] },
                    1,
                    0
                  ]
                }
              }
            }
          },
          {
            $project: {
              _id: 0,
              promedio: { $round: ["$promedio", 2] },
              total_resenas: 1,
              porcentaje_respuesta: {
                $round: [
                  { $multiply: [100, { $divide: ["$respondidas", "$total_resenas"] }] },
                  2
                ]
              }
            }
          }
        ],
        eliminadas: [
          { $match: { estado: "eliminada" } },
          { $count: "total" }
        ],
        meses: [
          { $match: activas },
          {
            $group: {
              _id: { $dateToString: { format: "%Y-%m", date: "$fecha_creacion" } },
              promedio: { $avg: "$calificacion" },
              total_resenas: { $sum: 1 }
            }
          },
          { $sort: { _id: 1 } },
          {
            $project: {
              _id: 0,
              mes: "$_id",
              promedio: { $round: ["$promedio", 2] },
              total_resenas: 1
            }
          }
        ]
      }
    }
  ]).toArray();

  res.json({
    indicadores: resultado.indicadores[0] ?? {
      promedio: null,
      total_resenas: 0,
      porcentaje_respuesta: 0
    },
    eliminadas: resultado.eliminadas[0]?.total ?? 0,
    meses: resultado.meses
  });
});

app.use((error, _req, res, _next) => {
  if (error.code === 11000) {
    return res.status(409).json({ error: "Ya calificaste a este pasajero en ese viaje." });
  }
  console.error(error.code ?? error.name);
  res.status(500).json({ error: "No se pudo completar la operación." });
});

app.listen(Number(PORT), "0.0.0.0");
