{
  const resenas = db.getSiblingDB("wheels_alpes").resenas;
  const activas = { estado: { $in: ["publicada", "destacada"] } };

  const [tablero] = resenas.aggregate([
    {
      $match: {
        id_conductor: NumberLong("1000013"),
        fecha_creacion: {
          $gte: ISODate("2026-09-01T00:00:00Z"),
          $lt: ISODate("2026-10-01T00:00:00Z")
        }
      }
    },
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

  printjson({
    indicadores: tablero.indicadores[0] ?? {
      promedio: null,
      total_resenas: 0,
      porcentaje_respuesta: 0
    },
    eliminadas: tablero.eliminadas[0]?.total ?? 0,
    meses: tablero.meses
  });
}
