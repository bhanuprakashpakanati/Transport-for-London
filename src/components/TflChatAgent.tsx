import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  TubeLineStatus,
  TubeStation,
  TubeHistoryItem,
  StatusSheetSnapshot,
  DisruptionEventItem,
} from '../types/tfl';
import { getStatusSeverity, normalizeLineName } from '../data/tflLineConfigs';
import { LondonTrainLogo } from './TflTrainLogo';
import {
  Send,
  Square,
  Pencil,
  X,
  Trash2,
  RefreshCw,
  AlertCircle,
  CornerDownLeft,
  CheckCircle2,
} from 'lucide-react';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  meta?: {
    dataTimestamp?: string;
    lineCount?: number;
    disruptedCount?: number;
    snapshotCount?: number;
    disruptionCount?: number;
    stationCount?: number;
  };
  isError?: boolean;
}

interface TubeChatAgentProps {
  isOpen: boolean;
  onClose: () => void;
  lines: TubeLineStatus[];
  stations: TubeStation[];
  historyData: TubeHistoryItem[];
  statusSnapshots?: StatusSheetSnapshot[];
  disruptionEvents?: DisruptionEventItem[];
  importedSnapshots?: StatusSheetSnapshot[];
  importedDisruptions?: DisruptionEventItem[];
  activeTab?: string;
  lastUpdated: Date | null;
}

