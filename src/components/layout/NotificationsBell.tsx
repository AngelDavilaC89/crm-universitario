"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Bell, ArrowRightLeft, CheckCheck, ExternalLink, Clock } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

interface NotificationItem {
  idTransferencia: string;
  fecha: string;
  idLead: string;
  prospecto: string;
  campusOrigen: string;
  campusDestino: string;
  carreraDestino: string;
  turnoDestino: string;
  asesorOrigenNombre: string;
  asesorDestinoNombre: string;
  motivo: string;
  leido: boolean;
}

export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/notificaciones", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setUnreadCount(data.unreadCount || 0);
      setNotifications(data.notifications || []);
    } catch {
      // Silencioso en polling de fondo
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 45000);
    return () => clearInterval(interval);
  }, [fetchNotifications, pathname]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const markAsRead = async (idTransferencia: string) => {
    setNotifications(prev =>
      prev.map(n => (n.idTransferencia === idTransferencia ? { ...n, leido: true } : n))
    );
    setUnreadCount(prev => Math.max(0, prev - 1));
    try {
      await fetch("/api/notificaciones", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idTransferencia }),
      });
    } catch {
      // Ignorar error de red
    }
  };

  const markAllAsRead = async () => {
    setLoading(true);
    try {
      await fetch("/api/notificaciones", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
      setNotifications(prev => prev.map(n => ({ ...n, leido: true })));
      setUnreadCount(0);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) fetchNotifications();
        }}
        className="relative p-2 text-slate-500 hover:text-slate-700 transition-colors bg-slate-50 hover:bg-slate-100 rounded-full"
        title="Notificaciones de transferencias"
        aria-label="Notificaciones de transferencias"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 bg-orange-500 text-white text-[11px] font-bold rounded-full flex items-center justify-center border-2 border-white shadow-sm">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-50">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-blue-600" />
              <h3 className="font-bold text-slate-800 text-sm">Transferencias Recibidas</h3>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 bg-orange-100 text-orange-700 text-xs font-bold rounded-full">
                  {unreadCount} nueva{unreadCount === 1 ? "" : "s"}
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={loading}
                onClick={markAllAsRead}
                className="text-xs font-medium text-blue-600 hover:text-blue-800 flex items-center gap-1 disabled:opacity-50"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Marcar leídas
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {notifications.length > 0 ? (
              notifications.map(n => (
                <Link
                  key={n.idTransferencia}
                  href={`/leads/${n.idLead}`}
                  onClick={() => {
                    if (!n.leido) markAsRead(n.idTransferencia);
                    setOpen(false);
                  }}
                  className={`block p-4 hover:bg-slate-50 transition-colors ${
                    !n.leido ? "bg-blue-50/40" : "bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {!n.leido && (
                        <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
                      )}
                      <p className="font-bold text-slate-800 text-sm truncate">{n.prospecto}</p>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                  </div>

                  <p className="text-xs text-slate-600 mt-1">
                    Transferido de <span className="font-semibold text-slate-800">{n.campusOrigen}</span>{" "}
                    a <span className="font-semibold text-blue-700">{n.campusDestino}</span>
                  </p>

                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {n.carreraDestino} • {n.turnoDestino}
                  </p>

                  {n.motivo && (
                    <p className="text-xs text-slate-600 bg-slate-100/80 rounded-lg px-2.5 py-1.5 mt-2 line-clamp-2 italic">
                      &ldquo;{n.motivo}&rdquo;
                    </p>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2">
                    <span>Por: {n.asesorOrigenNombre}</span>
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {n.fecha}
                    </span>
                  </div>
                </Link>
              ))
            ) : (
              <div className="py-10 px-4 text-center">
                <Bell className="w-8 h-8 text-slate-200 mx-auto mb-2" />
                <p className="text-sm font-medium text-slate-500">Sin transferencias por ahora</p>
                <p className="text-xs text-slate-400 mt-1">
                  Cuando otro campus te transfiera un alumno, aparecerá aquí al instante.
                </p>
              </div>
            )}
          </div>

          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-center">
            <Link
              href="/intercampus?tab=reporte"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-blue-600 hover:text-blue-800"
            >
              Ver historial completo de transferencias →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
