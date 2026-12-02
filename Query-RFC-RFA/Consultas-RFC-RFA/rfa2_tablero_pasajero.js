{
  const base = db.getSiblingDB("wheels_alpes");
  const filtro = {
    id_pasajero: NumberLong("1000148"),
    fecha_creacion: {
      $gte: ISODate("2026-09-01T00:00:00Z"),
      $lt: ISODate("2026-12-03T00:00:00Z")
    }
  };

  const [escritas] = base.resenas.aggregate([
    { $match: filtro },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        promedio: { $avg: "$calificacion" },
        con_respuesta: {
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
    { $project: { _id: 0, total: 1, con_respuesta: 1, promedio: { $round: ["$promedio", 2] } } }
  ]).toArray();

  const [recibidas] = base.calificaciones_pasajero.aggregate([
    { $match: filtro },
    { $group: { _id: null, promedio: { $avg: "$calificacion" } } },
    { $project: { _id: 0, promedio: { $round: ["$promedio", 2] } } }
  ]).toArray();

  printjson({
    total_resenas_escritas: escritas?.total ?? 0,
    promedio_otorgado: escritas?.promedio ?? null,
    resenas_con_respuesta: escritas?.con_respuesta ?? 0,
    promedio_recibido: recibidas?.promedio ?? null
  });
}