function renderFormattedContent(text: string): React.ReactNode {
  const blocks = text.split(/\n{2,}/);

  const formatInline = (line: string, keyPrefix: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <strong key={`${keyPrefix}-b-${i}`} className="font-semibold text-slate-900 dark:text-white">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        return (
          <code
            key={`${keyPrefix}-c-${i}`}
            className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-mono text-slate-800 dark:text-slate-200"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={`${keyPrefix}-t-${i}`}>{part}</React.Fragment>;
    });
  };

  const parseTableCells = (row: string) =>
    row
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());

  const isTableSeparator = (row: string) =>
    /^\|?(\s*:?-{2,}:?\s*\|)+\s*(:?-{2,}:?\s*\|?)?$/.test(row.trim());

  return blocks.map((block, blockIdx) => {
    const rawLines = block.split('\n').filter((l) => l.trim().length > 0);
    const elements: React.ReactNode[] = [];
    let listBuffer: string[] = [];
    let tableBuffer: string[] = [];

    const flushList = (keySuffix: string) => {
      if (listBuffer.length === 0) return;
      elements.push(
        <ul
          key={`ul-${blockIdx}-${keySuffix}`}
          className="space-y-1 my-1.5 pl-4 list-disc marker:text-slate-400"
        >
          {listBuffer.map((item, idx) => (
            <li key={`li-${blockIdx}-${keySuffix}-${idx}`} className="leading-relaxed">
              {formatInline(item, `li-${blockIdx}-${keySuffix}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      listBuffer = [];
    };

    const flushTable = (keySuffix: string) => {
      if (tableBuffer.length === 0) return;
      const rows = tableBuffer.filter((r) => !isTableSeparator(r));
      if (rows.length > 0) {
        const headers = parseTableCells(rows[0]);
        const bodyRows = rows.slice(1).map(parseTableCells);
        elements.push(
          <div
            key={`tbl-${blockIdx}-${keySuffix}`}
            className="my-2 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700"
          >
            <table className="w-full text-left text-[11px] sm:text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  {headers.map((h, hi) => (
                    <th key={`th-${hi}`} className="py-1.5 px-2.5 font-semibold whitespace-nowrap">
                      {formatInline(h, `th-${blockIdx}-${keySuffix}-${hi}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {bodyRows.map((cells, ri) => (
                  <tr key={`tr-${ri}`}>
                    {cells.map((c, ci) => (
                      <td key={`td-${ri}-${ci}`} className="py-1.5 px-2.5 text-slate-700 dark:text-slate-300">
                        {formatInline(c, `td-${blockIdx}-${keySuffix}-${ri}-${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      tableBuffer = [];
    };

    rawLines.forEach((line, idx) => {
      const trimmed = line.trim();
      const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
      const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/);
      const isHr = /^-{3,}$/.test(trimmed);
      const isTableRow = trimmed.includes('|') && trimmed.startsWith('|');

      if (isTableRow) {
        flushList(`pre-tbl-${idx}`);
        tableBuffer.push(trimmed);
      } else {
        flushTable(`post-tbl-${idx}`);
        if (isHr) {
          flushList(`pre-hr-${idx}`);
          elements.push(
            <hr key={`hr-${blockIdx}-${idx}`} className="my-2 border-slate-200 dark:border-slate-700" />
          );
        } else if (headingMatch) {
          flushList(`pre-h-${idx}`);
          elements.push(
            <h4
              key={`h-${blockIdx}-${idx}`}
              className="font-bold text-slate-900 dark:text-white text-xs sm:text-sm mt-2 first:mt-0 mb-1"
            >
              {formatInline(headingMatch[1], `h-${blockIdx}-${idx}`)}
            </h4>
          );
        } else if (bulletMatch) {
          listBuffer.push(bulletMatch[1]);
        } else {
          flushList(`pre-p-${idx}`);
          elements.push(
            <p key={`p-${blockIdx}-${idx}`} className="leading-relaxed my-1 first:mt-0 last:mb-0">
              {formatInline(trimmed, `p-${blockIdx}-${idx}`)}
            </p>
          );
        }
      }
    });

    flushTable('end');
    flushList('end');

    return (
      <div key={`blk-${blockIdx}`} className="my-1.5 first:mt-0 last:mb-0">
        {elements}
      </div>
    );
  });
}

export const TubeChatAgent: React.FC<TubeChatAgentProps> = ({
  isOpen,
  onClose,
  lines,
  stations,
  historyData,
  statusSnapshots = [],
  disruptionEvents = [],
  importedSnapshots = [],
  importedDisruptions = [],
  activeTab,
  lastUpdated,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [stoppedNotice, setStoppedNotice] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pendingPromptRef = useRef<string | null>(null);
  const pendingMessageIdRef = useRef<string | null>(null);
  const userAbortedRef = useRef<boolean>(false);

  // Scroll to newest message
  useEffect(() => {
    if (isOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isSending, isOpen]);

  // Focus input when drawer opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 120);
    }
  }, [isOpen]);

  // Fallback snapshots derived from historyData when Status sheet has not loaded yet
  const fallbackSnapshotsFromHistory = useMemo(() => {
    if (statusSnapshots.length > 0 || !historyData || historyData.length === 0) return [];
    const grouped = new Map<string, { snapshotId: string; timestampUtc: string; dateLondon: string; statuses: Record<string, string> }>();
    for (const item of historyData) {
      const dateLondon = item.date || (item.timestamp ? item.timestamp.slice(0, 10) : '');
      if (!dateLondon || !item.line) continue;
      const key = item.snapshotId || item.timestamp || dateLondon;
      let snap = grouped.get(key);
      if (!snap) {
        snap = {
          snapshotId: key,
          timestampUtc: item.timestamp || `${dateLondon}T12:00:00.000Z`,
          dateLondon,
          statuses: {},
        };
        grouped.set(key, snap);
      }
      snap.statuses[normalizeLineName(item.line)] = item.status || 'Unknown';
    }
    return Array.from(grouped.values());
  }, [historyData, statusSnapshots.length]);

  // Dynamic suggested questions grounded across live, map, status sheet & disruptions
  const suggestedQuestions = useMemo(() => {
    const disrupted = lines.filter((l) => getStatusSeverity(l.status) !== 'good');
    const firstDisrupted = disrupted[0];

    const list = [
      'Which Underground lines have delays or closures right now?',
      firstDisrupted
        ? `Compare ${firstDisrupted.line} line reliability today vs yesterday and show when its disruptions started.`
        : 'Which Underground lines had the best Good Service % across all recorded snapshots?',
      'Which hours of the day have had the most delays in the Status sheet?',
      'Which stations on the Bakerloo or Central line are affected right now?',
    ];
    return list;
  }, [lines]);

  const handleStop = () => {
    if (!isSending) return;
    userAbortedRef.current = true;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;

    const abortedPrompt = pendingPromptRef.current || '';
    const abortedMsgId = pendingMessageIdRef.current;
    pendingPromptRef.current = null;
    pendingMessageIdRef.current = null;

    if (abortedMsgId) {
      setMessages((prev) => prev.filter((m) => m.id !== abortedMsgId));
    }

    if (abortedPrompt) {
      setInput((prev) => (prev.trim().length > 0 ? prev : abortedPrompt));
    }

    setIsSending(false);
    setStoppedNotice('Response stopped — edit your question or ask something else.');
    setTimeout(() => inputRef.current?.focus(), 40);
  };

  const handleEditMessage = (msg: ChatMessage) => {
    if (isSending) {
      handleStop();
    }
    setEditingMessageId(msg.id);
    setInput(msg.content);
    setStoppedNotice(null);
    setLastFailedPrompt(null);
    setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        const len = msg.content.length;
        inputRef.current.setSelectionRange(len, len);
      }
    }, 40);
  };

  const handleCancelEdit = () => {
    setEditingMessageId(null);
    setInput('');
    setTimeout(() => inputRef.current?.focus(), 40);
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date(),
    };

    const cleanPrevious = messages.filter((m) => !m.isError);
    let baseThread = cleanPrevious;
    if (editingMessageId) {
      const editIdx = cleanPrevious.findIndex((m) => m.id === editingMessageId);
      if (editIdx !== -1) {
        baseThread = cleanPrevious.slice(0, editIdx);
      }
    }

    const nextHistory = [...baseThread, userMsg];
    setMessages(nextHistory);
    setInput('');
    setEditingMessageId(null);
    setStoppedNotice(null);
    setIsSending(true);
    setLastFailedPrompt(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    pendingPromptRef.current = trimmed;
    pendingMessageIdRef.current = userMsg.id;
    userAbortedRef.current = false;

    try {
      const fullStationsPayload = stations.map((s) => ({
        name: s.name,
        lat: s.lat,
        lon: s.lon,
        lines: (s.lines || []).map((l) => normalizeLineName(l)),
        status: s.status,
        severity: s.severity,
        reason: s.reason || '',
      }));

      // Include any locally imported CSV or fallback snapshots/disruptions so uploaded/demo archives are also queryable
      const extraSnapshots = [
        ...fallbackSnapshotsFromHistory,
        ...importedSnapshots.map((s) => ({
          snapshotId: s.snapshotId,
          timestampUtc: s.timestampUtc,
          dateLondon: s.dateLondon,
          statuses: s.statuses,
        })),
      ];
      const extraDisruptions = importedDisruptions.map((d) => ({
        snapshotId: d.snapshotId,
        timestampUtc: d.timestampUtc,
        dateLondon: d.dateLondon,
        line: d.line,
        event: d.event,
        status: d.status,
        severityCode: d.severityCode,
        reason: d.reason,
        disruptionCategory: d.disruptionCategory,
        disruptionDescription: d.disruptionDescription,
        closureText: d.closureText,
        statusSinceUtc: d.statusSinceUtc,
      }));

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          context: {
            lines,
            stations: fullStationsPayload,
            extraSnapshots,
            extraDisruptions,
            activeTab,
            lastUpdated: lastUpdated ? lastUpdated.toISOString() : null,
          },
        }),
      });

      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(
          payload?.error || `Request failed with status ${res.status}. Please try again.`
        );
      }

      if (userAbortedRef.current) return;

      const assistantMsg: ChatMessage = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: payload.reply,
        timestamp: new Date(),
        meta: {
          dataTimestamp: payload.dataTimestamp,
          lineCount: payload.lineCount,
          disruptedCount: payload.disruptedCount,
          snapshotCount: payload.snapshotCount,
          disruptionCount: payload.disruptionCount,
          stationCount: payload.stationCount,
        },
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: unknown) {
      if (
        userAbortedRef.current ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        return;
      }
      const errorMsg =
        err instanceof Error
          ? err.message
          : 'Unable to reach SignalBox.';
      setLastFailedPrompt(trimmed);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: errorMsg,
          timestamp: new Date(),
          isError: true,
        },
      ]);
    } finally {
      abortControllerRef.current = null;
      pendingPromptRef.current = null;
      pendingMessageIdRef.current = null;
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isSending) {
        sendMessage(input);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="SignalBox — Transport for London Rail Assistant"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="relative w-full sm:w-[440px] max-w-full h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col">
        {/* Drawer Header */}
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <LondonTrainLogo size={36} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  SignalBox
                </h2>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  London Rail
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {lines.length} lines · {statusSnapshots.length} snapshots · {disruptionEvents.length} events · {stations.length} stations
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (isSending) handleStop();
                  setMessages([]);
                  setLastFailedPrompt(null);
                  setStoppedNotice(null);
                  setEditingMessageId(null);
                }}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                title="Clear conversation"
                aria-label="Clear conversation"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Close SignalBox"
              aria-label="Close SignalBox"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/60 dark:bg-slate-950/60">
          {messages.length === 0 ? (
            <div className="space-y-4 py-2">
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0019A8] dark:text-blue-400">
                  <LondonTrainLogo size={20} />
                  <span>SignalBox · London Train & Network Telemetry</span>
                </div>
                <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  Ask anything about live line statuses, stations & interchanges, exact dates/weeks/months/quarters/years, hour-by-hour reliability, or disruption transitions. Every answer queries the full Live, Map, Status, and Disruptions project dataset.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">
                  Try asking:
                </p>
                <div className="space-y-2">
                  {suggestedQuestions.map((q, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => sendMessage(q)}
                      disabled={isSending}
                      className="w-full text-left p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0019A8] dark:hover:border-blue-500 text-xs sm:text-sm text-slate-800 dark:text-slate-200 transition-colors shadow-xs cursor-pointer flex items-center justify-between gap-2"
                    >
                      <span className="leading-snug">{q}</span>
                      <CornerDownLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';

              if (msg.isError) {
                return (
                  <div
                    key={msg.id}
                    className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/70 text-xs sm:text-sm text-rose-900 dark:text-rose-200 space-y-2"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">{msg.content}</p>
                    </div>
                    {lastFailedPrompt && (
                      <button
                        type="button"
                        onClick={() => sendMessage(lastFailedPrompt)}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Retry Question</span>
                      </button>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm shadow-xs ${
                      isUser
                        ? 'bg-[#0019A8] text-white'
                        : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                    ) : (
                      <div>{renderFormattedContent(msg.content)}</div>
                    )}
                  </div>

                  {/* Clean unboxed metadata footer */}
                  <div className="mt-1 px-1 flex items-center gap-2 text-[11px] text-slate-400 dark:text-slate-500">
                    <span>
                      {msg.timestamp.toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {isUser && (
                      <>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => handleEditMessage(msg)}
                          className="inline-flex items-center gap-1 text-slate-500 hover:text-[#0019A8] dark:text-slate-400 dark:hover:text-blue-400 font-medium transition-colors cursor-pointer"
                          title="Edit this question"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                      </>
                    )}
                    {!isUser && msg.meta?.lineCount !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" />
                          Verified ({msg.meta.lineCount} lines
                          {typeof msg.meta.snapshotCount === 'number'
                            ? ` · ${msg.meta.snapshotCount} snapshots`
                            : ''}
                          )
                        </span>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {isSending && (
            <div className="flex items-start">
              <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                <div className="flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 text-[#0019A8] dark:text-blue-400 animate-spin shrink-0" />
                  <span>SignalBox is checking live & sheet data...</span>
                </div>
                <button
                  type="button"
                  onClick={handleStop}
                  className="px-2 py-1 rounded-md bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                  aria-label="Stop generating response"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>Stop</span>
                </button>
              </div>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isSending) {
              sendMessage(input);
            }
          }}
          className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0"
        >
          {editingMessageId && (
            <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 flex items-center justify-between gap-2 text-xs text-blue-900 dark:text-blue-200">
              <span className="inline-flex items-center gap-1.5 font-medium truncate">
                <Pencil className="w-3 h-3 shrink-0" />
                Editing question — sending will update from here
              </span>
              <button
                type="button"
                onClick={handleCancelEdit}
                className="text-xs font-semibold underline hover:opacity-80 cursor-pointer shrink-0"
              >
                Cancel
              </button>
            </div>
          )}

          {stoppedNotice && !editingMessageId && (
            <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 flex items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
              <span className="truncate">{stoppedNotice}</span>
              <button
                type="button"
                onClick={() => setStoppedNotice(null)}
                className="text-amber-700 dark:text-amber-300 hover:opacity-75 cursor-pointer shrink-0"
                aria-label="Dismiss notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (stoppedNotice) setStoppedNotice(null);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Ask SignalBox about delays, stations, dates, or routes..."
              className="flex-1 resize-none rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0019A8] dark:focus:ring-blue-500"
            />
            {isSending ? (
              <button
                type="button"
                onClick={handleStop}
                aria-label="Stop response"
                className="px-4 py-2.5 h-[42px] rounded-lg bg-[#E32017] hover:bg-[#c51b13] text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send message"
                className="px-4 py-2.5 h-[42px] rounded-lg bg-[#0019A8] hover:bg-[#001489] text-white font-medium text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>{editingMessageId ? 'Update' : 'Send'}</span>
              </button>
            )}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400 dark:text-slate-500">
            {isSending
              ? 'Click Stop anytime to cancel and edit your question'
              : 'Press Enter to send · Shift+Enter for new line'}
          </p>
        </form>
      </aside>
    </div>
  );
};
