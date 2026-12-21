import {
  CircleCheck,
  PackageX,
  SearchX,
  Truck,
} from "lucide-react";

export type Outcome = "taken" | "not_taken" | "travelling" | "lost";
export type Counts = Record<Outcome, number>;

export const LOOK: Record<
  Outcome,
  {
    label: string;
    hint: string;
    bar: string;
    text: string;
    tile: string;
    icon: typeof Truck;
  }
> = {
  taken: {
    label: "Взети",
    hint: "клиентът е получил пратката",
    bar: "bg-emerald-500",
    text: "text-emerald-700",
    tile: "bg-emerald-50 text-emerald-600",
    icon: CircleCheck,
  },
  not_taken: {
    label: "Невзети",
    hint: "отказани или върнати към нас",
    bar: "bg-amber-500",
    text: "text-amber-700",
    tile: "bg-amber-50 text-amber-600",
    icon: PackageX,
  },
  lost: {
    label: "Вероятно изгубени",
    hint: "без движение 15+ дни",
    bar: "bg-rose-500",
    text: "text-rose-700",
    tile: "bg-rose-50 text-rose-600",
    icon: SearchX,
  },
  travelling: {
    label: "Пътуващи",
    hint: "още на път или чакат в офис",
    bar: "bg-sky-400",
    text: "text-sky-700",
    tile: "bg-sky-50 text-sky-600",
    icon: Truck,
  },
};
export const ORDER: Outcome[] = ["taken", "not_taken", "lost", "travelling"];

export const pct = (r: number | null) =>
  r === null ? "—" : `${(r * 100).toFixed(1).replace(".", ",")}%`;
export const num = (n: number) => n.toLocaleString("bg-BG");
