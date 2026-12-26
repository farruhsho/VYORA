import {
  Clapperboard,
  Crown,
  Drama,
  Flame,
  Flower2,
  Ghost,
  Heart,
  Landmark,
  Laugh,
  LayoutGrid,
  type LucideIcon,
  Rocket,
  Search,
  Sparkles,
  Swords,
  Trophy,
  Users,
  WandSparkles,
  Zap,
} from 'lucide-react';
import type { CSSProperties } from 'react';

/**
 * The look of a category: an icon and the colour pair of `component.category` in the design tokens. A genre that staff
 * add later without a pair of its own gets `default`, so no category is ever without a colour.
 */
const ICONS: Record<string, LucideIcon> = {
  top: Trophy,
  new: Sparkles,
  films: Clapperboard,
  all: LayoutGrid,
  fantasy: WandSparkles,
  anime: Flower2,
  drama: Drama,
  romance: Heart,
  action: Swords,
  thriller: Zap,
  comedy: Laugh,
  historical: Landmark,
  horror: Ghost,
  mystery: Search,
  family: Users,
  revenge: Flame,
  'rise-to-power': Crown,
  'science-fiction': Rocket,
};

export interface CategoryLook {
  icon: LucideIcon;
  /** The two stops as CSS custom properties (`--from`, `--to`), for `bg-linear-*` and borders. */
  style: CSSProperties;
}

/** Entries with an icon of their own but the colour pair of `default`. */
const DEFAULT_COLOURS: ReadonlySet<string> = new Set(['all']);

export function categoryLook(key: string): CategoryLook {
  const known = key in ICONS && !DEFAULT_COLOURS.has(key);
  const token = known ? key : 'default';
  return {
    icon: ICONS[key] ?? Sparkles,
    style: {
      '--from': `var(--vy-category-${token}-from)`,
      '--to': `var(--vy-category-${token}-to)`,
    } as CSSProperties,
  };
}
