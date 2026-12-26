/** Public build identity for Next's asset/RSC version routing; never a secret. */
export function nextDeploymentId(env: Record<string, string | undefined> = process.env): string | undefined {
  // Respect Next's own override first. Vercel always supplies a unique deployment
  // ID, unlike a commit SHA which can be rebuilt with different configuration.
  const id = env.NEXT_DEPLOYMENT_ID || env.VERCEL_DEPLOYMENT_ID;
  if (!id) return undefined; // ordinary local/non-versioned builds keep Next defaults
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(id)) throw new Error("Invalid public deployment identifier");
  return id;
}
