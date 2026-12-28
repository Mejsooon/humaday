const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// MCP_ENABLED: "1" alone = every account, ids of accounts after commas = only those. Anything else is off, also "1"
// left in a list.
const value = () => (process.env.MCP_ENABLED ?? "").trim().toLowerCase();
const ids = () => value().split(",").map((part: string) => part.trim()).filter((part: string) => ID.test(part));

export const isMcpOn = () => value() === "1" || ids().length > 0;
export const isMcpFor = (userId: string) => value() === "1" || ids().includes(userId);
