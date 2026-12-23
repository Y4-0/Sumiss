// @ts-check
import { appRoot } from "@prisma/composer";
import { postgres, dataContract } from "@prisma/composer-prisma-cloud/orm";
import backendContractJson from "./backend/src/prisma/contract.json" with { type: "json" };
import sumissService from "./service.mjs";
import backendService from "./backend/service.mts";
import frontendService from "./frontend/service.mjs";

export default appRoot("sumiss", ({ provision }) => {
  provision(sumissService);
  const database = provision(postgres({ name: "database", contract: dataContract(backendContractJson), config: "./backend/prisma.config.ts", targetRef: "@contract" }));
  provision(backendService, { deps: { db: database } });
  provision(frontendService);
});
