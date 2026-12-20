import { getAuth } from "@/lib/auth/server";

/** better-auth's own endpoints: the Authentik callback, get-session, sign-out … */
const handle = (request: Request) => getAuth().handler(request);

export const GET = handle;
export const POST = handle;
