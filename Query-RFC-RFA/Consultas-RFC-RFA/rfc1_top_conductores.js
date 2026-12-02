{
  const resenas = db.getSiblingDB("wheels_alpes").resenas;
  const filtro = {
    estado: { $in: ["publicada", "destacada"] },
    fecha_creacion: {
      $gte: ISODate("2026-09-01T00:00:00Z"),
      $lt: ISODate("2026-12-03T00:00:00Z")
    },
    zona_origen: "Suba"
  };

  const items = resenas.aggregate([
    { $match: filtro },
    {
      $group: {
        _id: "$id_conductor",
        nombre_conductor: { $first: "$nombre_conductor" },
        zona_origen: { $first: "$zona_origen" },
        promedio: { $avg: "$calificacion" },
        total_resenas: { $sum: 1 }
      }
    },
    { $sort: { promedio: -1, total_resenas: -1, _id: 1 } },
    { $limit: 10 },
    {
      $project: {
        _id: 0,
        id_conductor: "$_id",
        nombre_conductor: 1,
        zona_origen: 1,
        calificacion_promedio: { $round: ["$promedio", 2] },
        total_resenas: 1
      }
    }
  ], { collation: { locale: "es", strength: 2 } }).toArray();

  printjson(items.map((fila, i) => ({ posicion: i + 1, ...fila })));
}
