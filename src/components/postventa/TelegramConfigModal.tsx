'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw, Send, X } from 'lucide-react';

interface DetectedGroup {
  id: string;
  title: string;
  type: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  apiFetch: (path: string, init?: RequestInit) => Promise<Record<string, unknown>>;
  onSaved: () => void;
}

export default function TelegramConfigModal({ open, onClose, apiFetch, onSaved }: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [chatId, setChatId] = useState('');
  const [title, setTitle] = useState('Grupo de Reclamos');
  const [enabled, setEnabled] = useState(true);
  const [detectedGroups, setDetectedGroups] = useState<DetectedGroup[]>([]);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  async function loadConfig() {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/api/admin/claims?action=telegram-config');
      const cfg = (data?.config || {}) as { chatId?: string; title?: string; enabled?: boolean };
      setChatId(cfg.chatId || '');
      setTitle(cfg.title || 'Grupo de Reclamos');
      setEnabled(cfg.enabled !== false);
      setDetectedGroups((data?.detectedGroups as DetectedGroup[]) || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la configuración de Telegram.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (open) {
      setSavedMsg('');
      loadConfig();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      await apiFetch('/api/admin/claims', {
        method: 'PATCH',
        body: JSON.stringify({
          action: 'save-telegram-config',
          chatId: chatId.trim(),
          title: title.trim() || 'Grupo de Reclamos',
          enabled: enabled && Boolean(chatId.trim()),
        }),
      });
      setSavedMsg('Configuración guardada.');
      onSaved();
      setTimeout(() => onClose(), 700);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <Send className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Grupo de Telegram · Reclamos</h3>
              <p className="text-xs text-slate-500">Envío automático con fotos al crear o evaluar un reclamo</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 p-6">
          {loading ? (
            <div className="flex items-center justify-center py-8 text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin mr-2" />
              Consultando configuración y grupos del bot...
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-sky-100 bg-sky-50/70 p-3 text-xs text-sky-900">
                Para detectar el grupo automáticamente, agregá el bot de Zono al grupo de Reclamos, mandá un mensaje cualquiera y tocá <strong>Actualizar grupos</strong>. También podés pegar el Chat ID manualmente.
              </div>

              {detectedGroups.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-600">Grupos detectados recientemente</label>
                    <button
                      type="button"
                      onClick={loadConfig}
                      className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 hover:text-sky-700"
                    >
                      <RefreshCw className="h-3 w-3" /> Actualizar
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {detectedGroups.map(g => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setChatId(g.id);
                          setTitle(g.title);
                          setEnabled(true);
                        }}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition ${
                          chatId === g.id
                            ? 'border-sky-500 bg-sky-50 text-sky-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="font-semibold">{g.title}</span>
                        <span className="font-mono text-[11px] text-slate-500">{g.id}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Chat ID del grupo</label>
                  <input
                    type="text"
                    value={chatId}
                    onChange={e => setChatId(e.target.value)}
                    placeholder="Ej: -1001234567890"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Nombre visible</label>
                  <input
                    type="text"
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                    placeholder="Grupo de Reclamos"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={e => setEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                />
                <span>Habilitar envío automático al crear y decidir reclamos</span>
              </label>

              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
              )}
              {savedMsg && (
                <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" /> {savedMsg}
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                  Guardar configuración
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
