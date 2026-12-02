{
  const fs = require("fs");
  const base = db.getSiblingDB("wheels_alpes");

  for (const nombre of ["resenas", "calificaciones_pasajero"]) {
    if (base.getCollectionInfos({ name: nombre }).length) continue;

    const validator = EJSON.parse(
      fs.readFileSync(`scripts/${nombre}.json`, "utf8")
    );

    base.createCollection(nombre, {
      validator,
      validationLevel: "strict",
      validationAction: "error"
    });
  }
}
