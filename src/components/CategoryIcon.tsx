"use client";

import React from "react";
import {
  Apple,
  BookOpen,
  CalendarDays,
  Car,
  Coffee,
  Croissant,
  Dumbbell,
  Flower2,
  Gift,
  Heart,
  Home,
  LayoutGrid,
  PawPrint,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Sparkles,
  Store,
  UtensilsCrossed,
  Wrench,
} from "lucide-react";

const ICON_MAP: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  coffee: Coffee,
  cafe: Coffee,
  tea: Coffee,
  utensils: UtensilsCrossed,
  restaurant: UtensilsCrossed,
  food: UtensilsCrossed,
  croissant: Croissant,
  bakery: Croissant,
  cake: Croissant,
  apple: Apple,
  basket: ShoppingBasket,
  groceries: Apple,
  produce: Apple,
  shirt: Shirt,
  fashion: Shirt,
  clothing: Shirt,
  heart: Heart,
  beauty: Heart,
  wellness: Heart,
  home: Home,
  lifestyle: Home,
  sparkles: Sparkles,
  smartphone: Smartphone,
  devices: Smartphone,
  electronics: Smartphone,
  tech: Smartphone,
  wrench: Wrench,
  tools: Wrench,
  services: Wrench,
  calendar: CalendarDays,
  events: CalendarDays,
  event: CalendarDays,
  activities: CalendarDays,
  store: Store,
  shop: Store,
  other: Store,
  bag: ShoppingBag,
  gift: Gift,
  pet: PawPrint,
  car: Car,
  book: BookOpen,
  fitness: Dumbbell,
  flower: Flower2,
  grid: LayoutGrid,
};

interface CategoryIconProps {
  iconKey?: string | null;
  className?: string;
  strokeWidth?: number;
}

export function CategoryIcon({ iconKey, className = "h-5 w-5", strokeWidth = 2.2 }: CategoryIconProps) {
  const normalized = (iconKey || "").trim().toLowerCase();
  const Icon = ICON_MAP[normalized] || Store;
  return <Icon className={className} strokeWidth={strokeWidth} />;
}
