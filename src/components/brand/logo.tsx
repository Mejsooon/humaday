import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

import { LOGO_INK, LOGO_WIDTH, MARK, WORDMARK } from "./logo-paths";

// `size` is the height
export function Logo({ size = 24, withWordmark = false, className }: { size?: number; withWordmark?: boolean; className?: string }) {
  const width = withWordmark ? LOGO_WIDTH : 256;
  return (
    <svg width={(size * width) / 256} height={size} viewBox={`0 0 ${width} 256`} role="img" aria-label={APP_NAME} fill={LOGO_INK} className={cn("block flex-none", className)}>
      <path d={MARK} />
      {withWordmark && <path d={WORDMARK} />}
    </svg>
  );
}
