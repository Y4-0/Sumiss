import node from "@prisma/composer/node";
import { compute } from "@prisma/composer-prisma-cloud";
import { postgres, dataContract } from "@prisma/composer-prisma-cloud/orm";
import type { Contract } from "./src/prisma/contract.js";
import backendContractJson from "./src/prisma/contract.json" with { type: "json" };

export default compute({
  name: "backend",
  deps: { db: postgres(dataContract<Contract>(backendContractJson)) },
  build: node({ module: import.meta.url, dir: "dist", entry: "main.js", dependencies: "external" }),
});
