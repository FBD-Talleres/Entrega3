{
  const coleccion = db.getSiblingDB("wheels_alpes").resenas;
  const idPrueba = new ObjectId();
  let insertada = false;

  try {
    coleccion.insertOne({ _id: idPrueba, calificacion: "invalida" });
    insertada = true;
  } catch (error) {
    printjson({
      codigo: error.code,
      resultado: error.code === 121
        ? "Prueba aprobada: MongoDB rechazó la reseña inválida."
        : "La prueba falló por otro motivo.",
      mensaje: error.message
    });
  }

  if (insertada) {
    coleccion.deleteOne({ _id: idPrueba });
    print("Prueba fallida: MongoDB aceptó la reseña inválida. Se retiró el documento de prueba.");
  }
}
