const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// MCP_ENABLED: "1" = every account, ids of accounts after commas = only those. Anything else is off.
const enabled = () => (process.env.MCP_ENABLED ?? "").split(",").map((part) => part.trim().toLowerCase()).filter((part) => part === "1" || ID.test(part));

export const isMcpOn = () => enabled().length > 0;
export const isMcpFor = (userId: string) => enabled().some((part) => part === "1" || part === userId);
