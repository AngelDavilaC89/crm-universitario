"use client";

import { usePathname } from "next/navigation";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { NotificationsBell } from "@/components/layout/NotificationsBell";

export function Header() {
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
    return "CRM Universitario";
  };

  return (
    <header className="h-16 md:h-20 bg-white border-b border-slate-200 flex items-center justify-between px-4 md:px-8 z-10 shadow-sm shrink-0">
      <div className="flex items-center gap-6">
        <h2 className="text-xl md:text-2xl font-bold text-slate-800 tracking-tight truncate max-w-[200px] md:max-w-none">{getTitle()}</h2>
      </div>

      <div className="flex items-center gap-4">
        <NotificationsBell />
        <div className="w-px h-8 bg-slate-200 mx-2"></div>
        <LogoutButton />
      </div>
    </header>
  );
}
