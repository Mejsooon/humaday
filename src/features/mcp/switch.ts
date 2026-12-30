const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// "1" alone = every account, ids of accounts after commas = only those. Anything else is off, also "1" left in a list.
export function accountSwitch(read: () => string | undefined) {
  const value = () => (read() ?? "").trim().toLowerCase();
  const ids = () => value().split(",").map((part) => part.trim()).filter((part) => ID.test(part));
  return { isOn: () => value() === "1" || ids().length > 0, isFor: (userId: string) => value() === "1" || ids().includes(userId) };
}

export const { isOn: isMcpOn, isFor: isMcpFor } = accountSwitch(() => process.env.MCP_ENABLED);
