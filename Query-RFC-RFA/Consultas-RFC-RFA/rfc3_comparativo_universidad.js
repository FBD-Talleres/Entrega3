{
  const resenas = db.getSiblingDB("wheels_alpes").resenas;

  const filas = resenas.aggregate([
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
        output: { promedio_zonal: { $avg: "$calificacion" } }
      }
    },
    { $match: { universidad_conductor: "universidad de los andes" } },
    {
      $group: {
        _id: {
          conductor: "$id_conductor",
          universidad: "$universidad_conductor",
          zona: "$zona_origen"
        },
        conductor: { $first: "$nombre_conductor" },
        promedio: { $avg: "$calificacion" },
        promedio_zonal: { $first: "$promedio_zonal" },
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
        conductor: 1,
        universidad: "$_id.universidad",
        zona: "$_id.zona",
        promedio: { $round: ["$promedio", 2] },
        promedio_zonal: { $round: ["$promedio_zonal", 2] },
        por_debajo: { $cond: [{ $lt: ["$promedio", "$promedio_zonal"] }, "Sí", "No"] },
        total_resenas: 1,
        porcentaje_respuesta: {
          $round: [
            { $multiply: [100, { $divide: ["$respondidas", "$total_resenas"] }] },
            2
          ]
        }
      }
    },
    { $sort: { promedio: -1, conductor: 1, zona: 1 } }
  ], { collation: { locale: "es", strength: 2 } }).toArray();

  printjson({
    total_filas: filas.length,
    primeras_tres: filas.slice(0, 3),
    ejemplo_por_debajo: filas.find(fila => fila.por_debajo === "Sí") ?? null
  });
}
