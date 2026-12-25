import {
  CalendarDays,
  Camera,
  ChefHat,
  CircleDollarSign,
  Gamepad2,
  Grid3X3,
  Globe2,
  Gauge,
  House,
  ListChecks,
  MessageSquareText,
  Music2, Martini,
  Disc3,
  Newspaper,
  PenTool,
  Settings,
  SlidersHorizontal,
  Tv,
  type LucideIcon
} from "lucide-react";
import type { ModuleId } from "../../shared/contracts";
import type { PrimaryDestinationId } from "../../shared/navigation";

export const moduleMeta: Record<ModuleId, { label: string; shortLabel: string; icon: LucideIcon; private?: boolean }> = {
  today: { label: "Home", shortLabel: "Home", icon: House },
  "home-control": { label: "Home controls", shortLabel: "Controls", icon: SlidersHorizontal },
  remote: { label: "Remote", shortLabel: "Remote", icon: Tv },
  media: { label: "Media", shortLabel: "Media", icon: Music2 },
  board: { label: "Board", shortLabel: "Board", icon: PenTool },
  apps: { label: "Apps", shortLabel: "Apps", icon: Grid3X3 },
  calendar: { label: "Calendar", shortLabel: "Calendar", icon: CalendarDays, private: true },
  tasks: { label: "To-do", shortLabel: "To-do", icon: ListChecks, private: true },
  news: { label: "News", shortLabel: "News", icon: Newspaper },
  photos: { label: "Photos", shortLabel: "Photos", icon: Camera },
  cocktails: { label: "Cocktail Matrix", shortLabel: "Cocktails", icon: Martini },
  recipes: { label: "Recipes", shortLabel: "Recipes", icon: ChefHat },
  chatgpt: { label: "Ask AI", shortLabel: "Ask AI", icon: MessageSquareText, private: true },
  edge: { label: "Microsoft Edge", shortLabel: "Edge", icon: Globe2 },
  trafficLab: { label: "Traffic Research Lab", shortLabel: "Traffic", icon: Gauge },
  fruitNinja: { label: "Fruit Ninja", shortLabel: "Fruit Ninja", icon: Gamepad2 },
  dj: { label: "DJ Studio", shortLabel: "DJ Studio", icon: Disc3 },
  pokemon: { label: "Pokemon", shortLabel: "Pokemon", icon: Gamepad2 },
  robinhood: { label: "Portfolio", shortLabel: "Portfolio", icon: CircleDollarSign },
  settings: { label: "Settings", shortLabel: "Settings", icon: Settings }
};

export const dockModules = ["today", "media", "remote", "home-control", "board", "apps"] as const satisfies readonly PrimaryDestinationId[];
