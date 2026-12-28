import { configureTopUps } from "../shared/releaseChecks";
import { productionEnvironment, productionServiceEnvironment } from "./deploy-production";
const env = productionServiceEnvironment(productionEnvironment(process.env));
const result = await configureTopUps(fetch, env.CONVEX_SERVICE_TOKEN!);
console.log(JSON.stringify(result, null, 2));
if (!result.ready) console.log(`Action required: ${result.message ?? `add @${result.botUsername} to Telegram group ${result.groupId} and allow it to send messages.`}`);
