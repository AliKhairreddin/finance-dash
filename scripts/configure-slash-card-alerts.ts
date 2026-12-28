import { productionEnvironment, productionServiceEnvironment } from "./deploy-production";
import { configureSlash } from "../shared/releaseChecks";

const env = productionServiceEnvironment(productionEnvironment(process.env));
await configureSlash(fetch, env.CONVEX_SERVICE_TOKEN!);
console.log("Verified production Slash card webhook and events.");
