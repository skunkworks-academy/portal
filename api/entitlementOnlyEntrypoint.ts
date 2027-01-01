import { validateEntitlementStageConfig } from "./entitlementStageConfig.js";

// Validate before importing the only registered HTTP route.
validateEntitlementStageConfig(process.env);
await import("./courseEntitlementFunctions.js");
