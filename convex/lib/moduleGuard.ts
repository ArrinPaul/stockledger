import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { isModuleEnabled, type ModuleId } from "./modules";

/** Refuses a write to a module the organization has switched off. Reads stay allowed so old data can still be seen. */
export async function requireModule(ctx: MutationCtx, orgId: Id<"organizations">, id: ModuleId): Promise<void> {
  const org = await ctx.db.get(orgId);
  if (!org || !isModuleEnabled(org.enabledModules, id)) {
    throw new ConvexError(`The ${id} module is switched off for this organization`);
  }
}
