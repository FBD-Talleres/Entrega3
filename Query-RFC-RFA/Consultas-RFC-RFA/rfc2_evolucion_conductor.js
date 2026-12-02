{
  const resenas = db.getSiblingDB("wheels_alpes").resenas;
  const anio = 2026;

  const filas = resenas.aggregate([
    {
      $match: {
        id_conductor: NumberLong("1000013"),
        estado: { $in: ["publicada", "destacada"] },
        fecha_creacion: {
          $gte: new Date(Date.UTC(anio, 0, 1)),
          $lt: new Date(Date.UTC(anio + 1, 0, 1))
        }
      }
    },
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
  ]).toArray();

  const porMes = new Map(filas.map(fila => [fila.mes, fila]));
  printjson(Array.from({ length: 12 }, (_, i) => {
    const mes = i + 1;
    return porMes.get(mes) ?? { mes, promedio: null, total_resenas: 0 };
  }));
}
