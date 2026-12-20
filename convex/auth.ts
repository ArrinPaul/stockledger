import { query } from "./_generated/server";
import { getCurrentUser as loadCurrentUser, toPublicUser } from "./lib/auth";

// Sign-up, sign-in and sessions live in convex/authApi.ts (custom auth system).

// Current signed-in user (null when signed out)
export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const user = await loadCurrentUser(ctx);
    if (!user) return null;
    return toPublicUser(user); // never send credential fields to the browser
  },
});

