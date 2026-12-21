"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { 
  LayoutDashboard, 
  Users, 
  UserPlus, 
  MessageSquareText, 
  GraduationCap, 
  BookOpenCheck,
  Building2,
  Frown,
  ArrowRightLeft,
  Bot,
  ChevronLeft
} from "lucide-react";

interface SidebarProps {
  isOpen?: boolean;
  onToggle?: () => void;
}

export function Sidebar({ isOpen = true, onToggle }: SidebarProps) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const role = session?.user?.role || "";

  // Definir rutas según el rol
  const routes = [
    {
      label: "Panel Operativo",
      icon: LayoutDashboard,
      href: "/dashboard",
      show: true, // Todos pueden ver su dashboard
    },
    {
      label: "Leads",
      icon: Users,
      href: "/leads",
      show: true, // Todos ven leads (filtrado en el servidor)
    },
    {
      label: "Nuevo Lead",
      icon: UserPlus,
      href: "/leads/nuevo",
      show: ["Dirección", "Marketing", "Campus"].includes(role), 
    },
    {
      label: "Seguimientos",
      icon: MessageSquareText,
      href: "/seguimientos",
      show: true,
    },
    {
      label: "Inscritos",
      icon: GraduationCap,
      href: "/inscritos",
      show: true,
    },
    {
      label: "Grupos",
      icon: BookOpenCheck,
      href: "/grupos",
      show: ["Dirección", "Marketing", "Campus", "Asesor"].includes(role),
    },
    {
      label: "Grupos Intercampus",
      icon: ArrowRightLeft,
      href: "/intercampus",
      show: ["Dirección", "Marketing", "Campus", "Asesor"].includes(role),
    },
    {
      label: "Bajas",
      icon: Frown,
      href: "/bajas",
      show: true,
    },
    {
      label: "Asistente IA",
      icon: Bot,
      href: "/asistente-ia",
      show: ["Dirección", "Marketing", "Campus", "Asesor"].includes(role),
    },
  ];

  return (
    <aside
      className={`hidden md:flex flex-col h-full bg-slate-900 text-slate-300 shrink-0 transition-all duration-200 ease-in-out overflow-hidden ${
        isOpen ? "w-64 border-r border-slate-800" : "w-0 border-r-0"
      }`}
    >
      <div className="p-6 flex items-center justify-between gap-2 min-w-[16rem]">
        <div className="flex items-center gap-3">
          <div className="bg-orange-500 p-2 rounded-lg shrink-0">
            <Building2 className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-white font-bold text-lg tracking-wide">CRM UIN</h1>
            <p className="text-xs text-slate-400">Portal Operativo</p>
          </div>
        </div>
        {onToggle && (
          <button
            type="button"
            onClick={onToggle}
            title="Ocultar menú lateral"
            aria-label="Ocultar menú lateral"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex-1 px-4 py-4 space-y-1 overflow-y-auto min-w-[16rem]">
        <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-4 px-2">
          Menú Principal
        </div>
        
        {routes.filter(r => r.show).map((route) => (
          <Link
            key={route.href}
            href={route.href}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all ${
              pathname === route.href
                ? "bg-blue-600 text-white shadow-md shadow-blue-900/20"
                : "hover:bg-slate-800 hover:text-white"
            }`}
          >
            <route.icon className={`w-5 h-5 shrink-0 ${pathname === route.href ? "text-white" : "text-slate-400"}`} />
            <span className="font-medium text-sm">{route.label}</span>
          </Link>
        ))}
      </div>

      <div className="p-4 border-t border-slate-800 bg-slate-900/50 min-w-[16rem]">
        <div className="flex items-center gap-3 px-2">
          <div className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center text-orange-400 font-bold border border-slate-700 shrink-0">
            {session?.user?.name?.charAt(0) || "U"}
          </div>
          <div className="overflow-hidden">
            <p className="text-sm font-medium text-white truncate">{session?.user?.name || ""}</p>
            <p className="text-xs text-slate-500 truncate">{`${role} - ${session?.user?.campus || ""}`}</p>
          </div>
        </div>
      </div>
    </aside>
  );
}
