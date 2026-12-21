"use client";

import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { NotificationsBell } from "@/components/layout/NotificationsBell";

interface HeaderProps {
  sidebarOpen?: boolean;
  onToggleSidebar?: () => void;
}

export function Header({ sidebarOpen = true, onToggleSidebar }: HeaderProps) {
  const pathname = usePathname();
  
  // Mapear rutas a títulos
  const getTitle = () => {
    if (pathname === "/dashboard") return "Panel Operativo";
    if (pathname.includes("/leads")) return "Gestión de Leads";
    if (pathname.includes("/seguimientos")) return "Seguimientos";
    if (pathname.includes("/inscritos")) return "Alumnos Inscritos";
    if (pathname.includes("/grupos")) return "Apertura de Grupos";
    if (pathname.includes("/intercampus")) return "Grupos Intercampus";
    if (pathname.includes("/bajas")) return "Bajas";
    if (pathname.includes("/asistente-ia")) return "Asistente IA";
    return "CRM Universitario";
  };

  return (
    <header className="h-16 md:h-20 bg-white border-b border-slate-200 flex items-center justify-between px-4 md:px-8 z-10 shadow-sm shrink-0">
      <div className="flex items-center gap-3 md:gap-4 min-w-0">
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            title={sidebarOpen ? "Ocultar menú lateral" : "Mostrar menú lateral"}
            aria-label={sidebarOpen ? "Ocultar menú lateral" : "Mostrar menú lateral"}
            className="hidden md:inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0 cursor-pointer"
          >
            {sidebarOpen ? (
              <PanelLeftClose className="w-5 h-5" />
            ) : (
              <PanelLeftOpen className="w-5 h-5" />
            )}
          </button>
        )}
        <h2 className="text-xl md:text-2xl font-bold text-slate-800 tracking-tight truncate max-w-[200px] md:max-w-none">{getTitle()}</h2>
      </div>

      <div className="flex items-center gap-4 shrink-0">
        <NotificationsBell />
        <div className="w-px h-8 bg-slate-200 mx-2"></div>
        <LogoutButton />
      </div>
    </header>
  );
}
